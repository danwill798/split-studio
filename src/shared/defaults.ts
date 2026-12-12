import { nanoid } from 'nanoid';
import {
  Project,
  ProjectDefaults,
  Preset,
  PresetStyleGroupId,
  PresetStyleGroupMeta,
  Row,
  MediaLayer,
} from './types.js';
import { makeTextLayer } from './text-layer.js';
import {
  makeWaCardLayer,
  recolorWaBodyHighlights,
  WA_PILL_DEFAULT_TEXT,
  WA_SINGLE_DEFAULT_TEXT,
  WA_DEFAULT_PHONES,
  WA_DEFAULT_SHADOW,
  WA_PILL_THEMES,
} from './wa-card.js';

/** 官方预设库 5 大克制实用风格系列（去花哨渐变、去全员胶囊，二级树形分类唯一数据源） */
export const BUILTIN_STYLE_GROUPS: PresetStyleGroupMeta[] = [
  {
    id: 'solid-border',
    label: '经典纯色与三明治',
    shortLabel: '纯色三明治',
    icon: '🎨',
    accent: '#38bdf8',
    description: '高对比纯色封面，搭配三明治通栏、单卡与精致立体胶囊',
  },
  {
    id: 'viral-nobox',
    label: '无框大字与柔光羽化',
    shortLabel: '无框羽化',
    icon: '🎬',
    accent: '#f87171',
    description: '暗幕柔光羽化、白雾双向羽化与无框大字，搭配简洁单卡',
  },
  {
    id: 'editorial-luxury',
    label: '书卷衬线与黑金',
    shortLabel: '书卷黑金',
    icon: '📖',
    accent: '#fbbf24',
    description: '暖羊皮纸、奶油象牙、勃艮第酒红与沉稳黑金衬线排版',
  },
  {
    id: 'glass-clean',
    label: '清透白卡与轻磨砂',
    shortLabel: '清透白卡',
    icon: '🧊',
    accent: '#7dd3fc',
    description: '极简纯白微边框、左饰条白卡与克制暗底轻磨砂',
  },
  {
    id: 'inline-strip',
    label: 'Ins 原生连体条',
    shortLabel: '连体条块',
    icon: '✨',
    accent: '#34d399',
    description: '零外框逐行连体贴纸条，贴近 Reels / TikTok 原生高转化质感',
  },
];

const STYLE_GROUP_MAP = new Map<PresetStyleGroupId, PresetStyleGroupMeta>(
  BUILTIN_STYLE_GROUPS.map((g) => [g.id, g])
);

export function getPresetStyleGroupMeta(
  id?: PresetStyleGroupId | null
): PresetStyleGroupMeta | undefined {
  return id ? STYLE_GROUP_MAP.get(id) : undefined;
}

/**
 * 内置模板 = BASE_TEXT_LAYER（text-layer.ts 里唯一的出厂参数）+ 差异补丁。
 * 统一规范（针对欧美与非洲圣经查经/见证/问答爆款短视频调优）：
 * 1. 所有常规官方预设默认关闭「背景发光 (boxShadows)」与「双色边框发光 (borderGlow)」，仅在需要时按需开启。
 * 2. 默认跟随分界线居中：所有标题卡 (0~8s) 与邀约号码卡默认开启 anchor: 'split', anchorBias: 'center'，2~3 行 autoHeight 自适应高度。
 * 3. 邀约号码卡统一 15s 渐入：start: 15, end: null, fadeIn: 0.3, fadeOut: 0。
 */
const BUILTIN_TS = '2026-01-01T00:00:00.000Z';
const T = makeTextLayer;
const P = (
  id: string,
  name: string,
  styleGroup: PresetStyleGroupId,
  tags: string[],
  layers: Preset['layers']
): Preset => ({
  id,
  name,
  styleGroup,
  tags,
  updatedAt: BUILTIN_TS,
  layers,
});

const UNIFIED_FONT_FAMILY = "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif";

/** 生成 0~8s 悬浮在主标题上方的固定角标胶囊（fixedText=true，不被批量标题覆盖） */
function makeEyebrowBadgeLayer(
  id: string,
  name: string,
  text: string,
  bgColor: string,
  textColor = '#FFFFFF',
  options?: {
    bgGradient?: { type: 'linear' | 'radial'; angle: number; colors: string[] } | null;
    stroke?: { color: string; width: number };
    radius?: number;
    align?: 'left' | 'center';
    x?: number;
    w?: number;
    anchorOffsetY?: number;
    fontFamily?: string;
    fontSize?: number;
  }
) {
  const w = options?.w ?? 460;
  const x = options?.x ?? Math.round((1080 - w) / 2);
  return T(id, {
    name,
    slot: 'eyebrow',
    fixedText: true,
    defaultText: text,
    x,
    y: 735,
    w,
    h: 50,
    start: 0,
    end: 8,
    fadeIn: 0,
    fadeOut: 0.3,
    anchor: 'split',
    anchorBias: 'above',
    anchorOffsetY: options?.anchorOffsetY ?? -196,
    boxEnabled: true,
    bgColor,
    bgGradient: options?.bgGradient ?? null,
    bgOpacity: 1,
    radius: options?.radius ?? 999,
    paddingX: 26,
    paddingY: 8,
    padTop: 8,
    padBottom: 8,
    padLeft: 26,
    padRight: 26,
    sizing: 'hug',
    growFrom: 'center',
    overflow: 'visible',
    stroke: options?.stroke,
    font: {
      family: options?.fontFamily ?? "'Barlow Condensed', 'Montserrat', sans-serif",
      size: options?.fontSize ?? 28,
      minSize: 16,
      weight: 800,
      color: textColor,
      lineHeight: 1.1,
      letterSpacing: 2.4,
      align: options?.align ?? 'center',
      transform: 'uppercase',
    },
  });
}

