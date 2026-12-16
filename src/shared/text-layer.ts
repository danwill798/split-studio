/**
 * 文字图层（蒙版 + 文字）统一参数模型
 * ------------------------------------------------------------
 * 所有文字覆层（标题 / 邀请语 / 引导语 / 任意自定义文案）都使用同一个基础模型：
 *   一个可选的「蒙版框 box」 + 一段可富文本的「文字 text」 + 可选的「逐行文字底色 textBg」。
 *
 * - 存储格式仍然是 {@link TextCardLayer}（兼容旧工程与旧预设），新字段全部可选。
 * - 渲染端（预览 / 导出 PNG）只读取 {@link normalizeTextLayer} 的结果，
 *   旧字段（paddingX/Y、heightMode、autoShrink、shadow、textBgMode…）在这里统一迁移，
 *   保证「旧工程打开画面不变」，新字段一旦设置就优先生效。
 * - 默认值全部来自 {@link BASE_TEXT_LAYER}，内置模板只是在它上面打补丁。
 */
import type { TextCardLayer, TextShadowSpec, GradientFill } from './types.js';

export type TextSizing = 'fixed' | 'autoHeight' | 'hug';
export type TextGrowFrom = 'top' | 'center' | 'bottom';
export type TextOverflow = 'visible' | 'clip' | 'shrink';
export type BorderSides = NonNullable<TextCardLayer['borderSides']>;

export interface NormalizedTextLayer {
  w: number;
  h: number;
  rotation: number;
  /** 尺寸行为：fixed=固定框；autoHeight=宽固定、高随文字；hug=宽高都贴合文字（w 为最大宽度） */
  sizing: TextSizing;
  /** 自动长高时以设计框的哪条边为基准 */
  growFrom: TextGrowFrom;
  /** 文字超出时：visible=照常显示（不限制）；clip=裁切；shrink=自动缩小字号 */
  overflow: TextOverflow;
  minSize: number;
  /** 0 = 不限行数（仅 overflow=shrink 时参与计算） */
  maxLines: number;
  /** 智能行数（方案 C：≤10词优先2行，≥11词或字号被压低<75%自动放宽到3行，超长兜底4行） */
  smartLines: boolean;
  box: {
    enabled: boolean;
    color: string;
    gradient: GradientFill | null;
    opacity: number;
    radii: [number, number, number, number]; // tl, tr, br, bl
    padding: { top: number; right: number; bottom: number; left: number };
    border: {
      width: number;
      color: string;
      opacity: number;
      style: 'solid' | 'dashed' | 'dotted' | 'double';
      sides: BorderSides;
      gradient: GradientFill | null;
      borderGlow: boolean;
      anim: 'none' | 'marquee' | 'pulse';
      animSpeed: number;
    };
    shadows: TextShadowSpec[];
    feather: NonNullable<TextCardLayer['feather']> | null;
    backdropBlur: NonNullable<TextCardLayer['backdropBlur']> | null;
    stitch: { enabled: boolean; color: string };
  };
  text: {
    family: string;
    size: number;
    weight: number;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    transform: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
    color: string;
    gradient: GradientFill | null;
    letterSpacing: number;
    lineHeight: number;
    align: 'left' | 'center' | 'right' | 'justify';
    vAlign: 'top' | 'center' | 'bottom';
    offsetX: number;
    offsetY: number;
    width: number | null; // 独立文字排版/折行宽度 px
    boundHeight: number | null; // 独立文字边界高 px
    stroke: { width: number; color: string } | null;
    shadows: TextShadowSpec[];
    lineScales: number[];
  };
  textBg: {
    mode: 'none' | 'block' | 'inline' | 'inline-joined';
    color: string;
    opacity: number;
    radius: number;
    padX: number;
    padY: number;
    padTop: number;
    padBottom: number;
  };
  brush: NonNullable<TextCardLayer['brush']> | null;
  deco: NonNullable<TextCardLayer['deco']> | null;
}

