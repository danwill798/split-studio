import type { FaceDetector } from '@mediapipe/tasks-vision';
import {
  aggregateWeightedFaceBoxes,
  buildFaceSearchRois,
  ComputedFaceFraming,
  computeFaceFraming,
  computeOverlaySafeInsets,
  summarizeFaceSamples,
  type FaceMotionEnvelope,
  DEFAULT_FACE_FRAMING_AXES,
  DEFAULT_FACE_Y_RATIO,
  FACE_FRAMING_PRESETS,
  FACE_Y_RATIO_MAX,
  FACE_Y_RATIO_MIN,
  FaceBox,
  FaceFramingAxes,
  FaceFramingPreset,
  mapCropBoxToSource,
  medianFaceBox,
  nudgeFaceFraming,
  RectBox,
  verifyFaceFramingResult,
  WeightedFaceSample,
} from '../../shared/face-framing-math.js';
import { isMediaImage, resolveRow } from '../../shared/resolve.js';
import { Framing, MediaInfo, Preset, Project, Row } from '../../shared/types.js';

export {
  DEFAULT_FACE_FRAMING_AXES,
  DEFAULT_FACE_Y_RATIO,
  FACE_FRAMING_PRESETS,
  FACE_Y_RATIO_MAX,
  FACE_Y_RATIO_MIN,
  nudgeFaceFraming,
};
export type { FaceBox, FaceFramingAxes, FaceFramingPreset };

export interface FaceDetectionResult {
  hasFace: boolean;
  box?: FaceBox;
  /** 首/中/尾多帧人脸活动范围（仅视频且 >=2 帧检出时提供） */
  envelope?: FaceMotionEnvelope | null;
  srcW: number;
  srcH: number;
}

export interface FaceFramingRunOptions {
  preset?: FaceFramingPreset;
  /** 人脸中心在可见窗口中的目标纵向比例（0.32 ~ 0.70，默认 0.50 正中） */
  targetYRatio?: number;
  /** 是否自动扣除标题卡遮挡区域再计算脸部位置与缩放（默认 true） */
  avoidTitleCard?: boolean;
  /** 是否调整水平 X 坐标 */
  adjustX?: boolean;
  /** 是否调整垂直 Y 坐标 */
  adjustY?: boolean;
  /** 是否调整缩放 zoom */
  adjustZoom?: boolean;
}

const PRESET_STORAGE_KEY = 'split_studio_face_framing_preset';
const Y_RATIO_STORAGE_KEY = 'split_studio_face_framing_y_ratio';
const AVOID_TITLE_STORAGE_KEY = 'split_studio_face_framing_avoid_title';
const AXES_STORAGE_KEY = 'split_studio_face_framing_axes';

export function getSavedFaceFramingAxes(): FaceFramingAxes {
  try {
    const raw = localStorage.getItem(AXES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const next: FaceFramingAxes = {
        adjustX: parsed?.adjustX !== false,
        adjustY: parsed?.adjustY !== false,
        adjustZoom: parsed?.adjustZoom !== false,
      };
      if (next.adjustX || next.adjustY || next.adjustZoom) return next;
    }
  } catch {}
  return { ...DEFAULT_FACE_FRAMING_AXES };
}

export function saveFaceFramingAxes(axes: FaceFramingAxes): void {
  try {
    const safe: FaceFramingAxes =
      axes.adjustX || axes.adjustY || axes.adjustZoom
        ? { adjustX: Boolean(axes.adjustX), adjustY: Boolean(axes.adjustY), adjustZoom: Boolean(axes.adjustZoom) }
        : { ...DEFAULT_FACE_FRAMING_AXES };
    localStorage.setItem(AXES_STORAGE_KEY, JSON.stringify(safe));
  } catch {}
}

export function getSavedFaceFramingPreset(): FaceFramingPreset {
  try {
    const val = localStorage.getItem(PRESET_STORAGE_KEY);
    if (val === 'closeup' || val === 'extreme' || val === 'medium') return val;
  } catch {}
  return 'closeup';
}

export function saveFaceFramingPreset(preset: FaceFramingPreset): void {
  try {
    localStorage.setItem(PRESET_STORAGE_KEY, preset);
  } catch {}
}

export function getSavedFaceTargetYRatio(): number {
  try {
    const raw = localStorage.getItem(Y_RATIO_STORAGE_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.max(FACE_Y_RATIO_MIN, Math.min(FACE_Y_RATIO_MAX, Math.round(n * 100) / 100));
    }
  } catch {}
  return DEFAULT_FACE_Y_RATIO;
}