/** 生成标准 0~8s 跟随分界线居中的 2~3 行自适应高颜值封面标题卡 */
function makeStandardTitleLayer(
  id: string,
  name: string,
  bgColor: string,
  textColor = '#FFFFFF',
  options?: {
    fullWidth?: boolean;
    radius?: number;
    radii?: [number, number, number, number];
    defaultText?: string;
    bgGradient?: { type: 'linear' | 'radial'; angle: number; colors: string[] } | null;
    boxShadows?: { x: number; y: number; blur: number; color: string }[];
    boxEnabled?: boolean;
    bgOpacity?: number;
    stroke?: { color: string; width: number };
    borderStyle?: 'solid' | 'dashed' | 'dotted' | 'double';
    borderSides?: 'all' | 'top' | 'bottom' | 'left' | 'right' | 'top-bottom' | 'left-right';
    borderGradient?: { type: 'linear' | 'radial'; angle: number; colors: string[] } | null;
    borderGlow?: boolean;
    backdropBlur?: { enabled: boolean; amount: number };
    feather?: {
      enabled: boolean;
      dir: 'bottom' | 'top' | 'left' | 'right' | 'radial' | 'top-bottom' | 'left-right';
      start: number;
      end: number;
    };
    deco?: {
      enabled: boolean;
      position: 'top' | 'bottom' | 'left' | 'right';
      style: 'solid' | 'dashed' | 'dotted' | 'double' | 'gradient';
      align: 'left' | 'center' | 'right';
      color: string;
      color2: string;
      thickness: number;
      length: number;
      gap: number;
      opacity: number;
    };
    stitchBorder?: boolean;
    stitchBorderColor?: string;
    textBg?: {
      mode: 'none' | 'block' | 'inline' | 'inline-joined';
      color: string;
      opacity: number;
      radius: number;
      padX: number;
      padY: number;
      padTop?: number;
      padBottom?: number;
    } | null;
    w?: number;
    fontFamily?: string;
    fontSize?: number;
    lineHeight?: number;
    fontWeight?: number;
    fontAlign?: 'left' | 'center' | 'right' | 'justify';
    fontLetterSpacing?: number;
    fontTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
    fontStroke?: { color: string; width: number };
    fontGradient?: { type: 'linear' | 'radial'; angle: number; colors: string[] } | null;
    fontShadows?: { color: string; blur: number; x: number; y: number }[];
    padLeft?: number;
    padRight?: number;
    padTop?: number;
    padBottom?: number;
  }
) {
  const isFull = Boolean(options?.fullWidth);
  const w = isFull ? 1080 : (options?.w ?? 980);
  const x = isFull ? 0 : Math.round((1080 - w) / 2);
  const boxEnabled = options?.boxEnabled ?? true;
  const padX = isFull ? 60 : boxEnabled ? 48 : 36;
  const padY = boxEnabled ? 30 : 18;
  return T(id, {
    name,
    slot: 'title',
    defaultText:
      options?.defaultText ||
      'If a Christian Dies in Sin… Can They Still Enter the Kingdom of Heaven?',
    x,
    y: 840,
    w,
    h: 240,
    start: 0,
    end: 8,
    fadeIn: 0,
    fadeOut: 0.3,
    anchor: 'split',
    anchorBias: 'center',
    boxEnabled,
    bgColor,
    bgGradient: options?.bgGradient ?? null,
    bgOpacity: options?.bgOpacity ?? (boxEnabled ? 1 : 0),
    radius: isFull ? 0 : (options?.radius ?? 18),
    radii: options?.radii,
    paddingX: padX,
    paddingY: padY,
    padTop: options?.padTop ?? padY,
    padBottom: options?.padBottom ?? padY,
    padLeft: options?.padLeft ?? padX,
    padRight: options?.padRight ?? padX,
    sizing: 'autoHeight',
    growFrom: 'center',
    overflow: 'shrink',
    autoShrink: true,
    maxLines: 3,
    boxShadows: options?.boxShadows,
    stroke: options?.stroke,
    borderStyle: options?.borderStyle,
    borderSides: options?.borderSides,
    borderGradient: options?.borderGradient ?? null,
    borderGlow: options?.borderGlow,
    backdropBlur: options?.backdropBlur,
    feather: options?.feather,
    deco: options?.deco,
    stitchBorder: options?.stitchBorder,
    stitchBorderColor: options?.stitchBorderColor,
    textBg: options?.textBg ?? null,
    font: {
      family: options?.fontFamily ?? UNIFIED_FONT_FAMILY,
      size: options?.fontSize ?? 46,
      minSize: 24,
      weight: options?.fontWeight ?? 800,
      color: textColor,
      lineHeight: options?.lineHeight ?? 1.28,
      letterSpacing: options?.fontLetterSpacing ?? 0,
      align: options?.fontAlign ?? 'center',
      transform: options?.fontTransform ?? 'none',
      stroke: options?.fontStroke,
      gradient: options?.fontGradient ?? null,
      shadows: options?.fontShadows,
    },
  });
}

