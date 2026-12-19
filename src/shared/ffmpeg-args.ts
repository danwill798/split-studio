import { RenderSpec, VideoQualityPreset } from './types.js';
import { evenCeil, evenFloor } from './layout.js';
import { isImagePath } from './resolve.js';
import { getEnhanceFfmpegFilter } from './video-enhance.js';
import { isVideoMediaPath, isGifMediaPath, isStaticImageMediaPath } from './media-layer.js';
import { buildStageFfmpegExprs, StageSegmentSpec } from './stage-segments.js';
import { buildFfmpegLayerAnimSpec } from './layer-anim.js';
import { escapeFfmpegFilterPath } from './subtitles-ass.js';

import { loopRange, shouldPingPong } from './loop-mode.js';
export { shouldPingPong, PINGPONG_MAX_SNIPPET_SEC } from './loop-mode.js';

const FPS = 30;
const SAMPLES_PER_FRAME = 1600; // 48000 / 30
const f3 = (x: number) => Number(x.toFixed(3));

/**
 * 构建兼容全版本 FFmpeg 的保音调音频倍速滤镜链（不限制 2 倍上限）：
 * 当 speed > 2.0 时自动串联多个 atempo=2.0，speed < 0.5 时串联 atempo=0.5。
 */
export function buildAtempoChain(speed: number): string {
  if (!Number.isFinite(speed) || speed <= 0 || Math.abs(speed - 1) < 0.002) return '';
  const parts: string[] = [];
  let rem = Math.max(0.25, Math.min(100, speed));
  while (rem > 2.0 + 1e-4) {
    parts.push('atempo=2.0000');
    rem /= 2.0;
  }
  while (rem < 0.5 - 1e-4) {
    parts.push('atempo=0.5000');
    rem /= 0.5;
  }
  if (Math.abs(rem - 1) >= 0.0005 || parts.length === 0) {
    parts.push(`atempo=${rem.toFixed(4)}`);
  }
  return parts.join(',');
}

/** 循环片段的帧数 N（音视频共用同一个 N，保证每个循环周期严格等长、长时间播放也不漂移） */
export function snippetFrameCount(start: number, end: number): number {
  return Math.max(2, Math.round((end - start) * FPS));
}

/** 片段起点对齐到帧边界（视频 trim 实际取到的第一帧时刻），音频从同一时刻开始 */
function frameAlignedStart(start: number): number {
  return Math.ceil(start * FPS - 1e-6) / FPS;
}

/**
 * 精确取 N 帧：多取 0.2s 再按帧数截断；素材结尾不足时克隆尾帧补齐。
 * 显式 end 也保证了即便输入带 -stream_loop -1，该分支一定会 EOF（reverse / loop 不会卡死）。
 */
function exactFramesTail(start: number, end: number, n: number): string {
  return (
    `trim=start=${f3(start)}:end=${f3(end + 0.2)},setpts=PTS-STARTPTS,` +
    `tpad=stop_mode=clone:stop_duration=0.2,trim=end_frame=${n},settb=1/${FPS},setpts=N`
  );
}

/**
 * 截取片段 / 往返乒乓 的视频循环尾段（接在 [in:v]...format=yuv420p 之后）。
 * - 正向：N 帧精确循环
 * - 往返：正放丢首帧 + 倒放丢首帧，去掉折返点与接缝处的重复帧，周期 2N-2 帧，无停顿无跳帧
 */
function loopVideoTail(id: string, start: number, end: number, targetDur: number, pingPong: boolean): string {
  const n = snippetFrameCount(start, end);
  const head = exactFramesTail(start, end, n);
  const tail = `trim=duration=${f3(targetDur)},setpts=PTS-STARTPTS`;
  if (!pingPong) return `${head},loop=loop=-1:size=${n}:start=0,settb=1/${FPS},setpts=N,${tail}`;
  return (
    `${head},split=2[ppf_${id}][ppr_${id}];` +
    `[ppf_${id}]trim=start_frame=1,settb=1/${FPS},setpts=N[ppfa_${id}];` +
    `[ppr_${id}]reverse,trim=start_frame=1,settb=1/${FPS},setpts=N[pprb_${id}];` +
    `[ppfa_${id}][pprb_${id}]concat=n=2:v=1:a=0,settb=1/${FPS},setpts=N,loop=loop=-1:size=${2 * n - 2}:start=0,settb=1/${FPS},setpts=N,${tail}`
  );
}

/**
 * 与 loopVideoTail（正向）严格同周期的音频循环尾段（接在 aresample=48000,aformat,volume 之后）。
 * 截取同一区间的原声，按 N 帧时长 (N×1600 采样) 精确循环 → 口型对齐、长时间播放不漂移。
 * 往返乒乓模式在解析层已把循环段音量置 0，不会走到这里。
 */
function loopAudioTail(start: number, end: number, targetDur: number): string {
  const n = snippetFrameCount(start, end);
  const len = n * SAMPLES_PER_FRAME;
  return (
    `atrim=start=${f3(frameAlignedStart(start))}:duration=${f3(n / FPS)},asetpts=PTS-STARTPTS,` +
    `apad=whole_len=${len},atrim=end_sample=${len},aloop=loop=-1:size=${len},` +
    `atrim=0:${f3(targetDur)},asetpts=PTS-STARTPTS`
  );
}

/** 片段是否需要走「精确循环」（截取了区间，或启用往返乒乓） */
function isTrimmedLoop(l: { path?: string; info?: { isImage?: boolean } | null; trimStart?: number | null; trimEnd?: number | null }): boolean {
  if (!l.path || isImagePath(l.path) || l.info?.isImage) return false;
  return (l.trimStart !== null && l.trimStart !== undefined) || (l.trimEnd !== null && l.trimEnd !== undefined);
}

/** 源尺寸已等于目标缩放尺寸时跳过无意义的软件 scale，省去每帧 CPU 重采样 */
function optScaleSeg(
  scaledW: number,
  scaledH: number,
  srcW?: number | null,
  srcH?: number | null,
  flags = 'bicubic'
): string {
  if (srcW && srcH && scaledW === srcW && scaledH === srcH) return '';
  return `,scale=${scaledW}:${scaledH}:flags=${flags}`;
}

export type VideoEncoder = 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';

export interface FfmpegBuildOptions {
  encoder: VideoEncoder;
  quality?: VideoQualityPreset;
  stillPaths?: Record<string, string>; // layerId -> 生成好的透明 PNG 路径
  /** 可选：静态卡片 PNG 紧致裁剪包围盒，大幅缩小 overlay 逐帧混合面积 */
  stillCrops?: Record<string, { x: number; y: number; w: number; h: number }>;
  watermarkPath?: string; // 预渲染的透明水印 PNG 路径
  /** 可选：水印 PNG 紧致裁剪包围盒 */
  watermarkCrop?: { x: number; y: number; w: number; h: number } | null;
  threads?: number;
  inputThreads?: number; // 每路输入解码线程数（默认 1，彻底避免 Windows pthreads 版 FFmpeg H.264/PNG 帧级多线程解码 0xC0000005 崩溃）
  filterThreads?: number;
  hwDecode?: boolean; // 是否对非透明主/副视频输入启用硬件解码 (-hwaccel cuda / -hwaccel videotoolbox)
  /** 是否允许在 h264_nvenc 下启用 -b_ref_mode middle（默认 true；老款 GTX 10 系 Pascal 显卡传 false 自动省略） */
  nvencBRef?: boolean;
  /** 是否允许在 h264_videotoolbox 下启用 -q:v 质量模式（默认 true；Intel Mac 或旧版 FFmpeg 传 false 自动改用 -b:v 码率模式） */
  videotoolboxQ?: boolean;
  /** 可选导出体积上限（单位 MB，例如 128 表示确保导出 MP4 严格控制在 128MB 以内） */
  maxFileSizeMB?: number | null;
  /** 可选动态高亮英文字幕 ASS 文件路径（由 libass 原生极速烧录） */
  subtitleAssPath?: string | null;
}

export interface FileSizeBitrateCap {
  applied: boolean;
  videoTargetKbps: number | null;
  videoMaxRateKbps: number;
  videoBufsizeKbps: number;
  audioKbps: number;
}

/**
 * 根据目标时长与体积上限（如 128MB）计算动态视频/音频码率上限。
 * 预留 6% 容器封装与 VBR 波动安全余量，确保成片严格小于 maxFileSizeMB；
 * 短视频在默认画质档下本就不会超标时返回 applied=false，不损失画质。
 */
export function computeBitrateCapForMaxSizeMB(
  durationSec: number,
  maxFileSizeMB: number | null | undefined,
  defaultMaxRateKbps: number,
  defaultAudioKbps: number
): FileSizeBitrateCap | null {
  if (typeof maxFileSizeMB !== 'number' || !Number.isFinite(maxFileSizeMB) || maxFileSizeMB <= 0) {
    return null;
  }
  const safeDuration = Math.max(1, durationSec);
  // 预留 6% 封装与波动安全余量（128MB -> 目标约 120.3 MiB / 126.2 MB），严格控制在上限以内
  const safeBytes = maxFileSizeMB * 1024 * 1024 * 0.94;
  const totalBudgetKbps = (safeBytes * 8) / (safeDuration * 1000);
  const audioKbps =
    totalBudgetKbps < 600
      ? Math.min(defaultAudioKbps, 96)
      : totalBudgetKbps < 1200
      ? Math.min(defaultAudioKbps, 128)
      : defaultAudioKbps;
  const videoMaxRateKbps = Math.max(300, Math.floor(totalBudgetKbps - audioKbps));
  if (videoMaxRateKbps >= defaultMaxRateKbps) {
    return {
      applied: false,
      videoTargetKbps: null,
      videoMaxRateKbps: defaultMaxRateKbps,
      videoBufsizeKbps: defaultMaxRateKbps * 2,
      audioKbps: defaultAudioKbps,
    };
  }
  return {
    applied: true,
    videoTargetKbps: Math.max(280, Math.floor(videoMaxRateKbps * 0.92)),
    videoMaxRateKbps,
    videoBufsizeKbps: Math.max(600, Math.round(videoMaxRateKbps * 1.5)),
    audioKbps,
  };
}

export interface FileSizeQualityAssessment {
  level: 'good' | 'ok' | 'low';
  videoKbps: number;
  recommendedMinMB: number;
  durationSec: number;
}

/**
 * 评估指定体积上限（MB）在给定最长视频时长（秒）下的 1080P 30fps 实际画质档位：
 * - good (>= 2000 kbps): 肉眼几乎无损，文字锐利、人脸通透
 * - ok   (1300 ~ 1999 kbps): 手机端清晰可用，暗部/复杂画面略有压缩感
 * - low  (< 1300 kbps): 码率偏低，暗部与动态细节容易发糊，给出推荐安全下限 MB
 */
export function evaluateMaxFileSizeQuality(
  maxFileSizeMB: number,
  durationSec: number
): FileSizeQualityAssessment {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? Math.max(10, durationSec) : 180;
  const cap = computeBitrateCapForMaxSizeMB(safeDur, maxFileSizeMB, 999_999, 160);
  const videoKbps = cap ? cap.videoMaxRateKbps : 22_000;
  // 按 1800 kbps 视频 + 160 kbps 音频 + 6% 容器余量反算该时长的保清晰度推荐最小 MB
  const recommendedMinMB = Math.max(
    10,
    Math.ceil(((1800 + 160) * safeDur * 1000) / (8 * 1024 * 1024 * 0.94))
  );
  const level: 'good' | 'ok' | 'low' =
    videoKbps >= 2000 ? 'good' : videoKbps >= 1300 ? 'ok' : 'low';
  return {
    level,
    videoKbps,
    recommendedMinMB,
    durationSec: safeDur,
  };
}