export function saveFaceTargetYRatio(ratio: number): void {
  try {
    const clamped = Math.max(FACE_Y_RATIO_MIN, Math.min(FACE_Y_RATIO_MAX, Math.round(ratio * 100) / 100));
    localStorage.setItem(Y_RATIO_STORAGE_KEY, String(clamped));
  } catch {}
}

export function getSavedFaceAvoidTitle(): boolean {
  try {
    const raw = localStorage.getItem(AVOID_TITLE_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {}
  return false;
}

export function saveFaceAvoidTitle(avoid: boolean): void {
  try {
    localStorage.setItem(AVOID_TITLE_STORAGE_KEY, avoid ? '1' : '0');
  } catch {}
}

/** 一键清空浏览器里保存的追脸自定义参数与识别缓存，彻底恢复最初默认配置 */
export function resetSavedFaceFramingOptions(): void {
  try {
    localStorage.removeItem(PRESET_STORAGE_KEY);
    localStorage.removeItem(Y_RATIO_STORAGE_KEY);
    localStorage.removeItem(AVOID_TITLE_STORAGE_KEY);
    localStorage.removeItem(AXES_STORAGE_KEY);
  } catch {}
  mediaFaceCache.clear();
}

let detectorPromise: Promise<FaceDetector> | null = null;
let visionTasksPromise: Promise<Awaited<ReturnType<typeof import('@mediapipe/tasks-vision').FilesetResolver.forVisionTasks>>> | null = null;
let detectorDelegate: 'GPU' | 'CPU' = 'GPU';
let gpuFallbackWarned = false;

async function getVisionTasks() {
  if (!visionTasksPromise) {
    visionTasksPromise = (async () => {
      const { FilesetResolver } = await import('@mediapipe/tasks-vision');
      return await FilesetResolver.forVisionTasks('/models/face-detector/wasm');
    })().catch((err) => {
      visionTasksPromise = null;
      throw err;
    });
  }
  return visionTasksPromise;
}

async function createFaceDetector(delegate: 'GPU' | 'CPU'): Promise<FaceDetector> {
  const { FaceDetector: MpFaceDetector } = await import('@mediapipe/tasks-vision');
  const vision = await getVisionTasks();
  const modelAssetPath = '/models/face-detector/blaze_face_short_range.tflite';
  return await MpFaceDetector.createFromOptions(vision, {
    baseOptions: { modelAssetPath, delegate },
    runningMode: 'IMAGE',
    minDetectionConfidence: 0.45,
  });
}

async function getFaceDetector(forceCpu = false): Promise<FaceDetector> {
  if (forceCpu && detectorDelegate === 'GPU') {
    if (!gpuFallbackWarned) {
      gpuFallbackWarned = true;
      console.warn('[faceFraming] GPU detector failed at runtime, falling back to CPU delegate');
    }
    const prev = detectorPromise;
    detectorDelegate = 'CPU';
    detectorPromise = null;
    if (prev) {
      prev.then((d) => {
        try {
          d.close();
        } catch {}
      }).catch(() => {});
    }
  }
  if (detectorPromise) return detectorPromise;
  detectorPromise = (async () => {
    if (!forceCpu && detectorDelegate === 'GPU') {
      try {
        const det = await createFaceDetector('GPU');
        detectorDelegate = 'GPU';
        return det;
      } catch {
        detectorDelegate = 'CPU';
        return await createFaceDetector('CPU');
      }
    }
    detectorDelegate = 'CPU';
    return await createFaceDetector('CPU');
  })().catch((err) => {
    detectorPromise = null;
    throw err;
  });
  return detectorPromise;
}

const mediaFaceCache = new Map<string, FaceDetectionResult>();

export async function getSharedFaceDetector(): Promise<FaceDetector> {
  return getFaceDetector();
}

export function detectFaceInSource(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  detector: FaceDetector
): FaceBox | null {
  return detectFaceInSourceWithFallback(source, srcW, srcH, detector);
}

export async function seekVideoElementTo(video: HTMLVideoElement, targetSec: number): Promise<boolean> {
  return seekVideoFrame(video, targetSec);
}

export function toLocalMediaUrl(filePath: string): string {
  return toMediaUrl(filePath);
}

export function clearFaceDetectionCache(): void {
  mediaFaceCache.clear();
}

const ALREADY_MEDIA_URL_RE =
  /^(?:https?:\/\/|data:|blob:|\/(?:media\?|api\/|stickers\/|models\/|fonts\/|assets\/))/i;

function toMediaUrl(filePath: string): string {
  const trimmed = (filePath || '').trim();
  if (!trimmed) return '';
  if (ALREADY_MEDIA_URL_RE.test(trimmed)) {
    return trimmed;
  }
  return `/media?path=${encodeURIComponent(trimmed)}`;
}

function pickBestFaceBox(
  detections: Array<{ boundingBox?: { originX: number; originY: number; width: number; height: number }; categories?: Array<{ score?: number }> }>,
  scaleBackX: number,
  scaleBackY: number
): FaceBox | null {
  if (!detections || detections.length === 0) return null;
  let best: FaceBox | null = null;
  let bestScore = -1;
  for (const det of detections) {
    const bb = det.boundingBox;
    if (!bb || bb.width <= 4 || bb.height <= 4) continue;
    const origW = bb.width * scaleBackX;
    const origH = bb.height * scaleBackY;
    if (origW < 10 || origH < 10) continue;
    const aspect = origW / Math.max(1, origH);
    if (aspect < 0.4 || aspect > 2.2) continue;
    const conf = det.categories?.[0]?.score ?? 0.8;
    const areaScore = Math.sqrt(bb.width * bb.height) * (0.6 + conf);
    if (areaScore > bestScore) {
      bestScore = areaScore;
      best = {
        x: bb.originX * scaleBackX,
        y: bb.originY * scaleBackY,
        width: origW,
        height: origH,
        score: conf,
      };
    }
  }
  return best;
}

function drawCropToCanvas(
  source: CanvasImageSource,
  crop: RectBox,
  maxSide = 512
): { canvas: HTMLCanvasElement; scaleX: number; scaleY: number } | null {
  if (crop.w <= 0 || crop.h <= 0) return null;
  const ratio = Math.min(1, maxSide / Math.max(crop.w, crop.h));
  const w = Math.max(16, Math.round(crop.w * ratio));
  const h = Math.max(16, Math.round(crop.h * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) return null;
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
  return { canvas, scaleX: crop.w / w, scaleY: crop.h / h };
}

interface DetectAttemptResult {
  box: FaceBox | null;
  errorCount: number;
}

function runFaceDetectionWithFallback(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  detector: FaceDetector
): DetectAttemptResult {
  let errorCount = 0;
  const fullCrop: RectBox = { x: 0, y: 0, w: srcW, h: srcH };
  const fullScaled = drawCropToCanvas(source, fullCrop, 384);
  if (fullScaled) {
    try {
      const out = detector.detect(fullScaled.canvas);
      const best = pickBestFaceBox(out.detections as any, fullScaled.scaleX, fullScaled.scaleY);
      if (best) return { box: best, errorCount };
    } catch {
      errorCount += 1;
    }
  }

  for (const roi of buildFaceSearchRois(srcW, srcH)) {
    const scaled = drawCropToCanvas(source, roi, 512);
    if (!scaled) continue;
    try {
      const out = detector.detect(scaled.canvas);
      const localBest = pickBestFaceBox(out.detections as any, scaled.scaleX, scaled.scaleY);
      if (localBest) {
        return { box: mapCropBoxToSource(roi, localBest), errorCount };
      }
    } catch {
      errorCount += 1;
    }
  }

  return { box: null, errorCount };
}

/** 整帧优先检测；若漏检（如 9:16 站姿/远景讲台小脸），自动按上半幅/局部 ROI 多尺度放大再检一次并映射回原坐标 */
function detectFaceInSourceWithFallback(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  detector: FaceDetector
): FaceBox | null {
  return runFaceDetectionWithFallback(source, srcW, srcH, detector).box;
}

async function detectFaceInImageUrl(
  url: string,
  detector: FaceDetector,
  initialDelegate: 'GPU' | 'CPU'
): Promise<FaceDetectionResult> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      const w = img.naturalWidth || 1;
      const h = img.naturalHeight || 1;
      try {
        let attempt = runFaceDetectionWithFallback(img, w, h, detector);
        if (!attempt.box && attempt.errorCount > 0 && initialDelegate === 'GPU') {
          try {
            const cpuDetector = await getFaceDetector(true);
            attempt = runFaceDetectionWithFallback(img, w, h, cpuDetector);
          } catch {}
        }
        resolve(
          attempt.box
            ? { hasFace: true, box: attempt.box, srcW: w, srcH: h }
            : { hasFace: false, srcW: w, srcH: h }
        );
      } catch {
        resolve({ hasFace: false, srcW: w, srcH: h });
      }
    };
    img.onerror = () => resolve({ hasFace: false, srcW: 0, srcH: 0 });
    img.src = url;
  });
}