/** 生成标准 10s~结尾 渐入、跟随分界线居中的可编辑 WhatsApp 双号邀约卡 */
function makeStandardInviteLayer(
  id: string,
  name: string,
  bgColor: string,
  textColor: string,
  options?: {
    variant?: import('./types.js').WaCardVariant;
    pillTheme?: string;
    sizing?: 'auto' | 'fixed' | 'fullWidth';
    w?: number;
    x?: number;
    fontFamily?: string;
    phoneColor?: string;
    phoneLayout?: 'vertical' | 'horizontal';
    phoneInlineGap?: number;
    iconStyle?: 'whatsapp-classic' | 'whatsapp-clean' | 'whatsapp-badge' | 'whatsapp-square' | 'telegram-classic' | 'phone-call' | 'none' | 'custom';
    showDivider?: boolean;
    showChevrons?: boolean;
    chevronColor?: string;
    cardBorderWidth?: number;
    cardBorderColor?: string;
    defaultText?: string;
    radius?: number;
    start?: number;
    padX?: number;
    padY?: number;
    sectionGap?: number;
    boxShadows?: { x: number; y: number; blur: number; color: string }[];
  }
) {
  const variant = options?.variant ?? 'phones-first';
  const isPill = variant === 'dual-pill';
  const isSandwich = variant === 'sandwich';
  const pillThemeDef = isPill && options?.pillTheme
    ? WA_PILL_THEMES.find((t) => t.id === options.pillTheme)
    : undefined;
  const resolvedDefaultText =
    options?.defaultText ??
    (isPill
      ? pillThemeDef
        ? recolorWaBodyHighlights(WA_PILL_DEFAULT_TEXT, pillThemeDef.accentColor)
        : WA_PILL_DEFAULT_TEXT
      : WA_SINGLE_DEFAULT_TEXT);
  const isFullWidth = options?.sizing === 'fullWidth' || isSandwich;
  const w = isFullWidth ? 1080 : (options?.w ?? 880);
  const x = isFullWidth ? 0 : (options?.x ?? Math.round((1080 - w) / 2));
  const shadow = options?.boxShadows?.length
    ? options.boxShadows.map((s) => `${s.x}px ${s.y}px ${s.blur}px ${s.color}`).join(', ')
    : WA_DEFAULT_SHADOW || undefined;
  return makeWaCardLayer(id, {
    name,
    defaultText: resolvedDefaultText,
    phones: WA_DEFAULT_PHONES,
    start: options?.start ?? 15,
    variant,
    sizing: options?.sizing ?? (isSandwich ? 'fullWidth' : 'auto'),
    w,
    x,
    fontFamily: options?.fontFamily ?? UNIFIED_FONT_FAMILY,
    pillTheme: options?.pillTheme,
    cardBg: bgColor,
    cardRadius: isFullWidth ? 0 : (options?.radius ?? (isPill ? 28 : 18)),
    cardBorderWidth: options?.cardBorderWidth ?? (isPill ? 3 : 0),
    cardBorderColor: options?.cardBorderColor,
    cardShadow: shadow,
    textSize: isPill ? 29 : 28,
    textWeight: isPill ? 800 : 700,
    textColor,
    textLineHeight: isPill ? 1.28 : 1.24,
    phoneWeight: 900,
    phoneColor: options?.phoneColor ?? (isPill ? '#FFFFFF' : textColor),
    phoneLetterSpacing: isPill ? 0.5 : 0,
    phoneLineGap: isPill ? 2 : 6,
    phoneLayout: options?.phoneLayout ?? (isSandwich ? 'horizontal' : 'vertical'),
    phoneInlineGap: options?.phoneInlineGap ?? (isSandwich ? 32 : undefined),
    iconStyle: options?.iconStyle ?? (isSandwich ? 'none' : 'whatsapp-classic'),
    iconGap: 16,
    sectionGap: options?.sectionGap ?? (isPill ? 10 : 8),
    padX: options?.padX ?? (isSandwich ? 24 : 32),
    padY: options?.padY ?? (isSandwich ? 18 : 18),
    showDivider: options?.showDivider ?? (!isPill && !isSandwich),
    showChevrons: options?.showChevrons ?? (!isPill && !isSandwich),
    chevronColor: options?.chevronColor,
    minFontSize: 18,
  });
}

