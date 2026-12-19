/**
 * WA 邀约卡（独立图层类型）共享逻辑：默认值、版式切换、内容解析、等比缩放、旧数据迁移。
 * 纯函数，前后端共用、可单测。
 */
import type { WaCardLayer, WaCardVariant, WaFestiveDecorStyle, Layer } from './types.js';
import {
  applyUniformRichStyleToPlainText,
  splitRichLines,
  hasInlineColorTags,
  stripInlineColorTags,
} from './rich-runs.js';

export const WA_DEFAULT_PHONES = '+';
export const WA_SANDWICH_DEFAULT_PHONES = '+';
/** 胶囊卡片默认文案：3 行结构 + 重点词高亮 */
export const WA_PILL_DEFAULT_TEXT =
  'Want to Grow Closer to God?\nJoin our [color=#8B3A0E]FREE[/color] WhatsApp Bible Study.\n📱 send "[color=#8B3A0E]BIBLE STUDY[/color]" on WhatsApp:';
/** 单卡上下文默认文案：保留经典 2 行结构 */
export const WA_SINGLE_DEFAULT_TEXT =
  'Want to Grow Closer to God? Join our FREE WhatsApp\nBible Study. 📱 send "BIBLE STUDY" on WhatsApp:';
/** 三明治通栏横幅默认文案：上下拆分 2 行结构 */
export const WA_SANDWICH_DEFAULT_TEXT =
  'Message us on WhatsApp at\nto join our <c #22c55e>FREE</c> online Bible study.';
/** 圣诞双段贺卡默认顶部提示语与底部通栏 CTA 文案 */
export const WA_FESTIVE_DEFAULT_EYEBROW = 'Message me on WhatsApp';
export const WA_FESTIVE_DEFAULT_TEXT =
  'Want to Grow Closer to God? Join our [color=#FFE066]FREE[/color] WhatsApp\nBible Study. 📱 send "[color=#FFE066]BIBLE STUDY[/color]" on WhatsApp:';
export const WA_DEFAULT_TEXT = WA_PILL_DEFAULT_TEXT;
export const WA_FONT_FAMILY = "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif";
export const WA_DEFAULT_SHADOW = '';
export const WA_CARD_SHADOW_PRESET = '0 10px 28px rgba(15, 23, 42, 0.28)';
export const WA_BASE_PHONE_SIZE = 50;

/** 双层胶囊主题预设（含完整配套文案色、重点词强调色与底卡配色 + 兼容旧工程主题 id） */
export interface WaPillThemePreset {
  id: string;
  label: string;
  color: string;
  phoneColor: string;
  cardBg: string;
  textColor: string;
  accentColor: string;
}

export const WA_PILL_THEMES: WaPillThemePreset[] = [
  {
    id: 'royal-blue',
    label: '极光宝蓝',
    color: '#0EA5E9',
    phoneColor: '#FFFFFF',
    cardBg: '#F0F9FF',
    textColor: '#0C4A6E',
    accentColor: '#0284C7',
  },
  {
    id: 'electric-cobalt',
    label: '亮钴宝蓝',
    color: '#2563EB',
    phoneColor: '#FFFFFF',
    cardBg: '#F8FAFF',
    textColor: '#0B25A8',
    accentColor: '#1D4ED8',
  },
  {
    id: 'sunset-flame',
    label: '炽焰橘金',
    color: '#FF5E1A',
    phoneColor: '#FFFFFF',
    cardBg: '#FFFBF5',
    textColor: '#7C2D12',
    accentColor: '#EA580C',
  },
  {
    id: 'amber-gold',
    label: '琥珀焦糖',
    color: '#E07A22',
    phoneColor: '#FFFFFF',
    cardBg: '#FFFDF7',
    textColor: '#431407',
    accentColor: '#B91C1C',
  },
  {
    id: 'vivid-coral',
    label: '鲜珊瑚红',
    color: '#EA4C2B',
    phoneColor: '#FFFFFF',
    cardBg: '#FFF7F5',
    textColor: '#7C2D12',
    accentColor: '#DC2626',
  },
  {
    id: 'crimson-red',
    label: '鲜艳正红',
    color: '#F43F5E',
    phoneColor: '#FFFFFF',
    cardBg: '#FFF5F6',
    textColor: '#881337',
    accentColor: '#E11D48',
  },
  {
    id: 'emerald-green',
    label: '翡翠青碧',
    color: '#10B981',
    phoneColor: '#FFFFFF',
    cardBg: '#ECFDF5',
    textColor: '#065F46',
    accentColor: '#059669',
  },
  {
    id: 'fresh-whatsapp',
    label: '鲜翠清透',
    color: '#22C55E',
    phoneColor: '#FFFFFF',
    cardBg: '#FFFFFF',
    textColor: '#0F172A',
    accentColor: '#059669',
  },
  {
    id: 'amethyst-purple',
    label: '电光紫粉',
    color: '#A855F7',
    phoneColor: '#FFFFFF',
    cardBg: '#FDF4FF',
    textColor: '#581C87',
    accentColor: '#DB2777',
  },
  {
    id: 'hot-pink',
    label: '玫瑰晚霞',
    color: '#EC4899',
    phoneColor: '#FFFFFF',
    cardBg: '#FFF5F7',
    textColor: '#881337',
    accentColor: '#E11D48',
  },
  {
    id: 'vivid-yellow-dark',
    label: '亮黄黑金',
    color: '#FACC15',
    phoneColor: '#09090B',
    cardBg: '#09090B',
    textColor: '#F8FAFC',
    accentColor: '#FACC15',
  },
  {
    id: 'champagne-gold',
    label: '香槟鎏金',
    color: '#F59E0B',
    phoneColor: '#FFFFFF',
    cardBg: '#FFFDF7',
    textColor: '#292524',
    accentColor: '#B45309',
  },
  {
    id: 'obsidian-gold',
    label: '曜石黑金',
    color: '#1E293B',
    phoneColor: '#FDE047',
    cardBg: '#0F172A',
    textColor: '#F8FAFC',
    accentColor: '#FACC15',
  },
  {
    id: 'burgundy-gold',
    label: '勃艮第金',
    color: '#BE123C',
    phoneColor: '#FDE047',
    cardBg: '#4C0519',
    textColor: '#FDF6E9',
    accentColor: '#FDE047',
  },
  {
    id: 'xmas-crimson-gold',
    label: '🎄 圣诞红金',
    color: '#B91C1C',
    phoneColor: '#FDE047',
    cardBg: '#7F111B',
    textColor: '#FFFFFF',
    accentColor: '#FDE047',
  },
  {
    id: 'xmas-pine-gold',
    label: '🎄 圣诞松绿金',
    color: '#0E4A33',
    phoneColor: '#FDE047',
    cardBg: '#083322',
    textColor: '#FFFFFF',
    accentColor: '#FDE047',
  },
  {
    id: 'xmas-snow-red',
    label: '❄️ 圣夜雪白红',
    color: '#B91C1C',
    phoneColor: '#FFFFFF',
    cardBg: '#FFFDF9',
    textColor: '#064E3B',
    accentColor: '#B91C1C',
  },
  {
    id: 'cyan-teal',
    label: '冰川天青',
    color: '#06B6D4',
    phoneColor: '#FFFFFF',
    cardBg: '#ECFEFF',
    textColor: '#155E75',
    accentColor: '#0284C7',
  },
  {
    id: 'minimal-white',
    label: '纯白雅黑',
    color: '#FFFFFF',
    phoneColor: '#0F172A',
    cardBg: '#FFFFFF',
    textColor: '#1E293B',
    accentColor: '#DC2626',
  },
  {
    id: 'white-royal',
    label: '纯白宝蓝',
    color: '#EFF6FF',
    phoneColor: '#1D4ED8',
    cardBg: '#FFFFFF',
    textColor: '#0B256E',
    accentColor: '#D97706',
  },
  {
    id: 'white-emerald',
    label: '纯白翠绿',
    color: '#ECFDF5',
    phoneColor: '#047857',
    cardBg: '#FFFFFF',
    textColor: '#064E3B',
    accentColor: '#059669',
  },
  {
    id: 'white-gold',
    label: '象牙暖金',
    color: '#FFFBEB',
    phoneColor: '#9A3412',
    cardBg: '#FFFFFF',
    textColor: '#292524',
    accentColor: '#B45309',
  },
  {
    id: 'slate-dark',
    label: '深海暗夜',
    color: '#0F172A',
    phoneColor: '#FFFFFF',
    cardBg: '#F8FAFC',
    textColor: '#0F172A',
    accentColor: '#2563EB',
  },
];

