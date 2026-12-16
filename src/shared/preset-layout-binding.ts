import type {
  CanvasRatio,
  GridNode,
  GridPreset,
  Preset,
  PresetLayoutSnapshot,
  ProjectDefaults,
  Row,
  Tab,
  TabLayout,
} from './types.js';
import {
  BUILTIN_GRID_PRESETS,
  DEFAULT_GRID_LAYOUT,
  getCanvasDimensions,
  matchGridPresetForRow,
  primaryHorizontalSplitPx,
  resolveGridWindow,
  splitPxFor,
} from './layout.js';
import {
  AssignAlgoMode,
  LayoutChoiceItem,
  buildLayoutAssignRowPatch,
  getAllAvailableLayoutChoices,
} from './batch-assign.js';
import { isBuiltinPreset } from './defaults.js';
import { shuffleAssign } from './cycle-assign.js';

export type PresetMatchTier = 0 | 1 | 2 | 3;

export interface ResolvedPresetLayoutBinding {
  /** 'layouts' = 绑定了具体布局；'ratios' = 仅按画幅绑定；'any' = 不限布局（通用） */
  mode: 'layouts' | 'ratios' | 'any';
  layoutIds: string[];
  ratios: CanvasRatio[];
  /** 'explicit' = 用户显式设置；'inferred' = 根据旧模板分组名/名称自动识别兜底；'default' = 未设置默认通用 */
  source: 'explicit' | 'inferred' | 'default';
  /** 完整可读说明，例如「1:1左3右1」「自动识别：9:16 画幅通用」「不限布局（通用）」 */
  label: string;
  /** 紧凑徽标文案，例如「1:1左3右1」「自动: 9:16」「通用」 */
  shortLabel: string;
}

const VALID_RATIOS: readonly CanvasRatio[] = ['9:16', '1:1', '4:5', '16:9'];

/** 去掉 LayoutChoiceItem 名称前面的星标/图标装饰，得到纯净布局名 */
export function cleanLayoutChoiceName(name: string): string {
  return String(name || '')
    .replace(/^[⭐🔥⚡田三\s]+/u, '')
    .trim();
}

function normalizeMatchKey(raw: string): string {
  return cleanLayoutChoiceName(raw).toLowerCase().replace(/\s+/g, '');
}

/** 从分类/名称文本中识别画幅比例（如 '9:16'、'竖屏9:16'、'1:1 方形' 等） */
export function extractRatioFromLabel(raw: string | undefined | null): CanvasRatio | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  for (const r of VALID_RATIOS) {
    if (s.includes(r)) return r;
  }
  const lower = s.toLowerCase();
  if (lower.includes('9：16')) return '9:16';
  if (lower.includes('1：1') || lower === '方形' || lower === '正方形') return '1:1';
  if (lower.includes('4：5') || lower === '信息流') return '4:5';
  if (lower.includes('16：9') || lower === '横屏') return '16:9';
  return null;
}

/** 合并全局自定义多格预设与工程内自定义多格预设（去重） */
export function mergeCustomGridPresets(
  globalCustom: GridPreset[] = [],
  projectCustom: GridPreset[] = []
): GridPreset[] {
  const map = new Map<string, GridPreset>();
  for (const gp of globalCustom) {
    if (gp?.id) map.set(gp.id, gp);
  }
  for (const gp of projectCustom) {
    if (gp?.id && !map.has(gp.id)) map.set(gp.id, gp);
  }
  return Array.from(map.values());
}

/**
 * 识别某一行当前生效的 LayoutChoiceItem.id：
 * - 基础分屏：'basic:split2' / 'basic:split3' / 'basic:duet' / 'basic:pip' / 'basic:single'
 * - 自定义多宫格：'custom:<gridPresetId>'
 * - 内置多宫格：'builtin:<gridPresetId>'
 * - 自由手切未命名的多宫格：null（仍可通过 canvasRatio 匹配画幅通用预设）
 */
export function detectRowLayoutChoiceId(
  row: Pick<Row, 'layout' | 'gridLayout' | 'gridPresetId'> & { canvasRatio?: CanvasRatio | null },
  tab?: Pick<Tab, 'layout' | 'gridLayout' | 'canvasRatio'> | null,
  customGridPresets: GridPreset[] = [],
  defaults?: Pick<ProjectDefaults, 'canvasRatio'> | null
): string | null {
  const layout: TabLayout = row.layout || tab?.layout || 'split2';
  if (layout === 'grid') {
    const allGridPresets = [...customGridPresets, ...BUILTIN_GRID_PRESETS];
    const effRatio = row.canvasRatio || tab?.canvasRatio || defaults?.canvasRatio || null;
    const matched = matchGridPresetForRow(row, allGridPresets, tab?.gridLayout || null, effRatio);
    if (!matched) return null;
    return matched.isBuiltin ? `builtin:${matched.id}` : `custom:${matched.id}`;
  }
  return `basic:${layout}`;
}

export function getRowEffectiveRatio(
  row: Pick<Row, 'canvasRatio'>,
  tab?: Pick<Tab, 'canvasRatio'> | null,
  defaults?: Pick<ProjectDefaults, 'canvasRatio'> | null
): CanvasRatio {
  return row.canvasRatio || tab?.canvasRatio || defaults?.canvasRatio || '9:16';
}

export type PresetSplitBucket = '1' | '2' | '3' | '4' | '5+' | 'any';

export interface PresetSplitFilterMeta {
  id: PresetSplitBucket;
  label: string;
  color: string;
  bg: string;
}

