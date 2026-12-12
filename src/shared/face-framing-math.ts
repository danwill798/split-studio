import { computeCover, focusXForPoint, focusYForPoint } from './layout.js';

export type FaceFramingPreset = 'closeup' | 'extreme' | 'medium';

export interface FaceFramingAxes {
  /** 是否调整水平 X 坐标（左右居中） */
  adjustX: boolean;
  /** 是否调整垂直 Y 坐标（上下落位） */
  adjustY: boolean;
  /** 是否允许放大/缩小尺寸（zoom） */
  adjustZoom: boolean;
}

export const DEFAULT_FACE_FRAMING_AXES: FaceFramingAxes = {
  adjustX: true,
  adjustY: true,
  adjustZoom: true,
};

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

/**
 * 为 BlazeFace short_range 生成多尺度 ROI 兜底区域（仅在整帧未检出人脸时按顺序尝试）：
 * - 竖屏视频 (9:16) 整帧送入 128×128 会左右严重留黑、上方小脸只有十几像素极易漏检；
 *   取上半幅接近 1:1 区域可让脸部像素放大 ~2.5 倍，精准检出站姿/讲台半身主视频的人脸。
 */
export function buildFaceSearchRois(srcW: number, srcH: number): RectBox[] {
  const w = Math.max(16, Math.round(srcW));
  const h = Math.max(16, Math.round(srcH));
  const rois: RectBox[] = [];

  if (h > w * 1.1) {
    // 竖屏：1) 上半幅近方形（最常解决站姿/上半身人头贴顶漏检）
    rois.push({ x: 0, y: 0, w, h: Math.max(16, Math.round(h * 0.56)) });
    // 2) 上中局部放大（解决远景讲台小脸）
    rois.push({
      x: Math.round(w * 0.14),
      y: 0,
      w: Math.max(16, Math.round(w * 0.72)),
      h: Math.max(16, Math.round(h * 0.44)),
    });
    // 3) 中央局部放大
    rois.push({
      x: Math.round(w * 0.15),
      y: Math.round(h * 0.18),
      w: Math.max(16, Math.round(w * 0.7)),
      h: Math.max(16, Math.round(h * 0.54)),
    });
  } else {
    // 横屏 / 方形：1) 上中 68%×72%  2) 上中局部放大  3) 中央局部放大
    rois.push({
      x: Math.round(w * 0.16),
      y: 0,
      w: Math.max(16, Math.round(w * 0.68)),
      h: Math.max(16, Math.round(h * 0.72)),
    });
    rois.push({
      x: Math.round(w * 0.2),
      y: 0,
      w: Math.max(16, Math.round(w * 0.6)),
      h: Math.max(16, Math.round(h * 0.52)),
    });
    rois.push({
      x: Math.round(w * 0.18),
      y: Math.round(h * 0.15),
      w: Math.max(16, Math.round(w * 0.64)),
      h: Math.max(16, Math.round(h * 0.64)),
    });
  }

  return rois;
}

/** 将在 ROI 裁剪子图里检测到的人脸框还原到原视频完整坐标系 */
export function mapCropBoxToSource(crop: RectBox, localBox: FaceBox): FaceBox {
  return {
    x: crop.x + localBox.x,
    y: crop.y + localBox.y,
    width: localBox.width,
    height: localBox.height,
    score: localBox.score,
  };
}

