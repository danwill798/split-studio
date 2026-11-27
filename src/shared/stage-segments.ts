/**
 * 时序分段舞台 (Stage Segments)
 *
 * 每一行副视频的时间线 = 开场段 → 正文段 → 收尾段。
 * 开场 / 收尾段可选择「原位」(跟随小窗 / 分屏槽位) 或「全屏」显示；
 * 全屏段拥有独立取景（或与正文取景同步），并通过 缩入 / 渐变 / 瞬切 与正文槽位衔接。
 *
 * 本文件是预览与导出共用的唯一几何算法，保证「看到什么就导出什么」。
 */
import type { CoverTransform, MediaInfo } from './types.js';

export type StageMode = 'slot' | 'fullscreen';
export type StageTransition = 'zoom' | 'fade' | 'cut';

export interface StageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StageSegmentSpec {
  kind: 'intro' | 'outro';
  path: string;
  info: MediaInfo;
  /** 全屏 (canvas W×H) 取景变换 */
  transform: CoverTransform;
  /** 时间线上该段开始 / 结束秒 */
  start: number;
  end: number;
  /** 素材内起始偏移秒 (截取起点) */
  srcStart: number;
  transition: StageTransition;
  transDur: number;
  /** 转场目标 / 起点：正文槽位在画布上的矩形 */
  slotRect: StageRect;
}

export interface StageFxSpec {
  intro: StageSegmentSpec | null;
  outro: StageSegmentSpec | null;
}

export interface StageLayerState {
  visible: boolean;
  /** 是否处于纯全屏阶段（非转场） */
  isFull: boolean;
  isTransitioning: boolean;
  rect: StageRect;
  opacity: number;
  /** 当前应显示的素材时间（秒） */
  mediaTime: number;
}

export const STAGE_LAYOUTS = ['pip', 'split2'] as const;
export function isStageLayoutSupported(layout?: string | null): boolean {
  return layout === 'pip' || layout === 'split2';
}

export const smoothstep = (p: number) => {
  const c = Math.max(0, Math.min(1, p));
  return c * c * (3 - 2 * c);
};

/** 画布比例的画面以「包含」方式放进槽位、居中 —— 缩入动画的终点 / 放大动画的起点 */
export function fitCanvasRectInto(slot: StageRect, canvasW: number, canvasH: number): StageRect {
  const s = Math.min(slot.w / canvasW, slot.h / canvasH);
  const w = canvasW * s;
  const h = canvasH * s;
  return { x: slot.x + (slot.w - w) / 2, y: slot.y + (slot.h - h) / 2, w, h };
}

const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const lerpRect = (a: StageRect, b: StageRect, p: number): StageRect => ({
  x: lerp(a.x, b.x, p),
  y: lerp(a.y, b.y, p),
  w: lerp(a.w, b.w, p),
  h: lerp(a.h, b.h, p),
});

/** 缩入时，后 40% 进度淡出露出槽位里的正文；放大时，前 40% 进度淡入 */
export const ZOOM_FADE_PORTION = 0.4;

/**
 * 计算某个全屏段在时间 t 的图层状态
 */
export function computeStageLayer(
  seg: StageSegmentSpec,
  t: number,
  canvasW: number,
  canvasH: number
): StageLayerState {
  const full: StageRect = { x: 0, y: 0, w: canvasW, h: canvasH };
  const hidden: StageLayerState = {
    visible: false,
    isFull: false,
    isTransitioning: false,
    rect: full,
    opacity: 0,
    mediaTime: seg.srcStart,
  };
  const d0 = seg.transition === 'cut' ? 0 : Math.max(0.05, seg.transDur);
  const fit = fitCanvasRectInto(seg.slotRect, canvasW, canvasH);
  const segLen = Math.max(0, seg.end - seg.start);
  // 转场不能超过该段一半时长
  const d = Math.min(d0, segLen * 0.5);

  if (seg.kind === 'intro') {
    // 开场最后 d 秒内缩入槽位：到正文开始那一刻，小窗 / 分屏已就位
    const animStart = seg.end - d;
    if (t < seg.start || t >= seg.end) return hidden;
    const mediaTime = seg.srcStart + Math.max(0, t - seg.start);
    if (d <= 0 || t < animStart) {
      return { visible: true, isFull: true, isTransitioning: false, rect: full, opacity: 1, mediaTime };
    }
    const q = Math.max(0, Math.min(1, (t - animStart) / d)); // 线性进度：透明度 (与 FFmpeg fade 滤镜一致)
    const p = smoothstep(q); // 缓动进度：位置与尺寸
    if (seg.transition === 'fade') {
      return { visible: true, isFull: false, isTransitioning: true, rect: full, opacity: 1 - q, mediaTime };
    }
    const fadeFrom = 1 - ZOOM_FADE_PORTION;
    const opacity = q < fadeFrom ? 1 : Math.max(0, 1 - (q - fadeFrom) / ZOOM_FADE_PORTION);
    return { visible: true, isFull: false, isTransitioning: true, rect: lerpRect(full, fit, p), opacity, mediaTime };
  }

  // outro
  if (t < seg.start || t > seg.end + 0.001) return hidden;
  const mediaTime = seg.srcStart + Math.max(0, t - seg.start);
  if (d <= 0 || t >= seg.start + d) {
    return { visible: true, isFull: true, isTransitioning: false, rect: full, opacity: 1, mediaTime };
  }
  const q = Math.max(0, Math.min(1, (t - seg.start) / d));
  const p = smoothstep(q);
  if (seg.transition === 'fade') {
    return { visible: true, isFull: false, isTransitioning: true, rect: full, opacity: q, mediaTime };
  }
  const opacity = q < ZOOM_FADE_PORTION ? q / ZOOM_FADE_PORTION : 1;
  return { visible: true, isFull: false, isTransitioning: true, rect: lerpRect(fit, full, p), opacity, mediaTime };
}