async function seekVideoFrame(video: HTMLVideoElement, targetSec: number): Promise<boolean> {
  const waitFrame = () =>
    new Promise<void>((r) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => r());
      } else {
        setTimeout(r, 16);
      }
    });

  if (Math.abs(video.currentTime - targetSec) < 0.04 && video.readyState >= 2) {
    await waitFrame();
    return true;
  }
  const sought = await new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      resolve(ok);
    };
    const onSeeked = () => finish(video.readyState >= 2);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(video.readyState >= 2), 3200);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    try {
      video.currentTime = targetSec;
    } catch {
      finish(false);
    }
  });
  if (sought) await waitFrame();
  return sought;
}

async function detectFaceInVideoUrl(
  url: string,
  detector: FaceDetector,
  initialDelegate: 'GPU' | 'CPU',
  trimStart?: number | null,
  trimEnd?: number | null
): Promise<FaceDetectionResult> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  let activeDetector = detector;
  let activeDelegate: 'GPU' | 'CPU' = initialDelegate;
  let retriedCpu = false;

  const detectCurrentFrame = async (srcW: number, srcH: number): Promise<FaceBox | null> => {
    let attempt = runFaceDetectionWithFallback(video, srcW, srcH, activeDetector);
    if (!attempt.box && attempt.errorCount > 0 && !retriedCpu && activeDelegate === 'GPU') {
      retriedCpu = true;
      try {
        activeDetector = await getFaceDetector(true);
        activeDelegate = 'CPU';
        attempt = runFaceDetectionWithFallback(video, srcW, srcH, activeDetector);
      } catch {}
    }
    return attempt.box;
  };

  try {
    const loaded = await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        video.removeEventListener('loadedmetadata', onMeta);
        video.removeEventListener('error', onErr);
        resolve(ok);
      };
      const onMeta = () => finish(true);
      const onErr = () => finish(false);
      const timer = setTimeout(() => finish(video.readyState >= 1), 8000);
      video.addEventListener('loadedmetadata', onMeta);
      video.addEventListener('error', onErr);
      video.src = url;
    });

    if (!loaded || !video.videoWidth || !video.videoHeight) {
      return { hasFace: false, srcW: 0, srcH: 0 };
    }

    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    const rawDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
    const segStart = Math.max(0.05, Math.min(rawDur - 0.15, trimStart ?? 0));
    const segEnd =
      trimEnd && trimEnd > segStart + 0.15 ? Math.min(rawDur - 0.08, trimEnd) : Math.max(segStart + 0.1, rawDur - 0.08);
    const span = Math.max(0.1, segEnd - segStart);
    // 还原最初稳健的中段 3 帧采样（20% / 50% / 80%）+ 纯中位数聚合，避开片头片尾转场/黑场/切镜
    const sampleTimes =
      span <= 0.6
        ? [segStart + span * 0.5]
        : [segStart + span * 0.2, segStart + span * 0.5, segStart + span * 0.8];

    const detectedBoxes: FaceBox[] = [];
    for (const t of sampleTimes) {
      const ok = await seekVideoFrame(video, t);
      if (!ok) continue;
      const best = await detectCurrentFrame(srcW, srcH);
      if (best) detectedBoxes.push(best);
    }

    // 仅当主采样 3 帧全未检出人脸时，兜底探测 35% / 65%
    if (detectedBoxes.length === 0 && span > 1.2) {
      for (const t of [segStart + span * 0.35, segStart + span * 0.65]) {
        const ok = await seekVideoFrame(video, t);
        if (!ok) continue;
        const best = await detectCurrentFrame(srcW, srcH);
        if (best) {
          detectedBoxes.push(best);
          break;
        }
      }
    }

    const med = medianFaceBox(detectedBoxes);
    return med
      ? { hasFace: true, box: med, envelope: null, srcW, srcH }
      : { hasFace: false, srcW, srcH };
  } finally {
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {}
  }
}