export const FACE_Y_RATIO_MIN = 0.32;
export const FACE_Y_RATIO_MAX = 0.70;
export const DEFAULT_FACE_Y_RATIO = 0.50;
/** BlazeFace 仅框选眉毛到下巴，真实额头与头发在 box.y 上方通常占脸高的 38% */
export const FACE_HEAD_TOP_EXTRA_RATIO = 0.38;
/** 下巴下方安全留白比例 */
export const FACE_CHIN_BOTTOM_EXTRA_RATIO = 0.08;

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
  delta: { deltaScreenY?: number; deltaZoom?: number; resetZoom?: boolean }
): ComputedFaceFraming {
  const curX = typeof base?.focusX === 'number' && Number.isFinite(base.focusX) ? base.focusX : defaults.focusX;
  const curY = typeof base?.focusY === 'number' && Number.isFinite(base.focusY) ? base.focusY : defaults.focusY;
  const curZ = typeof base?.zoom === 'number' && Number.isFinite(base.zoom) ? base.zoom : defaults.zoom;

  const nextY = Math.round(Math.max(0, Math.min(100, curY - (delta.deltaScreenY ?? 0))) * 10) / 10;
  const nextZ = delta.resetZoom
    ? 1
    : Math.round(Math.max(1, Math.min(3, curZ + (delta.deltaZoom ?? 0))) * 100) / 100;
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

export interface WeightedFaceSample {
  box: FaceBox;
  weight: number;
}

export interface FaceFramingVerification {
  ok: boolean;
  visRatioX: number;
  visRatioY: number;
  headClipped: boolean;
  chinClipped: boolean;
  screenBox: { left: number; top: number; right: number; bottom: number };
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

/**
 * 首 / 中 / 尾多帧加权综合（默认首帧权重更高，例如首:中:尾 = 2:1:1；若首帧无脸则自动按其余有效帧聚合）：
 * 1. 当样本 >= 3 帧时，先剔除面积或位置极端偏离的离群帧（防止过场路人/小脸误检拉偏构图）；
 * 2. 按权重计算人脸中心与宽高；
 * 3. 头顶防裁切保护：若其他有效帧的头顶位置明显更高，适度上移参考上沿，避免运动中切头。
 */
export function aggregateWeightedFaceBoxes(samples: WeightedFaceSample[]): FaceBox | null {
  const valid = (samples || []).filter(
    (s) =>
      s &&
      s.box &&
      Number.isFinite(s.weight) &&
      s.weight > 0 &&
      Number.isFinite(s.box.width) &&
      Number.isFinite(s.box.height) &&
      s.box.width >= 8 &&
      s.box.height >= 8
  );
  if (valid.length === 0) return null;
  if (valid.length === 1) return { ...valid[0].box };

  let inliers = valid;
  if (valid.length >= 3) {
    const sizes = valid.map((s) => Math.sqrt(s.box.width * s.box.height));
    const medSize = medianNum(sizes);
    const medCx = medianNum(valid.map((s) => s.box.x + s.box.width * 0.5));
    const medCy = medianNum(valid.map((s) => s.box.y + s.box.height * 0.5));
    const filtered = valid.filter((s, i) => {
      const ratio = sizes[i] / Math.max(1, medSize);
      if (ratio < 0.42 || ratio > 2.4) return false;
      const cx = s.box.x + s.box.width * 0.5;
      const cy = s.box.y + s.box.height * 0.5;
      const dist = Math.hypot(cx - medCx, cy - medCy);
      return dist <= Math.max(medSize * 2.4, 160);
    });
    if (filtered.length >= 2) {
      inliers = filtered;
    }
  }

  let sumW = 0;
  let sumCx = 0;
  let sumCy = 0;
  let sumWidth = 0;
  let sumHeight = 0;
  let sumScore = 0;

  for (const s of inliers) {
    const w = s.weight;
    sumW += w;
    sumCx += (s.box.x + s.box.width * 0.5) * w;
    sumCy += (s.box.y + s.box.height * 0.5) * w;
    sumWidth += s.box.width * w;
    sumHeight += s.box.height * w;
    sumScore += (s.box.score ?? 1) * w;
  }

  const cx = sumCx / sumW;
  const cy = sumCy / sumW;
  const width = sumWidth / sumW;
  const height = sumHeight / sumW;
  const score = sumScore / sumW;

  // 头顶保护：在多帧有效样本中，若某帧头顶更高，适度向更靠上的头顶偏移，避免抬头/机位轻晃时切头
  const weightedTopY = cy - height * 0.5;
  const minTopY = Math.min(...inliers.map((s) => s.box.y));
  const topLift = Math.max(0, Math.min(height * 0.35, (weightedTopY - minTopY) * 0.65));
  const finalTopY = Math.max(0, weightedTopY - topLift);

  return {
    x: cx - width * 0.5,
    y: finalTopY,
    width,
    height,
    score,
  };
}

/**
 * 终检判定：按与实际导出/预览完全一致的 computeCover 裁切公式，
 * 验证套用 framing 后人脸（含额头安全区）是否真正落在目标画布窗口内、未被切头或跑出画布。
 */
export function verifyFaceFramingResult(
  box: FaceBox,
  src: { w: number; h: number },
  slot: { w: number; h: number },
  framing: ComputedFaceFraming,
  options?: { safeTopPx?: number; safeBottomPx?: number }
): FaceFramingVerification {
  const srcW = Math.max(1, src.w);
  const srcH = Math.max(1, src.h);
  const slotW = Math.max(1, slot.w);
  const slotH = Math.max(1, slot.h);
  const { scaledW, scaledH, cropX, cropY } = computeCover({ w: srcW, h: srcH }, { w: slotW, h: slotH }, framing);
  const sx = scaledW / srcW;
  const sy = scaledH / srcH;

  const left = box.x * sx - cropX;
  const right = (box.x + box.width) * sx - cropX;
  const top = box.y * sy - cropY;
  const bottom = (box.y + box.height) * sy - cropY;
  const faceW = Math.max(1, right - left);
  const faceH = Math.max(1, bottom - top);

  const safeTop = Math.max(0, Math.min(slotH * 0.45, options?.safeTopPx ?? 0));
  const safeBottom = Math.max(0, Math.min(slotH * 0.45, options?.safeBottomPx ?? 0));
  const visLeft = Math.max(0, left);
  const visRight = Math.min(slotW, right);
  const visTop = Math.max(0, top);
  const visBottom = Math.min(slotH, bottom);

  const visRatioX = Math.max(0, visRight - visLeft) / faceW;
  const visRatioY = Math.max(0, visBottom - visTop) / faceH;

  // 真实额头/发顶安全裕量：BlazeFace 框只含眉毛到下巴，发顶在 box.y 上方约 38% 脸高
  const headTopSrcY = Math.max(0, box.y - box.height * FACE_HEAD_TOP_EXTRA_RATIO);
  const headTop = headTopSrcY * sy - cropY;
  // 严格以 safeTop（含顶部标题/邀约卡/横条遮挡）为红线，绝不允许切头或顶进卡片下方
  const headClipped =
    top < safeTop - Math.max(2, faceH * 0.02) ||
    headTop < safeTop - Math.max(3, faceH * 0.03);
  const chinClipped = bottom > slotH - safeBottom + Math.max(6, faceH * 0.1);

  // 若启用了标题/卡片避让，检查被卡片压住的情况（可见区占比至少 65%）
  const safeVisBottom = Math.min(slotH - safeBottom, bottom);
  const safeVisTop = Math.max(safeTop, top);
  const safeVisRatioY =
    safeTop > 0 || safeBottom > 0 ? Math.max(0, safeVisBottom - safeVisTop) / faceH : visRatioY;

  const ok =
    visRatioX >= 0.72 &&
    visRatioY >= 0.72 &&
    safeVisRatioY >= 0.65 &&
    !headClipped &&
    !chinClipped;

  return {
    ok,
    visRatioX,
    visRatioY,
    headClipped,
    chinClipped,
    screenBox: { left, top, right, bottom },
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
    /** 是否调整水平 X 坐标（默认 true） */
    adjustX?: boolean;
    /** 是否调整垂直 Y 坐标（默认 true） */
    adjustY?: boolean;
    /** 是否允许放大/缩小 zoom（默认 true；false 时锁定当前 zoom，并按该 zoom 精确计算 X/Y） */
    adjustZoom?: boolean;
    /** 当前已有的取景参数（未勾选的维度保留原值） */
    currentFraming?: { focusX?: number | null; focusY?: number | null; zoom?: number | null };
    /** 默认取景回退值 */
    defaultFraming?: { focusX: number; focusY: number; zoom: number };
  }
): ComputedFaceFraming {
  const presetCfg = FACE_FRAMING_PRESETS[options?.preset || 'closeup'] || FACE_FRAMING_PRESETS.closeup;
  const targetFill = options?.targetFill ?? presetCfg.targetFill;
  const maxZoom = options?.maxZoom ?? presetCfg.maxZoom;
  const rawTargetY = options?.targetYRatio ?? presetCfg.targetYRatio;
  const targetYRatio = Math.max(FACE_Y_RATIO_MIN, Math.min(FACE_Y_RATIO_MAX, rawTargetY));

  const adjustX = options?.adjustX !== false;
  const adjustY = options?.adjustY !== false;
  const adjustZoom = options?.adjustZoom !== false;

  const defF = options?.defaultFraming ?? { focusX: 50, focusY: 50, zoom: 1 };
  const curX =
    typeof options?.currentFraming?.focusX === 'number' && Number.isFinite(options.currentFraming.focusX)
      ? options.currentFraming.focusX
      : defF.focusX;
  const curY =
    typeof options?.currentFraming?.focusY === 'number' && Number.isFinite(options.currentFraming.focusY)
      ? options.currentFraming.focusY
      : defF.focusY;
  const curZ =
    typeof options?.currentFraming?.zoom === 'number' && Number.isFinite(options.currentFraming.zoom)
      ? Math.max(1, Math.min(3, options.currentFraming.zoom))
      : Math.max(1, Math.min(3, defF.zoom));

  const srcW = Math.max(1, src.w);
  const srcH = Math.max(1, src.h);
  const slotW = Math.max(1, slot.w);
  const slotH = Math.max(1, slot.h);

  const safeTop = Math.max(0, Math.min(slotH * 0.45, options?.safeTopPx ?? 0));
  const safeBottom = Math.max(0, Math.min(slotH * 0.45, options?.safeBottomPx ?? 0));
  const visibleH = Math.max(slotH * 0.4, slotH - safeTop - safeBottom);

  const headTopSrcY = Math.max(0, box.y - box.height * FACE_HEAD_TOP_EXTRA_RATIO);
  const chinBotSrcY = Math.min(srcH, box.y + box.height * (1 + FACE_CHIN_BOTTOM_EXTRA_RATIO));
  const fullHeadSpanH = Math.max(box.height, chinBotSrcY - headTopSrcY);
  const maxHeadFillRatio = (options?.preset || 'closeup') === 'extreme' ? 0.92 : 0.86;
  const headSafeScale = (visibleH * maxHeadFillRatio) / Math.max(1, fullHeadSpanH);

  const baseScale = Math.max(slotW / srcW, slotH / srcH);
  const reqScale = Math.min(
    (slotW * targetFill) / Math.max(1, box.width),
    (visibleH * targetFill) / Math.max(1, box.height),
    headSafeScale
  );
  const rawZoom = reqScale / Math.max(1e-6, baseScale);
  let zoom = adjustZoom
    ? Math.round(Math.max(1, Math.min(maxZoom, rawZoom)) * 100) / 100
    : Math.round(curZ * 100) / 100;

  const faceCenterX = box.x + box.width * 0.5;
  const faceCenterY = box.y + box.height * 0.46;

  // 将目标纵向比例映射到扣除遮挡后的真实可见区
  const effectiveYRatio = Math.max(0.15, Math.min(0.85, (safeTop + visibleH * targetYRatio) / slotH));

  const solveXY = (z: number) => {
    let fx = adjustX
      ? focusXForPoint(faceCenterX, { w: srcW, h: srcH }, { w: slotW, h: slotH }, z, 0.5)
      : Math.round(Math.max(0, Math.min(100, curX)) * 10) / 10;
    let fy = adjustY
      ? focusYForPoint(faceCenterY, { w: srcW, h: srcH }, { w: slotW, h: slotH }, z, effectiveYRatio)
      : Math.round(Math.max(0, Math.min(100, curY)) * 10) / 10;

    // 优先在不缩小 zoom 的前提下，仅微调 focusY 将发顶/下巴拉回安全可见区
    const check = verifyFaceFramingResult(
      box,
      { w: srcW, h: srcH },
      { w: slotW, h: slotH },
      { focusX: fx, focusY: fy, zoom: z },
      { safeTopPx: safeTop, safeBottomPx: safeBottom }
    );
    if (!check.ok && adjustY) {
      if (check.headClipped) {
        const headPadPx = Math.max(6, Math.round(visibleH * 0.03));
        const safeTopRatio = Math.min(0.48, (safeTop + headPadPx) / slotH);
        fy = focusYForPoint(headTopSrcY, { w: srcW, h: srcH }, { w: slotW, h: slotH }, z, safeTopRatio);
      } else if (check.chinClipped) {
        const chinPadPx = Math.max(6, Math.round(visibleH * 0.03));
        const safeBotRatio = Math.max(0.52, (slotH - safeBottom - chinPadPx) / slotH);
        fy = focusYForPoint(chinBotSrcY, { w: srcW, h: srcH }, { w: slotW, h: slotH }, z, safeBotRatio);
      }
    }
    return { focusX: fx, focusY: fy };
  };

  let { focusX, focusY } = solveXY(zoom);
  let finalCheck = verifyFaceFramingResult(
    box,
    { w: srcW, h: srcH },
    { w: slotW, h: slotH },
    { focusX, focusY, zoom },
    { safeTopPx: safeTop, safeBottomPx: safeBottom }
  );

  // 若单靠调 focusY 仍然切头或切下巴（例如放大过头或顶部有卡片遮挡），在同时允许调 Y 与缩放时自动逐步回退 zoom 直到整颗头安全落入可见区
  if (!finalCheck.ok && adjustZoom && adjustY && zoom > 1) {
    for (let step = 0; step < 12 && !finalCheck.ok && zoom > 1; step++) {
      const nextZoom = Math.max(1, Math.round(zoom * 0.9 * 100) / 100);
      if (nextZoom >= zoom) break;
      zoom = nextZoom;
      const solved = solveXY(zoom);
      focusX = solved.focusX;
      focusY = solved.focusY;
      finalCheck = verifyFaceFramingResult(
        box,
        { w: srcW, h: srcH },
        { w: slotW, h: slotH },
        { focusX, focusY, zoom },
        { safeTopPx: safeTop, safeBottomPx: safeBottom }
      );
    }
  }

  return { focusX, focusY, zoom };
}
