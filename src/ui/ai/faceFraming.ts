import type { FaceDetector } from '@mediapipe/tasks-vision';
import {
  ComputedFaceFraming,
  computeFaceFraming,
  computeOverlaySafeInsets,
  DEFAULT_FACE_Y_RATIO,
  FACE_FRAMING_PRESETS,
  FACE_Y_RATIO_MAX,
  FACE_Y_RATIO_MIN,
  FaceBox,
  FaceFramingPreset,
  medianFaceBox,
  nudgeFaceFraming,
  RectBox,
} from '../../shared/face-framing-math.js';
import { isMediaImage, resolveRow } from '../../shared/resolve.js';
import { Framing, MediaInfo, Preset, Project, Row } from '../../shared/types.js';

export { DEFAULT_FACE_Y_RATIO, FACE_FRAMING_PRESETS, FACE_Y_RATIO_MAX, FACE_Y_RATIO_MIN, nudgeFaceFraming };
export type { FaceBox, FaceFramingPreset };

export interface FaceDetectionResult {
  hasFace: boolean;
  box?: FaceBox;
  srcW: number;
  srcH: number;
}

export interface FaceFramingRunOptions {
  preset?: FaceFramingPreset;
  /** 人脸中心在可见窗口中的目标纵向比例（0.32 ~ 0.70，默认 0.50 正中） */
  targetYRatio?: number;
  /** 是否自动扣除标题卡遮挡区域再计算脸部位置与缩放（默认 true） */
  avoidTitleCard?: boolean;
}

const PRESET_STORAGE_KEY = 'split_studio_face_framing_preset';
const Y_RATIO_STORAGE_KEY = 'split_studio_face_framing_y_ratio';
const AVOID_TITLE_STORAGE_KEY = 'split_studio_face_framing_avoid_title';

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
  return true;
}

export function saveFaceAvoidTitle(avoid: boolean): void {
  try {
    localStorage.setItem(AVOID_TITLE_STORAGE_KEY, avoid ? '1' : '0');
  } catch {}
}

let detectorPromise: Promise<FaceDetector> | null = null;

async function getFaceDetector(): Promise<FaceDetector> {
  if (detectorPromise) return detectorPromise;
  detectorPromise = (async () => {
    const { FilesetResolver, FaceDetector: MpFaceDetector } = await import(
      '@mediapipe/tasks-vision'
    );
    const vision = await FilesetResolver.forVisionTasks('/models/face-detector/wasm');
    const modelAssetPath = '/models/face-detector/blaze_face_short_range.tflite';
    try {
      return await MpFaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath, delegate: 'GPU' },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.45,
      });
    } catch {
      return await MpFaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath, delegate: 'CPU' },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.45,
      });
    }
  })().catch((err) => {
    detectorPromise = null;
    throw err;
  });
  return detectorPromise;
}

const mediaFaceCache = new Map<string, FaceDetectionResult>();

export function clearFaceDetectionCache(): void {
  mediaFaceCache.clear();
}

function toMediaUrl(filePath: string): string {
  if (
    filePath.startsWith('http') ||
    filePath.startsWith('data:') ||
    filePath.startsWith('/')
  ) {
    return filePath;
  }
  return `/media?path=${encodeURIComponent(filePath)}`;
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
    const conf = det.categories?.[0]?.score ?? 0.8;
    const areaScore = Math.sqrt(bb.width * bb.height) * (0.6 + conf);
    if (areaScore > bestScore) {
      bestScore = areaScore;
      best = {
        x: bb.originX * scaleBackX,
        y: bb.originY * scaleBackY,
        width: bb.width * scaleBackX,
        height: bb.height * scaleBackY,
        score: conf,
      };
    }
  }
  return best;
}

function drawScaledToCanvas(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxSide = 384
): { canvas: HTMLCanvasElement; scaleX: number; scaleY: number } | null {
  if (srcW <= 0 || srcH <= 0) return null;
  const ratio = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * ratio));
  const h = Math.max(16, Math.round(srcH * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);
  return { canvas, scaleX: srcW / w, scaleY: srcH / h };
}