/** 当前时间处于哪个分段（供预览“点哪段调哪段”使用） */
export function activeStageSegmentAt(fx: StageFxSpec | null | undefined, t: number): 'intro' | 'outro' | null {
  if (!fx) return null;
  if (fx.intro && t >= fx.intro.start && t < fx.intro.end) return 'intro';
  if (fx.outro && t >= fx.outro.start && t <= fx.outro.end + 0.001) return 'outro';
  return null;
}

/* ---------------- FFmpeg 表达式（与 computeStageLayer 数学完全一致） ---------------- */

const n = (v: number) => Number(v.toFixed(4));

/** smoothstep 进度表达式，p = clip((t - t0) / d, 0, 1) */
function ffSmooth(t0: number, d: number): string {
  const p = `clip((t-${n(t0)})/${n(d)},0,1)`;
  return `(${p}*${p}*(3-2*${p}))`;
}

export interface StageFfmpegExprs {
  /** 图层出现的时间窗口 */
  enableFrom: number;
  enableTo: number;
  /** 需要逐帧缩放 (zoom 转场) */
  animated: boolean;
  wExpr: string;
  hExpr: string;
  xExpr: string;
  yExpr: string;
  /** alpha 淡入淡出 (fade 滤镜参数，null 表示无) */
  fade: { type: 'in' | 'out'; st: number; d: number } | null;
}

export function buildStageFfmpegExprs(seg: StageSegmentSpec, canvasW: number, canvasH: number): StageFfmpegExprs {
  const d0 = seg.transition === 'cut' ? 0 : Math.max(0.05, seg.transDur);
  const d = Math.min(d0, Math.max(0, seg.end - seg.start) * 0.5);
  const fit = fitCanvasRectInto(seg.slotRect, canvasW, canvasH);
  const isIntro = seg.kind === 'intro';
  // 开场：最后 d 秒缩入；收尾：开头 d 秒放大
  const t0 = isIntro ? seg.end - d : seg.start;
  const enableFrom = seg.start;
  const enableTo = seg.end;

  if (seg.transition !== 'zoom' || d <= 0) {
    return {
      enableFrom,
      enableTo,
      animated: false,
      wExpr: String(canvasW),
      hExpr: String(canvasH),
      xExpr: '0',
      yExpr: '0',
      fade:
        seg.transition === 'fade' && d > 0
          ? isIntro
            ? { type: 'out', st: n(t0), d: n(d) }
            : { type: 'in', st: n(t0), d: n(d) }
          : null,
    };
  }

  const e = ffSmooth(t0, d);
  // intro: full -> fit ; outro: fit -> full
  const from = isIntro ? { x: 0, y: 0, w: canvasW, h: canvasH } : fit;
  const to = isIntro ? fit : { x: 0, y: 0, w: canvasW, h: canvasH };
  const lin = (a: number, b: number) => `(${n(a)}+(${n(b - a)})*${e})`;
  return {
    enableFrom,
    enableTo,
    animated: true,
    wExpr: `max(2,trunc(${lin(from.w, to.w)}/2)*2)`,
    hExpr: `max(2,trunc(${lin(from.h, to.h)}/2)*2)`,
    xExpr: lin(from.x, to.x),
    yExpr: lin(from.y, to.y),
    fade: isIntro
      ? { type: 'out', st: n(t0 + d * (1 - ZOOM_FADE_PORTION)), d: n(d * ZOOM_FADE_PORTION) }
      : { type: 'in', st: n(t0), d: n(d * ZOOM_FADE_PORTION) },
  };
}