export function buildFfmpegArgs(
  spec: RenderSpec,
  options: FfmpegBuildOptions
): string[] {
  const { encoder, quality = 'high', stillPaths = {} } = options;
  const T = Number(spec.duration.toFixed(3));
  const W = spec.width || 1080;
  const H = spec.height || 1920;
  const inputs: string[] = [];
  const filterChains: string[] = [];
  let nextInputIdx = 0;
  // 记录可安全启用 CUDA GPU 硬解 (-hwaccel cuda) 的非透明主/副视频输入索引，跳过图片/GIF/PNG 贴纸
  const hwDecodableInputIndices = new Set<number>();
  const markHwVideoInput = (idx: number, filePath?: string | null, info?: { isImage?: boolean } | null) => {
    if (!filePath || isImagePath(filePath) || info?.isImage || isGifMediaPath(filePath)) return;
    hwDecodableInputIndices.add(idx);
  };
  let pingPongId = 0;
  /**
   * 多片段拼接时的音频排期（由视频排期同步生成，保证每段声音与画面严格对齐）：
   * offset = 该段画面在输出中「本地 0 秒」比段起点提前的时长（叠化过渡导致），音频需跳过同样的长度
   */
  type MultiClipAudioSeg = {
    inputIdx: number;
    path: string;
    info: RenderSpec['short']['loop']['info'];
    volume: number;
    trimStart: number | null;
    trimEnd: number | null;
    snippetDur: number;
    dur: number;
    offset: number;
    needLoop: boolean;
  };
  let multiClipAudioPlan: { segs: MultiClipAudioSeg[]; cycleSec: number | null } | null = null;
  let longMultiClipAudioPlan: { segs: MultiClipAudioSeg[]; cycleSec: number | null } | null = null;

  const isSingleGrid =
    spec.layout === 'grid' && Array.isArray(spec.gridCells) && spec.gridCells.length === 1;
  const isSingle = spec.layout === 'single' || isSingleGrid;

  // 主视频画质与色彩增强滤镜 (如智能自适应通透 eq=gamma=1.16:contrast=1.06:saturation=1.14)
  const longEnhanceFilter = getEnhanceFfmpegFilter(spec.long.enhance);
  const longEnhanceStr = longEnhanceFilter ? `,${longEnhanceFilter}` : '';

  // 副视频画质与色彩增强滤镜 (如智能自适应通透 eq=gamma=1.16:contrast=1.06:saturation=1.14)
  const shortEnhanceFilter = getEnhanceFfmpegFilter(spec.short.enhance);
  const shortEnhanceStr = shortEnhanceFilter ? `,${shortEnhanceFilter}` : '';

  const introPlaySec = Number((spec.short.intro?.playSec || 0).toFixed(3));
  const outroPlaySec = Number((spec.short.outro?.playSec || 0).toFixed(3));
  const delaySec = Number((spec.long.delaySec ?? introPlaySec).toFixed(3));
  const padEndSec = Number((spec.long.padEndSec ?? outroPlaySec).toFixed(3));
  const longPlaySec = Number(
    (spec.long.playSec ?? Math.max(0, T - delaySec - padEndSec)).toFixed(3)
  );
  const loopPlaySec = Number(
    (spec.short.loop.playSec ?? Math.max(0, T - introPlaySec - outroPlaySec)).toFixed(3)
  );

  // 1. 输入 0: 长视频 / 左侧视频 / 主视频 (如果是静态图片，使用 -loop 1 以 30fps 循环输入)
  const isLongImage = isImagePath(spec.long.path) || Boolean(spec.long.info?.isImage);
  const longDurSec = spec.long.info?.durationSec ?? 0;
  const isLongTrimmed =
    (spec.long.trimStart !== null && spec.long.trimStart !== undefined) ||
    (spec.long.trimEnd !== null && spec.long.trimEnd !== undefined);
  const longTrimStart = Math.max(0, spec.long.trimStart ?? 0);
  const longTrimEnd =
    spec.long.trimEnd !== null &&
    spec.long.trimEnd !== undefined &&
    spec.long.trimEnd > longTrimStart
      ? longDurSec > 0
        ? Math.min(longDurSec, spec.long.trimEnd)
        : spec.long.trimEnd
      : longDurSec;
  const longSourceSpan = longDurSec > 0 ? Math.max(0.1, longTrimEnd - longTrimStart) : 0;
  // 主视频倍速（仅作用于主视频画面与原声，不限制 2 倍上限，绝不影响反应副视频）
  const longSpeed =
    !isLongImage &&
    typeof spec.long.speed === 'number' &&
    Number.isFinite(spec.long.speed) &&
    Math.abs(spec.long.speed - 1) >= 0.002
      ? Math.max(0.25, Math.min(100, spec.long.speed))
      : 1;
  const longScaledSpan = longSourceSpan > 0 ? longSourceSpan / longSpeed : 0;
  const needLongLoop =
    !isLongImage &&
    Boolean(spec.long.path) &&
    longScaledSpan > 0 &&
    longPlaySec > longScaledSpan + 0.05;
  const hasExtraLongClips = Boolean(spec.long.extraClips && spec.long.extraClips.length > 0);
  const needLongStreamLoop = needLongLoop && !isLongTrimmed && !hasExtraLongClips;
  if (isLongImage) {
    inputs.push('-loop', '1', '-framerate', '30', '-t', String(T), '-i', spec.long.path);
  } else if (needLongStreamLoop) {
    inputs.push('-stream_loop', '-1', '-i', spec.long.path);
  } else {
    inputs.push('-i', spec.long.path);
  }
  const idxLong = nextInputIdx++;
  markHwVideoInput(idxLong, spec.long.path, spec.long.info);

  // 1.1 输入: 主视频多片段延续 (spec.long.extraClips)
  const extraLongClipInputs: Array<{
    clip: NonNullable<RenderSpec['long']['extraClips']>[number];
    inputIdx: number;
  }> = [];
  if (hasExtraLongClips && spec.long.extraClips) {
    for (const ec of spec.long.extraClips) {
      if (!ec.path) continue;
      const isEcImg = isImagePath(ec.path) || Boolean(ec.info?.isImage);
      if (isEcImg) {
        inputs.push('-loop', '1', '-framerate', '30', '-t', String(T), '-i', ec.path);
      } else {
        inputs.push('-i', ec.path);
      }
      const ecIdx = nextInputIdx++;
      markHwVideoInput(ecIdx, ec.path, ec.info);
      extraLongClipInputs.push({ clip: ec, inputIdx: ecIdx });
    }
  }

  // 2. 输入: 短视频前置开场段 (如有且播放时长 > 0)
  let idxIntro = -1;
  if (spec.short.intro && introPlaySec > 0 && spec.short.intro.path) {
    const isIntroImg = isImagePath(spec.short.intro.path) || Boolean(spec.short.intro.info?.isImage);
    if (isIntroImg) {
      inputs.push('-loop', '1', '-framerate', '30', '-t', String(introPlaySec + 2), '-i', spec.short.intro.path);
    } else {
      inputs.push('-i', spec.short.intro.path);
    }
    idxIntro = nextInputIdx++;
    markHwVideoInput(idxIntro, spec.short.intro.path, spec.short.intro.info);
  }

  // 3. 输入: 短视频正文循环段 (如果正文循环时长 > 0 才需要引入)
  let idxLoop = -1;
  const loopNeeded = !isSingle && loopPlaySec > 0.001;
  const isShortLoopImage = isImagePath(spec.short.loop.path) || Boolean(spec.short.loop.info?.isImage);
  const shortLoopDurSec = spec.short.loop.info?.durationSec ?? 0;
  const shortLoopAudioNeeded =
    (spec.short.loop.volume ?? 0) > 0 && Boolean(spec.short.loop.info?.hasAudio);
  const hasExtraLoopClips = Boolean(spec.short.extraClips && spec.short.extraClips.length > 0);
  // 往返乒乓且无需原声：只解码一遍进内存往返；需要原声时仍用 -stream_loop 保证音频循环（视频侧有显式 trim end，不会卡死）
  const isShortLoopPingPong = shouldPingPong(spec.short.loop) && !shortLoopAudioNeeded;
  // 若副视频静音（反应视频常见场景）且时长 <= 15s 且短于目标播放时长，只读取解码缩放 1 遍，在滤镜内存中 loop 复用，避免整条视频重复解码缩放数千帧
  const useInMemShortLoop =
    !isShortLoopImage &&
    !shortLoopAudioNeeded &&
    !hasExtraLoopClips &&
    shortLoopDurSec > 0 &&
    shortLoopDurSec <= 15 &&
    shortLoopDurSec < loopPlaySec;
  if (loopNeeded && spec.short.loop.path) {
    if (isShortLoopImage) {
      // 静态图副素材只解码 1 帧，在滤镜中单次 scale/crop 后再内存 loop，彻底避免整条视频逐帧重复缩放数千次
      inputs.push('-i', spec.short.loop.path);
    } else if (useInMemShortLoop || isShortLoopPingPong) {
      inputs.push('-i', spec.short.loop.path);
    } else {
      inputs.push('-stream_loop', '-1', '-i', spec.short.loop.path);
    }
    idxLoop = nextInputIdx++;
    markHwVideoInput(idxLoop, spec.short.loop.path, spec.short.loop.info);
  }

  // 3.1 输入: 2号副视频多片段延续 (short.extraClips)
  const extraClipInputs: Array<{
    clip: NonNullable<RenderSpec['short']['extraClips']>[number];
    inputIdx: number;
  }> = [];
  if (loopNeeded && spec.short.extraClips && spec.short.extraClips.length > 0) {
    for (const ec of spec.short.extraClips) {
      if (!ec.path) continue;
      const isEcImg = isImagePath(ec.path) || Boolean(ec.info?.isImage);
      const isEcPingPong = shouldPingPong(ec) && !((ec.volume ?? 0) > 0 && ec.info?.hasAudio);
      if (isEcImg) {
        inputs.push('-i', ec.path);
      } else if (isEcPingPong) {
        inputs.push('-i', ec.path);
      } else {
        inputs.push('-stream_loop', '-1', '-i', ec.path);
      }
      const ecIdx = nextInputIdx++;
      markHwVideoInput(ecIdx, ec.path, ec.info);
      extraClipInputs.push({ clip: ec, inputIdx: ecIdx });
    }
  }

  // 3.2 输入: 短视频后置收尾段 (如有且播放时长 > 0)
  let idxOutro = -1;
  if (spec.short.outro && outroPlaySec > 0 && spec.short.outro.path) {
    const isOutroImg = isImagePath(spec.short.outro.path) || Boolean(spec.short.outro.info?.isImage);
    if (isOutroImg) {
      inputs.push('-loop', '1', '-framerate', '30', '-t', String(outroPlaySec + 2), '-i', spec.short.outro.path);
    } else {
      inputs.push('-i', spec.short.outro.path);
    }
    idxOutro = nextInputIdx++;
    markHwVideoInput(idxOutro, spec.short.outro.path, spec.short.outro.info);
  }

  // 3.5 输入: 三分屏 / 多格分屏 第 2 路副视频 (如果有)
  let idxLoopRight = -1;
  const isRightLoopImage = isImagePath(spec.shortRight?.loop?.path) || Boolean(spec.shortRight?.loop?.info?.isImage);
  const rightLoopDurSec = spec.shortRight?.loop?.info?.durationSec ?? 0;
  const rightLoopAudioNeeded =
    (spec.shortRight?.loop?.volume ?? 0) > 0 && Boolean(spec.shortRight?.loop?.info?.hasAudio);
  const isRightPingPong = shouldPingPong(spec.shortRight?.loop);
  const isRightPingPongInput = isRightPingPong && !rightLoopAudioNeeded;
  const useInMemRightLoop =
    !isRightLoopImage &&
    !rightLoopAudioNeeded &&
    rightLoopDurSec > 0 &&
    rightLoopDurSec <= 15 &&
    rightLoopDurSec < T;
  if ((spec.layout === 'split3' || spec.layout === 'grid') && spec.shortRight?.loop?.path) {
    if (isRightLoopImage) {
      // 静态图副素材只解码 1 帧，在滤镜中单次 scale/crop 后再内存 loop
      inputs.push('-i', spec.shortRight.loop.path);
    } else if (useInMemRightLoop || isRightPingPongInput) {
      inputs.push('-i', spec.shortRight.loop.path);
    } else {
      inputs.push('-stream_loop', '-1', '-i', spec.shortRight.loop.path);
    }
    idxLoopRight = nextInputIdx++;
    markHwVideoInput(idxLoopRight, spec.shortRight.loop.path, spec.shortRight.loop.info);
  }

  // 3.6 输入: 自由切割多格分屏 (grid) 下第 3、第 4 及更多副视频
  const extraShortInputs: Array<{
    item: NonNullable<RenderSpec['extraShorts']>[number];
    inputIdx: number;
    useInMemLoop?: boolean;
  }> = [];
  if (spec.layout === 'grid' && spec.extraShorts && spec.extraShorts.length > 0) {
    for (const item of spec.extraShorts) {
      if (item.loop?.path) {
        const isExImg = isImagePath(item.loop.path) || Boolean(item.loop.info?.isImage);
        const exDurSec = item.loop.info?.durationSec ?? 0;
        const exAudioNeeded =
          (item.loop.volume ?? 0) > 0 && Boolean(item.loop.info?.hasAudio);
        const isExPingPongInput = shouldPingPong(item.loop) && !exAudioNeeded;
        const useInMemExLoop =
          !isExImg &&
          !exAudioNeeded &&
          exDurSec > 0 &&
          exDurSec <= 15 &&
          exDurSec < T;
        if (isExImg) {
          inputs.push('-i', item.loop.path);
        } else if (useInMemExLoop || isExPingPongInput) {
          inputs.push('-i', item.loop.path);
        } else {
          inputs.push('-stream_loop', '-1', '-i', item.loop.path);
        }
        const exIdx = nextInputIdx++;
        markHwVideoInput(exIdx, item.loop.path, item.loop.info);
        extraShortInputs.push({ item, inputIdx: exIdx, useInMemLoop: useInMemExLoop });
      } else {
        extraShortInputs.push({ item, inputIdx: -1, useInMemLoop: false });
      }
    }
  }

  // 3.9 输入: 时序分段全屏段（开场 / 收尾），独立输入避免与槽位画面共享解码造成缓冲阻塞
  const stageInputs: Array<{ seg: StageSegmentSpec; inputIdx: number; key: string }> = [];
  for (const seg of [spec.stageFx?.intro, spec.stageFx?.outro]) {
    if (!seg || !seg.path) continue;
    const segLen = Math.max(0.1, seg.end - seg.start);
    if (isImagePath(seg.path) || seg.info?.isImage) {
      inputs.push('-loop', '1', '-framerate', '30', '-t', String(Number((segLen + seg.transDur + 1).toFixed(3))), '-i', seg.path);
    } else {
      inputs.push('-i', seg.path);
    }
    const stgIdx = nextInputIdx++;
    markHwVideoInput(stgIdx, seg.path, seg.info);
    stageInputs.push({ seg, inputIdx: stgIdx, key: seg.kind });
  }

  // 4. 输入: 图层覆层 (文字卡片使用 pre-rendered PNG，媒体图层按类型加载)
  const layerInputs: Array<{ layer: RenderSpec['layers'][number]; inputIdx: number }> = [];
  for (const layer of spec.layers) {
    if (layer.type === 'textCard' || layer.type === 'waCard') {
      const pngPath = stillPaths[layer.id];
      if (pngPath) {
        // 只读取/解码一次，在滤镜里用 loop 复用同一帧（见下方 overlay 链），避免逐帧重复解码整帧 PNG
        inputs.push('-i', pngPath);
        layerInputs.push({ layer, inputIdx: nextInputIdx++ });
      }
    } else if (layer.type === 'media' && layer.src) {
      const isStaticImage = isStaticImageMediaPath(layer.src);
      const isGif = isGifMediaPath(layer.src);
      const isVideo = isVideoMediaPath(layer.src);
      if (isStaticImage) {
        inputs.push('-i', layer.src);
      } else if (isGif) {
        // 无限循环播放透明 GIF 动图
        inputs.push('-ignore_loop', '0', '-i', layer.src);
      } else if (isVideo) {
        if ((layer as any).loop !== false) {
          inputs.push('-stream_loop', '-1', '-i', layer.src);
        } else {
          inputs.push('-i', layer.src);
        }
      } else if (layer.loop) {
        inputs.push('-stream_loop', '-1', '-i', layer.src);
      } else {
        inputs.push('-loop', '1', '-framerate', '30', '-t', String(T), '-i', layer.src);
      }
      layerInputs.push({ layer, inputIdx: nextInputIdx++ });
    }
  }

  // 5. 输入: BGM
  let idxBgm = -1;
  if (spec.bgm && spec.bgm.path && spec.bgm.volume > 0) {
    inputs.push('-stream_loop', '-1', '-i', spec.bgm.path);
    idxBgm = nextInputIdx++;
  }

  // 6. 输入: 水印 (预渲染 1080x1920 透明 PNG，只读取/解码一次，在滤镜链中内存复用单帧)
  let idxWatermark = -1;
  if (options.watermarkPath) {
    inputs.push('-i', options.watermarkPath);
    idxWatermark = nextInputIdx++;
  }

  // ================= 视频 Filtergraph 构建 =================
  const isSingleLayout = spec.layout === 'single';
  const isSplit3 = spec.layout === 'split3';
  const isDuet = spec.layout === 'duet';
  const isPip = spec.layout === 'pip';
  const isGrid = spec.layout === 'grid';

  // 辅助函数：构建主视频时间轴截取、倍速、循环与冻结滤镜（支持起始/结束截取、主视频倍速、自定义超长输出自动循环，前置期间首帧暂停，后置期间尾帧暂停）
  const buildLongTimingTail = (alwaysTrim: boolean): string => {
    const playDur = Math.max(0.1, longPlaySec);
    const hasSpeed = longSpeed !== 1;
    const srcSpanNeeded = Number((playDur * longSpeed).toFixed(3));
    const lEnd = Number((longTrimStart + srcSpanNeeded).toFixed(3));
    const speedVideoExpr = hasSpeed ? `,setpts=(PTS-STARTPTS)/${longSpeed.toFixed(4)},fps=30` : '';
    const trimmedLoopExpr =
      needLongLoop && isLongTrimmed
        ? loopVideoTail('long', longTrimStart, longTrimEnd, srcSpanNeeded, false)
        : null;
    if (delaySec > 0 || padEndSec > 0) {
      const tpadParts: string[] = [];
      if (delaySec > 0) tpadParts.push(`start_mode=clone:start_duration=${delaySec}`);
      if (padEndSec > 0) tpadParts.push(`stop_mode=clone:stop_duration=${padEndSec}`);
      if (trimmedLoopExpr) {
        return `,${trimmedLoopExpr}${speedVideoExpr},trim=duration=${playDur},setpts=PTS-STARTPTS,tpad=${tpadParts.join(':')},trim=duration=${T},setpts=PTS-STARTPTS`;
      }
      const trimExpr = isLongTrimmed
        ? `trim=start=${Number(longTrimStart.toFixed(3))}:end=${lEnd}`
        : `trim=duration=${srcSpanNeeded}`;
      return `,${trimExpr},setpts=PTS-STARTPTS${speedVideoExpr},trim=duration=${playDur},setpts=PTS-STARTPTS,tpad=${tpadParts.join(':')},trim=duration=${T},setpts=PTS-STARTPTS`;
    }
    if (trimmedLoopExpr) {
      return hasSpeed
        ? `,${trimmedLoopExpr}${speedVideoExpr},trim=duration=${playDur},setpts=PTS-STARTPTS`
        : `,${trimmedLoopExpr}`;
    }
    if (isLongTrimmed) {
      return hasSpeed
        ? `,trim=start=${Number(longTrimStart.toFixed(3))}:end=${lEnd},setpts=PTS-STARTPTS${speedVideoExpr},trim=duration=${playDur},setpts=PTS-STARTPTS`
        : `,trim=start=${Number(longTrimStart.toFixed(3))}:end=${lEnd},setpts=PTS-STARTPTS`;
    }
    if (hasSpeed) {
      return `,setpts=(PTS-STARTPTS)/${longSpeed.toFixed(4)},fps=30,trim=duration=${T},setpts=PTS-STARTPTS`;
    }
    return alwaysTrim || needLongStreamLoop ? `,trim=duration=${T},setpts=PTS-STARTPTS` : '';
  };

  // 辅助函数：构建主视频单段/多段拼接与循环链（无延续片段时保持 100% 原有单段链路）
  const appendLongVideoChain = (
    outLabel: string,
    lW: number,
    lH: number,
    alwaysTrim: boolean,
    customInputLabel?: string
  ) => {
    const lt = spec.long.transform;
    if (extraLongClipInputs.length === 0) {
      const longTail = buildLongTimingTail(alwaysTrim);
      const src = customInputLabel || `[${idxLong}:v]`;
      filterChains.push(
        `${src}fps=30${optScaleSeg(lt.scaledW, lt.scaledH, spec.long.info?.width, spec.long.info?.height)},crop=${lW}:${lH}:${lt.cropX}:${lt.cropY},setsar=1,format=yuv420p${longEnhanceStr}${longTail}${outLabel}`
      );
      return;
    }

    const playDur = Math.max(0.1, longPlaySec);
    const allLongClips = [
      {
        inputIdx: idxLong,
        path: spec.long.path,
        info: spec.long.info,
        transform: spec.long.transform,
        trimStart: spec.long.trimStart ?? null,
        trimEnd: spec.long.trimEnd ?? null,
        snippetDur: Math.max(0.2, spec.long.snippetDur ?? (longSourceSpan || 5)),
        playDuration: spec.long.playDuration ?? null,
        volume: spec.long.volume ?? 1,
      },
      ...extraLongClipInputs.map((x) => ({
        inputIdx: x.inputIdx,
        path: x.clip.path,
        info: x.clip.info,
        transform: x.clip.transform,
        trimStart: x.clip.trimStart ?? null,
        trimEnd: x.clip.trimEnd ?? null,
        snippetDur: x.clip.snippetDur,
        playDuration: x.clip.playDuration ?? null,
        volume: x.clip.volume ?? spec.long.volume ?? 1,
      })),
    ];

    const multiMode = spec.long.multiMode || 'all-loop';
    const longTransType = spec.long.transitionType || 'none';
    const rawLongTransDur = spec.long.transitionDuration ?? 0.3;
    const innerUseXfade = longTransType !== 'none' && rawLongTransDur > 0;
    const innerTransDur = innerUseXfade ? Number(Math.min(0.4, rawLongTransDur).toFixed(3)) : 0;

    const clipSnip = (c: (typeof allLongClips)[number]) => {
      const cs = Math.max(0, c.trimStart ?? 0);
      const ce = c.trimEnd ?? (c.info?.durationSec || c.snippetDur || 5);
      return Math.max(0.15, ce - cs);
    };
    const toAudioSeg = (
      c: (typeof allLongClips)[number],
      dur: number,
      offset: number,
      loopForever: boolean
    ): MultiClipAudioSeg => ({
      inputIdx: c.inputIdx,
      path: c.path,
      info: c.info,
      volume: c.volume,
      trimStart: c.trimStart,
      trimEnd: c.trimEnd,
      snippetDur: c.snippetDur,
      dur,
      offset,
      needLoop: loopForever || dur > clipSnip(c) + 0.1,
    });
    const xfadeDur = (prevDur: number, curDur: number) =>
      Number(Math.max(0.08, Math.min(innerTransDur, prevDur * 0.4, curDur * 0.4)).toFixed(3));

    const buildLongSegPass = (
      c: (typeof allLongClips)[number],
      targetDur: number,
      loopForever: boolean,
      segLabel: string,
      basePlayDur?: number
    ) => {
      const ct = c.transform;
      const isImg = isImagePath(c.path) || Boolean(c.info?.isImage);
      const cs = Math.max(0, c.trimStart ?? 0);
      const ce = c.trimEnd ?? (c.info?.durationSec || c.snippetDur || 5);
      const snip = Math.max(0.15, ce - cs);
      const segNeedLoop = loopForever || (basePlayDur ?? targetDur) > snip + 0.1;

      let tail: string;
      if (isImg) {
        tail = `trim=duration=${Number(targetDur.toFixed(3))},setpts=PTS-STARTPTS`;
      } else if (segNeedLoop) {
        tail = loopVideoTail(`lm${pingPongId++}`, cs, ce, targetDur, false);
      } else {
        const safeEnd = Math.max(cs + 0.08, ce - 0.03);
        tail = `trim=start=${Number(cs.toFixed(3))}:end=${Number(safeEnd.toFixed(3))},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=1.5,trim=duration=${Number(targetDur.toFixed(3))},setpts=PTS-STARTPTS`;
      }
      filterChains.push(
        `[${c.inputIdx}:v]fps=30${optScaleSeg(ct.scaledW, ct.scaledH, c.info?.width, c.info?.height)},crop=${lW}:${lH}:${ct.cropX}:${ct.cropY},setsar=1,format=yuv420p${longEnhanceStr},${tail}${segLabel}`
      );
    };

    const hasDelayOrPad = delaySec > 0 || padEndSec > 0;
    const assembledLbl = hasDelayOrPad ? '[vl_multi_core]' : outLabel;

    if (multiMode === 'all-loop') {
      const subLabels: string[] = [];
      const subDurs = allLongClips.map((c) => {
        const target = c.playDuration && c.playDuration > 0 ? c.playDuration : c.snippetDur;
        return Math.max(0.2, target);
      });
      for (let i = 0; i < allLongClips.length; i++) {
        const c = allLongClips[i];
        const d = subDurs[i];
        const padL = innerUseXfade && i > 0 ? xfadeDur(subDurs[i - 1], d) / 2 : 0;
        const padR =
          innerUseXfade && i < allLongClips.length - 1 ? xfadeDur(d, subDurs[i + 1]) / 2 : 0;
        const renderD = Number((d + padL + padR).toFixed(3));
        const sl = `[vl_c_${i}]`;
        buildLongSegPass(c, renderD, false, sl, d);
        subLabels.push(sl);
      }

      const totalCycleDur = subDurs.reduce((a, b) => a + b, 0);
      const needCycleLoop = playDur > totalCycleDur + 0.05;
      const cycleFrames = Math.max(1, Math.min(30000, Math.round(totalCycleDur * 30)));
      longMultiClipAudioPlan = {
        segs: allLongClips.map((c, i) =>
          toAudioSeg(
            c,
            subDurs[i],
            innerUseXfade && i > 0 ? xfadeDur(subDurs[i - 1], subDurs[i]) / 2 : 0,
            false
          )
        ),
        cycleSec: needCycleLoop ? cycleFrames / FPS : null,
      };

      if (innerUseXfade && subLabels.length > 1) {
        let curLbl = subLabels[0];
        let accDur = subDurs[0];
        for (let i = 1; i < subLabels.length; i++) {
          const dTrans = xfadeDur(subDurs[i - 1], subDurs[i]);
          const offset = Number(Math.max(0.02, accDur - dTrans / 2).toFixed(3));
          const nextLbl = i === subLabels.length - 1 ? '[vl_cycle]' : `[vl_cx_${i}]`;
          filterChains.push(
            `${curLbl}${subLabels[i]}xfade=transition=fade:duration=${dTrans}:offset=${offset},format=yuv420p${nextLbl}`
          );
          curLbl = nextLbl;
          accDur += subDurs[i];
        }
      } else {
        filterChains.push(
          `${subLabels.join('')}concat=n=${subLabels.length}:v=1:a=0[vl_cycle]`
        );
      }

      if (needCycleLoop) {
        filterChains.push(
          `[vl_cycle]tpad=stop_mode=clone:stop_duration=0.2,trim=end_frame=${cycleFrames},settb=1/30,setpts=N,loop=loop=-1:size=${cycleFrames}:start=0,settb=1/30,setpts=N,trim=duration=${playDur},setpts=PTS-STARTPTS${assembledLbl}`
        );
      } else {
        filterChains.push(
          `[vl_cycle]tpad=stop_mode=clone:stop_duration=0.5,trim=duration=${playDur},setpts=PTS-STARTPTS${assembledLbl}`
        );
      }
    } else {
      // 'last-loop': 前面各段播一次，最后一段循环铺满剩余时长
      const activePlayClips: Array<{
        clip: (typeof allLongClips)[number];
        dur: number;
        isLast: boolean;
      }> = [];
      let rem = playDur;
      for (let i = 0; i < allLongClips.length; i++) {
        if (rem <= 0.02) break;
        const isLast = i === allLongClips.length - 1;
        const target =
          allLongClips[i].playDuration && allLongClips[i].playDuration! > 0
            ? allLongClips[i].playDuration!
            : allLongClips[i].snippetDur;
        const d = isLast ? rem : Math.min(rem, Math.max(0.2, target));
        activePlayClips.push({
          clip: allLongClips[i],
          dur: Number(d.toFixed(3)),
          isLast: isLast || rem - d <= 0.02,
        });
        rem = Number((rem - d).toFixed(3));
      }

      longMultiClipAudioPlan = {
        segs:
          activePlayClips.length === 1
            ? [toAudioSeg(activePlayClips[0].clip, playDur, 0, true)]
            : activePlayClips.map((it, i) =>
                toAudioSeg(
                  it.clip,
                  it.dur,
                  innerUseXfade && i > 0 ? xfadeDur(activePlayClips[i - 1].dur, it.dur) / 2 : 0,
                  it.isLast
                )
              ),
        cycleSec: null,
      };

      if (activePlayClips.length === 1) {
        buildLongSegPass(activePlayClips[0].clip, playDur, true, assembledLbl, playDur);
      } else {
        const subLabels: string[] = [];
        for (let i = 0; i < activePlayClips.length; i++) {
          const item = activePlayClips[i];
          const padL = innerUseXfade && i > 0 ? xfadeDur(activePlayClips[i - 1].dur, item.dur) / 2 : 0;
          const padR =
            innerUseXfade && i < activePlayClips.length - 1
              ? xfadeDur(item.dur, activePlayClips[i + 1].dur) / 2
              : 0;
          const renderD = Number((item.dur + padL + padR).toFixed(3));
          const sl = `[vl_c_${i}]`;
          buildLongSegPass(item.clip, renderD, item.isLast, sl, item.dur);
          subLabels.push(sl);
        }

        if (innerUseXfade) {
          let curLbl = subLabels[0];
          let accDur = activePlayClips[0].dur;
          for (let i = 1; i < subLabels.length; i++) {
            const dTrans = xfadeDur(activePlayClips[i - 1].dur, activePlayClips[i].dur);
            const offset = Number(Math.max(0.02, accDur - dTrans / 2).toFixed(3));
            const nextLbl = i === subLabels.length - 1 ? '[vl_seq]' : `[vl_sx_${i}]`;
            filterChains.push(
              `${curLbl}${subLabels[i]}xfade=transition=fade:duration=${dTrans}:offset=${offset},format=yuv420p${nextLbl}`
            );
            curLbl = nextLbl;
            accDur += activePlayClips[i].dur;
          }
          filterChains.push(
            `[vl_seq]tpad=stop_mode=clone:stop_duration=0.5,trim=duration=${playDur},setpts=PTS-STARTPTS${assembledLbl}`
          );
        } else {
          filterChains.push(
            `${subLabels.join('')}concat=n=${subLabels.length}:v=1:a=0,tpad=stop_mode=clone:stop_duration=0.5,trim=duration=${playDur},setpts=PTS-STARTPTS${assembledLbl}`
          );
        }
      }
    }

    if (hasDelayOrPad) {
      const tpadParts: string[] = [];
      if (delaySec > 0) tpadParts.push(`start_mode=clone:start_duration=${delaySec}`);
      if (padEndSec > 0) tpadParts.push(`stop_mode=clone:stop_duration=${padEndSec}`);
      filterChains.push(
        `[vl_multi_core]tpad=${tpadParts.join(':')},trim=duration=${T},setpts=PTS-STARTPTS${outLabel}`
      );
    }
  };

  // 辅助函数：构建副视频三段式无缝衔接链 (前置 Intro + 正文 Loop + 后置 Outro，共享同一画布尺寸与取景，支持 xfade 融合过渡与防黑帧保护)
  const appendShortVideoChain = (
    outLabel: string,
    sW: number,
    sH: number,
    customIntroLabel?: string,
    customLoopLabel?: string
  ) => {
    const activeSegs: Array<{ id: 'vi' | 'vp' | 'vo'; dur: number }> = [];
    if (idxIntro >= 0 && spec.short.intro) {
      activeSegs.push({ id: 'vi', dur: introPlaySec });
    }
    if (loopNeeded && idxLoop >= 0) {
      activeSegs.push({ id: 'vp', dur: loopPlaySec });
    }
    if (idxOutro >= 0 && spec.short.outro) {
      activeSegs.push({ id: 'vo', dur: outroPlaySec });
    }

    const totalActiveSegs = activeSegs.length;
    if (totalActiveSegs === 0) {
      filterChains.push(`color=c=black:s=${sW}x${sH}:r=30:d=${T}${outLabel}`);
      return;
    }

    const transType = spec.short.transitionType || 'fade';
    const rawTransDur = spec.short.transitionDuration ?? 0.35;
    const useXfade = transType !== 'none' && rawTransDur > 0 && totalActiveSegs > 1;
    const xfadeNameMap: Record<string, string> = {
      fade: 'fade',
      smooth: 'smoothleft',
      flash: 'fadewhite',
      fadeblack: 'fadeblack',
    };
    const xfadeName = xfadeNameMap[transType] || 'fade';

    // 计算相邻片段衔接处的过渡时长 d_k (确保不超过相邻片段时长的 40%；若该衔接点已由全屏 stageFx 负责则置 0)
    const transDurs: number[] = [];
    for (let k = 0; k < totalActiveSegs - 1; k++) {
      const segA = activeSegs[k].id;
      const segB = activeSegs[k + 1].id;
      const stageHandled =
        (segA === 'vi' && Boolean(spec.stageFx?.intro)) ||
        (segB === 'vo' && Boolean(spec.stageFx?.outro));
      if (!useXfade || stageHandled) {
        transDurs.push(0);
      } else {
        const maxAllowed = Math.min(activeSegs[k].dur * 0.4, activeSegs[k + 1].dur * 0.4);
        const d = Number(Math.max(0.08, Math.min(rawTransDur, maxAllowed)).toFixed(3));
        transDurs.push(d);
      }
    }

    const getSegPad = (segId: 'vi' | 'vp' | 'vo') => {
      const idx = activeSegs.findIndex((s) => s.id === segId);
      if (idx < 0) return { padStart: 0, padEnd: 0 };
      const padStart = idx > 0 ? transDurs[idx - 1] / 2 : 0;
      const padEnd = idx < totalActiveSegs - 1 ? transDurs[idx] / 2 : 0;
      return { padStart, padEnd };
    };

    // (a) 前置开场段 [vi] (附带防黑帧/防丢帧克隆保护 tpad)
    if (idxIntro >= 0 && spec.short.intro) {
      const it = spec.short.intro.transform;
      const di = introPlaySec;
      const { padStart, padEnd } = getSegPad('vi');
      const renderDur = Number((di + padStart + padEnd).toFixed(3));
      const isIntroImg =
        isImagePath(spec.short.intro.path) || Boolean(spec.short.intro.info?.isImage);
      const isIntroTrimmed =
        !isIntroImg &&
        ((spec.short.intro.trimStart !== null && spec.short.intro.trimStart !== undefined) ||
          (spec.short.intro.trimEnd !== null && spec.short.intro.trimEnd !== undefined));
      const introStart = spec.short.intro.trimStart ?? 0;
      const rawEnd = spec.short.intro.trimEnd ?? introStart + di;
      // 削去源文件末尾可能存在的 1 帧黑帧/空包 (0.03s)，并通过 tpad=stop_mode=clone 克隆干净尾帧衔接
      const safeEnd = Math.max(introStart + 0.08, rawEnd - 0.03);
      const introTrim = isIntroImg
        ? `trim=duration=${renderDur},setpts=PTS-STARTPTS`
        : isIntroTrimmed
        ? `trim=start=${Number(introStart.toFixed(3))}:end=${Number(safeEnd.toFixed(3))},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=1.5,trim=duration=${renderDur},setpts=PTS-STARTPTS`
        : `trim=end=${Number(Math.max(0.08, di - 0.03).toFixed(3))},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=1.5,trim=duration=${renderDur},setpts=PTS-STARTPTS`;
      const lbl = totalActiveSegs === 1 ? outLabel : '[vi]';
      const inputVi = customIntroLabel || `[${idxIntro}:v]`;
      filterChains.push(
        `${inputVi}fps=30,scale=${it.scaledW}:${it.scaledH}:flags=bicubic,crop=${sW}:${sH}:${it.cropX}:${it.cropY},setsar=1,format=yuv420p${shortEnhanceStr},${introTrim}${lbl}`
      );
    }

    // (b) 正文循环段 [vp]（支持单段循环 + 多片段接力延续 last-loop / 整组循环 all-loop）
    if (loopNeeded && idxLoop >= 0) {
      const { padStart, padEnd } = getSegPad('vp');
      const loopDur = Number((loopPlaySec + padStart + padEnd).toFixed(3));
      const loopSpec = spec.short.loop;
      const lbl = totalActiveSegs === 1 ? outLabel : '[vp]';

      if (extraClipInputs.length === 0) {
        const pt = loopSpec.transform;
        const isLoopImg = isImagePath(loopSpec.path) || Boolean(loopSpec.info?.isImage);
        const isLoopTrimmed =
          !isLoopImg &&
          ((loopSpec.trimStart !== null && loopSpec.trimStart !== undefined) ||
          (loopSpec.trimEnd !== null && loopSpec.trimEnd !== undefined));

        let loopFilter: string;
        if (isLoopImg) {
          loopFilter = `loop=loop=-1:size=1:start=0,settb=1/${FPS},setpts=N,trim=duration=${loopDur},setpts=PTS-STARTPTS`;
        } else if (shouldPingPong(loopSpec) || isLoopTrimmed) {
          const r = loopRange(loopSpec);
          loopFilter = loopVideoTail(`m${pingPongId++}`, r.start, r.end, loopDur, shouldPingPong(loopSpec));
        } else if (useInMemShortLoop) {
          const bufFrames = Math.min(600, Math.max(30, Math.ceil(shortLoopDurSec * 30) + 15));
          loopFilter = `loop=loop=-1:size=${bufFrames}:start=0,trim=duration=${loopDur},setpts=PTS-STARTPTS`;
        } else {
          loopFilter = `trim=duration=${loopDur},setpts=PTS-STARTPTS`;
        }
        const inputVp = customLoopLabel || `[${idxLoop}:v]`;
        const vpFpsPrefix = isLoopImg ? '' : 'fps=30,';
        const vpScaleSeg = optScaleSeg(pt.scaledW, pt.scaledH, spec.short.loop.info?.width, spec.short.loop.info?.height);
        const vpLead = vpFpsPrefix ? `${vpFpsPrefix}${vpScaleSeg ? vpScaleSeg.slice(1) + ',' : ''}` : (vpScaleSeg ? `${vpScaleSeg.slice(1)},` : '');
        filterChains.push(
          `${inputVp}${vpLead}crop=${sW}:${sH}:${pt.cropX}:${pt.cropY},setsar=1,format=yuv420p${shortEnhanceStr},${loopFilter}${lbl}`
        );
      } else {
        // 多片段拼接延续：第 1 段 (short.loop) + extraClipInputs
        const multiMode = spec.short.multiMode || 'last-loop';
        const allLoopClips = [
          {
            inputIdx: idxLoop,
            inputLabel: customLoopLabel,
            path: loopSpec.path,
            info: loopSpec.info,
            transform: loopSpec.transform,
            trimStart: loopSpec.trimStart ?? null,
            trimEnd: loopSpec.trimEnd ?? null,
            snippetDur:
              loopSpec.snippetDur ??
              Math.max(
                0.2,
                (loopSpec.trimEnd ?? (loopSpec.info?.durationSec || 5)) -
                  Math.max(0, loopSpec.trimStart ?? 0)
              ),
            playDuration: loopSpec.playDuration ?? null,
            loopMode: loopSpec.loopMode,
            volume: loopSpec.volume ?? 0,
          },
          ...extraClipInputs.map((x) => ({
            inputIdx: x.inputIdx,
            inputLabel: undefined as string | undefined,
            path: x.clip.path,
            info: x.clip.info,
            transform: x.clip.transform,
            trimStart: x.clip.trimStart ?? null,
            trimEnd: x.clip.trimEnd ?? null,
            snippetDur: x.clip.snippetDur,
            playDuration: x.clip.playDuration ?? null,
            loopMode: x.clip.loopMode,
            volume: x.clip.volume ?? 0,
          })),
        ];

        const clipSnip = (c: (typeof allLoopClips)[number]) => {
          const cs = Math.max(0, c.trimStart ?? 0);
          const ce = c.trimEnd ?? (c.info?.durationSec || c.snippetDur || 5);
          return Math.max(0.15, ce - cs);
        };
        const toAudioSeg = (
          c: (typeof allLoopClips)[number],
          dur: number,
          offset: number,
          loopForever: boolean
        ): MultiClipAudioSeg => ({
          inputIdx: c.inputIdx,
          path: c.path,
          info: c.info,
          volume: c.volume,
          trimStart: c.trimStart,
          trimEnd: c.trimEnd,
          snippetDur: c.snippetDur,
          dur,
          offset,
          needLoop: loopForever || dur > clipSnip(c) + 0.1, // 与 buildSingleClipPass 的 needLoop 判定一致
        });
        const xfadeDur = (prevDur: number, curDur: number) =>
          Number(Math.max(0.08, Math.min(innerTransDur, prevDur * 0.4, curDur * 0.4)).toFixed(3));

        const buildSingleClipPass = (
          c: (typeof allLoopClips)[number],
          targetDur: number,
          loopForever: boolean,
          segLabel: string,
          /** 片段真实播放时长（不含为叠化过渡额外补的余量），用于判断是否需要循环 */
          basePlayDur?: number
        ) => {
          const ct = c.transform;
          const isImg = isImagePath(c.path) || Boolean(c.info?.isImage);
          const isTrimmed =
            !isImg &&
            ((c.trimStart !== null && c.trimStart !== undefined) ||
              (c.trimEnd !== null && c.trimEnd !== undefined));
          const cs = Math.max(0, c.trimStart ?? 0);
          const ce = c.trimEnd ?? (c.info?.durationSec || c.snippetDur || 5);
          const snip = Math.max(0.15, ce - cs);
          // 仅因叠化余量 (≤0.35s) 略超片段时长时不应循环，否则会在交界前回跳一下；交给 tpad 克隆尾帧补齐
          const needLoop = loopForever || (basePlayDur ?? targetDur) > snip + 0.1;

          let tail: string;
          if (isImg) {
            tail = `loop=loop=-1:size=1:start=0,settb=1/${FPS},setpts=N,trim=duration=${Number(targetDur.toFixed(3))},setpts=PTS-STARTPTS`;
          } else if (needLoop && shouldPingPong({ ...c, trimStart: cs, trimEnd: ce })) {
            tail = loopVideoTail(`c${pingPongId++}`, cs, ce, targetDur, true);
          } else if (needLoop) {
            tail = loopVideoTail(`c${pingPongId++}`, cs, ce, targetDur, false);
          } else {
            const safeEnd = Math.max(cs + 0.08, ce - 0.03);
            tail = `trim=start=${Number(cs.toFixed(3))}:end=${Number(safeEnd.toFixed(3))},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=1.5,trim=duration=${Number(targetDur.toFixed(3))},setpts=PTS-STARTPTS`;
          }

          const srcInput = c.inputLabel || `[${c.inputIdx}:v]`;
          const clipFpsPrefix = isImg ? '' : 'fps=30,';
          filterChains.push(
            `${srcInput}${clipFpsPrefix}scale=${ct.scaledW}:${ct.scaledH}:flags=bicubic,crop=${sW}:${sH}:${ct.cropX}:${ct.cropY},setsar=1,format=yuv420p${shortEnhanceStr},${tail}${segLabel}`
          );
        };

        const innerUseXfade = transType !== 'none' && rawTransDur > 0;
        const innerTransDur = innerUseXfade ? Number(Math.min(0.35, rawTransDur).toFixed(3)) : 0;

        if (multiMode === 'all-loop') {
          // 整组大循环：先将各段按各自 playDuration / snippetDur 拼接成一个周期 [vp_cycle]，再循环填满 loopDur
          const subLabels: string[] = [];
          const subDurs = allLoopClips.map((c) => {
            const targetPlayDur =
              c.playDuration && c.playDuration > 0 ? c.playDuration : c.snippetDur;
            return Math.max(0.2, targetPlayDur);
          });
          for (let i = 0; i < allLoopClips.length; i++) {
            const c = allLoopClips[i];
            const d = subDurs[i];
            const padL = innerUseXfade && i > 0 ? xfadeDur(subDurs[i - 1], d) / 2 : 0;
            const padR =
              innerUseXfade && i < allLoopClips.length - 1 ? xfadeDur(d, subDurs[i + 1]) / 2 : 0;
            const renderD = Number((d + padL + padR).toFixed(3));
            const sl = `[vp_c_${i}]`;
            buildSingleClipPass(c, renderD, false, sl, d);
            subLabels.push(sl);
          }

          const totalCycleDur = subDurs.reduce((a, b) => a + b, 0);
          const cycleFrames = Math.max(1, Math.min(30000, Math.round(totalCycleDur * 30)));
          multiClipAudioPlan = {
            segs: allLoopClips.map((c, i) =>
              toAudioSeg(c, subDurs[i], innerUseXfade && i > 0 ? xfadeDur(subDurs[i - 1], subDurs[i]) / 2 : 0, false)
            ),
            cycleSec: cycleFrames / FPS,
          };
          if (innerUseXfade && subLabels.length > 1) {
            let curLbl = subLabels[0];
            let accDur = subDurs[0];
            for (let i = 1; i < subLabels.length; i++) {
              const dTrans = xfadeDur(subDurs[i - 1], subDurs[i]);
              const offset = Number(Math.max(0.02, accDur - dTrans / 2).toFixed(3));
              const nextLbl = i === subLabels.length - 1 ? '[vp_cycle]' : `[vp_cx_${i}]`;
              filterChains.push(
                `${curLbl}${subLabels[i]}xfade=transition=${xfadeName}:duration=${dTrans}:offset=${offset},format=yuv420p${nextLbl}`
              );
              curLbl = nextLbl;
              accDur += subDurs[i];
            }
          } else {
            filterChains.push(
              `${subLabels.join('')}concat=n=${subLabels.length}:v=1:a=0[vp_cycle]`
            );
          }
          filterChains.push(
            `[vp_cycle]tpad=stop_mode=clone:stop_duration=0.2,trim=end_frame=${cycleFrames},settb=1/30,setpts=N,loop=loop=-1:size=${cycleFrames}:start=0,settb=1/30,setpts=N,trim=duration=${loopDur},setpts=PTS-STARTPTS${lbl}`
          );
        } else {
          // 默认 'last-loop'（顺序接力 · 末段持续到底）：前面各段播一次，最后一段循环铺满剩余时长
          const activePlayClips: Array<{
            clip: (typeof allLoopClips)[number];
            dur: number;
            isLast: boolean;
          }> = [];
          let rem = loopDur;
          for (let i = 0; i < allLoopClips.length; i++) {
            if (rem <= 0.02) break;
            const isLast = i === allLoopClips.length - 1;
            const targetPlayDur =
              allLoopClips[i].playDuration && allLoopClips[i].playDuration! > 0
                ? allLoopClips[i].playDuration!
                : allLoopClips[i].snippetDur;
            const d = isLast ? rem : Math.min(rem, Math.max(0.2, targetPlayDur));
            activePlayClips.push({
              clip: allLoopClips[i],
              dur: Number(d.toFixed(3)),
              isLast: isLast || rem - d <= 0.02,
            });
            rem = Number((rem - d).toFixed(3));
          }

          multiClipAudioPlan = {
            segs:
              activePlayClips.length === 1
                ? [toAudioSeg(activePlayClips[0].clip, loopDur, 0, true)]
                : activePlayClips.map((it, i) =>
                    toAudioSeg(
                      it.clip,
                      it.dur,
                      innerUseXfade && i > 0 ? xfadeDur(activePlayClips[i - 1].dur, it.dur) / 2 : 0,
                      it.isLast
                    )
                  ),
            cycleSec: null,
          };
          if (activePlayClips.length === 1) {
            buildSingleClipPass(activePlayClips[0].clip, loopDur, true, lbl);
          } else {
            const subLabels: string[] = [];
            for (let i = 0; i < activePlayClips.length; i++) {
              const item = activePlayClips[i];
              const padL =
                innerUseXfade && i > 0 ? xfadeDur(activePlayClips[i - 1].dur, item.dur) / 2 : 0;
              const padR =
                innerUseXfade && i < activePlayClips.length - 1
                  ? xfadeDur(item.dur, activePlayClips[i + 1].dur) / 2
                  : 0;
              const renderD = Number((item.dur + padL + padR).toFixed(3));
              const sl = `[vp_s_${i}]`;
              buildSingleClipPass(item.clip, renderD, item.isLast, sl, item.dur);
              subLabels.push(sl);
            }

            if (innerUseXfade) {
              let curLbl = subLabels[0];
              let accDur = activePlayClips[0].dur;
              for (let i = 1; i < subLabels.length; i++) {
                const dTrans = Number(
                  Math.max(
                    0.08,
                    Math.min(innerTransDur, activePlayClips[i - 1].dur * 0.4, activePlayClips[i].dur * 0.4)
                  ).toFixed(3)
                );
                const offset = Number(Math.max(0.02, accDur - dTrans / 2).toFixed(3));
                const nextLbl = i === subLabels.length - 1 ? lbl : `[vp_sx_${i}]`;
                const tailTrim =
                  i === subLabels.length - 1 ? `,trim=duration=${loopDur},setpts=PTS-STARTPTS` : '';
                filterChains.push(
                  `${curLbl}${subLabels[i]}xfade=transition=${xfadeName}:duration=${dTrans}:offset=${offset},format=yuv420p${tailTrim}${nextLbl}`
                );
                curLbl = nextLbl;
                accDur += activePlayClips[i].dur;
              }
            } else {
              filterChains.push(
                `${subLabels.join('')}concat=n=${subLabels.length}:v=1:a=0,trim=duration=${loopDur},setpts=PTS-STARTPTS${lbl}`
              );
            }
          }
        }
      }
    }

    // (c) 后置收尾段 [vo] (附带首尾防黑帧克隆保护 tpad)
    if (idxOutro >= 0 && spec.short.outro) {
      const ot = spec.short.outro.transform;
      const doSec = outroPlaySec;
      const { padStart, padEnd } = getSegPad('vo');
      const renderDur = Number((doSec + padStart + padEnd).toFixed(3));
      const isOutroImg =
        isImagePath(spec.short.outro.path) || Boolean(spec.short.outro.info?.isImage);
      const isOutroTrimmed =
        !isOutroImg &&
        ((spec.short.outro.trimStart !== null && spec.short.outro.trimStart !== undefined) ||
          (spec.short.outro.trimEnd !== null && spec.short.outro.trimEnd !== undefined));
      const outroStart = spec.short.outro.trimStart ?? 0;
      const rawEnd = spec.short.outro.trimEnd ?? outroStart + doSec;
      const safeEnd = Math.max(outroStart + 0.08, rawEnd - 0.03);
      const startClone = padStart > 0 ? `start_mode=clone:start_duration=${Number(padStart.toFixed(3))}:` : '';
      const outroTrim = isOutroImg
        ? `trim=duration=${renderDur},setpts=PTS-STARTPTS`
        : isOutroTrimmed
        ? `trim=start=${Number(outroStart.toFixed(3))}:end=${Number(safeEnd.toFixed(3))},setpts=PTS-STARTPTS,tpad=${startClone}stop_mode=clone:stop_duration=1.5,trim=duration=${renderDur},setpts=PTS-STARTPTS`
        : `trim=end=${Number(Math.max(0.08, doSec - 0.03).toFixed(3))},setpts=PTS-STARTPTS,tpad=${startClone}stop_mode=clone:stop_duration=1.5,trim=duration=${renderDur},setpts=PTS-STARTPTS`;
      const lbl = totalActiveSegs === 1 ? outLabel : '[vo]';
      filterChains.push(
        `[${idxOutro}:v]fps=30,scale=${ot.scaledW}:${ot.scaledH}:flags=bicubic,crop=${sW}:${sH}:${ot.cropX}:${ot.cropY},setsar=1,format=yuv420p${shortEnhanceStr},${outroTrim}${lbl}`
      );
    }

    if (totalActiveSegs > 1) {
      const anyXfade = useXfade && transDurs.some((d) => d > 0);
      if (anyXfade) {
        if (totalActiveSegs === 2) {
          const d0 = transDurs[0];
          const offset0 = Number(Math.max(0, activeSegs[0].dur - d0 / 2).toFixed(3));
          filterChains.push(
            `[${activeSegs[0].id}][${activeSegs[1].id}]xfade=transition=${xfadeName}:duration=${d0}:offset=${offset0},format=yuv420p${outLabel}`
          );
        } else if (totalActiveSegs === 3) {
          const d0 = transDurs[0];
          const d1 = transDurs[1];
          if (d0 > 0) {
            const offset0 = Number(Math.max(0, activeSegs[0].dur - d0 / 2).toFixed(3));
            filterChains.push(
              `[vi][vp]xfade=transition=${xfadeName}:duration=${d0}:offset=${offset0}[vip]`
            );
          } else {
            filterChains.push(`[vi][vp]concat=n=2:v=1:a=0[vip]`);
          }
          if (d1 > 0) {
            const offset1 = Number(Math.max(0, activeSegs[0].dur + activeSegs[1].dur - d1 / 2).toFixed(3));
            filterChains.push(
              `[vip][vo]xfade=transition=${xfadeName}:duration=${d1}:offset=${offset1},format=yuv420p${outLabel}`
            );
          } else {
            filterChains.push(`[vip][vo]concat=n=2:v=1:a=0,format=yuv420p${outLabel}`);
          }
        }
      } else {
        const segLabels = activeSegs.map((s) => `[${s.id}]`);
        filterChains.push(`${segLabels.join('')}concat=n=${segLabels.length}:v=1:a=0${outLabel}`);
      }
    }
  };

  if (isDuet) {
    const bgSource = spec.duet?.bgSource || 'right';
    const swapDuet = Boolean(spec.duet?.swapVideos);
    const useLongAsBg = swapDuet ? bgSource === 'right' : bgSource === 'left';
    const windowY = spec.duet?.windowY ?? spec.long.slot.y;
    const windowH = spec.duet?.windowH ?? spec.long.slot.h;
    const lW = spec.long.slot.w || evenFloor(W / 2);
    const rW = spec.short.slot.w || (W - lW);
    const lt = spec.long.transform;
    const longTail = buildLongTimingTail(true);
    const skipFullCoverBg = windowY <= 0 && windowH >= H && lW + rW >= W;
    const hasAnyShort = idxIntro >= 0 || idxLoop >= 0 || idxOutro >= 0;

    if (skipFullCoverBg) {
      // 当双并排窗口 100% 铺满整个画布（如 1:1 方形对播 y=0, h=1080）时，背景完全被前景遮挡：
      // 直接跳过 split=2 + boxblur + overlay 合成，避免无意义的大面积模糊重绘，提速 2~3 倍
      appendLongVideoChain('[vl]', lW, windowH, true);
      if (!hasAnyShort) {
        filterChains.push(`color=c=black:s=${rW}x${windowH}:r=30:d=${T}[vr]`);
      } else {
        appendShortVideoChain('[vr]', rW, windowH);
      }
      filterChains.push(
        swapDuet ? `[vr][vl]hstack=inputs=2[base]` : `[vl][vr]hstack=inputs=2[base]`
      );
    } else {
      const blurThumbW = Math.max(32, evenFloor(180 * (W / 1080)));
      const blurThumbH = Math.max(32, evenFloor(180 * (H / 1080)));
      // CUDA 硬件解码 (-hwaccel cuda) 输出半平面 nv12，直接送入 boxblur 会导致色度平面左半发灰、右半全绿 (U=V=0)；
      // 在缩略图 crop 后先转平面 yuv420p 再执行 boxblur，开销极低且彻底避免硬解花屏。
      const fastBlurBg = `scale=${blurThumbW}:${blurThumbH}:force_original_aspect_ratio=increase:flags=bilinear,crop=${blurThumbW}:${blurThumbH},format=yuv420p,boxblur=6:2,scale=${W}:${H}:flags=bilinear,eq=brightness=-0.06:contrast=1.05`;

      if (bgSource === 'color') {
        const rawColor = (spec.duet?.bgColor || '#000000').trim();
        let hex6 = '#000000';
        if (/^#[0-9a-fA-F]{6}$/.test(rawColor)) {
          hex6 = rawColor.toLowerCase();
        } else if (/^#[0-9a-fA-F]{3}$/.test(rawColor)) {
          hex6 = `#${rawColor[1]}${rawColor[1]}${rawColor[2]}${rawColor[2]}${rawColor[3]}${rawColor[3]}`.toLowerCase();
        }
        const bgHex = hex6.replace('#', '0x');
        appendLongVideoChain('[vl]', lW, windowH, true);
        if (!hasAnyShort) {
          filterChains.push(`color=c=black:s=${rW}x${windowH}:r=30:d=${T}[vr]`);
        } else {
          appendShortVideoChain('[vr]', rW, windowH);
        }
        filterChains.push(`color=c=${bgHex}:s=${W}x${H}:r=30:d=${T},setsar=1,format=yuv420p[bg]`);
      } else if (useLongAsBg) {
        // 主视频作为毛玻璃背景
        if (extraLongClipInputs.length > 0) {
          appendLongVideoChain('[vl_all]', lW, windowH, true);
          filterChains.push(`[vl_all]split=2[vl][vbg_raw]`);
          appendShortVideoChain('[vr]', rW, windowH);
          filterChains.push(
            `[vbg_raw]${fastBlurBg},setsar=1,format=yuv420p[bg]`
          );
        } else {
          filterChains.push(`[${idxLong}:v]split=2[vl_raw][vbg_raw]`);
          filterChains.push(
            `[vl_raw]fps=30${optScaleSeg(lt.scaledW, lt.scaledH, spec.long.info?.width, spec.long.info?.height)},crop=${lW}:${windowH}:${lt.cropX}:${lt.cropY},setsar=1,format=yuv420p${longEnhanceStr}${longTail}[vl]`
          );
          appendShortVideoChain('[vr]', rW, windowH);
          filterChains.push(
            `[vbg_raw]fps=30,${fastBlurBg}${longTail},setsar=1,format=yuv420p[bg]`
          );
        }
      } else {
        // 副视频作为毛玻璃背景 (默认)：复用统一副视频合成链，完整支持静态图、往返乒乓、多片段接力与色彩增强
        appendLongVideoChain('[vl]', lW, windowH, true);
        if (!hasAnyShort) {
          filterChains.push(`color=c=black:s=${rW}x${windowH}:r=30:d=${T}[vr]`);
          filterChains.push(`color=c=black:s=${W}x${H}:r=30:d=${T}[bg]`);
        } else {
          appendShortVideoChain('[vr_all]', rW, windowH);
          filterChains.push(`[vr_all]split=2[vr][vbg_raw]`);
          filterChains.push(
            `[vbg_raw]${fastBlurBg},setsar=1,format=yuv420p[bg]`
          );
        }
      }

      // 左右两段视频并排水平拼接为 1080 宽度并叠加到毛玻璃背景上（支持左右互换位置）
      filterChains.push(
        swapDuet ? `[vr][vl]hstack=inputs=2[v_pair]` : `[vl][vr]hstack=inputs=2[v_pair]`
      );
      filterChains.push(`[bg][v_pair]overlay=x=0:y=${windowY}[base]`);
    }
  } else if (isGrid) {
    // 自由切割多格布局 (grid)：各格先独立缩放裁切 + 内存 loop 缓存，再通过 xstack 单次并排拼合为 1080×1920 [base]
    // 视窗模式 (gridWindow)：xstack 只拼合视窗区域 W×winH，再叠加到「主视频毛玻璃 / 纯色」全画布背景的 y=winY 处
    const gw = spec.gridWindow && spec.gridWindow.h < H ? spec.gridWindow : null;
    const yOff = gw ? gw.y : 0;
    const lSlot = spec.long.slot;
    const lW = lSlot.w || 1080;
    const longTail = buildLongTimingTail(true);
    const gridOutLabel = isSingleGrid ? (gw ? '[grid_win]' : '[base]') : '[vl]';
    if (gw && gw.bgSource === 'long') {
      if (extraLongClipInputs.length > 0) {
        appendLongVideoChain('[vl_grid_all]', lW, lSlot.h, true);
        filterChains.push(`[vl_grid_all]split=2${gridOutLabel}[vbg_grid_raw]`);
      } else {
        filterChains.push(`[${idxLong}:v]split=2[vl_grid_raw][vbg_grid_raw]`);
        appendLongVideoChain(gridOutLabel, lW, lSlot.h, true, '[vl_grid_raw]');
      }
    } else {
      appendLongVideoChain(gridOutLabel, lW, lSlot.h, true);
    }

    if (!isSingleGrid) {
      const sSlot = spec.short.slot;
      const sW = sSlot.w || 540;
      appendShortVideoChain('[vs]', sW, sSlot.h);

      const xstackInputs: string[] = ['[vl]', '[vs]'];
      const xstackLayouts: string[] = [
        `${lSlot.x ?? 0}_${lSlot.y - yOff}`,
        `${sSlot.x ?? 0}_${sSlot.y - yOff}`,
      ];

      if (spec.shortRight) {
        const srSlot = spec.shortRight.slot;
        const srW = srSlot.w || 540;
        if (idxLoopRight >= 0) {
          const rt = spec.shortRight.loop.transform;
          const rLoopSpec = spec.shortRight.loop;
          const isRightImg = isImagePath(rLoopSpec.path) || Boolean(rLoopSpec.info?.isImage);
          const isRLoopTrimmed =
            !isRightImg &&
            ((rLoopSpec.trimStart !== null && rLoopSpec.trimStart !== undefined) ||
            (rLoopSpec.trimEnd !== null && rLoopSpec.trimEnd !== undefined));
          let rLoopFilter: string;
          if (isRightImg) {
            rLoopFilter = `loop=loop=-1:size=1:start=0,settb=1/${FPS},setpts=N,trim=duration=${T},setpts=PTS-STARTPTS`;
          } else if (isRightPingPong || isRLoopTrimmed) {
            const r = loopRange(rLoopSpec);
            rLoopFilter = loopVideoTail(`r${pingPongId++}`, r.start, r.end, T, isRightPingPong);
          } else if (useInMemRightLoop) {
            const rBufFrames = Math.min(600, Math.max(30, Math.ceil(rightLoopDurSec * 30) + 15));
            rLoopFilter = `loop=loop=-1:size=${rBufFrames}:start=0,trim=duration=${T},setpts=PTS-STARTPTS`;
          } else {
            rLoopFilter = `trim=duration=${T},setpts=PTS-STARTPTS`;
          }
          const rScaleSeg = optScaleSeg(rt.scaledW, rt.scaledH, rLoopSpec.info?.width, rLoopSpec.info?.height);
          const rLead = isRightImg ? (rScaleSeg ? `${rScaleSeg.slice(1)},` : '') : `fps=30${rScaleSeg},`;
          filterChains.push(
            `[${idxLoopRight}:v]${rLead}crop=${srW}:${srSlot.h}:${rt.cropX}:${rt.cropY},setsar=1,format=yuv420p${shortEnhanceStr},${rLoopFilter}[vs_right]`
          );
        } else {
          filterChains.push(`color=c=black:s=${srW}x${srSlot.h}:r=30:d=${T}[vs_right]`);
        }
        xstackInputs.push('[vs_right]');
        xstackLayouts.push(`${srSlot.x ?? 0}_${srSlot.y - yOff}`);
      }

      for (let k = 0; k < extraShortInputs.length; k++) {
        const { item, inputIdx, useInMemLoop } = extraShortInputs[k];
        const exSlot = item.slot;
        const exW = exSlot.w || 540;
        const exH = exSlot.h || 540;
        const vTag = `[v_ex_${k}]`;
        if (inputIdx >= 0) {
          const et = item.loop.transform;
          const eLoop = item.loop;
          const isExPingPong = shouldPingPong(eLoop);
          const isEImg = isImagePath(eLoop.path) || Boolean(eLoop.info?.isImage);
          const isETrimmed =
            !isEImg &&
            ((eLoop.trimStart !== null && eLoop.trimStart !== undefined) ||
            (eLoop.trimEnd !== null && eLoop.trimEnd !== undefined));
          let eFilter: string;
          if (isEImg) {
            eFilter = `loop=loop=-1:size=1:start=0,settb=1/${FPS},setpts=N,trim=duration=${T},setpts=PTS-STARTPTS`;
          } else if (isExPingPong || isETrimmed) {
            const r = loopRange(eLoop);
            eFilter = loopVideoTail(`e${pingPongId++}`, r.start, r.end, T, isExPingPong);
          } else if (useInMemLoop) {
            const exDurSec = item.loop.info?.durationSec ?? 10;
            const exBufFrames = Math.min(600, Math.max(30, Math.ceil(exDurSec * 30) + 15));
            eFilter = `loop=loop=-1:size=${exBufFrames}:start=0,trim=duration=${T},setpts=PTS-STARTPTS`;
          } else {
            eFilter = `trim=duration=${T},setpts=PTS-STARTPTS`;
          }
          const eScaleSeg = optScaleSeg(et.scaledW, et.scaledH, eLoop.info?.width, eLoop.info?.height);
          const eLead = isEImg ? (eScaleSeg ? `${eScaleSeg.slice(1)},` : '') : `fps=30${eScaleSeg},`;
          filterChains.push(
            `[${inputIdx}:v]${eLead}crop=${exW}:${exH}:${et.cropX}:${et.cropY},setsar=1,format=yuv420p${shortEnhanceStr},${eFilter}${vTag}`
          );
        } else {
          filterChains.push(`color=c=black:s=${exW}x${exH}:r=30:d=${T}${vTag}`);
        }
        xstackInputs.push(vTag);
        xstackLayouts.push(`${exSlot.x ?? 0}_${exSlot.y - yOff}`);
      }

      filterChains.push(
        `${xstackInputs.join('')}xstack=inputs=${xstackInputs.length}:layout=${xstackLayouts.join('|')}:fill=black${gw ? '[grid_win]' : '[base]'}`
      );
    }

    if (gw) {
      if (gw.bgSource === 'color') {
        const raw = (gw.bgColor || '#000000').trim();
        const hex6 = /^#[0-9a-fA-F]{6}$/.test(raw)
          ? raw.toLowerCase()
          : /^#[0-9a-fA-F]{3}$/.test(raw)
          ? `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase()
          : '#000000';
        filterChains.push(`color=c=${hex6.replace('#', '0x')}:s=${W}x${H}:r=30:d=${T},setsar=1,format=yuv420p[grid_bg]`);
      } else {
        const blurThumbW = Math.max(32, evenFloor(180 * (W / 1080)));
        const blurThumbH = Math.max(32, evenFloor(180 * (H / 1080)));
        const bgTail = extraLongClipInputs.length > 0 ? '' : longTail;
        filterChains.push(
          `[vbg_grid_raw]fps=30,scale=${blurThumbW}:${blurThumbH}:force_original_aspect_ratio=increase:flags=bilinear,crop=${blurThumbW}:${blurThumbH},format=yuv420p,boxblur=6:2,scale=${W}:${H}:flags=bilinear,eq=brightness=-0.06:contrast=1.05${bgTail},setsar=1,format=yuv420p[grid_bg]`
        );
      }
      filterChains.push(`[grid_bg][grid_win]overlay=x=0:y=${gw.y}[base]`);
    }
  } else if (isSingleLayout) {
    // 极简单屏纯享模式 (不分屏)：支持单段或多片段拼接主视频，直接铺满画布作为 [base]
    const lSlot = spec.long.slot;
    const lW = lSlot.w || W;
    const lH = lSlot.h || H;
    appendLongVideoChain('[base]', lW, lH, true);
  } else {
    // (1) 长视频处理（支持多片段拼接，包含前置期间首帧暂停与后置期间尾帧暂停）
    const lSlot = spec.long.slot;
    const lW = lSlot.w || W;
    appendLongVideoChain('[vl]', lW, lSlot.h, isPip);

    // (2) 开场 / 收尾全屏段由「时序分段 stageFx」在 [base] 之后统一叠加（见下方 (3.9)），这里副视频照常生成槽位画面
    const customIntroLabel: string | undefined = undefined;
    const customLoopLabel: string | undefined = undefined;

    // 短视频处理 (前置 Intro + 正文 Loop + 后置 Outro，适配 split2、split3、pip)
    const sSlot = spec.short.slot;
    const sW = sSlot.w || (isSplit3 ? evenFloor(W / 2) : W);
    const leftOutLabel = isSplit3 ? '[vs_left]' : '[vs]';
    appendShortVideoChain(leftOutLabel, sW, sSlot.h, customIntroLabel, customLoopLabel);

    // 如果是三分屏，生成右侧视频并与左侧视频 hstack 水平合并为画布宽度 W 的 [vs]
    if (isSplit3) {
      const fallbackRightW = Math.max(2, W - sW);
      const srSlot = spec.shortRight?.slot || { x: sW, y: sSlot.y, w: fallbackRightW, h: sSlot.h };
      const srW = srSlot.w || fallbackRightW;

      if (idxLoopRight >= 0 && spec.shortRight) {
        const rt = spec.shortRight.loop.transform;
        const rLoopSpec = spec.shortRight.loop;
        const isRightImg = isImagePath(rLoopSpec.path) || Boolean(rLoopSpec.info?.isImage);
        const isRLoopTrimmed =
          !isRightImg &&
          ((rLoopSpec.trimStart !== null && rLoopSpec.trimStart !== undefined) ||
          (rLoopSpec.trimEnd !== null && rLoopSpec.trimEnd !== undefined));

        let rLoopFilter: string;
        if (isRightImg) {
          rLoopFilter = `loop=loop=-1:size=1:start=0,settb=1/${FPS},setpts=N,trim=duration=${T},setpts=PTS-STARTPTS`;
        } else if (isRightPingPong || isRLoopTrimmed) {
          const r = loopRange(rLoopSpec);
          rLoopFilter = loopVideoTail(`r${pingPongId++}`, r.start, r.end, T, isRightPingPong);
        } else if (useInMemRightLoop) {
          const rBufFrames = Math.min(600, Math.max(30, Math.ceil(rightLoopDurSec * 30) + 15));
          rLoopFilter = `loop=loop=-1:size=${rBufFrames}:start=0,trim=duration=${T},setpts=PTS-STARTPTS`;
        } else {
          rLoopFilter = `trim=duration=${T},setpts=PTS-STARTPTS`;
        }

        const srFpsPrefix = isRightImg ? '' : 'fps=30,';
        filterChains.push(
          `[${idxLoopRight}:v]${srFpsPrefix}scale=${rt.scaledW}:${rt.scaledH}:flags=bicubic,crop=${srW}:${srSlot.h}:${rt.cropX}:${rt.cropY},setsar=1,format=yuv420p${shortEnhanceStr},${rLoopFilter}[vs_right]`
        );
      } else {
        // 保护：无右副视频输入时补黑底
        filterChains.push(
          `color=c=black:s=${srW}x${sSlot.h}:r=30:d=${T}[vs_right]`
        );
      }

      // 左右两段 540 视频并排水平拼接为 1080 宽度的完整下半部 [vs]
      filterChains.push(`[vs_left][vs_right]hstack=inputs=2[vs]`);
    }

    // (3) 画中画悬浮小窗 (pip) 或 上下分屏拼接
    if (isPip) {
      const pip = spec.pip || {
        x: spec.short.slot.x ?? 604,
        y: spec.short.slot.y ?? 1080,
        w: spec.short.slot.w ?? 440,
        h: spec.short.slot.h ?? 780,
        borderWidth: 8,
        borderColor: '#ffffff',
        swapVideos: false,
      };

      const actualFgLabel = pip.swapVideos ? '[vl]' : '[vs]';
      const bgLabel = pip.swapVideos ? '[vs]' : '[vl]';
      const fgLabel = actualFgLabel;
      const pipFeather = spec.splitFeather && spec.splitFeather > 0 ? evenCeil(spec.splitFeather) : 0;
      let pipReadyLabel = fgLabel;
      let targetX = pip.x;
      let targetY = pip.y;

      if (pipFeather > 0) {
        // 小窗四周边框柔和羽化融合 (4-Edge Soft Feather Blend)
        const f = Math.max(8, Math.min(Math.floor(Math.min(pip.w, pip.h) * 0.45), pipFeather));
        const blurR = Math.max(2, Math.floor((f - 4) / 4));
        const inset = 2 * blurR + 2;
        const innerW = Math.max(4, pip.w - inset * 2);
        const innerH = Math.max(4, pip.h - inset * 2);
        filterChains.push(
          `color=c=black:s=${pip.w}x${pip.h}:r=30:d=0.04,drawbox=x=${inset}:y=${inset}:w=${innerW}:h=${innerH}:color=white:t=fill,boxblur=${blurR}:2,format=gray,loop=loop=-1:size=1:start=0,setpts=N/30/TB,trim=duration=${T}[pip_mask]`,
          `${fgLabel}format=rgba[pip_rgba]`,
          `[pip_rgba][pip_mask]alphamerge[pip_feathered]`
        );
        pipReadyLabel = '[pip_feathered]';
        targetX = pip.x;
        targetY = pip.y;
      } else {
        const bw = Math.max(0, Math.round(pip.borderWidth / 2) * 2);
        const rawBorder = (pip.borderColor || '#ffffff').trim();
        const safeBorderHex = /^#[0-9a-fA-F]{6}$/.test(rawBorder)
          ? rawBorder.toLowerCase()
          : /^#[0-9a-fA-F]{3}$/.test(rawBorder)
          ? `#${rawBorder[1]}${rawBorder[1]}${rawBorder[2]}${rawBorder[2]}${rawBorder[3]}${rawBorder[3]}`.toLowerCase()
          : '#ffffff';
        const bColor = safeBorderHex.replace('#', '0x');

        if (bw > 0) {
          const padW = pip.w + bw * 2;
          const padH = pip.h + bw * 2;
          const ox = pip.x - bw;
          const oy = pip.y - bw;
          filterChains.push(
            `${fgLabel}pad=w=${padW}:h=${padH}:x=${bw}:y=${bw}:color=${bColor}[pip_box]`
          );
          pipReadyLabel = '[pip_box]';
          targetX = ox;
          targetY = oy;
        } else {
          pipReadyLabel = fgLabel;
          targetX = pip.x;
          targetY = pip.y;
        }
      }

      filterChains.push(`${bgLabel}${pipReadyLabel}overlay=x=${targetX}:y=${targetY}[base]`);
    } else {
      const splitOutLabel = '[base]';
      if (spec.splitFeather && spec.splitFeather > 0) {
        // 开启中缝边缘羽化融合 (Soft Edge Feather Blend)，与 layout.ts 的 evenFloor 保持完全一致
        const isLongTop = spec.long.slot.y === 0;
        const topLabel = isLongTop ? '[vl]' : '[vs]';
        const botLabel = isLongTop ? '[vs]' : '[vl]';
        const topSlot = isLongTop ? spec.long.slot : spec.short.slot;
        const botSlot = isLongTop ? spec.short.slot : spec.long.slot;
        const topSlotH = topSlot.h || 960;
        const f = Math.max(2, Math.min(300, topSlotH - 2, evenFloor(spec.splitFeather)));
        const halfF = evenFloor(f / 2);
        const solidH = Math.max(2, topSlotH - f);
        const botY = botSlot.y ?? Math.max(0, topSlotH - halfF);

        filterChains.push(
          `color=c=white:s=${W}x${solidH}:r=30:d=0.04,format=gray[m_sol]`,
          `gradients=s=${W}x${f}:c0=white:c1=black:x0=0:y0=0:x1=0:y1=${f}:r=30:d=0.04,format=gray[m_grad]`,
          `[m_sol][m_grad]vstack=inputs=2,loop=loop=-1:size=1:start=0,setpts=N/30/TB,trim=duration=${T}[m_top]`,
          `${topLabel}format=rgba[top_rgba]`,
          `[top_rgba][m_top]alphamerge[top_a]`,
          `color=c=black:s=${W}x${H}:r=30:d=${T}[base_canvas]`,
          `[base_canvas]${botLabel}overlay=x=0:y=${botY}[base_with_bot]`,
          `[base_with_bot][top_a]overlay=x=0:y=0${splitOutLabel}`
        );
      } else if (spec.long.slot.y === 0) {
        // 长视频在上方
        filterChains.push(`[vl][vs]vstack=inputs=2${splitOutLabel}`);
      } else {
        // 长视频在下方
        filterChains.push(`[vs][vl]vstack=inputs=2${splitOutLabel}`);
      }
    }
  }

  // (3.9) 时序分段：开场 / 收尾全屏段叠加（缩入 / 渐变 / 瞬切），位于覆层之下
  let stageBase = '[base]';
  for (const st of stageInputs) {
    const seg = st.seg;
    const ex = buildStageFfmpegExprs(seg, W, H);
    const tr = seg.transform;
    const k = st.key;
    const segLen = Math.max(0.1, seg.end - seg.start);
    const isImg = isImagePath(seg.path) || Boolean(seg.info?.isImage);
    // 素材时间轴对齐到成片时间：开场从 0 秒开始；收尾从 seg.start 开始
    const srcTrim = isImg
      ? `trim=duration=${Number((segLen + 0.5).toFixed(3))},setpts=PTS-STARTPTS`
      : `trim=start=${Number(seg.srcStart.toFixed(3))}:duration=${Number(segLen.toFixed(3))},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=0.5,trim=duration=${Number((segLen + 0.2).toFixed(3))},setpts=PTS-STARTPTS`;
    const holdTail = '';
    const shift = seg.start > 0 ? `,setpts=PTS+${Number(seg.start.toFixed(3))}/TB` : '';
    const sizeChain = ex.animated
      ? `,scale=w='${ex.wExpr}':h='${ex.hExpr}':eval=frame:flags=bicubic`
      : '';
    const fadeChain = ex.fade ? `,fade=t=${ex.fade.type}:st=${ex.fade.st}:d=${ex.fade.d}:alpha=1` : '';
    filterChains.push(
      `[${st.inputIdx}:v]fps=30,scale=${tr.scaledW}:${tr.scaledH}:flags=bicubic,crop=${W}:${H}:${tr.cropX}:${tr.cropY},setsar=1,format=yuv420p${shortEnhanceStr},${srcTrim}${holdTail}${shift},format=yuva420p${fadeChain}${sizeChain}[stg_${k}]`
    );
    const next = `[stg_base_${k}]`;
    const pos = ex.animated ? `x='${ex.xExpr}':y='${ex.yExpr}':eval=frame` : 'x=0:y=0';
    const enableEnd =
      seg.kind === 'intro'
        ? Number((ex.enableTo - 0.001).toFixed(3))
        : Number((ex.enableTo + 0.1).toFixed(3));
    filterChains.push(
      `${stageBase}[stg_${k}]overlay=${pos}:eof_action=pass:enable='between(t,${Number(ex.enableFrom.toFixed(3))},${enableEnd})'${next}`
    );
    stageBase = next;
  }

  // (4) 覆层 Overlay 链
  let currentBase = stageBase;
  let overlayStep = 0;

  for (const { layer, inputIdx } of layerInputs) {
    const nextBase = `[b${++overlayStep}]`;
    const tag = `[ov${overlayStep}]`;
    const start = Number(layer.start.toFixed(3));
    const end = Number(layer.end.toFixed(3));
    const opacity = Number((layer.opacity ?? 1).toFixed(2));

    const isStillCard = layer.type === 'textCard' || layer.type === 'waCard';
    // 绝不可在缩放动画 (zoom) 时丢弃 stillCrop：renderCardStill 输出的是已裁掉透明边距的 *_trim.png，
    // 若此处强行置空 stillCrop 并按 isFullFrame=true 处理，会导致卡片以裁切后的小图直接贴到 (0,0) 或按整画布公式严重偏移。
    // buildFfmpegLayerAnimSpec 的非全画幅分支已原生支持围绕 (posX + origW/2, posY + origH/2) 精准居中缩放，且性能更高。
    const stillCrop = isStillCard ? options.stillCrops?.[layer.id] || null : null;
    const rawStillPath = isStillCard ? stillPaths[layer.id] || '' : '';
    const isOrphanTrimmedPng = isStillCard && !stillCrop && /_trim\.png$/i.test(rawStillPath);
    const isFullFrame = isStillCard && !stillCrop && !isOrphanTrimmedPng;
    let posX = stillCrop ? stillCrop.x : isFullFrame ? 0 : Math.round(layer.x);
    let posY = stillCrop ? stillCrop.y : isFullFrame ? 0 : Math.round(layer.y);
    let mediaBoundW = stillCrop ? stillCrop.w : Math.round(layer.w);
    let mediaBoundH = stillCrop ? stillCrop.h : Math.round(layer.h);
    if (layer.type === 'media' && layer.rotation && layer.rotation % 360 !== 0 && layer.w > 0 && layer.h > 0) {
      const w0 = Math.round(layer.w);
      const h0 = Math.round(layer.h);
      const rad = ((layer.rotation % 360) * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const rotW = w0 * cos + h0 * sin;
      const rotH = w0 * sin + h0 * cos;
      mediaBoundW = Math.round(rotW);
      mediaBoundH = Math.round(rotH);
      posX = Math.round(layer.x + (layer.w - rotW) / 2);
      posY = Math.round(layer.y + (layer.h - rotH) / 2);
    }

    const animSpec = buildFfmpegLayerAnimSpec({
      layer,
      start,
      end,
      videoDuration: T,
      canvasW: W,
      canvasH: H,
      isFullFrame,
      posX,
      posY,
      origW: isFullFrame ? W : mediaBoundW,
      origH: isFullFrame ? H : mediaBoundH,
      centerX: Math.round(layer.x + layer.w / 2),
      centerY: Math.round(layer.y + layer.h / 2),
    });

    const hasFadeIn = animSpec.effectiveFadeIn > 0;
    // 传统 fadeOut 仅在视频中途消失 (end < T - 0.05) 时执行；显式出场动画即使到片尾也会按时长退场
    const hasFadeOut =
      animSpec.effectiveFadeOut > 0 && (animSpec.runFadeOutAtVideoEnd || end < T - 0.05);

    const fadeFilters: string[] = [];
    if (opacity < 1) {
      fadeFilters.push(`colorchannelmixer=aa=${opacity}`);
    }
    if (hasFadeIn) {
      const fi = Number(animSpec.effectiveFadeIn.toFixed(3));
      fadeFilters.push(`fade=t=in:st=${start}:d=${fi}:alpha=1`);
    }
    if (hasFadeOut) {
      const fo = Number(animSpec.effectiveFadeOut.toFixed(3));
      const fadeStart = Number(Math.max(start, end - fo).toFixed(3));
      fadeFilters.push(`fade=t=out:st=${fadeStart}:d=${fo}:alpha=1`);
    }

    // 优化静态图层流时长：无中途退场/无动态出场缩放时提前冻结，由 overlay eof_action=repeat 复用尾帧
    const activeDur =
      hasFadeOut || animSpec.hasExitAnim
        ? Number(Math.min(T, Math.max(0.1, end)).toFixed(3))
        : Number(Math.min(T, end, Math.max(0.1, start + Math.max(0, animSpec.effectiveFadeIn) + 0.1)).toFixed(3));

    const extraFilters: string[] = [];
    const isStaticMediaImg = layer.type === 'media' && isStaticImageMediaPath(layer.src || '');
    const usePreLoopYuva =
      (layer.type === 'textCard' || layer.type === 'waCard' || isStaticMediaImg) &&
      !animSpec.scaleFilter;
    if (layer.type === 'textCard' || layer.type === 'waCard') {
      // 将 RGBA → YUVA420P 色彩转换（及静态透明度缩放）提前到 loop 之前，整段视频仅对 1 帧转码一次，
      // 彻底避免 FFmpeg overlay 对 6000+ 帧逐帧重复做 RGBA→YUVA 色彩转换
      if (usePreLoopYuva) {
        if (opacity < 1) {
          extraFilters.push(`format=rgba,colorchannelmixer=aa=${opacity},format=yuva420p`);
        } else {
          extraFilters.push('format=yuva420p');
        }
      }
      // 预渲染静态卡片 PNG 必须在滤镜中 loop 循环并对齐时间基准，防止多线程 libavfilter 遇到单帧 EOF 发生空指针访问违规 (0xC0000005)
      extraFilters.push(`loop=loop=-1:size=1:start=0,setpts=N/30/TB,trim=duration=${activeDur}`);
    }
    if (layer.type === 'media') {
      const isStaticImage = isStaticMediaImg;
      const isVideoOrGif = isVideoMediaPath(layer.src || '') || isGifMediaPath(layer.src || '');
      if (isVideoOrGif) {
        const clipPlayDur = Number(Math.max(0.1, end - start).toFixed(3));
        const ptsExpr = start > 0 ? `PTS-STARTPTS+${start}/TB` : 'PTS-STARTPTS';
        extraFilters.push(`trim=duration=${clipPlayDur},setpts=${ptsExpr}`);
      }
      if (layer.w > 0 && layer.h > 0) {
        extraFilters.push(`scale=${Math.round(layer.w)}:${Math.round(layer.h)}`);
      }
      if (layer.flipH) {
        extraFilters.push('hflip');
      }
      if (layer.flipV) {
        extraFilters.push('vflip');
      }
      if (layer.rotation && layer.rotation % 360 !== 0) {
        const rad = ((layer.rotation % 360) * Math.PI) / 180;
        extraFilters.push(`rotate=${rad.toFixed(4)}:ow=rotw(${rad.toFixed(4)}):oh=roth(${rad.toFixed(4)}):c=none`);
      }
      if ((layer as any).blendMode === 'screen') {
        extraFilters.push('colorkey=0x000000:0.18:0.08');
      } else if ((layer as any).blendMode === 'multiply') {
        extraFilters.push('colorkey=0xffffff:0.18:0.08');
      }
      if (isStaticImage) {
        // 静态贴纸（圣诞树/礼盒/表情条/边框等）同样把透明度与 RGBA→YUVA420P 提前到 loop 之前，仅对单帧执行 1 次
        if (usePreLoopYuva) {
          if (opacity < 1) {
            extraFilters.push(`format=rgba,colorchannelmixer=aa=${opacity},format=yuva420p`);
          } else {
            extraFilters.push('format=yuva420p');
          }
        }
        // 静态图片贴纸素材（箭头、角标、号码图）严格应用 loop 保证帧流持续稳定，消除 EOF 崩溃隐患
        extraFilters.push(`loop=loop=-1:size=1:start=0,setpts=N/30/TB,trim=duration=${activeDur}`);
      }
    }
    const activeFadeFilters = usePreLoopYuva
      ? fadeFilters.filter((f) => !f.startsWith('colorchannelmixer='))
      : fadeFilters;
    const fadeStr = activeFadeFilters.length > 0 ? `,${activeFadeFilters.join(',')}` : '';
    const animScaleStr = animSpec.scaleFilter ? `,${animSpec.scaleFilter}` : '';
    const preFilters = extraFilters.length > 0 ? `${extraFilters.join(',')}` : '';
    if (usePreLoopYuva) {
      filterChains.push(`[${inputIdx}:v]${preFilters}${fadeStr}${tag}`);
    } else {
      const preComma = preFilters ? `${preFilters},` : '';
      filterChains.push(`[${inputIdx}:v]${preComma}format=rgba${fadeStr}${animScaleStr}${tag}`);
    }

    // 若文字卡或邀约卡开启了磨砂模糊 (backdropBlur)，在 FFmpeg 滤镜链中对卡片矩形区域执行实时 crop + boxblur + overlay 磨砂打底
    const hasBackdropBlur =
      (layer.type === 'textCard' &&
        layer.boxEnabled !== false &&
        (layer.bgOpacity ?? 0.85) > 0 &&
        layer.backdropBlur?.enabled &&
        (layer.backdropBlur.amount ?? 0) > 0) ||
      (layer.type === 'waCard' &&
        layer.variant !== 'dual-pill' &&
        layer.boxEnabled !== false &&
        (layer.bgOpacity ?? 1) > 0 &&
        layer.backdropBlur?.enabled &&
        (layer.backdropBlur.amount ?? 0) > 0);
    if (hasBackdropBlur && layer.backdropBlur) {
      const bx = Math.max(0, Math.min(W - 8, Math.round(layer.x)));
      const by = Math.max(0, Math.min(H - 8, Math.round(layer.y)));
      const bw = Math.max(8, Math.min(W - bx, Math.round(layer.w)));
      const bh = Math.max(8, Math.min(H - by, Math.round(layer.h)));
      const maxRadius = Math.max(1, Math.floor(Math.min(bw, bh) / 4) - 1);
      const blurRadius = Math.max(1, Math.min(maxRadius, Math.round(layer.backdropBlur.amount)));
      const blurBase = `[b_blur_${overlayStep}]`;
      filterChains.push(
        `${currentBase}split=2[base_main_${overlayStep}][base_crop_${overlayStep}]`,
        `[base_crop_${overlayStep}]crop=${bw}:${bh}:${bx}:${by},format=rgba,boxblur=${blurRadius}:1[blurred_${overlayStep}]`,
        `[base_main_${overlayStep}][blurred_${overlayStep}]overlay=x=${bx}:y=${by}:eof_action=repeat:enable='between(t,${start},${end})'${blurBase}`
      );
      currentBase = blurBase;
    }

    filterChains.push(
      `${currentBase}${tag}overlay=x=${animSpec.xExpr}:y=${animSpec.yExpr}:eof_action=repeat:enable='between(t,${start},${end})'${nextBase}`
    );
    currentBase = nextBase;
  }

  // 叠加水印（单帧先转为 yuva420p 常驻复用，若有紧致裁剪包围盒则仅混合水印实际区域，彻底消除逐帧全屏 RGBA 转换与混合开销）
  if (idxWatermark >= 0) {
    const nextBaseWm = `[b${++overlayStep}]`;
    const wmX = options.watermarkCrop ? options.watermarkCrop.x : 0;
    const wmY = options.watermarkCrop ? options.watermarkCrop.y : 0;
    filterChains.push(`[${idxWatermark}:v]format=yuva420p[ov_wm]`);
    filterChains.push(`${currentBase}[ov_wm]overlay=${wmX}:${wmY}:eof_action=repeat${nextBaseWm}`);
    currentBase = nextBaseWm;
  }

  if (options.subtitleAssPath) {
    const subBase = `[b_sub]`;
    filterChains.push(
      `${currentBase}ass='${escapeFfmpegFilterPath(options.subtitleAssPath)}'${subBase}`
    );
    currentBase = subBase;
  }

  filterChains.push(`${currentBase}format=yuv420p[vout]`);

  // ================= 音频 Filtergraph 构建 =================
  const audioMixLabels: string[] = [];

  // 长视频音频（支持多片段拼接、起始/结束截取；若开启了前置开场，则在前置播放期间静音延迟 delaySec 毫秒后准时开声，并加柔和淡入消除切入爆音）
  const longPlan = longMultiClipAudioPlan as {
    segs: MultiClipAudioSeg[];
    cycleSec: number | null;
  } | null;
  const hasLongMultiAudio = Boolean(
    longPlan && longPlan.segs.some((sg) => sg.volume > 0 && sg.info?.hasAudio)
  );
  if (spec.long.volume > 0 && (spec.long.info.hasAudio || hasLongMultiAudio) && longPlaySec > 0) {
    const aStart = Number(longTrimStart.toFixed(3));
    const aSrcSpan = Number((longPlaySec * longSpeed).toFixed(3));
    const aEnd = Number((longTrimStart + aSrcSpan).toFixed(3));
    const atempoChain = buildAtempoChain(longSpeed);
    const longAtempoExpr = atempoChain ? `,${atempoChain},atrim=0:${f3(longPlaySec)},asetpts=PTS-STARTPTS` : '';
    const isHookMuteActive =
      ((isPip && spec.pip?.hookEnabled && spec.pip?.hookMuteBase !== false) ||
       (spec.fullscreenHook?.enabled && spec.fullscreenHook?.muteBase !== false)) &&
      !(isPip && spec.pip?.swapVideos);
    const hookDurVal = Number(
      Math.max(0.2, spec.pip?.hookDuration ?? spec.fullscreenHook?.duration ?? 3.0).toFixed(2)
    );
    const hookMuteFilter = isHookMuteActive
      ? `,volume=0:enable='lt(t,${hookDurVal})',afade=t=in:st=${hookDurVal}:d=0.2`
      : '';

    if (longPlan && longPlan.segs.length > 0) {
      const segLabels: string[] = [];
      longPlan.segs.forEach((sg, k) => {
        const sl = `[a_lmc_${k}]`;
        const d = f3(sg.dur);
        const isImg = isImagePath(sg.path) || Boolean(sg.info?.isImage);
        const fades =
          d > 0.05 ? `,afade=t=in:d=0.01,afade=t=out:st=${f3(Math.max(0, d - 0.01))}:d=0.01` : '';
        if (isImg || sg.inputIdx < 0 || sg.volume <= 0 || !sg.info?.hasAudio) {
          filterChains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${d},asetpts=PTS-STARTPTS${sl}`);
        } else {
          const cs = Math.max(0, sg.trimStart ?? 0);
          const ce = sg.trimEnd ?? (sg.info?.durationSec || sg.snippetDur || 5);
          const head = `[${sg.inputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${sg.volume.toFixed(2)},`;
          const body = sg.needLoop
            ? `${loopAudioTail(cs, ce, sg.offset + d)},atrim=start=${f3(sg.offset)},asetpts=PTS-STARTPTS`
            : `atrim=start=${f3(frameAlignedStart(cs) + sg.offset)}:duration=${d},asetpts=PTS-STARTPTS`;
          filterChains.push(`${head}${body},apad=whole_dur=${d},atrim=0:${d}${fades}${sl}`);
        }
        segLabels.push(sl);
      });
      const cycSamples = longPlan.cycleSec ? Math.round(longPlan.cycleSec * FPS) * SAMPLES_PER_FRAME : 0;
      const cyc =
        cycSamples > 0
          ? `,apad=whole_len=${cycSamples},atrim=end_sample=${cycSamples},asetpts=N/48000/TB,aloop=loop=-1:size=${cycSamples}:start=0,asetpts=N/48000/TB`
          : '';
      const delayFilter = delaySec > 0 ? `,adelay=${Math.round(delaySec * 1000)}:all=1` : '';
      const fadeIn = delaySec > 0 && longPlaySec > 0.2 ? `,afade=t=in:st=0:d=0.08` : '';
      const fadeOut =
        padEndSec > 0 && longPlaySec > 0.2
          ? `,afade=t=out:st=${Number(Math.max(0, longPlaySec - 0.08).toFixed(3))}:d=0.08`
          : '';
      const concatExpr =
        segLabels.length > 1 ? `${segLabels.join('')}concat=n=${segLabels.length}:v=0:a=1` : `${segLabels[0]}anull`;
      filterChains.push(
        `${concatExpr}${cyc},atrim=0:${f3(longPlaySec)},asetpts=PTS-STARTPTS${fadeIn}${fadeOut}${delayFilter}${hookMuteFilter}[a_long]`
      );
      audioMixLabels.push('[a_long]');
    } else {
      const longTrimmedLoopAudio =
        needLongLoop && isLongTrimmed ? loopAudioTail(longTrimStart, longTrimEnd, aSrcSpan) : null;
      if (delaySec > 0 || padEndSec > 0) {
        const delayFilter = delaySec > 0 ? `,adelay=${Math.round(delaySec * 1000)}:all=1` : '';
        const fadeIn = delaySec > 0 && longPlaySec > 0.2 ? `,afade=t=in:st=0:d=0.08` : '';
        const fadeOut =
          padEndSec > 0 && longPlaySec > 0.2
            ? `,afade=t=out:st=${Number(Math.max(0, longPlaySec - 0.08).toFixed(3))}:d=0.08`
            : '';
        const aBody = longTrimmedLoopAudio ?? `atrim=${aStart}:${aEnd},asetpts=PTS-STARTPTS`;
        filterChains.push(
          `[${idxLong}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.long.volume.toFixed(2)},${aBody}${longAtempoExpr}${fadeIn}${fadeOut}${delayFilter}${hookMuteFilter}[a_long]`
        );
      } else if (longTrimmedLoopAudio) {
        filterChains.push(
          `[${idxLong}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.long.volume.toFixed(2)},${longTrimmedLoopAudio}${longAtempoExpr}${hookMuteFilter}[a_long]`
        );
      } else if (isLongTrimmed) {
        filterChains.push(
          `[${idxLong}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.long.volume.toFixed(2)},atrim=${aStart}:${aEnd},asetpts=PTS-STARTPTS${longAtempoExpr}${hookMuteFilter}[a_long]`
        );
      } else if (longSpeed !== 1) {
        filterChains.push(
          `[${idxLong}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.long.volume.toFixed(2)},atrim=0:${aSrcSpan},asetpts=PTS-STARTPTS${longAtempoExpr}${hookMuteFilter}[a_long]`
        );
      } else {
        filterChains.push(
          `[${idxLong}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.long.volume.toFixed(2)},atrim=0:${T},asetpts=PTS-STARTPTS${hookMuteFilter}[a_long]`
        );
      }
      audioMixLabels.push('[a_long]');
    }
  }

  // 短视频音频 (支持 前置开场 + 正文循环 + 后置收尾 独立音量、防爆音淡入淡出与静音段精准对齐拼接)
  const introHasAudio =
    idxIntro >= 0 && (spec.short.intro?.volume ?? 0) > 0 && Boolean(spec.short.intro?.info.hasAudio);
  const loopHasAudio =
    loopNeeded &&
    idxLoop >= 0 &&
    (((spec.short.loop.volume ?? 0) > 0 && Boolean(spec.short.loop.info.hasAudio)) ||
      Boolean(
        multiClipAudioPlan &&
          (multiClipAudioPlan as { segs: MultiClipAudioSeg[] }).segs.some((sg) => sg.volume > 0 && sg.info?.hasAudio)
      ));
  const outroHasAudio =
    idxOutro >= 0 && (spec.short.outro?.volume ?? 0) > 0 && Boolean(spec.short.outro?.info.hasAudio);

  if (introHasAudio || loopHasAudio || outroHasAudio) {
    const shortAudioLabels: string[] = [];
    const multiSegAudio = (idxIntro >= 0 ? 1 : 0) + (loopNeeded ? 1 : 0) + (idxOutro >= 0 ? 1 : 0) > 1;

    if (idxIntro >= 0 && spec.short.intro) {
      const di = introPlaySec;
      if (introHasAudio) {
        const isIntroTrimmed =
          (spec.short.intro.trimStart !== null && spec.short.intro.trimStart !== undefined) ||
          (spec.short.intro.trimEnd !== null && spec.short.intro.trimEnd !== undefined);
        const iStart = spec.short.intro.trimStart ?? 0;
        const iEnd = spec.short.intro.trimEnd ?? iStart + di;
        const aTrim = isIntroTrimmed ? `atrim=${Number(iStart.toFixed(3))}:${Number(iEnd.toFixed(3))}` : `atrim=0:${di}`;
        const fadeOut = di > 0.2 ? `,afade=t=out:st=${Number(Math.max(0, di - 0.1).toFixed(3))}:d=0.1` : '';
        filterChains.push(
          `[${idxIntro}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.short.intro.volume.toFixed(2)},${aTrim},asetpts=PTS-STARTPTS${fadeOut},apad=whole_dur=${di},atrim=0:${di},asetpts=PTS-STARTPTS[a_intro]`
        );
        shortAudioLabels.push('[a_intro]');
      } else if (multiSegAudio) {
        filterChains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${di},asetpts=PTS-STARTPTS[a_intro]`);
        shortAudioLabels.push('[a_intro]');
      }
    }

    if (loopNeeded) {
      const dl = loopPlaySec;
      if (loopHasAudio) {
        const fadeIn = idxIntro >= 0 && dl > 0.2 ? `,afade=t=in:st=0:d=0.1` : '';
        const fadeOut =
          idxOutro >= 0 && dl > 0.2 ? `,afade=t=out:st=${Number(Math.max(0, dl - 0.1).toFixed(3))}:d=0.1` : '';
        // 截取片段 / 往返：原声与画面同区间、同周期循环（单段时）；未截取则整条随 -stream_loop 循环，天然同步
        const ls0 = spec.short.loop;
        const exactAudio =
          !(spec.short.extraClips && spec.short.extraClips.length > 0) && (isTrimmedLoop(ls0) || shouldPingPong(ls0));
        const plan = multiClipAudioPlan as { segs: MultiClipAudioSeg[]; cycleSec: number | null } | null;
        if (plan && plan.segs.length > 0) {
          const segLabels: string[] = [];
          plan.segs.forEach((sg, k) => {
            const sl = `[a_mc_${k}]`;
            const d = f3(sg.dur);
            const isImg = isImagePath(sg.path) || Boolean(sg.info?.isImage);
            const fades = d > 0.05 ? `,afade=t=in:d=0.01,afade=t=out:st=${f3(Math.max(0, d - 0.01))}:d=0.01` : '';
            if (isImg || sg.inputIdx < 0 || sg.volume <= 0 || !sg.info?.hasAudio) {
              filterChains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${d},asetpts=PTS-STARTPTS${sl}`);
            } else {
              const cs = Math.max(0, sg.trimStart ?? 0);
              const ce = sg.trimEnd ?? (sg.info?.durationSec || sg.snippetDur || 5);
              const head = `[${sg.inputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${sg.volume.toFixed(2)},`;
              const body = sg.needLoop
                ? `${loopAudioTail(cs, ce, sg.offset + d)},atrim=start=${f3(sg.offset)},asetpts=PTS-STARTPTS`
                : `atrim=start=${f3(frameAlignedStart(cs) + sg.offset)}:duration=${d},asetpts=PTS-STARTPTS`;
              filterChains.push(`${head}${body},apad=whole_dur=${d},atrim=0:${d}${fades}${sl}`);
            }
            segLabels.push(sl);
          });
          const cycSamples = plan.cycleSec ? Math.round(plan.cycleSec * FPS) * SAMPLES_PER_FRAME : 0;
          const cyc =
            cycSamples > 0
              ? `,apad=whole_len=${cycSamples},atrim=end_sample=${cycSamples},asetpts=N/48000/TB,aloop=loop=-1:size=${cycSamples}:start=0,asetpts=N/48000/TB`
              : '';
          filterChains.push(
            `${segLabels.join('')}concat=n=${segLabels.length}:v=0:a=1${cyc},atrim=0:${dl},asetpts=PTS-STARTPTS${fadeIn}${fadeOut}[a_loop]`
          );
          shortAudioLabels.push('[a_loop]');
        } else {
        const loopAudio = exactAudio
          ? (() => {
              const r = loopRange(ls0);
              return loopAudioTail(r.start, r.end, dl);
            })()
          : `atrim=0:${dl},asetpts=PTS-STARTPTS`;
        filterChains.push(
          `[${idxLoop}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.short.loop.volume.toFixed(2)},${loopAudio}${fadeIn}${fadeOut}[a_loop]`
        );
        shortAudioLabels.push('[a_loop]');
        }
      } else if (multiSegAudio) {
        filterChains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${dl},asetpts=PTS-STARTPTS[a_loop]`);
        shortAudioLabels.push('[a_loop]');
      }
    }

    if (idxOutro >= 0 && spec.short.outro) {
      const doSec = outroPlaySec;
      if (outroHasAudio) {
        const isOutroTrimmed =
          (spec.short.outro.trimStart !== null && spec.short.outro.trimStart !== undefined) ||
          (spec.short.outro.trimEnd !== null && spec.short.outro.trimEnd !== undefined);
        const oStart = spec.short.outro.trimStart ?? 0;
        const oEnd = spec.short.outro.trimEnd ?? oStart + doSec;
        const aTrim = isOutroTrimmed ? `atrim=${Number(oStart.toFixed(3))}:${Number(oEnd.toFixed(3))}` : `atrim=0:${doSec}`;
        const fadeIn = doSec > 0.2 ? `,afade=t=in:st=0:d=0.1` : '';
        filterChains.push(
          `[${idxOutro}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.short.outro.volume.toFixed(2)},${aTrim},asetpts=PTS-STARTPTS${fadeIn},apad=whole_dur=${doSec},atrim=0:${doSec},asetpts=PTS-STARTPTS[a_outro]`
        );
        shortAudioLabels.push('[a_outro]');
      } else if (multiSegAudio) {
        filterChains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${doSec},asetpts=PTS-STARTPTS[a_outro]`);
        shortAudioLabels.push('[a_outro]');
      }
    }

    const shortHookMute =
      isPip && Boolean(spec.pip?.hookEnabled) && spec.pip?.hookMuteBase !== false && Boolean(spec.pip?.swapVideos);
    const shortHookDur =
      spec.pip?.hookDuration != null ? Number(Math.max(0.2, spec.pip.hookDuration).toFixed(2)) : 3.0;
    const shortHookMuteFilter = shortHookMute
      ? `,volume=0:enable='lt(t,${shortHookDur})',afade=t=in:st=${shortHookDur}:d=0.2`
      : '';

    if (shortAudioLabels.length > 1) {
      filterChains.push(
        `${shortAudioLabels.join('')}concat=n=${shortAudioLabels.length}:v=0:a=1${shortHookMute ? '[a_short_raw]' : '[a_short]'}`
      );
      if (shortHookMute) {
        filterChains.push(`[a_short_raw]anull${shortHookMuteFilter}[a_short]`);
      }
      audioMixLabels.push('[a_short]');
    } else if (shortAudioLabels.length === 1) {
      if (shortHookMute) {
        filterChains.push(`${shortAudioLabels[0]}anull${shortHookMuteFilter}[a_short]`);
        audioMixLabels.push('[a_short]');
      } else {
        audioMixLabels.push(shortAudioLabels[0]);
      }
    }
  }

  // 第 2 路副视频音频 (三分屏 / 多格分屏)
  if (
    (isSplit3 || isGrid) &&
    spec.shortRight &&
    idxLoopRight >= 0 &&
    spec.shortRight.loop.volume > 0 &&
    spec.shortRight.loop.info?.hasAudio
  ) {
    filterChains.push(
      `[${idxLoopRight}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.shortRight.loop.volume.toFixed(2)},${
        isTrimmedLoop(spec.shortRight.loop) || shouldPingPong(spec.shortRight.loop)
          ? loopAudioTail(loopRange(spec.shortRight.loop).start, loopRange(spec.shortRight.loop).end, T)
          : `atrim=0:${T},asetpts=PTS-STARTPTS`
      }[a_right]`
    );
    audioMixLabels.push('[a_right]');
  }

  // 第 3、第 4 及更多额外副视频音频 (自由切割多格分屏)
  if (isGrid && extraShortInputs.length > 0) {
    for (let k = 0; k < extraShortInputs.length; k++) {
      const { item, inputIdx } = extraShortInputs[k];
      if (inputIdx >= 0 && item.loop.volume > 0 && item.loop.info?.hasAudio) {
        const aLbl = `[a_ex_${k}]`;
        filterChains.push(
          `[${inputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${item.loop.volume.toFixed(2)},${
            isTrimmedLoop(item.loop) || shouldPingPong(item.loop)
              ? loopAudioTail(loopRange(item.loop).start, loopRange(item.loop).end, T)
              : `atrim=0:${T},asetpts=PTS-STARTPTS`
          }${aLbl}`
        );
        audioMixLabels.push(aLbl);
      }
    }
  }

  // BGM 音频
  if (idxBgm >= 0 && spec.bgm) {
    filterChains.push(
      `[${idxBgm}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.bgm.volume.toFixed(2)},atrim=0:${T},asetpts=PTS-STARTPTS[a_bgm]`
    );
    audioMixLabels.push('[a_bgm]');
  }

  // 最终音频混合
  if (audioMixLabels.length > 1) {
    filterChains.push(
      `${audioMixLabels.join('')}amix=inputs=${audioMixLabels.length}:normalize=0:duration=longest,atrim=0:${T}[aout]`
    );
  } else if (audioMixLabels.length === 1) {
    filterChains.push(`${audioMixLabels[0]}atrim=0:${T}[aout]`);
  } else {
    // 无任何有效音轨，生成一条标准立体声静音轨保证平台兼容性
    filterChains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${T}[aout]`);
  }

  // ================= 组装完整命令行参数 =================
  // 根据画质档位调整缩放采样算法：ultra 使用 lanczos 锐利重采样，high/fast 均保持 bicubic 避免放大裁切发虚
  const finalFilterChains = filterChains.map((chain) => {
    if (quality === 'ultra') {
      return chain.replace(/:flags=bicubic/g, ':flags=lanczos');
    }
    return chain;
  });

  // 正常情况下对主/副非透明视频流启用硬件解码 (-hwaccel cuda / -hwaccel videotoolbox) 释放 CPU 解码瓶颈；
  // 若未启用硬解或回退软解，所有视频与静态图均锁定 -threads 1 单线程安全解码，彻底避免 Windows pthreads 版 FFmpeg 帧级多线程竞态崩溃 (0xC0000005)。
  const hwDecodeAccel = options.hwDecode
    ? encoder === 'h264_nvenc'
      ? 'cuda'
      : encoder === 'h264_videotoolbox'
      ? 'videotoolbox'
      : null
    : null;
  const hasExplicitThreading = Boolean(
    hwDecodeAccel ||
    (options.threads && options.threads > 0) ||
    (options.inputThreads && options.inputThreads > 0)
  );
  const videoInputThreads = hasExplicitThreading
    ? Math.max(1, Math.min(2, options.inputThreads ?? 1))
    : 0;
  const threadedInputs: string[] = [];
  let curInputIdx = 0;
  for (let i = 0; i < inputs.length; i++) {
    if (inputs[i] === '-i') {
      const nextPath = inputs[i + 1] || '';
      const isStillImg = /\.(png|jpe?g|webp|bmp|tiff?)$/i.test(nextPath);
      if (hwDecodeAccel && hwDecodableInputIndices.has(curInputIdx) && !isStillImg) {
        threadedInputs.push('-hwaccel', hwDecodeAccel);
      } else if (hasExplicitThreading) {
        threadedInputs.push('-threads', String(isStillImg ? 1 : videoInputThreads));
      }
      curInputIdx++;
    }
    threadedInputs.push(inputs[i]);
  }
  const filterThreadCount = String(options.filterThreads ?? (options.threads ? 1 : 0));

  const args = [
    '-y',
    '-progress', 'pipe:1',
    '-nostats',
    ...(hasExplicitThreading ? [] : ['-threads', String(options.threads ?? 0)]),
    '-filter_threads', filterThreadCount,
    '-filter_complex_threads', filterThreadCount,
    ...threadedInputs,
    '-filter_complex', finalFilterChains.join(';'),
    '-map', '[vout]',
    '-map', '[aout]',
    '-t', String(T),
    '-r', '30',
  ];

  if (options.threads && options.threads > 0) {
    args.push('-threads', String(options.threads));
  }

  const defaultMaxRateKbps = quality === 'ultra' ? 28000 : quality === 'fast' ? 3500 : 18000;
  const defaultAudioKbps = quality === 'ultra' ? 256 : quality === 'fast' ? 128 : 192;
  const sizeCap = computeBitrateCapForMaxSizeMB(
    T,
    options.maxFileSizeMB,
    defaultMaxRateKbps,
    defaultAudioKbps
  );
  const maxRateArg = sizeCap?.applied
    ? `${sizeCap.videoMaxRateKbps}k`
    : quality === 'ultra'
    ? '28M'
    : quality === 'fast'
    ? '3500k'
    : '18M';
  const bufSizeArg = sizeCap?.applied
    ? `${sizeCap.videoBufsizeKbps}k`
    : quality === 'ultra'
    ? '56M'
    : quality === 'fast'
    ? '7000k'
    : '36M';
  const nvencBvArg = sizeCap?.applied && sizeCap.videoTargetKbps ? `${sizeCap.videoTargetKbps}k` : '0';

  if (encoder === 'h264_nvenc') {
    const allowBRef = options.nvencBRef !== false;
    if (quality === 'ultra') {
      args.push(
        '-c:v', 'h264_nvenc',
        '-preset', 'p6',
        '-tune', 'hq',
        '-rc', 'vbr',
        '-cq', '16',
        '-b:v', nvencBvArg,
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg,
        '-g', '60',
        '-rc-lookahead', '32',
        '-multipass', 'fullres',
        ...(allowBRef ? ['-b_ref_mode', 'middle'] : []),
        '-spatial-aq', '1',
        '-temporal-aq', '1',
        '-aq-strength', '8',
        '-profile:v', 'high',
        '-pix_fmt', 'yuv420p'
      );
    } else if (quality === 'fast') {
      // 极速小体积保清晰度档：1080P 单遍 p2 硬件编码 + CQ26 + 峰值 3.5Mbps + AQ 保护人脸与文字边缘，约 15~22MB/分钟
      args.push(
        '-c:v', 'h264_nvenc',
        '-preset', 'p2',
        '-rc', 'vbr',
        '-cq', '26',
        '-b:v', nvencBvArg,
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg,
        '-g', '60',
        '-spatial-aq', '1',
        '-aq-strength', '6',
        '-profile:v', 'high',
        '-pix_fmt', 'yuv420p'
      );
    } else {
      args.push(
        '-c:v', 'h264_nvenc',
        '-preset', 'p5',
        '-tune', 'hq',
        '-rc', 'vbr',
        '-cq', '19',
        '-b:v', nvencBvArg,
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg,
        '-g', '60',
        '-rc-lookahead', '24',
        '-multipass', 'qres',
        ...(allowBRef ? ['-b_ref_mode', 'middle'] : []),
        '-spatial-aq', '1',
        '-temporal-aq', '1',
        '-aq-strength', '7',
        '-profile:v', 'high',
        '-pix_fmt', 'yuv420p'
      );
    }
  } else if (encoder === 'h264_videotoolbox') {
    const allowVtQ = options.videotoolboxQ !== false;
    args.push('-c:v', 'h264_videotoolbox', '-allow_sw', '1');
    if (sizeCap?.applied && sizeCap.videoTargetKbps) {
      // 有严格体积上限时强制走码率模式（绝不传 -q:v，避免 Apple Silicon 忽略 -maxrate 导致超标）
      args.push(
        '-b:v', `${sizeCap.videoTargetKbps}k`,
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg
      );
    } else if (quality === 'fast') {
      // 轻量极速小体积档：统一走码率模式保证约 15~22MB/分钟
      args.push(
        '-b:v', '2600k',
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg
      );
    } else if (allowVtQ) {
      // Apple Silicon 恒定画质模式 (-q:v)
      args.push(
        '-q:v', quality === 'ultra' ? '75' : '64',
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg
      );
    } else {
      // Intel Mac / 旧版 FFmpeg 码率兼容模式 (-b:v)
      args.push(
        '-b:v', quality === 'ultra' ? '14000k' : '8000k',
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg
      );
    }
    args.push(
      '-g', '60',
      '-profile:v', 'high',
      '-pix_fmt', 'yuv420p'
    );
  } else {
    if (quality === 'ultra') {
      args.push(
        '-c:v', 'libx264',
        '-preset', 'medium',
        '-crf', '17',
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg,
        '-g', '60',
        '-keyint_min', '30',
        '-profile:v', 'high',
        '-pix_fmt', 'yuv420p'
      );
    } else if (quality === 'fast') {
      args.push(
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '25',
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg,
        '-g', '60',
        '-keyint_min', '30',
        '-profile:v', 'high',
        '-pix_fmt', 'yuv420p'
      );
    } else {
      args.push(
        '-c:v', 'libx264',
        '-preset', 'faster',
        '-crf', '19',
        '-maxrate', maxRateArg,
        '-bufsize', bufSizeArg,
        '-g', '60',
        '-keyint_min', '30',
        '-profile:v', 'high',
        '-pix_fmt', 'yuv420p'
      );
    }
  }

  const audioBitrate = `${sizeCap?.applied ? sizeCap.audioKbps : defaultAudioKbps}k`;

  args.push(
    '-c:a', 'aac',
    '-b:a', audioBitrate,
    '-movflags', '+faststart',
    spec.outputPath
  );

  return args;
}
