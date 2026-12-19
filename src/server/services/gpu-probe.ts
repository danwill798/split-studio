import { spawn } from 'child_process';
import type { VideoEncoder } from '../../shared/ffmpeg-args.js';
import { validateBinaryPath } from '../security.js';
import { rootDir } from './storage.js';

export interface GpuCapabilities {
  probed: boolean;
  platform: NodeJS.Platform;
  ffmpegPath: string;
  nvencAvailable: boolean;
  /** 是否支持 Turing (RTX 20系/GTX 1650S) 及以上架构的 -b_ref_mode middle 参数 */
  nvencBRefSupported: boolean;
  /** macOS Apple VideoToolbox 硬件加速是否可用 */
  videotoolboxAvailable: boolean;
  /** Apple Silicon VideoToolbox 是否支持 -q:v 恒定画质参数（Intel Mac 通常需回退至 -b:v 码率模式） */
  videotoolboxQSupported: boolean;
  checkedAt: number;
}

/** 根据用户配置与本机硬件探测结果，解析最终使用的视频编码器及兼容参数 */
export function resolvePreferredEncoder(
  configured: 'auto' | VideoEncoder | string | undefined,
  caps: Pick<
    GpuCapabilities,
    'nvencAvailable' | 'nvencBRefSupported' | 'videotoolboxAvailable' | 'videotoolboxQSupported'
  >
): { encoder: VideoEncoder; nvencBRef: boolean; videotoolboxQ: boolean } {
  const nvencBRef = Boolean(caps.nvencBRefSupported);
  const videotoolboxQ = Boolean(caps.videotoolboxQSupported);

  if (configured === 'libx264') {
    return { encoder: 'libx264', nvencBRef: false, videotoolboxQ: false };
  }
  if (configured === 'h264_videotoolbox') {
    if (caps.videotoolboxAvailable) {
      return { encoder: 'h264_videotoolbox', nvencBRef, videotoolboxQ };
    }
    if (caps.nvencAvailable) {
      return { encoder: 'h264_nvenc', nvencBRef, videotoolboxQ };
    }
    return { encoder: 'libx264', nvencBRef: false, videotoolboxQ: false };
  }
  // 'auto' 或 'h264_nvenc'
  if (caps.nvencAvailable) {
    return { encoder: 'h264_nvenc', nvencBRef, videotoolboxQ };
  }
  if (caps.videotoolboxAvailable) {
    return { encoder: 'h264_videotoolbox', nvencBRef, videotoolboxQ };
  }
  return { encoder: 'libx264', nvencBRef: false, videotoolboxQ: false };
}

let cachedCaps: GpuCapabilities | null = null;
let inflightProbe: { ffmpegPath: string; promise: Promise<GpuCapabilities> } | null = null;

function runTinyFfmpegCheck(ffmpegPath: string, extraArgs: string[], timeoutMs = 6000): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    try {
      const proc = spawn(
        ffmpegPath,
        [
          '-y',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'testsrc=size=320x240:rate=30',
          '-frames:v',
          '2',
          ...extraArgs,
          '-f',
          'null',
          '-',
        ],
        { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] }
      );

      const timer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish(false);
      }, timeoutMs);

      proc.on('close', (code) => {
        clearTimeout(timer);
        finish(code === 0);
      });

      proc.on('error', () => {
        clearTimeout(timer);
        finish(false);
      });
    } catch {
      finish(false);
    }
  });
}

export function getCachedGpuCapabilities(ffmpegPath?: string): GpuCapabilities | null {
  if (!cachedCaps) return null;
  if (ffmpegPath && cachedCaps.ffmpegPath !== ffmpegPath) return null;
  return cachedCaps;
}

export function resetGpuCapabilitiesCache(): void {
  cachedCaps = null;
  inflightProbe = null;
}

/**
 * 自动探测本机硬件视频编码能力：
 * - macOS (darwin)：探测 Apple VideoToolbox（优先含 -q:v 的 Apple Silicon 恒定画质模式，失败降级探测 -b:v 码率兼容模式）
 * - Windows/Linux：探测 NVIDIA NVENC（优先含 -b_ref_mode middle，失败降级基础 NVENC 兼容老款 GTX 10 系）
 * - 若均失败，标记硬件加速不可用，后续渲染一步直走优化后的 CPU libx264，不再每条视频撞墙报错
 */
