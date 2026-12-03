/**
 * 模板体系（三层）
 * ------------------------------------------------------------
 * 1. 出厂基础值 BASE_TEXT_LAYER（text-layer.ts）
 * 2. 文字样式模板 TextStyleTemplate：只存「外观」（蒙版 + 文字排版 + 特效），
 *    不含位置 / 文案 / 时间，可一键套到任意文字图层。
 * 3. 图层组模板 Preset：完整图层数组（样式 + 位置 + 时间 + 默认文案），即整套版式。
 *
 * 本文件只放纯函数（前后端共用、可单测）。
 */
import type { Preset, PresetStyleGroupId, Layer, TextCardLayer } from './types.js';
import { BUILTIN_PRESETS, isBuiltinPreset, getPresetStyleGroupMeta } from './defaults.js';

/** 属于「外观」的字段：样式模板只读写这些 */
export const TEXT_STYLE_KEYS = [
  'sizing',
  'growFrom',
  'overflow',
  'maxLines',
  'boxEnabled',
  'bgColor',
  'bgOpacity',
  'bgGradient',
  'radius',
  'radii',
  'paddingX',
  'paddingY',
  'padTop',
  'padBottom',
  'padLeft',
  'padRight',
  'textOffsetX',
  'textOffsetY',
  'textWidth',
  'textBoundHeight',
  'verticalAlign',
  'textBgMode',
  'textBg',
  'heightMode',
  'autoShrink',
  'font',
  'stroke',
  'borderStyle',
  'borderSides',
  'borderOpacity',
  'borderGradient',
  'borderGlow',
  'borderAnim',
  'borderAnimSpeed',
  'feather',
  'backdropBlur',
  'brush',
  'deco',
  'shadow',
  'boxShadows',
  'stitchBorder',
  'stitchBorderColor',
] as const satisfies readonly (keyof TextCardLayer)[];

export type TextStyle = Partial<Omit<Pick<TextCardLayer, (typeof TEXT_STYLE_KEYS)[number]>, 'font'>> & {
  font?: Partial<TextCardLayer['font']>;
};

