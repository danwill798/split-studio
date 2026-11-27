import { nanoid } from 'nanoid';
import { Project, ProjectDefaults, Preset, Row, MediaLayer } from './types.js';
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

/**
 * 内置模板 = BASE_TEXT_LAYER（text-layer.ts 里唯一的出厂参数）+ 少量差异补丁。
 * 统一规范（针对欧美与非洲圣经查经/见证/问答爆款短视频调优）：
 * 1. 纯净无边框蒙版：所有内置卡片背景均不带多余边框 (0px border)，采用统一 16px 圆角（或 1080px 全宽通栏）+ 柔和深邃投影。
 * 2. 默认跟随分界线居中：所有标题卡 (0~8s) 与邀约号码卡默认全部开启 anchor: 'split', anchorBias: 'center'，水平居中。
 * 3. 邀约号码卡统一 10s 渐入：无论是原生可编辑蒙版卡还是真透明 PNG 卡，统一默认 start: 10, end: null, fadeIn: 0.3, fadeOut: 0。
 */
const BUILTIN_TS = '2026-01-01T00:00:00.000Z';
const T = makeTextLayer;
const P = (id: string, name: string, layers: Preset['layers']): Preset => ({
  id,
  name,
  updatedAt: BUILTIN_TS,
  layers,
});

const UNIFIED_FONT_FAMILY = "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif";
const UNIFIED_SHADOW = { color: 'rgba(0, 0, 0, 0.34)', blur: 24, x: 0, y: 8 };

