import React from 'react';
import { Link2, Pencil, RefreshCw, Save, Shuffle, Sparkles, Trash2, X } from 'lucide-react';
import { nanoid } from 'nanoid';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { getAllAvailableLayoutChoices } from '../../../shared/batch-assign.js';
import { isBuiltinPreset } from '../../../shared/defaults.js';
import { getRowLayers } from '../../../shared/row-layers.js';
import {
  isMirrorLayersOnSwapEnabled,
  mirrorLayersForSwap,
  type LayerMirrorAxis,
} from '../../../shared/layer-mirror.js';
import {
  addLayoutBindingToPreset,
  detectRowLayoutChoiceId,
  findRecommendedPresetsForLayout,
  getLayoutChoiceDisplayName,
  scorePresetMatchForLayout,
} from '../../../shared/preset-layout-binding.js';
import {
  BUILTIN_GRID_PRESETS,
  DEFAULT_GRID_LAYOUT,
  buildGridTreeForLayout,
  buildRowPatchFromGridPreset,
  defaultGridWindowForCanvas,
  flipGridTreeH,
  flipGridTreeV,
  getCanvasDimensions,
  matchGridPresetForRow,
  rescaleGridWindowForCanvas,
  resolveGridTree,
  resolveGridWindow,
} from '../../../shared/layout.js';
import { CanvasRatio, GridNode, Row, TabLayout } from '../../../shared/types.js';
import {
  IxButton,
  IxColor,
  IxEmpty,
  IxMenu,
  IxMenuItem,
  IxNote,
  IxPanel,
  IxRow,
  IxSection,
  IxSegmented,
  IxSelect,
  IxSlider,
  IxSwitch,
  IxTag,
  useFlashNote,
} from './ix.js';

const MODE_LABELS: Record<TabLayout, string> = {
  single: '单屏',
  split2: '双屏',
  split3: '三屏',
  duet: '对播',
  pip: '小窗',
  grid: '多格',
};

const CANVAS_RATIO_OPTIONS: ReadonlyArray<{
  value: CanvasRatio;
  label: string;
  title: string;
}> = [
  { value: '9:16', label: '9:16 竖屏', title: '1080×1920 竖屏短视频' },
  { value: '4:5', label: '4:5 信息流', title: '1080×1350 社交媒体信息流' },
  { value: '1:1', label: '1:1 正方形', title: '1080×1080 方形满幅' },
  { value: '16:9', label: '16:9 横屏', title: '1920×1080 横屏' },
];

const SUB_SLOTS = [
  { label: '副1', field: 'shortLoop' as const },
  { label: '副2', field: 'shortLoopRight' as const },
  { label: '副3', field: 'shortLoop3' as const },
  { label: '副4', field: 'shortLoop4' as const },
  { label: '副5', field: 'shortLoop5' as const },
] as const;

function basename(filePath?: string): string {
  if (!filePath) return '';
  return filePath.split(/[\\/]/).pop() || filePath;
}

const ModeWireframe: React.FC<{ mode: TabLayout }> = ({ mode }) => {
  const cell: React.CSSProperties = {
    border: '1px solid currentColor',
    borderRadius: 1,
    opacity: 0.75,
  };
  const frame: React.CSSProperties = {
    width: 18,
    height: 24,
    display: 'flex',
    flexDirection: 'column',
    gap: 1.5,
    padding: 1.5,
    boxSizing: 'border-box',
    position: 'relative',
  };

  if (mode === 'single') {
    return (
      <div style={frame}>
        <div style={{ ...cell, flex: 1 }} />
      </div>
    );
  }
  if (mode === 'split2') {
    return (
      <div style={frame}>
        <div style={{ ...cell, flex: 1 }} />
        <div style={{ ...cell, flex: 1 }} />
      </div>
    );
  }
  if (mode === 'split3') {
    return (
      <div style={frame}>
        <div style={{ ...cell, flex: 1 }} />
        <div style={{ display: 'flex', gap: 1.5, flex: 1 }}>
          <div style={{ ...cell, flex: 1 }} />
          <div style={{ ...cell, flex: 1 }} />
        </div>
      </div>
    );
  }
  if (mode === 'duet') {
    return (
      <div style={{ ...frame, flexDirection: 'row', alignItems: 'center' }}>
        <div style={{ ...cell, flex: 1, height: '65%' }} />
        <div style={{ ...cell, flex: 1, height: '65%' }} />
      </div>
    );
  }
  if (mode === 'pip') {
    return (
      <div style={frame}>
        <div style={{ ...cell, flex: 1, position: 'relative' }}>
          <div
            style={{
              ...cell,
              position: 'absolute',
              right: 2,
              bottom: 2,
              width: 6,
              height: 8,
              background: 'currentColor',
              opacity: 0.35,
            }}
          />
        </div>
      </div>
    );
  }
  // grid
  return (
    <div style={frame}>
      <div style={{ display: 'flex', gap: 1.5, flex: 1.3 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 0.8 }}>
          <div style={{ ...cell, flex: 1 }} />
          <div style={{ ...cell, flex: 1 }} />
        </div>
        <div style={{ ...cell, flex: 1.2 }} />
      </div>
      <div style={{ display: 'flex', gap: 1.5, flex: 0.8 }}>
        <div style={{ ...cell, flex: 1 }} />
        <div style={{ ...cell, flex: 1 }} />
      </div>
    </div>
  );
};