const RAW_BUILTIN_PRESETS: Preset[] = [
  /* ============================================================================
   * 系列一：经典纯色与三明治（零渐变、高实用主力 · 6套）
   * ============================================================================ */

  // 1. 琥珀暖金 · 纯色无框圆角 + 暖金立体胶囊（默认首选）
  P('orange-default', '琥珀暖金 · 纯色圆角 + 暖金立体胶囊', 'solid-border', ['纯色', '无边框', '暖棕', '暖金', '圆角', '双层胶囊'], [
    makeStandardTitleLayer('layer-title', '琥珀棕圆角封面卡', '#B5651D', '#FFFFFF', {
      defaultText: 'Why Is God Not Answering Your Prayers? 5 Things You Need To Check.',
    }),
    makeStandardInviteLayer('layer-invite', '暖金立体胶囊邀约卡', '#FFFDF7', '#431407', {
      variant: 'dual-pill',
      pillTheme: 'amber-gold',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 2. 琥珀暖棕 · 纯色圆角 + 暖棕三明治通栏（非胶囊高转化主力）
  P('amber-sandwich-clean', '琥珀暖棕 · 纯色圆角 + 暖棕三明治通栏', 'solid-border', ['纯色', '无边框', '暖棕', '通栏', '三明治'], [
    makeStandardTitleLayer('layer-title-amber-sand', '琥珀棕纯色封面卡', '#B5651D', '#FFFFFF', {
      defaultText: 'When You Need God’s Help, Keep These Seven Passages Close to Your Heart.',
    }),
    makeStandardInviteLayer('layer-invite-amber-sand', '暖棕纯色三明治横幅', '#8A4614', '#FFFDF7', {
      variant: 'sandwich',
      sizing: 'fullWidth',
      w: 1080,
      x: 0,
      radius: 0,
      phoneColor: '#FDE68A',
      phoneLayout: 'horizontal',
      phoneInlineGap: 32,
      iconStyle: 'none',
      showDivider: false,
      showChevrons: false,
      padX: 24,
      padY: 18,
      sectionGap: 8,
      defaultText: 'Message us on WhatsApp at\nto join our FREE online Bible study.',
    }),
  ]),

  // 3. 珊瑚砖红 · 纯色圆角 + 砖红三明治通栏（非胶囊）
  P('coral-red-qa', '珊瑚砖红 · 纯色圆角 + 砖红三明治通栏', 'solid-border', ['纯色', '无边框', '砖红', '通栏', '三明治'], [
    makeStandardTitleLayer('layer-title-coral', '珊瑚砖红纯色封面卡', '#B93824', '#FFFFFF', {
      defaultText: 'Never Ignore This Warning When Praying for Your Family Today!',
    }),
    makeStandardInviteLayer('layer-invite-coral', '砖红纯色三明治横幅', '#992A1B', '#FFFFFF', {
      variant: 'sandwich',
      sizing: 'fullWidth',
      w: 1080,
      x: 0,
      radius: 0,
      phoneColor: '#FDE047',
      phoneLayout: 'horizontal',
      phoneInlineGap: 32,
      iconStyle: 'none',
      showDivider: false,
      showChevrons: false,
      padX: 24,
      padY: 18,
      sectionGap: 8,
      defaultText: 'Message us on WhatsApp at\nto join our FREE online Bible study.',
    }),
  ]),

  // 4. 深海宝蓝 · 纯色圆角 + 宝蓝立体胶囊（去流光渐变，回归纯色）
  P('royal-blue-qa', '深海宝蓝 · 纯色圆角 + 宝蓝立体胶囊', 'solid-border', ['纯色', '蓝色', '圆角', '双层胶囊'], [
    makeStandardTitleLayer('layer-title', '深海宝蓝纯色封面卡', '#1D4ED8', '#FFFFFF', {
      defaultText: 'If a Christian Dies in Sin… Can They Still Enter the Kingdom of Heaven?',
    }),
    makeStandardInviteLayer('layer-invite', '深海宝蓝立体胶囊卡', '#FFFFFF', '#0F172A', {
      variant: 'dual-pill',
      pillTheme: 'royal-blue',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 5. 圣殿藏青 · 上下金线通栏 + 藏青金号上文下号单卡（纯色去渐变）
  P('navy-gold-text-first', '圣殿藏青 · 上下金线通栏 + 藏青金号单卡', 'solid-border', ['纯色', '边框', '金线', '通栏', '单卡', '上文下号'], [
    makeStandardTitleLayer('layer-title-navy-banner', '圣殿藏青金线通栏封面', '#0F2952', '#FEF3C7', {
      fullWidth: true,
      stroke: { color: '#D97706', width: 3 },
      borderSides: 'top-bottom',
      defaultText: 'When God Truly Chooses You, These Three Unmistakable Things Will Happen',
    }),
    makeStandardInviteLayer('layer-invite-navy-text-first', '藏青金号上文下号单卡', '#0C234B', '#FFFFFF', {
      variant: 'text-first',
      sizing: 'fixed',
      w: 960,
      x: 60,
      radius: 16,
      phoneColor: '#FACC15',
      chevronColor: '#FACC15',
      cardBorderWidth: 2,
      cardBorderColor: 'rgba(217, 119, 6, 0.5)',
    }),
  ]),

  // 6. 深海通栏 · 纯色藏青横幅 + 藏青三明治双号横幅（纯色去渐变）
  P('sandwich-navy-banner', '深海藏青 · 纯色通栏 + 横排双号三明治', 'solid-border', ['纯色', '通栏', '横排', '三明治'], [
    makeStandardTitleLayer('layer-title-sandwich-banner', '深海藏青纯色通栏封面', '#163266', '#FFFFFF', {
      fullWidth: true,
      stroke: { color: 'rgba(255, 255, 255, 0.25)', width: 2 },
      borderSides: 'top-bottom',
      defaultText: 'The One Bible Verse Almost Everyone Misinterprets—What Jesus Actually Meant',
    }),
    makeStandardInviteLayer('layer-invite-sandwich', '藏青三明治横排双号横幅', '#082142', '#FFFFFF', {
      variant: 'sandwich',
      sizing: 'fullWidth',
      w: 1080,
      x: 0,
      radius: 0,
      phoneColor: '#FACC15',
      phoneLayout: 'horizontal',
      phoneInlineGap: 32,
      iconStyle: 'none',
      showDivider: false,
      showChevrons: false,
      padX: 24,
      padY: 18,
      sectionGap: 8,
      defaultText: 'Message us on WhatsApp at\nto join our FREE online Bible study.',
    }),
  ]),

  /* ============================================================================
   * 系列二：无框大字与柔光羽化（通透不遮脸 · 全非胶囊 · 4套）
   * ============================================================================ */

  // 7. 电影暗幕羽化 · 衬线标题 + 暗夜金号单卡
  P('cinema-feather-band', '电影暗幕 · 柔光羽化衬线 + 暗夜金号单卡', 'viral-nobox', ['羽化', '深色', '衬线', '通栏', '单卡'], [
    makeStandardTitleLayer('layer-title-cinema-feather', '电影暗幕羽化衬线封面', '#0B0F19', '#F8FAFC', {
      fullWidth: true,
      bgOpacity: 0.88,
      padTop: 46,
      padBottom: 46,
      feather: { enabled: true, dir: 'top-bottom', start: 54, end: 100 },
      deco: {
        enabled: true,
        position: 'top',
        style: 'solid',
        align: 'center',
        color: '#CA8A04',
        color2: '#CA8A04',
        thickness: 3,
        length: 160,
        gap: 16,
        opacity: 0.9,
      },
      fontFamily: "'Playfair Display', 'Noto Serif', serif",
      fontSize: 50,
      fontWeight: 700,
      lineHeight: 1.3,
      defaultText: 'When God Is Working Silently in Your Life, [color=#FDE047]You Will See These 4 Clear Signs[/color]',
    }),
    makeStandardInviteLayer('layer-invite-cinema-feather', '暗夜金号上文下号单卡', '#111622', '#F8FAFC', {
      variant: 'text-first',
      fontFamily: "'Playfair Display', 'Noto Serif', serif",
      phoneColor: '#FDE047',
      iconStyle: 'whatsapp-clean',
      radius: 14,
      cardBorderWidth: 1.5,
      cardBorderColor: 'rgba(202, 138, 4, 0.45)',
    }),
  ]),

  // 8. 醒目描边大字 · 无框金词 + 炭黑黄号单卡
  P('viral-outline-gold', '醒目描边大字 · 无框金词 + 炭黑黄号单卡', 'viral-nobox', ['无框', '描边', '顶标', '单卡'], [
    makeEyebrowBadgeLayer('layer-eyebrow-viral', '红底顶标', "DON'T SKIP THIS", '#B91C1C', '#FFFFFF'),
    makeStandardTitleLayer('layer-title-viral-outline', '无框粗描边金词主标题', '#000000', '#FFFFFF', {
      boxEnabled: false,
      bgOpacity: 0,
      fontFamily: "'Anton', 'Barlow Condensed', sans-serif",
      fontSize: 58,
      fontWeight: 400,
      lineHeight: 1.16,
      fontLetterSpacing: 1,
      fontTransform: 'uppercase',
      fontStroke: { color: '#000000', width: 9 },
      defaultText: 'If a Christian Dies in Sin… Can They Still Enter [color=#FACC15]the Kingdom of Heaven?[/color]',
    }),
    makeStandardInviteLayer('layer-invite-viral-outline', '炭黑黄号上号单卡', '#111318', '#F8FAFC', {
      variant: 'phones-first',
      phoneColor: '#FACC15',
      iconStyle: 'whatsapp-clean',
      radius: 14,
      cardBorderWidth: 2,
      cardBorderColor: '#FACC15',
    }),
  ]),

  // 9. 极简无框大字 · 纯净无框 + 暗夜极简单卡
  P('minimal-shadow-nobox', '极简无框大字 · 纯净无框 + 暗夜极简单卡', 'viral-nobox', ['无框', '极简', '单卡'], [
    makeStandardTitleLayer('layer-title-minimal-nobox', '极简无框主标题', '#000000', '#FFFFFF', {
      boxEnabled: false,
      bgOpacity: 0,
      fontFamily: "'Bricolage Grotesque', 'DM Sans', sans-serif",
      fontSize: 52,
      fontWeight: 800,
      lineHeight: 1.24,
      defaultText: 'When You Pray With All Your Heart, [color=#FDE68A]God Always Moves[/color] Behind the Scenes',
    }),
    makeStandardInviteLayer('layer-invite-minimal-nobox', '极简暗夜微边上号单卡', '#0F172A', '#F8FAFC', {
      variant: 'phones-first',
      fontFamily: "'DM Sans', 'Inter', sans-serif",
      phoneColor: '#FFFFFF',
      chevronColor: '#38BDF8',
      iconStyle: 'whatsapp-clean',
      radius: 16,
      cardBorderWidth: 1.5,
      cardBorderColor: 'rgba(255, 255, 255, 0.25)',
    }),
  ]),

  // 10. 白雾柔光横带 · 左右双向羽化 + 白底红号三明治
  P('white-mist-bilateral-feather', '白雾柔光横带 · 左右羽化 + 白底红号三明治', 'viral-nobox', ['羽化', '左右羽化', '亮底', '通栏', '三明治'], [
    makeStandardTitleLayer('layer-title-white-mist-feather', '白雾左右双向羽化横带', '#FFFFFF', '#0D24B8', {
      fullWidth: true,
      bgOpacity: 0.94,
      padTop: 28,
      padBottom: 28,
      padLeft: 96,
      padRight: 96,
      feather: { enabled: true, dir: 'left-right', start: 60, end: 100 },
      fontFamily: "'Archivo Black', 'Montserrat', sans-serif",
      fontSize: 48,
      fontWeight: 400,
      lineHeight: 1.26,
      defaultText: 'Can Christians Really Drink Alcohol? The Bible Clarifies 3 Essential Truths!',
    }),
    makeStandardInviteLayer('layer-invite-white-mist-feather', '白底红号三明治通栏', '#FFFFFF', '#1E3A8A', {
      variant: 'sandwich',
      sizing: 'fullWidth',
      w: 1080,
      x: 0,
      radius: 0,
      phoneColor: '#DC2626',
      phoneLayout: 'horizontal',
      phoneInlineGap: 32,
      iconStyle: 'none',
      showDivider: false,
      showChevrons: false,
      padX: 24,
      padY: 18,
      sectionGap: 8,
      defaultText: 'Message us on WhatsApp at\nto join our FREE online Bible study.',
    }),
  ]),

  /* ============================================================================
   * 系列三：书卷衬线与黑金（沉稳典雅、零渐变 · 4套）
   * ============================================================================ */

  // 11. 暖羊皮纸 · 杂志衬线 + 暖棕上文下号单卡
  P('parchment-ny-editorial', '暖羊皮纸 · 杂志衬线 + 暖棕上文下号单卡', 'editorial-luxury', ['杂志', '衬线', '亮底', '边框', '单卡'], [
    makeStandardTitleLayer('layer-title-parchment', '暖羊皮纸杂志衬线封面', '#FAF6EE', '#1F1812', {
      radius: 14,
      padTop: 34,
      padBottom: 38,
      stroke: { color: 'rgba(154, 107, 50, 0.38)', width: 2 },
      deco: {
        enabled: true,
        position: 'bottom',
        style: 'solid',
        align: 'center',
        color: '#B45309',
        color2: '#B45309',
        thickness: 3,
        length: 140,
        gap: 16,
        opacity: 0.78,
      },
      fontFamily: "'DM Serif Display', 'Lora', serif",
      fontSize: 48,
      fontWeight: 400,
      lineHeight: 1.28,
      defaultText: '5 Powerful Bible Verses to Read Every Morning for [color=#9A3412]God’s Strength & Peace[/color]',
    }),
    makeStandardInviteLayer('layer-invite-parchment', '暖纸深棕上文下号单卡', '#FAF6EE', '#2C221E', {
      variant: 'text-first',
      fontFamily: "'Lora', 'DM Serif Display', serif",
      phoneColor: '#9A3412',
      iconStyle: 'whatsapp-clean',
      radius: 14,
      cardBorderWidth: 1.5,
      cardBorderColor: '#DFD3BE',
    }),
  ]),

  // 12. 圣殿黑金 · 纯黑金线衬线 + 黑金立体胶囊
  P('obsidian-gold-vip', '圣殿黑金 · 纯黑金线衬线 + 黑金立体胶囊', 'editorial-luxury', ['黑金', '衬线', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-obsidian', '圣殿黑金衬线封面卡', '#0E1118', '#FDE047', {
      stroke: { color: 'rgba(212, 163, 89, 0.75)', width: 3 },
      borderSides: 'top-bottom',
      radius: 10,
      fontFamily: "'Cinzel', 'Playfair Display', serif",
      fontSize: 44,
      fontWeight: 700,
      lineHeight: 1.32,
      fontLetterSpacing: 1.2,
      fontTransform: 'uppercase',
      defaultText: 'There Is a Prayer That Is Prayed Only Once a Year—And Today Is That Day',
    }),
    makeStandardInviteLayer('layer-invite-obsidian', '曜石黑金立体胶囊卡', '#0F172A', '#FEF3C7', {
      variant: 'dual-pill',
      pillTheme: 'obsidian-gold',
      fontFamily: "'Playfair Display', 'Cinzel', serif",
      phoneColor: '#FDE047',
    }),
  ]),

  // 13. 勃艮第酒红 · 复古内缝线 + 酒红金号单卡
  P('wine-champagne-gold', '勃艮第酒红 · 内缝线衬线 + 酒红金号单卡', 'editorial-luxury', ['纯色', '缝线', '衬线', '边框', '单卡'], [
    makeStandardTitleLayer('layer-title-wine-gold', '勃艮第酒红缝线封面卡', '#5B0D22', '#FDF6E9', {
      stroke: { color: 'rgba(253, 230, 138, 0.45)', width: 2 },
      stitchBorder: true,
      stitchBorderColor: 'rgba(253, 230, 138, 0.6)',
      fontFamily: "'Lora', 'Playfair Display', serif",
      fontSize: 46,
      fontWeight: 700,
      lineHeight: 1.3,
      defaultText: 'When You Need God’s Help, Keep These [color=#FDE047]7 Promises[/color] Close to Your Heart',
    }),
    makeStandardInviteLayer('layer-invite-wine-gold', '酒红金号上文下号单卡', '#4C0519', '#FDF6E9', {
      variant: 'text-first',
      fontFamily: "'Lora', 'Playfair Display', serif",
      phoneColor: '#FDE047',
      iconStyle: 'whatsapp-clean',
      radius: 14,
      cardBorderWidth: 1.5,
      cardBorderColor: 'rgba(253, 230, 138, 0.45)',
    }),
  ]),

  // 14. 奶油象牙 · 书卷金线封面 + 象牙暖咖上号单卡
  P('ivory-espresso-editorial', '奶油象牙 · 书卷金线封面 + 暖咖上号单卡', 'editorial-luxury', ['纯色', '亮底', '衬线', '装饰线', '单卡'], [
    makeStandardTitleLayer('layer-title-ivory-espresso', '奶油象牙金线书卷封面卡', '#FFFBEB', '#292524', {
      stroke: { color: 'rgba(217, 119, 6, 0.35)', width: 2 },
      deco: {
        enabled: true,
        position: 'bottom',
        style: 'solid',
        align: 'center',
        color: '#B45309',
        color2: '#B45309',
        thickness: 4,
        length: 220,
        gap: 14,
        opacity: 0.85,
      },
      fontFamily: "'Playfair Display', 'Noto Serif', serif",
      fontSize: 46,
      fontWeight: 700,
      defaultText: '3 Quiet Morning Habits That Invite God’s Peace and Grace Directly Into Your Home',
    }),
    makeStandardInviteLayer('layer-invite-ivory-espresso', '象牙暖咖上号单卡', '#FFFDF7', '#292524', {
      variant: 'phones-first',
      fontFamily: "'Playfair Display', 'Noto Serif', serif",
      phoneColor: '#9A3412',
      iconStyle: 'whatsapp-clean',
      radius: 14,
      cardBorderWidth: 1.5,
      cardBorderColor: '#E5D5BA',
    }),
  ]),

  /* ============================================================================
   * 系列四：清透白卡与轻磨砂（克制清爽、极简耐看 · 4套）
   * ============================================================================ */

  // 15. 暗夜轻磨砂 · 极简白字 + 暗炭绿标上号单卡
  P('frosted-glass-modern', '暗夜轻磨砂 · 极简白字 + 暗炭绿标单卡', 'glass-clean', ['毛玻璃', '暗底', '极简', '边框', '单卡'], [
    makeStandardTitleLayer('layer-title-frosted', '暗夜轻磨砂封面卡', '#0F172A', '#FFFFFF', {
      bgOpacity: 0.62,
      radius: 18,
      backdropBlur: { enabled: true, amount: 16 },
      stroke: { color: 'rgba(255, 255, 255, 0.28)', width: 1.5 },
      fontFamily: "'Bricolage Grotesque', 'Inter', sans-serif",
      defaultText: 'Why Has God Not Answered Your Prayers Yet? [color=#7DD3FC]4 Signs[/color] You Should Never Miss',
    }),
    makeStandardInviteLayer('layer-invite-frosted', '暗炭绿标上号单卡', '#111827', '#F8FAFC', {
      variant: 'phones-first',
      phoneColor: '#4ADE80',
      iconStyle: 'whatsapp-clean',
      radius: 16,
      cardBorderWidth: 1.5,
      cardBorderColor: 'rgba(255, 255, 255, 0.18)',
      fontFamily: "'Inter', 'DM Sans', sans-serif",
    }),
  ]),

  // 16. 清透左饰条白卡 · 纯白左杠 + 纯白宝蓝胶囊（去渐变）
  P('ice-blue-navy-clean', '清透左饰条白卡 · 纯白左杠 + 纯白宝蓝胶囊', 'glass-clean', ['纯色', '亮底', '左饰条', '极简', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-ice-blue', '清透白卡左饰条封面', '#FFFFFF', '#0F2557', {
      radii: [8, 20, 20, 8],
      stroke: { color: '#CBD5E1', width: 1.5 },
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
      fontAlign: 'left',
      padLeft: 80,
      padRight: 44,
      deco: {
        enabled: true,
        position: 'left',
        style: 'solid',
        align: 'center',
        color: '#1D4ED8',
        color2: '#1D4ED8',
        thickness: 12,
        length: 0,
        gap: 24,
        opacity: 1,
      },
      defaultText: 'Stop Praying While Lying in Bed: [color=#1D4ED8]Three Important Reasons[/color] Every Christian Should Know',
    }),
    makeStandardInviteLayer('layer-invite-ice-blue', '纯白宝蓝立体胶囊卡', '#FFFFFF', '#0B256E', {
      variant: 'dual-pill',
      pillTheme: 'white-royal',
      phoneColor: '#1D4ED8',
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
    }),
  ]),

  // 17. 圣光白卡 · 纯白暖金边 + 暖金上号单卡
  P('white-navy-amber-glow', '圣光白卡 · 纯白暖金边 + 暖金上号单卡', 'glass-clean', ['纯色', '亮底', '边框', '单卡'], [
    makeStandardTitleLayer('layer-title-white-glow', '纯白底暖金边封面卡', '#FFFFFF', '#0B257A', {
      radius: 14,
      w: 940,
      fontSize: 44,
      stroke: { color: '#D97706', width: 2 },
      defaultText:
        'The 3 Things the Devil Fears Most Hearing You Say at Home—The 3rd One Has the Most Power!',
    }),
    makeStandardInviteLayer('layer-invite-white-glow', '纯白底暖金边上号单卡', '#FFFFFF', '#0B257A', {
      variant: 'phones-first',
      phoneColor: '#0B257A',
      iconStyle: 'whatsapp-clean',
      radius: 14,
      cardBorderWidth: 2,
      cardBorderColor: '#D97706',
    }),
  ]),

  // 18. 极简冷灰白卡 · 细框纯白 + 极简绿标单卡
  P('minimal-slate-white', '极简冷灰白卡 · 细框纯白 + 绿标上号单卡', 'glass-clean', ['纯色', '亮底', '边框', '极简', '单卡'], [
    makeStandardTitleLayer('layer-title-minimal-white', '极简冷灰细框纯白封面', '#FFFFFF', '#0F172A', {
      radius: 16,
      stroke: { color: '#CBD5E1', width: 1.5 },
      fontFamily: "'Inter', 'DM Sans', sans-serif",
      fontSize: 45,
      defaultText: 'The Simple Evening Prayer That Brings Calm and Deep Peace Before You Sleep',
    }),
    makeStandardInviteLayer('layer-invite-minimal-white', '极简白底绿标上号单卡', '#FFFFFF', '#334155', {
      variant: 'phones-first',
      fontFamily: "'Inter', 'DM Sans', sans-serif",
      phoneColor: '#0F172A',
      chevronColor: '#16A34A',
      iconStyle: 'whatsapp-clean',
      radius: 16,
      cardBorderWidth: 1.5,
      cardBorderColor: '#CBD5E1',
    }),
  ]),

  /* ============================================================================
   * 系列五：Ins 原生连体条块（自然流高转化 · 4套）
   * ============================================================================ */

  // 19. Ins 连体纯白条 · 红词重点 + 砖红立体胶囊
  P('inline-white-black-editorial', 'Ins 连体纯白条 · 红词重点 + 砖红立体胶囊', 'inline-strip', ['连体', '无框', '亮底', 'Ins', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-inline-white', 'Ins 连体纯白红词封面', '#FFFFFF', '#111827', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.42,
      fontFamily: "'Bricolage Grotesque', 'DM Sans', sans-serif",
      fontSize: 46,
      fontWeight: 800,
      defaultText: '3 Unmistakable Signs God Is [color=#DC2626]Shifting Your Season[/color] Right Now',
      textBg: {
        mode: 'inline-joined',
        color: '#FFFFFF',
        opacity: 0.98,
        radius: 18,
        padX: 28,
        padY: 11,
        padTop: 11,
        padBottom: 11,
      },
    }),
    makeStandardInviteLayer('layer-invite-inline-white', '砖红立体双层胶囊卡', '#FFFFFF', '#1E293B', {
      variant: 'dual-pill',
      pillTheme: 'crimson-red',
      phoneColor: '#FFFFFF',
      fontFamily: "'DM Sans', 'Inter', sans-serif",
    }),
  ]),

  // 20. 松针森绿连体条 · 奶油字 + 墨绿上文下号单卡（非胶囊）
  P('sage-organic-inline', '松针森绿连体条 · 奶油字 + 墨绿单卡', 'inline-strip', ['连体', '无框', '绿色', '衬线', '单卡'], [
    makeStandardTitleLayer('layer-title-sage-inline', '松针森绿奶油连体封面', '#1B3B34', '#F7F3E8', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.44,
      fontFamily: "'Young Serif', 'Lora', serif",
      fontSize: 45,
      fontWeight: 400,
      defaultText: 'God Never Leaves You Walking [color=#FDE68A]Through the Storm[/color] All By Yourself',
      textBg: {
        mode: 'inline-joined',
        color: '#1B3B34',
        opacity: 0.96,
        radius: 18,
        padX: 28,
        padY: 11,
        padTop: 11,
        padBottom: 11,
      },
    }),
    makeStandardInviteLayer('layer-invite-sage-inline', '森绿上文下号单卡', '#163B30', '#F7F3E8', {
      variant: 'text-first',
      phoneColor: '#FDE68A',
      iconStyle: 'whatsapp-clean',
      radius: 14,
      cardBorderWidth: 1.5,
      cardBorderColor: 'rgba(253, 230, 138, 0.35)',
      fontFamily: "'Lora', 'DM Sans', serif",
    }),
  ]),

  // 21. 极黑鎏金连体条 · 暗夜吸睛 + 黑金立体胶囊
  P('obsidian-gold-inline', '极黑鎏金连体条 · 暗夜吸睛 + 黑金立体胶囊', 'inline-strip', ['连体', '无框', '黑金', '深色', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-obsidian-inline', '极黑鎏金连体条封面', '#090D16', '#FFFFFF', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.42,
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
      fontSize: 46,
      fontWeight: 800,
      defaultText: 'When God Closes One Door, He Is Preparing [color=#FDE047]Something Far Greater[/color] Ahead',
      textBg: {
        mode: 'inline-joined',
        color: '#090D16',
        opacity: 0.95,
        radius: 16,
        padX: 28,
        padY: 11,
        padTop: 11,
        padBottom: 11,
      },
    }),
    makeStandardInviteLayer('layer-invite-obsidian-inline', '曜石黑金立体胶囊卡', '#0F172A', '#F8FAFC', {
      variant: 'dual-pill',
      pillTheme: 'obsidian-gold',
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
      phoneColor: '#FDE047',
    }),
  ]),

  // 22. 暖奶油咖字连体条 · 书卷暖棕三明治通栏（非胶囊）
  P('butter-cream-inline', '暖奶油咖字连体条 · 书卷暖棕三明治', 'inline-strip', ['连体', '无框', '暖色', '衬线', '三明治'], [
    makeStandardTitleLayer('layer-title-cream-inline', '暖奶油咖字连体封面', '#FAF3E3', '#292524', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.44,
      fontFamily: "'Lora', 'Playfair Display', serif",
      fontSize: 45,
      fontWeight: 700,
      defaultText: 'Read This Verse Slowly Whenever [color=#9A3412]Your Heart Feels[/color] Heavy and Tired',
      textBg: {
        mode: 'inline-joined',
        color: '#FAF3E3',
        opacity: 0.97,
        radius: 18,
        padX: 28,
        padY: 11,
        padTop: 11,
        padBottom: 11,
      },
    }),
    makeStandardInviteLayer('layer-invite-cream-inline', '奶油暖棕三明治通栏', '#FAF3E3', '#292524', {
      variant: 'sandwich',
      sizing: 'fullWidth',
      w: 1080,
      x: 0,
      radius: 0,
      phoneColor: '#9A3412',
      phoneLayout: 'horizontal',
      phoneInlineGap: 32,
      iconStyle: 'none',
      showDivider: false,
      showChevrons: false,
      padX: 24,
      padY: 18,
      sectionGap: 8,
      fontFamily: "'Lora', 'DM Sans', serif",
      defaultText: 'Message us on WhatsApp at\nto join our FREE online Bible study.',
    }),
  ]),
];

