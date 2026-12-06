import type { Layer } from './types.js';
import { layerAnchor } from './layout.js';

/** 「位置尺寸」类字段：只决定图层摆在哪、多大、怎么排，不涉及颜色 / 字体 / 背景等风格 */
const GEOMETRY_KEYS = [
  'x',
  'y',
  'w',
  'h',
  'rotation',
  'sizing',
  'heightMode',
  'growFrom',
  'overflow',
  'autoShrink',
  'maxLines',
  'paddingX',
  'paddingY',
  'padTop',
  'padBottom',
  'padLeft',
  'padRight',
  'padX',
  'padY',
  'sectionGap',
  'textOffsetX',
  'textOffsetY',
  'textWidth',
  'textBoundHeight',
  'verticalAlign',
  'textSize',
  'phoneSize',
  'phoneLineGap',
  'phoneLayout',
  'phoneInlineGap',
  'minFontSize',
  'iconSize',
  'radius',
  'cardRadius',
  'radii',
] as const;

/** 可选排版覆盖字段：若目标模板未定义这些字段，需要从原图层清除，避免旧的大宽/旧边距残留破坏新位置尺寸 */
const OPTIONAL_CLEAR_KEYS = new Set<string>([
  'rotation',
  'sizing',
  'growFrom',
  'overflow',
  'maxLines',
  'padTop',
  'padBottom',
  'padLeft',
  'padRight',
  'textOffsetX',
  'textOffsetY',
  'textWidth',
  'textBoundHeight',
  'verticalAlign',
  'phoneLayout',
  'phoneInlineGap',
  'minFontSize',
  'radii',
]);

/** 字体里只取尺寸 / 排版相关，字体家族、颜色、描边等风格保持不变 */
const FONT_GEOMETRY_KEYS = ['size', 'minSize', 'align', 'lineHeight', 'letterSpacing'] as const;

function pickTemplateLayer(
  current: Layer,
  currentTypeIndex: number,
  template: Layer[],
  used: Set<string>
): Layer | null {
  const cur = current as Layer & { slot?: string };
  if (cur.slot) {
    const bySlot = template.find(
      (t) => !used.has(t.id) && t.type === current.type && (t as any).slot === cur.slot
    );
    if (bySlot) return bySlot;
  }
  const sameType = template.filter((t) => t.type === current.type);
  const byIndex = sameType[currentTypeIndex];
  if (byIndex && !used.has(byIndex.id)) return byIndex;
  return sameType.find((t) => !used.has(t.id)) || null;
}

/**
 * 只套用模板的「位置 / 尺寸 / 排版设置」，保留当前图层的风格（颜色、字体、背景、描边、文案等）。
 * 匹配规则：优先按图层用途（标题 / 邀约卡 / 角标等 slot），其次按同类型图层的先后顺序。
 */
export function applyTemplateGeometry(
  current: Layer[],
  template: Layer[]
): { layers: Layer[]; matched: number } {
  const used = new Set<string>();
  const typeCounters = new Map<string, number>();
  let matched = 0;

  const layers = current.map((layer) => {
    const idx = typeCounters.get(layer.type) || 0;
    typeCounters.set(layer.type, idx + 1);
    const src = pickTemplateLayer(layer, idx, template, used);
    if (!src) return layer;
    used.add(src.id);
    matched += 1;

    const next: Record<string, unknown> = { ...layer };
    const srcAny = src as unknown as Record<string, unknown>;
    for (const key of GEOMETRY_KEYS) {
      if (key in srcAny && srcAny[key] !== undefined) {
        next[key] = structuredClone(srcAny[key]);
      } else if (OPTIONAL_CLEAR_KEYS.has(key)) {
        delete next[key];
      }
    }

    // 显式解析锚点：模板是 canvas 锚点时，必须清掉原图层残留的 split 偏移，卡片才能真正落到目标坐标
    const targetAnchor = layerAnchor(src as any);
    next.anchor = targetAnchor;
    if (targetAnchor === 'canvas') {
      delete next.anchorBias;
      delete next.anchorOffsetY;
    } else {
      if ('anchorBias' in srcAny && srcAny.anchorBias !== undefined) {
        next.anchorBias = srcAny.anchorBias;
      } else {
        delete next.anchorBias;
      }
      if ('anchorOffsetY' in srcAny && srcAny.anchorOffsetY !== undefined) {
        next.anchorOffsetY = srcAny.anchorOffsetY;
      } else {
        delete next.anchorOffsetY;
      }
    }

    const srcFont = srcAny.font as Record<string, unknown> | undefined;
    const curFont = next.font as Record<string, unknown> | undefined;
    if (srcFont && curFont) {
      const font = { ...curFont };
      for (const key of FONT_GEOMETRY_KEYS) {
        if (key in srcFont && srcFont[key] !== undefined) font[key] = srcFont[key];
      }
      next.font = font;
    }
    return next as unknown as Layer;
  });

  return { layers, matched };
}
