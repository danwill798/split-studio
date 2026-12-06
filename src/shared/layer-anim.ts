/**
 * 通用图层入场 / 出场动画纯计算模块。
 * 同时驱动前端实时预览（CSS transform / opacity）与后端 FFmpeg 滤镜（overlay x/y + fade + scale），
 * 确保所见即所得，默认无动画时零额外计算与滤镜开销。
 */
import type { LayerAnimType, LayerBase } from './types.js';

export const DEFAULT_ENTER_ANIM_DUR = 0.45;
export const DEFAULT_EXIT_ANIM_DUR = 0.35;
export const ZOOM_MIN_SCALE = 0.78;

export interface LayerAnimOption {
  value: LayerAnimType;
  label: string;
  enterLabel: string;
  exitLabel: string;
}

export const LAYER_ANIM_OPTIONS: LayerAnimOption[] = [
  { value: 'none', label: '无（默认）', enterLabel: '无（默认）', exitLabel: '无（默认）' },
  { value: 'fade', label: '淡入淡出', enterLabel: '柔和淡入', exitLabel: '柔和淡出' },
  { value: 'slide-up', label: '上滑', enterLabel: '上滑入场', exitLabel: '上滑退场' },
  { value: 'slide-down', label: '下滑', enterLabel: '下滑入场', exitLabel: '下滑退场' },
  { value: 'slide-left', label: '左滑', enterLabel: '左滑入场', exitLabel: '左滑退场' },
  { value: 'slide-right', label: '右滑', enterLabel: '右滑入场', exitLabel: '右滑退场' },
  { value: 'zoom', label: '缩放', enterLabel: '缩放弹出', exitLabel: '缩放收回' },
];

export interface ResolvedLayerAnimConfig {
  enterAnim: LayerAnimType;
  exitAnim: LayerAnimType;
  enterDur: number;
  exitDur: number;
  effectiveFadeIn: number;
  effectiveFadeOut: number;
  runFadeOutAtVideoEnd: boolean;
}

export type LayerAnimInput = Pick<
  LayerBase,
  'start' | 'end' | 'fadeIn' | 'fadeOut' | 'enterAnim' | 'enterAnimDur' | 'exitAnim' | 'exitAnimDur'
>;

export function getLayerAnimConfig(layer: LayerAnimInput, resolvedEnd: number): ResolvedLayerAnimConfig {
  const start = Math.max(0, Number(layer.start) || 0);
  const end = Math.max(start, Number(resolvedEnd) || start);
  const span = Math.max(0, end - start);

  const enterAnim: LayerAnimType = layer.enterAnim || 'none';
  const exitAnim: LayerAnimType = layer.exitAnim || 'none';

  const rawEnterDur =
    typeof layer.enterAnimDur === 'number' && Number.isFinite(layer.enterAnimDur)
      ? Math.max(0.05, Math.min(3, layer.enterAnimDur))
      : DEFAULT_ENTER_ANIM_DUR;
  const rawExitDur =
    typeof layer.exitAnimDur === 'number' && Number.isFinite(layer.exitAnimDur)
      ? Math.max(0.05, Math.min(3, layer.exitAnimDur))
      : DEFAULT_EXIT_ANIM_DUR;

  const maxPhaseDur = Math.max(0.05, span * 0.5);
  const enterDur = enterAnim === 'none' ? 0 : Number(Math.min(rawEnterDur, maxPhaseDur).toFixed(3));
  const exitDur = exitAnim === 'none' ? 0 : Number(Math.min(rawExitDur, maxPhaseDur).toFixed(3));

  const legacyFadeIn = Math.max(0, Number(layer.fadeIn) || 0);
  const legacyFadeOut = Math.max(0, Number(layer.fadeOut) || 0);

  return {
    enterAnim,
    exitAnim,
    enterDur,
    exitDur,
    effectiveFadeIn: enterAnim === 'none' ? legacyFadeIn : enterDur,
    effectiveFadeOut: exitAnim === 'none' ? legacyFadeOut : exitDur,
    runFadeOutAtVideoEnd: exitAnim !== 'none',
  };
}

export interface LayerAnimFrame {
  opacityFactor: number;
  dx: number;
  dy: number;
  scale: number;
}

