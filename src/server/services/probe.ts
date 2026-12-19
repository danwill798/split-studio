import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { MediaInfo } from '../../shared/types.js';
import { validateBinaryPath } from '../routes/settings.js';
import { isUnsafePathInput } from '../security.js';
import { cacheDir, getSettings } from './storage.js';

const probeCachePath = path.join(cacheDir, 'probe.json');

let inMemoryCache: Record<string, MediaInfo> | null = null;

function loadCache(): Record<string, MediaInfo> {
  if (inMemoryCache) return inMemoryCache;
  if (!fs.existsSync(probeCachePath)) {
    inMemoryCache = {};
    return inMemoryCache;
  }
  try {
    const raw = fs.readFileSync(probeCachePath, 'utf8');
    inMemoryCache = JSON.parse(raw);
    return inMemoryCache!;
  } catch (err) {
    console.error('Failed to read probe cache:', err);
    inMemoryCache = {};
    return inMemoryCache;
  }
}

function saveCache(cache: Record<string, MediaInfo>): void {
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }
  try {
    fs.writeFileSync(probeCachePath, JSON.stringify(cache, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to write probe cache:', err);
  }
}

let saveTimer: NodeJS.Timeout | null = null;
function scheduleSaveCache(cache: Record<string, MediaInfo>): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveCache(cache);
  }, 300);
}

const STATIC_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.svg', '.tiff']);
const NON_IMAGE_CONTAINER_EXTS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
  '.gif',
  '.apng',
  '.mp3',
  '.m4a',
  '.wav',
  '.aac',
  '.flac',
  '.ogg',
  '.wma',
]);

export function resolveDisplayDimensions(videoStream: any): {
  width: number;
  height: number;
  rotation: number;
} {
  let width = Number(videoStream?.width) || 0;
  let height = Number(videoStream?.height) || 0;

  const rawSar =
    typeof videoStream?.sample_aspect_ratio === 'string'
      ? videoStream.sample_aspect_ratio.trim()
      : '';
  if (rawSar && width > 0 && height > 0) {
    const parts = rawSar.split(':');
    if (parts.length === 2) {
      const sarNum = Number(parts[0]);
      const sarDen = Number(parts[1]);
      if (sarNum > 0 && sarDen > 0 && Number.isFinite(sarNum / sarDen)) {
        const sarRatio = sarNum / sarDen;
        if (Math.abs(sarRatio - 1) > 0.01) {
          width = Math.max(2, Math.round(width * sarRatio));
        }
      }
    }
  }

  let rotation = 0;
  if (videoStream?.tags?.rotate !== undefined && videoStream?.tags?.rotate !== null) {
    const parsedTag = parseFloat(String(videoStream.tags.rotate));
    if (Number.isFinite(parsedTag)) {
      rotation = parsedTag;
    }
  }
  if (!rotation && Array.isArray(videoStream?.side_data_list)) {
    for (const sd of videoStream.side_data_list) {
      if (sd && sd.rotation !== undefined && sd.rotation !== null) {
        const parsedSd = Number(sd.rotation);
        if (Number.isFinite(parsedSd) && parsedSd !== 0) {
          rotation = parsedSd;
          break;
        }
      }
    }
  }

  const normRot = ((Math.round(rotation) % 360) + 360) % 360;
  if (normRot === 90 || normRot === 270) {
    const tmp = width;
    width = height;
    height = tmp;
  }

  return { width, height, rotation };
}

