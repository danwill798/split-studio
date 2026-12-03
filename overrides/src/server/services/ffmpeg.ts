import { spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RenderSpec, VideoQualityPreset } from '../../shared/types.js';
import { buildFfmpegArgs } from '../../shared/ffmpeg-args.js';
import { validateBinaryPath } from '../routes/settings.js';
import { cacheDir, getSettings, logsDir } from './storage.js';

const activeFfmpegProcesses = new Map<string, Set<ChildProcess>>();

export function killFfmpegProcess(taskId?: string): void {
  if (taskId) {
    const procs = activeFfmpegProcesses.get(taskId);
    if (procs) {
      for (const p of procs) {
        try {
          p.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
      activeFfmpegProcesses.delete(taskId);
    }
  } else {
    for (const [, procs] of activeFfmpegProcesses) {
      for (const p of procs) {
        try {
          p.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }
    activeFfmpegProcesses.clear();
  }
}

export interface RenderRowProgress {
  percent: number;
  outTimeSec: number;
  fps: number;
  speed: string;
}

export interface RenderRowOptions {
  taskId?: string;
  stillPaths?: Record<string, string>;
  watermarkPath?: string;
  performanceMode?: 'silent' | 'full';
  videoQuality?: VideoQualityPreset;
  concurrency?: number;
  isCancelled?: () => boolean;
  onProgress?: (progress: RenderRowProgress) => void;
}

export type EncoderType = 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';

export interface RenderRowResult {
  outputPath: string;
  durationSec: number;
  encoderUsed: EncoderType;
  logPath: string;
  elapsedMs: number;
}

function runFfmpegProcess(
  ffmpegPath: string,
  args: string[],
  logPath: string,
  totalDuration: number,
  performanceMode: 'silent' | 'full' = 'full',
  onProgress?: (progress: RenderRowProgress) => void,
  taskId?: string
): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { windowsHide: true });
    if (taskId) {
      let set = activeFfmpegProcesses.get(taskId);
      if (!set) {
        set = new Set();
        activeFfmpegProcesses.set(taskId, set);
      }
      set.add(proc);
    }

    if (proc.pid) {
      try {
        const targetPriority =
          performanceMode === 'silent'
            ? os.constants.priority.PRIORITY_LOW
            : os.constants.priority.PRIORITY_BELOW_NORMAL;
        os.setPriority(proc.pid, targetPriority);
      } catch {
        // ignore
      }
    }

    const logStream = fs.createWriteStream(logPath, { flags: 'a', encoding: 'utf8' });

    logStream.write(`\n=== Execution Started: ${new Date().toISOString()} ===\n`);
    logStream.write(`Command: ${ffmpegPath} ${args.join(' ')}\n\n`);

    let stderr = '';
    let currentFps = 0;
    let currentSpeed = '';

    proc.stdout.on('data', (data) => {
      const text = data.toString();
      const lines = text.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('fps=')) {
          currentFps = parseFloat(trimmed.slice(4)) || 0;
        } else if (trimmed.startsWith('speed=')) {
          currentSpeed = trimmed.slice(6);
        } else if (trimmed.startsWith('out_time_us=')) {
          const us = parseInt(trimmed.slice(12), 10);
          if (!isNaN(us) && totalDuration > 0) {
            const outTimeSec = us / 1_000_000;
            const percent = Math.min(100, Math.round((outTimeSec / totalDuration) * 100));
            onProgress?.({
              percent,
              outTimeSec,
              fps: currentFps,
              speed: currentSpeed,
            });
          }
        }
      }
    });

    proc.stderr.on('data', (data) => {
      const text = data.toString();
      stderr += text;
      if (stderr.length > 16384) {
        stderr = stderr.slice(-16384);
      }
      logStream.write(text);
    });

    proc.on('close', (code) => {
      if (taskId) {
        activeFfmpegProcesses.get(taskId)?.delete(proc);
      }
      logStream.write(`\n=== Process Exited With Code: ${code} ===\n`);
      logStream.end();
      resolve({ code: code ?? -1, stderr });
    });

    proc.on('error', (err) => {
      if (taskId) {
        activeFfmpegProcesses.get(taskId)?.delete(proc);
      }
      logStream.write(`\n=== Spawn Error: ${err.message} ===\n`);
      logStream.end();
      reject(err);
    });
  });
}