/** 单卡底色预设（底色 / 文案色 / 号码色 / 重点词强调色） */
export const WA_CARD_THEMES: Array<{ label: string; bg: string; fg: string; phone: string; accent?: string }> = [
  { label: '藏青金号', bg: '#082142', fg: '#FFFFFF', phone: '#FACC15' },
  { label: '极简纯白', bg: '#FFFFFF', fg: '#334155', phone: '#0f172a', accent: '#C2410C' },
  { label: '纯白宝蓝', bg: '#FFFFFF', fg: '#0B256E', phone: '#1D4ED8', accent: '#D97706' },
  { label: '象牙暖金', bg: '#FFFDF7', fg: '#292524', phone: '#9A3412', accent: '#B45309' },
  { label: '深海暗夜', bg: '#0F172A', fg: '#E2E8F0', phone: '#4ADE80', accent: '#FACC15' },
  { label: '商务翠绿', bg: '#065F46', fg: '#ECFDF5', phone: '#FFFFFF', accent: '#FDE047' },
  { label: '现代宝蓝', bg: '#1E3A8A', fg: '#EFF6FF', phone: '#FDE047', accent: '#FDE047' },
  { label: '柔和米白', bg: '#F8FAFC', fg: '#334155', phone: '#1D4ED8', accent: '#B45309' },
  { label: '琥珀暖棕', bg: '#92400E', fg: '#FFFBEB', phone: '#FEF08A', accent: '#FEF08A' },
  { label: '珊瑚砖红', bg: '#991B1B', fg: '#FEF2F2', phone: '#FEF08A', accent: '#FEF08A' },
  { label: '岩灰暗调', bg: '#1E293B', fg: '#CBD5E1', phone: '#38BDF8', accent: '#38BDF8' },
];

/** 圣诞/节日双段贺卡主题预设（上层雪白霜花号码区 + 下层饱满色块 CTA 横幅 + 圣诞角饰） */
export interface WaFestiveThemePreset {
  id: string;
  label: string;
  /** 上层号码卡渐变底色 */
  topBg: string;
  /** 外框描边色 */
  borderColor: string;
  /** 顶部小提示语颜色 */
  eyebrowColor: string;
  /** 号码文字颜色 */
  phoneColor: string;
  /** 图标与号码之间的竖分割线颜色 */
  dividerColor: string;
  /** 底部横幅纯色（供色盘显示） */
  bannerColor: string;
  /** 底部横幅渐变 CSS */
  bannerBgCss: string;
  /** 底部横幅正文色 */
  textColor: string;
  /** 底部横幅重点词高亮色 */
  accentColor: string;
  /** 卡片内雪花装饰色 */
  snowColor: string;
  /** 默认圣诞角饰风格 */
  defaultDecor: WaFestiveDecorStyle;
}

