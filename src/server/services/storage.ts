import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  ExportNameSource,
  ExportDateFormat,
  FilenameIllegalCharMode,
  ExportSubfolderMode,
  ImportTitleRule,
} from '../../shared/naming.js';
import { DEFAULT_IMPORT_TITLE_RULE, normalizeImportTitleRule } from '../../shared/naming.js';
import type { UpdateChannel } from '../../shared/version.js';
import type { WatermarkItem } from '../../shared/types.js';
import { isUnsafePathInput, validateBinaryPath } from '../security.js';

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

const DEV_ROOT_RE = /^d:\\remotion\\split-studio(?:[\\/]|$)/i;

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
  encoder: 'auto' | 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';
  videoQuality?: 'ultra' | 'high' | 'fast';
  concurrency: number;
  performanceMode?: 'silent' | 'full';
  autoDateFolder?: boolean;
  includeIndex?: boolean;
  indexFormat?: 'pad3' | 'pad2' | 'num' | 'dot';
  exportNameSource?: ExportNameSource;
  exportCustomTemplate?: string;
  exportStartIndex?: number;
  exportNamePrefix?: string;
  exportNameSuffix?: string;
  exportIncludeLayoutTag?: boolean;
  exportDateFormat?: ExportDateFormat;
  exportScheduleStartDate?: string;
  exportSchedulePerDay?: number;
  exportMaxTitleLength?: number;
  exportIllegalCharMode?: FilenameIllegalCharMode;
  exportSubfolderMode?: ExportSubfolderMode;
  importTitleRule?: ImportTitleRule;
  outputDir: string;
  mediaRoots: string[];
  assetLibraryFolders?: string[];
  assetLibraryFiles?: string[];
  mcpEnabled?: boolean;
  mcpServerName?: string;
  updateChannel?: UpdateChannel;
  asrProvider?: 'gladia' | 'external_whisper';
  gladiaApiKeys?: string[];
  externalWhisperPath?: string;
  externalWhisperModelPath?: string;
  syncWatermarksGlobally?: boolean;
  globalWatermarks?: WatermarkItem[];
}

export function isTargetDriveAvailable(targetDir: string): boolean {
  if (isUnsafePathInput(targetDir)) return false;
  const trimmed = targetDir.trim();
  if (!trimmed) return false;
  const winDrive = /^([A-Za-z]:)[\\/]/.exec(trimmed);
  if (winDrive) {
    return fs.existsSync(`${winDrive[1]}\\`);
  }
  return true;
}

export function resolveSafeOutputBaseDir(rawDir?: string | null): string {
  if (!rawDir || isUnsafePathInput(rawDir) || isDevHardcodedPath(rawDir)) {
    return defaultOutputDir;
  }
  const resolved = path.resolve(rawDir.trim());
  if (!isTargetDriveAvailable(resolved)) {
    return defaultOutputDir;
  }
  return resolved;
}

function getDefaultSettings(): AppSettings {
  return {
    ffmpegPath: detectBinaryPath('ffmpeg'),
    ffprobePath: detectBinaryPath('ffprobe'),
    encoder: 'auto',
    videoQuality: 'high',
    concurrency: 3,
    performanceMode: 'silent',
    autoDateFolder: true,
    includeIndex: true,
    indexFormat: 'pad3',
    exportNameSource: 'title',
    exportCustomTemplate: '{序号}_{标题}',
    exportStartIndex: 1,
    exportNamePrefix: '',
    exportNameSuffix: '',
    exportIncludeLayoutTag: false,
    exportDateFormat: 'YYYYMMDD',
    exportScheduleStartDate: '',
    exportSchedulePerDay: 0,
    exportMaxTitleLength: 0,
    exportIllegalCharMode: 'smart',
    exportSubfolderMode: 'date',
    importTitleRule: {
      ...DEFAULT_IMPORT_TITLE_RULE,
      ignoreWords: [...DEFAULT_IMPORT_TITLE_RULE.ignoreWords],
    },
    outputDir: defaultOutputDir,
    mediaRoots: [userDataDir],
    assetLibraryFolders: [],
    assetLibraryFiles: [],
    mcpEnabled: false,
    mcpServerName: 'split-studio',
    updateChannel: 'stable',
    asrProvider: 'gladia',
    gladiaApiKeys: [],
    externalWhisperPath: '',
    externalWhisperModelPath: '',
    syncWatermarksGlobally: true,
  };
}

