import { cleanTitleFromFilename } from '../../../shared/naming.js';
import { getUiActiveTracePrefixes } from '../../utils/namingPrefs.js';
import {
  BUILTIN_GRID_PRESETS,
  describeGridTreeStructure,
  matchGridPresetForRow,
} from '../../../shared/layout.js';
import type { CanvasRatio, GridNode, GridPreset, TabLayout } from '../../../shared/types.js';

/** 左侧任务列表行展示所需的最小行字段（与 Row 兼容，便于单测构造） */
export interface TaskDisplayRowLike {
  id?: string;
  exportName?: string | null;
  longVideo?: string | null;
  texts?: Record<string, string> | null;
  duration?: number | null;
  layout?: TabLayout | null;
  gridLayout?: GridNode | null;
  gridPresetId?: string | null;
  canvasRatio?: CanvasRatio | null;
}

export interface LayoutMeta {
  key: TabLayout;
  label: string;
  glyph: string;
}

/** 中性的小排版图标（取代原先彩色的「📌三屏」徽章） */
export const LAYOUT_META: Record<TabLayout, LayoutMeta> = {
  split3: { key: 'split3', label: '三屏', glyph: '▤3' },
  split2: { key: 'split2', label: '双屏', glyph: '▤' },
  duet: { key: 'duet', label: '对播', glyph: '◫' },
  pip: { key: 'pip', label: '小窗', glyph: '▣' },
  grid: { key: 'grid', label: '多格', glyph: '▦' },
  single: { key: 'single', label: '单屏', glyph: '▢' },
};

export function layoutMeta(layout: TabLayout | null | undefined): LayoutMeta {
  return (layout && LAYOUT_META[layout]) || LAYOUT_META.split2;
}

export function layoutGlyph(layout: TabLayout | null | undefined): string {
  return layoutMeta(layout).glyph;
}

/** 剥离富文本标记（[size=...] / [color=...] / [bg=...] / [b] / [i] / <c #...> 等），供任务列表显示纯文本标题 */
export function stripRichTextMarkup(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/\[\/?(?:color|size|bg|b|i|u)(?:=[^\]]*)?\]/gi, '')
    .replace(/<\/?c(?:\s+[^>]*)?>/gi, '');
}

/** 折叠所有空白/换行为单个空格 */
export function collapseWhitespace(text: string | null | undefined): string {
  return (text || '').replace(/[\uFEFF\u200B-\u200D\u2060]/g, '').replace(/\s+/g, ' ').trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 去掉重复的表格名前缀，例如表名「琳琅」时：
 *   "琳琅_01_为什么要祷告" -> "为什么要祷告"
 *   "琳琅-3 标题" -> "标题"
 * 仅在前缀后紧跟分隔符/序号时才剥离，避免误伤以表名开头的正常标题。
 */
export function stripTabPrefix(text: string, tabName?: string | null): string {
  const name = collapseWhitespace(tabName);
  if (!text || !name) return text;
  const re = new RegExp(`^${escapeRegExp(name)}(?:[\\s_\\-.、]+\\d{1,4})?[\\s_\\-.、]+`, 'u');
  const stripped = text.replace(re, '').trim();
  return stripped || text;
}

/** 剥离 exportName 中常见的「批次名_序号_」/「序号_」命名模板前缀 */
function stripExportNameTemplatePrefix(text: string): string {
  let out = text;
  // 例如 "琳琅_01_标题" / "批次A-003-标题"
  out = out.replace(/^[^\s_\-]{1,16}[_\-]\d{1,4}[_\-]+(?=\S)/u, '');
  // 例如 "001_标题" / "01-标题"
  out = out.replace(/^\d{1,4}[_\-.]+(?=\S)/u, '');
  out = out.trim();
  return out || text;
}

/**
 * 计算任务行的展示标题（标题优先）：
 * 1. row.texts.title（折叠空白）
 * 2. cleanTitleFromFilename(row.longVideo)
 * 3. row.exportName（去掉表名/序号模板前缀）
 * 4. 「任务 NN」
 * 所有候选均会去掉重复的表格名前缀。
 */
export function getTaskDisplayTitle(
  row: TaskDisplayRowLike,
  tabName?: string | null,
  index?: number
): string {
  const fromTitle = collapseWhitespace(stripRichTextMarkup(row.texts?.title));
  if (fromTitle) return stripTabPrefix(fromTitle, tabName);

  const tracePrefixes = getUiActiveTracePrefixes();
  const fromVideo = row.longVideo
    ? collapseWhitespace(
        cleanTitleFromFilename(
          row.longVideo,
          tracePrefixes.length > 0 ? { tracePrefixes } : undefined
        )
      )
    : '';
  if (fromVideo) return stripTabPrefix(fromVideo, tabName);

  const fromExport = collapseWhitespace(row.exportName);
  if (fromExport) return stripExportNameTemplatePrefix(stripTabPrefix(fromExport, tabName));

  return typeof index === 'number' ? `任务 ${formatRowIndex(index)}` : '未命名任务';
}

/** 两位补零序号（不带 #），index 为 0 基 */
export function formatRowIndex(index: number): string {
  return String(index + 1).padStart(2, '0');
}

export interface RowStatusBadge {
  text: string;
  tooltip: string;
}

/**
 * 原「自动 / Ns / 待填」状态徽章：默认（有主视频 + 时长跟随视频 = 「自动」）时不显示；
 * 仅在偏离默认时返回一个琥珀色徽章：手动时长 → "Ns"，缺主视频 → "待填"。
 */
export function getRowStatusBadge(row: TaskDisplayRowLike): RowStatusBadge | null {
  const hasVideo = !!row.longVideo;
  if (row.duration) {
    return {
      text: `${row.duration}s`,
      tooltip: `独立时长：固定 ${row.duration} 秒（默认跟随主视频时长）${hasVideo ? '' : '；尚未填入主视频'}`,
    };
  }
  if (!hasVideo) {
    return { text: '待填', tooltip: '尚未填入主视频' };
  }
  return null;
}

export interface SidebarLayoutGroup {
  key: string;
  label: string;
  fullLabel: string;
  layout: TabLayout;
  isCustomPreset: boolean;
  rowIds: string[];
  count: number;
  selectedCount: number;
  isAllSelected: boolean;
  isPartial: boolean;
}

export interface SidebarRatioGroup {
  ratio: CanvasRatio;
  label: string;
  rowIds: string[];
  count: number;
  selectedCount: number;
  isAllSelected: boolean;
  isPartial: boolean;
}

function formatGridPresetChipLabel(preset: GridPreset): string {
  if (!preset.isBuiltin) return preset.name.trim() || '自定义多格';
  // 内置预设名一般含 emoji 与括号长说明，如「🔥 1主+4副 (爆款五分屏)」-> 精简为「1主+4副」
  const withoutParens = preset.name.replace(/\s*[（(][^）)]*[）)]\s*$/u, '').trim();
  const stripped = withoutParens.replace(/^[^\p{L}\p{N}]+/u, '').trim();
  return stripped || preset.name;
}