/** 对本地视频或图片进行 3 帧中位数离线人脸检测（按路径+截取区间自动缓存） */
export async function detectFaceInMedia(
  filePath: string,
  options?: { trimStart?: number | null; trimEnd?: number | null }
): Promise<FaceDetectionResult> {
  const cleanPath = (filePath || '').trim();
  if (!cleanPath) return { hasFace: false, srcW: 0, srcH: 0 };

  const cacheKey = `${cleanPath}|${options?.trimStart ?? ''}|${options?.trimEnd ?? ''}`;
  const cached = mediaFaceCache.get(cacheKey);
  if (cached) return cached;

  const detector = await getFaceDetector();
  const initialDelegate = detectorDelegate;
  const url = toMediaUrl(cleanPath);
  const res = isMediaImage(cleanPath)
    ? await detectFaceInImageUrl(url, detector, initialDelegate)
    : await detectFaceInVideoUrl(url, detector, initialDelegate, options?.trimStart, options?.trimEnd);

  // 只缓存成功检出人脸的结果；未检出不写死缓存，避免偶发解码超时导致重试永远跳过
  if (res.hasFace && res.srcW > 0 && res.srcH > 0) {
    mediaFaceCache.set(cacheKey, res);
  }
  return res;
}

/** 可追脸的视频槽位：主视频 + 副1~副9 */
export type FaceSlotTarget =
  | 'long'
  | 'short'
  | 'shortRight'
  | 'short3'
  | 'short4'
  | 'short5'
  | 'short6'
  | 'short7'
  | 'short8'
  | 'short9';