/** 出厂基础参数：所有新建文字图层与内置模板的唯一来源 (严格以画面中心 0,0 为基准) */
export const BASE_TEXT_LAYER: Omit<TextCardLayer, 'id'> = {
  type: 'textCard',
  name: '文字',
  enabled: true,
  x: 40,
  y: 840,
  w: 1000,
  h: 240,
  opacity: 1,
  start: 0,
  end: null,
  fadeIn: 0,
  fadeOut: 0,
  anchor: 'split',
  slot: 'title',
  fixedText: false,
  defaultText: '在这里输入文字',
  sizing: 'autoHeight',
  growFrom: 'center',
  overflow: 'visible',
  maxLines: 0,
  rotation: 0,
  boxEnabled: true,
  bgColor: '#000000',
  bgOpacity: 1.0,
  bgGradient: null,
  radius: 12,
  paddingX: 40,
  paddingY: 28,
  heightMode: 'auto',
  autoShrink: false,
  borderStyle: 'solid',
  borderSides: 'all',
  borderOpacity: 1,
  font: {
    family: "'Roboto', 'Noto Sans SC', sans-serif",
    size: 48,
    minSize: 24,
    weight: 800,
    color: '#ffffff',
    lineHeight: 1.25,
    letterSpacing: 0,
    align: 'center',
  },
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/** 把任意（新/旧）存储格式的文字图层整理成渲染用的完整参数 */
export function normalizeTextLayer(layer: TextCardLayer): NormalizedTextLayer {
  const f = layer.font || (BASE_TEXT_LAYER.font as TextCardLayer['font']);
  const size = Math.max(1, num(f.size, 64));
  const legacyInline = layer.textBgMode === 'inline' || layer.textBgMode === 'inline-joined';

  const sizing: TextSizing =
    layer.sizing ?? (layer.heightMode === 'auto' ? 'autoHeight' : 'fixed');
  const overflow: TextOverflow =
    layer.overflow ?? (sizing === 'fixed' && layer.autoShrink ? 'shrink' : 'visible');

  const boxEnabled = layer.boxEnabled ?? !legacyInline;
  const legacyBoxShadow = layer.shadow ? [layer.shadow] : [];
  const boxVisible = boxEnabled && num(layer.bgOpacity, 1) > 0 && !!layer.bgColor;

  const radius = num(layer.radius, 0);
  const radii = (layer.radii && layer.radii.length === 4
    ? layer.radii
    : [radius, radius, radius, radius]) as [number, number, number, number];

  const padX = num(layer.paddingX, 0);
  const padY = num(layer.paddingY, 0);

  const defaultBgPadY = Math.round(size * 0.1);
  const textBg: NormalizedTextLayer['textBg'] = layer.textBg
    ? {
        mode: layer.textBg.mode,
        color: layer.textBg.color,
        opacity: num(layer.textBg.opacity, 1),
        radius: num(layer.textBg.radius, layer.textBg.mode === 'inline-joined' ? 16 : 12),
        padX: num(layer.textBg.padX, Math.round(size * 0.35)),
        padY: num(layer.textBg.padY, defaultBgPadY),
        padTop: num(layer.textBg.padTop, num(layer.textBg.padY, defaultBgPadY)),
        padBottom: num(layer.textBg.padBottom, num(layer.textBg.padY, defaultBgPadY)),
      }
    : legacyInline
    ? {
        mode: layer.textBgMode === 'inline-joined' ? 'inline-joined' : 'inline',
        color: layer.bgColor,
        opacity: num(layer.bgOpacity, 1),
        radius: Math.min(24, radius || (layer.textBgMode === 'inline-joined' ? 16 : 12)),
        padX: Math.round(size * 0.35),
        padY: defaultBgPadY,
        padTop: defaultBgPadY,
        padBottom: defaultBgPadY,
      }
    : { mode: 'none', color: '#000000', opacity: 1, radius: 12, padX: 0, padY: 0, padTop: 0, padBottom: 0 };

  const textBgVisible = textBg.mode !== 'none' && textBg.opacity > 0 && !!textBg.color;

  // 文字阴影：新字段 font.shadows > 旧 font.shadow > （无可见蒙版且无逐行/连体背景时）旧 layer.shadow
  const textShadows: TextShadowSpec[] =
    f.shadows ??
    (f.shadow ? [f.shadow] : !boxVisible && !textBgVisible && layer.shadow ? [layer.shadow] : []);

  const strokeW = num(layer.stroke?.width, 0);

  return {
    w: Math.max(1, num(layer.w, 900)),
    h: Math.max(1, num(layer.h, 240)),
    rotation: num(layer.rotation, 0),
    sizing,
    growFrom: layer.growFrom ?? 'center',
    overflow,
    minSize: clamp(num(f.minSize, 12), 1, size),
    maxLines: Math.max(0, Math.round(num(layer.maxLines, 0))),
    smartLines: Boolean(layer.smartLines),
    box: {
      enabled: boxEnabled,
      color: layer.bgColor || '#000000',
      gradient: layer.bgGradient && layer.bgGradient.colors?.length >= 2 ? layer.bgGradient : null,
      opacity: clamp(num(layer.bgOpacity, 1), 0, 1),
      radii,
      padding: {
        top: num(layer.padTop, padY),
        right: num(layer.padRight, padX),
        bottom: num(layer.padBottom, padY),
        left: num(layer.padLeft, padX),
      },
      border: {
        width: strokeW,
        color: layer.stroke?.color || '#ffffff',
        opacity: clamp(num(layer.borderOpacity, 1), 0, 1),
        style: layer.borderStyle || 'solid',
        sides: layer.borderSides || 'all',
        gradient: layer.borderGradient || null,
        borderGlow: layer.borderGlow === true,
        anim: layer.borderAnim || 'none',
        animSpeed: Math.max(0.5, Math.min(20, num(layer.borderAnimSpeed, 3.5))),
      },
      shadows: layer.boxShadows ?? legacyBoxShadow,
      feather: layer.feather?.enabled ? layer.feather : null,
      backdropBlur: layer.backdropBlur?.enabled ? layer.backdropBlur : null,
      stitch: { enabled: !!layer.stitchBorder, color: layer.stitchBorderColor || layer.stroke?.color || '#780016' },
    },
    text: {
      family: f.family || 'sans-serif',
      size,
      weight: num(f.weight, 700),
      italic: !!f.italic,
      underline: !!f.underline,
      strike: !!f.strike,
      transform: f.transform || 'none',
      color: f.color || '#ffffff',
      gradient: f.gradient && f.gradient.colors?.length >= 2 ? f.gradient : null,
      letterSpacing: num(f.letterSpacing, 0),
      lineHeight: num(f.lineHeight, 1.25),
      align: f.align || 'center',
      vAlign: layer.verticalAlign || 'center',
      offsetX: num(layer.textOffsetX, 0),
      offsetY: num(layer.textOffsetY, 0),
      width: typeof layer.textWidth === 'number' && layer.textWidth > 0 ? Math.round(layer.textWidth) : null,
      boundHeight: typeof layer.textBoundHeight === 'number' && layer.textBoundHeight > 0 ? Math.round(layer.textBoundHeight) : null,
      stroke: f.stroke && f.stroke.width > 0 ? f.stroke : null,
      shadows: textShadows,
      lineScales: Array.isArray(layer.lineScales)
        ? layer.lineScales.map((s) => clamp(num(s, 1), 0.3, 3))
        : [],
    },
    textBg,
    brush: layer.brush?.enabled ? layer.brush : null,
    deco: layer.deco?.enabled ? layer.deco : null,
  };
}

/** 统计标题有效词数（英文按空格分词，中文按约 2 字 = 1 英文词折算，自动剔除富文本标签与 Emoji） */
export function countTitleWords(rawText: string): number {
  const cleaned = String(rawText || '')
    .replace(/\[\/?(?:color|b|i|u|size|bg|icon)(?:=[^\]]*)?\]/gi, ' ')
    .replace(/[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D]/gu, ' ')
    .trim();
  if (!cleaned) return 0;
  const cjkMatches = cleaned.match(/[\u4e00-\u9fff]/g) || [];
  const latinPart = cleaned.replace(/[\u4e00-\u9fff]/g, ' ').trim();
  const latinWords = latinPart ? latinPart.split(/\s+/).filter(Boolean).length : 0;
  return latinWords + Math.ceil(cjkMatches.length / 2);
}

