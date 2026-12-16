import { FastifyPluginAsync } from 'fastify';
import { spawn } from 'child_process';
import path from 'path';
import {
  AppSettings,
  detectBinaryPath,
  getSettings,
  resourcesDir,
  saveSettings,
} from '../services/storage.js';
import { detectGpuCapabilities } from '../services/gpu-probe.js';
import {
  cancelFfmpegInstall,
  getInstallStatus,
  startFfmpegInstall,
} from '../services/ffmpeg-installer.js';
import { isUnsafePathInput, validateBinaryPath as validateBinaryPathCore } from '../security.js';
import { sanitizeMcpServerName } from '../services/runtime.js';
import { normalizeImportTitleRule } from '../../shared/naming.js';

const VALID_ENCODERS = new Set(['auto', 'h264_nvenc', 'h264_videotoolbox', 'libx264']);
const VALID_QUALITIES = new Set(['ultra', 'high', 'fast']);
const VALID_PERF_MODES = new Set(['silent', 'full']);
const VALID_INDEX_FORMATS = new Set(['pad3', 'pad2', 'num', 'dot']);
const VALID_EXPORT_NAME_SOURCES = new Set(['title', 'exportName', 'longVideo', 'index', 'date', 'custom']);
const VALID_DATE_FORMATS = new Set(['YYYYMMDD', 'YYMMDD', 'YYYY-MM-DD', 'MMDD']);
const VALID_ILLEGAL_MODES = new Set(['smart', 'underscore', 'space']);
const VALID_SUBFOLDER_MODES = new Set(['none', 'date', 'date_tab', 'date_layout', 'tab', 'layout']);

export function validateBinaryPath(
  rawPath: unknown,
  expectedBase: 'ffmpeg' | 'ffprobe',
  baseDir = resourcesDir
): { ok: true; resolved: string } | { ok: false; error: string } {
  return validateBinaryPathCore(rawPath, expectedBase, baseDir);
}