export const FACE_SUB_TARGETS: FaceSlotTarget[] = [
  'short',
  'shortRight',
  'short3',
  'short4',
  'short5',
  'short6',
  'short7',
  'short8',
  'short9',
];

/** 槽位 → 行字段映射（视频路径 / 截取 / 取景） */
export const FACE_SLOT_FIELDS: Record<
  FaceSlotTarget,
  {
    path:
      | 'longVideo'
      | 'shortLoop'
      | 'shortLoopRight'
      | 'shortLoop3'
      | 'shortLoop4'
      | 'shortLoop5'
      | 'shortLoop6'
      | 'shortLoop7'
      | 'shortLoop8'
      | 'shortLoop9';
    start:
      | 'longVideoStart'
      | 'shortLoopStart'
      | 'shortLoopRightStart'
      | 'shortLoop3Start'
      | 'shortLoop4Start'
      | 'shortLoop5Start'
      | 'shortLoop6Start'
      | 'shortLoop7Start'
      | 'shortLoop8Start'
      | 'shortLoop9Start';
    end:
      | 'longVideoEnd'
      | 'shortLoopEnd'
      | 'shortLoopRightEnd'
      | 'shortLoop3End'
      | 'shortLoop4End'
      | 'shortLoop5End'
      | 'shortLoop6End'
      | 'shortLoop7End'
      | 'shortLoop8End'
      | 'shortLoop9End';
    framing:
      | 'longFraming'
      | 'shortFraming'
      | 'shortRightFraming'
      | 'short3Framing'
      | 'short4Framing'
      | 'short5Framing'
      | 'short6Framing'
      | 'short7Framing'
      | 'short8Framing'
      | 'short9Framing';
    label: string;
  }
> = {
  long: { path: 'longVideo', start: 'longVideoStart', end: 'longVideoEnd', framing: 'longFraming', label: '主视频' },
  short: { path: 'shortLoop', start: 'shortLoopStart', end: 'shortLoopEnd', framing: 'shortFraming', label: '副1' },
  shortRight: {
    path: 'shortLoopRight',
    start: 'shortLoopRightStart',
    end: 'shortLoopRightEnd',
    framing: 'shortRightFraming',
    label: '副2',
  },
  short3: { path: 'shortLoop3', start: 'shortLoop3Start', end: 'shortLoop3End', framing: 'short3Framing', label: '副3' },
  short4: { path: 'shortLoop4', start: 'shortLoop4Start', end: 'shortLoop4End', framing: 'short4Framing', label: '副4' },
  short5: { path: 'shortLoop5', start: 'shortLoop5Start', end: 'shortLoop5End', framing: 'short5Framing', label: '副5' },
  short6: { path: 'shortLoop6', start: 'shortLoop6Start', end: 'shortLoop6End', framing: 'short6Framing', label: '副6' },
  short7: { path: 'shortLoop7', start: 'shortLoop7Start', end: 'shortLoop7End', framing: 'short7Framing', label: '副7' },
  short8: { path: 'shortLoop8', start: 'shortLoop8Start', end: 'shortLoop8End', framing: 'short8Framing', label: '副8' },
  short9: { path: 'shortLoop9', start: 'shortLoop9Start', end: 'shortLoop9End', framing: 'short9Framing', label: '副9' },
};

type SlotGeom = { x: number; y: number; w: number; h: number; fallbackW: number; fallbackH: number };

