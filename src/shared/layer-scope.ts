import type { Layer, Row } from './types.js';

/**
 * 图层「修改范围」工具：在右侧图层面板选中「同模板全部」时，
 * 把当前任务的一次图层编辑（before → after）提炼成最小差异，再套用到其它同模板任务上。
 *
 * 设计要点：
 * - 只传播「真正改动的字段」（按图层 id 匹配，嵌套对象逐键比较），
 *   其它任务各自不同的内容（例如批量替换过的图片 src、各自的文案）不会被整体覆盖。
 * - 新增图层追加到末尾；删除按 id 删除；图层顺序变化时，按新顺序重排共同图层。
 * - 纯函数，不读写 store。
 */

export type LayerPatchOp = {
  /** 字段路径，例如 ['font', 'size'] */
  path: string[];
  /** 新值（remove 为 true 时忽略） */
  value?: unknown;
  /** 该字段被删除 / 置为 undefined */
  remove?: boolean;
};

export interface LayerListDiff {
  added: Layer[];
  removedIds: string[];
  patches: Record<string, LayerPatchOp[]>;
  /** 共同图层的相对顺序发生变化时，记录 after 的 id 顺序；否则为 null */
  order: string[] | null;
}

export interface DiffLayerListsOptions {
  /** 返回 true 的字段路径不参与传播 */
  ignore?: (layerAfter: Layer, path: string[]) => boolean;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function clone<T>(v: T): T {
  if (v === undefined || v === null || typeof v !== 'object') return v;
  return JSON.parse(JSON.stringify(v));
}

function collectOps(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  prefix: string[],
  out: LayerPatchOp[]
) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const av = a[k];
    const bv = b[k];
    if (av === bv) continue;
    const path = [...prefix, k];
    if (bv === undefined) {
      if (av !== undefined) out.push({ path, remove: true });
      continue;
    }
    if (isPlainObject(av) && isPlainObject(bv)) {
      collectOps(av, bv, path, out);
      continue;
    }
    if (deepEqual(av, bv)) continue;
    out.push({ path, value: clone(bv) });
  }
}

/** 计算单个图层 before → after 的字段差异 */
export function diffLayer(before: Layer, after: Layer): LayerPatchOp[] {
  const ops: LayerPatchOp[] = [];
  collectOps(
    before as unknown as Record<string, unknown>,
    after as unknown as Record<string, unknown>,
    [],
    ops
  );
  return ops.filter((op) => op.path[0] !== 'id');
}

function relativeOrderChanged(before: Layer[], after: Layer[]): boolean {
  const afterIds = new Set(after.map((l) => l.id));
  const beforeIds = new Set(before.map((l) => l.id));
  const a = before.filter((l) => afterIds.has(l.id)).map((l) => l.id);
  const b = after.filter((l) => beforeIds.has(l.id)).map((l) => l.id);
  if (a.length !== b.length) return true;
  return a.some((id, i) => id !== b[i]);
}

/** 提炼一次图层列表编辑的最小差异 */
export function diffLayerLists(
  before: Layer[],
  after: Layer[],
  options: DiffLayerListsOptions = {}
): LayerListDiff {
  const beforeMap = new Map(before.map((l) => [l.id, l] as const));
  const afterIds = new Set(after.map((l) => l.id));
  const added: Layer[] = [];
  const patches: Record<string, LayerPatchOp[]> = {};

  for (const layer of after) {
    const prev = beforeMap.get(layer.id);
    if (!prev) {
      added.push(clone(layer));
      continue;
    }
    if (prev === layer) continue;
    let ops = diffLayer(prev, layer);
    if (options.ignore) ops = ops.filter((op) => !options.ignore!(layer, op.path));
    if (ops.length > 0) patches[layer.id] = ops;
  }

  const removedIds = before.filter((l) => !afterIds.has(l.id)).map((l) => l.id);
  const order = relativeOrderChanged(before, after) ? after.map((l) => l.id) : null;

  return { added, removedIds, patches, order };
}

export function isLayerListDiffEmpty(diff: LayerListDiff): boolean {
  return (
    diff.added.length === 0 &&
    diff.removedIds.length === 0 &&
    Object.keys(diff.patches).length === 0 &&
    !diff.order
  );
}

function applyOps(layer: Layer, ops: LayerPatchOp[]): Layer {
  const next = clone(layer) as unknown as Record<string, unknown>;
  for (const op of ops) {
    let cursor: Record<string, unknown> = next;
    for (let i = 0; i < op.path.length - 1; i++) {
      const key = op.path[i];
      if (!isPlainObject(cursor[key])) {
        if (op.remove) {
          cursor = {} as Record<string, unknown>;
          break;
        }
        cursor[key] = {};
      }
      cursor = cursor[key] as Record<string, unknown>;
    }
    const last = op.path[op.path.length - 1];
    if (op.remove) {
      delete cursor[last];
    } else {
      cursor[last] = clone(op.value);
    }
  }
  return next as unknown as Layer;
}

/** 把差异套用到另一条任务的有效图层列表上（返回新数组，不修改入参） */
export function applyLayerListDiff(target: Layer[], diff: LayerListDiff): Layer[] {
  const removed = new Set(diff.removedIds);
  let result: Layer[] = target
    .filter((l) => !removed.has(l.id))
    .map((l) => (diff.patches[l.id] ? applyOps(l, diff.patches[l.id]) : l));

  const existing = new Set(result.map((l) => l.id));
  for (const layer of diff.added) {
    if (existing.has(layer.id)) continue;
    result.push(clone(layer));
    existing.add(layer.id);
  }

  if (diff.order) {
    const rank = new Map(diff.order.map((id, i) => [id, i] as const));
    const slots: number[] = [];
    const common: Layer[] = [];
    result.forEach((l, i) => {
      if (rank.has(l.id)) {
        slots.push(i);
        common.push(l);
      }
    });
    common.sort((x, y) => (rank.get(x.id) ?? 0) - (rank.get(y.id) ?? 0));
    result = [...result];
    slots.forEach((slot, i) => {
      result[slot] = common[i];
    });
  }

  return result;
}

/** 当前表格里与 presetId 相同（含使用默认模板的行）的任务；可排除某一行 */
export function findRowsSharingPreset<R extends Pick<Row, 'id' | 'presetId'>>(
  rows: R[] | null | undefined,
  presetId: string | null | undefined,
  defaultPresetId: string,
  excludeRowId?: string | null
): R[] {
  if (!rows || !presetId) return [];
  return rows.filter((r) => {
    if (excludeRowId && r.id === excludeRowId) return false;
    return (r.presetId || defaultPresetId) === presetId;
  });
}