export interface TextStyleTemplate {
  id: string;
  name: string;
  style: TextStyle;
  updatedAt: string;
  isBuiltin?: boolean;
  styleGroup?: PresetStyleGroupId;
  tags?: string[];
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** 从文字图层提取外观 */
export function extractTextStyle(layer: TextCardLayer): TextStyle {
  const out: Record<string, unknown> = {};
  for (const k of TEXT_STYLE_KEYS) {
    if (layer[k] !== undefined) out[k] = clone(layer[k]);
  }
  return out as TextStyle;
}

/**
 * 把外观套到图层：位置 / 尺寸 / 文案 / 时间 / 槽位都保持不变。
 * 先清空图层上所有外观字段再写入，避免旧图层残留的字段（如旧 shadow）混进新样式。
 */
export function applyTextStyle(layer: TextCardLayer, style: TextStyle): TextCardLayer {
  const next: Record<string, unknown> = { ...layer };
  for (const k of TEXT_STYLE_KEYS) delete next[k];
  Object.assign(next, clone(style));
  const merged = next as unknown as TextCardLayer;
  // 必填字段兜底
  if (!merged.font) {
    merged.font = clone(layer.font);
  } else {
    merged.font = { ...clone(layer.font), ...merged.font };
  }
  if (merged.heightMode === undefined) merged.heightMode = layer.heightMode;
  if (merged.autoShrink === undefined) merged.autoShrink = false;
  if (merged.bgColor === undefined) merged.bgColor = layer.bgColor;
  if (merged.bgOpacity === undefined) merged.bgOpacity = layer.bgOpacity;
  if (merged.radius === undefined) merged.radius = layer.radius;
  if (merged.paddingX === undefined) merged.paddingX = layer.paddingX;
  if (merged.paddingY === undefined) merged.paddingY = layer.paddingY;
  return merged;
}

/**
 * 精选文字外观样式模板库（现代设计感 + 多段流光渐变 + 磨砂玻璃 + 霓虹边框 + 电影羽化）
 */
export const VIDEOKIT_SUBTITLE_STYLES: TextStyleTemplate[] = [
  {
    id: 'vk-grad-aurora-blue',
    name: '极光宝蓝 · 多段流光渐变',
    styleGroup: 'gradient',
    tags: ['渐变', '蓝色', '边框'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif",
        size: 46,
        weight: 800,
        color: '#FFFFFF',
        align: 'center',
        lineHeight: 1.28,
        letterSpacing: 0,
        shadows: [{ color: 'rgba(15, 23, 42, 0.45)', blur: 8, x: 0, y: 3 }],
      },
      boxEnabled: true,
      bgColor: '#2563EB',
      bgGradient: { type: 'linear', angle: 135, colors: ['#1E3A8A', '#2563EB', '#06B6D4'] },
      bgOpacity: 1,
      radius: 18,
      paddingX: 48,
      paddingY: 30,
      stroke: { color: 'rgba(186, 230, 253, 0.48)', width: 2 },
      shadow: { color: 'rgba(0, 0, 0, 0.34)', blur: 24, x: 0, y: 8 },
    },
  },
  {
    id: 'vk-grad-sunset-coral',
    name: '炽焰暖阳 · 琥珀珊瑚渐变',
    styleGroup: 'gradient',
    tags: ['渐变', '暖色', '边框'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif",
        size: 46,
        weight: 800,
        color: '#FFFFFF',
        align: 'center',
        lineHeight: 1.28,
        shadows: [{ color: 'rgba(67, 20, 7, 0.45)', blur: 8, x: 0, y: 3 }],
      },
      boxEnabled: true,
      bgColor: '#EA580C',
      bgGradient: { type: 'linear', angle: 135, colors: ['#C2410C', '#EA580C', '#F59E0B'] },
      bgOpacity: 1,
      radius: 18,
      paddingX: 48,
      paddingY: 30,
      stroke: { color: 'rgba(254, 243, 199, 0.5)', width: 2 },
      shadow: { color: 'rgba(0, 0, 0, 0.34)', blur: 24, x: 0, y: 8 },
    },
  },
  {
    id: 'vk-grad-twilight-violet',
    name: '暮光紫霓 · 紫粉流光渐变',
    styleGroup: 'gradient',
    tags: ['渐变', '紫色', '边框'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif",
        size: 46,
        weight: 800,
        color: '#FFFFFF',
        align: 'center',
        lineHeight: 1.28,
        shadows: [{ color: 'rgba(59, 7, 100, 0.5)', blur: 8, x: 0, y: 3 }],
      },
      boxEnabled: true,
      bgColor: '#7C3AED',
      bgGradient: { type: 'linear', angle: 135, colors: ['#3B0764', '#7C3AED', '#DB2777'] },
      bgOpacity: 1,
      radius: 18,
      paddingX: 48,
      paddingY: 30,
      stroke: { color: 'rgba(245, 208, 254, 0.5)', width: 2 },
      shadow: { color: 'rgba(0, 0, 0, 0.34)', blur: 24, x: 0, y: 8 },
    },
  },
  {
    id: 'vk-grad-emerald-teal',
    name: '翡翠极光 · 森绿薄荷渐变',
    styleGroup: 'gradient',
    tags: ['渐变', '绿色', '边框'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif",
        size: 46,
        weight: 800,
        color: '#FFFFFF',
        align: 'center',
        lineHeight: 1.28,
        shadows: [{ color: 'rgba(6, 78, 59, 0.45)', blur: 8, x: 0, y: 3 }],
      },
      boxEnabled: true,
      bgColor: '#059669',
      bgGradient: { type: 'linear', angle: 135, colors: ['#064E3B', '#059669', '#14B8A6'] },
      bgOpacity: 1,
      radius: 18,
      paddingX: 48,
      paddingY: 30,
      stroke: { color: 'rgba(167, 243, 208, 0.48)', width: 2 },
      shadow: { color: 'rgba(0, 0, 0, 0.34)', blur: 24, x: 0, y: 8 },
    },
  },
  {
    id: 'vk-style-obsidian-gold',
    name: '黑曜鎏金 · 罗马渐变金属字',
    styleGroup: 'editorial-luxury',
    tags: ['黑金', '衬线', '金属字', '边框'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Cinzel', 'Playfair Display', serif",
        size: 44,
        weight: 700,
        color: '#FDE047',
        align: 'center',
        lineHeight: 1.32,
        letterSpacing: 1.2,
        transform: 'uppercase',
        gradient: { type: 'linear', angle: 180, colors: ['#FEF9C3', '#FDE047', '#CA8A04'] },
      },
      boxEnabled: true,
      bgColor: '#0B0E17',
      bgGradient: { type: 'linear', angle: 155, colors: ['#0B0E17', '#171D30', '#0B0E17'] },
      bgOpacity: 1,
      radius: 10,
      paddingX: 48,
      paddingY: 30,
      stroke: { color: 'rgba(234, 179, 8, 0.7)', width: 3 },
      borderSides: 'top-bottom',
      shadow: { color: 'rgba(0, 0, 0, 0.42)', blur: 24, x: 0, y: 8 },
    },
  },
  {
    id: 'vk-style-frosted-glass',
    name: '冰透磨砂 · iOS 玻璃拟态',
    styleGroup: 'glass-clean',
    tags: ['毛玻璃', '暗底', '极简', '边框'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Bricolage Grotesque', 'Inter', sans-serif",
        size: 46,
        weight: 800,
        color: '#FFFFFF',
        align: 'center',
        lineHeight: 1.28,
        shadows: [{ color: 'rgba(0, 0, 0, 0.55)', blur: 10, x: 0, y: 3 }],
      },
      boxEnabled: true,
      bgColor: '#0F172A',
      bgOpacity: 0.54,
      radius: 22,
      paddingX: 48,
      paddingY: 30,
      backdropBlur: { enabled: true, amount: 20 },
      stroke: { color: 'rgba(255, 255, 255, 0.38)', width: 2 },
      shadow: { color: 'rgba(0, 0, 0, 0.34)', blur: 24, x: 0, y: 8 },
    },
  },
  {
    id: 'vk-style-cinema-feather',
    name: '电影羽化 · 暗幕柔光衬线横带',
    styleGroup: 'viral-nobox',
    tags: ['羽化', '深色', '衬线', '通栏'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Playfair Display', 'Noto Serif', serif",
        size: 50,
        weight: 700,
        color: '#F8FAFC',
        align: 'center',
        lineHeight: 1.3,
        shadows: [{ color: 'rgba(0, 0, 0, 0.9)', blur: 16, x: 0, y: 4 }],
      },
      boxEnabled: true,
      bgColor: '#050814',
      bgOpacity: 0.88,
      radius: 0,
      paddingX: 60,
      paddingY: 48,
      padTop: 48,
      padBottom: 48,
      feather: { enabled: true, dir: 'top-bottom', start: 54, end: 100 },
    },
  },
  {
    id: 'vk-sub-neon-cyan-pink',
    name: '流光霓虹框 · 青蓝玫红渐变边',
    styleGroup: 'solid-border',
    tags: ['边框', '渐变边', '深色'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif",
        size: 46,
        weight: 800,
        color: '#FFFFFF',
        align: 'center',
        lineHeight: 1.28,
      },
      boxEnabled: true,
      bgColor: '#0A0E1E',
      bgOpacity: 0.92,
      radius: 18,
      paddingX: 48,
      paddingY: 30,
      stroke: { width: 4, color: '#38BDF8' },
      borderGradient: { type: 'linear', angle: 135, colors: ['#38BDF8', '#818CF8', '#F472B6'] },
      borderGlow: false,
      borderSides: 'all',
      borderStyle: 'solid',
      borderOpacity: 1,
    },
  },
  {
    id: 'vk-style-editorial-left-bar',
    name: '清透白卡 · 不对称切角左饰条',
    styleGroup: 'glass-clean',
    tags: ['亮底', '左饰条', '切角', '极简'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'DM Sans', 'Montserrat', sans-serif",
        size: 45,
        weight: 800,
        color: '#0F2557',
        align: 'left',
        lineHeight: 1.28,
      },
      boxEnabled: true,
      bgColor: '#EFF6FF',
      bgGradient: { type: 'linear', angle: 135, colors: ['#FFFFFF', '#EFF6FF'] },
      bgOpacity: 1,
      radius: 18,
      radii: [8, 28, 28, 8],
      paddingX: 48,
      paddingY: 30,
      padLeft: 82,
      padRight: 44,
      stroke: { color: '#BFDBFE', width: 2 },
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
      shadow: { color: 'rgba(15, 23, 42, 0.34)', blur: 24, x: 0, y: 8 },
    },
  },
  {
    id: 'vk-style-wine-stitch',
    name: '勃艮第丝绒 · 复古香槟缝线',
    styleGroup: 'editorial-luxury',
    tags: ['丝绒', '缝线', '衬线', '边框'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Lora', 'Playfair Display', serif",
        size: 46,
        weight: 700,
        color: '#FDF6E9',
        align: 'center',
        lineHeight: 1.3,
      },
      boxEnabled: true,
      bgColor: '#5B0D22',
      bgGradient: { type: 'linear', angle: 135, colors: ['#3B0714', '#6B1028', '#450A19'] },
      bgOpacity: 1,
      radius: 18,
      paddingX: 48,
      paddingY: 30,
      stroke: { color: 'rgba(253, 230, 138, 0.48)', width: 2 },
      stitchBorder: true,
      stitchBorderColor: 'rgba(253, 230, 138, 0.65)',
      shadow: { color: 'rgba(0, 0, 0, 0.36)', blur: 24, x: 0, y: 8 },
    },
  },
  {
    id: 'vk-grad-rose-sky',
    name: '粉蓝马卡龙 · 玫瑰粉天蓝渐变',
    styleGroup: 'gradient',
    tags: ['渐变', '粉色', '边框'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif",
        size: 46,
        weight: 800,
        color: '#FFFFFF',
        align: 'center',
        lineHeight: 1.28,
        shadows: [{ color: 'rgba(15, 23, 42, 0.35)', blur: 8, x: 0, y: 2 }],
      },
      boxEnabled: true,
      bgColor: '#E889BD',
      bgGradient: { type: 'linear', angle: 120, colors: ['#EC4899', '#A855F7', '#38BDF8'] },
      bgOpacity: 1,
      radius: 20,
      paddingX: 48,
      paddingY: 30,
      stroke: { color: 'rgba(255, 255, 255, 0.42)', width: 2 },
      shadow: { color: 'rgba(0, 0, 0, 0.34)', blur: 24, x: 0, y: 8 },
    },
  },
  {
    id: 'vk-style-inline-white',
    name: 'Ins 连体纯白条 · 极简黑字无框',
    styleGroup: 'inline-strip',
    tags: ['连体', '无框', '亮底', 'Ins'],
    isBuiltin: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    style: {
      sizing: 'autoHeight',
      growFrom: 'center',
      font: {
        family: "'Bricolage Grotesque', 'DM Sans', sans-serif",
        size: 46,
        weight: 800,
        color: '#111827',
        align: 'center',
        lineHeight: 1.42,
      },
      boxEnabled: false,
      bgColor: '#FFFFFF',
      bgOpacity: 0,
      radius: 18,
      paddingX: 36,
      paddingY: 18,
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
    },
  },
];