async function detectFaceInImageUrl(
  url: string,
  detector: FaceDetector
): Promise<FaceDetectionResult> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || 1;
      const h = img.naturalHeight || 1;
      try {
        const scaled = drawScaledToCanvas(img, w, h);
        if (!scaled) {
          resolve({ hasFace: false, srcW: w, srcH: h });
          return;
        }
        const out = detector.detect(scaled.canvas);
        const best = pickBestFaceBox(out.detections as any, scaled.scaleX, scaled.scaleY);
        resolve(best ? { hasFace: true, box: best, srcW: w, srcH: h } : { hasFace: false, srcW: w, srcH: h });
      } catch {
        resolve({ hasFace: false, srcW: w, srcH: h });
      }
    };
    img.onerror = () => resolve({ hasFace: false, srcW: 0, srcH: 0 });
    img.src = url;
  });
}

async function seekVideoFrame(video: HTMLVideoElement, targetSec: number): Promise<boolean> {
  if (Math.abs(video.currentTime - targetSec) < 0.04 && video.readyState >= 2) {
    return true;
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      resolve(ok);
    };
    const onSeeked = () => finish(true);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(video.readyState >= 2), 2500);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    try {
      video.currentTime = targetSec;
    } catch {
      finish(false);
    }
  });
}

async function detectFaceInVideoUrl(
  url: string,
  detector: FaceDetector,
  trimStart?: number | null,
  trimEnd?: number | null
): Promise<FaceDetectionResult> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';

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
    const samples =
      span <= 0.6
        ? [segStart + span * 0.5]
        : [segStart + span * 0.2, segStart + span * 0.5, segStart + span * 0.8];

    const boxes: FaceBox[] = [];
    for (const t of samples) {
      const ok = await seekVideoFrame(video, t);
      if (!ok) continue;
      const scaled = drawScaledToCanvas(video, srcW, srcH);
      if (!scaled) continue;
      try {
        const out = detector.detect(scaled.canvas);
        const best = pickBestFaceBox(out.detections as any, scaled.scaleX, scaled.scaleY);
        if (best) boxes.push(best);
      } catch {}
    }

    const med = medianFaceBox(boxes);
    return med ? { hasFace: true, box: med, srcW, srcH } : { hasFace: false, srcW, srcH };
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
  const url = toMediaUrl(cleanPath);
  const res = isMediaImage(cleanPath)
    ? await detectFaceInImageUrl(url, detector)
    : await detectFaceInVideoUrl(url, detector, options?.trimStart, options?.trimEnd);

  if (res.srcW > 0 && res.srcH > 0) {
    mediaFaceCache.set(cacheKey, res);
  }
  return res;
}

/** 可追脸的视频槽位：主视频 + 副1~副5 */
export type FaceSlotTarget = 'long' | 'short' | 'shortRight' | 'short3' | 'short4' | 'short5';

export const FACE_SUB_TARGETS: FaceSlotTarget[] = ['short', 'shortRight', 'short3', 'short4', 'short5'];