export function resolveRowLayoutGroupMeta(
  row: TaskDisplayRowLike,
  opts: {
    tabLayout?: TabLayout | null;
    tabGridLayout?: GridNode | null;
    tabCanvasRatio?: CanvasRatio | null;
    defaultCanvasRatio?: CanvasRatio | null;
    customGridPresets?: GridPreset[];
  }
): { key: string; label: string; fullLabel: string; layout: TabLayout; isCustomPreset: boolean } {
  const effLayout: TabLayout = row.layout || opts.tabLayout || 'split2';
  if (effLayout !== 'grid') {
    const meta = layoutMeta(effLayout);
    return {
      key: `layout:${effLayout}`,
      label: meta.label,
      fullLabel: meta.label,
      layout: effLayout,
      isCustomPreset: false,
    };
  }

  const effRatio: CanvasRatio | null =
    row.canvasRatio || opts.tabCanvasRatio || opts.defaultCanvasRatio || null;
  const allPresets = [...(opts.customGridPresets || []), ...BUILTIN_GRID_PRESETS];
  const matched = matchGridPresetForRow(
    { gridPresetId: row.gridPresetId, gridLayout: row.gridLayout, canvasRatio: row.canvasRatio },
    allPresets,
    opts.tabGridLayout,
    effRatio
  );
  if (matched) {
    return {
      key: `grid:preset:${matched.id}`,
      label: formatGridPresetChipLabel(matched),
      fullLabel: matched.name,
      layout: 'grid',
      isCustomPreset: !matched.isBuiltin,
    };
  }

  const tree = row.gridLayout || opts.tabGridLayout;
  if (tree) {
    const desc = describeGridTreeStructure(tree);
    return {
      key: `grid:struct:${desc.signature}`,
      label: desc.label,
      fullLabel: `自定义多格 · ${desc.label}`,
      layout: 'grid',
      isCustomPreset: false,
    };
  }

  return {
    key: 'grid:custom',
    label: '自定义多格',
    fullLabel: '自定义多格（未保存预设）',
    layout: 'grid',
    isCustomPreset: false,
  };
}