/** 根据标题词数计算智能自缩的起始最大行数（≤10词→2行，11~16词→3行，≥17词→4行） */
export function computeSmartBaseMaxLines(rawText: string): number {
  const words = countTitleWords(rawText);
  if (words <= 10) return 2;
  if (words <= 16) return 3;
  return 4;
}

/** 渐变 → CSS */
export function gradientToCss(g: GradientFill | null | undefined): string {
  if (!g) return 'none';
  const rawColors = Array.isArray(g.colors)
    ? g.colors
    : Array.isArray((g as any).stops)
    ? (g as any).stops.map((s: any) => s?.color).filter(Boolean)
    : [];
  if (rawColors.length === 0) return 'none';
  if (rawColors.length === 1) return rawColors[0];
  const stops = rawColors.join(', ');
  return g.type === 'radial'
    ? `radial-gradient(circle at center, ${stops})`
    : `linear-gradient(${num(g.angle, 90)}deg, ${stops})`;
}

/** 多层阴影 → CSS text-shadow / box-shadow */
export function shadowsToCss(shadows: TextShadowSpec[]): string | undefined {
  const list = shadows.filter((s) => s && (s.blur > 0 || s.x !== 0 || s.y !== 0));
  if (list.length === 0) return undefined;
  return list.map((s) => `${num(s.x, 0)}px ${num(s.y, 0)}px ${num(s.blur, 0)}px ${s.color}`).join(', ');
}

