import React, { useState, useMemo, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { parseTSV } from '../../../shared/tsv.js';
import { isBuiltinPreset } from '../../../shared/defaults.js';
import { BUILTIN_GRID_PRESETS, buildRowPatchFromGridPreset } from '../../../shared/layout.js';
import { mergeCustomGridPresets } from '../../../shared/preset-layout-binding.js';
import type { Row, TabLayout } from '../../../shared/types.js';
import { downloadJsonFile } from '../../utils/download.js';
import { collectTabMediaLayers } from '../../../shared/row-layers.js';
import type { ExportNameSource } from '../../../shared/naming.js';
import { EXPORT_NAME_SOURCE_OPTIONS } from '../ExportNamingControl.js';
import {
  exportNamingConfigToServerPatch,
  loadExportNamingConfig,
  persistExportNamingConfig,
} from '../../utils/namingPrefs.js';
import {
  ChevronUp,
  ChevronDown,
  Plus,
  Trash2,
  Save,
  FolderOpen,
  Search,
  SlidersHorizontal,
  Settings2,
  ClipboardPaste,
  Layers,
  Sparkles,
  Music,
  Clock,
  ArrowUpDown,
  Check,
  X,
  Palette,
  RefreshCw,
} from 'lucide-react';

export const ActionPanel: React.FC = () => {
  const {
    isActionPanelCollapsed,
    toggleActionPanel,
    addRow,
    deleteRows,
    selectedRowIds,
    selectAllRows,
    invertSelection,
    fillDownSelected,
    batchApplyToSelected,
    applyColumnValues,
    openDialog,
    closeDialog,
    openMultiPaste,
    project,
    activeTabId,
    activeRowId,
    batchReplaceOverlayMedia,
    presets,
    customGridPresets,
    settings,
    saveProjectNow,
  } = useStore(
    useShallow((s) => ({
      isActionPanelCollapsed: s.isActionPanelCollapsed,
      toggleActionPanel: s.toggleActionPanel,
      addRow: s.addRow,
      deleteRows: s.deleteRows,
      selectedRowIds: s.selectedRowIds,
      selectAllRows: s.selectAllRows,
      invertSelection: s.invertSelection,
      fillDownSelected: s.fillDownSelected,
      batchApplyToSelected: s.batchApplyToSelected,
      applyColumnValues: s.applyColumnValues,
      openDialog: s.openDialog,
      closeDialog: s.closeDialog,
      openMultiPaste: s.openMultiPaste,
      project: s.project,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      batchReplaceOverlayMedia: s.batchReplaceOverlayMedia,
      presets: s.presets,
      customGridPresets: s.customGridPresets,
      settings: s.settings,
      saveProjectNow: s.saveProjectNow,
    }))
  );

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const defaults = project.defaults;
  const mergedCustomGridPresets = useMemo(
    () => mergeCustomGridPresets(customGridPresets, project.customGridPresets),
    [customGridPresets, project.customGridPresets]
  );

  const [exportNameSource, setExportNameSource] = useState<ExportNameSource>(
    () => loadExportNamingConfig(settings || undefined).nameSource
  );
  useEffect(() => {
    const sync = () => {
      setExportNameSource(loadExportNamingConfig(useStore.getState().settings || undefined).nameSource);
    };
    sync();
    window.addEventListener('split-studio-settings-changed', sync);
    return () => window.removeEventListener('split-studio-settings-changed', sync);
  }, [settings?.exportNameSource]);

  const handleQuickChangeExportSource = (nextSource: ExportNameSource) => {
    setExportNameSource(nextSource);
    persistExportNamingConfig({ nameSource: nextSource });
    api
      .saveSettings(exportNamingConfigToServerPatch({ nameSource: nextSource }))
      .then((updated) => useStore.setState({ settings: updated }))
      .catch(() => {});
  };

  const activeTabRandomCount = useMemo(() => {
    if (!currentTab) return 0;
    const poolFiles = new Set<string>();
    if (currentTab.randomAssignConfig?.subVideoFiles) {
      currentTab.randomAssignConfig.subVideoFiles.forEach((f) => f && poolFiles.add(f));
    }
    if (currentTab.randomAssignConfig?.slotFiles) {
      Object.values(currentTab.randomAssignConfig.slotFiles).forEach((l) => l?.forEach((f) => f && poolFiles.add(f)));
    }
    if (currentTab.mediaPools) {
      Object.values(currentTab.mediaPools).forEach((p) => p?.files?.forEach((f) => f && poolFiles.add(f)));
    }
    return poolFiles.size;
  }, [currentTab?.randomAssignConfig, currentTab?.mediaPools]);

  // 批量参数输入状态
  const [batchDuration, setBatchDuration] = useState<string>('');
  const [batchPresetId, setBatchPresetId] = useState<string>('');
  const [batchSplitY, setBatchSplitY] = useState<string>('');
  const [batchLongPos, setBatchLongPos] = useState<string>('');
  const [batchLongFocusY, setBatchLongFocusY] = useState<string>('');
  const [batchShortFocusY, setBatchShortFocusY] = useState<string>('');
  const [batchLongZoom, setBatchLongZoom] = useState<string>('');
  const [batchLongVolume, setBatchLongVolume] = useState<string>('');
  const [batchBgmPath, setBatchBgmPath] = useState<string>('');
  const [batchBgmVolume, setBatchBgmVolume] = useState<string>('');
  const [batchLayout, setBatchLayout] = useState<string>('');
  const [batchRatio, setBatchRatio] = useState<string>('');
  const [projectSaveTip, setProjectSaveTip] = useState(false);
  const [overlayMediaPickerOpen, setOverlayMediaPickerOpen] = useState(false);
  const [selectedOverlayMediaIdx, setSelectedOverlayMediaIdx] = useState(0);
  const [overlayReplaceTip, setOverlayReplaceTip] = useState('');

  const tabMediaLayers = collectTabMediaLayers(
    currentTab?.rows || [],
    presets,
    defaults.presetId,
    activeRowId
  );

  const handleBatchReplaceTabOverlay = async (layerIdx = 0) => {
    const targetLayer = tabMediaLayers[layerIdx] || tabMediaLayers[0];
    if (!targetLayer) {
      alert('当前批量表格尚未添加覆层媒体素材。\n请先在主界面右侧「图层」页点击「＋ 图片」添加号码图/贴片并调好大小位置，之后即可在此一键整表批量替换！');
      return;
    }
    const scope: 'all' | 'selected' = selectedRowIds.length > 0 ? 'selected' : 'all';
    const files = await api.pickFiles({
      kind: 'media',
      multiple: true,
      title:
        scope === 'selected'
          ? `选择新覆层媒体替换勾选的 ${selectedRowIds.length} 行（单选统换 / 多选轮换，保持原尺寸位置）`
          : `选择新覆层媒体替换当前表格全部 ${currentTab?.rows.length || 0} 行（单选统换 / 多选轮换，保持原尺寸位置）`,
    });
    if (!files || files.length === 0) return;
    const count = await batchReplaceOverlayMedia({
      templateLayer: targetLayer,
      newFiles: files,
      scope,
    });
    if (count > 0) {
      setOverlayReplaceTip(files.length > 1 ? `已轮换 ${count} 行 ✔` : `已换 ${count} 行 ✔`);
      setOverlayMediaPickerOpen(false);
      setTimeout(() => setOverlayReplaceTip(''), 2500);
    }
  };

  // 立即保存工程并给出即时反馈
  const handleQuickSave = async () => {
    await saveProjectNow();
    setProjectSaveTip(true);
    setTimeout(() => setProjectSaveTip(false), 2000);
  };

  // 快速导出当前工程为本地 .json 配置文件
  const handleQuickExportJson = () => {
    const safeName = (project.name || 'SplitStudio工程').replace(/[\\/:*?"<>|]/g, '_');
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    downloadJsonFile(`${safeName}_${dateStr}.json`, project);
  };

  // 剪贴板快速粘贴单列/多列
  const handleClipboardPaste = async (targetCol?: string) => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        alert('剪贴板为空！');
        return;
      }
      const tsvRows = parseTSV(text);
      if (tsvRows.length === 0) return;

      if (tsvRows[0].length > 1) {
        openMultiPaste(tsvRows);
        return;
      }

      const col = targetCol || 'longVideo';
      const singleList = tsvRows.map((r) => r[0]?.trim()).filter(Boolean);
      const res = applyColumnValues(col, singleList, {
        mode: selectedRowIds.length > 0 ? 'overwrite' : 'fillEmpty',
      });
      if (res.ignored > 0) {
        alert(`已填入 ${res.filled} 行，有 ${res.ignored} 个项目因选中行数不足被忽略。`);
      }
    } catch (err) {
      alert(`无法读取系统剪贴板: ${(err as Error).message}`);
    }
  };

  // 批量应用检验
  const ensureSelection = (): boolean => {
    if (selectedRowIds.length === 0) {
      if (currentTab.rows.length === 0) return false;
      return confirm(`当前未勾选任何行，确定将此设置应用到本批次全部 ${currentTab.rows.length} 行吗？`);
    }
    return true;
  };

  // 1. 应用基础设置
  const handleApplyBase = () => {
    if (!ensureSelection()) return;
    const patch: any = {};
    if (batchDuration.trim() !== '') {
      patch.duration = Math.max(1, Number(batchDuration));
    }
    if (batchPresetId) {
      patch.presetId = batchPresetId;
    }
    if (Object.keys(patch).length > 0) {
      batchApplyToSelected(patch);
      alert('已批量应用基础设置！');
    }
  };

  // 2. 应用分屏与取景
  const handleApplySplitAndFraming = () => {
    if (!ensureSelection()) return;
    const patch: any = {};
    if (batchSplitY.trim() !== '') {
      patch.splitY = Math.max(0.2, Math.min(0.8, Number(batchSplitY) / 100));
    }
    if (batchLongPos) {
      patch.longPosition = batchLongPos;
    }
    const framingPatch: any = {};
    if (batchLongFocusY.trim() !== '') {
      framingPatch.focusY = Math.max(0, Math.min(100, Number(batchLongFocusY)));
    }
    if (batchLongZoom.trim() !== '') {
      framingPatch.zoom = Math.max(1, Number(batchLongZoom));
    }
    if (Object.keys(framingPatch).length > 0) {
      patch.longFraming = framingPatch;
    }
    if (batchShortFocusY.trim() !== '') {
      patch.shortFraming = { focusY: Math.max(0, Math.min(100, Number(batchShortFocusY))) };
    }
    if (batchLongVolume.trim() !== '') {
      patch.longVolume = Math.max(0, Number(batchLongVolume) / 100);
    }

    if (Object.keys(patch).length > 0) {
      batchApplyToSelected(patch);
      alert('已批量应用分屏与取景参数！');
    }
  };

  // 3. 应用配乐设置
  const handleApplyBgm = () => {
    if (!ensureSelection()) return;
    const patch: any = {};
    if (batchBgmPath.trim() !== '') {
      patch.bgm = batchBgmPath.trim();
    }
    if (batchBgmVolume.trim() !== '') {
      patch.bgmVolume = Math.max(0, Number(batchBgmVolume) / 100);
    }
    if (Object.keys(patch).length > 0) {
      batchApplyToSelected(patch);
      alert('已批量应用配乐设置！');
    }
  };

  // 4. 批量设置前置开场与后置收尾三态 (全屏 / 原位 / 跳过)
  const handleBatchSetIntroState = (state: 'fullscreen' | 'slot' | 'off') => {
    if (!ensureSelection()) return;
    if (state === 'off') {
      batchApplyToSelected({ enableIntro: false });
    } else {
      batchApplyToSelected({ enableIntro: true, enableIntroOutro: true, introStage: state } as any);
    }
  };

  const handleBatchSetOutroState = (state: 'fullscreen' | 'slot' | 'off') => {
    if (!ensureSelection()) return;
    if (state === 'off') {
      batchApplyToSelected({ enableOutro: false });
    } else {
      batchApplyToSelected({ enableOutro: true, enableIntroOutro: true, outroStage: state } as any);
    }
  };

  const handlePickBatchBgm = async () => {
    try {
      const paths = await api.pickFiles({ kind: 'audio', multiple: false, title: '选择批量配乐音频文件' });
      if (paths[0]) {
        setBatchBgmPath(paths[0]);
      }
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div
      style={{
        background: '#101026',
        borderBottom: '1px solid #1a1a3a',
        display: 'flex',
        flexDirection: 'column',
        userSelect: 'none',
        flexShrink: 0,
      }}
    >
      {/* 折叠切换栏 */}
      <div
        style={{
          height: 28,
          background: '#0d0d20',
          borderBottom: '1px solid #1a1a3a',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 12px',
          fontSize: 11,
          color: '#8b8bb0',
        }}
      >
        <span style={{ fontWeight: 600 }}>🎛️ 任务批量配置中心</span>
        <button
          onClick={toggleActionPanel}
          className="ghost"
          style={{ height: 20, padding: '0 6px', fontSize: 11, color: '#4c9eff', display: 'flex', alignItems: 'center', gap: 4 }}
        >
          {isActionPanelCollapsed ? (
            <>
              <ChevronDown size={13} />
              <span>展开操作面板</span>
            </>
          ) : (
            <>
              <ChevronUp size={13} />
              <span>收起操作面板</span>
            </>
          )}
        </button>
      </div>

      {/* 操作面板展开主体 (完全对齐 VideoKit 截图) */}
      {!isActionPanelCollapsed && (
        <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto' }}>
          {/* SECTION 1: 工程与数据 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 11 }}>
            <span style={{ color: '#8888b0', fontWeight: 600, width: 68 }}>工程与数据:</span>

            {/* 添加行 (VideoKit 绿色) */}
            <button
              onClick={() => addRow(true)}
              style={{
                height: 24,
                padding: '0 10px',
                borderRadius: 4,
                background: 'rgba(40, 80, 40, 0.65)',
                border: '1px solid rgba(80, 180, 80, 0.35)',
                color: '#a0e0b0',
                fontSize: 11,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title="新增行（继承当前行的模板和取景设置）"
            >
              <Plus size={12} />
              <span>添加行</span>
            </button>

            {/* 清空行 (VideoKit 红色) */}
            <button
              onClick={() => {
                if (confirm('确定清空当前批次的所有行吗？')) {
                  deleteRows(currentTab.rows.map((r) => r.id));
                }
              }}
              style={{
                height: 24,
                padding: '0 10px',
                borderRadius: 4,
                background: 'rgba(120, 40, 40, 0.65)',
                border: '1px solid rgba(220, 80, 80, 0.35)',
                color: '#f48484',
                fontSize: 11,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              <Trash2 size={12} />
              <span>清空</span>
            </button>

            <span style={{ color: '#333355' }}>|</span>

            {/* 保存工程 (带即时绿色高亮反馈) */}
            <button
              onClick={handleQuickSave}
              className="ghost"
              style={{
                height: 24,
                padding: '0 8px',
                fontSize: 11,
                color: projectSaveTip ? '#10b981' : '#ccc',
                background: projectSaveTip ? 'rgba(16, 185, 129, 0.22)' : 'rgba(255,255,255,0.05)',
                border: projectSaveTip ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.1)',
                fontWeight: projectSaveTip ? 700 : 500,
                transition: 'all 0.15s ease',
              }}
              title="保存当前修改到本地系统数据库"
            >
              <Save size={12} color={projectSaveTip ? '#10b981' : '#10b981'} />
              <span>{projectSaveTip ? '已保存✔' : '保存工程'}</span>
            </button>

            {/* 导出配置 .json */}
            <button
              onClick={handleQuickExportJson}
              className="ghost"
              style={{
                height: 24,
                padding: '0 8px',
                fontSize: 11,
                color: '#38bdf8',
                background: 'rgba(56, 189, 248, 0.08)',
                border: '1px solid rgba(56, 189, 248, 0.25)',
              }}
              title="一键将当前工程导出下载为本地 .json 配置文件"
            >
              <span>⬇️ 导出配置</span>
            </button>

            {/* 加载工程 */}
            <button
              onClick={() => openDialog('projectManager')}
              className="ghost"
              style={{ height: 24, padding: '0 8px', fontSize: 11, color: '#ccc', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
              title="管理工程列表，或从本地导入 .json 配置文件"
            >
              <FolderOpen size={12} />
              <span>加载工程</span>
            </button>

            <span style={{ color: '#333355' }}>|</span>

            {/* 列设置 */}
            <button
              onClick={() => openDialog('columnSettings')}
              style={{
                height: 24,
                padding: '0 8px',
                borderRadius: 4,
                background: 'rgba(60, 60, 120, 0.5)',
                border: '1px solid rgba(100, 100, 200, 0.3)',
                color: '#a0a0e0',
                fontSize: 11,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              <SlidersHorizontal size={12} />
              <span>列设置</span>
            </button>

            {/* 全局设置（下载路径 / 默认线程 / 静默或全速） */}
            <button
              onClick={() => openDialog('settings')}
              style={{
                height: 24,
                padding: '0 8px',
                borderRadius: 4,
                background: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.38)',
                color: '#38bdf8',
                fontSize: 11,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title="打开全局默认设置（成片下载路径、默认线程数、静默/全速模式、编码器配置）"
            >
              <Settings2 size={12} />
              <span>⚙️ 全局设置</span>
            </button>

            {/* 关闭界面 */}
            <button
              onClick={() => closeDialog('batchTable')}
              className="ghost"
              style={{ height: 24, padding: '0 8px', fontSize: 11, color: '#aaa' }}
            >
              <span>关闭界面</span>
            </button>
          </div>

          {/* SECTION 2: 数据录入 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 11 }}>
            <span style={{ color: '#8888b0', fontWeight: 600, width: 68 }}>数据录入:</span>

            {/* 素材使用设置 */}
            <button
              onClick={() => openDialog('cycleAssign')}
              style={{
                height: 24,
                padding: '0 8px',
                borderRadius: 4,
                background: 'rgba(124, 92, 255, 0.15)',
                border: '1px solid rgba(124, 92, 255, 0.3)',
                color: '#c4b5fd',
                fontSize: 11,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title="打开素材池循环分配设置"
            >
              <Sparkles size={12} />
              <span>素材使用设置</span>
            </button>

            {/* 导出命名规则（与导出面板、全局设置完全同步） */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ color: '#8888aa', fontSize: 11 }}>命名规则:</span>
              <select
                value={exportNameSource}
                onChange={(e) => handleQuickChangeExportSource(e.target.value as ExportNameSource)}
                title="快速切换导出命名规则（与全局设置及渲染面板实时同步；如需配自定义模板或排期，请点右上角全局设置）"
                style={{
                  height: 24,
                  fontSize: 11,
                  background: 'rgba(0,0,0,0.35)',
                  border: '1px solid rgba(56, 189, 248, 0.28)',
                  color: '#e0f2fe',
                  padding: '0 6px',
                  borderRadius: 4,
                }}
              >
                {EXPORT_NAME_SOURCE_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key} style={{ background: '#121226', color: '#e2e8f0' }}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <span style={{ color: '#333355' }}>|</span>

            {/* 粘贴文案系列按钮 */}
            <button
              onClick={() => handleClipboardPaste('texts.title')}
              className="ghost"
              style={{ height: 24, padding: '0 8px', fontSize: 11, color: '#ccc', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
              title="从剪贴板按行贴入标题文案"
            >
              <ClipboardPaste size={12} />
              <span>粘贴标题文案</span>
            </button>

            <button
              onClick={() => handleClipboardPaste('texts.body')}
              className="ghost"
              style={{ height: 24, padding: '0 8px', fontSize: 11, color: '#ccc', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
              title="从剪贴板按行贴入内容文案"
            >
              <span>粘贴内容文案</span>
            </button>

            {/* 🔍 全局查找与替换 */}
            <button
              onClick={() => openDialog('findReplace')}
              className="ghost"
              style={{
                height: 24,
                padding: '0 8px',
                fontSize: 11,
                color: '#38bdf8',
                background: 'rgba(56, 189, 248, 0.12)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                fontWeight: 600,
              }}
              title="全局搜索与批量替换 (快捷键 Ctrl+H，支持定向替换多人物手机号与文案)"
            >
              <Search size={12} />
              <span>查找替换 (Ctrl+H)</span>
            </button>

            {/* 导入素材组 */}
            <button
              onClick={() => openDialog('autoMatch')}
              className="ghost"
              style={{ height: 24, padding: '0 8px', fontSize: 11, color: '#fbbf24', background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.3)' }}
              title="自动根据文件名配对视频/音频/字幕"
            >
              <span>📁 导入素材组</span>
            </button>

            {/* 🖼️ 批量换当前表覆层媒体（如号码图），保持原尺寸位置与出现时间 */}
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                onClick={() => {
                  if (tabMediaLayers.length <= 1) {
                    handleBatchReplaceTabOverlay(0);
                  } else {
                    setOverlayMediaPickerOpen((v) => !v);
                  }
                }}
                className="ghost"
                style={{
                  height: 24,
                  padding: '0 8px',
                  fontSize: 11,
                  fontWeight: 600,
                  color: overlayReplaceTip ? '#6ee7b7' : '#ddd6fe',
                  background: overlayReplaceTip
                    ? 'rgba(16, 185, 129, 0.18)'
                    : 'rgba(139, 92, 246, 0.16)',
                  border: overlayReplaceTip
                    ? '1px solid rgba(52, 211, 153, 0.45)'
                    : '1px solid rgba(167, 139, 250, 0.4)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
                title="在当前批量表格内批量替换已配置的覆层媒体（如电话号码图片），单选 1 张统换全表/勾选行，多选多张按行轮换，100% 保持原尺寸、位置与起止时间"
              >
                <RefreshCw size={11} />
                <span>
                  {overlayReplaceTip ||
                    `换覆层媒体${selectedRowIds.length > 0 ? ` (${selectedRowIds.length}行)` : ''}`}
                </span>
              </button>

              {overlayMediaPickerOpen && tabMediaLayers.length > 1 && (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '2px 6px',
                    background: '#161836',
                    border: '1px solid rgba(167, 139, 250, 0.45)',
                    borderRadius: 4,
                  }}
                >
                  <select
                    value={selectedOverlayMediaIdx}
                    onChange={(e) => setSelectedOverlayMediaIdx(Number(e.target.value))}
                    style={{
                      height: 20,
                      fontSize: 10.5,
                      background: '#0f1126',
                      border: '1px solid rgba(255,255,255,0.14)',
                      color: '#e2e8f0',
                      borderRadius: 3,
                      padding: '0 4px',
                    }}
                  >
                    {tabMediaLayers.map((ml, idx) => (
                      <option key={`${ml.id}-${idx}`} value={idx}>
                        {ml.name || ml.src.split(/[\\/]/).pop() || `媒体#${idx + 1}`} ({Math.round(ml.w)}×{Math.round(ml.h)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleBatchReplaceTabOverlay(selectedOverlayMediaIdx)}
                    className="ghost"
                    style={{
                      height: 20,
                      padding: '0 6px',
                      fontSize: 10,
                      fontWeight: 600,
                      color: '#ede9fe',
                      background: 'rgba(139, 92, 246, 0.28)',
                      border: '1px solid rgba(167, 139, 250, 0.5)',
                      borderRadius: 3,
                    }}
                  >
                    选择新素材…
                  </button>
                </div>
              )}
            </div>

            {/* 大量制作 */}
            <button
              onClick={() => openDialog('bulkCreate')}
              className="ghost"
              style={{ height: 24, padding: '0 8px', fontSize: 11, color: '#c084fc', background: 'rgba(168, 85, 247, 0.12)', border: '1px solid rgba(168, 85, 247, 0.3)' }}
              title="类似 Canva 大量制作：表格数据 × 模板 = 批量成片"
            >
              <Sparkles size={12} />
              <span>🧩 大量制作</span>
            </button>
          </div>

          {/* SECTION 3: 批量参数总设置 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 11 }}>
            <span style={{ color: '#8888b0', fontWeight: 600, width: 68 }}>批量参数:</span>

            {/* 1. 基础时长 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,0.2)', padding: '2px 6px', borderRadius: 4 }}>
              <span style={{ color: '#aaa' }}>时长(s):</span>
              <input
                type="number"
                value={batchDuration}
                onChange={(e) => setBatchDuration(e.target.value)}
                placeholder="自动"
                style={{ width: 44, height: 20, fontSize: 11, background: '#18182e', border: '1px solid #333', color: '#fff', padding: '0 4px', textAlign: 'center' }}
              />
              <button
                onClick={handleApplyBase}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)' }}
              >
                应用基础
              </button>
            </div>

            {/* 2. 分屏中缝与上下取景 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,0.2)', padding: '2px 6px', borderRadius: 4 }}>
              <span style={{ color: '#aaa' }}>分屏:</span>
              <input
                type="number"
                value={batchSplitY}
                onChange={(e) => setBatchSplitY(e.target.value)}
                placeholder="50"
                style={{ width: 36, height: 20, fontSize: 11, background: '#18182e', border: '1px solid #333', color: '#fff', padding: '0 4px', textAlign: 'center' }}
                title="分界线高度百分比 (默认 50%)"
              />
              <span style={{ color: '#aaa' }}>% 1号取景Y:</span>
              <input
                type="number"
                value={batchLongFocusY}
                onChange={(e) => setBatchLongFocusY(e.target.value)}
                placeholder="30"
                style={{ width: 36, height: 20, fontSize: 11, background: '#18182e', border: '1px solid #333', color: '#fff', padding: '0 4px', textAlign: 'center' }}
                title="1号主视频取景重心 Y 轴 (0~100%)"
              />
              <span style={{ color: '#aaa' }}>% 2号取景Y:</span>
              <input
                type="number"
                value={batchShortFocusY}
                onChange={(e) => setBatchShortFocusY(e.target.value)}
                placeholder="50"
                style={{ width: 36, height: 20, fontSize: 11, background: '#18182e', border: '1px solid #333', color: '#fff', padding: '0 4px', textAlign: 'center' }}
                title="2号副视频取景重心 Y 轴 (0~100%)"
              />
              <span style={{ color: '#aaa' }}>%</span>
              <button
                onClick={handleApplySplitAndFraming}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)' }}
              >
                应用分屏
              </button>
              <button
                onClick={() => {
                  batchApplyToSelected({
                    shortFraming: { focusX: 50, focusY: 50, zoom: 1.0 },
                  });
                  alert('已将选中行(或全部行) 2号副视频取景设为：16:9横屏居中撑满（Y轴填满，两侧居中裁剪）！');
                }}
                className="ghost"
                style={{
                  height: 20,
                  padding: '0 6px',
                  fontSize: 10,
                  color: '#38bdf8',
                  background: 'rgba(56, 189, 248, 0.15)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                }}
                title="一键将 2号副视频设为 Y 轴撑满高度，左右两侧居中裁剪"
              >
                📱 2号16:9撑满
              </button>
            </div>

            {/* 3. 配乐设置 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,0.2)', padding: '2px 6px', borderRadius: 4 }}>
              <button
                onClick={handlePickBatchBgm}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#38bdf8', background: 'rgba(56,189,248,0.1)', border: '1px solid rgba(56,189,248,0.3)', maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {batchBgmPath ? batchBgmPath.split(/[\\/]/).pop() : '选择配乐'}
              </button>
              <span style={{ color: '#aaa' }}>音量:</span>
              <input
                type="number"
                value={batchBgmVolume}
                onChange={(e) => setBatchBgmVolume(e.target.value)}
                placeholder="30"
                style={{ width: 36, height: 20, fontSize: 11, background: '#18182e', border: '1px solid #333', color: '#fff', padding: '0 4px', textAlign: 'center' }}
              />
              <span style={{ color: '#aaa' }}>%</span>
              <button
                onClick={handleApplyBgm}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)' }}
              >
                应用配乐
              </button>
            </div>

            {/* 4. 开场与收尾三态快捷批量 (全屏 / 原位 / 跳过) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,0.2)', padding: '2px 6px', borderRadius: 4 }}>
              <span style={{ color: '#aaa' }}>开场:</span>
              <button
                onClick={() => handleBatchSetIntroState('fullscreen')}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#fbbf24', background: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.3)' }}
                title="将勾选行(或全部行)的前置开场统一设为启用并【全屏播放】"
              >
                📺全屏
              </button>
              <button
                onClick={() => handleBatchSetIntroState('slot')}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#38bdf8', background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.3)' }}
                title="将勾选行(或全部行)的前置开场统一设为启用并【原位播放】"
              >
                🪟原位
              </button>
              <button
                onClick={() => handleBatchSetIntroState('off')}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#94a3b8', background: 'rgba(100,116,139,0.15)', border: '1px solid rgba(100,116,139,0.3)' }}
                title="将勾选行(或全部行)的前置开场设为跳过"
              >
                跳过
              </button>

              <span style={{ color: '#aaa', marginLeft: 4 }}>收尾:</span>
              <button
                onClick={() => handleBatchSetOutroState('fullscreen')}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#e879f9', background: 'rgba(232,121,249,0.12)', border: '1px solid rgba(232,121,249,0.3)' }}
                title="将勾选行(或全部行)的后置收尾统一设为启用并【全屏播放】"
              >
                📺全屏
              </button>
              <button
                onClick={() => handleBatchSetOutroState('slot')}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#38bdf8', background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.3)' }}
                title="将勾选行(或全部行)的后置收尾统一设为启用并【原位播放】"
              >
                🪟原位
              </button>
              <button
                onClick={() => handleBatchSetOutroState('off')}
                className="ghost"
                style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#94a3b8', background: 'rgba(100,116,139,0.15)', border: '1px solid rgba(100,116,139,0.3)' }}
                title="将勾选行(或全部行)的后置收尾设为跳过"
              >
                跳过
              </button>
            </div>
          </div>

          {/* SECTION 4: 预设与快速批处理 (VideoKit 快速工具条) */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 11, paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.05)' }}>
            <span style={{ color: '#8888b0', fontWeight: 600, width: 68 }}>批处理:</span>

            <button onClick={() => selectAllRows(true)} className="ghost" style={{ height: 22, padding: '0 6px', fontSize: 10, color: '#38bdf8' }} title="全选 (Ctrl+A)">
              全选
            </button>
            <button
              onClick={invertSelection}
              className="ghost"
              style={{ height: 22, padding: '0 6px', fontSize: 10, color: '#c4b5fd' }}
              title="反选当前勾选状态"
            >
              反选
            </button>
            <button onClick={() => selectAllRows(false)} className="ghost" style={{ height: 22, padding: '0 6px', fontSize: 10, color: '#888' }} title="取消勾选 (Esc)">
              取消
            </button>

            {selectedRowIds.length > 1 && (
              <button
                onClick={fillDownSelected}
                style={{
                  height: 22,
                  padding: '0 8px',
                  borderRadius: 4,
                  background: 'rgba(56, 189, 248, 0.15)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  color: '#38bdf8',
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                title="向下填充：以勾选的第一行为基准，将预设、时长、分屏、取景、音量参数复制覆盖其余勾选行 (Ctrl+D)"
              >
                ⬇️ 向下填充 (Ctrl+D)
              </button>
            )}

            {selectedRowIds.length > 0 && (
              <button
                onClick={() => {
                  if (confirm(`确定删除勾选的 ${selectedRowIds.length} 行吗？`)) {
                    deleteRows(selectedRowIds);
                  }
                }}
                style={{ height: 22, padding: '0 8px', borderRadius: 4, background: 'rgba(220, 38, 38, 0.25)', border: '1px solid rgba(220, 38, 38, 0.4)', color: '#fca5a5', fontSize: 10, cursor: 'pointer' }}
                title="删除选中行 (Delete)"
              >
                删除选中 ({selectedRowIds.length})
              </button>
            )}

            <span style={{ color: '#333355' }}>|</span>

            {/* 覆层预设快速应用 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Palette size={12} color="#f59e0b" />
              <select
                value={batchPresetId}
                onChange={(e) => setBatchPresetId(e.target.value)}
                style={{ height: 22, fontSize: 10, background: '#18182e', border: '1px solid #333', color: '#ccc', borderRadius: 4, padding: '0 4px', maxWidth: 120 }}
              >
                <option value="">-- 覆层预设 --</option>
                {presets.filter((p) => !isBuiltinPreset(p)).length > 0 && (
                  <optgroup label="✨ 个人自定义预设">
                    {presets.filter((p) => !isBuiltinPreset(p)).map((p) => (
                      <option key={p.id} value={p.id}>⭐ {p.name}</option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="🏛️ 官方系统预设">
                  {presets.filter((p) => isBuiltinPreset(p)).map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </optgroup>
              </select>
              <button
                onClick={() => {
                  if (!ensureSelection() || !batchPresetId) return;
                  batchApplyToSelected({ presetId: batchPresetId });
                  alert('已应用覆层预设！');
                }}
                className="ghost"
                style={{ height: 22, padding: '0 6px', fontSize: 10, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)' }}
              >
                应用预设
              </button>
            </div>

            {/* 画面布局快速批量应用 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <select
                value={batchLayout}
                onChange={(e) => setBatchLayout(e.target.value)}
                style={{ height: 22, fontSize: 10, background: '#18182e', border: '1px solid #333', color: '#ccc', borderRadius: 4, padding: '0 4px', maxWidth: 150 }}
              >
                <option value="">-- 画面布局 --</option>
                <option value="__default__">跟随全局默认</option>
                <optgroup label="基础布局">
                  <option value="single">◻ 极简单屏 (不分屏)</option>
                  <option value="split2">📱 上下双分屏</option>
                  <option value="split3">🔱 T型三分屏</option>
                  <option value="duet">👥 左右对播</option>
                  <option value="pip">🖼️ 小窗画中画</option>
                  <option value="grid">✂️ 自由多格</option>
                </optgroup>
                {mergedCustomGridPresets.length > 0 && (
                  <optgroup label="我的自定义布局">
                    {mergedCustomGridPresets.map((gp) => {
                      const tags = [gp.canvasRatio || null, gp.windowEnabled ? '视窗' : null].filter(Boolean);
                      return (
                        <option key={gp.id} value={`customGrid:${gp.id}`}>
                          ⭐ {gp.name}{tags.length > 0 ? ` (${tags.join('·')})` : ''}
                        </option>
                      );
                    })}
                  </optgroup>
                )}
                <optgroup label="内置多格布局">
                  {BUILTIN_GRID_PRESETS.map((gp) => (
                    <option key={gp.id} value={`builtinGrid:${gp.id}`}>
                      ▦ {gp.name}
                    </option>
                  ))}
                </optgroup>
              </select>
              <button
                onClick={() => {
                  if (!ensureSelection() || !batchLayout) return;
                  if (batchLayout === '__default__') {
                    batchApplyToSelected({
                      layout: null,
                      gridLayout: null,
                      gridPresetId: null,
                      gridWindowY: null,
                      gridWindowH: null,
                    });
                    alert(`已批量恢复画面布局为：跟随全局默认（共 ${selectedRowIds.length} 行）！`);
                    return;
                  }
                  if (batchLayout.startsWith('customGrid:') || batchLayout.startsWith('builtinGrid:')) {
                    const gpId = batchLayout.slice(batchLayout.indexOf(':') + 1);
                    const gp = [...mergedCustomGridPresets, ...BUILTIN_GRID_PRESETS].find((p) => p.id === gpId);
                    if (!gp) return;
                    const fallbackRatio = currentTab?.canvasRatio || defaults.canvasRatio || '9:16';
                    const patch = buildRowPatchFromGridPreset(gp, { applyBoundRatio: true, fallbackRatio });
                    batchApplyToSelected(patch);
                    const ratioTip = gp.canvasRatio ? ` · 已同步画幅 ${gp.canvasRatio}` : '';
                    alert(`已批量应用画面布局「${gp.name}」（共 ${selectedRowIds.length} 行${ratioTip}）！`);
                    return;
                  }
                  const target = batchLayout as TabLayout;
                  const patch: Partial<Row> =
                    target === 'grid'
                      ? { layout: 'grid', gridPresetId: null }
                      : { layout: target, gridLayout: null, gridPresetId: null, gridWindowY: null, gridWindowH: null };
                  batchApplyToSelected(patch);
                  const names: Record<TabLayout, string> = {
                    single: '极简单屏',
                    split2: '上下双分屏',
                    split3: 'T型三分屏',
                    duet: '左右对播',
                    pip: '小窗画中画',
                    grid: '自由多格',
                  };
                  alert(`已批量应用画面布局为：${names[target] || target}（共 ${selectedRowIds.length} 行）！`);
                }}
                className="ghost"
                style={{ height: 22, padding: '0 6px', fontSize: 10, background: 'rgba(56, 189, 248, 0.12)', border: '1px solid rgba(56, 189, 248, 0.3)', color: '#38bdf8' }}
              >
                应用布局
              </button>

              {/* 画布比例快速批量应用 */}
              <select
                value={batchRatio}
                onChange={(e) => setBatchRatio(e.target.value)}
                style={{ height: 22, fontSize: 10, background: '#18182e', border: '1px solid #333', color: '#ccc', borderRadius: 4, padding: '0 4px', maxWidth: 110 }}
              >
                <option value="">-- 画布比例 --</option>
                <option value="__default__">跟随表格统一</option>
                <option value="9:16">📱 9:16 竖屏</option>
                <option value="1:1">⬛ 1:1 正方形</option>
                <option value="4:5">🖼️ 4:5 信息流</option>
                <option value="16:9">🖥️ 16:9 横屏</option>
              </select>
              <button
                onClick={() => {
                  if (!ensureSelection() || !batchRatio) return;
                  const target = batchRatio === '__default__' ? null : batchRatio;
                  batchApplyToSelected({ canvasRatio: target as any, canvasWidth: null, canvasHeight: null });
                  const label = batchRatio === '__default__' ? '跟随表格统一' : batchRatio;
                  alert(`已批量应用画布比例为: ${label} (共 ${selectedRowIds.length} 行)！`);
                }}
                className="ghost"
                style={{ height: 22, padding: '0 6px', fontSize: 10, background: 'rgba(56, 189, 248, 0.12)', border: '1px solid rgba(56, 189, 248, 0.3)', color: '#38bdf8' }}
              >
                应用比例
              </button>

              {/* 多预设轮配 / 防雷同分发 */}
              <button
                onClick={() => openDialog('multiPresetAssign')}
                style={{
                  height: 22,
                  padding: '0 8px',
                  borderRadius: 4,
                  background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.22), rgba(168, 85, 247, 0.28))',
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  color: '#fbbf24',
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                }}
                title="🎲 批量混排配片中心：画面布局混排 / 副视频防重填充 / 覆层预设轮配"
              >
                <Sparkles size={11} />
                <span>🎲 混排配片{activeTabRandomCount > 0 ? ` (${activeTabRandomCount})` : ''}</span>
              </button>

              {/* 🎨 预设画廊 */}
              <button
                onClick={() => openDialog('presetGallery')}
                style={{
                  height: 22,
                  padding: '0 8px',
                  borderRadius: 4,
                  background: 'linear-gradient(135deg, rgba(236, 72, 153, 0.25), rgba(139, 92, 246, 0.3))',
                  border: '1px solid rgba(236, 72, 153, 0.5)',
                  color: '#f472b6',
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  whiteSpace: 'nowrap',
                }}
                title="打开预设视觉画廊 (手机微缩模型即刻预览与一键应用)"
              >
                <Palette size={11} />
                <span>🎨 预设画廊</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