export function computeLayerAnimFrame(
  layer: LayerAnimInput,
  t: number,
  resolvedEnd: number,
  canvasW = 1080,
  canvasH = 1920
): LayerAnimFrame {
  const start = Math.max(0, Number(layer.start) || 0);
  const end = Math.max(start, Number(resolvedEnd) || start);
  const cfg = getLayerAnimConfig(layer, end);

  const slideDx = Math.round(canvasW * 0.12);
  const slideDy = Math.round(canvasH * 0.06);

  let opacityFactor = 1;
  let dx = 0;
  let dy = 0;
  let scale = 1;

  // 入场段
  if (cfg.effectiveFadeIn > 0 && t >= start && t < start + cfg.effectiveFadeIn) {
    const p = Math.max(0, Math.min(1, (t - start) / cfg.effectiveFadeIn));
    opacityFactor *= p;
    const rem = Math.pow(1 - p, 3);
    switch (cfg.enterAnim) {
      case 'slide-up':
        dy += slideDy * rem;
        break;
      case 'slide-down':
        dy -= slideDy * rem;
        break;
      case 'slide-left':
        dx += slideDx * rem;
        break;
      case 'slide-right':
        dx -= slideDx * rem;
        break;
      case 'zoom':
        scale *= ZOOM_MIN_SCALE + (1 - ZOOM_MIN_SCALE) * (1 - rem);
        break;
      case 'fade':
      case 'none':
      default:
        break;
    }
  }

  // 出场段
  if (cfg.effectiveFadeOut > 0 && t > end - cfg.effectiveFadeOut && t <= end) {
    const exitStart = end - cfg.effectiveFadeOut;
    const p = Math.max(0, Math.min(1, (t - exitStart) / cfg.effectiveFadeOut));
    opacityFactor *= Math.max(0, 1 - p);
    const go = Math.pow(p, 3);
    switch (cfg.exitAnim) {
      case 'slide-up':
        dy -= slideDy * go;
        break;
      case 'slide-down':
        dy += slideDy * go;
        break;
      case 'slide-left':
        dx -= slideDx * go;
        break;
      case 'slide-right':
        dx += slideDx * go;
        break;
      case 'zoom':
        scale *= 1 - (1 - ZOOM_MIN_SCALE) * go;
        break;
      case 'fade':
      case 'none':
      default:
        break;
    }
  }

  return {
    opacityFactor: Number(Math.max(0, Math.min(1, opacityFactor)).toFixed(4)),
    dx: Number(dx.toFixed(2)),
    dy: Number(dy.toFixed(2)),
    scale: Number(scale.toFixed(4)),
  };
}

export interface FfmpegLayerAnimSpecOpts {
  layer: LayerAnimInput;
  start: number;
  end: number;
  videoDuration: number;
  canvasW: number;
  canvasH: number;
  isFullFrame: boolean;
  posX: number;
  posY: number;
  origW: number;
  origH: number;
  centerX: number;
  centerY: number;
}

export interface FfmpegLayerAnimSpec {
  hasEnterAnim: boolean;
  hasExitAnim: boolean;
  effectiveFadeIn: number;
  effectiveFadeOut: number;
  runFadeOutAtVideoEnd: boolean;
  scaleFilter: string | null;
  xExpr: string;
  yExpr: string;
}

function buildOffsetDeltaTerm(
  kind: LayerAnimType,
  axis: 'x' | 'y',
  phase: 'enter' | 'exit',
  t0: number,
  dur: number,
  dist: number
): string | null {
  const dirSign =
    axis === 'x'
      ? phase === 'enter'
        ? kind === 'slide-left'
          ? '+'
          : kind === 'slide-right'
          ? '-'
          : null
        : kind === 'slide-left'
        ? '-'
        : kind === 'slide-right'
        ? '+'
        : null
      : phase === 'enter'
      ? kind === 'slide-up'
        ? '+'
        : kind === 'slide-down'
        ? '-'
        : null
      : kind === 'slide-up'
      ? '-'
      : kind === 'slide-down'
      ? '+'
      : null;

  if (!dirSign || dur <= 0 || dist <= 0) return null;
  const s = Number(t0.toFixed(3));
  const d = Number(dur.toFixed(3));
  const e = Number((t0 + dur).toFixed(3));
  if (phase === 'enter') {
    return `${dirSign}if(between(t,${s},${e}),${dist}*pow(1-(t-${s})/${d},3),0)`;
  }
  return `${dirSign}if(between(t,${s},${e}),${dist}*pow((t-${s})/${d},3),0)`;
}

