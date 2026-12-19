import { useSyncExternalStore } from 'react';
import { useStore } from '../store/index.js';
import type { Row } from '../../shared/types.js';
import {
  batchFaceFrameRowsSubVideos,
  BatchFaceTargetMode,
  DEFAULT_FACE_FRAMING_AXES,
  DEFAULT_FACE_Y_RATIO,
  detectRowFaceFramingPatch,
  FACE_SLOT_FIELDS,
  FaceFramingAxes,
  FaceFramingPreset,
  FaceFramingRunOptions,
  FaceSlotTarget,
  getSavedFaceAvoidTitle,
  getSavedFaceFramingAxes,
  getSavedFaceFramingPreset,
  getSavedFaceTargetYRatio,
  listRowFaceTargetsByMode,
  listRowSubFaceTargets,
  nudgeFaceFraming,
  resetSavedFaceFramingOptions,
  saveFaceAvoidTitle,
  saveFaceFramingAxes,
  saveFaceFramingPreset,
  saveFaceTargetYRatio,
} from './faceFraming.js';

/**
 * AI 追脸统一调度：
 *  - 单个视频：卡片里的「AI 追脸」/ 预览里点选的视频
 *  - 本任务全部副视频：当前任务里所有可见的副1~副5
 *  - 批量：勾选的任务（未勾选 = 当前表全部）的全部副视频
 * 忙碌状态、构图风格偏好与「预览中点选的视频」在各面板之间实时共享。
 */

type Listener = () => void;

let busyLabel = '';
let currentPreset: FaceFramingPreset = getSavedFaceFramingPreset();
let currentTargetYRatio: number = getSavedFaceTargetYRatio();
let currentAvoidTitle: boolean = getSavedFaceAvoidTitle();
let currentAxes: FaceFramingAxes = getSavedFaceFramingAxes();
let focused: { rowId: string; target: FaceSlotTarget } | null = null;
const listeners = new Set<Listener>();

const emit = () => listeners.forEach((l) => l());
const subscribe = (l: Listener) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useFaceFramingPreset(): [FaceFramingPreset, (next: FaceFramingPreset) => void] {
  const val = useSyncExternalStore(subscribe, () => currentPreset, () => 'closeup' as const);
  const setVal = (next: FaceFramingPreset) => {
    if (currentPreset === next) return;
    currentPreset = next;
    saveFaceFramingPreset(next);
    emit();
  };
  return [val, setVal];
}

export function useFaceTargetYRatio(): [number, (next: number) => void] {
  const val = useSyncExternalStore(subscribe, () => currentTargetYRatio, () => 0.5);
  const setVal = (next: number) => {
    const rounded = Math.round(next * 100) / 100;
    if (currentTargetYRatio === rounded) return;
    currentTargetYRatio = rounded;
    saveFaceTargetYRatio(rounded);
    emit();
  };
  return [val, setVal];
}

export function useFaceAvoidTitle(): [boolean, (next: boolean) => void] {
  const val = useSyncExternalStore(subscribe, () => currentAvoidTitle, () => false);
  const setVal = (next: boolean) => {
    if (currentAvoidTitle === next) return;
    currentAvoidTitle = next;
    saveFaceAvoidTitle(next);
    emit();
  };
  return [val, setVal];
}

/** 一键恢复全部追脸默认参数并清空本地识别缓存 */
export function resetFaceFramingOptions(): void {
  resetSavedFaceFramingOptions();
  currentPreset = 'closeup';
  currentTargetYRatio = DEFAULT_FACE_Y_RATIO;
  currentAvoidTitle = false;
  currentAxes = { ...DEFAULT_FACE_FRAMING_AXES };
  emit();
}

export function useFaceFramingAxes(): [FaceFramingAxes, (next: FaceFramingAxes) => void] {
  const val = useSyncExternalStore(
    subscribe,
    () => currentAxes,
    () => DEFAULT_FACE_FRAMING_AXES
  );
  const setVal = (next: FaceFramingAxes) => {
    if (!next.adjustX && !next.adjustY && !next.adjustZoom) return;
    if (
      currentAxes.adjustX === next.adjustX &&
      currentAxes.adjustY === next.adjustY &&
      currentAxes.adjustZoom === next.adjustZoom
    ) {
      return;
    }
    currentAxes = {
      adjustX: Boolean(next.adjustX),
      adjustY: Boolean(next.adjustY),
      adjustZoom: Boolean(next.adjustZoom),
    };
    saveFaceFramingAxes(currentAxes);
    emit();
  };
  return [val, setVal];
}