/** 内置文字样式：VideoKit 精选外观 + 全部官方预设主标题样式（排除悬浮小角标） */
export const BUILTIN_TEXT_STYLES: TextStyleTemplate[] = [
  ...VIDEOKIT_SUBTITLE_STYLES,
  ...BUILTIN_PRESETS.flatMap((p) =>
    p.layers
      .filter((l): l is TextCardLayer => l.type === 'textCard' && l.slot !== 'eyebrow')
      .map((l) => ({
        id: `builtin-style-${p.id}-${l.id}`,
        name: `${p.name.split(' + ')[0]} · ${l.name}`,
        style: extractTextStyle(l),
        updatedAt: p.updatedAt,
        isBuiltin: true,
        styleGroup: p.styleGroup,
        tags: p.tags,
      }))
  ),
];

/* ---------------- 导入 / 导出 ---------------- */

/**
 * 获取模板的分类标签（支持系统精选、用户自定义分类、以及按名称关键词智能归类）
 */
export interface LayoutTagMeta {
  id: string;
  label: string;
  icon: string;
  short: string;
  badgeColor: string;
  badgeBg: string;
  badgeBorder: string;
}

export const PRESET_LAYOUT_TAGS: Record<string, LayoutTagMeta> = {
  grid: {
    id: 'grid',
    label: '五格/多宫格',
    icon: '🔥',
    short: '五格',
    badgeColor: '#fbbf24',
    badgeBg: 'rgba(245, 158, 11, 0.15)',
    badgeBorder: 'rgba(245, 158, 11, 0.35)',
  },
  split2: {
    id: 'split2',
    label: '上下双分屏',
    icon: '↕️',
    short: '双分屏',
    badgeColor: '#38bdf8',
    badgeBg: 'rgba(56, 189, 248, 0.15)',
    badgeBorder: 'rgba(56, 189, 248, 0.35)',
  },
  split3: {
    id: 'split3',
    label: 'T型三分屏',
    icon: '┳',
    short: '三分屏',
    badgeColor: '#a78bfa',
    badgeBg: 'rgba(167, 139, 250, 0.15)',
    badgeBorder: 'rgba(167, 139, 250, 0.35)',
  },
  duet: {
    id: 'duet',
    label: '左右对播并排',
    icon: '↔️',
    short: '左右',
    badgeColor: '#34d399',
    badgeBg: 'rgba(52, 211, 153, 0.15)',
    badgeBorder: 'rgba(52, 211, 153, 0.35)',
  },
  pip: {
    id: 'pip',
    label: '画中画合拍',
    icon: '🪟',
    short: '画中画',
    badgeColor: '#ec4899',
    badgeBg: 'rgba(236, 72, 153, 0.15)',
    badgeBorder: 'rgba(236, 72, 153, 0.35)',
  },
  single: {
    id: 'single',
    label: '极简单屏(纯享)',
    icon: '◻',
    short: '单屏',
    badgeColor: '#10b981',
    badgeBg: 'rgba(16, 185, 129, 0.15)',
    badgeBorder: 'rgba(16, 185, 129, 0.35)',
  },
  all: {
    id: 'all',
    label: '通用不限',
    icon: '🌐',
    short: '通用',
    badgeColor: '#94a3b8',
    badgeBg: 'rgba(148, 163, 184, 0.12)',
    badgeBorder: 'rgba(148, 163, 184, 0.25)',
  },
};