export const BUILTIN_PRESETS: Preset[] = RAW_BUILTIN_PRESETS.map((p) => ({
  ...p,
  isBuiltin: true,
  category: 'system' as const,
}));

export const BUILTIN_PRESET_IDS = new Set<string>(RAW_BUILTIN_PRESETS.map((p) => p.id));

export function isBuiltinPreset(presetOrId: Preset | string | null | undefined): boolean {
  if (!presetOrId) return false;
  if (typeof presetOrId === 'string') {
    return BUILTIN_PRESET_IDS.has(presetOrId);
  }
  return BUILTIN_PRESET_IDS.has(presetOrId.id) || presetOrId.isBuiltin === true;
}

export const DEFAULT_PROJECT_DEFAULTS: ProjectDefaults = {
  presetId: 'orange-default',
  canvasRatio: '9:16',
  longPosition: 'top',
  splitY: 0.5,
  splitFeather: 0,
  longFraming: {
    focusX: 50,
    focusY: 50,
    zoom: 1,
  },
  shortFraming: {
    focusX: 50,
    focusY: 50,
    zoom: 1,
  },
  longVolume: 1,
  longEnhance: { mode: 'none' },
  shortVolume: 0,
  shortIntroOutroVolume: 1.0, // 默认前置开场有声音 (100% 原声)
  shortLoopMode: 'forward', // 默认常规正向循环 (可切换为 'pingpong' 往返乒乓循环)
  shortEnhance: { mode: 'none' },
  bgmVolume: 0.3,
  exportNamePattern: '{index}_{title}',
  shortIntroStart: null,
  shortIntroEnd: null,
  shortLoopStart: null,
  shortLoopEnd: null,
  enableIntro: true,
  enableOutro: true,
  shortTransitionType: 'fade',
  shortTransitionDuration: 0.35,
  pipHookEnabled: false,
  pipHookDuration: 3.0,
  pipHookTransition: 'smooth',
  pipHookTransDuration: 0.4,
  pipHookMuteBase: true,
  fullscreenHookEnabled: false,
  fullscreenHookDuration: 3.0,
  fullscreenHookTransition: 'smooth',
  fullscreenHookTransDuration: 0.4,
  fullscreenHookMuteBase: true,
  introStage: 'slot',
  outroStage: 'slot',
  stageFramingSync: true,
  stageTransition: 'zoom',
  stageTransDuration: 0.5,
};