/** 简化分屏筛选：直接按画布实际分块数归类（几块就是几分屏），告别按上下/左右/网格拆一堆名字 */
export const PRESET_SPLIT_COUNT_FILTERS: readonly PresetSplitFilterMeta[] = [
  { id: '1', label: '单屏', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.2)' },
  { id: '2', label: '2分屏', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.2)' },
  { id: '3', label: '3分屏', color: '#a855f7', bg: 'rgba(168, 85, 247, 0.22)' },
  { id: '4', label: '4分屏', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.22)' },
  { id: '5+', label: '5分屏+', color: '#fb7185', bg: 'rgba(251, 113, 133, 0.22)' },
  { id: 'any', label: '通用', color: '#2dd4bf', bg: 'rgba(45, 212, 191, 0.2)' },
];

export function countGridNodeLeaves(node?: GridNode | null): number {
  if (!node) return 0;
  if (node.type === 'leaf') return 1;
  return countGridNodeLeaves(node.first) + countGridNodeLeaves(node.second);
}

/** 根据预设的真实布局/网格结构计算画布分成了几块视频槽位 */
export function getPresetSplitCount(
  preset: Preset,
  spec?: Pick<PresetPreviewSpec, 'layout' | 'gridLayout'> | null
): number {
  const layout = spec?.layout || preset.layoutSnapshot?.layout || (preset.layoutTag as TabLayout | undefined);
  const grid = spec?.gridLayout || preset.layoutSnapshot?.gridLayout || null;
  if (layout === 'single') return 1;
  if (layout === 'split2' || layout === 'duet' || layout === 'pip') return 2;
  if (layout === 'split3') return 3;
  if (layout === 'grid') {
    const leaves = countGridNodeLeaves(grid);
    if (leaves > 0) return leaves;
    // 名称兜底识别（例如 4格/5格/6格/7格/左2右1/左3右1）
    const text = `${preset.name || ''} ${preset.category || ''}`;
    if (/[七7]格|[七7]分屏|上3中1下3|上1下2×3/.test(text)) return 7;
    if (/[六6]格|[六6]分屏|上3中1下2/.test(text)) return 6;
    if (/[五5]格|[五5]分屏|1主4副/.test(text)) return 5;
    if (/[四4]格|[四4]分屏|左3右1|1主3副/.test(text)) return 4;
    if (/[三3]格|[三3]分屏|左2右1|左1右2|1主2副/.test(text)) return 3;
    return 5;
  }
  return 0;
}

/** 将预设归入「单屏 / 2分屏 / 3分屏 / 4分屏 / 5分屏+ / 通用」筛选桶 */
export function getPresetSplitBucket(
  preset: Preset,
  spec?: Pick<PresetPreviewSpec, 'layout' | 'gridLayout' | 'binding'> | null
): PresetSplitBucket {
  if (preset.layoutBindingMode === 'any' || (spec?.binding.mode === 'any' && !preset.layoutSnapshot && (!preset.layoutTag || preset.layoutTag === 'all'))) {
    return 'any';
  }
  const cnt = getPresetSplitCount(preset, spec);
  if (cnt <= 0) return 'any';
  if (cnt === 1) return '1';
  if (cnt === 2) return '2';
  if (cnt === 3) return '3';
  if (cnt === 4) return '4';
  return '5+';
}

export function formatSplitCountLabel(count: number): string {
  if (count <= 1) return '单屏';
  return `${count}分屏`;
}

export function getLayoutChoiceDisplayName(
  layoutChoiceId: string | null | undefined,
  layoutChoices: LayoutChoiceItem[]
): string {
  if (!layoutChoiceId) return '自由多格';
  if (layoutChoiceId === 'basic:single') return '单屏';
  const found = layoutChoices.find((c) => c.id === layoutChoiceId);
  return found ? cleanLayoutChoiceName(found.name) : layoutChoiceId;
}

/**
 * 解析图层模板最终生效的布局/画幅绑定（显式绑定 > 分类/名称自动识别兜底 > 全通用）。
 */