/**
 * 智能获取或解析模板对应的适用布局标签：
 * 优先使用 preset.layoutTag；若未设置，则智能基于名称（如含五格、双分屏、左右、T型等）识别
 */
export function getPresetLayoutTag(preset: Preset): string {
  if (preset.layoutTag && PRESET_LAYOUT_TAGS[preset.layoutTag]) {
    return preset.layoutTag;
  }
  const name = (preset.name || '').toLowerCase();
  if (name.includes('单屏') || name.includes('不分屏') || name.includes('纯享') || name.includes('单画面') || name.includes('single')) return 'single';
  if (name.includes('五格') || name.includes('5格') || name.includes('五宫格') || name.includes('宫格')) return 'grid';
  if (name.includes('左右') || name.includes('并排') || name.includes('对立') || name.includes('对播')) return 'duet';
  if (name.includes('三分屏') || name.includes('三格') || name.includes('t型') || name.includes('3分屏')) return 'split3';
  if (name.includes('画中画') || name.includes('pip') || name.includes('小窗')) return 'pip';
  if (name.includes('双分屏') || name.includes('上下') || name.includes('合拍') || name.includes('2分屏') || name.includes('连体')) return 'split2';
  return 'all';
}

export function getPresetLayoutMeta(preset: Preset): LayoutTagMeta {
  const tag = getPresetLayoutTag(preset);
  return PRESET_LAYOUT_TAGS[tag] || PRESET_LAYOUT_TAGS.all;
}

