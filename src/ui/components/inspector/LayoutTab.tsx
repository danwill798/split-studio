import React from 'react';
import { Pencil, RefreshCw, Save, Shuffle, Trash2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import {
  BUILTIN_GRID_PRESETS,
  DEFAULT_GRID_LAYOUT,
  flipGridTreeH,
  flipGridTreeV,
  getCanvasDimensions,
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
  IxSubLabel,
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
    distributeFolderToMultiShorts,
    quickShuffleSubVideos,
    probePaths,
    showPrompt,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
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
      distributeFolderToMultiShorts: s.distributeFolderToMultiShorts,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
      probePaths: s.probePaths,
      showPrompt: s.showPrompt,
    }))
  );

  const [flashNote, flash] = useFlashNote(2500);
  const [lastCustomPresetId, setLastCustomPresetId] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);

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
  const activeTreeJson = JSON.stringify(effectiveGridTree);
  const matchedGridPreset = allGridPresets.find(
    (p) => JSON.stringify(p.tree) === activeTreeJson
  );
  const isMatchedCustom = Boolean(
    matchedGridPreset &&
      !matchedGridPreset.isBuiltin &&
      customPresets.some((p) => p.id === matchedGridPreset.id)
  );
  const matchedCustomId = isMatchedCustom && matchedGridPreset ? matchedGridPreset.id : null;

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
  const gridWinH = gridWinResolved ? gridWinResolved.h : Math.min(canvasH - 2, canvasW);
  const gridWinMaxY = Math.max(0, canvasH - gridWinH);
  const gridWinY = gridWinResolved ? gridWinResolved.y : Math.round(gridWinMaxY / 2);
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

  const applyGridTree = (tree: GridNode) => {
    updateRow(activeRow.id, { gridLayout: structuredClone(tree) });
  };

  const handleCanvasRatioChange = (ratio: CanvasRatio) => {
    const patch: Partial<Row> = {
      canvasRatio: ratio,
      canvasWidth: null,
      canvasHeight: null,
    };
    if (effectiveLayout === 'duet') {
      if (ratio === '1:1') {
        patch.duetWindowY = 0;
        patch.duetWindowH = 1080;
      } else if (ratio === '4:5') {
        patch.duetWindowY = 135;
        patch.duetWindowH = 1080;
      } else if (ratio === '9:16') {
        patch.duetWindowY = 360;
        patch.duetWindowH = 1080;
      } else if (ratio === '16:9') {
        patch.duetWindowY = 0;
        patch.duetWindowH = 1080;
      }
    } else if (effectiveLayout === 'grid' && activeRow.gridWindowH != null) {
      if (ratio === '4:5') {
        patch.gridWindowY = 135;
        patch.gridWindowH = 1080;
      } else if (ratio === '9:16') {
        patch.gridWindowY = 360;
        patch.gridWindowH = 1080;
      }
    }
    updateRow(activeRow.id, patch);
  };

  const handleLayoutChange = (targetLayout: TabLayout) => {
    const extraDuet =
      targetLayout === 'duet' && effectiveCanvasRatio === '1:1'
        ? { duetWindowY: 0, duetWindowH: 1080 }
        : {};
    const patch: Partial<Row> = {
      layout: targetLayout,
      ...extraDuet,
      ...(targetLayout === 'grid' ? { gridLayout: structuredClone(effectiveGridTree) } : {}),
      // 从其它排版切到多格：默认铺满全画布（视窗只在「对播加切割线」转换时保留）
      ...(targetLayout === 'grid' && effectiveLayout !== 'grid' ? { gridWindowY: null, gridWindowH: null } : {}),
    };
    updateRow(activeRow.id, {
      ...patch,
      ...(targetLayout === 'grid' && !activeRow.gridLayout
        ? { gridLayout: structuredClone(effectiveGridTree) }
        : {}),
    });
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

  const handleSaveNewGridPreset = async () => {
    const name = await showPrompt({
      title: '存为多格排版预设',
      message: '将当前画布上的切割线比例与多格子排布保存为预设模板：',
      defaultValue: '自定义多格排版',
      placeholder: '请输入预设模板名称...',
      confirmText: '保存预设',
    });
    if (name && name.trim()) {
      saveCustomGridPreset(name.trim(), effectiveGridTree);
      flash(`已保存预设「${name.trim()}」`);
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
    {
      key: 'ratio-all',
      separatorBefore: true,
      label: '当前比例设为整表统一',
      onClick: () => {
        applyCanvasRatioToAllRows(effectiveCanvasRatio);
        flash(`已将 ${effectiveCanvasRatio} 设为整表统一比例`);
      },
    },
    {
      key: 'layout-all',
      label: '布局与取景同步全表',
      onClick: () => {
        applyLayoutToAllRows(effectiveLayout, effectiveGridTree, activeRow);
        flash(`已将布局与取景同步到全部 ${currentTab.rows.length} 行`);
      },
    },
  ];

  const footer = (
    <>
      <span className="ix-footer-note">{flashNote || '改动只作用于当前行'}</span>
      <IxButton
        onClick={() => {
          if (selectedRowIds.length === 0) {
            flash('请先勾选行');
            return;
          }
          batchApplyToSelected(layoutPatch());
          flash(`已同步到 ${selectedRowIds.length} 行`);
        }}
      >
        同步到勾选 ({selectedRowIds.length})
      </IxButton>
      <IxButton
        onClick={() => {
          if (!confirm(`确认将当前排版与画幅参数同步到本表全部 ${currentTab.rows.length} 行？`)) {
            return;
          }
          applyPatchToTabRows(layoutPatch());
          flash(`已同步到全部 ${currentTab.rows.length} 行`);
        }}
      >
        同步到全表
      </IxButton>
      <IxMenu items={footerMenuItems} up={true} />
    </>
  );

  return (
    <IxPanel footer={footer}>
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
              onChange={(v) => updateRow(activeRow.id, { longPosition: v })}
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
          summary={`${duetSplitPercent}% · 高 ${duetWinH}`}
        >
          <IxRow label="左右互换">
            <IxSwitch
              checked={Boolean(activeRow.duetSwapVideos)}
              onChange={(v) => updateRow(activeRow.id, { duetSwapVideos: v })}
            />
          </IxRow>
          <IxRow label="背景来源">
            <IxSelect
              value={duetBgSource}
              options={[
                { value: 'main', label: '跟随主视频（模糊）' },
                { value: 'sub', label: '跟随副视频（模糊）' },
                { value: 'color', label: '纯色背景' },
              ]}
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
          {duetBgSource === 'color' && (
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
          {effectiveCanvasRatio === '1:1' ? (
            <IxNote>1:1 正方形全幅模式：左右视频已自动占满 1080×1080 画布</IxNote>
          ) : (
            <>
              <IxSlider
                label="视窗 Y"
                min={0}
                max={duetWinMaxY}
                step={5}
                unit="px"
                value={duetWinY}
                defaultValue={effectiveCanvasRatio === '4:5' ? 135 : 360}
                onChange={(v) =>
                  updateRow(activeRow.id, {
                    duetWindowY: Math.max(0, Math.min(duetWinMaxY, Math.round(v))),
                  })
                }
              />
              <IxSlider
                label="视窗高度"
                min={200}
                max={canvasH}
                step={10}
                unit="px"
                value={Math.max(200, Math.min(canvasH, duetWinH))}
                defaultValue={1080}
                onChange={(v) => {
                  const val = Math.min(canvasH, Math.max(200, Math.round(v)));
                  const curY = activeRow.duetWindowY ?? 360;
                  const maxY = Math.max(0, canvasH - val);
                  updateRow(activeRow.id, {
                    duetWindowH: val,
                    duetWindowY: Math.min(curY, maxY),
                  });
                }}
              />
            </>
          )}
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
          summary={matchedGridPreset ? matchedGridPreset.name : `${gridCells.length} 格`}
        >
          <IxRow label="预设模板">
            <IxSelect
              value={matchedGridPreset?.id || ''}
              options={[
                ...(matchedGridPreset
                  ? []
                  : [{ value: '', label: `自定义 (${gridCells.length} 格)` }]),
                ...BUILTIN_GRID_PRESETS.map((p) => ({ value: p.id, label: p.name })),
                ...customPresets.map((cp) => ({
                  value: cp.id,
                  label: `[自定义] ${cp.name}`,
                })),
              ]}
              onChange={(id) => {
                const found = allGridPresets.find((p) => p.id === id);
                if (found) {
                  applyGridTree(found.tree);
                  setLastCustomPresetId(found.isBuiltin ? null : found.id);
                  setConfirmDeleteId(null);
                }
              }}
            />
            {isMatchedCustom && matchedGridPreset ? (
              <>
                <IxButton
                  variant="icon"
                  title={`重命名「${matchedGridPreset.name}」`}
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
                      flash(`已删除预设「${matchedGridPreset.name}」`);
                    }}
                  >
                    确认删
                  </IxButton>
                ) : (
                  <IxButton
                    variant="icon"
                    className="is-danger"
                    title={`删除「${matchedGridPreset.name}」`}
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
                  title={!matchedGridPreset ? '保存当前排版为新预设' : '另存为自定义预设'}
                  onClick={handleSaveNewGridPreset}
                >
                  <Save size={13} />
                </IxButton>
                {!matchedGridPreset && lastCustomPreset && (
                  <IxButton
                    variant="icon"
                    title={`覆盖更新「${lastCustomPreset.name}」`}
                    onClick={() => {
                      overwriteCustomGridPreset(lastCustomPreset.id, effectiveGridTree);
                      flash(`已覆盖更新预设「${lastCustomPreset.name}」`);
                    }}
                  >
                    <RefreshCw size={12} />
                  </IxButton>
                )}
              </>
            )}
          </IxRow>

          <IxRow label="翻转">
            <IxButton
              style={{ flex: 1 }}
              onClick={() => applyGridTree(flipGridTreeH(effectiveGridTree))}
            >
              左右翻转
            </IxButton>
            <IxButton
              style={{ flex: 1 }}
              onClick={() => applyGridTree(flipGridTreeV(effectiveGridTree))}
            >
              上下翻转
            </IxButton>
          </IxRow>

          <IxRow label="视窗模式">
            <IxSwitch
              checked={gridWinActive}
              onChange={(v) => {
                if (v) {
                  const h = Math.min(canvasH - 2, canvasW);
                  updateRow(activeRow.id, {
                    gridWindowH: h,
                    gridWindowY: Math.max(0, Math.round((canvasH - h) / 2)),
                  });
                } else {
                  updateRow(activeRow.id, { gridWindowY: null, gridWindowH: null });
                }
              }}
            />
          </IxRow>
          {gridWinActive ? (
            <>
              <IxSlider
                label="视窗 Y"
                min={0}
                max={gridWinMaxY}
                step={5}
                unit="px"
                value={gridWinY}
                defaultValue={Math.round(gridWinMaxY / 2)}
                onChange={(v) =>
                  updateRow(activeRow.id, {
                    gridWindowY: Math.max(0, Math.min(gridWinMaxY, Math.round(v))),
                    gridWindowH: gridWinH,
                  })
                }
              />
              <IxSlider
                label="视窗高度"
                min={200}
                max={canvasH - 2}
                step={10}
                unit="px"
                value={Math.max(200, Math.min(canvasH - 2, gridWinH))}
                defaultValue={Math.min(canvasH - 2, canvasW)}
                onChange={(v) => {
                  const val = Math.min(canvasH - 2, Math.max(200, Math.round(v)));
                  updateRow(activeRow.id, {
                    gridWindowH: val,
                    gridWindowY: Math.min(gridWinY, Math.max(0, canvasH - val)),
                  });
                }}
              />
              <IxRow label="快捷位置">
                {[
                  {
                    label: '居中',
                    onClick: () =>
                      updateRow(activeRow.id, {
                        gridWindowY: Math.max(0, Math.round((canvasH - gridWinH) / 2)),
                        gridWindowH: gridWinH,
                      }),
                  },
                  {
                    label: '留顶',
                    onClick: () => {
                      const h = Math.min(canvasH - 2, canvasH <= 1400 ? 880 : 1080);
                      updateRow(activeRow.id, {
                        gridWindowY: Math.min(Math.max(0, canvasH - h), canvasH <= 1400 ? 220 : 520),
                        gridWindowH: h,
                      });
                    },
                  },
                  {
                    label: '留底',
                    onClick: () => {
                      const h = Math.min(canvasH - 2, canvasH <= 1400 ? 880 : 1080);
                      updateRow(activeRow.id, {
                        gridWindowY: Math.min(Math.max(0, canvasH - h), canvasH <= 1400 ? 40 : 180),
                        gridWindowH: h,
                      });
                    },
                  },
                  {
                    label: '铺满',
                    onClick: () =>
                      updateRow(activeRow.id, { gridWindowY: null, gridWindowH: null }),
                  },
                ].map((btn) => (
                  <IxButton key={btn.label} style={{ flex: 1 }} onClick={btn.onClick}>
                    {btn.label}
                  </IxButton>
                ))}
              </IxRow>
              <IxRow label="视窗背景">
                <IxSelect
                  value={activeRow.duetBgSource === 'color' ? 'color' : 'main'}
                  options={[
                    { value: 'main', label: '主视频（模糊）' },
                    { value: 'color', label: '纯色背景' },
                  ]}
                  onChange={(v) =>
                    updateRow(
                      activeRow.id,
                      v === 'color'
                        ? { duetBgSource: 'color', duetBgColor: activeRow.duetBgColor || '#000000' }
                        : { duetBgSource: 'main' }
                    )
                  }
                />
              </IxRow>
              {activeRow.duetBgSource === 'color' && (
                <IxRow label="背景颜色">
                  <IxColor
                    value={activeRow.duetBgColor || '#000000'}
                    onChange={(c) => updateRow(activeRow.id, { duetBgColor: c })}
                  />
                </IxRow>
              )}
            </>
          ) : (
            <IxNote>多格铺满整张画布；开启视窗模式后多格只占中间一段（与对播视窗一致），上下为背景</IxNote>
          )}

          <IxSubLabel>副视频槽位</IxSubLabel>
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
    </IxPanel>
  );
};