/** 解析某个槽位在当前排版下的实际窗口几何；该槽位在当前排版不可见时返回 null */
function resolveSlotGeometry(spec: ReturnType<typeof resolveRow>, target: FaceSlotTarget): SlotGeom | null {
  if (target === 'long') {
    if (!spec.long.slot.h) return null;
    return {
      x: spec.long.slot.x ?? 0,
      y: spec.long.slot.y,
      w: spec.long.slot.w ?? spec.width,
      h: spec.long.slot.h,
      fallbackW: spec.long.info?.width || 1080,
      fallbackH: spec.long.info?.height || 1920,
    };
  }
  if (target === 'short') {
    if (!spec.short.slot.h || spec.short.slot.w === 0 || spec.layout === 'single') return null;
    return {
      x: spec.short.slot.x ?? 0,
      y: spec.short.slot.y,
      w: spec.short.slot.w ?? spec.width,
      h: spec.short.slot.h,
      fallbackW: spec.short.loop.info?.width || 1080,
      fallbackH: spec.short.loop.info?.height || 1920,
    };
  }
  if (target === 'shortRight') {
    if (!spec.shortRight) return null;
    return {
      x: spec.shortRight.slot.x ?? 0,
      y: spec.shortRight.slot.y,
      w: spec.shortRight.slot.w ?? spec.width,
      h: spec.shortRight.slot.h,
      fallbackW: spec.shortRight.loop.info?.width || 1080,
      fallbackH: spec.shortRight.loop.info?.height || 1920,
    };
  }
  const extra = (spec.extraShorts || []).find((e) => e.role === target);
  if (!extra) return null;
  return {
    x: extra.slot.x,
    y: extra.slot.y,
    w: extra.slot.w,
    h: extra.slot.h,
    fallbackW: extra.loop.info?.width || 1080,
    fallbackH: extra.loop.info?.height || 1920,
  };
}

/** 提取当前任务中所有会遮挡人脸的横幅覆层（标题卡、常驻邀约卡及宽横条表情贴纸，自动排除全画布飘雪/散景/细金框） */
function extractTitleOverlayRects(spec: ReturnType<typeof resolveRow>): RectBox[] {
  const canvasW = spec.width || 1080;
  const canvasH = spec.height || 1920;
  return (spec.layers || [])
    .filter((l) => {
      if (l.enabled === false || l.w <= 0 || l.h <= 0) return false;
      if (l.type === 'textCard' || l.type === 'waCard') return true;
      if (l.type === 'media') {
        const isFullCanvas = l.w >= canvasW * 0.85 && l.h >= canvasH * 0.85;
        const isWideBanner = l.w >= canvasW * 0.55 && l.h <= canvasH * 0.22;
        return !isFullCanvas && isWideBanner;
      }
      return false;
    })
    .map((l) => ({ x: l.x, y: l.y, w: l.w, h: l.h }));
}

/** 列出当前任务在当前排版下「有素材且可见」的副视频槽位 */
export function listRowSubFaceTargets(
  row: Row,
  rowIndex: number,
  project: Project,
  presets: Preset[],
  probeMap: Record<string, MediaInfo>
): FaceSlotTarget[] {
  let spec;
  try {
    spec = resolveRow(row, rowIndex, project, presets, probeMap);
  } catch {
    return [];
  }
  return FACE_SUB_TARGETS.filter((t) => {
    const p = row[FACE_SLOT_FIELDS[t].path];
    return typeof p === 'string' && p.trim() !== '' && resolveSlotGeometry(spec, t) !== null;
  });
}

