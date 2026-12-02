import { FastifyPluginAsync } from 'fastify';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  AppSettings,
  detectBinaryPath,
  getSettings,
  resourcesDir,
  saveSettings,
} from '../services/storage.js';
import {
  cancelFfmpegInstall,
  getInstallStatus,
  startFfmpegInstall,
} from '../services/ffmpeg-installer.js';

const VALID_ENCODERS = new Set(['h264_nvenc', 'h264_videotoolbox', 'libx264']);
const VALID_QUALITIES = new Set(['ultra', 'high', 'fast']);
const VALID_PERF_MODES = new Set(['silent', 'full']);
const VALID_INDEX_FORMATS = new Set(['pad3', 'pad2', 'num', 'dot']);

export function validateBinaryPath(
  rawPath: unknown,
  expectedBase: 'ffmpeg' | 'ffprobe',
  baseDir = resourcesDir
): { ok: true; resolved: string } | { ok: false; error: string } {
  const label = expectedBase === 'ffmpeg' ? 'FFmpeg' : 'FFprobe';
  if (typeof rawPath !== 'string') {
    return { ok: false, error: `${label} 路径格式无效` };
  }
  const trimmed = rawPath.trim().replace(/^"+|"+$/g, '').trim();
  if (!trimmed || /[\x00-\x1F]/.test(trimmed)) {
    return { ok: false, error: `${label} 路径不能为空或包含控制字符` };
  }
  if (/^(\\\\|\/\/)/.test(trimmed)) {
    return { ok: false, error: `${label} 路径不允许使用网络共享路径 (UNC)` };
  }

  const resolved = path.resolve(baseDir, trimmed);
  if (/^(\\\\|\/\/)/.test(resolved)) {
    return { ok: false, error: `${label} 路径不允许使用网络共享路径 (UNC)` };
  }

  const base = path.basename(resolved).toLowerCase();
  if (base !== expectedBase && base !== `${expectedBase}.exe`) {
    return {
      ok: false,
      error: `${label} 可执行文件名必须为 ${expectedBase} 或 ${expectedBase}.exe`,
    };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    return { ok: false, error: `${label} 可执行文件不存在: ${resolved}` };
  }
  if (!stat.isFile()) {
    return { ok: false, error: `${label} 路径必须指向实际文件，不能是文件夹: ${resolved}` };
  }

  return { ok: true, resolved };
}

function sanitizeSettingsPatch(raw: unknown, current: AppSettings): AppSettings {
  if (!raw || typeof raw !== 'object') return current;
  const body = raw as Record<string, unknown>;
  const next: AppSettings = { ...current };

  const cleanPathStr = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() && !v.includes('\0') ? v.trim() : null;

  const out = cleanPathStr(body.outputDir);
  if (out) next.outputDir = out;

  if (typeof body.encoder === 'string' && VALID_ENCODERS.has(body.encoder)) {
    next.encoder = body.encoder as AppSettings['encoder'];
  }
  if (typeof body.videoQuality === 'string' && VALID_QUALITIES.has(body.videoQuality)) {
    next.videoQuality = body.videoQuality as AppSettings['videoQuality'];
  }
  if (typeof body.concurrency === 'number' && Number.isFinite(body.concurrency)) {
    next.concurrency = Math.max(1, Math.min(4, Math.round(body.concurrency)));
  }
  if (typeof body.performanceMode === 'string' && VALID_PERF_MODES.has(body.performanceMode)) {
    next.performanceMode = body.performanceMode as AppSettings['performanceMode'];
  }
  if (typeof body.autoDateFolder === 'boolean') {
    next.autoDateFolder = body.autoDateFolder;
  }
  if (typeof body.includeIndex === 'boolean') {
    next.includeIndex = body.includeIndex;
  }
  if (typeof body.indexFormat === 'string' && VALID_INDEX_FORMATS.has(body.indexFormat)) {
    next.indexFormat = body.indexFormat as AppSettings['indexFormat'];
  }
  if (Array.isArray(body.mediaRoots)) {
    next.mediaRoots = body.mediaRoots
      .map(cleanPathStr)
      .filter((p): p is string => Boolean(p))
      .slice(0, 50);
  }
  if (Array.isArray(body.assetLibraryFolders)) {
    next.assetLibraryFolders = Array.from(
      new Set(
        body.assetLibraryFolders
          .map(cleanPathStr)
          .filter((p): p is string => Boolean(p))
      )
    ).slice(0, 30);
  }
  if (Array.isArray(body.assetLibraryFiles)) {
    next.assetLibraryFiles = Array.from(
      new Set(
        body.assetLibraryFiles
          .map(cleanPathStr)
          .filter((p): p is string => Boolean(p))
      )
    ).slice(0, 500);
  }
  if (typeof body.mcpEnabled === 'boolean') {
    next.mcpEnabled = body.mcpEnabled;
  }
  return next;
}

