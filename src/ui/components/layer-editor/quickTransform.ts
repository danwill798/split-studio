/**
 * 图层快捷变换工具（快捷浮窗 HUD 与右侧「常用快调」共用）
 *
 * 坐标系统一为「画面中心原点」：(0, 0) = 1080×1920 画面正中心，
 * X 向右为正，Y 向下为正，与右侧「位置与尺寸」面板完全一致。
 */
import { computeSplitAnchorOffset, detectSplitAnchorBias, layerAnchor } from '../../../shared/layout.js';
import { buildWaScalePatch, buildWaResetStylePatch } from '../../../shared/wa-card.js';

export const CANVAS_W = 1080;
export const CANVAS_H = 1920;

/** 系统默认尺寸（文字卡 / 蒙版） */
export const DEFAULT_TEXT_W = 910;
export const DEFAULT_TEXT_H = 320;
export const DEFAULT_FONT_SIZE = 52;
/** 系统默认媒体图层最大宽度 */
export const DEFAULT_MEDIA_MAX_W = 600;

type AnyLayer = Record<string, any>;

export function isSplitAnchoredLayer(layer: AnyLayer): boolean {
  return layerAnchor(layer as any) === 'split';
}

/** 图层中心点在「画面中心原点」坐标系下的位置 */
export function getCenterPos(
  layer: AnyLayer,
  canvasW = CANVAS_W,
  canvasH = CANVAS_H
): { cx: number; cy: number } {
  return {
    cx: Math.round((layer.x ?? 0) + (layer.w ?? 0) / 2 - canvasW / 2),
    cy: Math.round((layer.y ?? 0) + (layer.h ?? 0) / 2 - canvasH / 2),
  };
}

/** 设置中心 X（0 = 水平居中） */
export function buildCenterXPatch(layer: AnyLayer, cx: number, canvasW = CANVAS_W): AnyLayer {
  return { x: Math.round(canvasW / 2 + cx - (layer.w ?? 0) / 2) };
}

/**
 * 设置中心 Y（0 = 垂直居中）
 * - 跟随分界线的图层：同步换算 anchorOffsetY，保持跟随联动
 * - 画布绝对坐标的图层：直接写 y
 */
export function buildCenterYPatch(
  layer: AnyLayer,
  cy: number,
  splitPx: number,
  canvasH = CANVAS_H
): AnyLayer {
  const h = layer.h ?? 0;
  const newY = Math.round(canvasH / 2 + cy - h / 2);
  if (isSplitAnchoredLayer(layer)) {
    const offset = Math.round(newY + h / 2 - splitPx);
    return { y: newY, anchor: 'split', anchorBias: detectSplitAnchorBias(offset), anchorOffsetY: offset };
  }
  return { y: newY, anchor: 'canvas', anchorOffsetY: undefined };
}

/** 重置位置：系统默认 = 画面正中心 (0, 0)，切换为画布绝对坐标 */
export function buildResetPositionPatch(
  layer: AnyLayer,
  canvasW = CANVAS_W,
  canvasH = CANVAS_H
): AnyLayer {
  const w = layer.w ?? DEFAULT_TEXT_W;
  const h = layer.h ?? DEFAULT_TEXT_H;
  return {
    x: Math.round((canvasW - w) / 2),
    y: Math.round((canvasH - h) / 2),
    anchor: 'canvas',
    anchorBias: undefined,
    anchorOffsetY: undefined,
  };
}

function scaleNum(v: unknown, f: number, min = 0): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.max(min, Math.round(v * f));
}

/**
 * 以几何中心为基准等比缩放图层（宽高同时缩放，中心点不变）
 * 文字卡会同步缩放字号、最小字号、内边距、圆角、文字宽度，保证整体观感等比放大/缩小
 */
