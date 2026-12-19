import { spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RenderSpec, VideoQualityPreset } from '../../shared/types.js';
import { buildFfmpegArgs, type VideoEncoder } from '../../shared/ffmpeg-args.js';
import { validateBinaryPath } from '../routes/settings.js';
import { cacheDir, getSettings, logsDir } from './storage.js';
import { detectGpuCapabilities, resolvePreferredEncoder } from './gpu-probe.js';
import { getOrTranscribeVideoWords } from './transcription.js';
import {
  buildDynamicHighlightAss,
  remapTranscriptWordsToOutput,
} from '../../shared/subtitles-ass.js';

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
  stillCrops?: Record<string, { x: number; y: number; w: number; h: number }>;
  watermarkPath?: string;
  watermarkCrop?: { x: number; y: number; w: number; h: number } | null;
  performanceMode?: 'silent' | 'full';
  videoQuality?: VideoQualityPreset;
  maxFileSizeMB?: number | null;
  concurrency?: number;
  isCancelled?: () => boolean;
  onProgress?: (progress: RenderRowProgress) => void;
}

export type EncoderType = VideoEncoder;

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
    logStream.write(`\n--- FFmpeg Start: ${new Date().toISOString()} ---\n`);
    logStream.write(`CMD: ${ffmpegPath} ${args.join(' ')}\n\n`);

    let stderrBuf = '';
    let lastTime = 0;
    let lastFps = 0;
    let lastSpeed = '';

    const parseTime = (str: string): number => {
      const m = str.match(/(\d{2}):(\d{2}):(\d{2})\.(\d+)/);
      if (!m) return 0;
      const h = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      const s = parseInt(m[3], 10);
      const ms = parseFloat(`0.${m[4]}`);
      return h * 3600 + min * 60 + s + ms;
    };

    const parseLine = (line: string) => {
      if (line.startsWith('out_time_us=')) {
        const us = parseInt(line.slice(12).trim(), 10);
        if (!isNaN(us) && us >= 0) {
          lastTime = us / 1_000_000;
        }
      } else if (line.startsWith('out_time=')) {
        lastTime = parseTime(line.slice(9).trim());
      } else if (line.includes('time=')) {
        const t = parseTime(line);
        if (t > 0) lastTime = t;
      }
      if (line.startsWith('fps=')) {
        lastFps = parseFloat(line.slice(4)) || 0;
      } else if (line.includes('fps=')) {
        const m = line.match(/fps=\s*([\d.]+)/);
        if (m) lastFps = parseFloat(m[1]);
      }
      if (line.startsWith('speed=')) {
        lastSpeed = line.slice(6).trim();
      } else if (line.includes('speed=')) {
        const m = line.match(/speed=\s*([^\s]+)/);
        if (m) lastSpeed = m[1];
      }
      if (onProgress && totalDuration > 0 && lastTime > 0) {
        const pct = Math.min(99, Math.max(1, Math.round((lastTime / totalDuration) * 100)));
        onProgress({ percent: pct, outTimeSec: lastTime, fps: lastFps, speed: lastSpeed });
      }
    };

    proc.stdout.on('data', (data) => {
      const text = data.toString();
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) parseLine(line.trim());
      }
    });

    proc.stderr.on('data', (data) => {
      const text = data.toString();
      stderrBuf += text;
      if (stderrBuf.length > 12000) stderrBuf = stderrBuf.slice(-12000);
      logStream.write(text);
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) parseLine(line.trim());
      }
    });

    proc.on('close', (code) => {
      if (taskId) {
        activeFfmpegProcesses.get(taskId)?.delete(proc);
      }
      logStream.write(`\n--- FFmpeg Exit Code: ${code} ---\n`);
      logStream.end();
      resolve({ code: code ?? -1, stderr: stderrBuf });
    });

    proc.on('error', (err) => {
      if (taskId) {
        activeFfmpegProcesses.get(taskId)?.delete(proc);
      }
      logStream.write(`\n--- FFmpeg Process Error: ${err.message} ---\n`);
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

  const configuredEncoder = settings.encoder || 'auto';
  let activeEncoder: VideoEncoder = 'libx264';
  let nvencBRef = true;
  let videotoolboxQ = true;

  if (configuredEncoder === 'libx264') {
    activeEncoder = 'libx264';
    nvencBRef = false;
    videotoolboxQ = false;
  } else {
    const gpuCaps = await detectGpuCapabilities(safeFfmpegBin);
    const resolvedEnc = resolvePreferredEncoder(configuredEncoder, gpuCaps);
    activeEncoder = resolvedEnc.encoder;
    nvencBRef = resolvedEnc.nvencBRef;
    videotoolboxQ = resolvedEnc.videotoolboxQ;
    if (activeEncoder === 'libx264') {
      console.log(
        `[FFmpeg] 未检测到可用硬件编码器（配置=${configuredEncoder}），直接启用 CPU libx264 兼容编码`
      );
    }
  }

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

  let subtitleAssPath: string | null = null;
  if (spec.dynamicSubtitles?.enabled && spec.long.path && !spec.long.info?.isImage) {
    try {
      const tr = await getOrTranscribeVideoWords(spec.long.path);
      const remapped = remapTranscriptWordsToOutput(tr.transcript.words, {
        trimStart: spec.long.trimStart ?? 0,
        trimEnd: spec.long.trimEnd ?? null,
        speed: spec.long.speed ?? 1,
        delaySec: spec.long.delaySec ?? 0,
        maxDuration: spec.duration,
      });
      if (remapped.length > 0) {
        const assContent = buildDynamicHighlightAss(
          remapped,
          spec.dynamicSubtitles,
          spec.width,
          spec.height
        );
        subtitleAssPath = path.join(tempOutDir, `${safeBase}_${process.pid}_${Date.now()}.sub.ass`);
        fs.writeFileSync(subtitleAssPath, assContent, 'utf-8');
      }
    } catch (subErr: any) {
      console.warn(`[FFmpeg] 动态字幕生成失败，已跳过字幕继续导出: ${subErr?.message || subErr}`);
    }
  }

  const cleanSubAssFile = () => {
    if (subtitleAssPath && fs.existsSync(subtitleAssPath)) {
      try {
        fs.unlinkSync(subtitleAssPath);
      } catch {
        // ignore
      }
    }
  };

  const useHwDecode = activeEncoder === 'h264_nvenc' || activeEncoder === 'h264_videotoolbox';

  // 防呆兜底校验：绝不允许任何 *_trim.png 在缺失对应 stillCrop 时传入 FFmpeg
  const safeStillPaths: Record<string, string> = { ...(options.stillPaths || {}) };
  const safeStillCrops: Record<string, { x: number; y: number; w: number; h: number }> = {
    ...(options.stillCrops || {}),
  };
  for (const [layerId, pngPath] of Object.entries(safeStillPaths)) {
    if (pngPath && /_trim\.png$/i.test(pngPath) && !safeStillCrops[layerId]) {
      const baseNoTrim = pngPath.replace(/_trim\.png$/i, '');
      const cropMetaPath = `${baseNoTrim}.crop.json`;
      const fullPngPath = `${baseNoTrim}.png`;
      let recovered = false;
      if (fs.existsSync(cropMetaPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(cropMetaPath, 'utf8'));
          if (
            parsed &&
            typeof parsed.x === 'number' &&
            typeof parsed.y === 'number' &&
            typeof parsed.w === 'number' &&
            typeof parsed.h === 'number' &&
            parsed.w > 0 &&
            parsed.h > 0
          ) {
            safeStillCrops[layerId] = { x: parsed.x, y: parsed.y, w: parsed.w, h: parsed.h };
            recovered = true;
          }
        } catch {}
      }
      if (!recovered && fs.existsSync(fullPngPath)) {
        safeStillPaths[layerId] = fullPngPath;
      }
    }
  }
  let safeWatermarkPath = options.watermarkPath;
  let safeWatermarkCrop = options.watermarkCrop;
  if (safeWatermarkPath && /_trim\.png$/i.test(safeWatermarkPath) && !safeWatermarkCrop) {
    const baseNoTrim = safeWatermarkPath.replace(/_trim\.png$/i, '');
    const cropMetaPath = `${baseNoTrim}.crop.json`;
    const fullPngPath = `${baseNoTrim}.png`;
    let recovered = false;
    if (fs.existsSync(cropMetaPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(cropMetaPath, 'utf8'));
        if (
          parsed &&
          typeof parsed.x === 'number' &&
          typeof parsed.y === 'number' &&
          typeof parsed.w === 'number' &&
          typeof parsed.h === 'number' &&
          parsed.w > 0 &&
          parsed.h > 0
        ) {
          safeWatermarkCrop = { x: parsed.x, y: parsed.y, w: parsed.w, h: parsed.h };
          recovered = true;
        }
      } catch {}
    }
    if (!recovered && fs.existsSync(fullPngPath)) {
      safeWatermarkPath = fullPngPath;
    }
  }

  const args = buildFfmpegArgs(
    { ...spec, outputPath: partPath },
    {
      encoder: activeEncoder,
      quality: activeQuality,
      stillPaths: safeStillPaths,
      stillCrops: safeStillCrops,
      watermarkPath: safeWatermarkPath,
      watermarkCrop: safeWatermarkCrop,
      threads,
      inputThreads: 1,
      filterThreads,
      hwDecode: useHwDecode,
      nvencBRef,
      videotoolboxQ,
      maxFileSizeMB: options.maxFileSizeMB,
      subtitleAssPath,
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

    if (result.code !== 0 && (useHwDecode || isNativeCrashCode(result.code))) {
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
          stillPaths: safeStillPaths,
          stillCrops: safeStillCrops,
          watermarkPath: safeWatermarkPath,
          watermarkCrop: safeWatermarkCrop,
          threads: wasCrash ? 1 : threads,
          inputThreads: 1,
          filterThreads: wasCrash ? 1 : filterThreads,
          hwDecode: false,
          nvencBRef: false,
          videotoolboxQ: false,
          maxFileSizeMB: options.maxFileSizeMB,
          subtitleAssPath,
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
          stillPaths: safeStillPaths,
          stillCrops: safeStillCrops,
          watermarkPath: safeWatermarkPath,
          watermarkCrop: safeWatermarkCrop,
          threads: Math.max(2, Math.min(8, threads || 4)),
          inputThreads: 1,
          filterThreads: Math.max(1, Math.min(4, filterThreads || 2)),
          hwDecode: false,
          maxFileSizeMB: options.maxFileSizeMB,
          subtitleAssPath,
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
              stillPaths: safeStillPaths,
              stillCrops: safeStillCrops,
              watermarkPath: safeWatermarkPath,
              watermarkCrop: safeWatermarkCrop,
              threads: 1,
              inputThreads: 1,
              filterThreads: 1,
              hwDecode: false,
              maxFileSizeMB: options.maxFileSizeMB,
              subtitleAssPath,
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

    if (
      options.maxFileSizeMB &&
      options.maxFileSizeMB > 0 &&
      fs.existsSync(partPath) &&
      !options.isCancelled?.()
    ) {
      const limitBytes = options.maxFileSizeMB * 1024 * 1024;
      const actualBytes = fs.statSync(partPath).size;
      if (actualBytes > limitBytes) {
        const safeDuration = Math.max(1, spec.duration);
        const targetBytes = limitBytes * 0.93;
        const audioKbps = activeQuality === 'ultra' ? 256 : activeQuality === 'fast' ? 160 : 192;
        const totalTargetKbps = (targetBytes * 8) / (safeDuration * 1000);
        const videoTargetKbps = Math.max(280, Math.floor(totalTargetKbps - audioKbps));
        const videoMaxRateKbps = Math.max(300, Math.floor(videoTargetKbps * 1.06));
        const videoBufsizeKbps = Math.max(600, Math.round(videoMaxRateKbps * 1.4));
        const shrinkPartPath = path.join(
          path.dirname(partPath),
          `.${safeBase}_${process.pid}_${Date.now()}.shrink.mp4`
        );
        const shrinkVideoArgs: string[] =
          activeEncoder === 'h264_nvenc'
            ? [
                '-c:v', 'h264_nvenc',
                '-preset', 'p6',
                '-tune', 'hq',
                '-rc', 'vbr',
                '-b:v', `${videoTargetKbps}k`,
                '-maxrate', `${videoMaxRateKbps}k`,
                '-bufsize', `${videoBufsizeKbps}k`,
                '-rc-lookahead', '24',
                '-multipass', 'fullres',
                '-spatial-aq', '1',
                '-temporal-aq', '1',
                '-profile:v', 'high',
                '-pix_fmt', 'yuv420p',
              ]
            : activeEncoder === 'h264_videotoolbox'
            ? [
                '-c:v', 'h264_videotoolbox',
                '-b:v', `${videoTargetKbps}k`,
                '-maxrate', `${videoMaxRateKbps}k`,
                '-bufsize', `${videoBufsizeKbps}k`,
                '-allow_sw', '1',
                '-profile:v', 'high',
                '-pix_fmt', 'yuv420p',
              ]
            : [
                '-c:v', 'libx264',
                '-preset', 'medium',
                '-b:v', `${videoTargetKbps}k`,
                '-maxrate', `${videoMaxRateKbps}k`,
                '-bufsize', `${videoBufsizeKbps}k`,
                '-profile:v', 'high',
                '-pix_fmt', 'yuv420p',
              ];
        const shrinkArgs: string[] = [
          '-y',
          '-hide_banner',
          '-loglevel', 'warning',
          '-progress', 'pipe:2',
          '-i', partPath,
          '-map', '0:v:0',
          '-map', '0:a?',
          ...shrinkVideoArgs,
          '-c:a', 'copy',
          '-movflags', '+faststart',
          shrinkPartPath,
        ];
        try {
          const shrinkRes = await runFfmpegProcess(
            safeFfmpegBin,
            shrinkArgs,
            logPath,
            spec.duration,
            options.performanceMode,
            options.onProgress,
            options.taskId
          );
          if (shrinkRes.code === 0 && fs.existsSync(shrinkPartPath)) {
            try {
              fs.unlinkSync(partPath);
            } catch {}
            fs.renameSync(shrinkPartPath, partPath);
          }
        } finally {
          if (fs.existsSync(shrinkPartPath)) {
            try {
              fs.unlinkSync(shrinkPartPath);
            } catch {}
          }
        }
      }
    }

    if (fs.existsSync(partPath)) {
      if (fs.existsSync(spec.outputPath)) {
        try {
          await fs.promises.unlink(spec.outputPath);
        } catch {}
      }
      try {
        await fs.promises.rename(partPath, spec.outputPath);
      } catch {
        await fs.promises.copyFile(partPath, spec.outputPath);
        try {
          await fs.promises.unlink(partPath);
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
    cleanSubAssFile();
    if (fs.existsSync(partPath)) {
      try {
        fs.unlinkSync(partPath);
      } catch {
        // ignore
      }
    }
  }
}