export function getSettings(): AppSettings {
  const defaultSettings = getDefaultSettings();
  try {
    if (!fs.existsSync(settingsPath)) {
      saveSettings(defaultSettings);
      return defaultSettings;
    }
    const raw = fs.readFileSync(settingsPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const merged: AppSettings = {
      ...defaultSettings,
      ...parsed,
      importTitleRule: normalizeImportTitleRule(parsed.importTitleRule),
    };

    let healed = false;
    if (
      !merged.ffmpegPath ||
      isDevHardcodedPath(merged.ffmpegPath) ||
      !validateBinaryPath(merged.ffmpegPath, 'ffmpeg', resourcesDir).ok
    ) {
      merged.ffmpegPath = detectBinaryPath('ffmpeg');
      healed = true;
    }
    if (
      !merged.ffprobePath ||
      isDevHardcodedPath(merged.ffprobePath) ||
      !validateBinaryPath(merged.ffprobePath, 'ffprobe', resourcesDir).ok
    ) {
      merged.ffprobePath = detectBinaryPath('ffprobe');
      healed = true;
    }
    if (!merged.outputDir || isUnsafePathInput(merged.outputDir) || isDevHardcodedPath(merged.outputDir)) {
      merged.outputDir = defaultOutputDir;
      healed = true;
    }
    if (
      !Array.isArray(merged.mediaRoots) ||
      merged.mediaRoots.length === 0 ||
      merged.mediaRoots.some((p) => isDevHardcodedPath(p))
    ) {
      merged.mediaRoots = [userDataDir];
      healed = true;
    }
    if (!merged.encoder) {
      merged.encoder = 'auto';
      healed = true;
    }
    if (!Array.isArray(merged.gladiaApiKeys)) {
      merged.gladiaApiKeys = [];
      healed = true;
    }
    if (isDevHardcodedPath(merged.externalWhisperPath)) {
      merged.externalWhisperPath = '';
      healed = true;
    }
    if (isDevHardcodedPath(merged.externalWhisperModelPath)) {
      merged.externalWhisperModelPath = '';
      healed = true;
    }

    if (healed) {
      try {
        saveSettings(merged);
      } catch {
        // best-effort persist
      }
    }
    return merged;
  } catch (err) {
    console.error('Error reading settings.json:', err);
    return defaultSettings;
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
  create = true,
  excludeDirs?: ReadonlySet<string>
): { dirPath: string; folderName: string } {
  const safeBaseDir = resolveSafeOutputBaseDir(baseDir);
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const today = `${y}-${m}-${d}`;

  if (create && !fs.existsSync(safeBaseDir)) {
    fs.mkdirSync(safeBaseDir, { recursive: true });
  }

  const normalizedExcluded = new Set<string>();
  if (excludeDirs) {
    for (const dir of excludeDirs) {
      if (dir) normalizedExcluded.add(path.resolve(dir).toLowerCase());
    }
  }

  const isCandidateAvailable = (targetPath: string): boolean => {
    if (normalizedExcluded.has(path.resolve(targetPath).toLowerCase())) return false;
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

  const firstCandidate = path.join(safeBaseDir, today);
  if (isCandidateAvailable(firstCandidate)) {
    if (create && !fs.existsSync(firstCandidate)) {
      fs.mkdirSync(firstCandidate, { recursive: true });
    }
    return { dirPath: firstCandidate, folderName: today };
  }

  let seq = 2;
  while (seq <= 999) {
    const folderName = `${today}_${String(seq).padStart(2, '0')}`;
    const candidate = path.join(safeBaseDir, folderName);
    if (isCandidateAvailable(candidate)) {
      if (create && !fs.existsSync(candidate)) {
        fs.mkdirSync(candidate, { recursive: true });
      }
      return { dirPath: candidate, folderName };
    }
    seq++;
  }

  const fallbackName = `${today}_${Date.now()}`;
  const fallbackPath = path.join(safeBaseDir, fallbackName);
  if (create && !fs.existsSync(fallbackPath)) {
    fs.mkdirSync(fallbackPath, { recursive: true });
  }
  return { dirPath: fallbackPath, folderName: fallbackName };
}
