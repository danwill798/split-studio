import type { GridNode, GridPreset, Layer, ProjectDefaults, Row, Tab, TabLayout } from './types.js';
import {
  flipGridTreeH,
  flipGridTreeV,
  layerAnchor,
  matchGridPresetForRow,
  normalizeGridTree,
} from './layout.js';

/** 主副视频互换后图层的对称方向：h = 左右镜像（对播 / 多格左右翻转）；v = 上下镜像（上下分屏主视频换到下方） */
export type LayerMirrorAxis = 'h' | 'v';

export const MIRROR_LAYERS_ON_SWAP_KEY = 'split-studio.mirrorLayersOnSwap';

/** 读取「主副视频互换时图层自动对称」全局偏好（默认开启，显式存 '0' 时关闭） */
export function isMirrorLayersOnSwapEnabled(): boolean {
  try {
    return typeof window !== 'undefined' &&
      window.localStorage.getItem(MIRROR_LAYERS_ON_SWAP_KEY) === '0'
      ? false
      : true;
  } catch {
    return true;
  }
}

/**
 * 主副视频随机互换后，同步把图层按对应方向对称，省去逐条手调：
 * - 左右镜像：所有图层 x 对称（分界线锚点只管纵向，横向照样对称）
 * - 上下镜像：只对称「不跟随分界线」的图层；跟随分界线的图层本来就会随分界线走，保持不动
 */
export function mirrorLayersForSwap(
  layers: Layer[],
  axis: LayerMirrorAxis,
  canvasW: number,
  canvasH: number
): Layer[] {
  return layers.map((layer) => {
    const l = layer as Layer & { x: number; y: number; w: number; h: number };
    if (axis === 'h') {
      return { ...l, x: Math.round(canvasW - l.x - l.w) } as Layer;
    }
    if (layerAnchor(l as any) === 'split') return layer;
    return { ...l, y: Math.round(canvasH - l.y - l.h) } as Layer;
  });
}

export function mirrorLayersForAxes(
  layers: Layer[],
  axes: readonly LayerMirrorAxis[],
  canvasW: number,
  canvasH: number
): Layer[] {
  let out = layers;
  for (const axis of axes) {
    out = mirrorLayersForSwap(out, axis, canvasW, canvasH);
  }
  return out;
}

function gridKeyExact(node: GridNode): string {
  if (node.type === 'leaf') return `L:${node.role}`;
  return `S:${node.dir}:${Math.round(node.ratio * 100)}(${gridKeyExact(node.first)},${gridKeyExact(node.second)})`;
}

function gridKeyTopo(node: GridNode): string {
  if (node.type === 'leaf') return `L:${node.role}`;
  return `S:${node.dir}(${gridKeyTopo(node.first)},${gridKeyTopo(node.second)})`;
}

function gridKeyLongTopo(node: GridNode): string {
  if (node.type === 'leaf') return `L:${node.role === 'long' ? 'long' : 'sub'}`;
  return `S:${node.dir}(${gridKeyLongTopo(node.first)},${gridKeyLongTopo(node.second)})`;
}

/**
 * 对比两棵多格树，判断 rowTree 相对 refTree 是否经过了左右翻转 ('h') / 上下翻转 ('v')。
 * 依次按精确结构 → 忽略比例微调的拓扑 → 仅关注主视频位置的拓扑匹配，避免副视频互换或轻拖分界线导致误判。
 */
export function detectGridFlipAxes(rowTree: GridNode, refTree: GridNode): LayerMirrorAxis[] {
  const r = normalizeGridTree(rowTree);
  const t = normalizeGridTree(refTree);
  const tH = flipGridTreeH(t);
  const tV = flipGridTreeV(t);
  const tHV = flipGridTreeV(tH);

  for (const keyFn of [gridKeyExact, gridKeyTopo, gridKeyLongTopo]) {
    const rk = keyFn(r);
    if (rk === keyFn(t)) return [];
    if (rk === keyFn(tH)) return ['h'];
    if (rk === keyFn(tV)) return ['v'];
    if (rk === keyFn(tHV)) return ['h', 'v'];
  }
  return [];
}

/**
 * 判断某任务行相对目标预设/默认排版是否处于「主副视频互换」状态，返回图层需要自动对称的方向列表：
 * - 双屏/三屏：主视频在下方 (longPosition === 'bottom') → ['v']
 * - 左右对播：左右互换 (duetSwapVideos === true) → ['h']
 * - 多格：当前多格树是模板参考格型（或所属常用格型）的水平/垂直镜像 → ['h'] / ['v'] / ['h','v']
 */
export function detectRowMirrorAxesRelativeToTemplate(params: {
  row: Pick<
    Row,
    'layout' | 'gridLayout' | 'gridPresetId' | 'longPosition' | 'duetSwapVideos' | 'canvasRatio'
  >;
  tab?: Pick<Tab, 'layout' | 'gridLayout' | 'canvasRatio'> | null;
  defaults?: Pick<ProjectDefaults, 'longPosition' | 'canvasRatio'> | null;
  templateGridLayout?: GridNode | null;
  allGridPresets?: GridPreset[];
}): LayerMirrorAxis[] {
  const { row, tab, defaults, templateGridLayout, allGridPresets = [] } = params;
  const effLayout: TabLayout = row.layout || tab?.layout || 'split2';

  if (effLayout === 'split2' || effLayout === 'split3') {
    const longPos = row.longPosition || defaults?.longPosition || 'top';
    return longPos === 'bottom' ? ['v'] : [];
  }

  if (effLayout === 'duet') {
    return row.duetSwapVideos ? ['h'] : [];
  }

  if (effLayout === 'grid') {
    const rowTree = row.gridLayout || tab?.gridLayout || null;
    if (!rowTree) return [];
    let refTree: GridNode | null = templateGridLayout || null;
    if (!refTree && allGridPresets.length > 0) {
      const effRatio = row.canvasRatio || tab?.canvasRatio || defaults?.canvasRatio || null;
      refTree = matchGridPresetForRow(row, allGridPresets, tab?.gridLayout || null, effRatio)?.tree || null;
    }
    if (!refTree) return [];
    return detectGridFlipAxes(rowTree, refTree);
  }

  return [];
}