function buildZoomScaleFactorExpr(
  cfg: ResolvedLayerAnimConfig,
  start: number,
  end: number
): string | null {
  const hasEnterZoom = cfg.enterAnim === 'zoom' && cfg.enterDur > 0;
  const hasExitZoom = cfg.exitAnim === 'zoom' && cfg.exitDur > 0;
  if (!hasEnterZoom && !hasExitZoom) return null;

  const delta = Number((1 - ZOOM_MIN_SCALE).toFixed(3));
  const minS = Number(ZOOM_MIN_SCALE.toFixed(3));
  const enterEnd = Number((start + cfg.enterDur).toFixed(3));
  const exitStart = Number(Math.max(start, end - cfg.exitDur).toFixed(3));
  const exitEnd = Number(end.toFixed(3));
  const sStr = Number(start.toFixed(3));
  const edStr = Number(cfg.enterDur.toFixed(3));
  const xdStr = Number(cfg.exitDur.toFixed(3));

  const enterExpr = `${minS}+${delta}*(1-pow(1-min(1,max(0,(t-${sStr})/${edStr})),3))`;
  const exitExpr = `1-${delta}*pow(min(1,max(0,(t-${exitStart})/${xdStr})),3)`;

  if (hasEnterZoom && hasExitZoom) {
    return `if(lt(t,${enterEnd}),${enterExpr},if(gt(t,${exitStart}),${exitExpr},1))`;
  }
  if (hasEnterZoom) {
    return `if(lt(t,${enterEnd}),${enterExpr},1)`;
  }
  return `if(between(t,${exitStart},${exitEnd}),${exitExpr},1)`;
}

/**
 * 为 FFmpeg overlay 构建与前端完全一致的表达式参数。
 * 当 enterAnim 与 exitAnim 均为 'none' 时，返回纯整型 posX / posY 与 null scaleFilter，保持零性能损耗。
 */
export function buildFfmpegLayerAnimSpec(opts: FfmpegLayerAnimSpecOpts): FfmpegLayerAnimSpec {
  const { layer, start, end, videoDuration, canvasW, canvasH, isFullFrame, posX, posY, origW, origH, centerX, centerY } = opts;
  const cfg = getLayerAnimConfig(layer, end);
  const hasEnterAnim = cfg.enterAnim !== 'none';
  const hasExitAnim = cfg.exitAnim !== 'none';
  const hasAnyAnim = hasEnterAnim || hasExitAnim;

  if (!hasAnyAnim) {
    return {
      hasEnterAnim: false,
      hasExitAnim: false,
      effectiveFadeIn: cfg.effectiveFadeIn,
      effectiveFadeOut: cfg.effectiveFadeOut,
      runFadeOutAtVideoEnd: false,
      scaleFilter: null,
      xExpr: String(Math.round(posX)),
      yExpr: String(Math.round(posY)),
    };
  }

  const shouldRunExit = hasExitAnim && (end <= videoDuration + 0.05);
  const zoomExpr = buildZoomScaleFactorExpr(
    { ...cfg, exitAnim: shouldRunExit ? cfg.exitAnim : 'none', exitDur: shouldRunExit ? cfg.exitDur : 0 },
    start,
    end
  );
  const scaleFilter = zoomExpr
    ? `scale=w='max(2,round(iw*(${zoomExpr})))':h='max(2,round(ih*(${zoomExpr})))':eval=frame`
    : null;

  const slideDx = Math.round(canvasW * 0.12);
  const slideDy = Math.round(canvasH * 0.06);
  const exitStart = Math.max(start, end - cfg.exitDur);

  const dxTerms = [
    buildOffsetDeltaTerm(cfg.enterAnim, 'x', 'enter', start, cfg.enterDur, slideDx),
    shouldRunExit ? buildOffsetDeltaTerm(cfg.exitAnim, 'x', 'exit', exitStart, cfg.exitDur, slideDx) : null,
  ].filter(Boolean) as string[];

  const dyTerms = [
    buildOffsetDeltaTerm(cfg.enterAnim, 'y', 'enter', start, cfg.enterDur, slideDy),
    shouldRunExit ? buildOffsetDeltaTerm(cfg.exitAnim, 'y', 'exit', exitStart, cfg.exitDur, slideDy) : null,
  ].filter(Boolean) as string[];

  const baseX = zoomExpr
    ? isFullFrame
      ? `${Math.round(centerX)}*(1-w/${Math.round(canvasW)})`
      : `${Math.round(posX)}+(${Math.max(2, Math.round(origW))}-w)/2`
    : String(Math.round(posX));

  const baseY = zoomExpr
    ? isFullFrame
      ? `${Math.round(centerY)}*(1-h/${Math.round(canvasH)})`
      : `${Math.round(posY)}+(${Math.max(2, Math.round(origH))}-h)/2`
    : String(Math.round(posY));

  const xExpr =
    zoomExpr || dxTerms.length > 0 ? `'${baseX}${dxTerms.join('')}'` : String(Math.round(posX));
  const yExpr =
    zoomExpr || dyTerms.length > 0 ? `'${baseY}${dyTerms.join('')}'` : String(Math.round(posY));

  return {
    hasEnterAnim,
    hasExitAnim: shouldRunExit,
    effectiveFadeIn: cfg.effectiveFadeIn,
    effectiveFadeOut: cfg.effectiveFadeOut,
    runFadeOutAtVideoEnd: shouldRunExit,
    scaleFilter,
    xExpr,
    yExpr,
  };
}