export function createEmptyRow(overrides?: Partial<Row>): Row {
  const hookEnabled = overrides?.fullscreenHookEnabled ?? overrides?.pipHookEnabled ?? false;
  const hookDuration = overrides?.fullscreenHookDuration ?? overrides?.pipHookDuration ?? 3.0;
  const hookTransition = overrides?.fullscreenHookTransition ?? overrides?.pipHookTransition ?? 'smooth';
  const hookTransDuration = overrides?.fullscreenHookTransDuration ?? overrides?.pipHookTransDuration ?? 0.4;
  const hookMuteBase = overrides?.fullscreenHookMuteBase ?? overrides?.pipHookMuteBase ?? true;

  return {
    id: nanoid(),
    exportName: '',
    longVideo: '',
    longPosition: null,
    longFraming: { focusX: null, focusY: null, zoom: null },
    longVolume: null,
    longEnhance: null,
    enableIntroOutro: null,
    enableIntro: true,
    enableOutro: true,
    shortIntro: '',
    shortIntroStart: null,
    shortIntroEnd: null,
    shortOutro: '',
    shortOutroStart: null,
    shortOutroEnd: null,
    shortIntroOutroVolume: null,
    shortTransitionType: 'fade',
    shortTransitionDuration: 0.35,
    shortLoop: '',
    shortLoopMode: null,
    shortLoopStart: null,
    shortLoopEnd: null,
    shortFraming: { focusX: null, focusY: null, zoom: null },
    shortVolume: null,
    shortEnhance: null,
    shortLoopRight: '',
    shortLoopRightStart: null,
    shortLoopRightEnd: null,
    shortRightFraming: { focusX: null, focusY: null, zoom: null },
    shortRightVolume: null,
    duetBgSource: 'main',
    duetBgColor: '#000000',
    duetWindowY: 360,
    duetWindowH: 1080,
    duetSplitX: 0.5,
    duetSwapVideos: false,
    pipX: 604,
    pipY: 1080,
    pipW: 440,
    pipH: 780,
    pipBorderWidth: 0,
    pipBorderColor: '#ffffff',
    pipSwapVideos: false,
    pipHookEnabled: hookEnabled,
    pipHookDuration: hookDuration,
    pipHookTransition: hookTransition,
    pipHookTransDuration: hookTransDuration,
    pipHookMuteBase: hookMuteBase,
    fullscreenHookEnabled: hookEnabled,
    fullscreenHookDuration: hookDuration,
    fullscreenHookTransition: hookTransition,
    fullscreenHookTransDuration: hookTransDuration,
    fullscreenHookMuteBase: hookMuteBase,
    bgm: '',
    bgmVolume: null,
    presetId: null,
    splitFeather: null,
    texts: { title: '', invite: '' },
    duration: null,
    ...overrides,
  };
}