export async function detectGpuCapabilities(
  ffmpegPath: string,
  forceRefresh = false
): Promise<GpuCapabilities> {
  const ffCheck = validateBinaryPath(ffmpegPath, 'ffmpeg', rootDir);
  if (!ffCheck.ok) {
    return {
      probed: false,
      platform: process.platform,
      ffmpegPath: typeof ffmpegPath === 'string' ? ffmpegPath : '',
      nvencAvailable: false,
      nvencBRefSupported: false,
      videotoolboxAvailable: false,
      videotoolboxQSupported: false,
      checkedAt: Date.now(),
    };
  }
  const safeBin = ffCheck.resolved;

  if (!forceRefresh && cachedCaps && cachedCaps.ffmpegPath === safeBin) {
    return cachedCaps;
  }
  if (!forceRefresh && inflightProbe && inflightProbe.ffmpegPath === safeBin) {
    return inflightProbe.promise;
  }

  const run = (async (): Promise<GpuCapabilities> => {
    if (process.platform === 'darwin') {
      const vtQOk = await runTinyFfmpegCheck(safeBin, [
        '-c:v',
        'h264_videotoolbox',
        '-q:v',
        '65',
        '-allow_sw',
        '1',
        '-pix_fmt',
        'yuv420p',
      ]);
      if (vtQOk) {
        const caps: GpuCapabilities = {
          probed: true,
          platform: process.platform,
          ffmpegPath: safeBin,
          nvencAvailable: false,
          nvencBRefSupported: false,
          videotoolboxAvailable: true,
          videotoolboxQSupported: true,
          checkedAt: Date.now(),
        };
        cachedCaps = caps;
        return caps;
      }

      const vtBasicOk = await runTinyFfmpegCheck(safeBin, [
        '-c:v',
        'h264_videotoolbox',
        '-b:v',
        '4000k',
        '-allow_sw',
        '1',
        '-pix_fmt',
        'yuv420p',
      ]);
      const caps: GpuCapabilities = {
        probed: true,
        platform: process.platform,
        ffmpegPath: safeBin,
        nvencAvailable: false,
        nvencBRefSupported: false,
        videotoolboxAvailable: vtBasicOk,
        videotoolboxQSupported: false,
        checkedAt: Date.now(),
      };
      cachedCaps = caps;
      return caps;
    }

    const fullOk = await runTinyFfmpegCheck(safeBin, [
      '-c:v',
      'h264_nvenc',
      '-preset',
      'p4',
      '-rc',
      'vbr',
      '-cq',
      '21',
      '-b:v',
      '0',
      '-b_ref_mode',
      'middle',
      '-pix_fmt',
      'yuv420p',
    ]);

    if (fullOk) {
      const caps: GpuCapabilities = {
        probed: true,
        platform: process.platform,
        ffmpegPath: safeBin,
        nvencAvailable: true,
        nvencBRefSupported: true,
        videotoolboxAvailable: false,
        videotoolboxQSupported: false,
        checkedAt: Date.now(),
      };
      cachedCaps = caps;
      return caps;
    }

    const basicOk = await runTinyFfmpegCheck(safeBin, [
      '-c:v',
      'h264_nvenc',
      '-preset',
      'p4',
      '-pix_fmt',
      'yuv420p',
    ]);

    const caps: GpuCapabilities = {
      probed: true,
      platform: process.platform,
      ffmpegPath: safeBin,
      nvencAvailable: basicOk,
      nvencBRefSupported: false,
      videotoolboxAvailable: false,
      videotoolboxQSupported: false,
      checkedAt: Date.now(),
    };
    cachedCaps = caps;
    return caps;
  })();

  inflightProbe = { ffmpegPath: safeBin, promise: run };
  try {
    return await run;
  } finally {
    if (inflightProbe?.promise === run) {
      inflightProbe = null;
    }
  }
}