export async function probeMedia(filePath: string, deferSave = false): Promise<MediaInfo> {
  if (isUnsafePathInput(filePath)) {
    throw new Error('Invalid or network UNC media path');
  }
  const resolvedPath = path.resolve(filePath);
  if (/^(\\\\|\/\/)/.test(resolvedPath)) {
    throw new Error('Network UNC media paths are not allowed');
  }
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`File does not exist: ${resolvedPath}`);
  }

  const stat = fs.statSync(resolvedPath);
  const cacheKey = `${resolvedPath}|${stat.mtimeMs}|${stat.size}|v3`;
  const cache = loadCache();

  if (cache[cacheKey]) {
    return cache[cacheKey];
  }

  const settings = getSettings();
  const fpCheck = validateBinaryPath(settings.ffprobePath, 'ffprobe');
  if (!fpCheck.ok) {
    throw new Error(fpCheck.error);
  }
  const safeFfprobeBin = fpCheck.resolved;
  const args = [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,codec_name,width,height,sample_aspect_ratio,display_aspect_ratio,r_frame_rate,duration:stream_disposition=attached_pic:stream_side_data=rotation:stream_tags=rotate',
    '-show_entries',
    'format=duration,size',
    '-of',
    'json',
    resolvedPath,
  ];

  const jsonStr = await new Promise<string>((resolve, reject) => {
    let proc: ReturnType<typeof spawn> | null = null;
    const timer = setTimeout(() => {
      try {
        proc?.kill();
      } catch {
        // ignore
      }
      reject(new Error(`ffprobe timeout after 10s for ${resolvedPath}`));
    }, 10000);

    proc = spawn(safeFfprobeBin, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    proc.stdout?.on('data', (d) => (stdout += d.toString()));
    proc.stderr?.on('data', (d) => (stderr += d.toString()));
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`ffprobe failed with code ${code}: ${stderr}`));
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const parsed = JSON.parse(jsonStr);
  const streams: any[] = parsed.streams || [];
  const format: any = parsed.format || {};

  const videoStream =
    streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic) ||
    streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  const { width, height } = resolveDisplayDimensions(videoStream);

  let fps = 30;
  if (videoStream?.r_frame_rate) {
    const [num, den] = videoStream.r_frame_rate.split('/');
    if (den && Number(den) > 0) {
      fps = Math.round((Number(num) / Number(den)) * 100) / 100;
    }
  }

  let durationSec = parseFloat(format.duration || videoStream?.duration || '0');
  if (isNaN(durationSec) || durationSec < 0) {
    durationSec = 0;
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const isImage = NON_IMAGE_CONTAINER_EXTS.has(ext)
    ? false
    : STATIC_IMAGE_EXTS.has(ext) || (durationSec === 0 && !audioStream && Boolean(videoStream));

  const mediaInfo: MediaInfo = {
    path: resolvedPath,
    mtimeMs: stat.mtimeMs,
    size: parseInt(format.size || String(stat.size), 10),
    width,
    height,
    durationSec,
    fps,
    hasAudio: Boolean(audioStream),
    isImage,
  };

  cache[cacheKey] = mediaInfo;
  if (deferSave) {
    scheduleSaveCache(cache);
  } else {
    saveCache(cache);
  }

  return mediaInfo;
}

export async function probeFiles(filePaths: string[]): Promise<Record<string, MediaInfo>> {
  const result: Record<string, MediaInfo> = {};
  const uniquePaths = Array.from(new Set(filePaths.filter(Boolean)));
  const CONCURRENCY = 6;
  let cursor = 0;

  const worker = async () => {
    while (cursor < uniquePaths.length) {
      const idx = cursor++;
      const fp = uniquePaths[idx];
      if (!fp) continue;
      try {
        const info = await probeMedia(fp, true);
        const resolved = path.resolve(fp);
        const normalized = path.normalize(fp);
        result[fp] = info;
        result[resolved] = info;
        result[normalized] = info;
        result[fp.replace(/\\/g, '/')] = info;
        result[fp.replace(/\//g, '\\')] = info;
        result[resolved.replace(/\\/g, '/')] = info;
        result[resolved.replace(/\//g, '\\')] = info;
      } catch (err) {
        console.warn(`Probe failed for ${fp}:`, (err as Error).message);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, uniquePaths.length) }, () => worker())
  );
  return result;
}