export const WA_FESTIVE_THEMES: WaFestiveThemePreset[] = [
  {
    id: 'xmas-frost-blue',
    label: '❄️ 冰雪宝蓝（经典）',
    topBg: 'linear-gradient(180deg, #FFFFFF 0%, #F4F9FF 72%, #E8F2FF 100%)',
    borderColor: '#1565C0',
    eyebrowColor: '#10347A',
    phoneColor: '#0A1E6E',
    dividerColor: 'rgba(21, 101, 192, 0.55)',
    bannerColor: '#0D4EA6',
    bannerBgCss: 'linear-gradient(180deg, #1665D8 0%, #0D4EA6 55%, #083882 100%)',
    textColor: '#FFFFFF',
    accentColor: '#FFE066',
    snowColor: '#93C5FD',
    defaultDecor: 'xmas-classic',
  },
  {
    id: 'xmas-crimson-red',
    label: '🎅 圣诞喜庆正红',
    topBg: 'linear-gradient(180deg, #FFFFFF 0%, #FFF7F7 72%, #FEEAEA 100%)',
    borderColor: '#B91C1C',
    eyebrowColor: '#991B1B',
    phoneColor: '#7F1D1D',
    dividerColor: 'rgba(185, 28, 28, 0.50)',
    bannerColor: '#B91C1C',
    bannerBgCss: 'linear-gradient(180deg, #DC2626 0%, #B91C1C 55%, #881313 100%)',
    textColor: '#FFFFFF',
    accentColor: '#FDE047',
    snowColor: '#FCA5A5',
    defaultDecor: 'xmas-gold-bow',
  },
  {
    id: 'xmas-pine-green',
    label: '🎄 圣诞松林翠绿',
    topBg: 'linear-gradient(180deg, #FFFFFF 0%, #F2FBF6 72%, #E3F6EC 100%)',
    borderColor: '#0F6A43',
    eyebrowColor: '#065F46',
    phoneColor: '#064E3B',
    dividerColor: 'rgba(15, 106, 67, 0.50)',
    bannerColor: '#0F6A43',
    bannerBgCss: 'linear-gradient(180deg, #158052 0%, #0F6A43 55%, #07472C 100%)',
    textColor: '#FFFFFF',
    accentColor: '#FDE047',
    snowColor: '#86EFAC',
    defaultDecor: 'xmas-classic',
  },
  {
    id: 'xmas-holy-gold',
    label: '✨ 平安夜深蓝鎏金',
    topBg: 'linear-gradient(180deg, #FFFDF8 0%, #F7F4EA 72%, #EFE8D4 100%)',
    borderColor: '#D4A024',
    eyebrowColor: '#1E3A8A',
    phoneColor: '#0B1F65',
    dividerColor: 'rgba(180, 130, 24, 0.55)',
    bannerColor: '#0F275C',
    bannerBgCss: 'linear-gradient(180deg, #193A7D 0%, #0F275C 55%, #071638 100%)',
    textColor: '#FFFDF5',
    accentColor: '#FDE047',
    snowColor: '#EAB308',
    defaultDecor: 'xmas-gold-bow',
  },
  {
    id: 'xmas-warm-gold',
    label: '🎁 圣诞暖金焦糖',
    topBg: 'linear-gradient(180deg, #FFFFFF 0%, #FFFBF2 72%, #FEF3D9 100%)',
    borderColor: '#B45309',
    eyebrowColor: '#92400E',
    phoneColor: '#451A03',
    dividerColor: 'rgba(180, 83, 9, 0.50)',
    bannerColor: '#B45309',
    bannerBgCss: 'linear-gradient(180deg, #D97706 0%, #B45309 55%, #78350F 100%)',
    textColor: '#FFFFFF',
    accentColor: '#FEF08A',
    snowColor: '#FCD34D',
    defaultDecor: 'xmas-classic',
  },
];

export function resolveWaFestiveTheme(themeId?: string): WaFestiveThemePreset {
  return WA_FESTIVE_THEMES.find((t) => t.id === themeId) || WA_FESTIVE_THEMES[0];
}