/**
 * 将用户输入的搜索关键词按空格拆分为多个独立的检索词项（Token）
 */
export function extractPresetTokens(filterString: string): string[] {
  if (!filterString) return [];
  return filterString.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * 判断预设是否匹配给定的搜索关键词（支持按空格分隔的多个词项，每个词项必须全部命中）
 * 匹配范围包括：
 * - 预设名称 (name)
 * - 人员/分组分类 (category / 作者标签，如 小夏, 文文, 李阳, 官方精选)
 * - 适用布局标签 (layoutTag、中文如五格/双分屏/左右/三分屏/画中画/通用，以及 5格/2分屏/并排等常见同义词)
 * - 各图层内的关键文本（WhatsApp 电话号码、标题、说明文案、文字卡片等）
 */
const BUILTIN_STYLE_GROUP_BY_ID = new Map<string, PresetStyleGroupId>(
  BUILTIN_PRESETS.filter((p) => p.styleGroup).map((p) => [p.id, p.styleGroup!])
);

/** 获取预设所属的官方风格系列（若预设已设 styleGroup 直接返回，否则按官方预设 ID 补全） */
export function getPresetStyleGroup(preset: Preset): PresetStyleGroupId | undefined {
  return preset.styleGroup || BUILTIN_STYLE_GROUP_BY_ID.get(preset.id);
}

export function matchesPresetFilter(preset: Preset, filterString: string): boolean {
  const tokens = extractPresetTokens(filterString);
  if (tokens.length === 0) return true;

  const pName = (preset.name || '').toLowerCase();
  const pCat = getPresetCategory(preset).toLowerCase();
  const pTag = getPresetLayoutTag(preset).toLowerCase();
  const lMeta = getPresetLayoutMeta(preset);
  const lLabel = lMeta.label.toLowerCase();
  const lShort = lMeta.short.toLowerCase();
  const sgId = getPresetStyleGroup(preset);
  const sgMeta = getPresetStyleGroupMeta(sgId);
  const sgSearch = sgMeta ? `${sgMeta.id} ${sgMeta.label} ${sgMeta.shortLabel}`.toLowerCase() : '';
  const tagsSearch = Array.isArray(preset.tags) ? preset.tags.join(' ').toLowerCase() : '';

  // 提取各图层中的关键文本与号码（用于通过号码如 +43、文案关键词快速定位）
  let layerContent = '';
  if (Array.isArray(preset.layers)) {
    for (const layer of preset.layers) {
      if (!layer) continue;
      if (layer.type === 'waCard') {
        const w = layer as any;
        const phoneStr = w.phones || w.phone;
        if (phoneStr) {
          layerContent += ' ' + phoneStr + ' ' + String(phoneStr).replace(/[\s\-\+]/g, '');
        }
        if (w.title) layerContent += ' ' + w.title;
        if (w.description) layerContent += ' ' + w.description;
        if (w.defaultText) layerContent += ' ' + w.defaultText;
      } else if (layer.type === 'textCard') {
        const t = layer as any;
        if (t.text) layerContent += ' ' + t.text;
        if (t.richText) layerContent += ' ' + t.richText;
        if (t.defaultText) layerContent += ' ' + t.defaultText;
      }
    }
  }

  const fullSearchable = `${pName} ${pCat} ${pTag} ${lLabel} ${lShort} ${sgSearch} ${tagsSearch} ${layerContent.toLowerCase()}`;

  // 单个词项命中测试（含常用中英文布局别名与同义词扩展）
  const matchToken = (tok: string): boolean => {
    if (fullSearchable.includes(tok)) return true;

    // 布局别名/同义词扩展匹配
    if ((tok === '5格' || tok === '五格' || tok === '宫格' || tok === '多宫格') && (pTag === 'grid' || pName.includes('格'))) return true;
    if ((tok === '2分屏' || tok === '双分屏' || tok === '上下') && (pTag === 'split2' || pName.includes('双分屏') || pName.includes('上下'))) return true;
    if ((tok === '3分屏' || tok === '三分屏' || tok === 't型' || tok === 't分屏') && (pTag === 'split3' || pName.includes('三分屏') || pName.includes('t型'))) return true;
    if ((tok === '左右' || tok === '对播' || tok === '并排' || tok === '对立') && (pTag === 'duet' || pName.includes('左右') || pName.includes('对立') || pName.includes('对播'))) return true;
    if ((tok === '画中画' || tok === '小窗' || tok === '合拍') && (pTag === 'pip' || pName.includes('画中画') || pName.includes('小窗'))) return true;
    if ((tok === '通用' || tok === '不限' || tok === '全能') && (pTag === 'all' || pName.includes('通用'))) return true;

    return false;
  };

  return tokens.every(matchToken);
}

export function getPresetCategory(preset: Preset): string {
  if (isBuiltinPreset(preset.id) || preset.isBuiltin) {
    return '官方精选';
  }
  const rawCat = (preset.category || '').trim();
  if (rawCat && rawCat !== 'custom' && rawCat !== 'system' && rawCat !== '全部') {
    return rawCat;
  }
  // 智能从模板名称识别作者/归类
  const name = (preset.name || '').trim();
  const knownPrefixes = ['李阳', '文文', '小夏', '齐心', '郝娜'];
  for (const kp of knownPrefixes) {
    if (name.includes(kp)) return kp;
  }
  // 识别 "前缀-..." 或 "前缀 ..."
  const m = name.match(/^([^\s\-_—]{2,8})[\s\-_—]/);
  if (m && m[1]) return m[1].trim();

  return '未分类';
}

export const TEMPLATE_FILE_FORMAT = 'split-studio-templates';

export interface TemplateFile {
  format: typeof TEMPLATE_FILE_FORMAT;
  version: 1;
  exportedAt: string;
  presets: Preset[];
  textStyles: TextStyleTemplate[];
}

export function buildTemplateFile(presets: Preset[], textStyles: TextStyleTemplate[]): TemplateFile {
  return {
    format: TEMPLATE_FILE_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    presets: presets.map(({ isBuiltin: _b, ...p }) => ({
      ...clone(p),
      category: getPresetCategory(p),
    } as Preset)),
    textStyles: textStyles.map(({ isBuiltin: _b, ...s }) => clone(s)),
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function isValidLayer(l: unknown): l is Layer {
  if (!isObj(l)) return false;
  if (l.type !== 'textCard' && l.type !== 'waCard' && l.type !== 'media') return false;
  return ['x', 'y', 'w', 'h'].every((k) => typeof l[k] === 'number' && Number.isFinite(l[k] as number));
}

/**
 * 解析导入文件：
 * - 支持本格式文件、单个 Preset、Preset 数组
 * - 校验结构，丢弃无效项
 * - 全部重新分配 id，导入的模板一律作为「我的模板」，绝不覆盖内置或已有模板
 */
export function parseTemplateFile(
  json: unknown,
  makeId: (kind: 'preset' | 'style') => string
): { presets: Preset[]; textStyles: TextStyleTemplate[]; skipped: number } {
  let rawPresets: unknown[] = [];
  let rawStyles: unknown[] = [];
  if (isObj(json) && json.format === TEMPLATE_FILE_FORMAT) {
    rawPresets = Array.isArray(json.presets) ? json.presets : [];
    rawStyles = Array.isArray(json.textStyles) ? json.textStyles : [];
  } else if (Array.isArray(json)) {
    rawPresets = json;
  } else if (isObj(json) && Array.isArray(json.layers)) {
    rawPresets = [json];
  } else {
    throw new Error('无法识别的模板文件格式');
  }

  let skipped = 0;
  const now = new Date().toISOString();
  const presets: Preset[] = [];
  for (const p of rawPresets) {
    if (!isObj(p) || !Array.isArray(p.layers)) {
      skipped++;
      continue;
    }
    const layers = p.layers.filter(isValidLayer);
    if (layers.length === 0) {
      skipped++;
      continue;
    }
    presets.push({
      id: makeId('preset'),
      name: String(p.name || '导入的模板').slice(0, 80),
      layers: clone(layers),
      updatedAt: now,
      category: typeof p.category === 'string' && p.category.trim() ? String(p.category).trim() : undefined,
      styleGroup: typeof p.styleGroup === 'string' ? (p.styleGroup as PresetStyleGroupId) : undefined,
      tags: Array.isArray(p.tags) ? p.tags.map((x) => String(x)).filter(Boolean) : undefined,
    });
  }

  const textStyles: TextStyleTemplate[] = [];
  for (const s of rawStyles) {
    if (!isObj(s) || !isObj(s.style)) {
      skipped++;
      continue;
    }
    const style: Record<string, unknown> = {};
    for (const k of TEXT_STYLE_KEYS) if (k in s.style) style[k] = clone(s.style[k]);
    textStyles.push({
      id: makeId('style'),
      name: String(s.name || '导入的样式').slice(0, 80),
      style: style as TextStyle,
      updatedAt: now,
    });
  }
  return { presets, textStyles, skipped };
}