export function formatFaceAxesShort(axes: FaceFramingAxes): string {
  const { adjustX: x, adjustY: y, adjustZoom: z } = axes;
  if (x && y && z) return '位置+缩放';
  if (x && y && !z) return '仅XY';
  if (!x && y && !z) return '仅Y轴';
  if (x && !y && !z) return '仅X轴';
  if (!x && !y && z) return '仅缩放';
  if (!x && y && z) return 'Y+缩放';
  if (x && !y && z) return 'X+缩放';
  return '位置+缩放';
}

const setBusy = (label: string) => {
  busyLabel = label;
  emit();
};

export function useFaceFramingBusy(): string {
  return useSyncExternalStore(subscribe, () => busyLabel, () => '');
}

/** 记录预览画面中最近点选 / 拖动取景的视频（AI 追脸「选中的视频」以此为准） */
export function setFocusedFaceSlot(rowId: string, target: FaceSlotTarget | null): void {
  const next = target ? { rowId, target } : null;
  if (focused?.rowId === next?.rowId && focused?.target === next?.target) return;
  focused = next;
  emit();
}

export function useFocusedFaceSlot(rowId: string | undefined): FaceSlotTarget | null {
  return useSyncExternalStore(
    subscribe,
    () => (focused && focused.rowId === rowId ? focused.target : null),
    () => null
  );
}

export const faceSlotLabel = (t: FaceSlotTarget) => FACE_SLOT_FIELDS[t].label;

function getRowContext(rowId: string) {
  const s = useStore.getState();
  const tab = s.project.tabs.find((t) => t.rows.some((r) => r.id === rowId));
  const rows = tab?.rows || [];
  const idx = Math.max(0, rows.findIndex((r) => r.id === rowId));
  const row = rows[idx] as Row | undefined;
  return { s, row, idx };
}

export interface FaceRunResult {
  targets: FaceSlotTarget[];
  okTargets: FaceSlotTarget[];
  failedTargets: FaceSlotTarget[];
}

/** 对一个任务的指定槽位追脸；targets = 'all-subs' 时为该任务所有可见副视频 */
export async function runRowFaceFraming(
  rowId: string,
  targets: FaceSlotTarget[] | 'all-subs'
): Promise<FaceRunResult | null> {
  if (busyLabel) return null;
  const { s, row, idx } = getRowContext(rowId);
  if (!row) return null;
  const list =
    targets === 'all-subs' ? listRowSubFaceTargets(row, idx, s.project, s.presets, s.probeMap) : targets;
  if (list.length === 0) return { targets: [], okTargets: [], failedTargets: [] };

  try {
    const axes = getSavedFaceFramingAxes();
    const runOpts: FaceFramingRunOptions = {
      preset: getSavedFaceFramingPreset(),
      targetYRatio: getSavedFaceTargetYRatio(),
      avoidTitleCard: getSavedFaceAvoidTitle(),
      adjustX: axes.adjustX,
      adjustY: axes.adjustY,
      adjustZoom: axes.adjustZoom,
    };
    const { patch, okTargets, failedTargets } = await detectRowFaceFramingPatch(
      row,
      idx,
      list,
      s.project,
      s.presets,
      s.probeMap,
      runOpts,
      (t, i, total) => setBusy(total > 1 ? `追脸 ${faceSlotLabel(t)} ${i + 1}/${total}` : `识别${faceSlotLabel(t)}...`)
    );
    if (Object.keys(patch).length > 0) useStore.getState().updateRow(rowId, patch);
    return { targets: list, okTargets, failedTargets };
  } finally {
    setBusy('');
  }
}

