import { focusXForPoint, focusYForPoint } from './layout.js';

export type FaceFramingPreset = 'closeup' | 'extreme' | 'medium';

export interface FaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
  score?: number;
}

export interface ComputedFaceFraming {
  focusX: number;
  focusY: number;
  zoom: number;
}

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SafeInsets {
  top: number;
  bottom: number;
}

export const FACE_Y_RATIO_MIN = 0.32;
export const FACE_Y_RATIO_MAX = 0.70;
export const DEFAULT_FACE_Y_RATIO = 0.50;

/**
 * 计算标题卡等覆层在视频窗口顶部 / 底部造成的遮挡像素（仅统计横向覆盖窗口 >= 25% 宽度的覆层），
 * 用于「自动避让标题卡」：先扣除被盖住的像素，再把人脸放在剩余可见区域的目标比例处。
 */
export function computeOverlaySafeInsets(slot: RectBox, overlays: RectBox[]): SafeInsets {
  if (!slot || slot.w <= 0 || slot.h <= 0 || !overlays || overlays.length === 0) {
    return { top: 0, bottom: 0 };
  }
  const slotLeft = slot.x;
  const slotRight = slot.x + slot.w;
  const slotTop = slot.y;
  const slotBottom = slot.y + slot.h;
  const slotMidY = slotTop + slot.h * 0.5;

  let top = 0;
  let bottom = 0;

  for (const ov of overlays) {
    if (!ov || ov.w <= 0 || ov.h <= 0) continue;
    const overlapW = Math.min(slotRight, ov.x + ov.w) - Math.max(slotLeft, ov.x);
    if (overlapW < slot.w * 0.25) continue;

    const ovTop = ov.y;
    const ovBottom = ov.y + ov.h;
    const overlapH = Math.min(slotBottom, ovBottom) - Math.max(slotTop, ovTop);
    if (overlapH <= 0) continue;

    const ovCenterY = ovTop + ov.h * 0.5;
    // 覆层压住窗口上沿或位于上半区偏顶处 → 计入 top inset
    if (ovTop <= slotTop + slot.h * 0.28 && ovCenterY < slotMidY) {
      top = Math.max(top, Math.min(slot.h * 0.45, ovBottom - slotTop));
    } else if (ovBottom >= slotBottom - slot.h * 0.28 && ovCenterY >= slotMidY) {
      // 覆层压住窗口下沿或位于下半区偏底处 → 计入 bottom inset
      bottom = Math.max(bottom, Math.min(slot.h * 0.45, slotBottom - ovTop));
    }
  }

  // 保护底线：至少保留 40% 的可见窗口高度，避免极端大卡片把空间挤成 0
  const maxTotal = slot.h * 0.6;
  if (top + bottom > maxTotal) {
    const scale = maxTotal / (top + bottom);
    top *= scale;
    bottom *= scale;
  }

  return {
    top: Math.max(0, Math.round(top)),
    bottom: Math.max(0, Math.round(bottom)),
  };
}

/**
 * 在已有取景参数上叠加批量增量微调：
 * - deltaScreenY > 0 表示「画面里人脸往下挪」（对应 focusY 减小，留出更多额头空间）
 * - deltaScreenY < 0 表示「画面里人脸往上挪」（对应 focusY 增大）
 * - deltaZoom 为缩放增减量（如 -0.1 / +0.1），自动限制在 1.00 ~ 3.00
 */
export function nudgeFaceFraming(
  base: { focusX?: number | null; focusY?: number | null; zoom?: number | null } | undefined,
  defaults: { focusX: number; focusY: number; zoom: number },
  delta: { deltaScreenY?: number; deltaZoom?: number }
): ComputedFaceFraming {
  const curX = typeof base?.focusX === 'number' && Number.isFinite(base.focusX) ? base.focusX : defaults.focusX;
  const curY = typeof base?.focusY === 'number' && Number.isFinite(base.focusY) ? base.focusY : defaults.focusY;
  const curZ = typeof base?.zoom === 'number' && Number.isFinite(base.zoom) ? base.zoom : defaults.zoom;

  const nextY = Math.round(Math.max(0, Math.min(100, curY - (delta.deltaScreenY ?? 0))) * 10) / 10;
  const nextZ = Math.round(Math.max(1, Math.min(3, curZ + (delta.deltaZoom ?? 0))) * 100) / 100;
  return {
    focusX: Math.round(Math.max(0, Math.min(100, curX)) * 10) / 10,
    focusY: nextY,
    zoom: nextZ,
  };
}

