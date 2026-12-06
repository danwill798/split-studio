import type {
  GridPreset,
  Layer,
  Preset,
  ProjectDefaults,
  Row,
  Tab,
} from '../../../shared/types.js';
import {
  buildLayoutPatchFromPreset,
  captureRowLayoutSnapshot,
} from '../../../shared/preset-layout-binding.js';

/**
 * 模板更新范围：
 * - isolateOthers：只更新模板库 + 当前行；其余同模板行冻结为旧样式（写入旧图层快照），保持原样不变
 * - syncAll：更新模板库，并让所有同模板行重新跟随最新模板（清除其独立图层；若布局有改动一并同步布局）
 */
export type PresetSaveMode = 'isolateOthers' | 'syncAll';

export interface PresetUpdatePlan {
  updatedPreset: Preset;
  rowPatches: Array<{ rowId: string; patch: Partial<Row> }>;
  /** 同模板的其他行数量 */
  otherCount: number;
  /** 模板布局是否发生变化（syncAll 时会把新布局同步给其他行） */
  layoutChanged: boolean;
}

/** 当前批次中使用指定模板的其他任务行（行未设 presetId 时按工程默认模板计算） */
export function findRowsUsingPreset(
  rows: Row[],
  presetId: string,
  defaultPresetId: string,
  excludeRowId?: string | null
): Row[] {
  return rows.filter((r) => {
    if (excludeRowId && r.id === excludeRowId) return false;
    return (r.presetId || defaultPresetId) === presetId;
  });
}

/** 任务的画布（画幅/排版/分界线/多格）是否已偏离预设自带的画布快照；预设没存画布时视为未偏离 */
export function isRowLayoutModifiedFromPreset(
  row: Row,
  preset: Preset | null | undefined,
  tab?: Tab | null,
  defaults?: ProjectDefaults | null
): boolean {
  if (!preset?.layoutSnapshot) return false;
  return (
    JSON.stringify(captureRowLayoutSnapshot(row, tab, defaults)) !==
    JSON.stringify(preset.layoutSnapshot)
  );
}

/** 任务是否相对来源预设有改动（图层或画布任一改过即算），用于统一的「已修改」状态 */
export function isRowModifiedFromPreset(
  row: Row,
  preset: Preset | null | undefined,
  tab?: Tab | null,
  defaults?: ProjectDefaults | null
): boolean {
  return Array.isArray(row.customLayers) || isRowLayoutModifiedFromPreset(row, preset, tab, defaults);
}

/** 「还原为预设原样」：清除独立图层，并把画布恢复为预设自带画布（预设没存画布时只还原图层） */
export function buildRestoreToPresetPatch(
  row: Row,
  preset: Preset | null | undefined,
  tab: Tab,
  defaults: ProjectDefaults,
  customGridPresets: GridPreset[] = []
): Partial<Row> {
  const patch: Partial<Row> = { customLayers: undefined };
  if (preset?.layoutSnapshot) {
    const synced = buildLayoutPatchFromPreset(preset, row, tab, defaults, customGridPresets);
    if (synced) Object.assign(patch, synced.patch);
  }
  return patch;
}

/** 构建「用当前行画布更新模板」的完整变更计划（纯函数，便于单测与多处复用） */
export function buildPresetUpdatePlan(args: {
  preset: Preset;
  activeRow: Row;
  tab: Tab;
  defaults: ProjectDefaults;
  currentLayers: Layer[];
  mode: PresetSaveMode;
  defaultPresetId: string;
  customGridPresets?: GridPreset[];
  /** full = 画布+图层一起写回（预设画廊）；layersOnly = 只写回图层，模板自带画布保持不变（图层模板） */
  scope?: 'full' | 'layersOnly';
  now?: string;
}): PresetUpdatePlan {
  const { preset, activeRow, tab, defaults, currentLayers, mode, defaultPresetId } = args;
  const layersOnly = args.scope === 'layersOnly';
  const others = findRowsUsingPreset(tab.rows, preset.id, defaultPresetId, activeRow.id);
  const newSnap = layersOnly ? preset.layoutSnapshot : captureRowLayoutSnapshot(activeRow, tab, defaults);
  const layoutChanged = Boolean(
    !layersOnly && preset.layoutSnapshot && JSON.stringify(preset.layoutSnapshot) !== JSON.stringify(newSnap)
  );

  const updatedPreset: Preset = {
    ...preset,
    layers: structuredClone(currentLayers),
    ...(newSnap ? { layoutSnapshot: newSnap } : {}),
    updatedAt: args.now || new Date().toISOString(),
  };

  const rowPatches: PresetUpdatePlan['rowPatches'] = [];
  const oldLayers: Layer[] = structuredClone(preset.layers || []);

  for (const r of others) {
    if (mode === 'isolateOthers') {
      // 仍在跟随模板的行冻结为旧样式；已独立修改的行本来就不受影响
      if (!Array.isArray(r.customLayers)) {
        rowPatches.push({ rowId: r.id, patch: { customLayers: structuredClone(oldLayers) } });
      }
      continue;
    }
    const patch: Partial<Row> = {};
    if (Array.isArray(r.customLayers)) patch.customLayers = undefined;
    if (layoutChanged) {
      const synced = buildLayoutPatchFromPreset(
        updatedPreset,
        r,
        tab,
        defaults,
        args.customGridPresets || []
      );
      if (synced) Object.assign(patch, synced.patch);
    }
    if (Object.keys(patch).length > 0) rowPatches.push({ rowId: r.id, patch });
  }

  rowPatches.push({ rowId: activeRow.id, patch: { customLayers: undefined } });

  return { updatedPreset, rowPatches, otherCount: others.length, layoutChanged };
}
