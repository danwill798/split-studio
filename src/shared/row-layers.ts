import { nanoid } from 'nanoid';
import type { Layer, MediaLayer, Preset, Row, Tab } from './types.js';

/**
 * 当前任务行实际生效的图层列表。
 *
 * - `customLayers` 为 `undefined` / `null`：跟随模板 (preset.layers)
 * - `customLayers` 为数组（**包括空数组 []**）：以任务自己的图层为准
 *
 * 之所以必须区分空数组：用户把任务专属图层删光后，应当显示 0 个图层，
 * 而不是因为 `length === 0` 而回退到模板图层，造成"删完又自动补一个"。
 * 想恢复模板图层，请使用「还原/跟随模板」（会把 customLayers 置为 undefined）。
 */
function sanitizeLayerList<T extends Layer>(layers: T[] | null | undefined): Layer[] {
  if (!Array.isArray(layers)) return [];
  const isValid = (l: unknown) =>
    Boolean(l && typeof l === 'object' && typeof (l as any).type === 'string');
  if (layers.every(isValid)) return layers;
  return layers.filter((l): l is T => isValid(l));
}

export function getRowLayers<T extends Layer = Layer>(
  row: Pick<Row, 'customLayers'> | null | undefined,
  presetLayers: T[] | null | undefined
): Layer[] {
  if (row && Array.isArray(row.customLayers)) {
    return sanitizeLayerList(row.customLayers);
  }
  return sanitizeLayerList(presetLayers);
}

/** 该行是否已有任务专属图层（含"已全部删除"的空数组状态） */
export function hasCustomLayers(row: Pick<Row, 'customLayers'> | null | undefined): boolean {
  return Boolean(row && Array.isArray(row.customLayers));
}

/**
 * 生成不重名的批次表格副本名称
 */
export function buildDuplicateTabName(sourceName: string, existingNames: string[]): string {
  const taken = new Set(existingNames.map((n) => n.trim()));
  const base = (sourceName || '批次').trim().replace(/\s*副本(?:\s*\d+)?$/, '') || '批次';
  const firstCandidate = `${base} 副本`;
  if (!taken.has(firstCandidate)) return firstCandidate;
  let idx = 2;
  while (taken.has(`${base} 副本 ${idx}`)) {
    idx++;
  }
  return `${base} 副本 ${idx}`;
}

/**
 * 深度克隆整张批量工作表（保留全部分屏排版、画幅比例、列显示配置、挂载池及每行全部视频/文案/自定义覆层参数，并为每行分配全新行 ID）
 */
export function cloneBatchTab(
  sourceTab: Tab,
  existingTabNames: string[],
  customName?: string
): Tab {
  const cloned: Tab = JSON.parse(JSON.stringify(sourceTab));
  cloned.id = `tab-${nanoid(6)}`;
  cloned.name =
    customName && customName.trim()
      ? customName.trim()
      : buildDuplicateTabName(sourceTab.name, existingTabNames);
  cloned.rows = (cloned.rows || []).map((r) => ({
    ...r,
    id: nanoid(8),
  }));
  return cloned;
}

/**
 * 收集当前批量表格中出现过的全部覆层媒体图层（用于批量替换下拉选择，优先排当前选中行的图层）
 */
