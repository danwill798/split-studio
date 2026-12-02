import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const resourcesDir =
  process.env.SPLIT_STUDIO_RESOURCES_DIR || path.resolve(__dirname, '../../../');
export const rootDir = resourcesDir;
export const userDataDir =
  process.env.SPLIT_STUDIO_USER_DATA_DIR || path.join(os.homedir(), '.split-studio');
export const cacheDir =
  process.env.SPLIT_STUDIO_CACHE_DIR || path.join(userDataDir, 'cache');
export const exeDir = process.env.SPLIT_STUDIO_EXE_DIR || resourcesDir;
export const defaultOutputDir =
  process.env.SPLIT_STUDIO_DEFAULT_OUTPUT_DIR || path.join(os.homedir(), 'Videos', 'Split Studio');

export const dataDir = path.join(userDataDir, 'data');
export const logsDir = path.join(userDataDir, 'logs');
export const settingsPath = path.join(dataDir, 'settings.json');

const DEV_ROOT_RE = /^d:\\remotion\\split-studio/i;

export function isDevHardcodedPath(p?: string | null): boolean {
  return typeof p === 'string' && DEV_ROOT_RE.test(p.trim());
}

export function detectBinaryPath(baseName: 'ffmpeg' | 'ffprobe'): string {
  const binName = process.platform === 'win32' ? `${baseName}.exe` : baseName;
  const candidates: string[] = [
    path.join(exeDir, 'bin', binName),
    path.join(userDataDir, 'bin', binName),
    path.join(resourcesDir, 'bin', binName),
  ];

  if (process.platform === 'darwin') {
    candidates.push(path.join('/opt/homebrew/bin', binName), path.join('/usr/local/bin', binName));
  }

  const pathEnv = process.env.PATH || '';
  for (const entry of pathEnv.split(path.delimiter)) {
    const trimmed = entry.trim().replace(/^"+|"+$/g, '');
    if (trimmed) {
      candidates.push(path.join(trimmed, binName));
    }
  }

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return path.resolve(candidate);
      }
    } catch {
      // ignore inaccessible candidate
    }
  }

  return path.join(userDataDir, 'bin', binName);
}

export interface AppSettings {
  ffmpegPath: string;
  ffprobePath: string;
  encoder: 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';
  videoQuality?: 'ultra' | 'high' | 'fast';
  concurrency: number;
  performanceMode?: 'silent' | 'full';
  autoDateFolder?: boolean;
  includeIndex?: boolean;
  indexFormat?: 'pad3' | 'pad2' | 'num' | 'dot';
  outputDir: string;
  mediaRoots: string[];
  assetLibraryFolders?: string[];
  assetLibraryFiles?: string[];
  mcpEnabled?: boolean;
}

function buildDefaultSettings(): AppSettings {
  return {
    ffmpegPath: detectBinaryPath('ffmpeg'),
    ffprobePath: detectBinaryPath('ffprobe'),
    encoder: process.platform === 'darwin' ? 'h264_videotoolbox' : 'h264_nvenc',
    videoQuality: 'high',
    concurrency: 2,
    performanceMode: 'silent',
    autoDateFolder: true,
    includeIndex: true,
    indexFormat: 'pad3',
    outputDir: defaultOutputDir,
    mediaRoots: [os.homedir()],
    mcpEnabled: false,
  };
}

function isExistingFile(p?: string): boolean {
  if (!p) return false;
  try {
    return fs.existsSync(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function getSettings(): AppSettings {
  const defaults = buildDefaultSettings();
  if (!fs.existsSync(settingsPath)) {
    saveSettings(defaults);
    return defaults;
  }
  try {
    const raw = fs.readFileSync(settingsPath, 'utf8');
    const merged: AppSettings = { ...defaults, ...JSON.parse(raw) };
    if (!isExistingFile(merged.ffmpegPath)) {
      merged.ffmpegPath = detectBinaryPath('ffmpeg');
    }
    if (!isExistingFile(merged.ffprobePath)) {
      merged.ffprobePath = detectBinaryPath('ffprobe');
    }
    if (!merged.outputDir || isDevHardcodedPath(merged.outputDir)) {
      merged.outputDir = defaultOutputDir;
    }
    return merged;
  } catch (err) {
    console.error('Error reading settings.json:', err);
    return defaults;
  }
}

export function saveSettings(settings: AppSettings): void {
  const dir = path.dirname(settingsPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');
}

export function allocateDateOutputDir(
  baseDir: string,
  create = true
): { dirPath: string; folderName: string } {
  const effectiveBase =
    baseDir && !isDevHardcodedPath(baseDir) ? baseDir : defaultOutputDir;

  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const today = `${y}-${m}-${d}`;

  if (create && !fs.existsSync(effectiveBase)) {
    fs.mkdirSync(effectiveBase, { recursive: true });
  }

  const isCandidateAvailable = (targetPath: string): boolean => {
    if (!fs.existsSync(targetPath)) return true;
    try {
      const entries = fs.readdirSync(targetPath);
      const hasFiles = entries.some((name) => {
        const full = path.join(targetPath, name);
        try {
          return fs.statSync(full).isFile();
        } catch {
          return false;
        }
      });
      return !hasFiles;
    } catch {
      return false;
    }
  };

  const firstCandidate = path.join(effectiveBase, today);
  if (isCandidateAvailable(firstCandidate)) {
    if (create && !fs.existsSync(firstCandidate)) {
      fs.mkdirSync(firstCandidate, { recursive: true });
    }
    return { dirPath: firstCandidate, folderName: today };
  }

  let seq = 2;
  while (seq <= 999) {
    const folderName = `${today}_${String(seq).padStart(2, '0')}`;
    const candidate = path.join(effectiveBase, folderName);
    if (isCandidateAvailable(candidate)) {
      if (create && !fs.existsSync(candidate)) {
        fs.mkdirSync(candidate, { recursive: true });
      }
      return { dirPath: candidate, folderName };
    }
    seq++;
  }

  const fallbackName = `${today}_${Date.now()}`;
  const fallbackPath = path.join(effectiveBase, fallbackName);
  if (create && !fs.existsSync(fallbackPath)) {
    fs.mkdirSync(fallbackPath, { recursive: true });
  }
  return { dirPath: fallbackPath, folderName: fallbackName };
}