export function resolvePresetLayoutBinding(
  preset: Preset,
  layoutChoices: LayoutChoiceItem[] = []
): ResolvedPresetLayoutBinding {
  // 1. 显式设为「全通用」：禁止触发名称自动推断
  if (preset.layoutBindingMode === 'any') {
    return {
      mode: 'any',
      layoutIds: [],
      ratios: [],
      source: 'explicit',
      label: '不限布局（通用）',
      shortLabel: '通用',
    };
  }

  // 2. 显式绑定布局或画幅
  const explicitLayouts = Array.from(
    new Set((preset.boundLayoutIds || []).map((x) => String(x || '').trim()).filter(Boolean))
  );
  const explicitRatios = Array.from(
    new Set(
      (preset.boundRatios || []).filter((r): r is CanvasRatio =>
        VALID_RATIOS.includes(r as CanvasRatio)
      )
    )
  );

  if (explicitLayouts.length > 0 || explicitRatios.length > 0) {
    const names = explicitLayouts.map((id) => getLayoutChoiceDisplayName(id, layoutChoices));
    let shortLabel = '';
    let label = '';
    if (explicitLayouts.length > 0 && explicitRatios.length === 0) {
      shortLabel = names.length === 1 ? names[0] : `${names[0]} 等${names.length}款`;
      label = `绑定布局：${names.join('、')}`;
    } else if (explicitLayouts.length === 0 && explicitRatios.length > 0) {
      const rStr = explicitRatios.join('/');
      shortLabel = `${rStr} 通用`;
      label = `绑定画幅：${rStr} 通用`;
    } else {
      const rStr = explicitRatios.join('/');
      shortLabel =
        names.length === 1 ? `${names[0]} + ${rStr}` : `${names[0]} 等${names.length}款 + ${rStr}`;
      label = `绑定布局：${names.join('、')} · 画幅：${rStr}`;
    }
    return {
      mode: explicitLayouts.length > 0 ? 'layouts' : 'ratios',
      layoutIds: explicitLayouts,
      ratios: explicitRatios,
      source: 'explicit',
      label,
      shortLabel,
    };
  }

  // 3. 自动推断兜底（仅对非官方自定义模板生效，保持官方预设默认全通用）
  if (!isBuiltinPreset(preset)) {
    const rawCategory = (preset.category || '').trim();
    const catKey = rawCategory ? normalizeMatchKey(rawCategory) : '';

    // 3a. 优先按分类名精确匹配某个布局（自定义多格优先，再匹配内置多格与基础分屏）
    if (catKey && catKey !== '未分类' && catKey !== 'custom' && catKey !== '官方精选') {
      const orderedChoices = [
        ...layoutChoices.filter((c) => c.category === 'custom_grid'),
        ...layoutChoices.filter((c) => c.category === 'builtin_grid'),
        ...layoutChoices.filter((c) => c.category === 'basic'),
      ];
      const matchedChoice = orderedChoices.find((c) => normalizeMatchKey(c.name) === catKey);
      if (matchedChoice) {
        const cleanName = cleanLayoutChoiceName(matchedChoice.name);
        return {
          mode: 'layouts',
          layoutIds: [matchedChoice.id],
          ratios: [],
          source: 'inferred',
          label: `自动识别（按分组名）：${cleanName}`,
          shortLabel: `自动: ${cleanName}`,
        };
      }

      // 3b. 分类名未命中具体布局名，但命中画幅比例（如 '9:16' / '竖屏9:16' / '1:1'）
      const inferredRatio = extractRatioFromLabel(rawCategory);
      if (inferredRatio) {
        return {
          mode: 'ratios',
          layoutIds: [],
          ratios: [inferredRatio],
          source: 'inferred',
          label: `自动识别（按分组名）：${inferredRatio} 画幅通用`,
          shortLabel: `自动: ${inferredRatio}`,
        };
      }
    }
  }

  return {
    mode: 'any',
    layoutIds: [],
    ratios: [],
    source: 'default',
    label: '不限布局（通用）',
    shortLabel: '通用',
  };
}

/**
 * 计算某个图层模板与目标布局/画幅的匹配等级：
 * - 3 = 精确命中绑定布局 ID
 * - 2 = 命中绑定画幅比例
 * - 1 = 通用模板（不限布局）
 * - 0 = 不兼容（绑定了其他布局或画幅）
 */
export function scorePresetMatchForLayout(
  preset: Preset,
  targetLayoutId: string | null,
  targetRatio: CanvasRatio,
  layoutChoices: LayoutChoiceItem[] = []
): PresetMatchTier {
  const binding = resolvePresetLayoutBinding(preset, layoutChoices);
  if (binding.mode === 'any') return 1;
  if (targetLayoutId && binding.layoutIds.includes(targetLayoutId)) return 3;
  if (binding.ratios.includes(targetRatio)) return 2;
  return 0;
}

export interface RowLayoutTargetMeta {
  rowId: string;
  layoutChoiceId: string | null;
  canvasRatio: CanvasRatio;
}

export interface UnmatchedLayoutBucket {
  bucketKey: string;
  layoutChoiceId: string | null;
  layoutName: string;
  canvasRatio: CanvasRatio;
  rowCount: number;
}

export interface PresetBucketAssignResult {
  presetByRowId: Record<string, string>;
  unmatchedBuckets: UnmatchedLayoutBucket[];
  assignedRowCount: number;
}

function buildSequenceForPool<T>(
  pool: T[],
  count: number,
  algoMode: AssignAlgoMode,
  chunkSize: number
): T[] {
  if (pool.length === 0 || count <= 0) return [];
  if (pool.length === 1) return Array.from({ length: count }, () => pool[0]);
  if (algoMode === 'cycle') {
    return Array.from({ length: count }, (_, i) => pool[i % pool.length]);
  }
  if (algoMode === 'shuffle') {
    return shuffleAssign(pool, count);
  }
  if (algoMode === 'random') {
    return Array.from({ length: count }, () => pool[Math.floor(Math.random() * pool.length)]);
  }
  const validChunk = Math.max(1, chunkSize);
  return Array.from({ length: count }, (_, i) => {
    const grp = Math.floor(i / validChunk);
    return pool[grp % pool.length];
  });
}

/**
 * 批量混排核心：为目标任务行分配覆层预设。
 * - matchByLayout = false：全池统一轮配（兼容旧逻辑）
 * - matchByLayout = true：按每行生效的 (布局, 画幅) 自动分桶，每个桶优先在精确绑定(tier=3) -> 同画幅(tier=2) -> 通用(tier=1) 最高可用层级里独立轮配，绝不跨布局错配！
 */