export function collectTabMediaLayers(
  rows: Row[],
  presets: Preset[],
  defaultPresetId?: string,
  priorityRowId?: string | null
): MediaLayer[] {
  const result: MediaLayer[] = [];
  const seenKeys = new Set<string>();

  const orderedRows = priorityRowId
    ? [
        ...rows.filter((r) => r.id === priorityRowId),
        ...rows.filter((r) => r.id !== priorityRowId),
      ]
    : rows;

  for (const row of orderedRows) {
    const pid = row.presetId || defaultPresetId;
    const preset = presets.find((p) => p.id === pid) || presets[0];
    const effLayers = getRowLayers(row, preset?.layers);
    for (const layer of effLayers) {
      if (layer.type !== 'media') continue;
      const key = `${layer.id}::${layer.src || ''}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      result.push(JSON.parse(JSON.stringify(layer)) as MediaLayer);
    }
  }
  return result;
}

export interface BatchReplaceOverlayMediaParams {
  rows: Row[];
  presets: Preset[];
  defaultPresetId?: string;
  /** 作为尺寸/位置/出入点基准的源覆层媒体图层 */
  templateLayer: MediaLayer;
  /** 新媒体路径列表：1 个文件表示全表统一替换；多个文件表示按目标行顺序循环轮换分配 */
  newFiles: string[];
  /** 限定替换的目标行 ID 集合；null/undefined 表示替换当前表格全部行 */
  targetRowIds?: Set<string> | null;
  /** 新媒体的真实像素宽高探测表（用于在保持宽度与中心坐标不变的前提下防止新图比例不同导致拉伸） */
  probedDims?: Record<string, { width?: number; height?: number }>;
}

/**
 * 在当前批量表格内批量替换指定覆层媒体（如电话号码图片/贴片视频），并严格保持配置好的尺寸、中心位置、锚点、透明度与起止时间参数。
 *
 * - 若目标行原本继承自模板 (`customLayers === undefined`)，会自动物化该行图层并替换对应媒体；
 * - 若目标行尚无该媒体图层（例如仅在第 1 行新增并调好了号码图），会自动按相同参数尺寸补齐注入；
 * - 若传入多个新文件，按目标行顺序依次轮换分配 (`newFiles[idx % newFiles.length]`)。
 */
export function batchReplaceOverlayMediaInRows(
  params: BatchReplaceOverlayMediaParams
): { updatedCount: number } {
  const {
    rows,
    presets,
    defaultPresetId,
    templateLayer,
    newFiles,
    targetRowIds,
    probedDims,
  } = params;

  const cleanFiles = newFiles.map((f) => f.trim()).filter(Boolean);
  if (cleanFiles.length === 0 || rows.length === 0) {
    return { updatedCount: 0 };
  }

  let updatedCount = 0;
  let fileCursor = 0;

  for (const row of rows) {
    if (targetRowIds && !targetRowIds.has(row.id)) continue;

    const assignedFile = cleanFiles[fileCursor % cleanFiles.length];
    fileCursor++;

    const pid = row.presetId || defaultPresetId;
    const preset = presets.find((p) => p.id === pid) || presets[0];
    const effectiveLayers: Layer[] = JSON.parse(
      JSON.stringify(getRowLayers(row, preset?.layers))
    );

    // 匹配目标媒体覆层：1) 同 layer.id  2) 同旧文件路径 src  3) 该行唯一的 media 图层
    let matchIdx = effectiveLayers.findIndex(
      (l) => l.type === 'media' && l.id === templateLayer.id
    );
    if (matchIdx === -1 && templateLayer.src) {
      matchIdx = effectiveLayers.findIndex(
        (l) => l.type === 'media' && l.src === templateLayer.src
      );
    }
    if (matchIdx === -1) {
      const mediaIndices = effectiveLayers
        .map((l, idx) => (l.type === 'media' ? idx : -1))
        .filter((idx) => idx >= 0);
      if (mediaIndices.length === 1) {
        matchIdx = mediaIndices[0];
      }
    }

    // 计算保持参数大小后的几何框：默认 100% 保持 templateLayer 的宽度 w 与中心点 (cx, cy)
    let nextX = templateLayer.x;
    let nextY = templateLayer.y;
    const nextW = templateLayer.w;
    let nextH = templateLayer.h;
    let nextNaturalW = templateLayer.naturalWidth;
    let nextNaturalH = templateLayer.naturalHeight;

    const probed = probedDims?.[assignedFile];
    if (probed && probed.width && probed.height && probed.width > 0 && probed.height > 0) {
      nextNaturalW = probed.width;
      nextNaturalH = probed.height;
      if (templateLayer.lockRatio !== false && nextW > 0 && nextH > 0) {
        const trueRatio = probed.width / probed.height;
        const curRatio = nextW / nextH;
        if (Math.abs(curRatio - trueRatio) > 0.02) {
          const cx = templateLayer.x + nextW / 2;
          const cy = templateLayer.y + nextH / 2;
          nextH = Math.max(10, Math.round(nextW / trueRatio));
          nextX = Math.round(cx - nextW / 2);
          nextY = Math.round(cy - nextH / 2);
        }
      }
    }

    const newBaseName =
      assignedFile.split(/[\\/]/).pop() || templateLayer.name || '媒体素材';

    const existingTarget =
      matchIdx >= 0 ? (effectiveLayers[matchIdx] as MediaLayer) : null;

    const updatedMediaLayer: MediaLayer = {
      ...(JSON.parse(JSON.stringify(templateLayer)) as MediaLayer),
      id: existingTarget?.id || templateLayer.id,
      type: 'media',
      name: newBaseName,
      src: assignedFile,
      x: nextX,
      y: nextY,
      w: nextW,
      h: nextH,
      naturalWidth: nextNaturalW,
      naturalHeight: nextNaturalH,
    };

    if (matchIdx >= 0) {
      effectiveLayers[matchIdx] = updatedMediaLayer;
    } else {
      effectiveLayers.push(updatedMediaLayer);
    }

    row.customLayers = effectiveLayers;
    updatedCount++;
  }

  return { updatedCount };
}