/**
 * 构建左侧任务栏精细化布局分组：
 * 基础分屏（三屏/双屏/对播/小窗/单屏）各自独立；
 * 多格行不再笼统归为「多格」，而是按所匹配的具体预设（自定义预设 / 内置预设 / 未保存自定义多格）拆分。
 */
export function buildSidebarLayoutGroups(
  rows: Array<TaskDisplayRowLike & { id: string }>,
  opts: {
    tabLayout?: TabLayout | null;
    tabGridLayout?: GridNode | null;
    tabCanvasRatio?: CanvasRatio | null;
    defaultCanvasRatio?: CanvasRatio | null;
    customGridPresets?: GridPreset[];
    selectedRowSet: Set<string>;
  }
): SidebarLayoutGroup[] {
  const map = new Map<
    string,
    {
      key: string;
      label: string;
      fullLabel: string;
      layout: TabLayout;
      isCustomPreset: boolean;
      rowIds: string[];
      selectedCount: number;
    }
  >();

  for (const row of rows) {
    const g = resolveRowLayoutGroupMeta(row, opts);
    let bucket = map.get(g.key);
    if (!bucket) {
      bucket = {
        ...g,
        rowIds: [],
        selectedCount: 0,
      };
      map.set(g.key, bucket);
    }
    bucket.rowIds.push(row.id);
    if (opts.selectedRowSet.has(row.id)) {
      bucket.selectedCount++;
    }
  }

  const basicOrder = ['layout:split3', 'layout:split2', 'layout:duet', 'layout:pip', 'layout:single'];
  const customOrder = (opts.customGridPresets || []).map((p) => `grid:preset:${p.id}`);
  const builtinOrder = BUILTIN_GRID_PRESETS.map((p) => `grid:preset:${p.id}`);

  const sortRank = (key: string): number => {
    const bIdx = basicOrder.indexOf(key);
    if (bIdx >= 0) return bIdx;
    const cIdx = customOrder.indexOf(key);
    if (cIdx >= 0) return 100 + cIdx;
    const gIdx = builtinOrder.indexOf(key);
    if (gIdx >= 0) return 500 + gIdx;
    if (key === 'grid:custom') return 900;
    return 950;
  };

  const sorted = Array.from(map.values()).sort((a, b) => sortRank(a.key) - sortRank(b.key));
  const labelTotals = new Map<string, number>();
  for (const item of sorted) {
    labelTotals.set(item.label, (labelTotals.get(item.label) || 0) + 1);
  }
  const labelSeen = new Map<string, number>();

  return sorted.map((item) => {
    const totalSame = labelTotals.get(item.label) || 0;
    let displayLabel = item.label;
    if (totalSame > 1 && item.key.startsWith('grid:struct:')) {
      const idx = (labelSeen.get(item.label) || 0) + 1;
      labelSeen.set(item.label, idx);
      displayLabel = `${item.label}#${idx}`;
    }
    const count = item.rowIds.length;
    return {
      ...item,
      label: displayLabel,
      count,
      isAllSelected: count > 0 && item.selectedCount === count,
      isPartial: item.selectedCount > 0 && item.selectedCount < count,
    };
  });
}

const RATIO_ORDER: CanvasRatio[] = ['9:16', '1:1', '4:5', '16:9'];

/**
 * 构建左侧任务栏画幅比例筛选分组（9:16 / 1:1 / 4:5 / 16:9）
 */
export function buildSidebarRatioGroups(
  rows: Array<TaskDisplayRowLike & { id: string }>,
  opts: {
    tabCanvasRatio?: CanvasRatio | null;
    defaultCanvasRatio?: CanvasRatio | null;
    selectedRowSet: Set<string>;
  }
): SidebarRatioGroup[] {
  const buckets = new Map<CanvasRatio, { rowIds: string[]; selectedCount: number }>();

  for (const row of rows) {
    const ratio: CanvasRatio =
      row.canvasRatio || opts.tabCanvasRatio || opts.defaultCanvasRatio || '9:16';
    let b = buckets.get(ratio);
    if (!b) {
      b = { rowIds: [], selectedCount: 0 };
      buckets.set(ratio, b);
    }
    b.rowIds.push(row.id);
    if (opts.selectedRowSet.has(row.id)) {
      b.selectedCount++;
    }
  }

  const out: SidebarRatioGroup[] = [];
  for (const ratio of RATIO_ORDER) {
    const b = buckets.get(ratio);
    if (!b || b.rowIds.length === 0) continue;
    const count = b.rowIds.length;
    out.push({
      ratio,
      label: ratio,
      rowIds: b.rowIds,
      count,
      selectedCount: b.selectedCount,
      isAllSelected: count > 0 && b.selectedCount === count,
      isPartial: b.selectedCount > 0 && b.selectedCount < count,
    });
  }
  return out;
}