export function assignPresetsByRowLayout(
  rowsMeta: RowLayoutTargetMeta[],
  selectedPresets: Preset[],
  layoutChoices: LayoutChoiceItem[],
  algoMode: AssignAlgoMode,
  chunkSize: number = 5,
  opts?: { matchByLayout?: boolean }
): PresetBucketAssignResult {
  const presetByRowId: Record<string, string> = {};
  if (rowsMeta.length === 0 || selectedPresets.length === 0) {
    return { presetByRowId, unmatchedBuckets: [], assignedRowCount: 0 };
  }

  if (!opts?.matchByLayout) {
    const seq = buildSequenceForPool(selectedPresets, rowsMeta.length, algoMode, chunkSize);
    rowsMeta.forEach((m, idx) => {
      if (seq[idx]) presetByRowId[m.rowId] = seq[idx].id;
    });
    return {
      presetByRowId,
      unmatchedBuckets: [],
      assignedRowCount: Object.keys(presetByRowId).length,
    };
  }

  // 按 (layoutChoiceId, canvasRatio) 分桶，保持桶内行顺序
  const buckets = new Map<
    string,
    {
      layoutChoiceId: string | null;
      canvasRatio: CanvasRatio;
      rowIds: string[];
    }
  >();

  for (const m of rowsMeta) {
    const key = `${m.layoutChoiceId || '__free__'}|${m.canvasRatio}`;
    let b = buckets.get(key);
    if (!b) {
      b = {
        layoutChoiceId: m.layoutChoiceId,
        canvasRatio: m.canvasRatio,
        rowIds: [],
      };
      buckets.set(key, b);
    }
    b.rowIds.push(m.rowId);
  }

  const unmatchedBuckets: UnmatchedLayoutBucket[] = [];

  for (const [bucketKey, bucket] of buckets.entries()) {
    const tier3: Preset[] = [];
    const tier2: Preset[] = [];
    const tier1: Preset[] = [];

    for (const p of selectedPresets) {
      const score = scorePresetMatchForLayout(
        p,
        bucket.layoutChoiceId,
        bucket.canvasRatio,
        layoutChoices
      );
      if (score === 3) tier3.push(p);
      else if (score === 2) tier2.push(p);
      else if (score === 1) tier1.push(p);
    }

    const candidates = tier3.length > 0 ? tier3 : tier2.length > 0 ? tier2 : tier1;
    if (candidates.length === 0) {
      unmatchedBuckets.push({
        bucketKey,
        layoutChoiceId: bucket.layoutChoiceId,
        layoutName: getLayoutChoiceDisplayName(bucket.layoutChoiceId, layoutChoices),
        canvasRatio: bucket.canvasRatio,
        rowCount: bucket.rowIds.length,
      });
      continue;
    }

    const seq = buildSequenceForPool(candidates, bucket.rowIds.length, algoMode, chunkSize);
    bucket.rowIds.forEach((rowId, idx) => {
      if (seq[idx]) presetByRowId[rowId] = seq[idx].id;
    });
  }

  return {
    presetByRowId,
    unmatchedBuckets,
    assignedRowCount: Object.keys(presetByRowId).length,
  };
}

export interface LayoutCoverageGap {
  layoutChoiceId: string | null;
  layoutName: string;
  canvasRatio: CanvasRatio;
  availablePresetIds: string[];
}

/**
 * 供「批量混排中心」实时检测：目标布局集合中，有哪些布局在当前已勾选预设里缺少匹配项，
 * 同时给出可一键补勾的候选预设 ID。
 */