/** 针对当前任务的实际窗口尺寸（对播/双屏/三屏/小窗/多格）计算精确追脸取景 */
export async function detectSlotFaceFraming(
  row: Row,
  rowIndex: number,
  target: FaceSlotTarget,
  project: Project,
  presets: Preset[],
  probeMap: Record<string, MediaInfo>,
  presetOrOpts?: FaceFramingPreset | FaceFramingRunOptions
): Promise<{ ok: boolean; framing?: ComputedFaceFraming; status: 'ok' | 'noface' | 'outofbounds' }> {
  const opts: FaceFramingRunOptions =
    typeof presetOrOpts === 'string' ? { preset: presetOrOpts } : (presetOrOpts || {});
  const activePreset = opts.preset || getSavedFaceFramingPreset();
  const targetYRatio = opts.targetYRatio ?? getSavedFaceTargetYRatio();
  const avoidTitleCard = opts.avoidTitleCard ?? getSavedFaceAvoidTitle();
  const savedAxes = getSavedFaceFramingAxes();
  const adjustX = opts.adjustX ?? savedAxes.adjustX;
  const adjustY = opts.adjustY ?? savedAxes.adjustY;
  const adjustZoom = opts.adjustZoom ?? savedAxes.adjustZoom;

  let spec;
  try {
    spec = resolveRow(row, rowIndex, project, presets, probeMap);
  } catch {
    return { ok: false, status: 'noface' };
  }

  const fields = FACE_SLOT_FIELDS[target];
  const filePath = String(row[fields.path] || '');
  const trimStart = row[fields.start] as number | null | undefined;
  const trimEnd = row[fields.end] as number | null | undefined;
  const geom = resolveSlotGeometry(spec, target);

  if (!filePath.trim() || !geom) return { ok: false, status: 'noface' };

  const det = await detectFaceInMedia(filePath, { trimStart, trimEnd });
  if (!det.hasFace || !det.box) {
    return { ok: false, status: 'noface' };
  }

  const insets = avoidTitleCard
    ? computeOverlaySafeInsets({ x: geom.x, y: geom.y, w: geom.w, h: geom.h }, extractTitleOverlayRects(spec))
    : { top: 0, bottom: 0 };

  const currentFraming = row[fields.framing] as Framing | undefined;
  const defRaw = target === 'long' ? project.defaults?.longFraming : project.defaults?.shortFraming;
  const defaultFraming = {
    focusX: defRaw?.focusX ?? 50,
    focusY: defRaw?.focusY ?? 50,
    zoom: defRaw?.zoom ?? 1,
  };

  const srcW = det.srcW || geom.fallbackW;
  const srcH = det.srcH || geom.fallbackH;
  const framing = computeFaceFraming(
    det.box,
    { w: srcW, h: srcH },
    { w: geom.w, h: geom.h },
    {
      role: target === 'long' ? 'main' : 'sub',
      motionEnvelope: det.envelope ?? null,
      preset: activePreset,
      targetYRatio,
      safeTopPx: insets.top,
      safeBottomPx: insets.bottom,
      adjustX,
      adjustY,
      adjustZoom,
      currentFraming,
      defaultFraming,
    }
  );
  // 优先让脸部落在所在区域画面中央，只要检出人脸即直接应用，不再因“被盖/切边”拒收跳过
  return { ok: true, framing, status: 'ok' };
}

/**
 * 对一个任务的多个槽位依次追脸，返回可直接 updateRow 的补丁。
 * 未识别到人脸的槽位保持原取景不变；识别到人脸但受限于锁定维度仍落出画布的槽位会标为 outofbounds。
 */
export async function detectRowFaceFramingPatch(
  row: Row,
  rowIndex: number,
  targets: FaceSlotTarget[],
  project: Project,
  presets: Preset[],
  probeMap: Record<string, MediaInfo>,
  presetOrOpts?: FaceFramingPreset | FaceFramingRunOptions,
  onProgress?: (target: FaceSlotTarget, index: number, total: number) => void
): Promise<{
  patch: Partial<Row>;
  okTargets: FaceSlotTarget[];
  failedTargets: FaceSlotTarget[];
  outOfBoundsTargets: FaceSlotTarget[];
}> {
  const patch: Partial<Row> = {};
  const okTargets: FaceSlotTarget[] = [];
  const failedTargets: FaceSlotTarget[] = [];
  const outOfBoundsTargets: FaceSlotTarget[] = [];
  const aiFraming = { ...(row.aiFraming || {}) };
  let aiTouched = false;

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    onProgress?.(t, i, targets.length);
    const res = await detectSlotFaceFraming(row, rowIndex, t, project, presets, probeMap, presetOrOpts);
    if (res.framing) {
      (patch as Record<string, unknown>)[FACE_SLOT_FIELDS[t].framing] = res.framing;
    }
    if (res.ok && res.framing) {
      okTargets.push(t);
    } else if (res.status === 'outofbounds') {
      outOfBoundsTargets.push(t);
      failedTargets.push(t);
    } else {
      failedTargets.push(t);
    }
    if (t === 'long' || t === 'short') {
      aiFraming[t] = res.ok ? 'ok' : res.status === 'outofbounds' ? 'outofbounds' : 'noface';
      aiTouched = true;
    }
  }

  if (aiTouched) patch.aiFraming = aiFraming;
  return { patch, okTargets, failedTargets, outOfBoundsTargets };
}

/** 批量追脸对象：全部副视频 / 仅副1 / 仅主视频 / 主视频 + 全部副视频 */
export type BatchFaceTargetMode = 'subs' | 'short' | 'long' | 'all';