/** 批量：对多行按追脸对象模式追脸（默认全部副视频） */
export async function runBatchFaceFraming(
  targetRows: Row[],
  allRows: Row[],
  options?: {
    mode?: BatchFaceTargetMode;
    preset?: FaceFramingPreset;
    targetYRatio?: number;
    avoidTitleCard?: boolean;
    adjustX?: boolean;
    adjustY?: boolean;
    adjustZoom?: boolean;
  }
): Promise<{
  rowsOk: number;
  rowsTotal: number;
  slotsOk: number;
  slotsTotal: number;
  outOfBoundsCount: number;
} | null> {
  if (busyLabel || targetRows.length === 0) return null;
  const s = useStore.getState();
  const axes = getSavedFaceFramingAxes();
  const runOpts: FaceFramingRunOptions = {
    preset: options?.preset || getSavedFaceFramingPreset(),
    targetYRatio: options?.targetYRatio ?? getSavedFaceTargetYRatio(),
    avoidTitleCard: options?.avoidTitleCard ?? getSavedFaceAvoidTitle(),
    adjustX: options?.adjustX ?? axes.adjustX,
    adjustY: options?.adjustY ?? axes.adjustY,
    adjustZoom: options?.adjustZoom ?? axes.adjustZoom,
  };
  try {
    return await batchFaceFrameRowsSubVideos(
      targetRows,
      allRows,
      s.project,
      s.presets,
      s.probeMap,
      runOpts,
      (rowId, patch) => useStore.getState().updateRow(rowId, patch),
      (i, total) => setBusy(`批量追脸 ${i + 1}/${total}`),
      options?.mode || 'subs'
    );
  } finally {
    setBusy('');
  }
}

/**
 * 对多条任务的当前取景做即时批量增量微调（无需重跑人脸识别）：
 * - deltaScreenY > 0：画面里人脸整体往下移（露额头）
 * - deltaScreenY < 0：画面里人脸整体往上移
 * - deltaZoom：整体放大 / 退远
 */
export function nudgeBatchFaceFraming(
  targetRows: Row[],
  allRows: Row[],
  options: {
    mode?: BatchFaceTargetMode;
    deltaScreenY?: number;
    deltaZoom?: number;
    resetZoom?: boolean;
  }
): { rowsUpdated: number; slotsUpdated: number } {
  const s = useStore.getState();
  const mode = options.mode || 'subs';
  const defLong = {
    focusX: s.project.defaults?.longFraming?.focusX ?? 50,
    focusY: s.project.defaults?.longFraming?.focusY ?? 50,
    zoom: s.project.defaults?.longFraming?.zoom ?? 1,
  };
  const defShort = {
    focusX: s.project.defaults?.shortFraming?.focusX ?? 50,
    focusY: s.project.defaults?.shortFraming?.focusY ?? 50,
    zoom: s.project.defaults?.shortFraming?.zoom ?? 1,
  };

  let rowsUpdated = 0;
  let slotsUpdated = 0;
  const updateRow = useStore.getState().updateRow;

  for (const r of targetRows) {
    const origIdx = Math.max(0, allRows.findIndex((x) => x.id === r.id));
    const targets = listRowFaceTargetsByMode(r, origIdx, mode, s.project, s.presets, s.probeMap);
    if (targets.length === 0) continue;
    const patch: Partial<Row> = {};
    for (const t of targets) {
      const field = FACE_SLOT_FIELDS[t].framing;
      const cur = r[field];
      const def = t === 'long' ? defLong : defShort;
      (patch as Record<string, unknown>)[field] = nudgeFaceFraming(cur, def, {
        deltaScreenY: options.deltaScreenY,
        deltaZoom: options.deltaZoom,
        resetZoom: options.resetZoom,
      });
      slotsUpdated++;
    }
    if (Object.keys(patch).length > 0) {
      updateRow(r.id, patch);
      rowsUpdated++;
    }
  }
  return { rowsUpdated, slotsUpdated };
}

/** 统一的结果提示文案 */
export function describeFaceRun(res: FaceRunResult | null): string {
  if (!res) return '';
  if (res.targets.length === 0) return '当前任务没有可追脸的视频';
  const ok = res.okTargets.map(faceSlotLabel).join('、');
  const fail = res.failedTargets.map(faceSlotLabel).join('、');
  if (res.targets.length === 1) {
    return res.okTargets.length ? `${ok} 已追脸 ✔` : `${fail} 未检测到明显人脸`;
  }
  return `已追脸 ${res.okTargets.length}/${res.targets.length}${ok ? `（${ok}）` : ''}${fail ? ` · 无人脸：${fail}` : ''}`;
}
