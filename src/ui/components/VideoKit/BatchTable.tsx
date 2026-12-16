import React, { Suspense, lazy, useRef, useMemo, useState, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { Row, TabLayout, CanvasRatio, GridPreset } from '../../../shared/types.js';
import {
  BUILTIN_GRID_PRESETS,
  buildRowPatchFromGridPreset,
  matchGridPresetForRow,
} from '../../../shared/layout.js';
import { mergeCustomGridPresets } from '../../../shared/preset-layout-binding.js';
import { isBuiltinPreset } from '../../../shared/defaults.js';
import { parseTSV } from '../../../shared/tsv.js';
import { parseRangeString } from '../../../shared/range.js';
import { isMediaImage, isRowIntroEnabled, isRowOutroEnabled } from '../../../shared/resolve.js';
import { cleanTitleFromFilename } from '../../../shared/naming.js';
import {
  computeExportPreviewBaseNames,
  loadExportNamingConfig,
  loadImportTitleRule,
} from '../../utils/namingPrefs.js';
import { isLooseFilesOnlyPool, resolvePrimaryFolderPath } from '../../../shared/media-pool.js';
const TrimEditorModal = lazy(() => import('../TrimEditor/TrimEditorModal.js').then((m) => ({ default: m.TrimEditorModal })));
import {
  GripVertical,
  CheckSquare,
  Square,
  Eye,
  Copy,
  Trash2,
  ClipboardCopy,
  Files,
  FolderInput,
  Eraser,
  FileUp,
  X,
  Play,
  Film,
  Maximize2,
  Scissors,
  RefreshCw,
  Shuffle,
} from 'lucide-react';

const basename = (p: string) => p.split(/[\\/]/).pop() || p;

/** 列定义 */
interface ColumnDef {
  key: string;
  label: string;
  group: 'base' | 'video' | 'cv' | 'ovl' | 'audio';
  width: number;
}

const COLUMN_EXTS: Record<string, string[]> = {
  longVideo: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortIntro: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortOutro: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoopRight: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop3: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop4: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop5: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop6: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop7: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop8: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop9: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  bgm: ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg'],
  cover: ['.jpg', '.jpeg', '.png', '.webp', '.mp4'],
};

const UNIFIED_COLUMNS: ColumnDef[] = [
  { key: 'exportName', label: '导出命名', group: 'base', width: 140 },
  { key: 'layout', label: '画面布局', group: 'base', width: 115 },
  { key: 'canvasRatio', label: '画幅比例', group: 'base', width: 115 },
  { key: 'presetId', label: '预设样式', group: 'base', width: 120 },
  { key: 'duration', label: '时长(s)', group: 'base', width: 108 },

  { key: 'longVideo', label: '🎬 1号主视频', group: 'video', width: 240 },
  { key: 'longFraming', label: '1号取景 (Y/X/Z)', group: 'video', width: 145 },
  { key: 'longVolume', label: '1号音量', group: 'video', width: 108 },

  { key: 'shortLoop', label: '🔁 2号副视频', group: 'cv', width: 230 },
  { key: 'shortFraming', label: '2号取景 (Y/X/Z)', group: 'cv', width: 145 },
  { key: 'shortVolume', label: '2号音量', group: 'cv', width: 108 },
  { key: 'shortIntro', label: '⏳ 2号前置开场 (可选)', group: 'cv', width: 235 },
  { key: 'shortOutro', label: '🏁 2号后置收尾 (可选)', group: 'cv', width: 235 },

  { key: 'shortLoopRight', label: '🎬 3号副视频', group: 'cv', width: 230 },
  { key: 'shortRightFraming', label: '3号取景 (Y/X/Z)', group: 'cv', width: 145 },
  { key: 'shortRightVolume', label: '3号音量', group: 'cv', width: 108 },

  { key: 'shortLoop3', label: '🎬 4号副视频', group: 'cv', width: 215 },
  { key: 'short3Framing', label: '4号取景 (Y/X/Z)', group: 'cv', width: 140 },
  { key: 'short3Volume', label: '4号音量', group: 'cv', width: 105 },

  { key: 'shortLoop4', label: '🎬 5号副视频', group: 'cv', width: 215 },
  { key: 'short4Framing', label: '5号取景 (Y/X/Z)', group: 'cv', width: 140 },
  { key: 'short4Volume', label: '5号音量', group: 'cv', width: 105 },

  { key: 'shortLoop5', label: '🎬 6号副视频', group: 'cv', width: 215 },
  { key: 'short5Framing', label: '6号取景 (Y/X/Z)', group: 'cv', width: 140 },
  { key: 'short5Volume', label: '6号音量', group: 'cv', width: 105 },

  { key: 'shortLoop6', label: '🎬 7号副视频', group: 'cv', width: 215 },
  { key: 'short6Framing', label: '7号取景 (Y/X/Z)', group: 'cv', width: 140 },
  { key: 'short6Volume', label: '7号音量', group: 'cv', width: 105 },

  { key: 'shortLoop7', label: '🎬 8号副视频', group: 'cv', width: 215 },
  { key: 'short7Framing', label: '8号取景 (Y/X/Z)', group: 'cv', width: 140 },
  { key: 'short7Volume', label: '8号音量', group: 'cv', width: 105 },

  { key: 'shortLoop8', label: '🎬 9号副视频', group: 'cv', width: 215 },
  { key: 'short8Framing', label: '9号取景 (Y/X/Z)', group: 'cv', width: 140 },
  { key: 'short8Volume', label: '9号音量', group: 'cv', width: 105 },

  { key: 'shortLoop9', label: '🎬 10号副视频', group: 'cv', width: 215 },
  { key: 'short9Framing', label: '10号取景 (Y/X/Z)', group: 'cv', width: 140 },
  { key: 'short9Volume', label: '10号音量', group: 'cv', width: 105 },

  { key: 'text:title', label: '💬 标题文案 (提取1号)', group: 'ovl', width: 195 },
  { key: 'text:invite', label: '💬 邀请文案', group: 'ovl', width: 195 },

  { key: 'bgm', label: '🎵 BGM 配乐', group: 'audio', width: 185 },
  { key: 'bgmVolume', label: 'BGM音量', group: 'audio', width: 112 },
  { key: 'splitY', label: '分界线%', group: 'video', width: 105 },
  { key: 'longPosition', label: '主副/上下对调', group: 'video', width: 112 },
];

export const VideoKitBatchTable: React.FC = () => {
  const {
    project,
    activeTabId,
    selectedRowIds,
    activeRowId,
    toggleRowSelection,
    selectAllRows,
    setSelectedRows,
    selectRowsByLayout,
    selectRowsByRatio,
    batchApplyToSelected,
    selectRowsByRange,
    invertSelection,
    fillDownSelected,
    setActiveRow,
    updateRow,
    deleteRows,
    duplicateRow,
    reorderRow,
    applyColumnValues,
    setColumnMediaPool,
    setTabRandomAssignConfig,
    reshuffleColumnMedia,
    clearColumn,
    reextractTitlesFromLongVideo,
    fillExportNamesFromRule,
    batchSmartPunctuateTitles,
    openMultiPaste,
    openDialog,
    openMountChoice,
    presets,
    customGridPresets,
    settings,
    probeMap,
    probingPaths,
    probePaths,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      activeTabId: s.activeTabId,
      selectedRowIds: s.selectedRowIds,
      activeRowId: s.activeRowId,
      toggleRowSelection: s.toggleRowSelection,
      selectAllRows: s.selectAllRows,
      setSelectedRows: s.setSelectedRows,
      selectRowsByLayout: s.selectRowsByLayout,
      selectRowsByRatio: s.selectRowsByRatio,
      batchApplyToSelected: s.batchApplyToSelected,
      selectRowsByRange: s.selectRowsByRange,
      invertSelection: s.invertSelection,
      fillDownSelected: s.fillDownSelected,
      setActiveRow: s.setActiveRow,
      updateRow: s.updateRow,
      deleteRows: s.deleteRows,
      duplicateRow: s.duplicateRow,
      reorderRow: s.reorderRow,
      applyColumnValues: s.applyColumnValues,
      setColumnMediaPool: s.setColumnMediaPool,
      setTabRandomAssignConfig: s.setTabRandomAssignConfig,
      reshuffleColumnMedia: s.reshuffleColumnMedia,
      clearColumn: s.clearColumn,
      reextractTitlesFromLongVideo: s.reextractTitlesFromLongVideo,
      fillExportNamesFromRule: s.fillExportNamesFromRule,
      batchSmartPunctuateTitles: s.batchSmartPunctuateTitles,
      openMultiPaste: s.openMultiPaste,
      openDialog: s.openDialog,
      openMountChoice: s.openMountChoice,
      presets: s.presets,
      customGridPresets: s.customGridPresets,
      settings: s.settings,
      probeMap: s.probeMap,
      probingPaths: s.probingPaths,
      probePaths: s.probePaths,
    }))
  );

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rows = currentTab?.rows || [];
  const defaults = project.defaults;
  const colVis = currentTab.columnVisibility || {};
  const mergedCustomGridPresets = useMemo(
    () => mergeCustomGridPresets(customGridPresets, project.customGridPresets),
    [customGridPresets, project.customGridPresets]
  );

  const [namingRev, setNamingRev] = useState(0);
  useEffect(() => {
    const onSettingsChanged = () => setNamingRev((v) => v + 1);
    window.addEventListener('split-studio-settings-changed', onSettingsChanged);
    return () => window.removeEventListener('split-studio-settings-changed', onSettingsChanged);
  }, []);

  const exportPreviewNames = useMemo(() => {
    const cfg = loadExportNamingConfig(settings);
    const importRule = loadImportTitleRule(settings);
    return computeExportPreviewBaseNames(rows, project, presets, currentTab, cfg, importRule);
  }, [rows, project, presets, currentTab, settings, namingRev]);

  // 当前表格已记忆的副视频素材池统计（切换表格完全隔离记忆，支持多槽位与统一池混合，不丢失）
  const { activeSubVideoPool, activePoolCount, activeFolderSummary, hasActivePool } = useMemo(() => {
    const poolFiles = new Set<string>();
    const folders = new Set<string>();

    if (currentTab.randomAssignConfig?.mountedFolders) {
      currentTab.randomAssignConfig.mountedFolders.forEach((f) => {
        if (f.folderPath) folders.add(f.folderPath);
        f.files?.forEach((file) => file && poolFiles.add(file));
      });
    }
    if (currentTab.randomAssignConfig?.subVideoFiles) {
      currentTab.randomAssignConfig.subVideoFiles.forEach((file) => file && poolFiles.add(file));
    }
    if (currentTab.randomAssignConfig?.slotFiles) {
      Object.values(currentTab.randomAssignConfig.slotFiles).forEach((list) => {
        list?.forEach((file) => file && poolFiles.add(file));
      });
    }
    if (currentTab.mediaPools) {
      for (const k of ['shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9'] as const) {
        const mp = currentTab.mediaPools[k];
        if (mp?.folderPath) folders.add(mp.folderPath);
        mp?.files?.forEach((file) => file && poolFiles.add(file));
      }
    }

    const filesArr = Array.from(poolFiles);
    return {
      activeSubVideoPool: filesArr,
      activePoolCount: filesArr.length,
      activeFolderSummary: Array.from(folders).join('; '),
      hasActivePool: filesArr.length > 0,
    };
  }, [currentTab?.randomAssignConfig, currentTab?.mediaPools]);

  const parentRef = useRef<HTMLDivElement>(null);
  const [draggedRowIndex, setDraggedRowIndex] = useState<number | null>(null);
  const [rangeInput, setRangeInput] = useState('');
  const [shuffleFlashText, setShuffleFlashText] = useState<string | null>(null);

  // 收集当前批次所有尚未缓存时长的媒体路径
  const unprobedMediaPaths = useMemo(() => {
    const missing = new Set<string>();
    const cols: Array<keyof Row> = ['longVideo', 'shortIntro', 'shortOutro', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'bgm'];
    for (const r of rows) {
      for (const c of cols) {
        const val = ((r[c] as string) || '').trim();
        if (val) {
          const hasInfo = probeMap[val] || probeMap[val.replace(/\\/g, '/')] || probeMap[val.replace(/\//g, '\\')];
          if (!hasInfo) {
            missing.add(val);
          }
        }
      }
      if (Array.isArray(r.shortExtraClips)) {
        for (const ec of r.shortExtraClips) {
          const val = (ec?.path || '').trim();
          if (val) {
            const hasInfo = probeMap[val] || probeMap[val.replace(/\\/g, '/')] || probeMap[val.replace(/\//g, '\\')];
            if (!hasInfo) {
              missing.add(val);
            }
          }
        }
      }
    }
    return Array.from(missing);
  }, [rows, probeMap]);

  const probingCount = Object.keys(probingPaths).length;

  // 自动后台补测：当导入表格/素材后还有未探明时长的路径（例如文件刚生成完或批量导入），自动后台探测并支持延迟重试
  const retryCountRef = useRef<Record<string, number>>({});
  React.useEffect(() => {
    if (unprobedMediaPaths.length === 0 || probingCount > 0) return;
    const candidates = unprobedMediaPaths.filter((p) => (retryCountRef.current[p] || 0) < 4);
    if (candidates.length === 0) return;

    const isFirstTry = candidates.some((p) => !retryCountRef.current[p]);
    const delayMs = isFirstTry ? 150 : 3000;
    const timer = setTimeout(() => {
      for (const p of candidates) {
        retryCountRef.current[p] = (retryCountRef.current[p] || 0) + 1;
      }
      probePaths(candidates);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [unprobedMediaPaths, probingCount, probePaths]);

  // Canva 风格手动范围选取
  const handleApplyRangeSelection = () => {
    if (!rangeInput.trim()) return;
    const count = selectRowsByRange(rangeInput, 'replace');
    if (count === 0) {
      alert(`未找到有效任务行号！请输入如 1-10 或 1, 3, 5 (当前任务编号范围 1~${rows.length})`);
    }
  };

  const layoutConfig: Array<{ key: TabLayout; label: string; icon: string; color: string; bg: string; border: string }> = [
    { key: 'single', label: '单屏', icon: '◻', color: '#10b981', bg: 'rgba(16, 185, 129, 0.16)', border: 'rgba(16, 185, 129, 0.4)' },
    { key: 'duet', label: '对播', icon: '⇄', color: '#34d399', bg: 'rgba(16, 185, 129, 0.16)', border: 'rgba(16, 185, 129, 0.4)' },
    { key: 'split2', label: '双屏', icon: '⇅', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.15)', border: 'rgba(56, 189, 248, 0.35)' },
    { key: 'grid', label: '多格', icon: '✂️', color: '#fb923c', bg: 'rgba(249, 115, 22, 0.2)', border: 'rgba(249, 115, 22, 0.4)' },
    { key: 'split3', label: '三屏', icon: '☰', color: '#facc15', bg: 'rgba(234, 179, 8, 0.16)', border: 'rgba(234, 179, 8, 0.35)' },
    { key: 'pip', label: '小窗', icon: '⧉', color: '#c084fc', bg: 'rgba(168, 85, 247, 0.18)', border: 'rgba(168, 85, 247, 0.35)' },
  ];

  const selectedRowSet = useMemo(() => new Set(selectedRowIds), [selectedRowIds]);

  const layoutStats = useMemo(() => {
    const counts: Record<TabLayout, number> = {
      single: 0,
      duet: 0,
      split2: 0,
      grid: 0,
      split3: 0,
      pip: 0,
    };
    const selectedCounts: Record<TabLayout, number> = {
      single: 0,
      duet: 0,
      split2: 0,
      grid: 0,
      split3: 0,
      pip: 0,
    };

    for (const r of rows) {
      const effLayout: TabLayout = r.layout || currentTab?.layout || 'split2';
      if (counts[effLayout] !== undefined) {
        counts[effLayout]++;
        if (selectedRowSet.has(r.id)) {
          selectedCounts[effLayout]++;
        }
      }
    }

    return layoutConfig.map((cfg) => {
      const count = counts[cfg.key];
      const selectedCount = selectedCounts[cfg.key];
      return {
        ...cfg,
        count,
        selectedCount,
        isAllSelected: count > 0 && selectedCount === count,
        isPartial: selectedCount > 0 && selectedCount < count,
      };
    });
  }, [rows, currentTab?.layout, selectedRowSet]);

  const ratioConfig: Array<{ key: CanvasRatio; label: string; icon: string; color: string; bg: string; border: string }> = [
    { key: '9:16', label: '9:16', icon: '📱', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.18)', border: 'rgba(56, 189, 248, 0.35)' },
    { key: '1:1', label: '1:1', icon: '⬛', color: '#34d399', bg: 'rgba(16, 185, 129, 0.18)', border: 'rgba(16, 185, 129, 0.35)' },
    { key: '4:5', label: '4:5', icon: '🖼️', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.18)', border: 'rgba(245, 158, 11, 0.35)' },
    { key: '16:9', label: '16:9', icon: '🖥️', color: '#c084fc', bg: 'rgba(168, 85, 247, 0.18)', border: 'rgba(168, 85, 247, 0.35)' },
  ];

  const ratioStats = useMemo(() => {
    const counts: Record<CanvasRatio, number> = {
      '9:16': 0,
      '1:1': 0,
      '4:5': 0,
      '16:9': 0,
    };
    const selectedCounts: Record<CanvasRatio, number> = {
      '9:16': 0,
      '1:1': 0,
      '4:5': 0,
      '16:9': 0,
    };

    for (const r of rows) {
      const effRatio: CanvasRatio = r.canvasRatio || currentTab?.canvasRatio || '9:16';
      if (counts[effRatio] !== undefined) {
        counts[effRatio]++;
        if (selectedRowSet.has(r.id)) {
          selectedCounts[effRatio]++;
        }
      }
    }

    return ratioConfig.map((cfg) => {
      const count = counts[cfg.key];
      const selectedCount = selectedCounts[cfg.key];
      return {
        ...cfg,
        count,
        selectedCount,
        isAllSelected: count > 0 && selectedCount === count,
        isPartial: selectedCount > 0 && selectedCount < count,
      };
    });
  }, [rows, currentTab?.canvasRatio, selectedRowSet]);

  // 动态槽位收集（除了 title 和 invite 之外的额外槽位）
  const extraSlots = useMemo(() => {
    const slots = new Set<string>();
    for (const p of presets) {
      for (const l of p.layers) {
        if ((l.type === 'textCard' || l.type === 'waCard') && l.slot && l.slot !== 'title' && l.slot !== 'invite' && !l.fixedText) {
          slots.add(l.slot);
        }
      }
    }
    return Array.from(slots);
  }, [presets]);

  const isSplit3 = currentTab.layout === 'split3';
  const isDuet = currentTab.layout === 'duet';
  const isPip = currentTab.layout === 'pip';
  const isGrid = currentTab.layout === 'grid';
  const hasSplit3Row = rows.some((r) => r.layout === 'split3' || r.shortLoopRight);
  const hasGridRow = rows.some((r) => r.layout === 'grid' || r.shortLoop3 || r.shortLoop4 || r.shortLoop5 || r.shortLoop6 || r.shortLoop7 || r.shortLoop8 || r.shortLoop9);

  const allColumns = useMemo(() => {
    // 统一以 1号主视频、2号副视频、3号副视频... 命名体系
    const cols = [...UNIFIED_COLUMNS];

    const need3 = isSplit3 || isGrid || hasSplit3Row;
    const need4And5 = isGrid || hasGridRow;

    const filtered = cols.filter((c) => {
      // 用户在「列设置」显式配置优先
      if (colVis[c.key] !== undefined) {
        return colVis[c.key];
      }
      // 3号副视频智能默认显示
      if (['shortLoopRight', 'shortRightFraming', 'shortRightVolume'].includes(c.key)) {
        return need3;
      }
      // 4号/5号/6号副视频智能默认显示
      if (['shortLoop3', 'short3Framing', 'short3Volume', 'shortLoop4', 'short4Framing', 'short4Volume', 'shortLoop5', 'short5Framing', 'short5Volume', 'shortLoop6', 'short6Framing', 'short6Volume', 'shortLoop7', 'short7Framing', 'short7Volume', 'shortLoop8', 'short8Framing', 'short8Volume', 'shortLoop9', 'short9Framing', 'short9Volume'].includes(c.key)) {
        return need4And5;
      }
      return true;
    });

    // 插入额外槽位
    for (const slot of extraSlots) {
      filtered.splice(filtered.length - 2, 0, {
        key: `text:${slot}`,
        label: `💬 ${slot} 文案`,
        group: 'ovl',
        width: 180,
      });
    }

    return filtered;
  }, [isGrid, isSplit3, hasSplit3Row, hasGridRow, extraSlots, colVis]);

  const totalTableWidth = useMemo(() => {
    return 130 + allColumns.reduce((sum, c) => sum + c.width, 0);
  }, [allColumns]);

  // 虚拟滚动 (配置 useFlushSync: false 解决 React 19 内部 layout effect 同步刷新的无限更新循环问题 #185)
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 38,
    overscan: 10,
    useFlushSync: false,
  });

  const allSelected = rows.length > 0 && selectedRowIds.length === rows.length;

  // 全局快捷键监听 (完全对齐 VideoKit 极速批量操作)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      const isInput = activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select';

      // Ctrl + A 全选表格行
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !isInput) {
        e.preventDefault();
        selectAllRows(true);
      }
      // Ctrl + D 向下填充首行参数
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && !isInput) {
        e.preventDefault();
        fillDownSelected();
      }
      // Ctrl + H 全局查找与批量替换
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        openDialog('findReplace');
      }
      // Esc 取消勾选
      else if (e.key === 'Escape') {
        selectAllRows(false);
      }
      // Delete / Backspace 删除勾选行
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !isInput) {
        if (selectedRowIds.length > 0) {
          e.preventDefault();
          if (confirm(`确定删除勾选的 ${selectedRowIds.length} 行任务吗？`)) {
            deleteRows(selectedRowIds);
          }
        }
      }
      // Space 空格键切换当前活动行的勾选状态
      else if (e.key === ' ' && !isInput) {
        if (activeRowId) {
          e.preventDefault();
          toggleRowSelection(activeRowId, false, false, true);
        }
      }
      // 方向键下移动焦点
      else if (e.key === 'ArrowDown' && !isInput) {
        e.preventDefault();
        const curIdx = rows.findIndex((r) => r.id === activeRowId);
        if (curIdx < rows.length - 1) {
          const nextRow = rows[curIdx + 1];
          toggleRowSelection(nextRow.id, e.shiftKey, false, false);
          setActiveRow(nextRow.id);
        }
      }
      // 方向键上移动焦点
      else if (e.key === 'ArrowUp' && !isInput) {
        e.preventDefault();
        const curIdx = rows.findIndex((r) => r.id === activeRowId);
        if (curIdx > 0) {
          const prevRow = rows[curIdx - 1];
          toggleRowSelection(prevRow.id, e.shiftKey, false, false);
          setActiveRow(prevRow.id);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [rows, activeRowId, selectedRowIds, selectAllRows, fillDownSelected, deleteRows, toggleRowSelection, setActiveRow]);

  // 表头微操作处理
  const handlePasteColumn = async (colKey: string) => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        alert('剪贴板为空！');
        return;
      }
      const tsv = parseTSV(text);
      if (tsv.length === 0) return;
      if (tsv[0].length > 1) {
        openMultiPaste(tsv);
        return;
      }
      const values = tsv.map((r) => r[0]?.trim()).filter(Boolean);
      applyColumnValues(colKey, values, {
        mode: selectedRowIds.length > 0 ? 'overwrite' : 'fillEmpty',
      });
    } catch (err) {
      alert(`无法读取剪贴板: ${(err as Error).message}`);
    }
  };

  const handlePickFilesForColumn = async (colKey: string) => {
    const paths = await api.pickFiles({ kind: api.fileKindForColumn(colKey), multiple: true });
    if (paths.length === 0) return;

    if (paths.length >= 2) {
      setColumnMediaPool(colKey, paths);
    }

    if (rows.length > 0) {
      openMountChoice({ colKey, files: paths });
      return;
    }

    const r = applyColumnValues(colKey, paths, {
      mode: 'overwrite',
      startRowId: null,
      ignoreSelection: true,
    });
    if (r.added > 0) {
      alert(`已成功导入 ${paths.length} 个素材（已自动追加 ${r.added} 个新任务行）！`);
    }
  };

  const handlePickFolderForColumn = async (colKey: string) => {
    const dir = await api.pickFolder();
    if (!dir) return;
    try {
      const exts = COLUMN_EXTS[colKey] || COLUMN_EXTS.longVideo;
      const items = await api.listDirectory(dir, exts);
      const paths = items.filter((i) => !i.isDir).map((i) => i.path);
      if (paths.length === 0) {
        alert(`该文件夹下没有可识别的素材文件（支持 ${exts.join(', ')}）！`);
        return;
      }

      setColumnMediaPool(colKey, paths, dir);

      if (rows.length > 0) {
        openMountChoice({ colKey, files: paths });
        return;
      }

      const r = applyColumnValues(colKey, paths, {
        mode: 'overwrite',
        startRowId: null,
        ignoreSelection: true,
      });
      if (r.added > 0) {
        alert(`已成功导入 ${paths.length} 个素材（已自动追加 ${r.added} 个新任务行）！`);
      }
    } catch (err) {
      alert(`读取文件夹失败: ${(err as Error).message}`);
    }
  };

  // 一键重新随机洗牌刷新某列素材（支持从已挂载文件夹池、当前表格记忆素材池、现有文件同级目录自动发现、或未挂载时直接选文件夹）
  const handleReshuffleColumn = async (colKey: string, specificRowIds?: string[] | null) => {
    const exts = COLUMN_EXTS[colKey] || COLUMN_EXTS.shortLoop;
    const isSubSlot = ['shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9'].includes(colKey);
    let poolFiles = currentTab.mediaPools?.[colKey]?.files || [];

    // 若当前是副视频槽位且专属列池为空/不足2个，自动使用当前表格已记忆的副视频素材池
    if (poolFiles.length < 2 && isSubSlot && activeSubVideoPool.length >= 2) {
      poolFiles = activeSubVideoPool;
    }

    // 仅当用户确实挂载了整个文件夹（非手动拖拽/多选指定文件）且为单文件夹池时，才实时扫描磁盘目录刷新最新文件
    const poolEntry =
      currentTab.mediaPools?.[colKey] ||
      (isSubSlot ? currentTab.mediaPools?.shortLoop : undefined);
    const isLooseOnly = isLooseFilesOnlyPool(poolEntry);
    const hasMultiOrMixedSources = Boolean(poolEntry?.folders && poolEntry.folders.length > 1);
    const savedFolder =
      !isLooseOnly && !hasMultiOrMixedSources
        ? resolvePrimaryFolderPath(poolEntry?.folders) || poolEntry?.folderPath
        : undefined;
    if (savedFolder) {
      try {
        const items = await api.listDirectory(savedFolder, exts);
        const diskFiles = items.filter((i) => !i.isDir).map((i) => i.path);
        if (diskFiles.length >= 2) {
          poolFiles = diskFiles;
          setColumnMediaPool(colKey, diskFiles, savedFolder);
        }
      } catch {}
    }

    // 若尚未记录素材池（或不足 2 个文件），自动从当前列已有视频所在的父文件夹扫描全部同级素材
    if (poolFiles.length < 2) {
      const existingValues = Array.from(
        new Set(rows.map((r) => String((r as any)[colKey] || '').trim()).filter(Boolean))
      );
      if (existingValues.length > 0) {
        const parentDir = existingValues[0].replace(/[\\/][^\\/]+$/, '');
        if (parentDir && parentDir !== existingValues[0]) {
          try {
            const items = await api.listDirectory(parentDir, exts);
            const diskFiles = items.filter((i) => !i.isDir).map((i) => i.path);
            if (diskFiles.length >= 2) {
              poolFiles = diskFiles;
              setColumnMediaPool(colKey, diskFiles, parentDir);
            } else {
              poolFiles = existingValues;
            }
          } catch {
            poolFiles = existingValues;
          }
        } else {
          poolFiles = existingValues;
        }
      }
    }

    // 若当前是副视频槽位且此时已有全表格记忆的素材池，兜底复用
    if (poolFiles.length < 2 && isSubSlot && activeSubVideoPool.length >= 2) {
      poolFiles = activeSubVideoPool;
    }

    // 如果当前列彻底为空且还没挂载过文件夹，直接弹出文件夹选择器挂载并随机填充
    if (poolFiles.length === 0) {
      const dir = await api.pickFolder();
      if (!dir) return;
      try {
        const items = await api.listDirectory(dir, exts);
        const diskFiles = items.filter((i) => !i.isDir).map((i) => i.path);
        if (diskFiles.length === 0) {
          alert(`该文件夹下没有可识别的素材文件（支持 ${exts.join(', ')}）！`);
          return;
        }
        poolFiles = diskFiles;
        setColumnMediaPool(colKey, diskFiles, dir);
        if (isSubSlot) {
          setTabRandomAssignConfig({
            subPoolMode: 'unified',
            enableSubVideo: true,
            subVideoFiles: diskFiles,
            mountedFolders: [{
              folderPath: dir,
              folderName: dir.split(/[\\/]/).pop() || '副视频文件夹',
              files: diskFiles,
            }],
          });
        }
      } catch (err) {
        alert(`读取文件夹失败: ${(err as Error).message}`);
        return;
      }
    }

    const count = reshuffleColumnMedia(colKey, specificRowIds, poolFiles);

    // 若是点击顶栏刷新副视频，且当前是三分屏/多格模式，其它已有素材池的副视频列也一并刷新
    if (!specificRowIds && colKey === 'shortLoop') {
      if (isSplit3 || isGrid) {
        const rightPool = currentTab.mediaPools?.shortLoopRight?.files || [];
        const hasRightFiles = rows.some((r) => Boolean(r.shortLoopRight));
        if (rightPool.length >= 2 || hasRightFiles) {
          reshuffleColumnMedia('shortLoopRight', null, rightPool.length >= 2 ? rightPool : poolFiles);
        }
      }
      if (isGrid) {
        for (const extraCol of ['shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9'] as const) {
          const ep = currentTab.mediaPools?.[extraCol]?.files || [];
          const hasEx = rows.some((r) => Boolean((r as any)[extraCol]));
          if (ep.length >= 2 || hasEx) {
            reshuffleColumnMedia(extraCol, null, ep.length >= 2 ? ep : poolFiles);
          }
        }
      }
    }

    if (count > 0) {
      setShuffleFlashText(`✅ 已换新 ${count} 行 (池 ${poolFiles.length} 个)`);
      setTimeout(() => setShuffleFlashText(null), 1800);
    }
  };

  // 显式选择/更换副视频挂载文件夹并立即随机刷新
  const handleMountAndShuffleShortFolder = async () => {
    const dir = await api.pickFolder();
    if (!dir) return;
    try {
      const exts = COLUMN_EXTS.shortLoop;
      const items = await api.listDirectory(dir, exts);
      const diskFiles = items.filter((i) => !i.isDir).map((i) => i.path);
      if (diskFiles.length === 0) {
        alert(`该文件夹下没有可识别的视频文件（支持 ${exts.join(', ')}）！`);
        return;
      }
      setColumnMediaPool('shortLoop', diskFiles, dir);
      setTabRandomAssignConfig({
        subPoolMode: 'unified',
        enableSubVideo: true,
        subVideoFiles: diskFiles,
        mountedFolders: [
          {
            folderPath: dir,
            folderName: dir.split(/[\\/]/).pop() || '副视频文件夹',
            files: diskFiles,
          },
        ],
      });
      const count = reshuffleColumnMedia('shortLoop', selectedRowIds.length > 0 ? selectedRowIds : null, diskFiles);
      setShuffleFlashText(`✅ 已挂载并随机刷新 ${count} 行 (${diskFiles.length} 个视频)`);
      setTimeout(() => setShuffleFlashText(null), 2200);
    } catch (err) {
      alert(`挂载文件夹失败: ${(err as Error).message}`);
    }
  };

  const handleClearCol = (colKey: string) => {
    const n = selectedRowIds.length;
    if (!confirm(n > 0 ? `确认清空选中的 ${n} 行的本列数据？` : '确认清空本列全部数据？')) return;
    clearColumn(colKey);
  };

  const handleReextractTitles = () => {
    const isSelected = selectedRowIds.length > 0;
    const targetIds = isSelected ? selectedRowIds : null;
    const count = reextractTitlesFromLongVideo(targetIds);
    if (count === 0) {
      alert('未找到设置了1号视频的行，无法提取标题！');
    } else {
      alert(`✅ 成功从1号视频重新提取 ${count} 行标题文案！${isSelected ? '（仅针对已勾选行）' : '（全体现存行）'}`);
    }
  };

  const handleFillExportNames = () => {
    const isSelected = selectedRowIds.length > 0;
    const count = fillExportNamesFromRule(isSelected ? selectedRowIds : null);
    if (count > 0) {
      alert(`✅ 已按当前导出命名规则填入 ${count} 行导出名，现在可直接逐行微调！${isSelected ? '（仅针对已勾选行）' : '（全表）'}`);
    }
  };

  const handleBatchSmartPunctuate = () => {
    const isSelected = selectedRowIds.length > 0;
    const targetIds = isSelected ? selectedRowIds : null;
    const count = batchSmartPunctuateTitles(targetIds);
    if (count === 0) {
      alert('当前标题标点均已完整，无需补全！');
    } else {
      alert(`✅ 已为 ${count} 行标题自动补全标点符号！${isSelected ? '（仅针对已勾选行）' : '（全表）'}`);
    }
  };

  // 分组颜色映射
  const getGroupBarColor = (group: ColumnDef['group']) => {
    switch (group) {
      case 'base': return '#64748b';
      case 'video': return '#3b82f6';
      case 'cv': return '#10b981';
      case 'ovl': return '#f59e0b';
      case 'audio': return '#8b5cf6';
    }
  };

  const getGroupBgColor = (group: ColumnDef['group']) => {
    switch (group) {
      case 'base': return '#1c1e24';
      case 'video': return '#151c36';
      case 'cv': return '#10212e';
      case 'ovl': return '#221d28';
      case 'audio': return '#1a1636';
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        width: '100%',
        background: '#0d0d1e',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      {/* 极速选择与批量操作快捷栏 (VideoKit 风格) */}
      <div
        style={{
          height: 30,
          background: '#12122b',
          borderBottom: '1px solid #1f1f44',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 12px',
          fontSize: 11,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color: '#94a3b8', fontWeight: 600 }}>
            已勾选 <span style={{ color: selectedRowIds.length > 0 ? '#38bdf8' : '#64748b', fontWeight: 700 }}>{selectedRowIds.length}</span> / {rows.length} 行
          </span>
          <span style={{ color: '#333355' }}>|</span>
          <button
            onClick={() => selectAllRows(true)}
            className="ghost"
            style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#38bdf8' }}
            title="全选所有行 (Ctrl+A)"
          >
            全选 (Ctrl+A)
          </button>
          <button
            onClick={invertSelection}
            className="ghost"
            style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#c4b5fd' }}
            title="反选当前勾选状态"
          >
            反选
          </button>
          <button
            onClick={() => selectAllRows(false)}
            className="ghost"
            style={{ height: 20, padding: '0 6px', fontSize: 10, color: '#94a3b8' }}
            title="清空勾选 (Esc)"
          >
            取消 (Esc)
          </button>

          <span style={{ color: '#333355' }}>|</span>

          {/* Canva 风格手动范围选取输入框 */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              background: '#0a0a1a',
              padding: '1px 6px',
              borderRadius: 4,
              border: '1px solid #282855',
            }}
          >
            <span style={{ color: '#818cf8', fontSize: 10, fontWeight: 700 }}>🎯 范围选取:</span>
            <input
              type="text"
              value={rangeInput}
              onChange={(e) => setRangeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  handleApplyRangeSelection();
                }
              }}
              placeholder="如 1-10, 15 或 1,3,5"
              style={{
                width: 105,
                height: 18,
                fontSize: 10,
                padding: '0 4px',
                background: '#151530',
                color: '#e2e8f0',
                border: '1px solid #3b3b6d',
                borderRadius: 3,
                outline: 'none',
              }}
              title="Canva 风格手动范围选取：输入如 1-10、149, 151, 153 或 1-5, 8, 12-15。按回车即刻勾选"
            />
            <button
              onClick={handleApplyRangeSelection}
              style={{
                height: 18,
                padding: '0 6px',
                fontSize: 10,
                background: '#4f46e5',
                color: '#fff',
                border: 'none',
                borderRadius: 3,
                cursor: 'pointer',
                fontWeight: 600,
              }}
              title="按回车或点击确认勾选指定范围的任务"
            >
              选取
            </button>
            {rangeInput && (
              <button
                onClick={() => setRangeInput('')}
                className="ghost"
                style={{ height: 18, padding: '0 3px', fontSize: 10, color: '#94a3b8' }}
                title="清空输入框"
              >
                ✕
              </button>
            )}
          </div>

          <span style={{ color: '#333355' }}>|</span>

          {/* 按排版布局批量勾选 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ color: '#94a3b8', fontSize: 10, fontWeight: 700 }} title="按排版布局一键批量勾选">📐 按布局:</span>
            {layoutStats.filter((s) => s.count > 0).map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={(e) => {
                  const mode = (e.shiftKey || e.ctrlKey || e.metaKey) ? 'add' : (s.isAllSelected ? 'remove' : 'replace');
                  if (mode === 'remove') {
                    const idsToRemove = new Set(rows.filter((r) => (r.layout || currentTab?.layout || 'split2') === s.key).map((r) => r.id));
                    setSelectedRows(selectedRowIds.filter((id) => !idsToRemove.has(id)));
                  } else {
                    selectRowsByLayout(s.key, mode);
                  }
                }}
                style={{
                  height: 19,
                  padding: '0 6px',
                  fontSize: 10,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  borderRadius: 3,
                  cursor: 'pointer',
                  fontWeight: s.isAllSelected ? 700 : 500,
                  background: s.isAllSelected ? s.bg : '#151530',
                  color: s.isAllSelected ? s.color : '#cbd5e1',
                  border: s.isAllSelected ? `1px solid ${s.border}` : '1px solid #3b3b6d',
                }}
                title={`一键勾选所有「${s.label}」排版 (${s.count} 行)${s.isAllSelected ? ' [已全选，点击取消]' : ''}，按住 Shift 点击追加`}
              >
                <span>{s.icon}</span>
                <span>{s.label}</span>
                <span style={{ opacity: 0.75, fontSize: 9 }}>({s.count})</span>
              </button>
            ))}
          </div>

          {/* 按画幅比例批量勾选 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ color: '#94a3b8', fontSize: 10, fontWeight: 700 }} title="按画幅比例一键批量勾选">📐 按比例:</span>
            {ratioStats.filter((s) => s.count > 0).map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={(e) => {
                  const mode = (e.shiftKey || e.ctrlKey || e.metaKey) ? 'add' : (s.isAllSelected ? 'remove' : 'replace');
                  if (mode === 'remove') {
                    const idsToRemove = new Set(rows.filter((r) => (r.canvasRatio || currentTab?.canvasRatio || '9:16') === s.key).map((r) => r.id));
                    setSelectedRows(selectedRowIds.filter((id) => !idsToRemove.has(id)));
                  } else {
                    selectRowsByRatio(s.key, mode);
                  }
                }}
                style={{
                  height: 19,
                  padding: '0 6px',
                  fontSize: 10,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  borderRadius: 3,
                  cursor: 'pointer',
                  fontWeight: s.isAllSelected ? 700 : 500,
                  background: s.isAllSelected ? s.bg : '#151530',
                  color: s.isAllSelected ? s.color : '#cbd5e1',
                  border: s.isAllSelected ? `1px solid ${s.border}` : '1px solid #3b3b6d',
                }}
                title={`一键勾选所有「${s.label}」画幅比例 (${s.count} 行)${s.isAllSelected ? ' [已全选，点击取消]' : ''}，按住 Shift 点击追加`}
              >
                <span>{s.icon}</span>
                <span>{s.label}</span>
                <span style={{ opacity: 0.75, fontSize: 9 }}>({s.count})</span>
              </button>
            ))}
          </div>

          {selectedRowIds.length > 0 && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <select
                value=""
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  const targetRatio = val === '__default__' ? null : (val as CanvasRatio);
                  batchApplyToSelected({ canvasRatio: targetRatio, canvasWidth: null, canvasHeight: null });
                }}
                style={{
                  height: 20,
                  fontSize: 10,
                  background: 'rgba(56, 189, 248, 0.15)',
                  border: '1px solid rgba(56, 189, 248, 0.4)',
                  color: '#38bdf8',
                  borderRadius: 3,
                  padding: '0 4px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                title={`批量将当前勾选的 ${selectedRowIds.length} 行设置为指定的画幅比例`}
              >
                <option value="">📐 批量改比例 ({selectedRowIds.length}行)...</option>
                <option value="9:16">📱 9:16 竖屏 (1080×1920)</option>
                <option value="1:1">⬛ 1:1 正方形 (1080×1080)</option>
                <option value="4:5">🖼️ 4:5 信息流 (1080×1350)</option>
                <option value="16:9">🖥️ 16:9 横屏 (1920×1080)</option>
                <option value="__default__">🔄 恢复跟随表格统一</option>
              </select>
            </div>
          )}

          {selectedRowIds.length > 1 && (
            <button
              onClick={fillDownSelected}
              style={{
                height: 20,
                padding: '0 8px',
                borderRadius: 3,
                background: 'rgba(56, 189, 248, 0.15)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                color: '#38bdf8',
                fontSize: 10,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 3,
                cursor: 'pointer',
              }}
              title="向下填充：以勾选的第一行为基准，将预设、时长、分屏、取景、音量参数复制覆盖其余勾选行 (Ctrl+D)"
            >
              <span>⬇️ 向下填充 (Ctrl+D)</span>
            </button>
          )}

          {selectedRowIds.length > 0 && (
            <button
              onClick={() => {
                if (confirm(`确定删除勾选的 ${selectedRowIds.length} 行任务吗？`)) {
                  deleteRows(selectedRowIds);
                }
              }}
              style={{
                height: 20,
                padding: '0 8px',
                borderRadius: 3,
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#f87171',
                fontSize: 10,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 3,
                cursor: 'pointer',
              }}
              title="删除勾选的任务行 (Delete)"
            >
              <span>🗑 删除选中 ({selectedRowIds.length})</span>
            </button>
          )}

          <button
            onClick={() => openDialog('findReplace')}
            style={{
              height: 20,
              padding: '0 8px',
              borderRadius: 3,
              background: 'rgba(56, 189, 248, 0.15)',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              color: '#38bdf8',
              fontSize: 10,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
            }}
            title="全局搜索与批量替换 (快捷键 Ctrl+H，支持定向替换多人物手机号与文案)"
          >
            <span>🔍 查找替换 (Ctrl+H)</span>
          </button>

          <button
            onClick={handleBatchSmartPunctuate}
            style={{
              height: 20,
              padding: '0 8px',
              borderRadius: 3,
              background: 'rgba(168, 85, 247, 0.16)',
              border: '1px solid rgba(168, 85, 247, 0.45)',
              color: '#d8b4fe',
              fontSize: 10,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
            }}
            title={
              selectedRowIds.length > 0
                ? `✨ 智能识别并补全已勾选的 ${selectedRowIds.length} 行标题标点（句中/句尾问号与分句符号）`
                : '✨ 一键为全表所有标题智能补全问号与分句标点（有勾选行时仅处理勾选行）'
            }
          >
            <span>✨ 批量补标点</span>
          </button>

          {/* 副视频一键随机刷新与文件夹挂载组 */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            <button
              onClick={() => handleReshuffleColumn('shortLoop')}
              style={{
                height: 20,
                padding: '0 8px',
                borderRadius: 3,
                background: shuffleFlashText
                  ? 'rgba(16, 185, 129, 0.25)'
                  : hasActivePool
                  ? 'rgba(168, 85, 247, 0.24)'
                  : 'rgba(168, 85, 247, 0.18)',
                border: shuffleFlashText
                  ? '1px solid #10b981'
                  : hasActivePool
                  ? '1px solid rgba(168, 85, 247, 0.65)'
                  : '1px solid rgba(168, 85, 247, 0.48)',
                color: shuffleFlashText ? '#34d399' : '#e9d5ff',
                fontSize: 10,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
              title={
                hasActivePool
                  ? selectedRowIds.length > 0
                    ? `🎲 从当前表格已记忆的 ${activePoolCount} 个素材池中，为勾选的 ${selectedRowIds.length} 行重新随机换一批副视频（自动避开当前同款视频）`
                    : `🎲 从当前表格已记忆的 ${activePoolCount} 个素材池中，为全表所有任务重新随机换一批副视频（自动避开当前同款视频）`
                  : selectedRowIds.length > 0
                  ? `🎲 为勾选的 ${selectedRowIds.length} 行重新随机换一批副视频`
                  : '🎲 随机刷新副视频'
              }
            >
              <Shuffle size={11} color={shuffleFlashText ? '#34d399' : '#c084fc'} />
              <span>
                {shuffleFlashText
                  ? shuffleFlashText
                  : selectedRowIds.length > 0
                  ? `🎲 刷新选中副视频 (${selectedRowIds.length})`
                  : '🎲 随机刷新副视频'}
              </span>
            </button>

            <button
              onClick={handleMountAndShuffleShortFolder}
              style={{
                height: 20,
                padding: '0 6px',
                borderRadius: 3,
                background: hasActivePool ? 'rgba(245, 158, 11, 0.22)' : 'rgba(245, 158, 11, 0.15)',
                border: hasActivePool ? '1px solid rgba(245, 158, 11, 0.6)' : '1px solid rgba(245, 158, 11, 0.4)',
                color: '#fcd34d',
                fontSize: 10,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 3,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
              title={
                hasActivePool
                  ? `当前表格已挂载素材池: 共 ${activePoolCount} 个视频${
                      activeFolderSummary ? `\n挂载路径: ${activeFolderSummary}` : ''
                    }\n💡 点击更换/重新选择副视频文件夹并立即随机挂载`
                  : '选择并挂载一个副视频素材文件夹，挂载后可随时点击左侧「🎲 随机刷新副视频」一键换一批'
              }
            >
              <FolderInput size={11} color="#fbbf24" />
              <span>
                {hasActivePool
                  ? `换素材夹(${activePoolCount})`
                  : '挂载副视频夹'}
              </span>
            </button>
          </div>

          {isGrid && (
            <button
              onClick={async () => {
                const dir = await api.pickFolder();
                if (!dir) return;
                const items = await api.listDirectory(dir, ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']);
                const files = items.filter((i) => !i.isDir).map((i) => i.path);
                if (files.length === 0) {
                  alert('该文件夹下未找到视频文件！');
                  return;
                }
                useStore.getState().distributeFolderToMultiShorts(files, selectedRowIds.length > 0);
                useStore.getState().setTabRandomAssignConfig({
                  subPoolMode: 'unified',
                  enableSubVideo: true,
                  subVideoFiles: files,
                  mountedFolders: [{
                    folderPath: dir,
                    folderName: dir.split(/[\\/]/).pop() || '副视频文件夹',
                    files,
                  }],
                });
                const count = selectedRowIds.length > 0 ? selectedRowIds.length : Math.max(rows.length, Math.ceil(files.length / 4));
                alert(`✅ 已将 ${files.length} 个视频交叉分配到 ${count} 行的 4 路副视频槽位 (同行4格自动不重复)！`);
              }}
              style={{
                height: 20,
                padding: '0 8px',
                borderRadius: 3,
                background: 'rgba(249, 115, 22, 0.18)',
                border: '1px solid rgba(249, 115, 22, 0.45)',
                color: '#fdba74',
                fontSize: 10,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title="选择一个人物素材文件夹，自动将文件夹内视频交叉分配填入副视频1~4列，保证同一行的4个格子人物不重复"
            >
              <span>🎲 文件夹一键分配4路副视频</span>
            </button>
          )}

          {probingCount > 0 ? (
            <span
              style={{
                height: 20,
                padding: '0 8px',
                borderRadius: 3,
                background: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                color: '#38bdf8',
                fontSize: 10,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="正在后台使用 ffprobe 批量读取视频时长与分辨率信息，完成后会自动转为蓝色"
            >
              ⏳ 正在缓存读取时长 ({probingCount})...
            </span>
          ) : unprobedMediaPaths.length > 0 ? (
            <button
              onClick={() => {
                for (const p of unprobedMediaPaths) {
                  retryCountRef.current[p] = 0;
                }
                probePaths(unprobedMediaPaths, true);
              }}
              style={{
                height: 20,
                padding: '0 8px',
                borderRadius: 3,
                background: 'rgba(245, 158, 11, 0.16)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                color: '#fbbf24',
                fontSize: 10,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title="有部分素材尚未读取到时长（可能导入时文件仍在写入或路径不存在），点击立即重新检测"
            >
              🔄 重新检测时长 ({unprobedMediaPaths.length})
            </button>
          ) : null}
        </div>

        <div style={{ color: '#555577', fontSize: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>💡 支持 Shift 连续范围连选</span>
          <span>·</span>
          <span>空格键勾选</span>
          <span>·</span>
          <span>↑↓ 上下键切换任务</span>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          overflowX: 'auto',
          overflowY: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          width: '100%',
        }}
      >
        <div
          style={{
            minWidth: totalTableWidth,
            width: 'max-content',
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
          }}
        >
          {/* 表头 */}
          <div
            style={{
              display: 'flex',
              background: '#181836',
              borderBottom: '2px solid #2e2e58',
              fontWeight: 600,
              fontSize: 11,
              flexShrink: 0,
              width: '100%',
              userSelect: 'none',
              zIndex: 10,
            }}
          >
            {/* ☰ 拖拽排序列头 */}
            <div style={{ width: 28, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRight: '1px solid #2e2e58', color: '#555577' }}>
              ☰
            </div>

            {/* ☑ 全选列头 */}
            <div style={{ width: 36, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRight: '1px solid #2e2e58' }}>
              <button onClick={() => selectAllRows(!allSelected)} className="ghost" style={{ padding: 2 }}>
                {allSelected ? <CheckSquare size={15} color="#4c9eff" /> : <Square size={15} color="#475569" />}
              </button>
            </div>

            {/* # 序号列头 */}
            <div style={{ width: 36, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRight: '1px solid #2e2e58', color: '#64748b', fontSize: 11 }}>
              #
            </div>

            {/* 操作列头 */}
            <div style={{ width: 75, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRight: '1px solid #2e2e58', color: '#8888aa' }}>
              操作
            </div>

            {/* 各动态列头 */}
            {allColumns.map((col) => {
              const barColor = getGroupBarColor(col.group);
              const headerBg = getGroupBgColor(col.group);

              return (
                <div
                  key={col.key}
                  className="vk-th"
                  onDragOver={(e) => {
                    if (['longVideo', 'shortIntro', 'shortOutro', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'bgm'].includes(col.key)) {
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                      e.currentTarget.style.boxShadow = `inset 0 3px 0 ${barColor}, inset 0 0 12px #38bdf8`;
                    }
                  }}
                  onDragLeave={(e) => {
                    if (['longVideo', 'shortIntro', 'shortOutro', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'bgm'].includes(col.key)) {
                      e.currentTarget.style.boxShadow = `inset 0 3px 0 ${barColor}`;
                    }
                  }}
                  onDrop={async (e) => {
                    if (['longVideo', 'shortIntro', 'shortOutro', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'bgm'].includes(col.key)) {
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.style.boxShadow = `inset 0 3px 0 ${barColor}`;
                      const scanned = await api.extractDroppedMedia(e.dataTransfer, {
                        exts: COLUMN_EXTS[col.key] || COLUMN_EXTS.longVideo,
                      });
                      const paths = scanned.allFiles;
                      if (paths.length === 0) return;
                      const realMountedDir =
                        scanned.mountedDirs &&
                        scanned.mountedDirs.length === 1 &&
                        (!scanned.looseFiles || scanned.looseFiles.length === 0)
                          ? scanned.mountedDirs[0]
                          : undefined;
                      if (realMountedDir) {
                        setColumnMediaPool(col.key, paths, realMountedDir);
                      } else if (paths.length >= 2) {
                        setColumnMediaPool(col.key, paths);
                      }
                      if (rows.length > 0) {
                        openMountChoice({ colKey: col.key, files: paths });
                      } else {
                        applyColumnValues(col.key, paths, { mode: 'overwrite', startRowId: null, ignoreSelection: true });
                        probePaths(paths);
                      }
                    }
                  }}
                  style={{
                    width: col.width,
                    height: 34,
                    padding: '0 8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderRight: '1px solid #2e2e58',
                    background: headerBg,
                    boxShadow: `inset 0 3px 0 ${barColor}`,
                    color: '#c0c8dd',
                    position: 'relative',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {col.label}
                  </span>

                  {/* 悬停微操作按钮组 */}
                  <div className="vk-th-actions" style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    <button
                      onClick={() => handlePasteColumn(col.key)}
                      className="ghost"
                      style={{ padding: 2, color: '#6fc88a' }}
                      title="📋 剪贴板文本粘贴到此列"
                    >
                      <ClipboardCopy size={11} />
                    </button>

                    {col.key === 'exportName' && (
                      <button
                        onClick={handleFillExportNames}
                        className="ghost"
                        style={{ padding: 2, color: '#38bdf8' }}
                        title="🔄 按当前导出命名规则一键填入本列，方便逐行手工微调（有勾选行则仅填勾选行）"
                      >
                        <RefreshCw size={11} />
                      </button>
                    )}

                    {col.key === 'text:title' && (
                      <>
                        <button
                          onClick={handleReextractTitles}
                          className="ghost"
                          style={{ padding: 2, color: '#38bdf8' }}
                          title="🔄 从1号视频重新提取标题文案（已勾选行则仅更新勾选行，未勾选则刷新全表）"
                        >
                          <RefreshCw size={11} />
                        </button>
                        <button
                          onClick={handleBatchSmartPunctuate}
                          className="ghost"
                          style={{ padding: '0 3px', fontSize: 10, fontWeight: 700, color: '#c084fc' }}
                          title="✨ 一键为当前列标题智能补全问号与分句标点（支持勾选行或全表）"
                        >
                          +?
                        </button>
                      </>
                    )}

                    {['longVideo', 'shortIntro', 'shortOutro', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'bgm'].includes(col.key) && (
                      <>
                        <button
                          onClick={() => handleReshuffleColumn(col.key)}
                          className="ghost"
                          style={{ padding: 2, color: '#c084fc' }}
                          title="🎲 一键重新随机刷新此列（从已挂载文件夹/同级目录中重新随机分配；有勾选行则仅刷新勾选行，未勾选则刷新全表）"
                        >
                          <Shuffle size={11} />
                        </button>
                        <button
                          onClick={() => handlePickFilesForColumn(col.key)}
                          className="ghost"
                          style={{ padding: 2, color: '#4c9eff' }}
                          title="📄 选择多个文件填入此列"
                        >
                          <Files size={11} />
                        </button>
                        <button
                          onClick={() => handlePickFolderForColumn(col.key)}
                          className="ghost"
                          style={{ padding: 2, color: '#fbbf24' }}
                          title="📁 选文件夹导入此列"
                        >
                          <FolderInput size={11} />
                        </button>
                      </>
                    )}

                    <button
                      onClick={() => handleClearCol(col.key)}
                      className="ghost"
                      style={{ padding: 2, color: '#f87171' }}
                      title="🧹 清空此列"
                    >
                      <Eraser size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 表体：虚拟滚动行 */}
          <div
            ref={parentRef}
            style={{
              flex: 1,
              overflowY: 'auto',
              overflowX: 'hidden',
              width: '100%',
            }}
          >
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const index = virtualRow.index;
                const row = rows[index];
                if (!row) return null;
                const isSelected = selectedRowSet.has(row.id);
                const isActive = activeRowId === row.id;

                return (
                  <div
                    key={row.id}
                    onClick={(e) => {
                      toggleRowSelection(row.id, e.shiftKey, e.ctrlKey || e.metaKey, false);
                      setActiveRow(row.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (draggedRowIndex !== null && draggedRowIndex !== index) {
                        e.currentTarget.style.borderTop = '2px solid #4c9eff';
                      } else if (e.dataTransfer && e.dataTransfer.types.includes('Files')) {
                        e.dataTransfer.dropEffect = 'copy';
                        e.currentTarget.style.outline = '2px dashed #38bdf8';
                        e.currentTarget.style.outlineOffset = '-2px';
                      }
                    }}
                    onDragLeave={(e) => {
                      e.currentTarget.style.borderTop = 'none';
                      e.currentTarget.style.outline = 'none';
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.currentTarget.style.borderTop = 'none';
                      e.currentTarget.style.outline = 'none';
                      if (draggedRowIndex !== null && draggedRowIndex !== index) {
                        reorderRow(draggedRowIndex, index);
                        setDraggedRowIndex(null);
                        return;
                      }
                      // 外部文件拖入整行
                      const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
                      if (paths.length === 0) {
                        if (!api.isElectron()) {
                          alert('提示：当前为普通浏览器环境，受浏览器安全限制无法直接读取本地文件路径。请在桌面端 Electron 应用中拖入，或点击选择按钮！');
                        }
                        return;
                      }
                      if (paths.length === 1) {
                        const ext = paths[0].split('.').pop()?.toLowerCase() || '';
                        const isAudio = ['mp3', 'wav', 'aac', 'm4a', 'flac'].includes(ext);
                        if (isAudio) {
                          updateRow(row.id, { bgm: paths[0] });
                        } else {
                          updateRow(row.id, { longVideo: paths[0] });
                        }
                        probePaths(paths, true);
                      } else {
                        // 多个文件拖入整行，弹出挂载方式选择弹窗（以当前行为目标行）
                        openMountChoice({
                          colKey: 'longVideo',
                          files: paths,
                          targetRowId: row.id,
                          targetRowIndex: index,
                        });
                        probePaths(paths, true);
                      }
                    }}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                      display: 'flex',
                      alignItems: 'center',
                      background: isActive
                        ? 'rgba(76, 158, 255, 0.16)'
                        : isSelected
                        ? 'rgba(0, 212, 255, 0.08)'
                        : index % 2 === 0
                        ? '#0d0d1e'
                        : 'rgba(255, 255, 255, 0.015)',
                      borderBottom: '1px solid #1a1a38',
                      borderLeft: isActive ? '3px solid #4c9eff' : '3px solid transparent',
                      cursor: 'pointer',
                      fontSize: 12,
                      transition: 'background 0.1s ease',
                    }}
                  >
                    {/* ☰ 拖拽柄 */}
                    <div
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDraggedRowIndex(index);
                      }}
                      onDragEnd={() => setDraggedRowIndex(null)}
                      style={{
                        width: 28,
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRight: '1px solid #1a1a38',
                        color: '#555577',
                        cursor: 'grab',
                      }}
                      title="按住拖动调整行顺序"
                    >
                      <GripVertical size={13} />
                    </div>

                    {/* ☑ 勾选 */}
                    <div
                      style={{
                        width: 36,
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRight: '1px solid #1a1a38',
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRowSelection(row.id, e.shiftKey, e.ctrlKey || e.metaKey, true);
                      }}
                    >
                      {isSelected ? <CheckSquare size={15} color="#4c9eff" /> : <Square size={15} color="#475569" />}
                    </div>

                    {/* # 序号 */}
                    <div
                      style={{ width: 36, textAlign: 'center', color: row.layout || row.gridLayout ? '#f97316' : '#64748b', fontSize: 11, borderRight: '1px solid #1a1a38', fontWeight: row.layout || row.gridLayout ? 700 : 400 }}
                      title={row.layout || row.gridLayout ? '📌 本行启用了独立自定义排版 (不跟随整表统一版式)' : undefined}
                    >
                      {row.layout || row.gridLayout ? `📌${index + 1}` : index + 1}
                    </div>

                    {/* 操作 (👁预览, 📋克隆, 🗑删除) */}
                    <div
                      style={{
                        width: 75,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 2,
                        borderRight: '1px solid #1a1a38',
                      }}
                    >
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveRow(row.id);
                        }}
                        className="ghost"
                        style={{ padding: 2, color: '#38bdf8' }}
                        title="在右侧 9:16 屏幕实时预览此行"
                      >
                        <Eye size={12} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicateRow(row.id);
                        }}
                        className="ghost"
                        style={{ padding: 2, color: '#a0a0b8' }}
                        title="复制克隆此行"
                      >
                        <Copy size={12} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteRows([row.id]);
                        }}
                        className="ghost"
                        style={{ padding: 2, color: '#f87171' }}
                        title="删除此行"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>

                    {/* 动态列渲染 */}
                    {allColumns.map((col) => {
                      const isMediaCol = ['longVideo', 'shortIntro', 'shortOutro', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'bgm'].includes(col.key);
                      return (
                        <div
                          key={col.key}
                          onDragOver={isMediaCol ? (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                          } : undefined}
                          onDrop={isMediaCol ? async (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const rawPaths = api.pathsFromDroppedFiles(e.dataTransfer.files);
                            if (rawPaths.length === 0) return;
                            const exts = COLUMN_EXTS[col.key] || COLUMN_EXTS.longVideo;
                            const paths = await api.expandPaths(rawPaths, exts);
                            if (paths.length === 0) return;
                            if (paths.length === 1) {
                              updateRow(row.id, { [col.key]: paths[0] } as any);
                              probePaths([paths[0]], true);
                            } else {
                              const rIdx = rows.findIndex((r) => r.id === row.id);
                              openMountChoice({
                                colKey: col.key,
                                files: paths,
                                targetRowId: row.id,
                                targetRowIndex: rIdx >= 0 ? rIdx : undefined,
                              });
                              probePaths(paths, true);
                            }
                          } : undefined}
                          style={{
                            width: col.width,
                            height: '100%',
                            padding: '0 6px',
                            display: 'flex',
                            alignItems: 'center',
                            borderRight: '1px solid #1a1a38',
                            overflow: 'hidden',
                          }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {renderCell(
                            col.key,
                            row,
                            updateRow,
                            presets,
                            defaults,
                            probeMap,
                            probePaths,
                            applyColumnValues,
                            openMountChoice,
                            rows,
                            isSplit3,
                            isDuet,
                            currentTab.layout,
                            exportPreviewNames[index],
                            mergedCustomGridPresets
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const TRIM_CONFIG: Record<string, { startKey: keyof Row; endKey: keyof Row; label: string }> = {
  longVideo: { startKey: 'longVideoStart', endKey: 'longVideoEnd', label: '上方主视频' },
  shortIntro: { startKey: 'shortIntroStart', endKey: 'shortIntroEnd', label: '前置开场视频' },
  shortLoop: { startKey: 'shortLoopStart', endKey: 'shortLoopEnd', label: '循环副视频1' },
  shortLoopRight: { startKey: 'shortLoopRightStart', endKey: 'shortLoopRightEnd', label: '副视频2' },
  shortLoop3: { startKey: 'shortLoop3Start', endKey: 'shortLoop3End', label: '副视频3' },
  shortLoop4: { startKey: 'shortLoop4Start', endKey: 'shortLoop4End', label: '副视频4' },
  shortLoop5: { startKey: 'shortLoop5Start', endKey: 'shortLoop5End', label: '副视频5' },
  shortLoop6: { startKey: 'shortLoop6Start', endKey: 'shortLoop6End', label: '副视频6' },
  shortLoop7: { startKey: 'shortLoop7Start', endKey: 'shortLoop7End', label: '副视频7' },
  shortLoop8: { startKey: 'shortLoop8Start', endKey: 'shortLoop8End', label: '副视频8' },
  shortLoop9: { startKey: 'shortLoop9Start', endKey: 'shortLoop9End', label: '副视频9' },
  shortOutro: { startKey: 'shortOutroStart', endKey: 'shortOutroEnd', label: '后置收尾视频' },
};

/** 单个素材单元格组件，支持悬停高亮、拖放文件与单选文件，并内嵌独立开关与片段秒数截取 */
const VkMediaCell: React.FC<{
  row: Row;
  colKey: 'longVideo' | 'shortIntro' | 'shortOutro' | 'shortLoop' | 'shortLoopRight' | 'shortLoop3' | 'shortLoop4' | 'shortLoop5' | 'shortLoop6' | 'shortLoop7' | 'shortLoop8' | 'shortLoop9' | 'bgm';
  probeMap: Record<string, any>;
  updateRow: (id: string, patch: Partial<Row>) => void;
  probePaths: (paths: string[], force?: boolean) => Promise<void>;
  applyColumnValues: (colKey: string, values: string[], opts?: any) => any;
  openMountChoice: (data: any) => void;
  rows: Row[];
  isSplit3?: boolean;
  isDuet?: boolean;
}> = ({ row, colKey, probeMap, updateRow, probePaths, applyColumnValues, openMountChoice, rows, isSplit3, isDuet }) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [justUpdated, setJustUpdated] = useState(false);
  const [trimOpen, setTrimOpen] = useState(false);

  const multiSelectCount = useStore((s) =>
    s.selectedRowIds.length > 1 && s.selectedRowIds.includes(row.id) ? s.selectedRowIds.length : 0
  );
  const batchApplyToSelected = useStore((s) => s.batchApplyToSelected);
  const probingPaths = useStore((s) => s.probingPaths);
  const reshuffleColumnMedia = useStore((s) => s.reshuffleColumnMedia);
  const setColumnMediaPool = useStore((s) => s.setColumnMediaPool);
  const activeTabId = useStore((s) => s.activeTabId);
  const project = useStore((s) => s.project);
  const replaceMediaAcrossProject = useStore((s) => s.replaceMediaAcrossProject);
  const val = (row as any)[colKey] || '';

  const sameCount = useMemo(() => {
    if (!val) return 0;
    const trimmed = String(val).trim();
    return rows.filter((r) => String((r as any)[colKey] || '').trim() === trimmed).length;
  }, [rows, val, colKey]);

  const handleReplaceAllSameMedia = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!val) return;
    const paths = await api.pickFiles({ kind: api.fileKindForColumn(colKey), multiple: false });
    if (!paths || paths.length === 0) return;
    const count = replaceMediaAcrossProject(val, paths[0], colKey);
    setJustUpdated(true);
    setTimeout(() => setJustUpdated(false), 2000);
    alert(`✅ 批量替换完成！已将全表中 ${count} 行的「${basename(val)}」批量替换为「${basename(paths[0])}」！`);
  };

  // 单行单元格「🎲 换一个」：从当前列素材池或同级文件夹中为当前这一行随机换一个不重复的素材
  const handleSingleCellReshuffle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const curTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
    const exts = COLUMN_EXTS[colKey] || COLUMN_EXTS.shortLoop;
    const isSubSlot = ['shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9'].includes(colKey);
    let poolFiles = curTab?.mediaPools?.[colKey]?.files || [];

    // 若当前是副视频槽位且专属池为空/不足，自动使用当前表格已记忆的副视频素材池
    if (poolFiles.length < 2 && isSubSlot) {
      const allSubFiles = new Set<string>();
      if (curTab?.randomAssignConfig?.subVideoFiles) {
        curTab.randomAssignConfig.subVideoFiles.forEach((f) => f && allSubFiles.add(f));
      }
      if (curTab?.mediaPools) {
        for (const k of ['shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9'] as const) {
          curTab.mediaPools[k]?.files?.forEach((f) => f && allSubFiles.add(f));
        }
      }
      if (allSubFiles.size >= 2) {
        poolFiles = Array.from(allSubFiles);
      }
    }

    if (poolFiles.length < 2) {
      const sampleFile =
        val || rows.map((r) => String((r as any)[colKey] || '').trim()).find(Boolean) || '';
      if (sampleFile) {
        const parentDir = sampleFile.replace(/[\\/][^\\/]+$/, '');
        if (parentDir && parentDir !== sampleFile) {
          try {
            const items = await api.listDirectory(parentDir, exts);
            const diskFiles = items.filter((i) => !i.isDir).map((i) => i.path);
            if (diskFiles.length >= 2) {
              poolFiles = diskFiles;
              setColumnMediaPool(colKey, diskFiles, parentDir);
            }
          } catch {}
        }
      }
    }

    if (poolFiles.length === 0) {
      const dir = await api.pickFolder();
      if (!dir) return;
      try {
        const items = await api.listDirectory(dir, exts);
        const diskFiles = items.filter((i) => !i.isDir).map((i) => i.path);
        if (diskFiles.length > 0) {
          poolFiles = diskFiles;
          setColumnMediaPool(colKey, diskFiles, dir);
          if (isSubSlot) {
            useStore.getState().setTabRandomAssignConfig({
              subPoolMode: 'unified',
              enableSubVideo: true,
              subVideoFiles: diskFiles,
              mountedFolders: [{
                folderPath: dir,
                folderName: dir.split(/[\\/]/).pop() || '副视频文件夹',
                files: diskFiles,
              }],
            });
          }
        }
      } catch {}
    }

    if (poolFiles.length > 0) {
      const curSelected = useStore.getState().selectedRowIds;
      const targetIds = (curSelected.length > 1 && curSelected.includes(row.id))
        ? curSelected
        : [row.id];
      reshuffleColumnMedia(colKey, targetIds, poolFiles);
      setJustUpdated(true);
      setTimeout(() => setJustUpdated(false), 1000);
    }
  };

  const info = val
    ? probeMap[val] || probeMap[val.replace(/\\/g, '/')] || probeMap[val.replace(/\//g, '\\')]
    : undefined;
  const isProbing =
    !!val &&
    !info &&
    Boolean(probingPaths[val] || probingPaths[val.replace(/\\/g, '/')] || probingPaths[val.replace(/\//g, '\\')]);
  const isMissing = !!val && !info && !isProbing;

  const isIntroCol = colKey === 'shortIntro';
  const isOutroCol = colKey === 'shortOutro';
  const isIntroEnabled = isRowIntroEnabled(row);
  const isOutroEnabled = isRowOutroEnabled(row);
  const isClipDisabled = (isIntroCol && !isIntroEnabled) || (isOutroCol && !isOutroEnabled);

  const trimCfg = TRIM_CONFIG[colKey];
  const startVal = trimCfg ? ((row as any)[trimCfg.startKey] as number | null | undefined) : null;
  const endVal = trimCfg ? ((row as any)[trimCfg.endKey] as number | null | undefined) : null;
  const validEndVal = typeof endVal === 'number' && endVal > (startVal ?? 0) ? endVal : null;
  const hasTrim = (startVal !== null && startVal !== undefined && startVal > 0) || validEndVal !== null;

  const isImageMedia = !!val && isMediaImage(val, info);
  const fmtSec = (n: number) => String(Number(n.toFixed(1)));
  let trimBadgeText = '截取';
  if (hasTrim) {
    const s = startVal ?? 0;
    trimBadgeText = validEndVal !== null ? `${fmtSec(s)}~${fmtSec(validEndVal)}s` : `${fmtSec(s)}s~尾`;
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const rawPaths = api.pathsFromDroppedFiles(e.dataTransfer.files);
    if (rawPaths.length === 0) {
      if (!api.isElectron()) {
        alert('提示：当前为普通浏览器环境，受浏览器安全机制限制无法获取本地绝对路径。请使用桌面客户端 (npm run electron)，或点击右侧 📄 按钮浏览选择文件！');
      }
      return;
    }

    const exts = COLUMN_EXTS[colKey] || COLUMN_EXTS.longVideo;
    const paths = await api.expandPaths(rawPaths, exts);
    if (paths.length === 0) {
      alert(`文件夹或拖入项目中没有支持的素材文件（支持 ${exts.join(', ')}）！`);
      return;
    }

    // 单个素材拖入本格，直接替换当前单元格（若已勾选多行且包含本格，则联动批量替换所有勾选行）
    if (paths.length === 1) {
      if (multiSelectCount > 0) {
        batchApplyToSelected({ [colKey]: paths[0] } as any);
      } else {
        updateRow(row.id, { [colKey]: paths[0] } as any);
      }
      probePaths([paths[0]], true);
      setJustUpdated(true);
      setTimeout(() => setJustUpdated(false), 1400);
      return;
    }

    // 多个素材拖入当前单元格，弹出挂载方式选择弹窗
    const rowIndex = rows.findIndex((r) => r.id === row.id);
    openMountChoice({
      colKey,
      files: paths,
      targetRowId: row.id,
      targetRowIndex: rowIndex >= 0 ? rowIndex : undefined,
    });
    probePaths(paths, true);
  };

  const handlePickFile = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const paths = await api.pickFiles({ kind: api.fileKindForColumn(colKey), multiple: true });
    if (!paths || paths.length === 0) return;

    if (paths.length === 1) {
      if (multiSelectCount > 0) {
        batchApplyToSelected({ [colKey]: paths[0] } as any);
      } else {
        updateRow(row.id, { [colKey]: paths[0] } as any);
      }
      probePaths([paths[0]], true);
      setJustUpdated(true);
      setTimeout(() => setJustUpdated(false), 1400);
      return;
    }

    const rowIndex = rows.findIndex((r) => r.id === row.id);
    openMountChoice({
      colKey,
      files: paths,
      targetRowId: row.id,
      targetRowIndex: rowIndex >= 0 ? rowIndex : undefined,
    });
    probePaths(paths, true);
  };

  return (
    <>
      <div
        onClick={handlePickFile}
        onDragOver={handleDragOver}
        onDragEnter={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          width: '100%',
          background: isDragOver
            ? 'rgba(56, 189, 248, 0.28)'
            : justUpdated
            ? 'rgba(16, 185, 129, 0.28)'
            : isClipDisabled
            ? 'rgba(15, 15, 28, 0.6)'
            : '#101020',
          opacity: isClipDisabled ? 0.62 : 1,
          border: isDragOver
            ? '2px dashed #38bdf8'
            : justUpdated
            ? '1px solid #10b981'
            : isClipDisabled
            ? '1px dashed #383858'
            : '1px solid #1e1e3a',
          boxShadow: isDragOver
            ? '0 0 10px rgba(56, 189, 248, 0.5)'
            : justUpdated
            ? '0 0 10px rgba(16, 185, 129, 0.6)'
            : 'none',
          borderRadius: 3,
          padding: '2px 4px',
          minHeight: 24,
          cursor: 'pointer',
          transition: 'all 0.15s ease',
        }}
        title={
          isDragOver
            ? '松开立即填入素材'
            : val
            ? `${val}${info ? ` (${info.durationSec?.toFixed(1)}s)` : isProbing ? ' (⏳ 正在读取视频时长...)' : ' (⚠ 暂未读取到时长，点击此行或顶部「🔄 重新检测时长」刷新)'}\n💡 点击更换文件，或将新文件直接拖到此处替换`
            : colKey === 'longVideo'
            ? '🎬 1号主视频：主导视频总时长，并锁定提取标题文案；点击选择文件，或直接拖入视频'
            : colKey === 'shortIntro'
            ? '⏳ 2号前置开场 (可选)：播放期间1号主视频首帧暂停等待'
            : colKey === 'shortOutro'
            ? '🏁 2号后置收尾 (可选)：1号主视频播完后定格尾帧等待'
            : colKey === 'shortLoop'
            ? '🔁 2号副视频 (副视频1)：循环播放或定点剪辑；点击选择文件，或直接拖入视频'
            : colKey === 'shortLoopRight'
            ? '🎬 3号副视频 (副视频2)：点击选择文件，或直接拖入视频'
            : colKey === 'shortLoop3'
            ? '🎬 4号副视频 (副视频3)：点击选择文件，或直接拖入视频'
            : colKey === 'shortLoop4'
            ? '🎬 5号副视频 (副视频4)：点击选择文件，或直接拖入视频'
            : colKey === 'shortLoop5'
            ? '🎬 6号副视频 (副视频5)：点击选择文件，或直接拖入视频'
            : '点击选择素材，或直接拖入'
        }
      >
        {/* 前置开场 / 后置收尾 独立开关 */}
        {(isIntroCol || isOutroCol) && (() => {
          const enabledNow = isIntroCol ? isIntroEnabled : isOutroEnabled;
          const toggleField = isIntroCol ? 'enableIntro' : 'enableOutro';
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                updateRow(row.id, {
                  [toggleField]: !enabledNow,
                  ...(!enabledNow ? { enableIntroOutro: true } : {}),
                } as Partial<Row>);
              }}
              style={{
                padding: '1px 4px',
                fontSize: 10,
                borderRadius: 3,
                background: enabledNow ? 'rgba(16, 185, 129, 0.22)' : 'rgba(100, 116, 139, 0.2)',
                border: enabledNow ? '1px solid #10b981' : '1px solid #475569',
                color: enabledNow ? '#34d399' : '#94a3b8',
                cursor: 'pointer',
                flexShrink: 0,
                lineHeight: 1.2,
              }}
              title={
                enabledNow
                  ? `${isIntroCol ? '前置开场' : '后置收尾'}：已启用 (点击设为跳过隐藏)`
                  : `${isIntroCol ? '前置开场' : '后置收尾'}：已停用 (点击开启)`
              }
            >
              {enabledNow ? '🎬 开' : '🎬 关'}
            </button>
          );
        })()}

        {/* 时序分段：开场 / 收尾 显示位置快捷切换（原位 ↔ 全屏） */}
        {(isIntroCol || isOutroCol) && (() => {
          const key = isIntroCol ? 'introStage' : 'outroStage';
          const isFull = row[key] === 'fullscreen';
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                updateRow(row.id, { [key]: isFull ? 'slot' : 'fullscreen' } as Partial<Row>);
              }}
              style={{
                padding: '1px 4px',
                fontSize: 10,
                borderRadius: 3,
                background: isFull ? 'rgba(245, 158, 11, 0.22)' : 'rgba(100, 116, 139, 0.2)',
                border: isFull ? '1px solid #f59e0b' : '1px solid #475569',
                color: isFull ? '#fbbf24' : '#94a3b8',
                cursor: 'pointer',
                flexShrink: 0,
                lineHeight: 1.2,
              }}
              title={`${isIntroCol ? '开场' : '收尾'}显示位置：${isFull ? '全屏（点击改回原位）' : '原位跟随小窗/分屏（点击改为全屏）'}`}
            >
              {isFull ? '⛶ 全屏' : '▢ 原位'}
            </button>
          );
        })()}

        {/* 后置收尾独立开关 */}
        {isOutroCol && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateRow(row.id, { enableOutro: !isOutroEnabled });
            }}
            style={{
              padding: '1px 4px',
              fontSize: 10,
              borderRadius: 3,
              background: isOutroEnabled ? 'rgba(192, 132, 252, 0.22)' : 'rgba(100, 116, 139, 0.2)',
              border: isOutroEnabled ? '1px solid #c084fc' : '1px solid #475569',
              color: isOutroEnabled ? '#e9d5ff' : '#94a3b8',
              cursor: 'pointer',
              flexShrink: 0,
              lineHeight: 1.2,
            }}
            title={isOutroEnabled ? '后置收尾：已启用 (点击设为跳过隐藏)' : '后置收尾：已停用 (点击开启)'}
          >
            {isOutroEnabled ? '🏁 开' : '🏁 关'}
          </button>
        )}

        {/* 缩略微标 */}
        <Film size={12} color={isDragOver ? '#38bdf8' : justUpdated ? '#10b981' : val ? (colKey === 'bgm' ? '#c084fc' : '#4c9eff') : '#555577'} />

        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 11,
            fontWeight: isDragOver || justUpdated ? 700 : 400,
            color: isDragOver
              ? '#38bdf8'
              : justUpdated
              ? '#34d399'
              : !val
              ? (colKey === 'longVideo'
                  ? '#ef4444'
                  : colKey === 'shortIntro'
                  ? '#f59e0b'
                  : colKey === 'shortOutro'
                  ? '#c084fc'
                  : '#64748b')
              : isProbing
              ? '#38bdf8'
              : isMissing
              ? '#f59e0b'
              : '#9bb0ff',
          }}
        >
          {isDragOver
            ? '📥 松开立即填入'
            : justUpdated
            ? `✅ 已替换: ${basename(val)}`
            : val
            ? `${isProbing ? '⏳ ' : isMissing ? '⚠ ' : ''}${basename(val)}`
            : (colKey === 'longVideo'
                ? '🎬 1号主视频 (点击/拖入)'
                : colKey === 'shortIntro'
                ? '⏳ 2号前置开场 (可选)'
                : colKey === 'shortOutro'
                ? '🏁 2号后置收尾 (可选)'
                : colKey === 'shortLoop'
                ? '🔁 2号副视频 (点击/拖入)'
                : colKey === 'shortLoopRight'
                ? '🎬 3号副视频 (点击/拖入)'
                : colKey === 'shortLoop3'
                ? '🎬 4号副视频 (点击/拖入)'
                : colKey === 'shortLoop4'
                ? '🎬 5号副视频 (点击/拖入)'
                : colKey === 'shortLoop5'
                ? '🎬 6号副视频 (点击/拖入)'
                : '+ 选素材/可拖入')}
        </span>

        {/* 2号副视频多片段拼接延续标记 */}
        {colKey === 'shortLoop' && (row.shortExtraClips?.length || 0) > 0 && (
          <span
            style={{
              padding: '1px 5px',
              fontSize: 10,
              fontWeight: 700,
              borderRadius: 3,
              background: 'rgba(16, 185, 129, 0.2)',
              border: '1px solid #10b981',
              color: '#34d399',
              flexShrink: 0,
              lineHeight: 1.2,
            }}
            title={`已挂载 ${row.shortExtraClips!.length} 个延续片段（共 ${row.shortExtraClips!.length + 1} 段拼接，模式：${row.shortMultiMode === 'all-loop' ? '多段整组大循环' : '顺序接力·末段持续到底'}）\n💡 在右侧参数面板「2号副视频」可编辑各段截取秒数与顺序`}
          >
            🔗+{row.shortExtraClips!.length}段
          </span>
        )}

        {/* 片段秒数截取按钮 (所有视频列均支持单独截取秒数) */}
        {trimCfg && (
          <button
            type="button"
            disabled={!val || isImageMedia}
            onClick={(e) => {
              e.stopPropagation();
              if (!val || isImageMedia) return;
              setTrimOpen(true);
            }}
            style={{
              padding: '1px 5px',
              fontSize: 10,
              borderRadius: 3,
              background: hasTrim ? 'rgba(245, 158, 11, 0.22)' : 'rgba(255, 255, 255, 0.05)',
              border: hasTrim ? '1px solid #f59e0b' : '1px solid rgba(255, 255, 255, 0.12)',
              color: hasTrim ? '#fbbf24' : '#8888aa',
              cursor: !val || isImageMedia ? 'not-allowed' : 'pointer',
              opacity: !val || isImageMedia ? 0.45 : 1,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              lineHeight: 1.2,
            }}
            title={
              !val
                ? '请先选择视频素材'
                : isImageMedia
                ? '图片素材无需截取'
                : `打开截取编辑器（可预览画面）\n当前: ${hasTrim ? trimBadgeText : '全长播放'}`
            }
          >
            <Scissors size={10} color={hasTrim ? '#fbbf24' : '#64748b'} />
            <span>{trimBadgeText}</span>
          </button>
        )}

        {/* 单行随机换一个按钮 (副视频/开场收尾/BGM 均可单行一键随机换新；勾选多行时同步批量随机换新) */}
        {colKey !== 'longVideo' && (
          <button
            type="button"
            className="ghost"
            style={{ padding: 1, zIndex: 2, color: '#c084fc' }}
            onClick={handleSingleCellReshuffle}
            title={multiSelectCount > 0 ? `🎲 批量随机换一个：为已勾选的 ${multiSelectCount} 行批量随机换新素材` : "🎲 单行随机换一个：从已挂载文件夹或同级目录中，只为当前这一行随机换一个不同的素材"}
          >
            <Shuffle size={11} />
          </button>
        )}

        {/* 1号主视频：一键勾选本表共用同一主视频的所有任务 */}
        {colKey === 'longVideo' && val && sameCount > 1 && (
          <button
            type="button"
            className="ghost"
            style={{ padding: 1, zIndex: 2, color: '#7dd3fc' }}
            onClick={(e) => {
              e.stopPropagation();
              useStore
                .getState()
                .selectRowsByMainVideo(val, e.ctrlKey || e.metaKey || e.shiftKey ? 'add' : 'replace');
            }}
            title={`一键勾选本表使用同一主视频的 ${sameCount} 行任务（按住 Ctrl/Shift 追加勾选）`}
          >
            <CheckSquare size={11} />
          </button>
        )}

        {/* 批量替换相同素材按钮：当全表有多行使用了该素材时展示 */}
        {val && sameCount > 1 && (
          <button
            type="button"
            className="ghost"
            style={{ padding: 1, zIndex: 2, color: '#38bdf8' }}
            onClick={handleReplaceAllSameMedia}
            title={`🔄 批量替换全表相同素材：全表共有 ${sameCount} 行使用此素材，点击挑选新素材并一键全量替换`}
          >
            <RefreshCw size={11} />
          </button>
        )}

        {val && (
          <button
            className="ghost"
            style={{ padding: 1, zIndex: 2 }}
            onClick={(e) => {
              e.stopPropagation();
              if (multiSelectCount > 0) {
                batchApplyToSelected({ [colKey]: '' } as any);
              } else {
                updateRow(row.id, { [colKey]: '' } as any);
              }
            }}
            title={multiSelectCount > 0 ? `清空已勾选的 ${multiSelectCount} 行此单元格` : "清空此单元格"}
          >
            <X size={11} />
          </button>
        )}

        <button
          className="ghost"
          style={{ padding: 1, zIndex: 2 }}
          onClick={handlePickFile}
          title="浏览选择文件（支持单选替换，或多选向下顺延）"
        >
          <FileUp size={11} />
        </button>
      </div>

      {/* 可预览的截取编辑器 (T004) */}
      {trimOpen && trimCfg && val && (
        <TrimEditorModal
          src={val}
          label={trimCfg.label}
          accentColor="#38bdf8"
          trimStart={startVal}
          trimEnd={endVal}
          sourceDuration={info?.durationSec}
          fps={info?.fps}
          onClose={() => setTrimOpen(false)}
          onSave={(s, e) => updateRow(row.id, { [trimCfg.startKey]: s, [trimCfg.endKey]: e } as any)}
          extraActions={
            multiSelectCount > 0
              ? [
                  {
                    label: `应用到勾选 ${multiSelectCount} 行`,
                    title: '将此截取区间应用到所有已勾选行',
                    onClick: (s, e) => batchApplyToSelected({ [trimCfg.startKey]: s, [trimCfg.endKey]: e } as any),
                  },
                ]
              : undefined
          }
        />
      )}
    </>
  );
};

/** 单元格分发渲染函数 */
function renderCell(
  key: string,
  row: Row,
  updateRow: (id: string, patch: Partial<Row>) => void,
  presets: any[],
  defaults: any,
  probeMap: Record<string, any>,
  probePaths: (paths: string[]) => Promise<void>,
  applyColumnValues: (colKey: string, values: string[], opts?: any) => any,
  openMountChoice: (data: any) => void,
  rows: Row[],
  isSplit3?: boolean,
  isDuet?: boolean,
  currentTabLayout?: TabLayout,
  previewExportName?: string,
  customGridPresets: GridPreset[] = []
) {
  // 1. 导出命名
  if (key === 'exportName') {
    return (
      <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
        <input
          value={row.exportName}
          placeholder={previewExportName ? `默认: ${previewExportName}` : '留空按命名规则 (双击放大)'}
          title={
            row.exportName
              ? `手填导出名: ${row.exportName}`
              : previewExportName
              ? `当前留空，导出将按规则生成: ${previewExportName}.mp4（手动输入即可单独指定本行文件名）`
              : '留空按当前命名规则自动生成'
          }
          onChange={(e) => updateRow(row.id, { exportName: e.target.value })}
          onDoubleClick={() => {
            useStore.getState().openTextEditor({
              title: `编辑导出命名 (第 ${row.id} 行)`,
              initialText: row.exportName || '',
              hint: '支持输入单行或多行文件名。确定后将写回当前行的导出命名。',
              onSave: (newText) => {
                updateRow(row.id, { exportName: newText.replace(/[\r\n]+/g, ' ').trim() });
              },
            });
          }}
          style={{ width: '100%', padding: '2px 20px 2px 4px', fontSize: 11, background: '#101020', border: '1px solid #1e1e3a' }}
        />
        <button
          type="button"
          onClick={() => {
            useStore.getState().openTextEditor({
              title: `编辑导出命名 (第 ${row.id} 行)`,
              initialText: row.exportName || '',
              hint: '支持输入单行或多行文件名。确定后将写回当前行的导出命名。',
              onSave: (newText) => {
                updateRow(row.id, { exportName: newText.replace(/[\r\n]+/g, ' ').trim() });
              },
            });
          }}
          title="双击或点击展开放大编辑"
          style={{
            position: 'absolute',
            right: 2,
            background: 'transparent',
            border: 'none',
            color: '#666',
            cursor: 'pointer',
            padding: 2,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Maximize2 size={11} />
        </button>
      </div>
    );
  }

  // 1.5 画面布局选择 (单行独立排版覆盖，支持已保存的自定义多格布局)
  if (key === 'layout') {
    const store = useStore.getState();
    const curTab = store.project.tabs.find((t) => t.id === store.activeTabId);
    const tabLayoutName =
      currentTabLayout === 'single' ? '单屏' :
      currentTabLayout === 'split3' ? '三分屏' :
      currentTabLayout === 'duet' ? '对播' :
      currentTabLayout === 'pip' ? '小窗' :
      currentTabLayout === 'grid' ? '多格' : '双分屏';

    const allGridPresets = [...customGridPresets, ...BUILTIN_GRID_PRESETS];
    const effRatio = row.canvasRatio || curTab?.canvasRatio || defaults?.canvasRatio || '9:16';
    const matchedGrid =
      row.layout === 'grid'
        ? matchGridPresetForRow(row, allGridPresets, curTab?.gridLayout, effRatio)
        : null;
    const selectValue = !row.layout
      ? ''
      : row.layout === 'grid' && matchedGrid
      ? `${matchedGrid.isBuiltin ? 'builtinGrid' : 'customGrid'}:${matchedGrid.id}`
      : row.layout;

    return (
      <select
        value={selectValue}
        onChange={(e) => {
          const val = e.target.value;
          const st = useStore.getState();
          let patch: Partial<Row>;
          if (!val) {
            patch = {
              layout: null,
              gridLayout: null,
              gridPresetId: null,
              gridWindowY: null,
              gridWindowH: null,
            };
          } else if (val.startsWith('customGrid:') || val.startsWith('builtinGrid:')) {
            const gpId = val.slice(val.indexOf(':') + 1);
            const gp = allGridPresets.find((p) => p.id === gpId);
            if (!gp) return;
            patch = buildRowPatchFromGridPreset(gp, {
              applyBoundRatio: true,
              fallbackRatio: effRatio,
            });
          } else {
            const target = val as TabLayout;
            patch =
              target === 'grid'
                ? { layout: 'grid', gridPresetId: null }
                : {
                    layout: target,
                    gridLayout: null,
                    gridPresetId: null,
                    gridWindowY: null,
                    gridWindowH: null,
                  };
          }
          if (st.selectedRowIds.length > 1 && st.selectedRowIds.includes(row.id)) {
            st.batchApplyToSelected(patch);
          } else {
            updateRow(row.id, patch);
          }
        }}
        style={{
          width: '100%',
          padding: '2px 4px',
          fontSize: 11,
          background: row.layout ? 'rgba(56, 189, 248, 0.15)' : '#101020',
          border: row.layout ? '1px solid #38bdf8' : '1px solid #1e1e3a',
          color: row.layout ? '#38bdf8' : '#cbd5e1',
          fontWeight: row.layout ? 600 : 400,
          borderRadius: 3,
        }}
        title={
          matchedGrid
            ? `本任务独立多格布局: ${matchedGrid.name}`
            : row.layout
            ? `本任务独立设置版式: ${row.layout}`
            : `当前跟随全局批次默认 (${tabLayoutName})`
        }
      >
        <option value="">跟随全局 ({tabLayoutName})</option>
        <optgroup label="基础布局">
          <option value="single">◻ 极简单屏 (9:16单视频)</option>
          <option value="split2">📱 双分屏</option>
          <option value="split3">🔱 三分屏</option>
          <option value="duet">👥 左右对播</option>
          <option value="pip">🖼️ 小窗画中画</option>
          <option value="grid">✂️ 自由多格</option>
        </optgroup>
        {customGridPresets.length > 0 && (
          <optgroup label="我的自定义布局">
            {customGridPresets.map((gp) => (
              <option key={gp.id} value={`customGrid:${gp.id}`}>
                ⭐ {gp.name}{gp.canvasRatio ? ` (${gp.canvasRatio})` : ''}
              </option>
            ))}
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
    );
  }

  // 1.6 画布画幅比例选择 (单行独立比例覆盖)
  if (key === 'canvasRatio') {
    const store = useStore.getState();
    const curTab = store.project.tabs.find((t) => t.id === store.activeTabId);
    const tabRatio = curTab?.canvasRatio || '9:16';
    const tabRatioLabel =
      tabRatio === '1:1' ? '1:1 正方形' :
      tabRatio === '4:5' ? '4:5 信息流' :
      tabRatio === '16:9' ? '16:9 横屏' : '9:16 竖屏';

    return (
      <select
        value={row.canvasRatio || ''}
        onChange={(e) => {
          const val = e.target.value;
          const targetRatio = val ? (val as CanvasRatio) : null;
          const patch: Partial<Row> = { canvasRatio: targetRatio, canvasWidth: null, canvasHeight: null };
          if (targetRatio === '1:1' && (row.layout || curTab?.layout) === 'duet') {
            patch.duetWindowY = 0;
            patch.duetWindowH = 1080;
          }
          if (store.selectedRowIds.length > 1 && store.selectedRowIds.includes(row.id)) {
            store.batchApplyToSelected(patch);
          } else {
            updateRow(row.id, patch);
          }
        }}
        style={{
          width: '100%',
          padding: '2px 4px',
          fontSize: 11,
          background: row.canvasRatio ? 'rgba(56, 189, 248, 0.15)' : '#101020',
          border: row.canvasRatio ? '1px solid #38bdf8' : '1px solid #1e1e3a',
          color: row.canvasRatio ? '#38bdf8' : '#cbd5e1',
          fontWeight: row.canvasRatio ? 600 : 400,
          borderRadius: 3,
        }}
        title={row.canvasRatio ? `本任务独立画幅: ${row.canvasRatio}` : `当前跟随表格统一 (${tabRatioLabel})`}
      >
        <option value="">跟随表格 ({tabRatio})</option>
        <option value="9:16">📱 9:16 竖屏</option>
        <option value="1:1">⬛ 1:1 方形</option>
        <option value="4:5">🖼️ 4:5 信息流</option>
        <option value="16:9">🖥️ 16:9 横屏</option>
      </select>
    );
  }

  // 2. 预设选择
  if (key === 'presetId') {
    const customList = presets.filter((p) => !isBuiltinPreset(p));
    const systemList = presets.filter((p) => isBuiltinPreset(p));
    return (
      <select
        value={row.presetId || ''}
        onChange={(e) => updateRow(row.id, { presetId: e.target.value || null })}
        style={{ width: '100%', padding: '2px 4px', fontSize: 11, background: '#101020', border: '1px solid #1e1e3a', color: '#e2e8f0' }}
      >
        <option value="">跟随默认 ({presets.find((p) => p.id === defaults.presetId)?.name || '橙色'})</option>
        {customList.length > 0 && (
          <optgroup label="✨ 个人自定义预设">
            {customList.map((p) => (
              <option key={p.id} value={p.id}>⭐ {p.name}</option>
            ))}
          </optgroup>
        )}
        <optgroup label="🏛️ 官方系统预设">
          {systemList.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </optgroup>
      </select>
    );
  }

  // 3. 时长 (自动 = 前置开场 + 主视频 + 后置收尾)
  if (key === 'duration') {
    const longInfo = row.longVideo ? probeMap[row.longVideo] : undefined;
    const longFullDur = longInfo?.durationSec || 0;
    const longStart = Math.max(0, row.longVideoStart ?? 0);
    const longEnd = row.longVideoEnd != null && row.longVideoEnd > longStart ? Math.min(longFullDur, row.longVideoEnd) : longFullDur;
    const longPlaySec = longFullDur > 0 ? (row.longVideoStart != null || row.longVideoEnd != null ? Math.max(0.1, longEnd - longStart) : longFullDur) : 0;

    const isIntroEnabled = isRowIntroEnabled(row, defaults) && Boolean(row.shortIntro);
    const isOutroEnabled = isRowOutroEnabled(row, defaults) && Boolean(row.shortOutro);

    const introInfo = isIntroEnabled && row.shortIntro ? probeMap[row.shortIntro] : undefined;
    const introFullDur = introInfo?.durationSec || 0;
    const introStart = Math.max(0, row.shortIntroStart ?? 0);
    const introEnd = row.shortIntroEnd != null && row.shortIntroEnd > introStart ? Math.min(introFullDur, row.shortIntroEnd) : introFullDur;
    const introSec = isIntroEnabled && introFullDur > 0 ? (row.shortIntroStart != null || row.shortIntroEnd != null ? Math.max(0.1, introEnd - introStart) : introFullDur) : 0;

    const outroInfo = isOutroEnabled && row.shortOutro ? probeMap[row.shortOutro] : undefined;
    const outroFullDur = outroInfo?.durationSec || 0;
    const outroStart = Math.max(0, row.shortOutroStart ?? 0);
    const outroEnd = row.shortOutroEnd != null && row.shortOutroEnd > outroStart ? Math.min(outroFullDur, row.shortOutroEnd) : outroFullDur;
    const outroSec = isOutroEnabled && outroFullDur > 0 ? (row.shortOutroStart != null || row.shortOutroEnd != null ? Math.max(0.1, outroEnd - outroStart) : outroFullDur) : 0;

    const autoSec = (longPlaySec > 0 || introSec > 0 || outroSec > 0) ? (longPlaySec + introSec + outroSec) : undefined;
    return (
      <input
        type="number"
        min={0}
        value={row.duration ?? ''}
        placeholder={autoSec ? `${autoSec.toFixed(1)}s (自动)` : '自动'}
        title="留空默认自动等于【前置开场 + 主视频 + 后置收尾】总时长；若输入数字则强制截断为此秒数"
        onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
        onChange={(e) => {
          const v = e.target.value === '' ? null : Math.max(0, Number(e.target.value));
          updateRow(row.id, { duration: v });
        }}
        style={{
          width: '100%',
          padding: '2px 4px',
          fontSize: 11,
          background: '#101020',
          border: '1px solid #1e1e3a',
          color: row.duration ? '#38bdf8' : '#8888b8',
        }}
      />
    );
  }

  // 4. 素材文件格 (longVideo, shortIntro, shortOutro, shortLoop, shortLoopRight, shortLoop3, shortLoop4, shortLoop5, bgm)
  if (['longVideo', 'shortIntro', 'shortOutro', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'bgm'].includes(key)) {
    return (
      <VkMediaCell
        row={row}
        colKey={key as any}
        probeMap={probeMap}
        updateRow={updateRow}
        probePaths={probePaths}
        applyColumnValues={applyColumnValues}
        openMountChoice={openMountChoice}
        rows={rows}
        isSplit3={isSplit3}
        isDuet={isDuet}
      />
    );
  }

  // 5. 分屏分界线 (splitY)
  if (key === 'splitY') {
    const val = row.splitY != null ? Math.round(row.splitY * 100) : null;
    return (
      <input
        type="number"
        min={10}
        max={90}
        value={val ?? ''}
        placeholder={`默认(${Math.round(defaults.splitY * 100)}%)`}
        onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
        onChange={(e) => {
          const v = e.target.value === '' ? null : Number(e.target.value) / 100;
          updateRow(row.id, { splitY: v });
        }}
        style={{ width: '100%', padding: '2px 4px', fontSize: 11, background: '#101020', border: '1px solid #1e1e3a', color: '#93c5fd' }}
        title="分界线比例 (20%–80%)"
      />
    );
  }

  // 5.5 背景来源 (duetBgSource)
  if (key === 'duetBgSource') {
    const isSwapped = Boolean(row.duetSwapVideos);
    const val: 'main' | 'sub' | 'color' =
      row.duetBgSource === 'color'
        ? 'color'
        : row.duetBgSource === 'sub'
        ? 'sub'
        : row.duetBgSource === 'main' || !row.duetBgSource
        ? 'main'
        : isSwapped
        ? (row.duetBgSource === 'right' ? 'main' : 'sub')
        : (row.duetBgSource === 'left' ? 'main' : 'sub');
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%' }}>
        <select
          value={val}
          onChange={(e) => {
            const next = e.target.value as 'main' | 'sub' | 'color';
            updateRow(
              row.id,
              next === 'color'
                ? { duetBgSource: 'color', duetBgColor: row.duetBgColor || '#000000' }
                : { duetBgSource: next }
            );
          }}
          style={{
            flex: 1,
            minWidth: 0,
            padding: '2px 4px',
            fontSize: 11,
            background: '#101020',
            border: '1px solid #1e1e3a',
            color: val === 'sub' ? '#f59e0b' : val === 'color' ? '#a78bfa' : '#38bdf8',
          }}
          title="选择全画幅背景来源（跟随主/副视频毛玻璃或纯色背景）"
        >
          <option value="main">跟随主视频 (默认)</option>
          <option value="sub">跟随副视频</option>
          <option value="color">纯色背景</option>
        </select>
        {val === 'color' && (
          <input
            type="color"
            value={row.duetBgColor || '#000000'}
            onChange={(e) => updateRow(row.id, { duetBgColor: e.target.value })}
            style={{
              width: 22,
              height: 22,
              padding: 0,
              border: '1px solid #2e2e4a',
              borderRadius: 4,
              background: 'transparent',
              cursor: 'pointer',
              flexShrink: 0,
            }}
            title="选择纯色背景颜色"
          />
        )}
      </div>
    );
  }

  // 6. 长视频位置
  if (key === 'longPosition') {
    return (
      <select
        value={row.longPosition || ''}
        onChange={(e) => updateRow(row.id, { longPosition: (e.target.value as any) || null })}
        style={{ width: '100%', padding: '2px 4px', fontSize: 11, background: '#101020', border: '1px solid #1e1e3a' }}
      >
        <option value="">跟随默认</option>
        <option value="top">居上</option>
        <option value="bottom">居下</option>
      </select>
    );
  }

  // 7. 取景 (长视频 / 短视频 / 右副视频 / 副视频3 / 副视频4 / 副视频5)
  if (key === 'longFraming' || key === 'shortFraming' || key === 'shortRightFraming' || key === 'short3Framing' || key === 'short4Framing' || key === 'short5Framing' || key === 'short6Framing' || key === 'short7Framing' || key === 'short8Framing' || key === 'short9Framing') {
    const framing = (row as any)[key] || {};
    const def = (defaults as any)[key] || defaults.shortFraming;
    return (
      <div style={{ display: 'flex', gap: 3, width: '100%' }}>
        <input
          type="number"
          min={0}
          max={100}
          placeholder={`Y:${def.focusY}%`}
          value={framing.focusY ?? ''}
          onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
          onChange={(e) => {
            const v = e.target.value === '' ? null : Number(e.target.value);
            updateRow(row.id, { [key]: { ...framing, focusY: v } } as any);
          }}
          style={{ width: 44, padding: '2px 3px', fontSize: 10, background: '#101020', border: '1px solid #1e1e3a' }}
          title="纵向重心百分比"
        />
        <input
          type="number"
          min={0}
          max={100}
          placeholder={`X:${def.focusX}%`}
          value={framing.focusX ?? ''}
          onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
          onChange={(e) => {
            const v = e.target.value === '' ? null : Number(e.target.value);
            updateRow(row.id, { [key]: { ...framing, focusX: v } } as any);
          }}
          style={{ width: 40, padding: '2px 3px', fontSize: 10, background: '#101020', border: '1px solid #1e1e3a' }}
          title="横向重心百分比"
        />
        <input
          type="number"
          min={1}
          max={3}
          step="0.05"
          placeholder={`Z:${def.zoom}x`}
          value={framing.zoom ?? ''}
          onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
          onChange={(e) => {
            const v = e.target.value === '' ? null : Number(e.target.value);
            updateRow(row.id, { [key]: { ...framing, zoom: v } } as any);
          }}
          style={{ width: 40, padding: '2px 3px', fontSize: 10, background: '#101020', border: '1px solid #1e1e3a' }}
          title="画面放大倍率"
        />
      </div>
    );
  }

  // 8. 音量 (longVolume, shortVolume, shortRightVolume, short3Volume, short4Volume, short5Volume, bgmVolume)
  if (
    key === 'longVolume' ||
    key === 'shortVolume' ||
    key === 'shortRightVolume' ||
    key === 'short3Volume' ||
    key === 'short4Volume' ||
    key === 'short5Volume' ||
    key === 'short6Volume' ||
    key === 'short7Volume' ||
    key === 'short8Volume' ||
    key === 'short9Volume' ||
    key === 'bgmVolume'
  ) {
    const rawV = (row as any)[key];
    const v = rawV != null && rawV >= 0 ? rawV : null;
    const isPipRow = row.layout === 'pip' || (!row.layout && currentTabLayout === 'pip');
    const def =
      (defaults as any)[key] ??
      (key === 'shortVolume' && isPipRow ? 1.0 : defaults.shortVolume);
    return (
      <input
        type="number"
        min={0}
        max={200}
        step={5}
        value={v != null ? Math.round(v * 100) : ''}
        placeholder={`${Math.round(def * 100)}%`}
        onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
        onChange={(e) => {
          const val = e.target.value === '' ? null : Math.max(0, Math.min(2, Number(e.target.value) / 100));
          updateRow(row.id, { [key]: val } as any);
        }}
        style={{ width: '100%', padding: '2px 4px', fontSize: 11, background: '#101020', border: '1px solid #1e1e3a' }}
        title="音量百分比 (0–200%)"
      />
    );
  }

  // 9. 文案覆层槽位 (text:slot)
  if (key.startsWith('text:')) {
    const slot = key.slice(5);
    const textVal = row.texts[slot] ?? '';
    return (
      <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
        <input
          value={textVal}
          placeholder={`双击放大编辑 [${slot}]`}
          onChange={(e) => {
            const newTexts = { ...row.texts, [slot]: e.target.value };
            updateRow(row.id, { texts: newTexts });
          }}
          onDoubleClick={() => {
            useStore.getState().openTextEditor({
              title: `编辑文案 [${slot}] (第 ${row.id} 行)`,
              initialText: textVal,
              hint: `编辑槽位 [${slot}] 的文本内容。确定后将同步保存至表格与覆层预览。`,
              onSave: (newText) => {
                const newTexts = { ...row.texts, [slot]: newText };
                updateRow(row.id, { texts: newTexts });
              },
            });
          }}
          style={{
            width: '100%',
            padding: slot === 'title' ? '2px 36px 2px 6px' : '2px 20px 2px 6px',
            fontSize: 11,
            background: '#101020',
            border: '1px solid #1e1e3a',
            color: textVal ? '#fcd34d' : '#8888aa',
          }}
        />
        {slot === 'title' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!row.longVideo) {
                alert('当前行尚未设置1号视频，无法提取标题！');
                return;
              }
              const importRule = loadImportTitleRule(useStore.getState().settings);
              const clean = cleanTitleFromFilename(row.longVideo, importRule) || row.longVideo.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '';
              if (!clean) return;
              updateRow(row.id, {
                texts: { ...row.texts, title: clean },
              });
            }}
            title="🔄 从当前行1号视频重新提取标题文案"
            style={{
              position: 'absolute',
              right: 18,
              background: 'transparent',
              border: 'none',
              color: '#38bdf8',
              cursor: 'pointer',
              padding: 2,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <RefreshCw size={10} />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            useStore.getState().openTextEditor({
              title: `编辑文案 [${slot}] (第 ${row.id} 行)`,
              initialText: textVal,
              hint: `编辑槽位 [${slot}] 的文本内容。确定后将同步保存至表格与覆层预览。`,
              onSave: (newText) => {
                const newTexts = { ...row.texts, [slot]: newText };
                updateRow(row.id, { texts: newTexts });
              },
            });
          }}
          title="双击或点击展开放大编辑"
          style={{
            position: 'absolute',
            right: 2,
            background: 'transparent',
            border: 'none',
            color: textVal ? '#fcd34d' : '#666',
            cursor: 'pointer',
            padding: 2,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Maximize2 size={11} />
        </button>
      </div>
    );
  }

  return null;
}
