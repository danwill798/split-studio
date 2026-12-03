import { spawn } from 'child_process';
import { validateBinaryPath } from '../security.js';
import { rootDir } from './storage.js';

export interface GpuCapabilities {
  probed: boolean;
  ffmpegPath: string;
  nvencAvailable: boolean;
  /** 是否支持 Turing (RTX 20系/GTX 1650S) 及以上架构的 -b_ref_mode middle 参数 */
  nvencBRefSupported: boolean;
  checkedAt: number;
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
 * 自动探测本机 NVIDIA NVENC 可用性与 B-Frame Reference 兼容性：
 * 1. 先单次探测含 -b_ref_mode middle 的完整 NVENC（RTX 20/30/40/50 系一次通过，耗时约 120ms）
 * 2. 若失败，降级探测基础 NVENC（兼容 GTX 1050/1060/1070/1080 等老 N 卡，避免无谓回退到 CPU）
 * 3. 若均失败，标记 nvencAvailable = false，后续渲染一步直走优化后的 CPU libx264，不再每条视频撞墙报错
 */
export async function detectGpuCapabilities(
  ffmpegPath: string,
  forceRefresh = false
): Promise<GpuCapabilities> {
  const ffCheck = validateBinaryPath(ffmpegPath, 'ffmpeg', rootDir);
  if (!ffCheck.ok) {
    return {
      probed: false,
      ffmpegPath: typeof ffmpegPath === 'string' ? ffmpegPath : '',
      nvencAvailable: false,
      nvencBRefSupported: false,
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
        ffmpegPath: safeBin,
        nvencAvailable: true,
        nvencBRefSupported: true,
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
      ffmpegPath: safeBin,
      nvencAvailable: basicOk,
      nvencBRefSupported: false,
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