function sanitizeSettingsPatch(raw: unknown, current: AppSettings): AppSettings {
  if (!raw || typeof raw !== 'object') return current;
  const body = raw as Record<string, unknown>;
  const next: AppSettings = { ...current };

  const cleanPathStr = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() && !isUnsafePathInput(v) ? v.trim() : null;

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
  if (typeof body.exportNameSource === 'string' && VALID_EXPORT_NAME_SOURCES.has(body.exportNameSource)) {
    next.exportNameSource = body.exportNameSource as AppSettings['exportNameSource'];
  }
  if (typeof body.exportCustomTemplate === 'string' && !/[\x00-\x1F]/.test(body.exportCustomTemplate)) {
    next.exportCustomTemplate = body.exportCustomTemplate.slice(0, 120) || '{序号}_{标题}';
  }
  if (typeof body.exportStartIndex === 'number' && Number.isFinite(body.exportStartIndex)) {
    next.exportStartIndex = Math.max(0, Math.min(999999, Math.floor(body.exportStartIndex)));
  }
  if (typeof body.exportNamePrefix === 'string' && !/[\x00-\x1F]/.test(body.exportNamePrefix)) {
    next.exportNamePrefix = body.exportNamePrefix.slice(0, 40);
  }
  if (typeof body.exportNameSuffix === 'string' && !/[\x00-\x1F]/.test(body.exportNameSuffix)) {
    next.exportNameSuffix = body.exportNameSuffix.slice(0, 40);
  }
  if (typeof body.exportIncludeLayoutTag === 'boolean') {
    next.exportIncludeLayoutTag = body.exportIncludeLayoutTag;
  }
  if (typeof body.exportDateFormat === 'string' && VALID_DATE_FORMATS.has(body.exportDateFormat)) {
    next.exportDateFormat = body.exportDateFormat as AppSettings['exportDateFormat'];
  }
  if (typeof body.exportScheduleStartDate === 'string') {
    const trimmed = body.exportScheduleStartDate.trim();
    next.exportScheduleStartDate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : '';
  }
  if (typeof body.exportSchedulePerDay === 'number' && Number.isFinite(body.exportSchedulePerDay)) {
    next.exportSchedulePerDay = Math.max(0, Math.min(99, Math.floor(body.exportSchedulePerDay)));
  }
  if (typeof body.exportMaxTitleLength === 'number' && Number.isFinite(body.exportMaxTitleLength)) {
    next.exportMaxTitleLength = Math.max(0, Math.min(120, Math.floor(body.exportMaxTitleLength)));
  }
  if (typeof body.exportIllegalCharMode === 'string' && VALID_ILLEGAL_MODES.has(body.exportIllegalCharMode)) {
    next.exportIllegalCharMode = body.exportIllegalCharMode as AppSettings['exportIllegalCharMode'];
  }
  if (typeof body.exportSubfolderMode === 'string' && VALID_SUBFOLDER_MODES.has(body.exportSubfolderMode)) {
    next.exportSubfolderMode = body.exportSubfolderMode as AppSettings['exportSubfolderMode'];
    next.autoDateFolder =
      body.exportSubfolderMode === 'date' ||
      body.exportSubfolderMode === 'date_tab' ||
      body.exportSubfolderMode === 'date_layout';
  }
  if (body.importTitleRule && typeof body.importTitleRule === 'object') {
    next.importTitleRule = normalizeImportTitleRule(body.importTitleRule as any);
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
  if (typeof body.mcpServerName === 'string') {
    next.mcpServerName = sanitizeMcpServerName(body.mcpServerName, 'split-studio');
  }
  if (body.updateChannel === 'stable' || body.updateChannel === 'beta') {
    next.updateChannel = body.updateChannel;
  }
  if (body.asrProvider === 'gladia' || body.asrProvider === 'external_whisper') {
    next.asrProvider = body.asrProvider;
  }
  if (Array.isArray(body.gladiaApiKeys)) {
    next.gladiaApiKeys = Array.from(
      new Set(
        body.gladiaApiKeys
          .filter((k): k is string => typeof k === 'string')
          .map((k) => k.trim())
          .filter((k) => k.length > 0 && !/[\x00-\x1F\s]/.test(k))
      )
    ).slice(0, 20);
  }
  if (typeof body.externalWhisperPath === 'string') {
    const trimmed = body.externalWhisperPath.trim();
    next.externalWhisperPath = trimmed && !isUnsafePathInput(trimmed) ? trimmed : '';
  }
  if (typeof body.externalWhisperModelPath === 'string') {
    const trimmed = body.externalWhisperModelPath.trim();
    next.externalWhisperModelPath = trimmed && !isUnsafePathInput(trimmed) ? trimmed : '';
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

    // 若前端未改动该路径（与旧配置一致，如移动项目目录后仅修改并发数），且旧文件名合法，自动回退内置 bin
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

async function testVideoToolboxSupport(ffmpegBin: string): Promise<boolean> {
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
          'h264_videotoolbox',
          '-f',
          'null',
          '-',
        ],
        { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] }
      );
      const timer = setTimeout(() => {
        try { proc.kill(); } catch {}
        reject(new Error('h264_videotoolbox check timeout'));
      }, 8000);
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`h264_videotoolbox exited with code ${code}`));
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
    const settings = getSettings();
    const ffmpegCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg');
    let hardware: { probed: boolean; nvencAvailable: boolean; nvencBRefSupported: boolean } = {
      probed: false,
      nvencAvailable: false,
      nvencBRefSupported: false,
    };
    if (ffmpegCheck.ok) {
      const caps = await detectGpuCapabilities(ffmpegCheck.resolved);
      hardware = {
        probed: caps.probed,
        nvencAvailable: caps.nvencAvailable,
        nvencBRefSupported: caps.nvencBRefSupported,
      };
    }
    return { ...settings, hardware };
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
      // 1. Get version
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

      // 2. Test NVENC / VideoToolbox encoding support
      if (process.platform === 'darwin') {
        videotoolboxAvailable = await testVideoToolboxSupport(safeFfmpegBin);
      } else {
        const caps = await detectGpuCapabilities(safeFfmpegBin, true);
        nvencAvailable = caps.nvencAvailable;
      }
    }

    const gpuCaps = ffmpegExists ? await detectGpuCapabilities(safeFfmpegBin) : null;

    return {
      ok: ffmpegExists && ffprobeExists,
      ffmpegExists,
      ffprobeExists,
      ffmpegVersion,
      nvencAvailable,
      nvencBRefSupported: Boolean(gpuCaps?.nvencBRefSupported),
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