/** 按追脸对象模式列出某个任务要追脸的槽位 */
export function listRowFaceTargetsByMode(
  row: Row,
  rowIndex: number,
  mode: BatchFaceTargetMode,
  project: Project,
  presets: Preset[],
  probeMap: Record<string, MediaInfo>
): FaceSlotTarget[] {
  const subs = listRowSubFaceTargets(row, rowIndex, project, presets, probeMap);
  const hasLong = Boolean(row.longVideo && row.longVideo.trim());
  if (mode === 'short') return subs.filter((t) => t === 'short');
  if (mode === 'long') return hasLong ? ['long'] : [];
  if (mode === 'all') return hasLong ? ['long', ...subs] : subs;
  return subs;
}

/**
 * 批量追脸：对多个任务按「追脸对象模式」（默认全部副视频：副1~副5，按各自排版中实际可见的格子）依次追脸。
 * applyPatch 每完成一行立即回写，界面可实时看到进度。
 */
export async function batchFaceFrameRowsSubVideos(
  targetRows: Row[],
  allRows: Row[],
  project: Project,
  presets: Preset[],
  probeMap: Record<string, MediaInfo>,
  presetOrOpts: FaceFramingPreset | FaceFramingRunOptions | undefined,
  applyPatch: (rowId: string, patch: Partial<Row>) => void,
  onProgress?: (rowIndex: number, rowTotal: number) => void,
  mode: BatchFaceTargetMode = 'subs'
): Promise<{
  rowsOk: number;
  rowsTotal: number;
  slotsOk: number;
  slotsTotal: number;
  outOfBoundsCount: number;
}> {
  let rowsOk = 0;
  let slotsOk = 0;
  let slotsTotal = 0;
  let outOfBoundsCount = 0;
  for (let i = 0; i < targetRows.length; i++) {
    const r = targetRows[i];
    onProgress?.(i, targetRows.length);
    const origIdx = Math.max(0, allRows.findIndex((x) => x.id === r.id));
    const targets = listRowFaceTargetsByMode(r, origIdx, mode, project, presets, probeMap);
    if (targets.length === 0) continue;
    slotsTotal += targets.length;
    const { patch, okTargets, outOfBoundsTargets } = await detectRowFaceFramingPatch(
      r,
      origIdx,
      targets,
      project,
      presets,
      probeMap,
      presetOrOpts
    );
    if (Object.keys(patch).length > 0) applyPatch(r.id, patch);
    if (okTargets.length > 0) rowsOk++;
    slotsOk += okTargets.length;
    outOfBoundsCount += outOfBoundsTargets.length;
  }
  return { rowsOk, rowsTotal: targetRows.length, slotsOk, slotsTotal, outOfBoundsCount };
}

/** 兼容 BatchTable / Toolbar 的行级 AI 取景入口 */
export async function processRowAiFraming(
  row: Row,
  project: Project,
  probeMap: Record<string, any>,
  options?: { preset?: FaceFramingPreset; includeLong?: boolean; presets?: Preset[]; rowIndex?: number }
): Promise<{
  longFraming?: Framing;
  shortFraming?: Framing;
  shortRightFraming?: Framing;
  aiStatus: {
    long?: 'ok' | 'noface' | 'outofbounds';
    short?: 'ok' | 'noface' | 'outofbounds';
  };
}> {
  const aiStatus: {
    long?: 'ok' | 'noface' | 'outofbounds';
    short?: 'ok' | 'noface' | 'outofbounds';
  } = {};
  const result: {
    longFraming?: Framing;
    shortFraming?: Framing;
    shortRightFraming?: Framing;
    aiStatus: {
      long?: 'ok' | 'noface' | 'outofbounds';
      short?: 'ok' | 'noface' | 'outofbounds';
    };
  } = { aiStatus };

  const preset = options?.preset || getSavedFaceFramingPreset();
  const presets = options?.presets || [];
  const rowIndex = options?.rowIndex ?? 0;

  if (row.shortLoop) {
    const shortRes = await detectSlotFaceFraming(row, rowIndex, 'short', project, presets, probeMap, preset);
    if (shortRes.framing) result.shortFraming = shortRes.framing;
    aiStatus.short = shortRes.ok ? 'ok' : shortRes.status;
  }

  if (row.shortLoopRight) {
    const srRes = await detectSlotFaceFraming(row, rowIndex, 'shortRight', project, presets, probeMap, preset);
    if (srRes.framing) {
      result.shortRightFraming = srRes.framing;
    }
  }

  if (options?.includeLong !== false && row.longVideo) {
    const longRes = await detectSlotFaceFraming(row, rowIndex, 'long', project, presets, probeMap, preset);
    if (longRes.framing) result.longFraming = longRes.framing;
    aiStatus.long = longRes.ok ? 'ok' : longRes.status;
  }

  return result;
}