/**
 * 构建背景边缘羽化 CSS mask-image（支持单向、左右双向、上下双向、四周椭圆羽化，实体边界 start 与全透边界 end 双向联动）
 */
export function buildFeatherMask(feather: TextCardLayer['feather'] | null | undefined): string | undefined {
  if (!feather || !feather.enabled) return undefined;
  const s = Math.max(0, Math.min(100, feather.start ?? 50));
  const e = Math.max(s + 1, Math.min(100, feather.end ?? 100));
  switch (feather.dir) {
    case 'bottom':
      return `linear-gradient(to bottom, #000 ${s}%, transparent ${e}%)`;
    case 'top':
      return `linear-gradient(to top, #000 ${s}%, transparent ${e}%)`;
    case 'left':
      return `linear-gradient(to left, #000 ${s}%, transparent ${e}%)`;
    case 'right':
      return `linear-gradient(to right, #000 ${s}%, transparent ${e}%)`;
    case 'top-bottom': {
      const outer = Math.max(0, Math.min(48, Number(((100 - e) / 2).toFixed(1))));
      const solid = Math.max(outer + 1, Math.min(49, Number(((100 - s) / 2).toFixed(1))));
      return `linear-gradient(to bottom, transparent ${outer}%, #000 ${solid}%, #000 ${100 - solid}%, transparent ${100 - outer}%)`;
    }
    case 'left-right': {
      const outer = Math.max(0, Math.min(48, Number(((100 - e) / 2).toFixed(1))));
      const solid = Math.max(outer + 1, Math.min(49, Number(((100 - s) / 2).toFixed(1))));
      return `linear-gradient(to right, transparent ${outer}%, #000 ${solid}%, #000 ${100 - solid}%, transparent ${100 - outer}%)`;
    }
    case 'radial':
      return `radial-gradient(ellipse at center, #000 ${s}%, transparent ${e}%)`;
    default:
      return undefined;
  }
}

/** 将十六进制色值与不透明度合成为 rgba */
export function colorWithAlpha(hexOrColor: string, alpha = 1): string {
  if (alpha >= 0.999) return hexOrColor;
  const clean = (hexOrColor || '#ffffff').trim();
  if (clean.startsWith('#') && (clean.length === 7 || clean.length === 4)) {
    const full = clean.length === 4 ? `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}` : clean;
    const r = parseInt(full.slice(1, 3), 16);
    const g = parseInt(full.slice(3, 5), 16);
    const b = parseInt(full.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`;
  }
  return clean;
}

/** 深合并：内置模板 = BASE_TEXT_LAYER + 补丁 */
export function makeTextLayer(
  id: string,
  patch: Partial<Omit<TextCardLayer, 'font'>> & { font?: Partial<TextCardLayer['font']> }
): TextCardLayer {
  const { font, ...rest } = patch;
  return {
    ...(BASE_TEXT_LAYER as TextCardLayer),
    ...rest,
    id,
    font: { ...(BASE_TEXT_LAYER.font as TextCardLayer['font']), ...(font || {}) },
  } as TextCardLayer;
}