export const FACE_FRAMING_PRESETS: Record<
  FaceFramingPreset,
  { label: string; targetFill: number; targetYRatio: number; maxZoom: number; desc: string }
> = {
  closeup: {
    label: '大头特写',
    targetFill: 0.58,
    targetYRatio: 0.44,
    maxZoom: 2.6,
    desc: '纯脸框约占 58%，含头发与肩领占画面约 80%',
  },
  extreme: {
    label: '超近特写',
    targetFill: 0.72,
    targetYRatio: 0.46,
    maxZoom: 2.8,
    desc: '纯脸框约占 72%，情绪特写冲击力强',
  },
  medium: {
    label: '标准头肩',
    targetFill: 0.42,
    targetYRatio: 0.40,
    maxZoom: 2.2,
    desc: '头肩手势完整自然，不显压迫',
  },
};

function medianNum(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** 对多帧采样检测到的人脸框取各维度中位数，剔除偶发低头/遮脸离群帧 */
export function medianFaceBox(boxes: FaceBox[]): FaceBox | null {
  const valid = (boxes || []).filter(
    (b) => b && Number.isFinite(b.width) && Number.isFinite(b.height) && b.width >= 8 && b.height >= 8
  );
  if (valid.length === 0) return null;
  if (valid.length === 1) return { ...valid[0] };
  return {
    x: medianNum(valid.map((b) => b.x)),
    y: medianNum(valid.map((b) => b.y)),
    width: medianNum(valid.map((b) => b.width)),
    height: medianNum(valid.map((b) => b.height)),
    score: medianNum(valid.map((b) => b.score ?? 1)),
  };
}

/** 根据原视频人脸框与目标渲染窗口尺寸，反算达到目标脸部占比的 zoom + focusX + focusY */
export function computeFaceFraming(
  box: FaceBox,
  src: { w: number; h: number },
  slot: { w: number; h: number },
  options?: {
    preset?: FaceFramingPreset;
    targetFill?: number;
    maxZoom?: number;
    targetYRatio?: number;
    /** 顶部被标题卡等遮挡的像素高度（自动避让标题卡时传入） */
    safeTopPx?: number;
    /** 底部被标题卡等遮挡的像素高度（自动避让标题卡时传入） */
    safeBottomPx?: number;
  }
): ComputedFaceFraming {
  const presetCfg = FACE_FRAMING_PRESETS[options?.preset || 'closeup'] || FACE_FRAMING_PRESETS.closeup;
  const targetFill = options?.targetFill ?? presetCfg.targetFill;
  const maxZoom = options?.maxZoom ?? presetCfg.maxZoom;
  const rawTargetY = options?.targetYRatio ?? presetCfg.targetYRatio;
  const targetYRatio = Math.max(FACE_Y_RATIO_MIN, Math.min(FACE_Y_RATIO_MAX, rawTargetY));

  const srcW = Math.max(1, src.w);
  const srcH = Math.max(1, src.h);
  const slotW = Math.max(1, slot.w);
  const slotH = Math.max(1, slot.h);

  const safeTop = Math.max(0, Math.min(slotH * 0.45, options?.safeTopPx ?? 0));
  const safeBottom = Math.max(0, Math.min(slotH * 0.45, options?.safeBottomPx ?? 0));
  const visibleH = Math.max(slotH * 0.4, slotH - safeTop - safeBottom);

  const baseScale = Math.max(slotW / srcW, slotH / srcH);
  const reqScale = Math.min(
    (slotW * targetFill) / Math.max(1, box.width),
    (visibleH * targetFill) / Math.max(1, box.height)
  );
  const rawZoom = reqScale / Math.max(1e-6, baseScale);
  const zoom = Math.round(Math.max(1, Math.min(maxZoom, rawZoom)) * 100) / 100;

  const faceCenterX = box.x + box.width * 0.5;
  const faceCenterY = box.y + box.height * 0.46;

  // 将目标纵向比例映射到扣除遮挡后的真实可见区
  const effectiveYRatio = Math.max(0.15, Math.min(0.85, (safeTop + visibleH * targetYRatio) / slotH));

  const focusX = focusXForPoint(faceCenterX, { w: srcW, h: srcH }, { w: slotW, h: slotH }, zoom, 0.5);
  const focusY = focusYForPoint(faceCenterY, { w: srcW, h: srcH }, { w: slotW, h: slotH }, zoom, effectiveYRatio);

  return { focusX, focusY, zoom };
}