export const DEFAULT_WATERMARKS: import('./types.js').WatermarkItem[] = [
  {
    id: 'wm-1',
    enabled: true,
    type: 'text',
    text: 'AI Generated #CZ',
    fontSize: 20,
    color: '#FFFFFF',
    textOpacity: 0.8,
    bgColor: '#000000',
    bgOpacity: 0.5,
    position: 'top-right',
    x: 0,
    y: 0,
  },
  {
    id: 'wm-2',
    enabled: false,
    type: 'text',
    text: 'Music generated with Suno AI',
    fontSize: 18,
    color: '#FFFFFF',
    textOpacity: 1.0,
    bgColor: '#000000',
    bgOpacity: 0.5,
    position: 'bottom-left',
    x: 0,
    y: 0,
  },
  {
    id: 'wm-3',
    enabled: false,
    type: 'image',
    imagePath: '',
    imageScale: 100,
    imageAnchor: 'center',
    opacity: 1.0,
    position: 'center',
    x: 0,
    y: 0,
    flipH: false,
    flipV: false,
  },
  {
    id: 'wm-views',
    enabled: false,
    type: 'text',
    text: '👁 8.6 万',
    fontSize: 24,
    color: '#FFFFFF',
    textOpacity: 0.95,
    bgColor: '#000000',
    bgOpacity: 0.55,
    position: 'bottom-left',
    x: 30,
    y: 60,
  },
];

export function createDefaultProject(name = '未命名工程', outputDir = ''): Project {
  const initialRow = createEmptyRow();
  return {
    version: 1,
    name,
    outputDir,
    width: 1080,
    height: 1920,
    fps: 30,
    defaults: { ...DEFAULT_PROJECT_DEFAULTS },
    watermarks: JSON.parse(JSON.stringify(DEFAULT_WATERMARKS)),
    tabs: [
      {
        id: 'tab-default',
        name: '批次1',
        layout: 'split2',
        canvasRatio: '9:16',
        rows: [initialRow],
      },
    ],
    activeTabId: 'tab-default',
  };
}