export function analyzePresetLayoutCoverage(
  targetSpecs: Array<{ layoutChoiceId: string | null; canvasRatio: CanvasRatio }>,
  selectedPresets: Preset[],
  allPresets: Preset[],
  layoutChoices: LayoutChoiceItem[]
): LayoutCoverageGap[] {
  const seen = new Set<string>();
  const gaps: LayoutCoverageGap[] = [];

  for (const spec of targetSpecs) {
    const key = `${spec.layoutChoiceId || '__free__'}|${spec.canvasRatio}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const hasMatchedSelected = selectedPresets.some(
      (p) => scorePresetMatchForLayout(p, spec.layoutChoiceId, spec.canvasRatio, layoutChoices) > 0
    );
    if (hasMatchedSelected) continue;

    const customAll = allPresets.filter((p) => !isBuiltinPreset(p));
    const exactIds = customAll
      .filter((p) => scorePresetMatchForLayout(p, spec.layoutChoiceId, spec.canvasRatio, layoutChoices) === 3)
      .map((p) => p.id);
    const ratioIds =
      exactIds.length > 0
        ? exactIds
        : customAll
            .filter(
              (p) =>
                scorePresetMatchForLayout(p, spec.layoutChoiceId, spec.canvasRatio, layoutChoices) === 2
            )
            .map((p) => p.id);

    gaps.push({
      layoutChoiceId: spec.layoutChoiceId,
      layoutName: getLayoutChoiceDisplayName(spec.layoutChoiceId, layoutChoices),
      canvasRatio: spec.canvasRatio,
      availablePresetIds: ratioIds,
    });
  }

  return gaps;
}

/**
 * 一键勾选匹配目标布局的覆层预设：
 * 对每个目标布局优先选 tier 3（精确绑定），若无则选 tier 2（同画幅绑定），绝不把无关布局的模板混进来。
 */
export function findAutoSelectPresetIdsForLayouts(
  allPresets: Preset[],
  targetSpecs: Array<{ layoutChoiceId: string | null; canvasRatio: CanvasRatio }>,
  layoutChoices: LayoutChoiceItem[]
): string[] {
  const result = new Set<string>();
  const customOnly = allPresets.filter((p) => !isBuiltinPreset(p));
  const searchPool = customOnly.length > 0 ? customOnly : allPresets;

  for (const spec of targetSpecs) {
    const tier3 = searchPool.filter(
      (p) => scorePresetMatchForLayout(p, spec.layoutChoiceId, spec.canvasRatio, layoutChoices) === 3
    );
    if (tier3.length > 0) {
      tier3.forEach((p) => result.add(p.id));
      continue;
    }
    const tier2 = searchPool.filter(
      (p) => scorePresetMatchForLayout(p, spec.layoutChoiceId, spec.canvasRatio, layoutChoices) === 2
    );
    if (tier2.length > 0) {
      tier2.forEach((p) => result.add(p.id));
      continue;
    }
    const tier1 = searchPool.filter(
      (p) => scorePresetMatchForLayout(p, spec.layoutChoiceId, spec.canvasRatio, layoutChoices) === 1
    );
    tier1.forEach((p) => result.add(p.id));
  }

  return Array.from(result);
}

const LAYOUT_SHORT_NAMES: Record<TabLayout, string> = {
  single: '单屏',
  split2: '双屏',
  split3: '三屏',
  duet: '对播',
  pip: '小窗',
  grid: '多格',
};

/** 从当前任务行抓取完整布局快照，供「保存/另存为模板」整套打包保存 */
export function captureRowLayoutSnapshot(
  row: Pick<
    Row,
    | 'canvasRatio'
    | 'layout'
    | 'splitY'
    | 'splitFeather'
    | 'longPosition'
    | 'duetSplitX'
    | 'duetWindowY'
    | 'duetWindowH'
    | 'duetSwapVideos'
    | 'duetBgSource'
    | 'duetBgColor'
    | 'gridPresetId'
    | 'gridLayout'
    | 'gridWindowY'
    | 'gridWindowH'
    | 'pipX'
    | 'pipY'
    | 'pipW'
    | 'pipH'
    | 'pipBorderWidth'
    | 'pipBorderColor'
    | 'pipSwapVideos'
  >,
  tab?: Pick<Tab, 'layout' | 'gridLayout' | 'canvasRatio'> | null,
  defaults?: Partial<Pick<ProjectDefaults, 'canvasRatio' | 'splitY' | 'splitFeather' | 'longPosition'>> | null
): PresetLayoutSnapshot {
  const canvasRatio = getRowEffectiveRatio(row, tab, defaults);
  const layout: TabLayout = row.layout || tab?.layout || 'split2';
  const snapshot: PresetLayoutSnapshot = {
    canvasRatio,
    layout,
  };
  const effSplitY = typeof row.splitY === 'number' ? row.splitY : typeof defaults?.splitY === 'number' && defaults.splitY !== 0.5 ? defaults.splitY : undefined;
  if (typeof effSplitY === 'number') snapshot.splitY = effSplitY;
  const effFeather = typeof row.splitFeather === 'number' ? row.splitFeather : typeof defaults?.splitFeather === 'number' && defaults.splitFeather > 0 ? defaults.splitFeather : undefined;
  if (typeof effFeather === 'number') snapshot.splitFeather = effFeather;
  if (layout === 'split2' || layout === 'split3') {
    const effLongPos = row.longPosition || defaults?.longPosition;
    if (effLongPos === 'bottom') snapshot.longPosition = 'bottom';
    else if (row.longPosition === 'top') snapshot.longPosition = 'top';
  }
  if (layout === 'duet') {
    if (typeof row.duetSplitX === 'number') snapshot.duetSplitX = row.duetSplitX;
    if (typeof row.duetWindowY === 'number') snapshot.duetWindowY = row.duetWindowY;
    if (typeof row.duetWindowH === 'number') snapshot.duetWindowH = row.duetWindowH;
    if (typeof row.duetSwapVideos === 'boolean') snapshot.duetSwapVideos = row.duetSwapVideos;
    snapshot.duetBgSource = row.duetBgSource || 'main';
    if (snapshot.duetBgSource === 'color') {
      snapshot.duetBgColor = row.duetBgColor || '#000000';
    } else if (row.duetBgColor) {
      snapshot.duetBgColor = row.duetBgColor;
    }
  }
  if (layout === 'grid') {
    if (row.gridPresetId) snapshot.gridPresetId = row.gridPresetId;
    const tree = row.gridLayout || tab?.gridLayout || DEFAULT_GRID_LAYOUT;
    snapshot.gridLayout = structuredClone(tree);
    if (typeof row.gridWindowY === 'number') snapshot.gridWindowY = row.gridWindowY;
    if (typeof row.gridWindowH === 'number') snapshot.gridWindowH = row.gridWindowH;
    if (typeof row.gridWindowH === 'number') {
      snapshot.duetBgSource = row.duetBgSource || 'main';
      if (snapshot.duetBgSource === 'color') {
        snapshot.duetBgColor = row.duetBgColor || '#000000';
      } else if (row.duetBgColor) {
        snapshot.duetBgColor = row.duetBgColor;
      }
    }
  }
  if (layout === 'pip') {
    if (typeof row.pipX === 'number') snapshot.pipX = row.pipX;
    if (typeof row.pipY === 'number') snapshot.pipY = row.pipY;
    if (typeof row.pipW === 'number') snapshot.pipW = row.pipW;
    if (typeof row.pipH === 'number') snapshot.pipH = row.pipH;
    if (typeof row.pipBorderWidth === 'number') snapshot.pipBorderWidth = row.pipBorderWidth;
    if (row.pipBorderColor) snapshot.pipBorderColor = row.pipBorderColor;
    if (typeof row.pipSwapVideos === 'boolean') snapshot.pipSwapVideos = row.pipSwapVideos;
  }
  return snapshot;
}

/**
 * 判断模板是「完整预设」（自带画布：画幅 + 排版）还是「图层模板」（只有图层）。
 * 两者共用一个模板库，唯一区别就是有没有画布。
 */
export function presetHasCanvas(preset: Pick<Preset, 'layoutSnapshot'> | null | undefined): boolean {
  return Boolean(preset?.layoutSnapshot);
}

/**
 * 从模板构造整套布局补丁（仅读取 `preset.layoutSnapshot`）。
 * 返回 `null` 表示该模板是图层模板（不带画布），套用时保持当前行画布不变。
 */
export function buildLayoutPatchFromPreset(
  preset: Preset,
  row: Pick<Row, 'layout' | 'gridLayout' | 'gridPresetId' | 'canvasRatio'>,
  tab?: Pick<Tab, 'layout' | 'gridLayout' | 'canvasRatio'> | null,
  defaults?: Pick<ProjectDefaults, 'canvasRatio'> | null,
  customGridPresets: GridPreset[] = []
): { patch: Partial<Row>; targetLabel: string } | null {
  const snap = preset.layoutSnapshot;
  if (snap) {
    const patch: Partial<Row> = {
      canvasRatio: snap.canvasRatio,
      canvasWidth: null,
      canvasHeight: null,
      layout: snap.layout,
      splitY: typeof snap.splitY === 'number' ? snap.splitY : null,
      splitFeather: typeof snap.splitFeather === 'number' ? snap.splitFeather : null,
    };
    if (snap.layout === 'split2' || snap.layout === 'split3') {
      if (snap.longPosition === 'top' || snap.longPosition === 'bottom') {
        patch.longPosition = snap.longPosition;
      }
    }
    if (snap.layout === 'grid') {
      patch.gridPresetId = snap.gridPresetId ?? null;
      patch.gridLayout = snap.gridLayout ? structuredClone(snap.gridLayout) : null;
      patch.gridWindowY = typeof snap.gridWindowY === 'number' ? snap.gridWindowY : null;
      patch.gridWindowH = typeof snap.gridWindowH === 'number' ? snap.gridWindowH : null;
      if (typeof snap.gridWindowH === 'number') {
        patch.duetBgSource = snap.duetBgSource ?? 'main';
        patch.duetBgColor =
          snap.duetBgColor ?? (patch.duetBgSource === 'color' ? '#000000' : null);
      }
    } else {
      patch.gridPresetId = null;
      patch.gridLayout = null;
      patch.gridWindowY = null;
      patch.gridWindowH = null;
    }
    if (snap.layout === 'duet') {
      patch.duetSplitX = typeof snap.duetSplitX === 'number' ? snap.duetSplitX : null;
      patch.duetWindowY = typeof snap.duetWindowY === 'number' ? snap.duetWindowY : null;
      patch.duetWindowH = typeof snap.duetWindowH === 'number' ? snap.duetWindowH : null;
      if (typeof snap.duetSwapVideos === 'boolean') patch.duetSwapVideos = snap.duetSwapVideos;
      patch.duetBgSource = snap.duetBgSource ?? 'main';
      patch.duetBgColor =
        snap.duetBgColor ?? (patch.duetBgSource === 'color' ? '#000000' : null);
    }
    if (snap.layout === 'pip') {
      if (typeof snap.pipX === 'number') patch.pipX = snap.pipX;
      if (typeof snap.pipY === 'number') patch.pipY = snap.pipY;
      if (typeof snap.pipW === 'number') patch.pipW = snap.pipW;
      if (typeof snap.pipH === 'number') patch.pipH = snap.pipH;
      if (typeof snap.pipBorderWidth === 'number') patch.pipBorderWidth = snap.pipBorderWidth;
      if (snap.pipBorderColor) patch.pipBorderColor = snap.pipBorderColor;
      if (typeof snap.pipSwapVideos === 'boolean') patch.pipSwapVideos = snap.pipSwapVideos;
    }
    return {
      patch,
      targetLabel: `${snap.canvasRatio} · ${LAYOUT_SHORT_NAMES[snap.layout] || snap.layout}`,
    };
  }
  return null;
}

/**
 * 供「图层」面板开启「🔗 联动布局」时调用：
 * - 若新选模板已兼容当前行的布局/画幅（tier >= 1），返回 null（不打扰当前布局）；
 * - 若不兼容（tier === 0）：
 *   - 模板绑定了具体布局 -> 自动构造切换到第 1 个有效绑定布局的完整补丁（含画幅与视窗留白）；
 *   - 模板仅绑定了画幅 -> 自动构造切换画幅的补丁。
 */
export function buildLayoutSyncPatchForPreset(
  preset: Preset,
  row: Pick<Row, 'layout' | 'gridLayout' | 'gridPresetId' | 'canvasRatio'>,
  tab?: Pick<Tab, 'layout' | 'gridLayout' | 'canvasRatio'> | null,
  defaults?: Pick<ProjectDefaults, 'canvasRatio'> | null,
  customGridPresets: GridPreset[] = []
): { patch: Partial<Row>; targetLabel: string } | null {
  const layoutChoices = getAllAvailableLayoutChoices(customGridPresets);
  const currentLayoutId = detectRowLayoutChoiceId(row, tab, customGridPresets);
  const currentRatio = getRowEffectiveRatio(row, tab, defaults);

  // 已兼容当前布局/画幅：不改动布局
  if (scorePresetMatchForLayout(preset, currentLayoutId, currentRatio, layoutChoices) >= 1) {
    return null;
  }

  const binding = resolvePresetLayoutBinding(preset, layoutChoices);
  if (binding.layoutIds.length > 0) {
    const choice = layoutChoices.find((c) => binding.layoutIds.includes(c.id));
    if (choice) {
      const patch = buildLayoutAssignRowPatch(choice, {
        followLayoutRatio: true,
        currentRatio,
        currentLayout: row.layout || tab?.layout || 'split2',
        currentGridLayout: row.gridLayout || tab?.gridLayout || null,
      });
      return {
        patch,
        targetLabel: cleanLayoutChoiceName(choice.name),
      };
    }
  }

  if (binding.ratios.length > 0) {
    const targetRatio = binding.ratios[0];
    const staleGrid =
      row.gridPresetId &&
      customGridPresets.some((gp) => gp.id === row.gridPresetId && gp.canvasRatio && gp.canvasRatio !== targetRatio);
    return {
      patch: {
        canvasRatio: targetRatio,
        canvasWidth: null,
        canvasHeight: null,
        ...(staleGrid ? { gridPresetId: null } : {}),
      },
      targetLabel: `${targetRatio} 画幅`,
    };
  }

  return null;
}

export interface PresetPreviewSpec {
  canvasRatio: CanvasRatio;
  width: number;
  height: number;
  layout: TabLayout;
  splitY?: number | null;
  longPosition?: 'top' | 'bottom' | null;
  duetSplitX?: number | null;
  duetWindowY?: number | null;
  duetWindowH?: number | null;
  duetSwapVideos?: boolean | null;
  duetBgSource?: 'main' | 'sub' | 'color' | 'right' | 'left' | null;
  duetBgColor?: string | null;
  gridLayout: GridNode | null;
  gridWindowY: number | null;
  gridWindowH: number | null;
  pipX?: number | null;
  pipY?: number | null;
  pipW?: number | null;
  pipH?: number | null;
  pipBorderWidth?: number | null;
  pipBorderColor?: string | null;
  pipSwapVideos?: boolean | null;
  rowSplitPx: number;
  defaultSplitPx: number;
  /** 紧凑预览角标，例如 '1:1左2右1' / '1:1' / '9:16' */
  badgeLabel: string;
  binding: ResolvedPresetLayoutBinding;
}

const VALID_TAB_LAYOUTS: readonly TabLayout[] = ['single', 'split2', 'split3', 'duet', 'pip', 'grid'];

/**
 * 解析图层模板在画廊/快速编辑器中应当呈现的真实画幅比例、参考排版结构与分界线锚点像素，
 * 保证 1:1 / 4:5 / 16:9 / 9:16 与多格分屏参考线与主画布 100% 一致。
 */
export function resolvePresetPreviewSpec(
  preset: Preset,
  layoutChoices: LayoutChoiceItem[] = []
): PresetPreviewSpec {
  const snap = preset.layoutSnapshot;
  if (snap) {
    const finalRatio: CanvasRatio = snap.canvasRatio || '9:16';
    const { width, height } = getCanvasDimensions(finalRatio);
    const snapLayout: TabLayout = snap.layout || 'split2';
    let snapGrid: GridNode | null = null;
    if (snapLayout === 'grid') {
      if (snap.gridLayout) {
        snapGrid = snap.gridLayout;
      } else if (snap.gridPresetId) {
        const fromChoices = layoutChoices.find(
          (c) =>
            c.id === `custom:${snap.gridPresetId}` ||
            c.id === `builtin:${snap.gridPresetId}` ||
            c.gridPresetId === snap.gridPresetId
        );
        const fromBuiltin = BUILTIN_GRID_PRESETS.find((b) => b.id === snap.gridPresetId);
        snapGrid = fromChoices?.gridLayout || fromBuiltin?.tree || DEFAULT_GRID_LAYOUT;
      } else {
        snapGrid = DEFAULT_GRID_LAYOUT;
      }
    }
    const gridWin =
      snapLayout === 'grid' && snap.gridWindowY != null && snap.gridWindowH != null
        ? resolveGridWindow(snap.gridWindowY, snap.gridWindowH, height)
        : null;
    const rowSplitPx =
      snapLayout === 'grid' && snapGrid && !gridWin
        ? primaryHorizontalSplitPx(snapGrid, height)
        : splitPxFor(typeof snap.splitY === 'number' ? snap.splitY : 0.5, height);
    const defaultSplitPx = splitPxFor(0.5, height);
    const binding = resolvePresetLayoutBinding(preset, layoutChoices);
    return {
      canvasRatio: finalRatio,
      width,
      height,
      layout: snapLayout,
      splitY: typeof snap.splitY === 'number' ? snap.splitY : null,
      longPosition: snap.longPosition ?? null,
      duetSplitX: typeof snap.duetSplitX === 'number' ? snap.duetSplitX : null,
      duetWindowY: typeof snap.duetWindowY === 'number' ? snap.duetWindowY : null,
      duetWindowH: typeof snap.duetWindowH === 'number' ? snap.duetWindowH : null,
      duetSwapVideos: typeof snap.duetSwapVideos === 'boolean' ? snap.duetSwapVideos : null,
      duetBgSource: snap.duetBgSource ?? null,
      duetBgColor: snap.duetBgColor ?? null,
      gridLayout: snapGrid,
      gridWindowY: gridWin ? gridWin.y : null,
      gridWindowH: gridWin ? gridWin.h : null,
      pipX: typeof snap.pipX === 'number' ? snap.pipX : null,
      pipY: typeof snap.pipY === 'number' ? snap.pipY : null,
      pipW: typeof snap.pipW === 'number' ? snap.pipW : null,
      pipH: typeof snap.pipH === 'number' ? snap.pipH : null,
      pipBorderWidth: typeof snap.pipBorderWidth === 'number' ? snap.pipBorderWidth : null,
      pipBorderColor: snap.pipBorderColor ?? null,
      pipSwapVideos: typeof snap.pipSwapVideos === 'boolean' ? snap.pipSwapVideos : null,
      rowSplitPx,
      defaultSplitPx,
      badgeLabel: `${finalRatio} · ${LAYOUT_SHORT_NAMES[snapLayout] || snapLayout}`,
      binding,
    };
  }

  const binding = resolvePresetLayoutBinding(preset, layoutChoices);

  let canvasRatio: CanvasRatio | null = null;
  let layout: TabLayout = 'split2';
  let gridLayout: GridNode | null = null;
  let gridWindowY: number | null = null;
  let gridWindowH: number | null = null;
  let choiceCleanName = '';

  const matchedChoice =
    binding.layoutIds.length > 0
      ? layoutChoices.find((c) => binding.layoutIds.includes(c.id)) || null
      : null;

  if (matchedChoice) {
    layout = matchedChoice.layout;
    gridLayout = matchedChoice.gridLayout || null;
    if (matchedChoice.windowEnabled) {
      gridWindowY = matchedChoice.windowY ?? null;
      gridWindowH = matchedChoice.windowH ?? null;
    }
    choiceCleanName = cleanLayoutChoiceName(matchedChoice.name);
    canvasRatio =
      matchedChoice.boundCanvasRatio ||
      extractRatioFromLabel(matchedChoice.name) ||
      binding.ratios[0] ||
      extractRatioFromLabel(preset.category) ||
      extractRatioFromLabel(preset.name) ||
      (matchedChoice.layout === 'duet' ? '1:1' : '9:16');
  } else if (binding.ratios.length > 0) {
    canvasRatio = binding.ratios[0];
    const tag = preset.layoutTag;
    if (tag && VALID_TAB_LAYOUTS.includes(tag as TabLayout)) {
      layout = tag as TabLayout;
    } else if (canvasRatio === '1:1') {
      layout = 'duet';
    }
  } else {
    const tag = preset.layoutTag;
    if (tag && VALID_TAB_LAYOUTS.includes(tag as TabLayout)) {
      layout = tag as TabLayout;
    }
    // 仅在未显式指定为「通用」或名称/分类直接带有画幅提示时兜底识别
    const hinted =
      binding.source === 'default'
        ? extractRatioFromLabel(preset.category) || extractRatioFromLabel(preset.name)
        : null;
    canvasRatio = hinted || (layout === 'duet' ? '1:1' : '9:16');
  }

  const finalRatio: CanvasRatio = canvasRatio || '9:16';
  const { width, height } = getCanvasDimensions(finalRatio);
  const gridWin =
    layout === 'grid' && gridWindowY != null && gridWindowH != null
      ? resolveGridWindow(gridWindowY, gridWindowH, height)
      : null;
  const rowSplitPx =
    layout === 'grid' && gridLayout && !gridWin
      ? primaryHorizontalSplitPx(gridLayout, height)
      : splitPxFor(0.5, height);
  const defaultSplitPx = splitPxFor(0.5, height);

  const splitCount = getPresetSplitCount(preset, { layout, gridLayout });
  let badgeLabel: string =
    splitCount > 0 ? `${finalRatio} · ${formatSplitCountLabel(splitCount)}` : finalRatio;
  if (choiceCleanName) {
    badgeLabel = choiceCleanName.includes(finalRatio)
      ? choiceCleanName
      : `${finalRatio} · ${choiceCleanName}`;
  }

  return {
    canvasRatio: finalRatio,
    width,
    height,
    layout,
    gridLayout,
    gridWindowY: gridWin ? gridWin.y : null,
    gridWindowH: gridWin ? gridWin.h : null,
    rowSplitPx,
    defaultSplitPx,
    badgeLabel,
    binding,
  };
}

/**
 * 将某个具体布局 ID 追加绑定到图层预设上（去重并保留已有其他绑定布局），
 * 供「保存排版时自动联动绑定当前预设」及快捷绑定按钮调用。
 */
export function addLayoutBindingToPreset(
  preset: Preset,
  layoutChoiceId: string
): Preset {
  const cleanId = String(layoutChoiceId || '').trim();
  if (!cleanId) return preset;
  const existing = Array.isArray(preset.boundLayoutIds)
    ? preset.boundLayoutIds.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const nextIds = existing.includes(cleanId) ? existing : [...existing, cleanId];
  const next: Preset = {
    ...preset,
    boundLayoutIds: nextIds,
    updatedAt: new Date().toISOString(),
  };
  delete next.layoutBindingMode;
  return next;
}

/**
 * 供「布局」Tab 切换布局后提示「一键换用适配图层」：
 * 返回与目标布局/画幅匹配的推荐自定义预设列表（按 tier 3 > tier 2 排序）。
 */
export function findRecommendedPresetsForLayout(
  allPresets: Preset[],
  targetLayoutId: string | null,
  targetRatio: CanvasRatio,
  layoutChoices: LayoutChoiceItem[]
): Preset[] {
  const scored: Array<{ preset: Preset; score: number }> = [];
  for (const p of allPresets) {
    if (isBuiltinPreset(p)) continue;
    const score = scorePresetMatchForLayout(p, targetLayoutId, targetRatio, layoutChoices);
    if (score >= 2) {
      scored.push({ preset: p, score });
    }
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .map((item) => item.preset);
}