export function applyValidatedSettingsUpdate(
  raw: unknown,
  current: AppSettings,
  baseDir = resourcesDir
): { ok: true; settings: AppSettings } | { ok: false; error: string } {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const resolveToolField = (
    rawVal: unknown,
    currentVal: string,
    expectedBase: 'ffmpeg' | 'ffprobe'
  ): { ok: true; value: string } | { ok: false; error: string } => {
    if (rawVal === undefined || (typeof rawVal === 'string' && !rawVal.trim())) {
      const curCheck = validateBinaryPath(currentVal, expectedBase, baseDir);
      if (curCheck.ok) return { ok: true, value: curCheck.resolved };
      const detected = detectBinaryPath(expectedBase);
      const fbCheck = validateBinaryPath(detected, expectedBase, baseDir);
      if (fbCheck.ok) return { ok: true, value: fbCheck.resolved };
      return curCheck;
    }

    const check = validateBinaryPath(rawVal, expectedBase, baseDir);
    if (check.ok) {
      return { ok: true, value: check.resolved };
    }

    if (typeof rawVal === 'string' && rawVal.trim() === currentVal.trim()) {
      const rawBase = path.basename(rawVal.trim()).toLowerCase();
      if (rawBase === expectedBase || rawBase === `${expectedBase}.exe`) {
        const detected = detectBinaryPath(expectedBase);
        const fbCheck = validateBinaryPath(detected, expectedBase, baseDir);
        if (fbCheck.ok) return { ok: true, value: fbCheck.resolved };
      }
    }

    return check;
  };

  const ffRes = resolveToolField(body.ffmpegPath, current.ffmpegPath, 'ffmpeg');
  if (!ffRes.ok) return ffRes;

  const fpRes = resolveToolField(body.ffprobePath, current.ffprobePath, 'ffprobe');
  if (!fpRes.ok) return fpRes;

  const updated = sanitizeSettingsPatch(body, current);
  updated.ffmpegPath = ffRes.value;
  updated.ffprobePath = fpRes.value;
  return { ok: true, settings: updated };
}

async function testEncoderSupport(
  ffmpegBin: string,
  codec: 'h264_nvenc' | 'h264_videotoolbox'
): Promise<boolean> {
  try {
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(
        ffmpegBin,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          'testsrc=size=320x240:rate=30',
          '-t',
          '0.2',
          '-c:v',
          codec,
          '-f',
          'null',
          '-',
        ],
        { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] }
      );
      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {}
        reject(new Error(`${codec} check timeout`));
      }, 8000);
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`${codec} exited with code ${code}`));
      });
      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    return true;
  } catch {
    return false;
  }
}

export const settingsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/settings', async () => {
    return getSettings();
  });

  fastify.put<{ Body: Partial<AppSettings> }>('/api/settings', async (req, reply) => {
    const current = getSettings();
    const res = applyValidatedSettingsUpdate(req.body, current);
    if (!res.ok) {
      return reply.status(400).send({ error: res.error });
    }
    saveSettings(res.settings);
    return res.settings;
  });

  fastify.post('/api/settings/detect-ffmpeg', async () => {
    const current = getSettings();
    const next: AppSettings = {
      ...current,
      ffmpegPath: detectBinaryPath('ffmpeg'),
      ffprobePath: detectBinaryPath('ffprobe'),
    };
    saveSettings(next);
    return next;
  });

  fastify.get('/api/settings/install-ffmpeg/status', async () => {
    return getInstallStatus();
  });

  fastify.post<{ Body?: { overrideUrl?: string } }>('/api/settings/install-ffmpeg', async (req) => {
    const overrideUrl =
      process.env.SPLIT_STUDIO_ALLOW_TEST_URL === '1' && typeof req.body?.overrideUrl === 'string'
        ? req.body.overrideUrl
        : undefined;
    return startFfmpegInstall({ overrideUrl });
  });

  fastify.post('/api/settings/install-ffmpeg/cancel', async () => {
    cancelFfmpegInstall();
    return getInstallStatus();
  });

  fastify.get('/api/settings/check', async () => {
    const settings = getSettings();
    const ffmpegCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg');
    const ffprobeCheck = validateBinaryPath(settings.ffprobePath, 'ffprobe');
    const ffmpegExists = ffmpegCheck.ok;
    const ffprobeExists = ffprobeCheck.ok;
    const safeFfmpegBin = ffmpegCheck.ok ? ffmpegCheck.resolved : '';

    let ffmpegVersion = '';
    let nvencAvailable = false;
    let videotoolboxAvailable = false;

    if (ffmpegExists) {
      try {
        ffmpegVersion = await new Promise<string>((resolve, reject) => {
          const proc = spawn(safeFfmpegBin, ['-version'], {
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'ignore'],
          });
          let out = '';
          const timer = setTimeout(() => {
            try {
              proc.kill();
            } catch {}
            reject(new Error('ffmpeg -version timeout'));
          }, 8000);
          proc.stdout?.on('data', (d) => (out += d.toString()));
          proc.on('close', (code) => {
            clearTimeout(timer);
            if (code === 0) resolve(out.split(/\r?\n/)[0] || '');
            else reject(new Error(`Exit code ${code}`));
          });
          proc.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
        });
      } catch (err) {
        ffmpegVersion = `Error: ${(err as Error).message}`;
      }

      if (process.platform === 'darwin') {
        videotoolboxAvailable = await testEncoderSupport(safeFfmpegBin, 'h264_videotoolbox');
      } else {
        nvencAvailable = await testEncoderSupport(safeFfmpegBin, 'h264_nvenc');
      }
    }

    return {
      ok: ffmpegExists && ffprobeExists,
      ffmpegExists,
      ffprobeExists,
      ffmpegVersion,
      nvencAvailable,
      videotoolboxAvailable,
      platform: process.platform,
      arch: process.arch,
      encoders: {
        h264_nvenc: nvencAvailable,
        h264_videotoolbox: videotoolboxAvailable,
        libx264: ffmpegExists,
      },
      settings,
    };
  });
};
