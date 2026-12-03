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

/** 官方预设库 6 大风格系列（二级树形分类唯一数据源） */
export const BUILTIN_STYLE_GROUPS: PresetStyleGroupMeta[] = [
  {
    id: 'solid-border',
    label: '经典纯色与边框',
    shortLabel: '纯色边框',
    icon: '🎨',
    accent: '#38bdf8',
    description: '高对比纯色稳妥款、双金线通栏与精致渐变描边框',
  },
  {
    id: 'gradient',
    label: '流光渐变主力',
    shortLabel: '流光渐变',
    icon: '🌈',
    accent: '#fb923c',
    description: '高饱和多段渐变封面，信息流强抓眼起号主力',
  },
  {
    id: 'viral-nobox',
    label: '爆款无框与羽化',
    shortLabel: '无框羽化',
    icon: '🔥',
    accent: '#f87171',
    description: '电影暗幕羽化、粗描边无框大字与欧美突发预警角标',
  },
  {
    id: 'editorial-luxury',
    label: '杂志衬线与高奢',
    shortLabel: '杂志高奢',
    icon: '👑',
    accent: '#fbbf24',
    description: '纽约客羊皮纸、罗马鎏金黑金、勃艮第丝绒与书卷象牙',
  },
  {
    id: 'glass-clean',
    label: '毛玻璃与清透白卡',
    shortLabel: '毛玻璃白卡',
    icon: '🧊',
    accent: '#7dd3fc',
    description: 'iOS 液态毛玻璃、不对称切角左饰条与极简清透白卡',
  },
  {
    id: 'inline-strip',
    label: 'Ins 原生连体条',
    shortLabel: '连体条块',
    icon: '✨',
    accent: '#34d399',
    description: '零外框逐行连体贴纸条，贴近 TikTok / Reels 原生爆款质感',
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
 * 3. 邀约号码卡统一 10s 渐入：start: 10, end: null, fadeIn: 0.3, fadeOut: 0。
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
const UNIFIED_SHADOW = { color: 'rgba(0, 0, 0, 0.34)', blur: 24, x: 0, y: 8 };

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
    shadow: { color: 'rgba(0, 0, 0, 0.36)', blur: 16, x: 0, y: 6 },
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
      'If a Christian Dies in Sin…\nCan They Still Enter the\nKingdom of Heaven?',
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
    shadow: boxEnabled ? UNIFIED_SHADOW : undefined,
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
    variant?: 'dual-pill' | 'phones-first' | 'text-first' | 'sandwich';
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
    : WA_DEFAULT_SHADOW;
  return makeWaCardLayer(id, {
    name,
    defaultText: resolvedDefaultText,
    phones: WA_DEFAULT_PHONES,
    start: options?.start ?? 10,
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
   * 0. 经典纯色与边框系列（索引 0 保留用户常用默认无框纯色 orange-default）
   * ============================================================================ */

  // 1. 琥珀暖金 · 纯色无框圆角 + 暖金胶囊双号卡（默认首选，0px 无边框纯净纯色）
  P('orange-default', '琥珀暖金 · 纯色无框圆角 + 暖金胶囊卡', 'solid-border', ['纯色', '无边框', '暖棕', '圆角', '双层胶囊'], [
    makeStandardTitleLayer('layer-title', '琥珀棕圆角封面卡', '#B5651D', '#FFFFFF', {
      defaultText: 'Why Is God Not Answering\nYour Prayers? 5 Things\nYou Need To Check.',
    }),
    makeStandardInviteLayer('layer-invite', '暖金双层胶囊邀约卡', '#FFFDF7', '#431407', {
      variant: 'dual-pill',
      pillTheme: 'amber-gold',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 2. 珊瑚砖红 · 纯色无框圆角 + 珊瑚胶囊双号卡（0px 无边框纯色）
  P('coral-red-qa', '珊瑚砖红 · 纯色无框圆角 + 珊瑚胶囊卡', 'solid-border', ['纯色', '无边框', '珊瑚红', '圆角', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-coral', '珊瑚红纯色无框封面卡', '#C94A29', '#FFFFFF', {
      defaultText: 'Never Ignore This Warning\nWhen Praying for Your\nFamily Today!',
    }),
    makeStandardInviteLayer('layer-invite-coral', '珊瑚橘双层胶囊邀约卡', '#FFF7F5', '#7C2D12', {
      variant: 'dual-pill',
      pillTheme: 'vivid-coral',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 3. 亮黄黑字 · 纯色无框圆角 + 亮黄黑金胶囊卡（0px 无边框高对比纯色）
  P('bright-yellow-black-hook', '亮黄黑字 · 纯色无框圆角 + 亮黄黑金胶囊', 'solid-border', ['纯色', '无边框', '亮黄', '圆角', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-yellow-black', '亮金黄纯色无框封面卡', '#FACC15', '#09090B', {
      fontSize: 48,
      fontWeight: 900,
      defaultText: 'WAIT! Read This Short\nMessage Before You Give\nUp on Your Prayer!',
    }),
    makeStandardInviteLayer('layer-invite-yellow-black', '亮黄黑金双层胶囊邀约卡', '#09090B', '#F8FAFC', {
      variant: 'dual-pill',
      pillTheme: 'vivid-yellow-dark',
      phoneColor: '#09090B',
    }),
  ]),

  /* ============================================================================
   * 系列一：流光渐变主力（高饱和多段渐变 · 5套）
   * ============================================================================ */

  // 4. 炽焰暖阳 · 琥珀珊瑚流光渐变 + 炽焰胶囊双号卡
  P('sunset-coral-gradient', '炽焰暖阳 · 琥珀珊瑚渐变 + 炽焰胶囊卡', 'gradient', ['渐变', '暖色', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-sunset-coral', '炽焰暖阳流光封面卡', '#EA580C', '#FFFFFF', {
      bgGradient: { type: 'linear', angle: 135, colors: ['#C2410C', '#EA580C', '#F59E0B'] },
      stroke: { color: 'rgba(254, 243, 199, 0.5)', width: 2 },
      fontShadows: [{ x: 0, y: 3, blur: 8, color: 'rgba(67, 20, 7, 0.45)' }],
      defaultText: 'Before the Rapture Happens,\nOnly 2 Warnings Remain for\nEvery Believer Today!',
    }),
    makeStandardInviteLayer('layer-invite-sunset-coral', '炽焰橙金双层胶囊邀约卡', '#FFFBF5', '#7C2D12', {
      variant: 'dual-pill',
      pillTheme: 'sunset-flame',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 2. 极光宝蓝 · 深蓝天青流光渐变 + 宝蓝胶囊双号卡
  P('royal-blue-qa', '极光宝蓝 · 流光渐变 + 宝蓝胶囊卡', 'gradient', ['渐变', '蓝色', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title', '极光宝蓝流光封面卡', '#2563EB', '#FFFFFF', {
      bgGradient: { type: 'linear', angle: 135, colors: ['#1E3A8A', '#2563EB', '#06B6D4'] },
      stroke: { color: 'rgba(186, 230, 253, 0.48)', width: 2 },
      fontShadows: [{ x: 0, y: 3, blur: 8, color: 'rgba(15, 23, 42, 0.45)' }],
      defaultText: 'If a Christian Dies in Sin…\nCan They Still Enter the\nKingdom of Heaven?',
    }),
    makeStandardInviteLayer('layer-invite', '极光天蓝双层胶囊邀约卡', '#F0F9FF', '#0C4A6E', {
      variant: 'dual-pill',
      pillTheme: 'royal-blue',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 3. 翡翠极光 · 森绿薄荷青渐变 + 翠绿胶囊双号卡
  P('emerald-forest-qa', '翡翠极光 · 森绿青渐变 + 翠绿胶囊卡', 'gradient', ['渐变', '绿色', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-emerald', '翡翠极光渐变封面卡', '#059669', '#FFFFFF', {
      bgGradient: { type: 'linear', angle: 135, colors: ['#064E3B', '#059669', '#14B8A6'] },
      stroke: { color: 'rgba(167, 243, 208, 0.48)', width: 2 },
      fontShadows: [{ x: 0, y: 3, blur: 8, color: 'rgba(6, 78, 59, 0.48)' }],
      defaultText: '5 Powerful Bible Verses to\nRead Every Morning for\nGod’s Strength and Peace',
    }),
    makeStandardInviteLayer('layer-invite-emerald', '翡翠极光双层胶囊邀约卡', '#ECFDF5', '#065F46', {
      variant: 'dual-pill',
      pillTheme: 'emerald-green',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 4. 暮光紫霓 · 紫粉流光渐变 + 紫魅胶囊双号卡
  P('amethyst-purple-qa', '暮光紫霓 · 紫粉流光渐变 + 紫魅胶囊卡', 'gradient', ['渐变', '紫色', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-amethyst', '暮光紫粉流光封面卡', '#7C3AED', '#FFFFFF', {
      bgGradient: { type: 'linear', angle: 135, colors: ['#3B0764', '#7C3AED', '#DB2777'] },
      stroke: { color: 'rgba(245, 208, 254, 0.5)', width: 2 },
      fontShadows: [{ x: 0, y: 3, blur: 8, color: 'rgba(59, 7, 100, 0.5)' }],
      defaultText: 'Three Biblical Truths Your\nPastor Rarely Talks About\nDuring Sunday Service',
    }),
    makeStandardInviteLayer('layer-invite-amethyst', '紫魅双层胶囊邀约卡', '#FDF4FF', '#581C87', {
      variant: 'dual-pill',
      pillTheme: 'amethyst-purple',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 5. 玫瑰暮光 · 粉金晚霞渐变 + 粉魅双层胶囊卡
  P('sunset-rose-gold', '玫瑰暮光 · 粉金晚霞渐变 + 粉魅胶囊卡', 'gradient', ['渐变', '粉色', '暖色', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-rose-gold', '玫瑰暮光晚霞渐变封面', '#BE185D', '#FFFFFF', {
      bgGradient: { type: 'linear', angle: 130, colors: ['#831843', '#DB2777', '#F97316'] },
      stroke: { color: 'rgba(254, 215, 170, 0.52)', width: 2 },
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
      fontShadows: [{ x: 0, y: 3, blur: 8, color: 'rgba(80, 7, 36, 0.46)' }],
      defaultText: 'God Heard Every Tear You\nCried in Silence—Here Is\nHis Promise for You',
    }),
    makeStandardInviteLayer('layer-invite-rose-gold', '玫粉双层胶囊邀约卡', '#FFF5F7', '#881337', {
      variant: 'dual-pill',
      pillTheme: 'hot-pink',
      phoneColor: '#FFFFFF',
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
    }),
  ]),

  /* ============================================================================
   * 系列二：经典纯色与边框（高对比稳妥款 · 5套）
   * ============================================================================ */

  // 6. 经典正红 · 纯色白字白边 + 绯红胶囊卡
  P('classic-crimson-solid', '经典正红 · 纯色白边 + 绯红胶囊卡', 'solid-border', ['纯色', '红色', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-crimson-solid', '经典正红纯色白边封面', '#B91C1C', '#FFFFFF', {
      stroke: { color: 'rgba(255, 255, 255, 0.82)', width: 3 },
      fontShadows: [{ x: 0, y: 2, blur: 6, color: 'rgba(69, 10, 10, 0.42)' }],
      defaultText: 'Never Ignore These 3 Signs\nWhen God Is Trying to\nProtect Your Family',
    }),
    makeStandardInviteLayer('layer-invite-crimson-solid', '绯红双层胶囊邀约卡', '#FFF5F6', '#881337', {
      variant: 'dual-pill',
      pillTheme: 'crimson-red',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 7. 皇家深蓝 · 纯色金框 + 电光宝蓝胶囊卡
  P('classic-royal-solid', '皇家深蓝 · 纯色金框 + 宝蓝胶囊卡', 'solid-border', ['纯色', '蓝色', '边框', '金框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-royal-solid', '皇家深蓝纯色金框封面', '#162C5A', '#FFFFFF', {
      stroke: { color: '#F59E0B', width: 3 },
      defaultText: 'Why Did Jesus Say These\nExact Words Before Going\nto the Cross?',
    }),
    makeStandardInviteLayer('layer-invite-royal-solid', '电光宝蓝双层胶囊邀约卡', '#F8FAFF', '#0B25A8', {
      variant: 'dual-pill',
      pillTheme: 'electric-cobalt',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 8. 圣殿午夜 · 上下双金线通栏 + 藏青金号上文下号卡
  P('navy-gold-text-first', '圣殿午夜 · 上下金线通栏 + 藏青金号卡', 'solid-border', ['纯色', '边框', '金线', '通栏', '上文下号'], [
    makeStandardTitleLayer('layer-title-navy-banner', '圣殿午夜双金线通栏封面', '#0F3460', '#FEF3C7', {
      fullWidth: true,
      bgGradient: { type: 'linear', angle: 90, colors: ['#081C3A', '#0F3460', '#081C3A'] },
      stroke: { color: '#F59E0B', width: 4 },
      borderSides: 'top-bottom',
      defaultText: 'When God Truly Chooses You,\nThese Three Unmistakable\nThings Will Happen',
    }),
    makeStandardInviteLayer('layer-invite-navy-text-first', '藏青金号上文下号卡', '#0C234B', '#FFFFFF', {
      variant: 'text-first',
      sizing: 'fixed',
      w: 960,
      x: 60,
      radius: 16,
      phoneColor: '#FACC15',
      chevronColor: '#FACC15',
      cardBorderWidth: 2,
      cardBorderColor: 'rgba(245, 158, 11, 0.45)',
    }),
  ]),

  // 9. 深海通栏 · 宝蓝流光横幅 + 三明治并排双号横幅
  P('sandwich-navy-banner', '深海通栏 · 宝蓝流光横幅 + 横排双号条', 'solid-border', ['渐变', '边框', '通栏', '横排', '三明治'], [
    makeStandardTitleLayer('layer-title-sandwich-banner', '宝蓝流光通栏封面卡', '#1D4ED8', '#FFFFFF', {
      fullWidth: true,
      bgGradient: { type: 'linear', angle: 90, colors: ['#1E3A8A', '#2563EB', '#0284C7'] },
      stroke: { color: 'rgba(186, 230, 253, 0.45)', width: 3 },
      borderSides: 'top-bottom',
      defaultText: 'The One Bible Verse Almost\nEveryone Misinterprets—\nWhat Jesus Actually Meant',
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

  // 10. 流光霓虹框 · 暗夜渐变边 + 极光宝蓝卡（默认关闭边框外发光，按需开启）
  P('neon-frame-dark-focus', '流光霓虹框 · 暗夜渐变边 + 极光宝蓝卡', 'solid-border', ['深色', '边框', '渐变边', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-neon-focus', '暗夜渐变边框封面卡', '#0A0E1E', '#FFFFFF', {
      bgOpacity: 0.92,
      radius: 18,
      stroke: { color: '#38BDF8', width: 4 },
      borderGradient: { type: 'linear', angle: 135, colors: ['#38BDF8', '#818CF8', '#F472B6'] },
      borderGlow: false,
      defaultText: 'Never Do These Five Things\nIf You Truly Want to See\nGod Work in Your Life',
    }),
    makeStandardInviteLayer('layer-invite-neon-focus', '暗夜极光双层胶囊卡', '#0F172A', '#E2E8F0', {
      variant: 'dual-pill',
      pillTheme: 'royal-blue',
      phoneColor: '#FFFFFF',
      cardBorderWidth: 2,
      cardBorderColor: 'rgba(56, 189, 248, 0.55)',
    }),
  ]),

  /* ============================================================================
   * 系列三：爆款无框与电影羽化（高点击短视频视觉 · 4套）
   * ============================================================================ */

  // 11. 电影羽化 · 暗幕柔光衬线 + 曜石鎏金胶囊卡
  P('cinema-feather-band', '电影羽化 · 暗幕柔光衬线 + 曜石鎏金胶囊卡', 'viral-nobox', ['羽化', '深色', '衬线', '通栏', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-cinema-feather', '电影暗幕羽化衬线封面', '#050814', '#F8FAFC', {
      fullWidth: true,
      bgOpacity: 0.88,
      padTop: 50,
      padBottom: 50,
      feather: { enabled: true, dir: 'top-bottom', start: 54, end: 100 },
      deco: {
        enabled: true,
        position: 'top',
        style: 'gradient',
        align: 'center',
        color: '#CA8A04',
        color2: '#FEF08A',
        thickness: 3,
        length: 180,
        gap: 16,
        opacity: 0.9,
      },
      fontFamily: "'Playfair Display', 'Noto Serif', serif",
      fontSize: 50,
      fontWeight: 700,
      lineHeight: 1.3,
      fontShadows: [{ x: 0, y: 4, blur: 16, color: 'rgba(0, 0, 0, 0.9)' }],
      defaultText: 'When God Is Working Silently\nin Your Life, [color=#FDE047]You Will See\nThese 4 Clear Signs[/color]',
    }),
    makeStandardInviteLayer('layer-invite-cinema-feather', '曜石鎏金衬线双层胶囊卡', '#0F172A', '#FEF3C7', {
      variant: 'dual-pill',
      pillTheme: 'obsidian-gold',
      fontFamily: "'Playfair Display', 'Noto Serif', serif",
      phoneColor: '#FDE047',
    }),
  ]),

  // 12. 爆款描边金词 · 无框强冲击 + 亮黄黑金胶囊卡
  P('viral-outline-gold', '爆款描边金词 · 无框强冲击 + 亮黄黑金胶囊', 'viral-nobox', ['无框', '描边', '爆款', '顶标', '双层胶囊'], [
    makeEyebrowBadgeLayer('layer-eyebrow-viral', '悬浮红底顶标', "DON'T SKIP THIS", '#DC2626', '#FFFFFF'),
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
      fontShadows: [
        { x: 0, y: 8, blur: 20, color: 'rgba(0, 0, 0, 0.92)' },
        { x: 0, y: 3, blur: 6, color: 'rgba(0, 0, 0, 0.95)' },
      ],
      defaultText: 'If a Christian Dies in Sin…\nCan They Still Enter\n[color=#FACC15]the Kingdom of Heaven?[/color]',
    }),
    makeStandardInviteLayer('layer-invite-viral-outline', '亮黄黑金双层胶囊邀约卡', '#09090B', '#F8FAFC', {
      variant: 'dual-pill',
      pillTheme: 'vivid-yellow-dark',
      phoneColor: '#09090B',
    }),
  ]),

  // 13. 欧美预警红标 · 炭黑左杠 + 绯红胶囊卡（新增）
  P('breaking-alert-news', '欧美预警红标 · 炭黑左杠 + 绯红胶囊卡', 'viral-nobox', ['预警', '顶标', '左饰条', '深色', '双层胶囊'], [
    makeEyebrowBadgeLayer('layer-eyebrow-breaking', '突发预警红标', '● URGENT WARNING', '#DC2626', '#FFFFFF', {
      bgGradient: { type: 'linear', angle: 90, colors: ['#B91C1C', '#EF4444'] },
      radius: 8,
      align: 'left',
      x: 50,
      w: 440,
      anchorOffsetY: -186,
      fontFamily: "'Oswald', 'Montserrat', sans-serif",
      fontSize: 26,
    }),
    makeStandardTitleLayer('layer-title-breaking', '炭黑红边预警封面卡', '#0C0F18', '#FFFFFF', {
      bgOpacity: 0.94,
      radius: 16,
      radii: [4, 18, 18, 18],
      padLeft: 78,
      padRight: 44,
      deco: {
        enabled: true,
        position: 'left',
        style: 'solid',
        align: 'center',
        color: '#EF4444',
        color2: '#DC2626',
        thickness: 14,
        length: 0,
        gap: 24,
        opacity: 1,
      },
      fontFamily: "'Oswald', 'Barlow Condensed', sans-serif",
      fontSize: 50,
      fontWeight: 700,
      lineHeight: 1.22,
      fontLetterSpacing: 0.6,
      fontAlign: 'left',
      fontTransform: 'uppercase',
      defaultText: 'Before the Rapture Happens,\n[color=#FDE047]Only 2 Warnings[/color] Remain for\nEvery Believer Today!',
    }),
    makeStandardInviteLayer('layer-invite-breaking', '绯红双层胶囊邀约卡', '#FFF5F6', '#881337', {
      variant: 'dual-pill',
      pillTheme: 'crimson-red',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 14. 极简无框大字 · 纯净重投影 + 暗夜极简卡（新增）
  P('minimal-shadow-nobox', '极简无框大字 · 纯净重投影 + 暗夜极简卡', 'viral-nobox', ['无框', '极简', '重投影', '单卡'], [
    makeStandardTitleLayer('layer-title-minimal-nobox', '极简无框重投影主标题', '#000000', '#FFFFFF', {
      boxEnabled: false,
      bgOpacity: 0,
      fontFamily: "'Bricolage Grotesque', 'DM Sans', sans-serif",
      fontSize: 52,
      fontWeight: 800,
      lineHeight: 1.24,
      fontShadows: [
        { x: 0, y: 6, blur: 22, color: 'rgba(0, 0, 0, 0.92)' },
        { x: 0, y: 2, blur: 8, color: 'rgba(0, 0, 0, 0.95)' },
      ],
      defaultText: 'When You Pray With All Your\nHeart, [color=#FDE68A]God Always Moves[/color]\nBehind the Scenes',
    }),
    makeStandardInviteLayer('layer-invite-minimal-nobox', '极简暗夜微边上号卡', '#0F172A', '#F8FAFC', {
      variant: 'phones-first',
      fontFamily: "'DM Sans', 'Inter', sans-serif",
      phoneColor: '#FFFFFF',
      chevronColor: '#38BDF8',
      radius: 18,
      cardBorderWidth: 1.5,
      cardBorderColor: 'rgba(255, 255, 255, 0.25)',
    }),
  ]),

  // 15. 白雾柔光横带 · 左右双向羽化 + 宝蓝胶囊卡（欧美多格爆款同款白底左右淡出羽化）
  P('white-mist-bilateral-feather', '白雾柔光横带 · 左右双向羽化 + 宝蓝胶囊卡', 'viral-nobox', ['羽化', '左右羽化', '亮底', '通栏', '双层胶囊'], [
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
      fontShadows: [{ x: 0, y: 2, blur: 6, color: 'rgba(255, 255, 255, 0.85)' }],
      defaultText: 'Can Christians Really Drink\nAlcohol? The Bible Clarifies\n3 Essential Truths!',
    }),
    makeStandardInviteLayer('layer-invite-white-mist-feather', '亮钴宝蓝白底双层胶囊卡', '#F8FAFF', '#0B25A8', {
      variant: 'dual-pill',
      pillTheme: 'electric-cobalt',
      phoneColor: '#FFFFFF',
    }),
  ]),

  /* ============================================================================
   * 系列四：杂志衬线与高奢圣殿（高级编辑质感 · 4套）
   * ============================================================================ */

  // 15. 暖羊皮纸 · 纽约客杂志衬线 + 香槟鎏金胶囊卡
  P('parchment-ny-editorial', '暖羊皮纸 · 纽约客杂志衬线 + 香槟金胶囊', 'editorial-luxury', ['杂志', '衬线', '亮底', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-parchment', '暖羊皮纸杂志衬线封面', '#FAF6EE', '#1F1812', {
      bgGradient: { type: 'linear', angle: 160, colors: ['#FCF9F2', '#F3EAD8'] },
      radius: 14,
      padTop: 34,
      padBottom: 38,
      stroke: { color: 'rgba(154, 107, 50, 0.42)', width: 2 },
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
      defaultText: '5 Powerful Bible Verses to\nRead Every Morning for\n[color=#9A3412]God’s Strength & Peace[/color]',
    }),
    makeStandardInviteLayer('layer-invite-parchment', '香槟鎏金衬线双层胶囊卡', '#FFFDF7', '#292524', {
      variant: 'dual-pill',
      pillTheme: 'champagne-gold',
      fontFamily: "'Lora', 'DM Serif Display', serif",
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 16. 圣殿黑金 · 罗马鎏金渐变字 + 曜石黑金衬线胶囊卡
  P('obsidian-gold-vip', '圣殿黑金 · 罗马鎏金字 + 黑金衬线胶囊', 'editorial-luxury', ['黑金', '衬线', '边框', '金属字', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-obsidian', '圣殿黑金罗马鎏金封面卡', '#0B0E17', '#FDE047', {
      bgGradient: { type: 'linear', angle: 155, colors: ['#0B0E17', '#171D30', '#0B0E17'] },
      stroke: { color: 'rgba(234, 179, 8, 0.72)', width: 3 },
      borderSides: 'top-bottom',
      radius: 10,
      fontFamily: "'Cinzel', 'Playfair Display', serif",
      fontSize: 44,
      fontWeight: 700,
      lineHeight: 1.32,
      fontLetterSpacing: 1.2,
      fontTransform: 'uppercase',
      fontGradient: { type: 'linear', angle: 180, colors: ['#FEF9C3', '#FDE047', '#CA8A04'] },
      defaultText: 'There Is a Prayer That Is\nPrayed Only Once a Year—\nAnd Today Is That Day',
    }),
    makeStandardInviteLayer('layer-invite-obsidian', '曜石黑金衬线双层胶囊卡', '#0F172A', '#FEF3C7', {
      variant: 'dual-pill',
      pillTheme: 'obsidian-gold',
      fontFamily: "'Playfair Display', 'Cinzel', serif",
      phoneColor: '#FDE047',
    }),
  ]),

  // 17. 勃艮第丝绒 · 复古香槟缝线 + 勃艮第鎏金胶囊卡
  P('wine-champagne-gold', '勃艮第丝绒 · 香槟内缝线 + 勃艮第金胶囊', 'editorial-luxury', ['丝绒', '缝线', '衬线', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-wine-gold', '勃艮第丝绒香槟缝线封面卡', '#5B0D22', '#FDF6E9', {
      bgGradient: { type: 'linear', angle: 135, colors: ['#3B0714', '#6B1028', '#450A19'] },
      stroke: { color: 'rgba(253, 230, 138, 0.48)', width: 2 },
      stitchBorder: true,
      stitchBorderColor: 'rgba(253, 230, 138, 0.65)',
      fontFamily: "'Lora', 'Playfair Display', serif",
      fontSize: 46,
      fontWeight: 700,
      lineHeight: 1.3,
      defaultText: 'When You Need God’s Help,\nKeep These [color=#FDE047]7 Promises[/color]\nClose to Your Heart',
    }),
    makeStandardInviteLayer('layer-invite-wine-gold', '勃艮第鎏金双层胶囊卡', '#4C0519', '#FDF6E9', {
      variant: 'dual-pill',
      pillTheme: 'burgundy-gold',
      fontFamily: "'Lora', 'Playfair Display', serif",
      phoneColor: '#FDE047',
    }),
  ]),

  // 18. 奶油象牙 · 书卷金线封面 + 香槟鎏金衬线胶囊卡
  P('ivory-espresso-editorial', '奶油象牙 · 书卷金线封面 + 香槟金胶囊', 'editorial-luxury', ['亮底', '衬线', '装饰线', '书卷', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-ivory-espresso', '奶油象牙金线书卷封面卡', '#FFFBEB', '#292524', {
      bgGradient: { type: 'linear', angle: 180, colors: ['#FFFDF7', '#FEF3C7'] },
      stroke: { color: 'rgba(217, 119, 6, 0.35)', width: 2 },
      deco: {
        enabled: true,
        position: 'bottom',
        style: 'gradient',
        align: 'center',
        color: '#F59E0B',
        color2: '#B45309',
        thickness: 5,
        length: 260,
        gap: 14,
        opacity: 0.9,
      },
      fontFamily: "'Playfair Display', 'Noto Serif', serif",
      fontSize: 46,
      fontWeight: 700,
      defaultText: '3 Quiet Morning Habits That\nInvite God’s Peace and Grace\nDirectly Into Your Home',
    }),
    makeStandardInviteLayer('layer-invite-ivory-espresso', '香槟鎏金衬线双层胶囊卡', '#FFFDF7', '#292524', {
      variant: 'dual-pill',
      pillTheme: 'champagne-gold',
      fontFamily: "'Playfair Display', 'Noto Serif', serif",
      phoneColor: '#FFFFFF',
    }),
  ]),

  /* ============================================================================
   * 系列五：毛玻璃与清透白卡（现代清爽极简 · 5套）
   * ============================================================================ */

  // 19. 暗夜液态毛玻璃 · iOS 极简 + 鲜翠清透胶囊卡
  P('frosted-glass-modern', '暗夜液态毛玻璃 · iOS 极简 + 鲜翠清透胶囊', 'glass-clean', ['毛玻璃', '暗底', '极简', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-frosted', '暗夜液态毛玻璃封面卡', '#0F172A', '#FFFFFF', {
      bgOpacity: 0.54,
      radius: 22,
      backdropBlur: { enabled: true, amount: 20 },
      stroke: { color: 'rgba(255, 255, 255, 0.38)', width: 2 },
      fontFamily: "'Bricolage Grotesque', 'Inter', sans-serif",
      fontShadows: [{ x: 0, y: 3, blur: 10, color: 'rgba(0, 0, 0, 0.55)' }],
      defaultText: 'Why Has God Not Answered\nYour Prayers Yet? [color=#7DD3FC]4 Signs[/color]\nYou Should Never Miss',
    }),
    makeStandardInviteLayer('layer-invite-frosted', '鲜翠清透双层胶囊邀约卡', '#FFFFFF', '#0F172A', {
      variant: 'dual-pill',
      pillTheme: 'fresh-whatsapp',
      phoneColor: '#FFFFFF',
      fontFamily: "'Inter', 'DM Sans', sans-serif",
    }),
  ]),

  // 20. 奶霜毛玻璃 · 柔光珍珠白 + 冰川天青胶囊卡
  P('pearl-frosted-glass', '奶霜毛玻璃 · 柔光珍珠白 + 冰川天青胶囊', 'glass-clean', ['毛玻璃', '亮底', '极简', '边框', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-pearl-glass', '奶霜毛玻璃珍珠白封面', '#F8FAFC', '#0F172A', {
      bgOpacity: 0.84,
      radius: 24,
      backdropBlur: { enabled: true, amount: 18 },
      stroke: { color: 'rgba(255, 255, 255, 0.92)', width: 2.5 },
      fontFamily: "'DM Sans', 'Inter', sans-serif",
      defaultText: 'One Morning Habit That\nBrings [color=#1D4ED8]Instant Peace[/color] to\nEvery Troubled Heart',
    }),
    makeStandardInviteLayer('layer-invite-pearl-glass', '冰川天青双层胶囊邀约卡', '#ECFEFF', '#155E75', {
      variant: 'dual-pill',
      pillTheme: 'cyan-teal',
      phoneColor: '#FFFFFF',
      fontFamily: "'DM Sans', 'Inter', sans-serif",
    }),
  ]),

  // 21. 清透切角白卡 · 渐变左饰条杂志风 + 白底宝蓝胶囊卡
  P('ice-blue-navy-clean', '清透切角白卡 · 渐变左饰条 + 宝蓝胶囊卡', 'glass-clean', ['亮底', '左饰条', '切角', '极简', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-ice-blue', '清透切角白卡左饰条封面', '#EFF6FF', '#0F2557', {
      bgGradient: { type: 'linear', angle: 135, colors: ['#FFFFFF', '#EFF6FF'] },
      radii: [8, 28, 28, 8],
      stroke: { color: '#BFDBFE', width: 2 },
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
      fontAlign: 'left',
      padLeft: 82,
      padRight: 44,
      deco: {
        enabled: true,
        position: 'left',
        style: 'gradient',
        align: 'center',
        color: '#2563EB',
        color2: '#06B6D4',
        thickness: 12,
        length: 0,
        gap: 24,
        opacity: 1,
      },
      defaultText: 'Stop Praying While Lying in\nBed: [color=#0284C7]Three Important Reasons[/color]\nEvery Christian Should Know',
    }),
    makeStandardInviteLayer('layer-invite-ice-blue', '纯白宝蓝双层胶囊邀约卡', '#FFFFFF', '#0B256E', {
      variant: 'dual-pill',
      pillTheme: 'white-royal',
      phoneColor: '#1D4ED8',
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
    }),
  ]),

  // 22. 圣光白卡 · 暖金光晕白底（专用可选光晕款）
  P('white-navy-amber-glow', '圣光白卡 · 暖金光晕白底 + 暖金上号卡', 'glass-clean', ['亮底', '光晕', '单卡'], [
    makeStandardTitleLayer('layer-title-white-glow', '纯白底暖金背光封面卡', '#FFFFFF', '#0B257A', {
      radius: 14,
      w: 940,
      fontSize: 44,
      defaultText:
        'The 3 Things the Devil Fears Most\nHearing You Say at Home—The\n3rd One Has the Most Power!',
      boxShadows: [
        { x: 0, y: 0, blur: 24, color: 'rgba(249, 115, 22, 0.92)' },
        { x: 0, y: 6, blur: 48, color: 'rgba(234, 88, 12, 0.68)' },
      ],
    }),
    makeStandardInviteLayer('layer-invite-white-glow', '纯白底暖金背光上号卡', '#FFFFFF', '#0B257A', {
      variant: 'phones-first',
      phoneColor: '#0B257A',
      radius: 14,
      boxShadows: [
        { x: 0, y: 0, blur: 22, color: 'rgba(249, 115, 22, 0.92)' },
        { x: 0, y: 4, blur: 46, color: 'rgba(234, 88, 12, 0.72)' },
      ],
    }),
  ]),

  // 23. 极简冷灰白卡 · 细框无压迫 + 极简绿标卡（新增）
  P('minimal-slate-white', '极简冷灰白卡 · 细框无压迫 + 极简绿标卡', 'glass-clean', ['纯色', '亮底', '边框', '极简', '单卡'], [
    makeStandardTitleLayer('layer-title-minimal-white', '极简冷灰细框纯白封面', '#FFFFFF', '#0F172A', {
      radius: 18,
      stroke: { color: '#CBD5E1', width: 2 },
      fontFamily: "'Inter', 'DM Sans', sans-serif",
      fontSize: 45,
      defaultText: 'The Simple Evening Prayer\nThat Brings Calm and Deep\nPeace Before You Sleep',
    }),
    makeStandardInviteLayer('layer-invite-minimal-white', '极简白底绿标上号卡', '#FFFFFF', '#334155', {
      variant: 'phones-first',
      fontFamily: "'Inter', 'DM Sans', sans-serif",
      phoneColor: '#0F172A',
      chevronColor: '#10B981',
      iconStyle: 'whatsapp-clean',
      radius: 18,
      cardBorderWidth: 1.5,
      cardBorderColor: '#CBD5E1',
    }),
  ]),

  /* ============================================================================
   * 系列六：Ins 原生连体条块（自然流高转化 · 5套）
   * ============================================================================ */

  // 24. Ins 连体纯白条 · 红词划重点 + 鲜红白底胶囊卡
  P('inline-white-black-editorial', 'Ins 连体纯白条 · 红词重点 + 鲜红白底胶囊', 'inline-strip', ['连体', '无框', '亮底', 'Ins', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-inline-white', 'Ins 连体纯白红词封面', '#FFFFFF', '#111827', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.42,
      fontFamily: "'Bricolage Grotesque', 'DM Sans', sans-serif",
      fontSize: 46,
      fontWeight: 800,
      defaultText: '3 Unmistakable Signs God\nIs [color=#DC2626]Shifting Your Season[/color]\nRight Now',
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
    makeStandardInviteLayer('layer-invite-inline-white', '鲜红白底双层胶囊邀约卡', '#FFF5F6', '#1E293B', {
      variant: 'dual-pill',
      pillTheme: 'crimson-red',
      phoneColor: '#FFFFFF',
      fontFamily: "'DM Sans', 'Inter', sans-serif",
    }),
  ]),

  // 25. 黑黄高能连体条 · 顶标视觉炸弹 + 亮黄黑金胶囊卡
  P('inline-yellow-black-impact', '黑黄高能连体条 · 顶标炸弹 + 亮黄黑金胶囊', 'inline-strip', ['连体', '无框', '黄色', '顶标', '双层胶囊'], [
    makeEyebrowBadgeLayer('layer-eyebrow-yellow', '黑底亮黄顶标', 'READ THIS CAREFULLY', '#09090B', '#FDE047', {
      stroke: { color: '#FDE047', width: 2 },
      radius: 8,
      anchorOffsetY: -196,
      fontSize: 25,
    }),
    makeStandardTitleLayer('layer-title-inline-yellow', '高能亮黄连体条块封面', '#FDE047', '#09090B', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.44,
      fontFamily: "'Archivo Black', 'Montserrat', sans-serif",
      fontSize: 42,
      fontWeight: 400,
      fontTransform: 'uppercase',
      defaultText: 'Stop Ignoring This Short\nPrayer Before Going to\nSleep Tonight!',
      textBg: {
        mode: 'inline-joined',
        color: '#FDE047',
        opacity: 1,
        radius: 14,
        padX: 28,
        padY: 11,
        padTop: 11,
        padBottom: 11,
      },
    }),
    makeStandardInviteLayer('layer-invite-inline-yellow', '亮黄黑金双层胶囊邀约卡', '#09090B', '#F8FAFC', {
      variant: 'dual-pill',
      pillTheme: 'vivid-yellow-dark',
      phoneColor: '#09090B',
    }),
  ]),

  // 26. 莫兰迪松针绿 · 奶油治愈连体条 + 翡翠青碧胶囊卡
  P('sage-organic-inline', '莫兰迪松针绿 · 奶油治愈连体条 + 翡翠胶囊', 'inline-strip', ['连体', '无框', '绿色', '衬线', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-sage-inline', '松针森绿奶油连体封面', '#1B3B34', '#F7F3E8', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.44,
      fontFamily: "'Young Serif', 'Lora', serif",
      fontSize: 45,
      fontWeight: 400,
      defaultText: 'God Never Leaves You\nWalking [color=#FDE68A]Through the Storm[/color]\nAll By Yourself',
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
    makeStandardInviteLayer('layer-invite-sage-inline', '翡翠青碧双层胶囊邀约卡', '#ECFDF5', '#065F46', {
      variant: 'dual-pill',
      pillTheme: 'emerald-green',
      phoneColor: '#FFFFFF',
      fontFamily: "'Lora', 'DM Sans', serif",
    }),
  ]),

  // 27. 极黑鎏金连体条 · 暗夜吸睛 + 曜石黑金胶囊卡
  P('obsidian-gold-inline', '极黑鎏金连体条 · 暗夜吸睛 + 黑金胶囊', 'inline-strip', ['连体', '无框', '黑金', '深色', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-obsidian-inline', '极黑鎏金连体条封面', '#090D16', '#FFFFFF', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.42,
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
      fontSize: 46,
      fontWeight: 800,
      defaultText: 'When God Closes One Door,\nHe Is Preparing [color=#FDE047]Something\nFar Greater[/color] Ahead',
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
    makeStandardInviteLayer('layer-invite-obsidian-inline', '曜石黑金双层胶囊邀约卡', '#0F172A', '#F8FAFC', {
      variant: 'dual-pill',
      pillTheme: 'obsidian-gold',
      fontFamily: "'DM Sans', 'Montserrat', sans-serif",
      phoneColor: '#FDE047',
    }),
  ]),

  // 28. 暖奶油咖字连体条 · 温柔书卷 + 香槟鎏金胶囊
  P('butter-cream-inline', '暖奶油咖字连体条 · 温柔书卷 + 香槟金胶囊', 'inline-strip', ['连体', '无框', '暖色', '衬线', '双层胶囊'], [
    makeStandardTitleLayer('layer-title-cream-inline', '暖奶油咖字连体封面', '#FAF3E3', '#292524', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.44,
      fontFamily: "'Lora', 'Playfair Display', serif",
      fontSize: 45,
      fontWeight: 700,
      defaultText: 'Read This Verse Slowly\nWhenever [color=#9A3412]Your Heart Feels[/color]\nHeavy and Tired',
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
    makeStandardInviteLayer('layer-invite-cream-inline', '香槟鎏金衬线双层胶囊卡', '#FFFDF7', '#292524', {
      variant: 'dual-pill',
      pillTheme: 'champagne-gold',
      phoneColor: '#FFFFFF',
      fontFamily: "'Lora', 'DM Sans', serif",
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