export function buildScalePatch(layer: AnyLayer, factor: number, splitPx: number): AnyLayer {
  const f = Math.max(0.05, Math.min(20, factor));
  const w0 = layer.w ?? 100;
  const h0 = layer.h ?? 100;
  const w = Math.max(10, Math.round(w0 * f));
  const h = Math.max(10, Math.round(h0 * f));
  const cx = (layer.x ?? 0) + w0 / 2;
  const cy = (layer.y ?? 0) + h0 / 2;
  const patch: AnyLayer = {
    w,
    h,
    x: Math.round(cx - w / 2),
    y: Math.round(cy - h / 2),
  };

  // 跟随分界线：偏上/偏下时保持与中缝的贴边间距
  if (isSplitAnchoredLayer(layer)) {
    const bias = layer.anchorBias as 'above' | 'center' | 'below' | undefined;
    const oldOffset =
      typeof layer.anchorOffsetY === 'number'
        ? layer.anchorOffsetY
        : Math.round(cy - splitPx);
    if (bias === 'above' || bias === 'below') {
      const nudge = oldOffset - computeSplitAnchorOffset(bias, h0);
      patch.anchorOffsetY = computeSplitAnchorOffset(bias, h, nudge);
    } else {
      patch.anchorOffsetY = oldOffset;
    }
    patch.anchor = 'split';
  }

  if (layer.type === 'textCard') {
    const font = layer.font || {};
    const nextFont: AnyLayer = { ...font };
    const size = scaleNum(font.size ?? DEFAULT_FONT_SIZE, f, 6);
    if (size !== undefined) nextFont.size = size;
    const minSize = scaleNum(font.minSize, f, 6);
    if (minSize !== undefined) nextFont.minSize = Math.min(minSize, Math.max(6, (size ?? 52) - 2));
    patch.font = nextFont;
    for (const key of ['paddingX', 'paddingY', 'padTop', 'padBottom', 'padLeft', 'padRight', 'radius', 'textWidth']) {
      const v = scaleNum(layer[key], f, 0);
      if (v !== undefined) patch[key] = v;
    }
  } else if (layer.type === 'waCard') {
    // 邀约卡：等比缩放号码 / 文案 / 图标 / 间距；自适应模式下实际宽高由内容测量回写
    Object.assign(patch, buildWaScalePatch(layer as any, f));
  } else if (layer.type === 'media') {
    patch.lockRatio = layer.lockRatio !== false ? true : layer.lockRatio;
  }
  return patch;
}

/** 设置宽度（可选锁定比例：高度按比例联动），中心不变 */
export function buildWidthPatch(layer: AnyLayer, newW: number, lockRatio: boolean, splitPx: number): AnyLayer {
  const w0 = layer.w ?? 100;
  const target = Math.max(10, Math.round(newW));
  if (lockRatio && w0 > 0) {
    // 锁定比例时仅缩放几何尺寸（不改字号），避免输入宽度时文字突变
    const f = target / w0;
    const h0 = layer.h ?? 100;
    const h = Math.max(10, Math.round(h0 * f));
    const cx = (layer.x ?? 0) + w0 / 2;
    const cy = (layer.y ?? 0) + h0 / 2;
    const patch: AnyLayer = { w: target, h, x: Math.round(cx - target / 2), y: Math.round(cy - h / 2) };
    if (isSplitAnchoredLayer(layer)) {
      const bias = layer.anchorBias;
      const oldOffset = typeof layer.anchorOffsetY === 'number' ? layer.anchorOffsetY : Math.round(cy - splitPx);
      if (bias === 'above' || bias === 'below') {
        const nudge = oldOffset - computeSplitAnchorOffset(bias, h0);
        patch.anchorOffsetY = computeSplitAnchorOffset(bias, h, nudge);
      }
    }
    return patch;
  }
  const cx = (layer.x ?? 0) + w0 / 2;
  return { w: target, x: Math.round(cx - target / 2) };
}

/** 设置高度（可选锁定比例：宽度按比例联动），中心不变。文字卡手动改高会切换为固定大小 */
export function buildHeightPatch(layer: AnyLayer, newH: number, lockRatio: boolean, splitPx: number): AnyLayer {
  const h0 = layer.h ?? 100;
  const target = Math.max(10, Math.round(newH));
  if (lockRatio && h0 > 0) {
    const w0 = layer.w ?? 100;
    return buildWidthPatch(layer, Math.round(w0 * (target / h0)), true, splitPx);
  }
  const cy = (layer.y ?? 0) + h0 / 2;
  const newY = Math.round(cy - target / 2);
  const patch: AnyLayer = { h: target, y: newY };
  if (layer.type === 'textCard') {
    patch.heightMode = 'fixed';
    patch.sizing = 'fixed';
  }
  if (isSplitAnchoredLayer(layer)) {
    const bias = layer.anchorBias;
    const oldOffset =
      typeof layer.anchorOffsetY === 'number' ? layer.anchorOffsetY : Math.round(cy - splitPx);
    if (bias === 'above' || bias === 'below') {
      const nudge = oldOffset - computeSplitAnchorOffset(bias, h0);
      patch.anchorOffsetY = computeSplitAnchorOffset(bias, target, nudge);
    } else if (typeof layer.anchorOffsetY === 'number') {
      patch.anchorOffsetY = oldOffset;
    }
  }
  return patch;
}