/** 槽位 → 行字段映射（视频路径 / 截取 / 取景） */
export const FACE_SLOT_FIELDS: Record<
  FaceSlotTarget,
  {
    path: 'longVideo' | 'shortLoop' | 'shortLoopRight' | 'shortLoop3' | 'shortLoop4' | 'shortLoop5';
    start: 'longVideoStart' | 'shortLoopStart' | 'shortLoopRightStart' | 'shortLoop3Start' | 'shortLoop4Start' | 'shortLoop5Start';
    end: 'longVideoEnd' | 'shortLoopEnd' | 'shortLoopRightEnd' | 'shortLoop3End' | 'shortLoop4End' | 'shortLoop5End';
    framing: 'longFraming' | 'shortFraming' | 'shortRightFraming' | 'short3Framing' | 'short4Framing' | 'short5Framing';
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

/** 提取当前任务中所有启用的标题文字卡矩形（供自动避让标题卡计算） */
function extractTitleOverlayRects(spec: ReturnType<typeof resolveRow>): RectBox[] {
  return (spec.layers || [])
    .filter((l) => l.type === 'textCard' && l.enabled !== false && l.w > 0 && l.h > 0)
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
): Promise<{ ok: boolean; framing?: ComputedFaceFraming; status: 'ok' | 'noface' }> {
  const opts: FaceFramingRunOptions =
    typeof presetOrOpts === 'string' ? { preset: presetOrOpts } : (presetOrOpts || {});
  const activePreset = opts.preset || getSavedFaceFramingPreset();
  const targetYRatio = opts.targetYRatio ?? getSavedFaceTargetYRatio();
  const avoidTitleCard = opts.avoidTitleCard ?? getSavedFaceAvoidTitle();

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

  const srcW = det.srcW || geom.fallbackW;
  const srcH = det.srcH || geom.fallbackH;
  const framing = computeFaceFraming(
    det.box,
    { w: srcW, h: srcH },
    { w: geom.w, h: geom.h },
    {
      preset: activePreset,
      targetYRatio,
      safeTopPx: insets.top,
      safeBottomPx: insets.bottom,
    }
  );
  return { ok: true, framing, status: 'ok' };
}

/**
 * 对一个任务的多个槽位依次追脸，返回可直接 updateRow 的补丁。
 * 未识别到人脸的槽位保持原取景不变。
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
): Promise<{ patch: Partial<Row>; okTargets: FaceSlotTarget[]; failedTargets: FaceSlotTarget[] }> {
  const patch: Partial<Row> = {};
  const okTargets: FaceSlotTarget[] = [];
  const failedTargets: FaceSlotTarget[] = [];
  const aiFraming = { ...(row.aiFraming || {}) };
  let aiTouched = false;

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    onProgress?.(t, i, targets.length);
    const res = await detectSlotFaceFraming(row, rowIndex, t, project, presets, probeMap, presetOrOpts);
    if (res.ok && res.framing) {
      (patch as Record<string, unknown>)[FACE_SLOT_FIELDS[t].framing] = res.framing;
      okTargets.push(t);
    } else {
      failedTargets.push(t);
    }
    if (t === 'long' || t === 'short') {
      aiFraming[t] = res.ok ? 'ok' : 'noface';
      aiTouched = true;
    }
  }

  if (aiTouched) patch.aiFraming = aiFraming;
  return { patch, okTargets, failedTargets };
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
): Promise<{ rowsOk: number; rowsTotal: number; slotsOk: number; slotsTotal: number }> {
  let rowsOk = 0;
  let slotsOk = 0;
  let slotsTotal = 0;
  for (let i = 0; i < targetRows.length; i++) {
    const r = targetRows[i];
    onProgress?.(i, targetRows.length);
    const origIdx = Math.max(0, allRows.findIndex((x) => x.id === r.id));
    const targets = listRowFaceTargetsByMode(r, origIdx, mode, project, presets, probeMap);
    if (targets.length === 0) continue;
    slotsTotal += targets.length;
    const { patch, okTargets } = await detectRowFaceFramingPatch(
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
  }
  return { rowsOk, rowsTotal: targetRows.length, slotsOk, slotsTotal };
}

/** 兼容 BatchTable / Toolbar 的行级 AI 取景入口 */
export async function processRowAiFraming(
  row: Row,
  project: Project,
  probeMap: Record<string, any>,
  options?: { preset?: FaceFramingPreset; includeLong?: boolean }
): Promise<{
  longFraming?: Framing;
  shortFraming?: Framing;
  shortRightFraming?: Framing;
  aiStatus: { long?: 'ok' | 'noface'; short?: 'ok' | 'noface' };
}> {
  const aiStatus: { long?: 'ok' | 'noface'; short?: 'ok' | 'noface' } = {};
  const result: {
    longFraming?: Framing;
    shortFraming?: Framing;
    shortRightFraming?: Framing;
    aiStatus: { long?: 'ok' | 'noface'; short?: 'ok' | 'noface' };
  } = { aiStatus };

  const preset = options?.preset || getSavedFaceFramingPreset();

  if (row.shortLoop) {
    const shortRes = await detectSlotFaceFraming(row, 0, 'short', project, [], probeMap, preset);
    if (shortRes.ok && shortRes.framing) {
      result.shortFraming = shortRes.framing;
      aiStatus.short = 'ok';
    } else {
      aiStatus.short = 'noface';
    }
  }

  if (row.shortLoopRight) {
    const srRes = await detectSlotFaceFraming(row, 0, 'shortRight', project, [], probeMap, preset);
    if (srRes.ok && srRes.framing) {
      result.shortRightFraming = srRes.framing;
    }
  }

  if (options?.includeLong !== false && row.longVideo) {
    const longRes = await detectSlotFaceFraming(row, 0, 'long', project, [], probeMap, preset);
    if (longRes.ok && longRes.framing) {
      result.longFraming = longRes.framing;
      aiStatus.long = 'ok';
    } else {
      aiStatus.long = 'noface';
    }
  }

  return result;
}
