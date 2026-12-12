import { getRowLayers } from '../../../shared/row-layers.js';
import type { Layer, Row, TextCardLayer } from '../../../shared/types.js';

export type LayerEditScope = 'row' | 'template';

const EDIT_SCOPE_STORAGE_KEY = 'split_studio_layer_edit_scope';

/**
 * 修改范围默认始终为「仅本条」（'row'）。
 * 历史版本曾将 'template' 持久化进 localStorage，容易导致换工程/重启后用户无感知停留在「同模板全部」模式，
 * 给单条任务加贴纸/emoji 时误同步到同模板的其他任务。因此此处强制以 'row' 启动并清理旧缓存。
 */
export function readLayerEditScope(): LayerEditScope {
  try {
    localStorage.removeItem(EDIT_SCOPE_STORAGE_KEY);
  } catch {
    // ignore
  }
  return 'row';
}

export function writeLayerEditScope(_scope: LayerEditScope): void {
  try {
    // 仅保留当前会话内生效，不跨刷新/跨工程持久化，避免误同步串行
    localStorage.removeItem(EDIT_SCOPE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** 找出当前标签页中与 activeRow 使用同一个有效 presetId 的所有行（含 activeRow 自身） */
export function getSameTemplateRows(
  rows: Row[],
  activeRow: Row | undefined,
  defaultPresetId: string
): Row[] {
  if (!activeRow || !Array.isArray(rows) || rows.length === 0) return [];
  const activePid = activeRow.presetId || defaultPresetId;
  return rows.filter((r) => (r.presetId || defaultPresetId) === activePid);
}

/**
 * 在「同模板全部」模式下，把对某个图层的属性补丁安全合并到其他同模板行：
 * - 按 id 匹配（若无则按同 type + slot 兜底）
 * - 深度合并 font 对象
 * - 对非固定文字图层（如 title / invite 槽位），自动剥离 defaultText，防止把当前行的标题文案误覆盖到其他行
 */
export function propagateLayerPatchToRow(
  targetRow: Row,
  presetLayers: Layer[] | undefined,
  sourceLayer: Layer,
  patch: Partial<Layer>
): Layer[] | null {
  const baseLayers = structuredClone(getRowLayers(targetRow, presetLayers));
  let idx = baseLayers.findIndex((l) => l.id === sourceLayer.id);
  if (idx < 0 && (sourceLayer.type === 'textCard' || sourceLayer.type === 'waCard')) {
    const srcSlot = (sourceLayer as TextCardLayer).slot;
    if (srcSlot) {
      idx = baseLayers.findIndex(
        (l) => l.type === sourceLayer.type && (l as TextCardLayer).slot === srcSlot
      );
    }
  }
  if (idx < 0) return null;

  const existing = baseLayers[idx];
  const safePatch: Record<string, unknown> = { ...(patch as Record<string, unknown>) };

  // 保护其他行的独立文案槽位：非固定文字图层同步样式时不覆盖其他行各自的 defaultText
  const isNonFixedSlotText =
    existing.type === 'textCard' &&
    !(existing as TextCardLayer).fixedText &&
    safePatch.fixedText !== true;
  if (isNonFixedSlotText && 'defaultText' in safePatch) {
    delete safePatch.defaultText;
  }

  if (
    safePatch.font &&
    typeof safePatch.font === 'object' &&
    (existing as any).font &&
    typeof (existing as any).font === 'object'
  ) {
    safePatch.font = {
      ...(existing as any).font,
      ...(safePatch.font as Record<string, unknown>),
    };
  }

  baseLayers[idx] = { ...existing, ...safePatch } as Layer;
  return baseLayers;
}

/**
 * 在「同模板全部」模式下，把结构性图层列表变更（新增/删除/排序/打组）同步到其他同模板行，
 * 同时保留目标行原有非固定文字图层的 defaultText，避免各行标题互相串味。
 */
export function propagateLayersListToRow(
  targetRow: Row,
  presetLayers: Layer[] | undefined,
  nextLayers: Layer[]
): Layer[] {
  const prevLayers = getRowLayers(targetRow, presetLayers);
  const prevTextById = new Map<string, string>();
  const prevTextBySlot = new Map<string, string>();
  for (const l of prevLayers) {
    if (l.type === 'textCard' && !l.fixedText && typeof l.defaultText === 'string') {
      prevTextById.set(l.id, l.defaultText);
      if (l.slot) prevTextBySlot.set(l.slot, l.defaultText);
    }
  }

  return structuredClone(nextLayers).map((l) => {
    if (l.type === 'textCard' && !l.fixedText) {
      const kept = prevTextById.get(l.id) ?? (l.slot ? prevTextBySlot.get(l.slot) : undefined);
      if (kept !== undefined) {
        return { ...l, defaultText: kept };
      }
    }
    return l;
  });
}

/**
 * 在「同模板全部」模式下，仅把“新增的单个图层”追加到其他同模板行，
 * 避免用当前行的整个图层数组覆盖其他行各自微调过的位置、尺寸或独有贴纸。
 */
export function propagateAddedLayerToRow(
  targetRow: Row,
  presetLayers: Layer[] | undefined,
  addedLayer: Layer
): Layer[] {
  const baseLayers = structuredClone(getRowLayers(targetRow, presetLayers));
  if (baseLayers.some((l) => l.id === addedLayer.id)) {
    return baseLayers;
  }
  return [...baseLayers, structuredClone(addedLayer)];
}

/** 将常用十六进制色值转为简短中文色名（用于属性折叠栏摘要） */
export function shortColorLabel(hex?: string): string {
  const c = (hex || '#ffffff').trim().toUpperCase();
  const map: Record<string, string> = {
    '#FFFFFF': '白',
    '#FFF': '白',
    '#000000': '黑',
    '#000': '黑',
    '#FACC15': '黄',
    '#FDE047': '亮黄',
    '#FEF08A': '浅黄',
    '#EF4444': '红',
    '#DC2626': '红',
    '#3B82F6': '蓝',
    '#2563EB': '宝蓝',
    '#38BDF8': '天蓝',
    '#10B981': '绿',
    '#22C55E': '绿',
    '#F97316': '橙',
  };
  return map[c] || c;
}