/** 一键套用圣诞双段贺卡主题（同步上卡雪白底、外框、号码色、底栏色、重点词高亮与推荐角饰） */
export function buildWaFestiveThemePatch(
  layer: WaCardLayer,
  themeId: string
): Partial<WaCardLayer> {
  const theme = resolveWaFestiveTheme(themeId);
  const rawText = layer.defaultText ?? WA_FESTIVE_DEFAULT_TEXT;
  const hasColorTag = /\[(?:color|c)=|<c\s+/i.test(rawText);
  return {
    variant: 'festive-banner',
    pillTheme: theme.id,
    pillColor: undefined,
    cardBg: '#FFFFFF',
    cardBorderColor: theme.borderColor,
    cardBorderWidth: 4,
    bannerBg: undefined,
    phoneColor: theme.phoneColor,
    textColor: theme.textColor,
    festiveDecor: theme.defaultDecor,
    eyebrowText: layer.eyebrowText !== undefined ? layer.eyebrowText : WA_FESTIVE_DEFAULT_EYEBROW,
    ...(hasInlineColorTags(layer.phones) ? { phones: stripInlineColorTags(layer.phones) } : {}),
    defaultText: hasColorTag
      ? recolorWaBodyHighlights(rawText, theme.accentColor)
      : isBuiltinWaDefaultText(rawText)
      ? recolorWaBodyHighlights(WA_FESTIVE_DEFAULT_TEXT, theme.accentColor)
      : rawText,
  };
}

function normalizePlainWaText(raw: string | undefined): string {
  return (raw || '')
    .replace(/\[\/?(?:color|c|bg|mark|size|b|i|u|s)(?:=[^\]]+)?\]/gi, '')
    .replace(/<\/?c(?:\s+[^>]+)?>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const BUILTIN_PLAIN_WA_TEXTS = new Set<string>([
  normalizePlainWaText(WA_PILL_DEFAULT_TEXT),
  normalizePlainWaText(WA_SINGLE_DEFAULT_TEXT),
  normalizePlainWaText(WA_SANDWICH_DEFAULT_TEXT),
  normalizePlainWaText(WA_FESTIVE_DEFAULT_TEXT),
]);

/** 判断文案是否属于系统内置默认文案（忽略富文本颜色标签与换行差异，自定义文案返回 false） */
export function isBuiltinWaDefaultText(text: string | undefined): boolean {
  if (!text || !text.trim()) return false;
  return BUILTIN_PLAIN_WA_TEXTS.has(normalizePlainWaText(text));
}

/** 按版式返回对应的默认文案：胶囊 3 行、单卡上下文 2 行、三明治 2 行、圣诞贺卡 2 行 */
export function getWaDefaultTextForVariant(variant?: WaCardVariant): string {
  if (variant === 'dual-pill' || !variant) return WA_PILL_DEFAULT_TEXT;
  if (variant === 'sandwich') return WA_SANDWICH_DEFAULT_TEXT;
  if (variant === 'festive-banner') return WA_FESTIVE_DEFAULT_TEXT;
  return WA_SINGLE_DEFAULT_TEXT;
}

/** 将文案中的重点高亮标签（[color=#...] / <c #...>）联动替换为当前主题强调色 */
export function recolorWaBodyHighlights(text: string | undefined, accentColor: string): string {
  const src = text ?? WA_PILL_DEFAULT_TEXT;
  if (!src) return src;
  return src
    .replace(/\[color=#[0-9a-fA-F]{3,8}\]/g, `[color=${accentColor}]`)
    .replace(/<c\s+#[0-9a-fA-F]{3,8}>/g, `<c ${accentColor}>`);
}

/** 一键套用双层胶囊完整主题（同步胶囊色、号码色、底座色、正文色与关键词强调色） */
export function buildWaPillThemePatch(layer: WaCardLayer, themeId: string): Partial<WaCardLayer> {
  const theme = WA_PILL_THEMES.find((t) => t.id === themeId) || WA_PILL_THEMES[0];
  return {
    pillTheme: theme.id,
    pillColor: undefined,
    phoneColor: theme.phoneColor,
    cardBg: theme.cardBg,
    textColor: theme.textColor,
    cardBorderColor: undefined,
    ...(hasInlineColorTags(layer.phones) ? { phones: stripInlineColorTags(layer.phones) } : {}),
    defaultText: recolorWaBodyHighlights(layer.defaultText ?? WA_PILL_DEFAULT_TEXT, theme.accentColor),
  };
}

/** 一键套用单卡完整主题（同步底色、文案色、号码色；若文案含色标则联动重着色，纯 2 行保持简洁） */
export function buildWaCardThemePatch(
  layer: WaCardLayer,
  theme: (typeof WA_CARD_THEMES)[number]
): Partial<WaCardLayer> {
  const accentColor = theme.accent || theme.phone;
  const rawText = layer.defaultText ?? getWaDefaultTextForVariant(layer.variant);
  const hasColorTag = /\[(?:color|c)=|<c\s+/i.test(rawText);
  return {
    boxEnabled: true,
    bgGradient: null,
    cardBg: theme.bg,
    textColor: theme.fg,
    phoneColor: theme.phone,
    ...(hasInlineColorTags(layer.phones) ? { phones: stripInlineColorTags(layer.phones) } : {}),
    defaultText: hasColorTag ? recolorWaBodyHighlights(rawText, accentColor) : rawText,
  };
}

export const WA_VARIANT_LABELS: Record<WaCardVariant, string> = {
  'dual-pill': '胶囊徽章',
  'phones-first': '单卡·上号',
  'text-first': '单卡·上文',
  'sandwich': '通栏·双号三明治',
  'festive-banner': '圣诞双段贺卡',
  'free': '自由定制',
};

export function isWaCardLayer(l: unknown): l is WaCardLayer {
  return Boolean(l && typeof l === 'object' && (l as any).type === 'waCard');
}

/** 默认邀约卡：清爽现代胶囊徽章 + 自适应内容 */
export function makeWaCardLayer(id: string, overrides: Partial<WaCardLayer> = {}): WaCardLayer {
  const resolvedVariant: WaCardVariant = overrides.variant ?? 'dual-pill';
  return {
    id,
    type: 'waCard',
    name: 'WhatsApp 邀约卡',
    enabled: true,
    x: 100,
    y: 848,
    w: 880,
    h: 224,
    opacity: 1,
    start: 15,
    end: null,
    fadeIn: 0.3,
    fadeOut: 0,
    anchor: 'split',
    anchorBias: 'center',
    slot: 'invite',
    fixedText: false,
    defaultText: overrides.defaultText ?? getWaDefaultTextForVariant(resolvedVariant),
    phones: WA_DEFAULT_PHONES,
    variant: resolvedVariant,
    sizing: 'auto',
    minFontSize: 16,
    fontFamily: WA_FONT_FAMILY,
    phoneSize: WA_BASE_PHONE_SIZE,
    phoneWeight: 900,
    phoneColor: '#FFFFFF',
    phoneLetterSpacing: 0.5,
    phoneLineGap: 2,
    iconStyle: 'whatsapp-classic',
    iconSize: 0,
    iconGap: 16,
    showDivider: false,
    showChevrons: false,
    textSize: 29,
    textWeight: 800,
    textColor: '#0B1F65',
    textLineHeight: 1.28,
    pillTheme: 'emerald-green',
    cardBg: '#FFFFFF',
    cardBorderWidth: 3,
    cardRadius: 28,
    cardShadow: WA_DEFAULT_SHADOW,
    padX: 32,
    padY: 18,
    sectionGap: 10,
    ...overrides,
  };
}

/**
 * 切换版式：保留号码、文案、位置、时间、字体与用户装饰开关，套用该版式的推荐配色与间距。
 */
export function buildWaVariantPatch(
  layer: WaCardLayer,
  variant: WaCardVariant,
  canvasWidth = 1080
): Partial<WaCardLayer> {
  const cw = Math.max(720, Math.round(canvasWidth));
  if (variant === 'free') {
    const inferredOrder: NonNullable<WaCardLayer['freeOrder']> =
      layer.freeOrder ||
      (layer.variant === 'sandwich'
        ? 'sandwich'
        : layer.variant === 'text-first'
        ? 'text-top'
        : 'phones-top');
    const bg = layer.cardBg || '#FFFFFF';
    const fromPill = layer.variant === 'dual-pill';
    return {
      variant: 'free',
      freeOrder: inferredOrder,
      contentAlign: layer.contentAlign || 'center',
      cardBg: fromPill ? '#FFFFFF' : bg,
      textColor: fromPill ? '#1E293B' : layer.textColor,
      phoneColor: fromPill ? '#0F172A' : layer.phoneColor,
      cardBorderColor: fromPill ? 'rgba(15, 23, 42, 0.10)' : layer.cardBorderColor,
      cardBorderWidth: fromPill ? 1 : layer.cardBorderWidth,
      boxEnabled: layer.boxEnabled ?? true,
      bgOpacity: layer.bgOpacity ?? 1,
    };
  }
  if (variant === 'dual-pill') {
    const themeId = layer.pillTheme || 'royal-blue';
    const nextLayer = isBuiltinWaDefaultText(layer.defaultText)
      ? { ...layer, defaultText: WA_PILL_DEFAULT_TEXT }
      : layer;
    const themePatch = buildWaPillThemePatch(nextLayer, themeId);
    const fullWidthReset =
      layer.sizing === 'fullWidth'
        ? { sizing: 'auto' as const, w: 880, x: Math.round((cw - 880) / 2) }
        : {};
    const phonesRestore =
      layer.phones === WA_SANDWICH_DEFAULT_PHONES ||
      layer.phones === '+00 000000000\n+00 1111111111' ||
      layer.phones === '+00 0000 000 000\n+00 1111 111 111'
        ? { phones: WA_DEFAULT_PHONES }
        : {};
    return {
      variant,
      phoneWeight: 900,
      phoneLineGap: 2,
      phoneLayout: 'vertical',
      iconStyle: layer.iconStyle === 'none' && layer.variant === 'sandwich' ? 'whatsapp-classic' : layer.iconStyle,
      iconGap: 16,
      textWeight: 800,
      textLineHeight: 1.28,
      cardBorderWidth: 3,
      cardRadius: 28,
      cardShadow: WA_DEFAULT_SHADOW,
      showDivider: Boolean(layer.showDivider),
      showChevrons: Boolean(layer.showChevrons),
      ...fullWidthReset,
      ...phonesRestore,
      ...themePatch,
    };
  }
  if (variant === 'festive-banner') {
    const themeId = WA_FESTIVE_THEMES.some((t) => t.id === layer.pillTheme)
      ? layer.pillTheme!
      : 'xmas-frost-blue';
    const nextLayer = isBuiltinWaDefaultText(layer.defaultText)
      ? { ...layer, defaultText: WA_FESTIVE_DEFAULT_TEXT }
      : layer;
    const themePatch = buildWaFestiveThemePatch(nextLayer, themeId);
    const fullWidthReset =
      layer.sizing === 'fullWidth'
        ? { sizing: 'auto' as const, w: 920, x: Math.round((cw - 920) / 2) }
        : {};
    return {
      variant: 'festive-banner',
      boxEnabled: true,
      bgGradient: null,
      bgOpacity: 1,
      phoneSize: Math.max(44, Math.min(62, layer.phoneSize || 54)),
      phoneWeight: 900,
      phoneLineGap: 2,
      phoneLayout: 'vertical',
      iconStyle: layer.iconStyle === 'none' ? 'whatsapp-classic' : layer.iconStyle,
      iconGap: 18,
      showDivider: true,
      showChevrons: false,
      textSize: Math.max(24, Math.min(34, layer.textSize || 29)),
      textWeight: 800,
      textLineHeight: 1.28,
      cardRadius: 24,
      cardShadow: WA_CARD_SHADOW_PRESET,
      padX: 30,
      padY: 16,
      sectionGap: 0,
      ...fullWidthReset,
      ...themePatch,
    };
  }
  if (variant === 'sandwich') {
    return {
      variant: 'sandwich',
      sizing: 'fullWidth',
      w: cw,
      x: 0,
      cardRadius: 0,
      cardBg: '#082142',
      textColor: '#FFFFFF',
      phoneColor: '#FACC15',
      phoneLayout: 'horizontal',
      phoneInlineGap: 32,
      iconStyle: 'none',
      sectionGap: 8,
      padY: 18,
      padX: 24,
      defaultText: isBuiltinWaDefaultText(layer.defaultText)
        ? WA_SANDWICH_DEFAULT_TEXT
        : layer.defaultText,
      phones:
        layer.phones === WA_DEFAULT_PHONES
          ? WA_SANDWICH_DEFAULT_PHONES
          : layer.phones,
      showDivider: false,
      showChevrons: false,
    };
  }
  const fromPill = layer.variant === 'dual-pill';
  const fromSandwich = layer.variant === 'sandwich';
  const fullWidthReset =
    layer.sizing === 'fullWidth'
      ? { sizing: 'auto' as const, w: 880, x: Math.round((cw - 880) / 2) }
      : {};
  const bg = fromPill ? '#FFFFFF' : layer.cardBg || '#FFFFFF';
  const isLight = isLightColor(bg);
  return {
    variant,
    ...fullWidthReset,
    cardBg: bg,
    cardBorderColor: fromPill ? 'rgba(15, 23, 42, 0.08)' : layer.cardBorderColor,
    cardBorderWidth: fromPill ? 1 : layer.cardBorderWidth,
    cardShadow: fromPill ? WA_DEFAULT_SHADOW : layer.cardShadow,
    textColor: fromPill ? (isLight ? '#334155' : '#E2E8F0') : layer.textColor,
    phoneColor: fromPill ? (isLight ? '#0F172A' : '#4ADE80') : layer.phoneColor,
    phoneLayout: fromSandwich ? 'vertical' : layer.phoneLayout,
    iconStyle: fromSandwich && layer.iconStyle === 'none' ? 'whatsapp-classic' : layer.iconStyle,
    defaultText: isBuiltinWaDefaultText(layer.defaultText)
      ? WA_SINGLE_DEFAULT_TEXT
      : layer.defaultText,
    textLineHeight: 1.28,
    phoneLineGap: 6,
    iconGap: 14,
    sectionGap: 10,
    showDivider: Boolean(layer.showDivider),
    showChevrons: Boolean(layer.showChevrons),
  };
}

export function isLightColor(color: string): boolean {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((color || '').trim());
  if (!m) return true;
  const hex = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

/** 判断邀约卡底板（渐变或纯色）是否为浅色基调，用于分隔线与浅深文案自适应 */
export function isWaBackdropLight(layer: Pick<WaCardLayer, 'cardBg' | 'bgGradient'>): boolean {
  if (layer.bgGradient?.colors?.length) {
    return isLightColor(layer.bgGradient.colors[0]);
  }
  return isLightColor(layer.cardBg || '#FFFFFF');
}

/** 号码行识别：+1 555 010 0100 / 0044... / (555) 123-4567 */
export const WA_PHONE_LINE_RE = /^\s*(?:\+|00)?\s*\(?\d[\d\s\-().]{5,}\d\s*$/;

function stripTags(raw: string): string {
  return (raw || '')
    .replace(/\[\/?(?:color|c|bg|mark|size|b|i|u|s)(?:=[^\]]+)?\]/gi, '')
    .replace(/<\/?c(?:\s+[^>]+)?>/gi, '');
}

function splitLines(raw: string): string[] {
  return splitRichLines(raw);
}

/**
 * 解析邀约卡最终显示内容：
 * - 默认：号码 = layer.phones；文案 = layer.defaultText
 * - 表格覆盖（未固定时）：号码行替换号码，其余行替换文案；只填号码则保留默认文案，只填文案则保留默认号码
 */
export function resolveWaContent(layer: Pick<WaCardLayer, 'phones' | 'defaultText' | 'fixedText'>, rawText?: string): {
  phones: string[];
  body: string;
} {
  const basePhones = splitLines(layer.phones);
  const baseBody = (layer.defaultText || '').trim();
  const fallbackPhones = basePhones.length > 0 ? basePhones : splitLines(WA_DEFAULT_PHONES);

  if (layer.fixedText || !rawText || rawText.trim() === '' || rawText.trim() === baseBody) {
    return { phones: fallbackPhones, body: baseBody };
  }
  const lines = splitRichLines(rawText);
  const rawPhoneLines = lines.filter((l) => WA_PHONE_LINE_RE.test(stripTags(l).trim())).map((l) => l.trim());
  const phoneLines = rawPhoneLines.map((l) =>
    hasInlineColorTags(l) ? l : applyUniformRichStyleToPlainText(layer.phones, l)
  );
  const bodyLines = lines.filter((l) => !WA_PHONE_LINE_RE.test(stripTags(l).trim()));
  const rawBody = bodyLines.join('\n').trim();
  const body = rawBody
    ? hasInlineColorTags(rawBody)
      ? rawBody
      : applyUniformRichStyleToPlainText(layer.defaultText, rawBody)
    : '';
  return {
    phones: phoneLines.length > 0 ? phoneLines : fallbackPhones,
    body: body || baseBody,
  };
}

/**
 * 三明治版式文字拆分：第一行作为上方引导语，第二行及后续行作为下方说明/促进行动文案。
 * 若只有一行，则只显示在上方。跨行富文本标签会在拆分后自动各自闭合保留样式。
 */
export function splitSandwichText(body: string): { topText: string; bottomText: string } {
  if (!body) return { topText: '', bottomText: '' };
  const lines = splitRichLines(body);
  if (lines.length <= 1) {
    return { topText: lines[0] || '', bottomText: '' };
  }
  return {
    topText: lines[0],
    bottomText: lines.slice(1).join('\n'),
  };
}

/** 邀约卡当前整体缩放百分比（确定性：以默认号码字号 50px = 100% 为基准，切换图层不跳变） */
export function getWaScalePct(layer: Pick<WaCardLayer, 'phoneSize'>): number {
  return Math.max(20, Math.round(((layer.phoneSize || WA_BASE_PHONE_SIZE) / WA_BASE_PHONE_SIZE) * 100));
}

/** 等比缩放邀约卡内容（字号、图标、间距、圆角、内边距），中心不变由调用方处理 */
export function buildWaScalePatch(layer: WaCardLayer, factor: number): Partial<WaCardLayer> {
  const f = Math.max(0.1, Math.min(10, factor));
  const s = (v: number | undefined, min: number) => Math.max(min, Math.round((v ?? 0) * f));
  return {
    phoneSize: s(layer.phoneSize, 12),
    textSize: s(layer.textSize, 10),
    iconSize: layer.iconSize > 0 ? s(layer.iconSize, 16) : 0,
    iconGap: s(layer.iconGap, 2),
    phoneLineGap: s(layer.phoneLineGap, 0),
    sectionGap: s(layer.sectionGap, 0),
    padX: s(layer.padX, 0),
    padY: s(layer.padY, 0),
    cardRadius: s(layer.cardRadius, 0),
    minFontSize: Math.min(s(layer.minFontSize, 8), Math.max(8, s(layer.phoneSize, 12) - 2)),
  };
}

/** 一键左右通栏满宽平铺：贴满屏幕左右两端边界（1080 满宽），无缝通栏横幅 */
export function buildWaFullWidthPatch(layer: WaCardLayer, canvasWidth = 1080): Partial<WaCardLayer> {
  const cw = Math.max(720, Math.round(canvasWidth));
  const convertingFromPill = layer.variant === 'dual-pill';
  return {
    sizing: 'fullWidth',
    w: cw,
    x: 0,
    cardRadius: 0,
    // 胶囊双层圆形徽章无法平铺到边界，若当前为胶囊则智能切换为单卡（上文下号，使用 2 行单卡文案）
    variant: convertingFromPill ? 'text-first' : layer.variant,
    ...(convertingFromPill && isBuiltinWaDefaultText(layer.defaultText)
      ? { defaultText: WA_SINGLE_DEFAULT_TEXT }
      : {}),
  };
}

/** 按确定性目标百分比（50px = 100%）等比缩放邀约卡 */
export function buildWaAbsoluteScalePatch(
  layer: WaCardLayer,
  targetPct: number,
  canvasWidth = 1080
): Partial<WaCardLayer> {
  const cw = Math.max(720, Math.round(canvasWidth));
  const clampedPct = Math.max(25, Math.min(400, targetPct));
  const curSize = Math.max(12, layer.phoneSize || WA_BASE_PHONE_SIZE);
  const targetSize = Math.max(12, Math.round((WA_BASE_PHONE_SIZE * clampedPct) / 100));
  const factor = targetSize / curSize;
  const patch = buildWaScalePatch(layer, factor);
  patch.phoneSize = targetSize;
  if (layer.sizing === 'fixed') {
    const nw = Math.max(160, Math.min(cw, Math.round((layer.w || 880) * factor)));
    patch.w = nw;
    patch.x = Math.round((layer.x || 0) + (layer.w || 880) / 2 - nw / 2);
  } else if (layer.sizing === 'fullWidth') {
    patch.w = cw;
    patch.x = 0;
  }
  return patch;
}

/** 卡片系统默认尺寸重置（保留版式、配色、内容） */
export function buildWaResetStylePatch(): Partial<WaCardLayer> {
  return {
    phoneSize: WA_BASE_PHONE_SIZE,
    textSize: 29,
    iconSize: 0,
    iconGap: 16,
    phoneLineGap: 2,
    sectionGap: 10,
    padX: 32,
    padY: 18,
    cardRadius: 28,
    minFontSize: 16,
    sizing: 'auto',
  };
}

/* ─────────────────────────────────────────────────────────────
 * 旧数据迁移：旧版把邀约卡存成「文字卡 + whatsappCard / cardVariant」，
 * 读取工程 / 模板时自动转换为独立的 waCard 图层。
 * ───────────────────────────────────────────────────────────── */
export function isLegacyWaTextLayer(l: any): boolean {
  return Boolean(
    l &&
      l.type === 'textCard' &&
      (l.whatsappCard?.enabled || (l.cardVariant && l.cardVariant !== 'standard'))
  );
}

export function migrateLegacyWaLayer<T extends Layer | any>(l: T): T | WaCardLayer {
  const o: any = l;
  if (o && typeof o === 'object' && o.type === 'waCard') {
    const variant: WaCardVariant = o.variant || 'dual-pill';
    const patch: Partial<WaCardLayer> = {};
    let dirty = false;

    if (variant === 'dual-pill') {
      const theme = WA_PILL_THEMES.find((t) => t.id === o.pillTheme) || WA_PILL_THEMES[0];
      const lineCount = splitLines(o.defaultText || '').length;
      if (isBuiltinWaDefaultText(o.defaultText) && lineCount < 3) {
        patch.defaultText = recolorWaBodyHighlights(WA_PILL_DEFAULT_TEXT, theme.accentColor);
        dirty = true;
      }
      const isOldCapsuleStyle =
        (o.cardRadius === 16 && o.cardBorderWidth === 1) ||
        (o.phoneSize === 64 && o.textWeight === 600);
      if (isOldCapsuleStyle) {
        Object.assign(patch, {
          phoneSize: 50,
          phoneWeight: 900,
          textSize: 29,
          textWeight: 800,
          cardRadius: 28,
          cardBorderWidth: 3,
          cardBg: theme.cardBg,
          textColor: theme.textColor,
          padX: 32,
          padY: 18,
        });
        dirty = true;
      }
    } else if (variant === 'phones-first' || variant === 'text-first') {
      const lineCount = splitLines(o.defaultText || '').length;
      if (isBuiltinWaDefaultText(o.defaultText) && lineCount >= 3) {
        patch.defaultText = WA_SINGLE_DEFAULT_TEXT;
        dirty = true;
      }
    }

    return dirty ? ({ ...o, ...patch } as WaCardLayer) : l;
  }

  if (!isLegacyWaTextLayer(o)) return l;
  const wc = o.whatsappCard || {};
  const font = o.font || {};
  const isPill = o.cardVariant === 'royal-dual-pill';
  const variant: WaCardVariant = isPill ? 'dual-pill' : wc.layoutOrder === 'phones-first' ? 'phones-first' : 'text-first';
  const theme = WA_PILL_THEMES.find((t) => t.id === wc.pillTheme) || WA_PILL_THEMES[0];
  const baseSize =
    typeof wc.phoneFontSize === 'number' && wc.phoneFontSize > 0
      ? wc.phoneFontSize
      : Math.round((font.size || 36) * ((wc.phoneScale ?? 100) / 100));
  const shadow =
    Array.isArray(o.boxShadows) && o.boxShadows.length > 0
      ? o.boxShadows.map((s: any) => `${s.x || 0}px ${s.y || 0}px ${s.blur || 0}px ${s.color}`).join(', ')
      : o.shadow && o.shadow.blur > 0
      ? `${o.shadow.x || 0}px ${o.shadow.y || 0}px ${o.shadow.blur}px ${o.shadow.color}`
      : undefined;

  const cleanedText = stripPhoneLines(o.defaultText || '');
  const resolvedDefaultText = isBuiltinWaDefaultText(cleanedText)
    ? isPill
      ? recolorWaBodyHighlights(WA_PILL_DEFAULT_TEXT, theme.accentColor)
      : getWaDefaultTextForVariant(variant)
    : cleanedText;

  const migrated = makeWaCardLayer(o.id, {
    name: o.name || 'WhatsApp 邀约卡',
    enabled: o.enabled !== false,
    x: o.x,
    y: o.y,
    w: o.w,
    h: o.h,
    opacity: o.opacity ?? 1,
    start: o.start ?? 0,
    end: o.end ?? null,
    fadeIn: o.fadeIn ?? 0,
    fadeOut: o.fadeOut ?? 0,
    anchor: o.anchor,
    anchorOffsetY: o.anchorOffsetY,
    anchorBias: o.anchorBias,
    groupId: o.groupId,
    groupName: o.groupName,
    rotation: o.rotation,
    locked: o.locked,
    slot: o.slot || 'invite',
    fixedText: Boolean(o.fixedText),
    defaultText: resolvedDefaultText,
    phones: (wc.phones || '').trim() || extractPhoneLines(o.defaultText || '') || WA_DEFAULT_PHONES,
    variant,
    sizing: 'auto',
    minFontSize: font.minSize || 16,
    fontFamily: font.family || WA_FONT_FAMILY,
    phoneSize: Math.max(12, isPill && baseSize === 64 ? 50 : baseSize || 50),
    phoneWeight: wc.phoneWeight || 900,
    phoneColor: wc.phoneColor || (isPill ? theme.phoneColor : font.color || '#FFFFFF'),
    phoneLetterSpacing: wc.phoneLetterSpacing ?? (isPill ? 0.6 : 0),
    phoneLineGap: isPill ? 2 : 6,
    iconStyle: wc.iconStyle || 'whatsapp-classic',
    customIconSrc: wc.customIconSrc,
    iconSize: wc.iconSize || 0,
    iconGap: wc.iconGap ?? (isPill ? 15 : 16),
    showDivider: wc.showDivider !== false,
    showChevrons: isPill ? wc.showChevrons !== false : Boolean(wc.showChevrons),
    textSize: font.size || 29,
    textWeight: font.weight || (isPill ? 800 : 800),
    textColor: font.color || (isPill ? theme.textColor : '#1F2937'),
    textLineHeight: font.lineHeight || (isPill ? 1.28 : 1.2),
    pillTheme: wc.pillTheme || 'royal-blue',
    pillColor: wc.pillColor,
    cardBg: isPill ? theme.cardBg : o.bgColor || '#FFFFFF',
    cardBorderWidth: isPill ? 3 : o.stroke?.width || 0,
    cardBorderColor: isPill ? undefined : o.stroke?.width ? o.stroke.color : undefined,
    cardRadius: isPill ? 28 : o.radius ?? 18,
    cardShadow: isPill ? undefined : shadow,
    padX: isPill ? 32 : o.padLeft ?? o.paddingX ?? 28,
    padY: isPill ? 18 : o.padTop ?? o.paddingY ?? 16,
    sectionGap: typeof wc.phoneGap === 'number' && !isPill ? Math.max(4, wc.phoneGap) : 8,
  });
  return migrated;
}

function extractPhoneLines(text: string): string {
  return splitLines(text)
    .filter((l) => WA_PHONE_LINE_RE.test(stripTags(l)))
    .join('\n');
}

function stripPhoneLines(text: string): string {
  return splitRichLines(text)
    .filter((l) => !WA_PHONE_LINE_RE.test(stripTags(l).trim()))
    .join('\n')
    .trim();
}

export function migrateLayers<T>(layers: T[] | undefined | null): T[] | undefined {
  if (!Array.isArray(layers)) return layers ?? undefined;
  return layers.map((raw) => {
    const l: any = migrateLegacyWaLayer(raw as any);
    if (l && typeof l === 'object' && (l.type === 'sticker' || l.type === 'media')) {
      let src = typeof l.src === 'string' ? l.src.trim() : '';
      if (!src && typeof l.stickerId === 'string' && l.stickerId.trim()) {
        src = `public/stickers/${l.stickerId.trim()}.png`;
      } else if (src.startsWith('/stickers/')) {
        src = `public${src}`;
      }
      const { stickerId: _removedStickerId, ...rest } = l;
      return {
        ...rest,
        type: 'media',
        src,
        fit: rest.fit || 'contain',
        blendMode: rest.blendMode || 'source-over',
      } as T;
    }
    return l as T;
  });
}