/** 生成标准 0~8s 跟随分界线居中的纯净无边框（或逐行条状）可编辑蒙版标题卡 */
function makeStandardTitleLayer(
  id: string,
  name: string,
  bgColor: string,
  textColor = '#FFFFFF',
  options?: {
    fullWidth?: boolean;
    radius?: number;
    defaultText?: string;
    bgGradient?: { type: 'linear' | 'radial'; angle: number; colors: string[] } | null;
    boxShadows?: { x: number; y: number; blur: number; color: string }[];
    boxEnabled?: boolean;
    bgOpacity?: number;
    stroke?: { color: string; width: number };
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
    fontSize?: number;
    lineHeight?: number;
    fontWeight?: number;
  }
) {
  const isFull = Boolean(options?.fullWidth);
  const w = isFull ? 1080 : (options?.w ?? 1000);
  const x = isFull ? 0 : Math.round((1080 - w) / 2);
  const boxEnabled = options?.boxEnabled ?? true;
  return T(id, {
    name,
    slot: 'title',
    defaultText:
      options?.defaultText ||
      'Why Is God Not Answering Your Prayers?\n5 Things You Need To Check.',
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
    radius: isFull ? 0 : (options?.radius ?? 16),
    paddingX: isFull ? 60 : boxEnabled ? 48 : 36,
    paddingY: boxEnabled ? 30 : 18,
    padTop: boxEnabled ? 30 : 18,
    padBottom: boxEnabled ? 30 : 18,
    padLeft: isFull ? 60 : boxEnabled ? 48 : 36,
    padRight: isFull ? 60 : boxEnabled ? 48 : 36,
    sizing: 'autoHeight',
    growFrom: 'center',
    overflow: 'visible',
    shadow: boxEnabled ? UNIFIED_SHADOW : undefined,
    boxShadows: options?.boxShadows,
    stroke: options?.stroke,
    textBg: options?.textBg ?? null,
    font: {
      family: UNIFIED_FONT_FAMILY,
      size: options?.fontSize ?? 48,
      minSize: 24,
      weight: options?.fontWeight ?? 800,
      color: textColor,
      lineHeight: options?.lineHeight ?? 1.28,
      letterSpacing: 0,
      align: 'center',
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
    fontFamily: UNIFIED_FONT_FAMILY,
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
    iconGap: isPill ? 16 : 16,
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
   * 0. 默认首选 + 系列四：经典高饱和彩卡 & 双层胶囊系列
   * ============================================================================ */

  // 1. 琥珀暖金 · 圆角封面 + 暖金胶囊双号卡 (默认首选，保留索引 0 以兼容 Root/resolve)
  P('orange-default', '琥珀暖金 · 圆角封面 + 胶囊双号卡', [
    makeStandardTitleLayer('layer-title', '琥珀棕圆角封面卡', '#B5651D', '#FFFFFF', {
      defaultText: 'Why Is God Not Answering Your Prayers?\n5 Things You Need To Check.',
    }),
    makeStandardInviteLayer('layer-invite', '暖金双层胶囊邀约卡', '#FFFDF7', '#431407', {
      variant: 'dual-pill',
      pillTheme: 'amber-gold',
      phoneColor: '#FFFFFF',
    }),
  ]),

  /* ============================================================================
   * 系列一：浅底深字高对比系列 (Light Bg + Dark Ink Text · 6套)
   * ============================================================================ */

  // 2. 圣光白卡 · 暖金背光封面 + 圣光白底上号卡
  P('white-navy-amber-glow', '圣光白卡 · 暖金背光白底深蓝字 + 上号卡', [
    makeStandardTitleLayer('layer-title-white-glow', '纯白底暖金背光封面卡', '#FFFFFF', '#0B257A', {
      radius: 8,
      w: 940,
      fontSize: 44,
      defaultText:
        'The 3 Things the Devil Fears Most\nHearing You Say at Home—The\n3rd One Has the Most Power!',
      boxShadows: [
        { x: 0, y: 0, blur: 22, color: 'rgba(249, 115, 22, 0.92)' },
        { x: 0, y: 4, blur: 46, color: 'rgba(234, 88, 12, 0.72)' },
      ],
    }),
    makeStandardInviteLayer('layer-invite-white-glow', '纯白底暖金背光上号卡', '#FFFFFF', '#0B257A', {
      variant: 'phones-first',
      phoneColor: '#0B257A',
      radius: 8,
      boxShadows: [
        { x: 0, y: 0, blur: 22, color: 'rgba(249, 115, 22, 0.92)' },
        { x: 0, y: 4, blur: 46, color: 'rgba(234, 88, 12, 0.72)' },
      ],
    }),
  ]),

  // 3. 奶白浅金 · 咖啡墨字封面 + 象牙暖金胶囊卡
  P('ivory-espresso-editorial', '奶白浅金 · 米白深咖封面 + 象牙暖金胶囊卡', [
    makeStandardTitleLayer('layer-title-ivory-espresso', '象牙米白深咖墨字封面卡', '#FFFBEB', '#292524', {
      stroke: { color: '#FDE68A', width: 2 },
      defaultText: '3 Quiet Habits That Attract\nGod’s Peace Into Your Home.',
    }),
    makeStandardInviteLayer('layer-invite-ivory-espresso', '象牙暖金白底胶囊邀约卡', '#FFFFFF', '#292524', {
      variant: 'dual-pill',
      pillTheme: 'white-gold',
      phoneColor: '#9A3412',
    }),
  ]),

  // 4. 亮黄黑字 · 高能钩子封面 + 黑底亮黄上号卡
  P('bright-yellow-black-hook', '亮黄黑字 · 高能吸睛封面 + 黑金上号卡', [
    makeStandardTitleLayer('layer-title-yellow-black', '亮金黄底纯黑粗字封面卡', '#FACC15', '#09090B', {
      fontSize: 50,
      fontWeight: 900,
      defaultText: 'WAIT! Read This Before\nYou Give Up on Your Prayer!',
    }),
    makeStandardInviteLayer('layer-invite-yellow-black', '黑底亮黄双号邀约卡', '#09090B', '#FAFAFA', {
      variant: 'phones-first',
      phoneColor: '#FACC15',
      chevronColor: '#FACC15',
      radius: 16,
      cardBorderWidth: 1,
      cardBorderColor: 'rgba(250, 204, 21, 0.45)',
    }),
  ]),

  // 5. 纯白宝蓝 · 浅蓝底藏青字 + 白底宝蓝胶囊卡
  P('ice-blue-navy-clean', '纯白宝蓝 · 冰蓝藏青封面 + 白底宝蓝胶囊卡', [
    makeStandardTitleLayer('layer-title-ice-blue', '冰川浅蓝藏青字封面卡', '#EFF6FF', '#1E3A8A', {
      stroke: { color: '#BFDBFE', width: 2 },
      defaultText: 'Why God Allowed That Delay:\n4 Blessings Hidden in Waiting.',
    }),
    makeStandardInviteLayer('layer-invite-ice-blue', '纯白宝蓝双层胶囊邀约卡', '#FFFFFF', '#0B256E', {
      variant: 'dual-pill',
      pillTheme: 'white-royal',
      phoneColor: '#1D4ED8',
    }),
  ]),

  // 6. 纯白翠绿 · 薄荷森绿封面 + 白底翠绿胶囊卡
  P('mint-sage-forest', '纯白翠绿 · 薄荷森绿封面 + 白底翠绿胶囊卡', [
    makeStandardTitleLayer('layer-title-mint-sage', '薄荷浅绿深森字封面卡', '#ECFDF5', '#064E3B', {
      stroke: { color: '#A7F3D0', width: 2 },
      defaultText: '5 Psalms to Read Every Morning\nfor Strength and Protection.',
    }),
    makeStandardInviteLayer('layer-invite-mint-sage', '纯白翠绿双层胶囊邀约卡', '#FFFFFF', '#064E3B', {
      variant: 'dual-pill',
      pillTheme: 'white-emerald',
      phoneColor: '#047857',
    }),
  ]),

  // 7. 柔粉玫瑰 · 勃艮第酒红字封面 + 柔粉酒红上号卡
  P('blush-rose-wine', '柔粉玫瑰 · 浅粉底酒红字 + 柔粉上号卡', [
    makeStandardTitleLayer('layer-title-blush-wine', '柔雾浅粉酒红字封面卡', '#FFF1F2', '#881337', {
      stroke: { color: '#FECDD3', width: 2 },
      defaultText: 'God Sees Every Tear You Cry:\nHere Is His Promise to You.',
    }),
    makeStandardInviteLayer('layer-invite-blush-wine', '柔粉酒红上号下文卡', '#FFF1F2', '#4C0519', {
      variant: 'phones-first',
      phoneColor: '#9F1239',
      chevronColor: '#9F1239',
      radius: 16,
      cardBorderWidth: 1,
      cardBorderColor: '#FECDD3',
    }),
  ]),

  /* ============================================================================
   * 系列二：逐行条状连体封面系列 (Inline-Joined Bars · 3套)
   * ============================================================================ */

  // 8. 逐行白条 · 纯黑杂志字 + 极简纯白双层胶囊卡
  P('inline-white-black-editorial', '逐行白条 · 纯黑杂志封面 + 极简白胶囊卡', [
    makeStandardTitleLayer('layer-title-inline-white', '逐行纯白条块黑字封面', '#FFFFFF', '#0F172A', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.38,
      fontSize: 48,
      fontWeight: 900,
      defaultText: '3 Signs God Is Shifting\nYour Season Right Now',
      textBg: {
        mode: 'inline-joined',
        color: '#FFFFFF',
        opacity: 1,
        radius: 16,
        padX: 28,
        padY: 12,
        padTop: 12,
        padBottom: 12,
      },
    }),
    makeStandardInviteLayer('layer-invite-inline-white', '极简纯白胶囊邀约卡', '#FFFFFF', '#1E293B', {
      variant: 'dual-pill',
      pillTheme: 'minimal-white',
      phoneColor: '#0F172A',
    }),
  ]),

  // 9. 逐行黄条 · 爆款黑体字 + 黑底黄号上号卡
  P('inline-yellow-black-impact', '逐行黄条 · 亮黄黑字条块 + 黑金上号卡', [
    makeStandardTitleLayer('layer-title-inline-yellow', '逐行亮黄条块黑字封面', '#FACC15', '#09090B', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.38,
      fontSize: 48,
      fontWeight: 900,
      defaultText: 'Stop Ignoring This Prayer\nBefore Going to Bed Tonight!',
      textBg: {
        mode: 'inline-joined',
        color: '#FACC15',
        opacity: 1,
        radius: 16,
        padX: 28,
        padY: 12,
        padTop: 12,
        padBottom: 12,
      },
    }),
    makeStandardInviteLayer('layer-invite-inline-yellow', '曜黑亮黄字上号卡', '#18181B', '#F4F4F5', {
      variant: 'phones-first',
      phoneColor: '#FACC15',
      chevronColor: '#FACC15',
      radius: 14,
      cardBorderWidth: 1,
      cardBorderColor: 'rgba(250, 204, 21, 0.4)',
    }),
  ]),

  // 10. 逐行藏青 · 鎏金重点字 + 藏青金号上文下号卡
  P('inline-navy-gold-luxury', '逐行藏青 · 鎏金条块封面 + 藏青金号卡', [
    makeStandardTitleLayer('layer-title-inline-navy', '逐行藏青条块鎏金封面', '#0F172A', '#FDE047', {
      boxEnabled: false,
      bgOpacity: 0,
      lineHeight: 1.38,
      fontSize: 48,
      fontWeight: 800,
      defaultText: 'What Happens in Heaven\nWhen You Whisper Jesus?',
      textBg: {
        mode: 'inline-joined',
        color: '#0F172A',
        opacity: 1,
        radius: 16,
        padX: 28,
        padY: 12,
        padTop: 12,
        padBottom: 12,
      },
    }),
    makeStandardInviteLayer('layer-invite-inline-navy', '藏青金号上文下号卡', '#0F172A', '#F8FAFC', {
      variant: 'text-first',
      sizing: 'fixed',
      w: 940,
      x: 70,
      radius: 16,
      phoneColor: '#FACC15',
      chevronColor: '#FACC15',
      cardBorderWidth: 1,
      cardBorderColor: 'rgba(250, 204, 21, 0.3)',
    }),
  ]),

  /* ============================================================================
   * 系列三：暗黑鎏金高奢系列 (Dark Luxury Gold-on-Dark · 5套)
   * ============================================================================ */

  // 11. 曜石黑金 · 暗夜金字封面 + 黑金双层胶囊卡
  P('obsidian-gold-vip', '曜石黑金 · 金字封面 + 黑金胶囊卡', [
    makeStandardTitleLayer('layer-title-obsidian', '曜石黑金圆角封面卡', '#0F172A', '#FDE047', {
      defaultText: 'The Hidden Power of Midnight Prayer:\nWhy God Answers at 3 AM.',
    }),
    makeStandardInviteLayer('layer-invite-obsidian', '曜石黑金双层胶囊卡', '#0F172A', '#F8FAFC', {
      variant: 'dual-pill',
      pillTheme: 'obsidian-gold',
      phoneColor: '#FDE047',
    }),
  ]),

  // 12. 深海藏青 · 通栏金字封面 + 藏青金号上文下号卡
  P('navy-gold-text-first', '深海藏青 · 通栏金字封面 + 藏青金号卡', [
    makeStandardTitleLayer('layer-title-navy-banner', '深海藏青通栏金字封面卡', '#1E3A8A', '#FEF08A', {
      fullWidth: true,
      defaultText: 'When God Chooses You,\nThese Three Things Will Happen.',
    }),
    makeStandardInviteLayer('layer-invite-navy-text-first', '藏青金号上文下号卡', '#172554', '#FFFFFF', {
      variant: 'text-first',
      sizing: 'fixed',
      w: 960,
      x: 60,
      radius: 16,
      phoneColor: '#FACC15',
      chevronColor: '#FACC15',
    }),
  ]),

  // 13. 藏青通栏 · 渐变通栏封面 + 三明治并排双号横幅
  P('sandwich-navy-banner', '藏青通栏 · 渐变封面 + 横排双号横幅', [
    makeStandardTitleLayer('layer-title-sandwich-banner', '宝蓝渐变通栏封面卡', '#1D4ED8', '#FFFFFF', {
      fullWidth: true,
      bgGradient: { type: 'linear', angle: 90, colors: ['#2563EB', '#1D4ED8'] },
      defaultText: 'The One Verse Almost Everyone Misinterprets:\nWhat Jesus Actually Meant.',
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

  // 14. 墨绿鎏金 · 深绿底香槟金字 + 墨绿金号上号卡
  P('forest-gold-contrast', '墨绿鎏金 · 深墨绿香槟金封面 + 墨绿金号卡', [
    makeStandardTitleLayer('layer-title-forest-gold', '深墨绿鎏金圆角封面卡', '#052E16', '#FDE68A', {
      stroke: { color: 'rgba(250, 204, 21, 0.35)', width: 1 },
      defaultText: 'How to Hear God’s Voice Clearly\nThrough the Scriptures.',
    }),
    makeStandardInviteLayer('layer-invite-forest-gold', '墨绿金号上号下文卡', '#052E16', '#ECFDF5', {
      variant: 'phones-first',
      phoneColor: '#FACC15',
      chevronColor: '#FACC15',
      radius: 16,
      cardBorderWidth: 1,
      cardBorderColor: 'rgba(253, 230, 138, 0.35)',
    }),
  ]),

  // 15. 波尔多黑金 · 深酒红香槟金 + 酒红金号上文下号卡
  P('wine-champagne-gold', '波尔多黑金 · 酒红香槟金封面 + 酒红金号卡', [
    makeStandardTitleLayer('layer-title-wine-gold', '波尔多酒红香槟金封面卡', '#450A0A', '#FDE68A', {
      stroke: { color: 'rgba(253, 230, 138, 0.3)', width: 1 },
      defaultText: 'The Covenant of Grace:\nWhat Every Believer Needs to Know.',
    }),
    makeStandardInviteLayer('layer-invite-wine-gold', '酒红金号上文下号卡', '#450A0A', '#FFF1F2', {
      variant: 'text-first',
      sizing: 'fixed',
      w: 940,
      x: 70,
      radius: 16,
      phoneColor: '#FDE047',
      chevronColor: '#FDE047',
      cardBorderWidth: 1,
      cardBorderColor: 'rgba(253, 230, 138, 0.3)',
    }),
  ]),

  /* ============================================================================
   * 系列四（续）：经典高饱和彩卡 & 双层胶囊 / 纯邀约卡
   * ============================================================================ */

  // 16. 皇家宝蓝 · 渐变圆角封面 + 宝蓝胶囊双号卡
  P('royal-blue-qa', '皇家宝蓝 · 渐变封面 + 胶囊双号卡', [
    makeStandardTitleLayer('layer-title', '皇家蓝渐变封面卡', '#161887', '#FFFFFF', {
      bgGradient: { type: 'linear', angle: 135, colors: ['#2563EB', '#161887'] },
      defaultText: 'Before the Lord Jesus Returns,\nThere Are Four Important Signs.',
    }),
    makeStandardInviteLayer('layer-invite', '宝蓝双层胶囊邀约卡', '#F4F9FF', '#0B256E', {
      variant: 'dual-pill',
      pillTheme: 'royal-blue',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 17. 翡翠森绿 · 渐变圆角封面 + 翠绿胶囊双号卡
  P('emerald-forest-qa', '翡翠森绿 · 渐变封面 + 胶囊双号卡', [
    makeStandardTitleLayer('layer-title-emerald', '翡翠绿渐变封面卡', '#065F46', '#FFFFFF', {
      bgGradient: { type: 'linear', angle: 135, colors: ['#10B981', '#065F46'] },
      defaultText: '4 Signs God Is Preparing You\nfor a Major Financial Blessing.',
    }),
    makeStandardInviteLayer('layer-invite-emerald', '翠绿双层胶囊邀约卡', '#F2FDF7', '#064E3B', {
      variant: 'dual-pill',
      pillTheme: 'emerald-green',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 18. 珊瑚砖红 · 圆角封面 + 砖红胶囊双号卡
  P('coral-red-qa', '珊瑚砖红 · 圆角封面 + 胶囊双号卡', [
    makeStandardTitleLayer('layer-title-coral', '珊瑚红圆角封面卡', '#C94A29', '#FFFFFF', {
      defaultText: 'Never Ignore This Warning\nWhen Praying for Your Family!',
    }),
    makeStandardInviteLayer('layer-invite-coral', '砖红双层胶囊邀约卡', '#FFF8F8', '#7F1D1D', {
      variant: 'dual-pill',
      pillTheme: 'crimson-red',
      phoneColor: '#FFFFFF',
    }),
  ]),

  // 19. 紫水晶 · 圆角封面 + 白底紫号上号卡
  P('amethyst-purple-qa', '紫水晶 · 圆角封面 + 白底紫号上号卡', [
    makeStandardTitleLayer('layer-title-amethyst', '紫水晶圆角封面卡', '#5A189A', '#FFFFFF', {
      defaultText: 'The Hidden Power of Fasting:\nWhat Happens in the Spirit Realm?',
    }),
    makeStandardInviteLayer('layer-invite-amethyst', '白底紫号上号下文卡', '#FFFFFF', '#1F2937', {
      variant: 'phones-first',
      phoneColor: '#5A189A',
      radius: 18,
    }),
  ]),

  // 20. 焦糖深棕 · 通栏封面 + 深棕暖金上文下号卡
  P('espresso-amber-text-first', '焦糖深棕 · 通栏封面 + 深棕暖金卡', [
    makeStandardTitleLayer('layer-title-espresso-banner', '焦糖深棕通栏封面卡', '#854D0E', '#FFFFFF', {
      fullWidth: true,
      defaultText: 'When You Need God’s Help,\nKeep These 7 Bible Passages Close to You.',
    }),
    makeStandardInviteLayer('layer-invite-espresso-text-first', '深棕暖金上文下号卡', '#78350F', '#FFFBEB', {
      variant: 'text-first',
      sizing: 'fixed',
      w: 960,
      x: 60,
      radius: 16,
      phoneColor: '#FEF08A',
      chevronColor: '#FEF08A',
    }),
  ]),

  // 21. 酒红典雅 · 渐变圆角封面 + 酒红金号上文下号卡
  P('crimson-wine-text-first', '酒红典雅 · 渐变封面 + 酒红金号卡', [
    makeStandardTitleLayer('layer-title-crimson-grad', '酒红渐变圆角封面卡', '#991B1B', '#FFFFFF', {
      bgGradient: { type: 'linear', angle: 135, colors: ['#B91C1C', '#7F1D1D'] },
      defaultText: 'Is Jesus the Son of God,\nor Is He God Himself?',
    }),
    makeStandardInviteLayer('layer-invite-crimson-text-first', '酒红金号上文下号卡', '#7F1D1D', '#FFFFFF', {
      variant: 'text-first',
      sizing: 'fixed',
      w: 960,
      x: 60,
      radius: 16,
      phoneColor: '#FEF08A',
      chevronColor: '#FEF08A',
    }),
  ]),

  // 22. 琥珀暖棕 · 单卡双号邀约（仅 10s 邀约卡，无开头封面）
  P('whatsapp-multi-invite', '琥珀暖棕 · 纯邀约双号卡（仅 10s 出现）', [
    makeStandardInviteLayer('layer-title-wa-multi', 'WhatsApp 琥珀棕双号邀约卡', '#B5651D', '#FFFFFF', {
      variant: 'phones-first',
      phoneColor: '#FEF08A',
      radius: 16,
      start: 10,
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