export const LayoutTab: React.FC = () => {
  const {
    project,
    presets,
    customGridPresets,
    activeTabId,
    activeRowId,
    selectedRowIds,
    updateRow,
    applyLayoutToAllRows,
    applyCanvasRatioToAllRows,
    applyPatchToTabRows,
    batchApplyToSelected,
    saveCustomGridPreset,
    deleteCustomGridPreset,
    renameCustomGridPreset,
    overwriteCustomGridPreset,
    updateCustomGridPresetMeta,
    saveCurrentPreset,
    openDialog,
    distributeFolderToMultiShorts,
    quickShuffleSubVideos,
    probePaths,
    showPrompt,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      presets: s.presets,
      customGridPresets: s.customGridPresets,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      selectedRowIds: s.selectedRowIds,
      updateRow: s.updateRow,
      applyLayoutToAllRows: s.applyLayoutToAllRows,
      applyCanvasRatioToAllRows: s.applyCanvasRatioToAllRows,
      applyPatchToTabRows: s.applyPatchToTabRows,
      batchApplyToSelected: s.batchApplyToSelected,
      saveCustomGridPreset: s.saveCustomGridPreset,
      deleteCustomGridPreset: s.deleteCustomGridPreset,
      renameCustomGridPreset: s.renameCustomGridPreset,
      overwriteCustomGridPreset: s.overwriteCustomGridPreset,
      updateCustomGridPresetMeta: s.updateCustomGridPresetMeta,
      saveCurrentPreset: s.saveCurrentPreset,
      openDialog: s.openDialog,
      distributeFolderToMultiShorts: s.distributeFolderToMultiShorts,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
      probePaths: s.probePaths,
      showPrompt: s.showPrompt,
    }))
  );

  const [flashNote, flash] = useFlashNote(2500);
  const [lastCustomPresetId, setLastCustomPresetId] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [saveGridDialog, setSaveGridDialog] = React.useState<{
    layoutName: string;
    linkMode: 'bindCurrent' | 'saveNewPreset' | 'none';
    newPresetName: string;
    syncCanvasLayers: boolean;
    busy: boolean;
  } | null>(null);

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow = currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];

  // 多格预设匹配（合并全局跨工程自定义布局与当前工程内残留的自定义布局）
  const customPresets = React.useMemo(() => {
    const map = new Map<string, (typeof customGridPresets)[number]>();
    for (const gp of customGridPresets || []) {
      if (gp?.id) map.set(gp.id, gp);
    }
    for (const gp of project.customGridPresets || []) {
      if (gp?.id && !map.has(gp.id)) map.set(gp.id, gp);
    }
    return Array.from(map.values());
  }, [customGridPresets, project.customGridPresets]);

  const effectiveGridTree: GridNode =
    activeRow?.gridLayout || currentTab?.gridLayout || DEFAULT_GRID_LAYOUT;
  const allGridPresets = React.useMemo(
    () => [...BUILTIN_GRID_PRESETS, ...customPresets],
    [customPresets]
  );
  const rowEffectiveRatioForMatch: CanvasRatio =
    activeRow?.canvasRatio || currentTab?.canvasRatio || project.defaults.canvasRatio || '9:16';
  const matchedGridPreset = activeRow
    ? matchGridPresetForRow(activeRow, allGridPresets, effectiveGridTree, rowEffectiveRatioForMatch)
    : null;
  const isMatchedCustom = Boolean(
    matchedGridPreset &&
      !matchedGridPreset.isBuiltin &&
      customPresets.some((p) => p.id === matchedGridPreset.id)
  );
  const matchedCustomId = isMatchedCustom && matchedGridPreset ? matchedGridPreset.id : null;

  const allLayoutChoices = React.useMemo(
    () => getAllAvailableLayoutChoices(customPresets),
    [customPresets]
  );
  const currentLayoutChoiceId = React.useMemo(
    () => (activeRow ? detectRowLayoutChoiceId(activeRow, currentTab, customPresets) : null),
    [activeRow, currentTab, customPresets]
  );
  const currentLayoutName = getLayoutChoiceDisplayName(currentLayoutChoiceId, allLayoutChoices);
  const activeOverlayPresetId =
    activeRow?.presetId || project.defaults.presetId || presets[0]?.id || 'orange-default';
  const activeOverlayPreset = presets.find((p) => p.id === activeOverlayPresetId) || presets[0];

  React.useEffect(() => {
    if (matchedCustomId) {
      setLastCustomPresetId(matchedCustomId);
    }
  }, [matchedCustomId]);

  React.useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  if (!activeRow || !currentTab) {
    return <IxEmpty>请在左侧选择一行任务</IxEmpty>;
  }

  const defaults = project.defaults;
  const effectiveLayout: TabLayout = activeRow.layout || currentTab.layout || 'split2';
  const effectiveCanvasRatio: CanvasRatio =
    activeRow.canvasRatio || currentTab.canvasRatio || defaults.canvasRatio || '9:16';

  const isRowCustomLayout = Boolean(activeRow.layout || activeRow.gridLayout);
  const isRowCustomRatio = activeRow.canvasRatio != null;

  const { width: canvasW, height: canvasH } = getCanvasDimensions(
    effectiveCanvasRatio,
    activeRow.canvasWidth,
    activeRow.canvasHeight
  );

  const splitYRatio = activeRow.splitY ?? defaults.splitY ?? 0.5;
  const splitYPercent = Math.round(splitYRatio * 100);
  const splitFeatherVal = Math.max(
    0,
    Math.min(240, activeRow.splitFeather ?? defaults.splitFeather ?? 0)
  );
  const longPos = activeRow.longPosition || defaults.longPosition || 'top';

  const pipW = activeRow.pipW ?? 440;
  const pipH = activeRow.pipH ?? 780;
  const pipX = activeRow.pipX ?? 604;
  const pipY = activeRow.pipY ?? 1080;
  const pipBorderW = activeRow.pipBorderWidth ?? 0;

  const duetSplitPercent = Math.round((activeRow.duetSplitX ?? 0.5) * 100);
  const gridWinResolved = resolveGridWindow(activeRow.gridWindowY, activeRow.gridWindowH, canvasH);
  const gridWinActive = Boolean(gridWinResolved);
  const defaultGridWin = defaultGridWindowForCanvas(canvasW, canvasH);
  const gridWinH = gridWinResolved ? gridWinResolved.h : defaultGridWin.h;
  const gridWinMaxY = Math.max(0, canvasH - gridWinH);
  const gridWinY = gridWinResolved ? gridWinResolved.y : defaultGridWin.y;
  const duetWinH = activeRow.duetWindowH ?? 1080;
  const duetWinMaxY = Math.max(0, canvasH - duetWinH);
  const duetWinY = Math.max(0, Math.min(duetWinMaxY, activeRow.duetWindowY ?? 360));
  const duetBgSource: 'main' | 'sub' | 'color' =
    activeRow.duetBgSource === 'color'
      ? 'color'
      : activeRow.duetBgSource === 'sub'
      ? 'sub'
      : activeRow.duetBgSource === 'main' || !activeRow.duetBgSource
      ? 'main'
      : activeRow.duetSwapVideos
      ? activeRow.duetBgSource === 'right'
        ? 'main'
        : 'sub'
      : activeRow.duetBgSource === 'left'
      ? 'main'
      : 'sub';

  const buildMirroredLayersPatch = (axis: LayerMirrorAxis): Partial<Row> => {
    if (!isMirrorLayersOnSwapEnabled()) return {};
    const layers = getRowLayers(activeRow, activeOverlayPreset?.layers);
    if (layers.length === 0) return {};
    return { customLayers: mirrorLayersForSwap(layers, axis, canvasW, canvasH) };
  };

  const applyGridTree = (tree: GridNode, keepPresetId = false, mirror?: LayerMirrorAxis) => {
    updateRow(activeRow.id, {
      gridLayout: structuredClone(tree),
      ...(keepPresetId ? {} : { gridPresetId: null }),
      ...(mirror ? buildMirroredLayersPatch(mirror) : {}),
    });
  };

  const currentGridPresetMeta = () => ({
    canvasRatio: effectiveCanvasRatio,
    windowEnabled: gridWinActive,
    windowY: gridWinActive ? gridWinY : null,
    windowH: gridWinActive ? gridWinH : null,
    bgSource: (activeRow.duetBgSource === 'color' ? 'color' : 'main') as 'main' | 'color',
    bgColor: activeRow.duetBgColor || '#000000',
  });

  const handleCanvasRatioChange = (ratio: CanvasRatio) => {
    const patch: Partial<Row> = {
      canvasRatio: ratio,
      canvasWidth: null,
      canvasHeight: null,
    };
    const nextDims = getCanvasDimensions(ratio);
    if (effectiveLayout === 'duet') {
      // 仅当当前已手动开启视窗模式时按比例延续留白；全幅铺满状态下切换画幅不得自动开启视窗模式
      const wasDuetWindowActive = effectiveCanvasRatio !== '1:1' && duetWinH < canvasH;
      if (ratio === '1:1' || ratio === '16:9' || !wasDuetWindowActive) {
        patch.duetWindowY = 0;
        patch.duetWindowH = nextDims.height;
      } else {
        const scaled = rescaleGridWindowForCanvas(duetWinY, duetWinH, canvasH, nextDims.height);
        patch.duetWindowY = scaled.y;
        patch.duetWindowH = scaled.h;
      }
    } else if (effectiveLayout === 'grid' && gridWinActive) {
      const scaled = rescaleGridWindowForCanvas(
        activeRow.gridWindowY,
        activeRow.gridWindowH,
        canvasH,
        nextDims.height
      );
      patch.gridWindowY = scaled.y;
      patch.gridWindowH = scaled.h;
    } else if (effectiveLayout === 'grid') {
      patch.gridWindowY = null;
      patch.gridWindowH = null;
    }
    // 若当前行引用的常用格型绑定了其他画幅比例，切换画幅时解绑 gridPresetId，避免 9:16 误标成 1:1 格型
    if (activeRow.gridPresetId) {
      const boundGp = customPresets.find((gp) => gp.id === activeRow.gridPresetId);
      if (boundGp?.canvasRatio && boundGp.canvasRatio !== ratio) {
        patch.gridPresetId = null;
      }
    }
    updateRow(activeRow.id, patch);
  };

  const handleLayoutChange = (targetLayout: TabLayout) => {
    // 切换基础排版时默认保持全幅铺满，不允许自动开启视窗模式（需用户手动打开视窗开关）
    const extraDuet =
      targetLayout === 'duet'
        ? { duetWindowY: 0, duetWindowH: canvasH }
        : {};
    const patch: Partial<Row> = {
      layout: targetLayout,
      ...extraDuet,
      ...(targetLayout === 'grid'
        ? {
            gridLayout: structuredClone(effectiveGridTree),
            gridWindowY: null,
            gridWindowH: null,
          }
        : { gridPresetId: null, gridWindowY: null, gridWindowH: null }),
    };
    updateRow(activeRow.id, patch);
  };

  const handleDistributeMultiShortsFolder = async () => {
    try {
      const folder = await api.pickFolder();
      if (!folder) return;
      const expanded = await api.expandPaths(
        [folder],
        ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']
      );
      if (expanded.length === 0) {
        flash('所选文件夹内未找到视频文件');
        return;
      }
      const onlySel = selectedRowIds.length > 0;
      distributeFolderToMultiShorts(expanded, onlySel);
      flash(
        `已分配 ${expanded.length} 个视频至${
          onlySel ? `勾选的 ${selectedRowIds.length} 行` : `全部 ${currentTab.rows.length} 行`
        }`
      );
    } catch (err) {
      console.error(err);
    }
  };

  const layoutPatch = (): Partial<Row> => ({
    layout: effectiveLayout,
    gridLayout: effectiveLayout === 'grid' ? structuredClone(effectiveGridTree) : null,
    gridPresetId: effectiveLayout === 'grid' ? activeRow.gridPresetId ?? matchedGridPreset?.id ?? null : null,
    gridWindowY: effectiveLayout === 'grid' ? activeRow.gridWindowY ?? null : null,
    gridWindowH: effectiveLayout === 'grid' ? activeRow.gridWindowH ?? null : null,
    canvasRatio: effectiveCanvasRatio,
    canvasWidth: null,
    canvasHeight: null,
    splitY: splitYRatio,
    splitFeather: splitFeatherVal,
    longPosition: longPos,
    duetBgSource: activeRow.duetBgSource ?? null,
    duetBgColor: activeRow.duetBgColor ?? null,
    duetWindowY: activeRow.duetWindowY ?? null,
    duetWindowH: activeRow.duetWindowH ?? null,
    duetSplitX: activeRow.duetSplitX ?? null,
    duetSwapVideos: activeRow.duetSwapVideos ?? null,
    pipX: activeRow.pipX ?? null,
    pipY: activeRow.pipY ?? null,
    pipW: activeRow.pipW ?? null,
    pipH: activeRow.pipH ?? null,
    pipBorderWidth: activeRow.pipBorderWidth ?? null,
    pipBorderColor: activeRow.pipBorderColor ?? null,
    pipSwapVideos: activeRow.pipSwapVideos ?? null,
  });

  const { cells: gridCells } = resolveGridTree(effectiveGridTree, canvasW, canvasH);
  const lastCustomPreset = lastCustomPresetId
    ? customPresets.find((p) => p.id === lastCustomPresetId) || null
    : null;

  const isActiveOverlayCustom = Boolean(activeOverlayPreset && !isBuiltinPreset(activeOverlayPreset));
  const hasRowCustomLayers = Boolean(Array.isArray(activeRow.customLayers));

  const handleSaveNewGridPreset = async () => {
    if (!activeRow) return;
    const defaultLayoutName = `${effectiveCanvasRatio} ${gridCells.length}格`;
    const name = await showPrompt({
      title: '存为常用格型',
      message: `保存当前多格结构并绑定画幅（${effectiveCanvasRatio}），以后切换此格型会自动同步画幅比例：`,
      defaultValue: defaultLayoutName,
      placeholder: '例如：9:16 上1下3、1:1 左2右1...',
      confirmText: '保存格型',
    });
    if (!name || !name.trim()) return;
    const created = saveCustomGridPreset(
      name.trim(),
      effectiveGridTree,
      currentGridPresetMeta()
    );
    updateRow(activeRow.id, { gridPresetId: created.id });
    setLastCustomPresetId(created.id);
    flash(`已保存常用格型「${created.name}」`);
  };

  const handleConfirmSaveNewGridPreset = async () => {
    if (!saveGridDialog || !activeRow) return;
    const trimmedLayoutName = saveGridDialog.layoutName.trim();
    if (!trimmedLayoutName) {
      alert('请输入排版预设名称！');
      return;
    }
    if (saveGridDialog.linkMode === 'saveNewPreset' && !saveGridDialog.newPresetName.trim()) {
      alert('请输入新图层预设的名称！');
      return;
    }

    setSaveGridDialog((prev) => (prev ? { ...prev, busy: true } : null));
    try {
      const created = saveCustomGridPreset(
        trimmedLayoutName,
        effectiveGridTree,
        currentGridPresetMeta()
      );
      const layoutChoiceId = `custom:${created.id}`;
      updateRow(activeRow.id, { gridPresetId: created.id });
      setLastCustomPresetId(created.id);

      if (saveGridDialog.linkMode === 'bindCurrent' && activeOverlayPreset && isActiveOverlayCustom) {
        const nextLayers =
          saveGridDialog.syncCanvasLayers && Array.isArray(activeRow.customLayers)
            ? structuredClone(activeRow.customLayers)
            : activeOverlayPreset.layers;
        const updatedPreset = addLayoutBindingToPreset(
          {
            ...activeOverlayPreset,
            layers: nextLayers,
          },
          layoutChoiceId
        );
        await saveCurrentPreset(updatedPreset);
        if (saveGridDialog.syncCanvasLayers && Array.isArray(activeRow.customLayers)) {
          updateRow(activeRow.id, { customLayers: undefined });
        }
        flash(`已保存排版「${created.name}」并联动绑定预设「${activeOverlayPreset.name}」`);
      } else if (saveGridDialog.linkMode === 'saveNewPreset') {
        const newPresetId = `preset-${nanoid(6)}`;
        const presetName = saveGridDialog.newPresetName.trim();
        const currentCanvasLayers = getRowLayers(activeRow, activeOverlayPreset?.layers);
        await saveCurrentPreset({
          id: newPresetId,
          name: presetName,
          category: created.name,
          boundLayoutIds: [layoutChoiceId],
          layers: structuredClone(currentCanvasLayers),
          updatedAt: new Date().toISOString(),
        });
        updateRow(activeRow.id, { presetId: newPresetId, customLayers: undefined });
        flash(`已保存排版「${created.name}」并新建绑定预设「${presetName}」`);
      } else {
        flash(
          `已保存排版「${created.name}」（绑定 ${effectiveCanvasRatio} · ${gridWinActive ? '视窗' : '全幅'}）`
        );
      }
      setSaveGridDialog(null);
    } catch (err: any) {
      alert(`保存失败：${err?.message || '未知错误'}`);
      setSaveGridDialog((prev) => (prev ? { ...prev, busy: false } : null));
    }
  };

  const handleQuickBindActivePresetToMatchedGrid = async () => {
    if (!matchedGridPreset || !isMatchedCustom || !activeOverlayPreset || !isActiveOverlayCustom) return;
    try {
      const layoutChoiceId = `custom:${matchedGridPreset.id}`;
      const updated = addLayoutBindingToPreset(activeOverlayPreset, layoutChoiceId);
      await saveCurrentPreset(updated);
      flash(`已将「${activeOverlayPreset.name}」绑定到排版「${matchedGridPreset.name}」`);
    } catch (err: any) {
      alert(`绑定失败：${err?.message || '未知错误'}`);
    }
  };

  const renameGridPreset = async (cp: { id: string; name: string }) => {
    const name = await showPrompt({
      title: '重命名多格排版预设',
      message: `为预设「${cp.name}」输入新名称：`,
      defaultValue: cp.name,
      placeholder: '请输入预设模板名称...',
      confirmText: '保存名称',
    });
    if (name && name.trim() && name.trim() !== cp.name) {
      renameCustomGridPreset(cp.id, name.trim());
      flash(`已重命名为「${name.trim()}」`);
    }
  };

  const footerMenuItems: IxMenuItem[] = [
    {
      key: 'toggle-custom-layout',
      label: isRowCustomLayout ? '恢复跟随整表排版' : '设为本行独立排版',
      onClick: () => {
        if (isRowCustomLayout) {
          updateRow(activeRow.id, { layout: null, gridLayout: null });
          flash('已恢复跟随整表排版');
        } else {
          updateRow(activeRow.id, {
            layout: effectiveLayout,
            gridLayout:
              effectiveLayout === 'grid' ? structuredClone(effectiveGridTree) : null,
          });
          flash('已设为本行独立排版');
        }
      },
    },
    ...(isRowCustomRatio
      ? [
          {
            key: 'reset-custom-ratio',
            label: '恢复跟随整表比例',
            onClick: () => {
              updateRow(activeRow.id, { canvasRatio: null, canvasWidth: null, canvasHeight: null });
              flash('已恢复跟随整表比例');
            },
          },
        ]
      : []),
  ];

  const currentLayoutBrief =
    effectiveLayout === 'grid' && matchedGridPreset
      ? `${effectiveCanvasRatio} · ${matchedGridPreset.name}`
      : effectiveLayout === 'split2' || effectiveLayout === 'split3'
      ? `${effectiveCanvasRatio} · ${MODE_LABELS[effectiveLayout]} ${splitYPercent}%`
      : `${effectiveCanvasRatio} · ${MODE_LABELS[effectiveLayout]}`;

  const topBatchBar = (
    <>
      <span
        className="ix-footer-note"
        style={{ color: flashNote ? 'var(--ix-ac-tx)' : 'var(--ix-tx2)' }}
        title={flashNote || `当前：${currentLayoutBrief}（改动默认只影响当前行，点右侧按钮可批量应用到勾选行或全表）`}
      >
        {flashNote || currentLayoutBrief}
      </span>
      <IxButton
        variant={selectedRowIds.length > 0 ? 'active' : undefined}
        title="将当前画布比例、排版模式与分界线/视窗参数批量应用到已勾选的任务行（不影响各行图层样式）"
        onClick={() => {
          if (selectedRowIds.length === 0) {
            flash('请先在左侧勾选要应用的任务行');
            return;
          }
          batchApplyToSelected(layoutPatch());
          flash(`已应用布局到勾选的 ${selectedRowIds.length} 行`);
        }}
      >
        应用到勾选 ({selectedRowIds.length})
      </IxButton>
      <IxButton
        title={`将当前画布比例与排版参数应用到本表全部 ${currentTab.rows.length} 行（不影响各行图层样式）`}
        onClick={() => {
          if (!confirm(`确认将当前画布与排版参数应用到本表全部 ${currentTab.rows.length} 行？（不会改变各行图层模板）`)) {
            return;
          }
          applyPatchToTabRows(layoutPatch());
          flash(`已应用布局到全部 ${currentTab.rows.length} 行`);
        }}
      >
        应用到全表
      </IxButton>
      <IxMenu items={footerMenuItems} up={false} />
    </>
  );

  return (
    <IxPanel header={topBatchBar}>
      <IxSection
        id="canvas"
        title="画布"
        defaultOpen={true}
        summary={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span>
              {effectiveCanvasRatio} · {canvasW}×{canvasH}
            </span>
            {isRowCustomRatio && <IxTag tone="warn">独立</IxTag>}
          </span>
        }
      >
        <IxSegmented<CanvasRatio>
          value={effectiveCanvasRatio}
          options={CANVAS_RATIO_OPTIONS}
          onChange={handleCanvasRatioChange}
        />
      </IxSection>

      <IxSection
        id="mode"
        title="排版模式"
        defaultOpen={true}
        summary={
          isRowCustomLayout ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span>{MODE_LABELS[effectiveLayout]}</span>
              <IxTag tone="warn">独立</IxTag>
            </span>
          ) : (
            MODE_LABELS[effectiveLayout]
          )
        }
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(6, 1fr)',
            gap: 6,
          }}
        >
          {(
            [
              { value: 'single', label: '单屏', title: '单画面全画幅纯享' },
              { value: 'split2', label: '双屏', title: '上下双分屏 (1主+1副)' },
              { value: 'split3', label: '三屏', title: 'T型三分屏 (1主+2副)' },
              { value: 'duet', label: '对播', title: '左右并排双人对播' },
              { value: 'pip', label: '小窗', title: '悬浮小窗画中画' },
              { value: 'grid', label: '多格', title: '自由切割多格画布' },
            ] as const
          ).map((item) => {
            const active = effectiveLayout === item.value;
            return (
              <button
                key={item.value}
                type="button"
                title={item.title}
                onClick={() => handleLayoutChange(item.value)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  padding: '6px 2px',
                  borderRadius: 6,
                  border: active
                    ? '1px solid var(--ix-ac)'
                    : '1px solid var(--ix-line2)',
                  background: active ? 'var(--ix-ac-bg)' : 'var(--ix-input)',
                  color: active ? 'var(--ix-ac-tx)' : 'var(--ix-tx2)',
                  fontSize: 11,
                  fontWeight: active ? 600 : 400,
                  cursor: 'pointer',
                }}
              >
                <ModeWireframe mode={item.value} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

      </IxSection>

      {(effectiveLayout === 'split2' || effectiveLayout === 'split3') && (
        <IxSection
          id="divider"
          title="分界线"
          defaultOpen={true}
          summary={`${splitYPercent}% · 羽化 ${splitFeatherVal}`}
        >
          <IxSlider
            label="位置"
            min={20}
            max={80}
            step={1}
            unit="%"
            value={splitYPercent}
            defaultValue={50}
            onChange={(v) =>
              updateRow(activeRow.id, { splitY: Math.max(20, Math.min(80, v)) / 100 })
            }
          />
          <IxSlider
            label="羽化"
            min={0}
            max={240}
            step={5}
            unit="px"
            value={splitFeatherVal}
            defaultValue={0}
            onChange={(v) =>
              updateRow(activeRow.id, {
                splitFeather: Math.max(0, Math.min(240, Math.round(v))),
              })
            }
          />
          <IxRow label="主视频在">
            <IxSegmented<'top' | 'bottom'>
              value={longPos}
              options={[
                { value: 'top', label: '上' },
                { value: 'bottom', label: '下' },
              ]}
              onChange={(v) => {
                if (v === longPos) return;
                updateRow(activeRow.id, {
                  longPosition: v,
                  ...buildMirroredLayersPatch('v'),
                });
              }}
            />
          </IxRow>
          {effectiveLayout === 'split3' && (
            <IxRow label="副屏">
              <IxButton
                block
                onClick={() => {
                  updateRow(activeRow.id, {
                    shortLoop: activeRow.shortLoopRight || '',
                    shortLoopStart: activeRow.shortLoopRightStart ?? null,
                    shortLoopEnd: activeRow.shortLoopRightEnd ?? null,
                    shortFraming: activeRow.shortRightFraming || {
                      focusX: null,
                      focusY: null,
                      zoom: null,
                    },
                    shortVolume: activeRow.shortRightVolume ?? null,
                    shortLoopRight: activeRow.shortLoop || '',
                    shortLoopRightStart: activeRow.shortLoopStart ?? null,
                    shortLoopRightEnd: activeRow.shortLoopEnd ?? null,
                    shortRightFraming: activeRow.shortFraming || {
                      focusX: null,
                      focusY: null,
                      zoom: null,
                    },
                    shortRightVolume: activeRow.shortVolume ?? null,
                  });
                }}
              >
                左右副屏互换
              </IxButton>
            </IxRow>
          )}
        </IxSection>
      )}

      {effectiveLayout === 'duet' && (
        <IxSection
          id="duet"
          title="对播"
          defaultOpen={true}
          summary={`${duetSplitPercent}%${activeRow.duetSwapVideos ? ' · 已互换' : ''}`}
        >
          <IxRow label="左右互换">
            <IxSwitch
              checked={Boolean(activeRow.duetSwapVideos)}
              onChange={(v) => {
                if (v === Boolean(activeRow.duetSwapVideos)) return;
                updateRow(activeRow.id, {
                  duetSwapVideos: v,
                  ...buildMirroredLayersPatch('h'),
                });
              }}
            />
          </IxRow>
          <IxSlider
            label="分割位置"
            min={10}
            max={90}
            step={1}
            unit="%"
            value={duetSplitPercent}
            defaultValue={50}
            onChange={(v) =>
              updateRow(activeRow.id, {
                duetSplitX: Math.max(10, Math.min(90, v)) / 100,
              })
            }
          />
        </IxSection>
      )}

      {effectiveLayout === 'pip' && (
        <IxSection
          id="pip"
          title="小窗"
          defaultOpen={true}
          summary={`${pipW}×${pipH}`}
        >
          <IxRow label="主副互换">
            <IxSwitch
              checked={Boolean(activeRow.pipSwapVideos)}
              onChange={(v) => updateRow(activeRow.id, { pipSwapVideos: v })}
            />
          </IxRow>
          <IxSlider
            label="宽度"
            min={160}
            max={canvasW}
            step={2}
            unit="px"
            value={Math.max(160, Math.min(canvasW, pipW))}
            defaultValue={440}
            onChange={(v) => {
              const nw = Math.max(160, Math.min(canvasW, Math.round(v)));
              const nx = Math.max(0, Math.min(canvasW - nw, pipX));
              updateRow(activeRow.id, { pipW: nw, pipX: nx });
            }}
          />
          <IxSlider
            label="高度"
            min={160}
            max={canvasH}
            step={2}
            unit="px"
            value={Math.max(160, Math.min(canvasH, pipH))}
            defaultValue={780}
            onChange={(v) => {
              const nh = Math.max(160, Math.min(canvasH, Math.round(v)));
              const ny = Math.max(0, Math.min(canvasH - nh, pipY));
              updateRow(activeRow.id, { pipH: nh, pipY: ny });
            }}
          />
          <IxSlider
            label="位置 X"
            min={0}
            max={Math.max(0, canvasW - pipW)}
            step={2}
            unit="px"
            value={Math.max(0, Math.min(Math.max(0, canvasW - pipW), pipX))}
            defaultValue={Math.max(0, canvasW - 440 - 36)}
            onChange={(v) =>
              updateRow(activeRow.id, {
                pipX: Math.max(0, Math.min(Math.max(0, canvasW - pipW), Math.round(v))),
              })
            }
          />
          <IxSlider
            label="位置 Y"
            min={0}
            max={Math.max(0, canvasH - pipH)}
            step={2}
            unit="px"
            value={Math.max(0, Math.min(Math.max(0, canvasH - pipH), pipY))}
            defaultValue={Math.max(0, Math.min(Math.max(0, canvasH - 780), 1080))}
            onChange={(v) =>
              updateRow(activeRow.id, {
                pipY: Math.max(0, Math.min(Math.max(0, canvasH - pipH), Math.round(v))),
              })
            }
          />
          <IxSlider
            label="边框粗细"
            min={0}
            max={24}
            step={1}
            unit="px"
            value={pipBorderW}
            defaultValue={0}
            onChange={(v) =>
              updateRow(activeRow.id, {
                pipBorderWidth: Math.max(0, Math.min(24, Math.round(v))),
              })
            }
          />
          {pipBorderW > 0 && (
            <IxRow label="边框颜色">
              <IxColor
                value={activeRow.pipBorderColor || '#ffffff'}
                onChange={(c) => updateRow(activeRow.id, { pipBorderColor: c })}
              />
            </IxRow>
          )}
          <IxSlider
            label="边缘羽化"
            min={0}
            max={240}
            step={5}
            unit="px"
            value={splitFeatherVal}
            defaultValue={0}
            onChange={(v) =>
              updateRow(activeRow.id, {
                splitFeather: Math.max(0, Math.min(240, Math.round(v))),
              })
            }
          />
        </IxSection>
      )}

      {effectiveLayout === 'grid' && (
        <IxSection
          id="grid"
          title="多格"
          defaultOpen={true}
          summary={
            matchedGridPreset
              ? `${matchedGridPreset.name}${matchedGridPreset.canvasRatio ? ` · ${matchedGridPreset.canvasRatio}` : ''}`
              : `${gridCells.length} 格`
          }
        >
          <IxRow label="常用格型">
            <IxSelect
              value={matchedGridPreset?.id || ''}
              options={[
                ...(matchedGridPreset
                  ? []
                  : [{ value: '', label: `当前手切 (${gridCells.length} 格)` }]),
                ...BUILTIN_GRID_PRESETS.map((p) => ({ value: p.id, label: p.name })),
                ...customPresets.map((cp) => {
                  const tags = [
                    cp.canvasRatio || null,
                    cp.windowEnabled ? '视窗' : null,
                  ].filter(Boolean);
                  return {
                    value: cp.id,
                    label: `[格型] ${cp.name}${tags.length > 0 ? ` (${tags.join('·')})` : ''}`,
                  };
                }),
              ]}
              onChange={(id) => {
                const found = allGridPresets.find((p) => p.id === id);
                if (found) {
                  const patch = buildRowPatchFromGridPreset(found, {
                    applyBoundRatio: true,
                    fallbackRatio: effectiveCanvasRatio,
                  });
                  updateRow(activeRow.id, patch);
                  setLastCustomPresetId(found.isBuiltin ? null : found.id);
                  setConfirmDeleteId(null);
                  if (found.canvasRatio && found.canvasRatio !== effectiveCanvasRatio) {
                    flash(`已套用格型「${found.name}」（画幅 ${found.canvasRatio}）`);
                  }
                }
              }}
            />
            {isMatchedCustom && matchedGridPreset ? (
              <>
                <IxButton
                  variant="icon"
                  title={`更新常用格型「${matchedGridPreset.name}」（同步当前切割与视窗）`}
                  onClick={() => {
                    overwriteCustomGridPreset(
                      matchedGridPreset.id,
                      effectiveGridTree,
                      currentGridPresetMeta()
                    );
                    flash(`已更新格型「${matchedGridPreset.name}」`);
                  }}
                >
                  <RefreshCw size={12} />
                </IxButton>
                <IxButton
                  variant="icon"
                  title={`重命名格型「${matchedGridPreset.name}」`}
                  onClick={() => renameGridPreset(matchedGridPreset)}
                >
                  <Pencil size={13} />
                </IxButton>
                {confirmDeleteId === matchedGridPreset.id ? (
                  <IxButton
                    variant="danger"
                    title="再次点击确认删除"
                    onClick={() => {
                      deleteCustomGridPreset(matchedGridPreset.id);
                      if (lastCustomPresetId === matchedGridPreset.id) {
                        setLastCustomPresetId(null);
                      }
                      setConfirmDeleteId(null);
                      flash(`已删除格型「${matchedGridPreset.name}」`);
                    }}
                  >
                    确认删
                  </IxButton>
                ) : (
                  <IxButton
                    variant="icon"
                    className="is-danger"
                    title={`删除格型「${matchedGridPreset.name}」`}
                    onClick={() => setConfirmDeleteId(matchedGridPreset.id)}
                  >
                    <Trash2 size={13} />
                  </IxButton>
                )}
              </>
            ) : (
              <>
                <IxButton
                  variant="icon"
                  className={!matchedGridPreset ? 'is-active' : undefined}
                  title="存为常用格型（仅保存纯格子结构）"
                  onClick={handleSaveNewGridPreset}
                >
                  <Save size={13} />
                </IxButton>
                {!matchedGridPreset && lastCustomPreset && (
                  <IxButton
                    variant="icon"
                    title={`覆盖更新常用格型「${lastCustomPreset.name}」`}
                    onClick={() => {
                      overwriteCustomGridPreset(
                        lastCustomPreset.id,
                        effectiveGridTree,
                        currentGridPresetMeta()
                      );
                      updateRow(activeRow.id, { gridPresetId: lastCustomPreset.id });
                      flash(`已更新格型「${lastCustomPreset.name}」`);
                    }}
                  >
                    <RefreshCw size={12} />
                  </IxButton>
                )}
              </>
            )}
          </IxRow>

          {isMatchedCustom && matchedGridPreset && (
            <IxRow label="绑定画幅">
              <IxSegmented<string>
                value={matchedGridPreset.canvasRatio || 'none'}
                options={[
                  { value: 'none', label: '不限' },
                  { value: '9:16', label: '9:16' },
                  { value: '4:5', label: '4:5' },
                  { value: '1:1', label: '1:1' },
                  { value: '16:9', label: '16:9' },
                ]}
                onChange={(val) => {
                  const nextRatio = val === 'none' ? null : (val as CanvasRatio);
                  updateCustomGridPresetMeta(matchedGridPreset.id, {
                    canvasRatio: nextRatio,
                  });
                  if (nextRatio && nextRatio !== effectiveCanvasRatio) {
                    handleCanvasRatioChange(nextRatio);
                  }
                  flash(
                    nextRatio
                      ? `格型「${matchedGridPreset.name}」已绑定 ${nextRatio} 画幅`
                      : `格型「${matchedGridPreset.name}」已取消画幅绑定`
                  );
                }}
              />
            </IxRow>
          )}

          <IxRow label="翻转">
            <IxButton
              style={{ flex: 1 }}
              onClick={() => applyGridTree(flipGridTreeH(effectiveGridTree), false, 'h')}
            >
              左右翻转
            </IxButton>
            <IxButton
              style={{ flex: 1 }}
              onClick={() => applyGridTree(flipGridTreeV(effectiveGridTree), false, 'v')}
            >
              上下翻转
            </IxButton>
          </IxRow>
        </IxSection>
      )}

      {(() => {
        const isDirectDuetWin = effectiveLayout === 'duet' && effectiveCanvasRatio !== '1:1';
        const isGridLayout = effectiveLayout === 'grid';
        const winActive = isDirectDuetWin
          ? duetWinH < canvasH
          : isGridLayout
          ? gridWinActive
          : false;
        const displayWinH = isDirectDuetWin
          ? Math.max(200, Math.min(canvasH, duetWinH))
          : isGridLayout && gridWinActive
          ? gridWinH
          : canvasH;
        const displayWinMaxY = Math.max(0, canvasH - displayWinH);
        const displayWinY = isDirectDuetWin
          ? duetWinY
          : isGridLayout && gridWinActive
          ? gridWinY
          : 0;
        const effectiveWinBg = isDirectDuetWin
          ? duetBgSource
          : activeRow.duetBgSource === 'color'
          ? 'color'
          : 'main';

        const applyWindowAdjust = (
          nextY: number | null,
          nextH: number | null,
          bgPatch?: Partial<Row>
        ) => {
          if (isDirectDuetWin) {
            if (nextH === null || nextH >= canvasH) {
              updateRow(activeRow.id, {
                duetWindowY: 0,
                duetWindowH: canvasH,
                ...bgPatch,
              });
            } else {
              const clampedH = Math.max(200, Math.min(canvasH, Math.round(nextH / 2) * 2));
              const clampedY = Math.max(
                0,
                Math.min(Math.max(0, canvasH - clampedH), Math.round((nextY ?? 0) / 2) * 2)
              );
              updateRow(activeRow.id, {
                duetWindowY: clampedY,
                duetWindowH: clampedH,
                ...bgPatch,
              });
            }
            return;
          }

          if (isGridLayout) {
            if (nextH === null || nextH >= canvasH) {
              updateRow(activeRow.id, {
                gridWindowY: null,
                gridWindowH: null,
                ...bgPatch,
              });
            } else {
              const clampedH = Math.max(200, Math.min(canvasH - 2, Math.round(nextH / 2) * 2));
              const clampedY = Math.max(
                0,
                Math.min(Math.max(0, canvasH - clampedH), Math.round((nextY ?? 0) / 2) * 2)
              );
              updateRow(activeRow.id, {
                gridWindowY: clampedY,
                gridWindowH: clampedH,
                ...bgPatch,
              });
            }
            return;
          }

          // 单屏 / 双屏 / 三屏 / 小窗 / 1:1对播：开启留白时自动无损转为等价多格视窗
          if (nextH !== null && nextH < canvasH) {
            const clampedH = Math.max(200, Math.min(canvasH - 2, Math.round(nextH / 2) * 2));
            const clampedY = Math.max(
              0,
              Math.min(Math.max(0, canvasH - clampedH), Math.round((nextY ?? 0) / 2) * 2)
            );
            const equivalentTree = buildGridTreeForLayout(effectiveLayout, {
              splitY: splitYRatio,
              longPosition: longPos,
              duetSplitX: activeRow.duetSplitX,
              duetSwapVideos: activeRow.duetSwapVideos,
              pipSwapVideos: activeRow.pipSwapVideos,
            });
            updateRow(activeRow.id, {
              layout: 'grid',
              gridLayout: equivalentTree,
              gridPresetId: null,
              gridWindowY: clampedY,
              gridWindowH: clampedH,
              ...bgPatch,
            });
            flash('已转为等价多格视窗，支持自由调节留白并可保存为预设');
          } else if (bgPatch) {
            updateRow(activeRow.id, bgPatch);
          }
        };

        const quickMarginH = defaultGridWin.h;

        return (
          <IxSection
            id="window-frame"
            title="视窗与留白"
            defaultOpen={true}
            summary={winActive ? `Y ${displayWinY} · 高 ${displayWinH}` : `全幅铺满 (${canvasH}px)`}
          >
            <IxRow label="视窗模式">
              <IxSwitch
                checked={winActive}
                onChange={(v) => {
                  if (v) {
                    applyWindowAdjust(defaultGridWin.y, defaultGridWin.h);
                  } else {
                    applyWindowAdjust(null, null);
                  }
                }}
              />
              <span style={{ fontSize: 10.5, color: 'var(--ix-tx3)', marginLeft: 4 }}>
                {winActive ? '已手动开启（上下留白可调）' : '全幅铺满（需手动开启）'}
              </span>
            </IxRow>

            {winActive && (
              <>
                <IxSlider
                  label="视窗高度"
                  min={200}
                  max={canvasH}
                  step={10}
                  unit="px"
                  value={displayWinH}
                  defaultValue={defaultGridWin.h}
                  onChange={(v) => {
                    const val = Math.min(canvasH, Math.max(200, Math.round(v)));
                    if (val >= canvasH) {
                      applyWindowAdjust(null, null);
                    } else {
                      applyWindowAdjust(Math.min(displayWinY, Math.max(0, canvasH - val)), val);
                    }
                  }}
                />

                <IxSlider
                  label="视窗 Y"
                  min={0}
                  max={displayWinMaxY}
                  step={4}
                  unit="px"
                  value={displayWinY}
                  defaultValue={defaultGridWin.y}
                  onChange={(v) => {
                    const maxY = Math.max(0, canvasH - displayWinH);
                    applyWindowAdjust(Math.max(0, Math.min(maxY, Math.round(v))), displayWinH);
                  }}
                />

                <IxRow label="快捷留白">
                  {[
                    {
                      label: '居中',
                      onClick: () => {
                        const h = displayWinH;
                        applyWindowAdjust(Math.max(0, Math.round((canvasH - h) / 2)), h);
                      },
                    },
                    {
                      label: '留顶',
                      onClick: () => {
                        const h = Math.min(displayWinH, canvasH - 120);
                        const y = Math.min(
                          Math.max(0, canvasH - h),
                          Math.round((canvasH - h) * 0.72)
                        );
                        applyWindowAdjust(y, h);
                      },
                    },
                    {
                      label: '留底',
                      onClick: () => {
                        const h = Math.min(displayWinH, canvasH - 120);
                        const y = Math.min(
                          Math.max(0, canvasH - h),
                          Math.round((canvasH - h) * 0.22)
                        );
                        applyWindowAdjust(y, h);
                      },
                    },
                    {
                      label: '关闭视窗',
                      onClick: () => applyWindowAdjust(null, null),
                    },
                  ].map((btn) => (
                    <IxButton key={btn.label} style={{ flex: 1 }} onClick={btn.onClick}>
                      {btn.label}
                    </IxButton>
                  ))}
                </IxRow>

                <IxRow label="留白背景">
                  <IxSelect
                    value={effectiveWinBg}
                    options={
                      isDirectDuetWin
                        ? [
                            { value: 'main', label: '跟随主视频（模糊）' },
                            { value: 'sub', label: '跟随副视频（模糊）' },
                            { value: 'color', label: '纯色背景' },
                          ]
                        : [
                            { value: 'main', label: '主视频（模糊）' },
                            { value: 'color', label: '纯色背景' },
                          ]
                    }
                    onChange={(v) =>
                      updateRow(
                        activeRow.id,
                        v === 'color'
                          ? { duetBgSource: 'color', duetBgColor: activeRow.duetBgColor || '#000000' }
                          : { duetBgSource: v as 'main' | 'sub' }
                      )
                    }
                  />
                </IxRow>

                {effectiveWinBg === 'color' && (
                  <>
                    <IxRow label="背景颜色">
                      <IxColor
                        value={activeRow.duetBgColor || '#000000'}
                        onChange={(c) => updateRow(activeRow.id, { duetBgColor: c })}
                      />
                    </IxRow>
                    <IxRow label="常用纯色">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        {['#000000', '#ffffff', '#0f172a', '#1e3a8a', '#14532d', '#7f1d1d', '#f5f5f4'].map((hex) => {
                          const currentColor = (activeRow.duetBgColor || '#000000').toLowerCase();
                          const isActive = currentColor === hex.toLowerCase();
                          return (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => updateRow(activeRow.id, { duetBgColor: hex })}
                              title={hex}
                              style={{
                                width: 20,
                                height: 20,
                                borderRadius: 4,
                                padding: 0,
                                background: hex,
                                border: isActive ? '2px solid var(--ix-ac)' : '1px solid var(--ix-bd2)',
                                boxShadow: isActive ? '0 0 0 1px rgba(56, 189, 248, 0.35)' : 'none',
                                cursor: 'pointer',
                              }}
                            />
                          );
                        })}
                      </div>
                    </IxRow>
                  </>
                )}
              </>
            )}
          </IxSection>
        );
      })()}

      {effectiveLayout === 'grid' && (
        <IxSection
          id="grid-sub-slots"
          title="副视频槽位"
          defaultOpen={false}
          summary={`${SUB_SLOTS.filter((s) => Boolean(activeRow[s.field])).length}/${SUB_SLOTS.length} 已填`}
        >
          {SUB_SLOTS.map((slot) => {
            const val = activeRow[slot.field];
            return (
              <IxRow key={slot.field} label={slot.label}>
                <IxButton
                  style={{
                    flex: 1,
                    minWidth: 0,
                    justifyContent: 'flex-start',
                    overflow: 'hidden',
                    color: val ? 'var(--ix-tx)' : 'var(--ix-tx3)',
                  }}
                  title={val || `点击选择 ${slot.label} 视频`}
                  onClick={async () => {
                    const files = await api.pickFiles({
                      kind: 'video',
                      multiple: false,
                      title: `选择 ${slot.label} 视频`,
                    });
                    if (files.length > 0) {
                      updateRow(activeRow.id, { [slot.field]: files[0] });
                      probePaths([files[0]]);
                    }
                  }}
                >
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {val ? basename(val) : '未分配'}
                  </span>
                </IxButton>
                <IxButton
                  variant="icon"
                  title={`随机换 ${slot.label}`}
                  onClick={() =>
                    quickShuffleSubVideos({ rowId: activeRow.id, slotKey: slot.field })
                  }
                >
                  <Shuffle size={12} />
                </IxButton>
              </IxRow>
            );
          })}

          <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
            <IxButton
              style={{ flex: 1 }}
              onClick={() => quickShuffleSubVideos({ rowId: activeRow.id, slotKey: null })}
            >
              全部换新
            </IxButton>
            <IxButton style={{ flex: 1 }} onClick={handleDistributeMultiShortsFolder}>
              按文件夹分配
            </IxButton>
          </div>
        </IxSection>
      )}
      {saveGridDialog && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            background: 'rgba(0, 0, 0, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => !saveGridDialog.busy && setSaveGridDialog(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 440,
              maxWidth: '94vw',
              background: '#111525',
              border: '1px solid #2a3450',
              borderRadius: 10,
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.75)',
              color: '#e2e8f0',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                padding: '12px 16px',
                background: '#151a2e',
                borderBottom: '1px solid #1e263d',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 700, color: '#f8fafc' }}>
                <Save size={15} color="#38bdf8" />
                <span>保存多格排版（支持自动联动预设）</span>
              </div>
              <button
                type="button"
                onClick={() => !saveGridDialog.busy && setSaveGridDialog(null)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 3 }}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: '#cbd5e1' }}>排版预设名称</span>
                  <span style={{ fontSize: 10.5, color: '#7dd3fc' }}>
                    自动记录 {effectiveCanvasRatio} · {gridWinActive ? '视窗留白' : '全幅铺满'}
                  </span>
                </div>
                <input
                  type="text"
                  autoFocus
                  value={saveGridDialog.layoutName}
                  onChange={(e) => setSaveGridDialog({ ...saveGridDialog, layoutName: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleConfirmSaveNewGridPreset();
                  }}
                  placeholder="例如：1:1左2右1"
                  style={{
                    width: '100%',
                    height: 32,
                    padding: '0 10px',
                    fontSize: 12,
                    background: '#090d16',
                    border: '1px solid #2b3856',
                    borderRadius: 6,
                    color: '#fff',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
              </div>

              <div
                style={{
                  background: '#0c1020',
                  border: '1px solid #202a44',
                  borderRadius: 8,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: '#e0f2fe' }}>
                  <Link2 size={13} color="#38bdf8" />
                  <span>保存排版时自动联动图层预设</span>
                </div>

                {isActiveOverlayCustom && activeOverlayPreset && (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 7,
                      fontSize: 11.5,
                      color: saveGridDialog.linkMode === 'bindCurrent' ? '#f8fafc' : '#94a3b8',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="grid-link-mode"
                      checked={saveGridDialog.linkMode === 'bindCurrent'}
                      onChange={() => setSaveGridDialog({ ...saveGridDialog, linkMode: 'bindCurrent' })}
                      style={{ marginTop: 2 }}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span>
                        自动绑定当前图层预设 <b style={{ color: '#7dd3fc' }}>「{activeOverlayPreset.name}」</b>
                      </span>
                      {saveGridDialog.linkMode === 'bindCurrent' && hasRowCustomLayers && (
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: '#fbbf24' }}>
                          <input
                            type="checkbox"
                            checked={saveGridDialog.syncCanvasLayers}
                            onChange={(e) =>
                              setSaveGridDialog({ ...saveGridDialog, syncCanvasLayers: e.target.checked })
                            }
                          />
                          <span>同时将当前画布上的图层改动保存到该预设</span>
                        </label>
                      )}
                    </div>
                  </label>
                )}

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 7,
                    fontSize: 11.5,
                    color: saveGridDialog.linkMode === 'saveNewPreset' ? '#f8fafc' : '#94a3b8',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="grid-link-mode"
                    checked={saveGridDialog.linkMode === 'saveNewPreset'}
                    onChange={() => setSaveGridDialog({ ...saveGridDialog, linkMode: 'saveNewPreset' })}
                    style={{ marginTop: 2 }}
                  />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span>把当前画布图层另存为新预设，并直接绑定到此排版</span>
                    {saveGridDialog.linkMode === 'saveNewPreset' && (
                      <input
                        type="text"
                        value={saveGridDialog.newPresetName}
                        onChange={(e) =>
                          setSaveGridDialog({ ...saveGridDialog, newPresetName: e.target.value })
                        }
                        placeholder="新图层预设名称..."
                        style={{
                          width: '100%',
                          height: 28,
                          padding: '0 8px',
                          fontSize: 11.5,
                          background: '#080b14',
                          border: '1px solid #2b3856',
                          borderRadius: 5,
                          color: '#fff',
                          boxSizing: 'border-box',
                          outline: 'none',
                        }}
                      />
                    )}
                  </div>
                </label>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    fontSize: 11.5,
                    color: saveGridDialog.linkMode === 'none' ? '#f8fafc' : '#94a3b8',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="grid-link-mode"
                    checked={saveGridDialog.linkMode === 'none'}
                    onChange={() => setSaveGridDialog({ ...saveGridDialog, linkMode: 'none' })}
                  />
                  <span>仅保存排版（稍后在预设画廊里勾选适用模板）</span>
                </label>
              </div>
            </div>

            <div
              style={{
                padding: '10px 16px',
                background: '#151a2e',
                borderTop: '1px solid #1e263d',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: 8,
              }}
            >
              <button
                type="button"
                disabled={saveGridDialog.busy}
                onClick={() => setSaveGridDialog(null)}
                style={{
                  height: 28,
                  padding: '0 12px',
                  borderRadius: 5,
                  border: '1px solid #2a3450',
                  background: 'transparent',
                  color: '#94a3b8',
                  fontSize: 11.5,
                  cursor: 'pointer',
                }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={saveGridDialog.busy}
                onClick={() => void handleConfirmSaveNewGridPreset()}
                style={{
                  height: 28,
                  padding: '0 14px',
                  borderRadius: 5,
                  border: 'none',
                  background: '#2563eb',
                  color: '#fff',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {saveGridDialog.busy ? '保存中…' : '确认保存'}
              </button>
            </div>
          </div>
        </div>
      )}
    </IxPanel>
  );
};