export async function renderRowWithFfmpeg(
  spec: RenderSpec,
  options: RenderRowOptions = {}
): Promise<RenderRowResult> {
  const settings = getSettings();
  const ffCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg');
  if (!ffCheck.ok) {
    throw new Error(ffCheck.error);
  }
  const safeFfmpegBin = ffCheck.resolved;
  const startTime = Date.now();

  const outDir = path.dirname(spec.outputPath);
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }

  const baseFileName = path.basename(spec.outputPath, path.extname(spec.outputPath));
  const safeBase = baseFileName.replace(/[<>:"/\\|?*]/g, '_');
  const logPath = path.join(logsDir, `${safeBase}.log`);

  const tempOutDir = path.join(cacheDir, 'temp_out');
  if (!fs.existsSync(tempOutDir)) {
    fs.mkdirSync(tempOutDir, { recursive: true });
  }
  const partPath = path.join(tempOutDir, `${safeBase}_${process.pid}_${Date.now()}.part.mp4`);

  if (fs.existsSync(partPath)) {
    try {
      fs.unlinkSync(partPath);
    } catch {
      // ignore
    }
  }

  const defaultHwEncoder: EncoderType =
    process.platform === 'darwin' ? 'h264_videotoolbox' : 'h264_nvenc';
  const preferredEncoder: EncoderType =
    !settings.encoder || settings.encoder === 'auto' ? defaultHwEncoder : settings.encoder;
  let activeEncoder: EncoderType = preferredEncoder;
  const isSilent = options.performanceMode === 'silent';
  const totalCpus = os.cpus()?.length || 4;
  const currentConcurrency = Math.max(1, Math.min(4, options.concurrency || 1));

  let threads: number;
  const filterThreads = isSilent
    ? Math.min(3, Math.max(2, Math.floor(totalCpus / (currentConcurrency * 4))))
    : Math.min(4, Math.max(2, Math.floor(totalCpus / (currentConcurrency * 2))));

  if (isSilent) {
    const reservedCpus = Math.max(4, Math.floor(totalCpus * 0.5));
    const availableCpus = Math.max(1, totalCpus - reservedCpus);
    threads = Math.max(1, Math.min(4, Math.floor(availableCpus / currentConcurrency)));
  } else {
    threads =
      currentConcurrency > 1
        ? Math.max(2, Math.min(8, Math.floor(totalCpus / currentConcurrency)))
        : Math.min(8, totalCpus);
  }

  const activeQuality: VideoQualityPreset = options.videoQuality || settings.videoQuality || 'high';

  const cleanPartFile = () => {
    if (fs.existsSync(partPath)) {
      try {
        fs.unlinkSync(partPath);
      } catch {
        // ignore
      }
    }
  };

  const isNativeCrashCode = (code: number) =>
    code === 3221225477 || code === 3221225725 || code === -1073741819 || code < 0;

  const useCudaDecode = activeEncoder === 'h264_nvenc';
  const args = buildFfmpegArgs(
    { ...spec, outputPath: partPath },
    {
      encoder: activeEncoder,
      quality: activeQuality,
      stillPaths: options.stillPaths,
      watermarkPath: options.watermarkPath,
      threads,
      inputThreads: 1,
      filterThreads,
      hwDecode: useCudaDecode,
    }
  );

  try {
    let result = await runFfmpegProcess(
      safeFfmpegBin,
      args,
      logPath,
      spec.duration,
      options.performanceMode,
      options.onProgress,
      options.taskId
    );

    if (options.isCancelled?.()) {
      throw new Error('渲染任务已取消');
    }

    if (result.code !== 0 && (useCudaDecode || isNativeCrashCode(result.code))) {
      const wasCrash = isNativeCrashCode(result.code);
      cleanPartFile();
      if (wasCrash) {
        await new Promise((r) => setTimeout(r, 600));
        if (options.isCancelled?.()) {
          throw new Error('渲染任务已取消');
        }
      }
      const safeRetryArgs = buildFfmpegArgs(
        { ...spec, outputPath: partPath },
        {
          encoder: activeEncoder,
          quality: activeQuality,
          stillPaths: options.stillPaths,
          watermarkPath: options.watermarkPath,
          threads: wasCrash ? 1 : threads,
          inputThreads: 1,
          filterThreads: wasCrash ? 1 : filterThreads,
          hwDecode: false,
        }
      );
      result = await runFfmpegProcess(
        safeFfmpegBin,
        safeRetryArgs,
        logPath,
        spec.duration,
        options.performanceMode,
        options.onProgress,
        options.taskId
      );
      if (options.isCancelled?.()) {
        throw new Error('渲染任务已取消');
      }
    }

    if (result.code !== 0 && (activeEncoder === 'h264_nvenc' || activeEncoder === 'h264_videotoolbox')) {
      activeEncoder = 'libx264';
      cleanPartFile();

      const fallbackArgs = buildFfmpegArgs(
        { ...spec, outputPath: partPath },
        {
          encoder: activeEncoder,
          quality: activeQuality,
          stillPaths: options.stillPaths,
          watermarkPath: options.watermarkPath,
          threads: Math.max(1, Math.min(4, threads || 4)),
          inputThreads: 1,
          filterThreads: 1,
          hwDecode: false,
        }
      );

      result = await runFfmpegProcess(
        safeFfmpegBin,
        fallbackArgs,
        logPath,
        spec.duration,
        options.performanceMode,
        options.onProgress,
        options.taskId
      );

      if (result.code !== 0 && !options.isCancelled?.() && isNativeCrashCode(result.code)) {
        cleanPartFile();
        await new Promise((r) => setTimeout(r, 600));
        if (!options.isCancelled?.()) {
          const ultraSafeX264Args = buildFfmpegArgs(
            { ...spec, outputPath: partPath },
            {
              encoder: 'libx264',
              quality: activeQuality,
              stillPaths: options.stillPaths,
              watermarkPath: options.watermarkPath,
              threads: 1,
              inputThreads: 1,
              filterThreads: 1,
              hwDecode: false,
            }
          );
          result = await runFfmpegProcess(
            safeFfmpegBin,
            ultraSafeX264Args,
            logPath,
            spec.duration,
            options.performanceMode,
            options.onProgress,
            options.taskId
          );
        }
      }
    }

    if (options.isCancelled?.()) {
      throw new Error('渲染任务已取消');
    }

    if (result.code !== 0) {
      throw new Error(
        `FFmpeg render failed with exit code ${result.code}. Details in ${logPath}\nStderr summary: ${result.stderr.slice(-500)}`
      );
    }

    if (fs.existsSync(partPath)) {
      if (fs.existsSync(spec.outputPath)) {
        fs.unlinkSync(spec.outputPath);
      }
      try {
        fs.renameSync(partPath, spec.outputPath);
      } catch {
        fs.copyFileSync(partPath, spec.outputPath);
        try {
          fs.unlinkSync(partPath);
        } catch {
          // ignore
        }
      }
    } else {
      throw new Error(`Output file was not generated: ${partPath}`);
    }

    const elapsedMs = Date.now() - startTime;
    return {
      outputPath: spec.outputPath,
      durationSec: spec.duration,
      encoderUsed: activeEncoder,
      logPath,
      elapsedMs,
    };
  } finally {
    if (fs.existsSync(partPath)) {
      try {
        fs.unlinkSync(partPath);
      } catch {
        // ignore
      }
    }
  }
}