/** 重置尺寸：系统默认尺寸（文字卡 910×320 / 字号 52；媒体按原图比例最大 600 宽），中心不变 */
export function buildResetSizePatch(layer: AnyLayer, splitPx: number): AnyLayer {
  let w: number;
  let h: number;
  const extra: AnyLayer = {};
  if (layer.type === 'media') {
    const nw = layer.naturalWidth || layer.w || DEFAULT_MEDIA_MAX_W;
    const nh = layer.naturalHeight || layer.h || DEFAULT_MEDIA_MAX_W;
    w = Math.min(DEFAULT_MEDIA_MAX_W, nw);
    h = Math.max(10, Math.round(w / (nw / nh)));
  } else if (layer.type === 'waCard') {
    w = layer.w ?? 880;
    h = layer.h ?? 224;
    Object.assign(extra, buildWaResetStylePatch());
  } else {
    w = DEFAULT_TEXT_W;
    h = DEFAULT_TEXT_H;
    extra.font = { ...(layer.font || {}), size: DEFAULT_FONT_SIZE, minSize: Math.min(layer.font?.minSize ?? 20, DEFAULT_FONT_SIZE - 2) };
    extra.textWidth = undefined;
  }
  const w0 = layer.w ?? w;
  const h0 = layer.h ?? h;
  const cx = (layer.x ?? 0) + w0 / 2;
  const cy = (layer.y ?? 0) + h0 / 2;
  const patch: AnyLayer = { ...extra, w, h, x: Math.round(cx - w / 2), y: Math.round(cy - h / 2) };
  if (isSplitAnchoredLayer(layer)) {
    const bias = layer.anchorBias;
    const oldOffset = typeof layer.anchorOffsetY === 'number' ? layer.anchorOffsetY : Math.round(cy - splitPx);
    if (bias === 'above' || bias === 'below') {
      const nudge = oldOffset - computeSplitAnchorOffset(bias, h0);
      patch.anchorOffsetY = computeSplitAnchorOffset(bias, h, nudge);
    }
  }
  return patch;
}

/** 全部重置：位置回到画面中心 (0,0) + 系统默认尺寸 + 不透明 100% + 旋转 0° + 文字偏移归零 */
export function buildResetAllPatch(
  layer: AnyLayer,
  splitPx: number,
  canvasW = CANVAS_W,
  canvasH = CANVAS_H
): AnyLayer {
  const size = buildResetSizePatch(layer, splitPx);
  const pos = buildResetPositionPatch({ ...layer, ...size }, canvasW, canvasH);
  const patch: AnyLayer = { ...size, ...pos, opacity: 1, rotation: 0 };
  if (layer.type === 'textCard') {
    patch.textOffsetX = 0;
    patch.textOffsetY = 0;
  }
  return patch;
}

/**
 * 读取预览画布中 autoHeight/hug 文字卡实际渲染的 [data-tc-box] 逻辑像素高度（1080×1920 坐标系）。
 * 用于点「偏上/偏下」时按真实卡片高度贴紧分界线，避免旧的设计框高度导致悬空或漏线。
 */
export function measureLiveTextCardHeight(layer: AnyLayer | null | undefined): number | null {
  if (!layer || layer.type !== 'textCard' || !layer.id || typeof document === 'undefined') {
    return null;
  }
  if (layer.sizing === 'fixed' || (layer.sizing === undefined && layer.heightMode === 'fixed')) {
    return null;
  }
  const layerW = Number(layer.w) || 0;
  if (layerW <= 0) return null;
  const escapedId =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(String(layer.id))
      : String(layer.id).replace(/"/g, '\\"');
  const wrap = document.querySelector<HTMLElement>(`[data-pv-layer-id="${escapedId}"]`);
  const box = wrap?.querySelector('[data-tc-box]');
  if (!wrap || !box) return null;
  const wrapRect = wrap.getBoundingClientRect();
  const boxRect = box.getBoundingClientRect();
  if (wrapRect.width <= 0 || boxRect.height <= 0) return null;
  const scale = wrapRect.width / layerW;
  if (scale <= 0) return null;
  return Math.max(20, Math.round(boxRect.height / scale));
}
