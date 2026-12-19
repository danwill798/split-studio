import React, { useRef, useMemo, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { isBuiltinPreset } from '../../../shared/defaults.js';
import { MediaCell } from './MediaCell.js';
import { MediaPoolSidebar } from './MediaPoolSidebar.js';
import { processRowAiFraming } from '../../ai/faceFraming.js';

function parseTrimRange(val: string): { start: number | null; end: number | null } {
  const trimmed = val.trim();
  if (!trimmed) return { start: null, end: null };
  const parts = trimmed.split(/[-~,至到\s]+/).filter(Boolean);
  if (parts.length === 1) {
    const s = parseFloat(parts[0]);
    return { start: isNaN(s) ? null : s, end: null };
  }
  const s = parseFloat(parts[0]);
  const e = parseFloat(parts[1]);
  return {
    start: isNaN(s) ? null : s,
    end: isNaN(e) ? null : e,
  };
}

function formatTrimRange(start?: number | null, end?: number | null): string {
  if (start == null && end == null) return '';
  if (start != null && end == null) return `${start}s~`;
  if (start == null && end != null) return `0~${end}s`;
  return `${start}~${end}s`;
}
import {
  ClipboardCopy,
  Files,
  Eraser,
  CheckSquare,
  Square,
  Plus,
  Trash2,
  Copy,
  FolderOpen,
  FileSpreadsheet,
  ArrowUpDown,
  Layers,
  Sparkles,
  Palette,
  Volume2,
  Save,
  Play,
  Sliders,
  ChevronDown,
  ChevronUp,
  Maximize2,
} from 'lucide-react';

export const BatchTable: React.FC = () => {
  const {
    project,
    activeTabId,
    setActiveTab,
    addTab,
    renameTab,
    deleteTab,
    selectedRowIds,
    activeRowId,
    toggleRowSelection,
    selectAllRows,
    setActiveRow,
    updateRow,
    addRow,
    duplicateRow,
    deleteRows,
    applyColumnValues,
    clearColumn,
    openDialog,
    presets,
    batchApplyToSelected,
    openTextEditor,
    showPrompt,
  } = useStore();

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rows = currentTab?.rows || [];
  const defaults = project.defaults;

  const parentRef = useRef<HTMLDivElement>(null);
  const dragCounterRef = useRef(0);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isMediaPoolOpen, setIsMediaPoolOpen] = useState(true);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [tabInputName, setTabInputName] = useState('');

  // 动态收集项目中预设使用的所有文字槽位 (如 title, invite)
  const dynamicSlots = useMemo(() => {
    const slots = new Set<string>();
    for (const p of presets) {
      for (const l of p.layers) {
        if ((l.type === 'textCard' || l.type === 'waCard') && l.slot && !l.fixedText) {
          slots.add(l.slot);
        }
      }
    }
    return Array.from(slots);
  }, [presets]);

  const customPresets = useMemo(() => presets.filter((p) => !isBuiltinPreset(p)), [presets]);
  const systemPresets = useMemo(() => presets.filter((p) => isBuiltinPreset(p)), [presets]);

  const totalTableWidth = useMemo(() => {
    return 2020 + dynamicSlots.length * 190;
  }, [dynamicSlots]);

  // 表头快捷操作：剪贴板灌入
  const handlePasteToColumn = async (colKey: string) => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        alert('剪贴板为空！');
        return;
      }
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

      if (lines.length === 0) return;
      applyColumnValues(colKey, lines);
    } catch (err) {
      alert(`无法读取剪贴板: ${(err as Error).message}`);
    }
  };

  // 表头快捷操作：批量选文件
  const handleAssignToColumn = async (colKey: string) => {
    const paths = await api.pickFiles({ kind: api.fileKindForColumn(colKey), multiple: true });
    if (paths.length === 0) return;
    const hasSelection = useStore.getState().selectedRowIds.length > 0;
    const r = applyColumnValues(colKey, paths, { mode: hasSelection ? 'overwrite' : 'fillEmpty' });
    if (r.ignored > 0) {
      alert(`已填入 ${r.filled} 个选中行，另有 ${r.ignored} 个文件因选中行不够被忽略。`);
    }
  };

  // 表头快捷操作：清空本列
  const handleClearColumn = (colKey: string) => {
    const n = useStore.getState().selectedRowIds.length;
    if (!confirm(n > 0 ? `确认清空选中的 ${n} 行的本列数据？` : '确认清空本列所有数据？')) return;
    clearColumn(colKey);
  };

  const handleBatchSetTrim = async () => {
    const input = await showPrompt({
      title: '⚡ 批量统一截取设置',
      message: '为副视频批量设置截取区间：\n· 输入 2：统一跳过前 2 秒 (2s起播)\n· 输入 0~5 或 2-6：统一截取指定区间\n· 输入 0 或留空：恢复全片完整播放',
      defaultValue: '2',
      placeholder: '例如 2 或 2-6 或 0',
      confirmText: '一键应用截取',
    });
    if (input === null) return;
    const trimmed = input.trim();
    const targetRowList = selectedRowIds.length > 0 ? rows.filter((r) => selectedRowIds.includes(r.id)) : rows;
    if (targetRowList.length === 0) return;

    if (trimmed === '0' || trimmed === '') {
      targetRowList.forEach((r) => {
        updateRow(r.id, {
          shortLoopStart: null,
          shortLoopEnd: null,
          shortLoopRightStart: null,
          shortLoopRightEnd: null,
        });
      });
      alert(`✅ 已清空 ${targetRowList.length} 行副视频截取，恢复播放完整片段！`);
    } else {
      let start: number | null = null;
      let end: number | null = null;
      if (/^\d+(\.\d+)?$/.test(trimmed)) {
        start = parseFloat(trimmed);
        end = null;
      } else {
        const parsed = parseTrimRange(trimmed);
        start = parsed.start;
        end = parsed.end;
      }
      targetRowList.forEach((r) => {
        updateRow(r.id, {
          shortLoopStart: start,
          shortLoopEnd: end,
          ...(r.shortLoopRight ? { shortLoopRightStart: start, shortLoopRightEnd: end } : {}),
        });
      });
      alert(`✅ 已成功将截取「${formatTrimRange(start, end) || `${start}s起播`}」应用至 ${targetRowList.length} 行任务！`);
    }
  };

  // 虚拟滚动容器 (配置 useFlushSync: false 解决 React 19 layout effect 触发的 #185 无限更新死循环)
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 40,
    overscan: 10,
    useFlushSync: false,
  });

  const allSelected = rows.length > 0 && selectedRowIds.length === rows.length;

  const handleDropFiles = (e: React.DragEvent, specificCol?: string) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDraggingOver(false);

    const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
    if (paths.length === 0) return;
    openDialog('assign', specificCol || '', paths);
  };

  const handleFinishRenameTab = () => {
    if (editingTabId && tabInputName.trim()) {
      renameTab(editingTabId, tabInputName.trim());
    }
    setEditingTabId(null);
  };

  // 批量上下位置互换
  const handleTogglePositionForSelected = () => {
    if (selectedRowIds.length === 0) {
      alert('请先勾选要切换位置的行！');
      return;
    }
    selectedRowIds.forEach((id) => {
      const r = rows.find((x) => x.id === id);
      if (r) {
        const nextPos = (r.longPosition || defaults.longPosition || 'top') === 'top' ? 'bottom' : 'top';
        updateRow(id, { longPosition: nextPos });
      }
    });
  };

  const [actionsCollapsed, setActionsCollapsed] = useState(false);
  const [isProbingAi, setIsProbingAi] = useState(false);
  const [namingMode, setNamingMode] = useState<'text' | 'custom' | 'background'>(
    (localStorage.getItem('reels_naming_mode') as any) || 'text'
  );

  // 批量参数临时输入状态
  const [batchBgScale, setBatchBgScale] = useState<string>('100');
  const [batchBgY, setBatchBgY] = useState<string>('30');
  const [batchBgVol, setBatchBgVol] = useState<string>('100');
  const [batchCvScale, setBatchCvScale] = useState<string>('100');
  const [batchCvY, setBatchCvY] = useState<string>('50');
  const [batchCvVol, setBatchCvVol] = useState<string>('100');

  // AI 智能取景探测
  const handleAiFraming = async () => {
    const targetRows = selectedRowIds.length > 0
      ? rows.filter((r) => selectedRowIds.includes(r.id))
      : rows;
    if (targetRows.length === 0) return;
    setIsProbingAi(true);
    try {
      let count = 0;
      const { probeMap, presets } = useStore.getState();
      for (const r of targetRows) {
        if (r.longVideo) {
          const rowIndex = Math.max(0, rows.findIndex((x) => x.id === r.id));
          const res = await processRowAiFraming(r, project, probeMap, { presets, rowIndex });
          if (res.longFraming) {
            updateRow(r.id, { longFraming: res.longFraming });
            count++;
          }
        }
      }
      alert(`已完成 ${count} 行视频的 AI 人脸智能取景探测！`);
    } catch (e) {
      alert(`AI 取景失败: ${(e as Error).message}`);
    } finally {
      setIsProbingAi(false);
    }
  };

  // 批量应用背景长视频参数
  const handleApplyBatchBg = () => {
    const targetIds = selectedRowIds.length > 0 ? selectedRowIds : rows.map((r) => r.id);
    if (targetIds.length === 0) return;
    targetIds.forEach((id) => {
      const r = rows.find((row) => row.id === id);
      const currentFraming = r?.longFraming || defaults.longFraming;
      updateRow(id, {
        longFraming: {
          ...currentFraming,
          focusY: batchBgY ? Number(batchBgY) : currentFraming.focusY,
          zoom: batchBgScale ? parseFloat(batchBgScale) / 100 : currentFraming.zoom,
        },
        longVolume: batchBgVol ? parseFloat(batchBgVol) / 100 : (r?.longVolume ?? defaults.longVolume),
      });
    });
    alert(`已批量应用背景参数至 ${targetIds.length} 行！`);
  };

  // 批量应用短视频参数
  const handleApplyBatchCv = () => {
    const targetIds = selectedRowIds.length > 0 ? selectedRowIds : rows.map((r) => r.id);
    if (targetIds.length === 0) return;
    targetIds.forEach((id) => {
      const r = rows.find((row) => row.id === id);
      const currentFraming = r?.shortFraming || defaults.shortFraming;
      updateRow(id, {
        shortFraming: {
          ...currentFraming,
          focusY: batchCvY ? Number(batchCvY) : currentFraming.focusY,
          zoom: batchCvScale ? parseFloat(batchCvScale) / 100 : currentFraming.zoom,
        },
        shortVolume: batchCvVol ? parseFloat(batchCvVol) / 100 : (r?.shortVolume ?? defaults.shortVolume),
      });
    });
    alert(`已批量应用短视频循环参数至 ${targetIds.length} 行！`);
  };

  return (
    <div
      className={`rbt-panel ${isDraggingOver ? 'rbt-drag-over-panel' : ''}`}
      style={{
        position: 'relative',
        outline: isDraggingOver ? '3px dashed #38bdf8' : 'none',
        outlineOffset: -3,
      }}
      onDragEnter={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current++;
        if (dragCounterRef.current === 1) setIsDraggingOver(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current--;
        if (dragCounterRef.current <= 0) {
          dragCounterRef.current = 0;
          setIsDraggingOver(false);
        }
      }}
      onDrop={(e) => handleDropFiles(e)}
    >

      {/* 顶部标签栏 (VideoKit .rbt-tabbar 风格) */}
      <div className="rbt-tabbar">
        <div className="rbt-tabs-scroll">
          {project.tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                className={`rbt-tab ${isActive ? 'rbt-tab-active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
                onDoubleClick={() => {
                  setEditingTabId(tab.id);
                  setTabInputName(tab.name);
                }}
              >
                {editingTabId === tab.id ? (
                  <input
                    autoFocus
                    value={tabInputName}
                    onChange={(e) => setTabInputName(e.target.value)}
                    onBlur={handleFinishRenameTab}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                        handleFinishRenameTab();
                      }
                    }}
                    style={{ fontSize: 11, padding: '1px 4px', width: 90 }}
                  />
                ) : (
                  <span>{tab.name} ({tab.rows.length})</span>
                )}
                {project.tabs.length > 1 && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(`确认删除批次「${tab.name}」？`)) deleteTab(tab.id);
                    }}
                    style={{ opacity: 0.6, fontSize: 11 }}
                    title="删除此标签页"
                  >
                    ×
                  </span>
                )}
              </div>
            );
          })}

          <div className="rbt-tab rbt-tab-add" onClick={() => addTab()} title="新建标签页批次">
            ＋
          </div>
          <div
            className="rbt-tab"
            style={{ color: '#f87171', fontSize: 11 }}
            onClick={() => {
              if (confirm('确认清空当前批次的所有行数据？')) {
                useStore.getState().deleteRows(rows.map((r) => r.id));
              }
            }}
            title="清空当前批次"
          >
            🗑 清空
          </div>
        </div>

        {/* 右侧：素材池开关与工程信息 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            onClick={() => setIsMediaPoolOpen(!isMediaPoolOpen)}
            className="rbt-btn"
            style={{
              padding: '2px 8px',
              fontSize: 11,
              background: isMediaPoolOpen ? 'rgba(76, 158, 255, 0.2)' : '#1e1e38',
              borderColor: isMediaPoolOpen ? '#4c9eff' : '#333',
              color: isMediaPoolOpen ? '#4c9eff' : '#ccc',
              fontWeight: isMediaPoolOpen ? 700 : 500,
            }}
            title="展开/收起左侧素材池侧边栏"
          >
            <span>📦 素材池 {isMediaPoolOpen ? '◀' : '▶'}</span>
          </button>

          <span style={{ fontSize: 11, color: '#888' }}>
            总行数: <strong style={{ color: '#fff' }}>{rows.length}</strong> 行 | 已选: <strong style={{ color: '#38bdf8' }}>{selectedRowIds.length}</strong>
          </span>
        </div>
      </div>

      {/* 主体左右分栏：左侧素材池 + 右侧表格主体 */}
      <div className="rbt-body-row">
        {isMediaPoolOpen && <MediaPoolSidebar onClose={() => setIsMediaPoolOpen(false)} />}

        <div className="rbt-main-col">
          {/* 顶部折叠操作面板触发条 (VideoKit 1:1 .rbt-header 风格) */}
          <div className="rbt-header" style={{ display: 'flex', alignItems: 'center', padding: '4px 10px', gap: 8, background: '#121224', borderBottom: '1px solid #1e1e36' }}>
            <button
              onClick={() => setActionsCollapsed(!actionsCollapsed)}
              className="rbt-btn"
              style={{ padding: '2px 8px', fontSize: 11, background: actionsCollapsed ? '#1a1a2e' : 'rgba(56, 189, 248, 0.15)', borderColor: actionsCollapsed ? '#333' : '#38bdf8', color: actionsCollapsed ? '#94a3b8' : '#38bdf8' }}
              title="隐藏/显示高级操作面板"
            >
              {actionsCollapsed ? '🔽 展开操作面板' : '🔼 收起操作面板'}
            </button>

            <button
              onClick={() => setIsMediaPoolOpen(!isMediaPoolOpen)}
              className="rbt-btn"
              style={{
                padding: '2px 8px',
                fontSize: 11,
                background: isMediaPoolOpen ? 'rgba(76, 158, 255, 0.2)' : '#1e1e38',
                borderColor: isMediaPoolOpen ? '#4c9eff' : '#333',
                color: isMediaPoolOpen ? '#4c9eff' : '#ccc',
              }}
              title="展开/收起左侧素材池"
            >
              <span>{isMediaPoolOpen ? '收起素材池' : '打开素材池'}</span>
            </button>

            <span style={{ flex: 1 }} />

            <span style={{ fontSize: 11, color: '#888' }}>导出命名规则:</span>
            <select
              value={namingMode}
              onChange={(e) => {
                const mode = e.target.value as any;
                setNamingMode(mode);
                localStorage.setItem('reels_naming_mode', mode);
              }}
              className="rbt-select"
              style={{ width: 130, height: 22, fontSize: 11, padding: '0 4px', background: 'rgba(0,0,0,0.4)', border: '1px solid #282848', color: '#ccc' }}
            >
              <option value="text">默认文案</option>
              <option value="background">长视频素材名</option>
              <option value="custom">自定义命名</option>
            </select>
          </div>

          {/* 高级批量操作面板 (VideoKit .rbt-actions-panel 风格) */}
          {!actionsCollapsed && (
            <div className="rbt-actions-panel" style={{ padding: '8px 12px', background: '#101020', borderBottom: '1px solid #22223e', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {/* === 1. 工程管理 / 数据录入 === */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: 6 }}>
                <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, marginRight: 4 }}>工程与数据:</span>
                <button onClick={() => addRow(true)} className="rbt-btn" style={{ padding: '2px 8px', fontSize: 11, background: 'rgba(40,80,40,0.6)', border: '1px solid rgba(80,180,80,0.3)', color: '#a0e0b0' }}>
                  <Plus size={11} style={{ marginRight: 2 }} /> 添加行
                </button>
                <button
                  onClick={() => {
                    if (selectedRowIds.length === 0) alert('请先勾选要复制的行！');
                    else selectedRowIds.forEach((id) => duplicateRow(id));
                  }}
                  className="rbt-btn"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                >
                  <Copy size={11} style={{ marginRight: 2 }} /> 复制行
                </button>
                <button
                  onClick={() => {
                    if (selectedRowIds.length === 0) alert('请先勾选要删除的行！');
                    else if (confirm(`确认删除选中的 ${selectedRowIds.length} 行？`)) deleteRows(selectedRowIds);
                  }}
                  className="rbt-btn rbt-btn-danger"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                >
                  <Trash2 size={11} style={{ marginRight: 2 }} /> 删除 ({selectedRowIds.length})
                </button>
                <button
                  onClick={() => {
                    if (confirm('确认清空当前批次的所有行数据？')) {
                      useStore.getState().deleteRows(rows.map((r) => r.id));
                    }
                  }}
                  className="rbt-btn"
                  style={{ padding: '2px 8px', fontSize: 11, background: 'rgba(120,40,40,0.6)', border: '1px solid rgba(220,80,80,0.3)', color: '#f48484' }}
                >
                  清空批次
                </button>
                <span style={{ color: 'rgba(255,255,255,0.2)', margin: '0 2px' }}>|</span>
                <button onClick={() => openDialog('assign')} className="rbt-btn" style={{ padding: '2px 8px', fontSize: 11, color: '#93c5fd' }}>
                  <Files size={11} color="#3b82f6" style={{ marginRight: 2 }} /> 批量选文件
                </button>
                <button onClick={() => openDialog('import')} className="rbt-btn" style={{ padding: '2px 8px', fontSize: 11, color: '#86efac' }}>
                  <FileSpreadsheet size={11} color="#10b981" style={{ marginRight: 2 }} /> 导入表格
                </button>
                <button onClick={() => useStore.getState().saveProjectNow()} className="rbt-btn" style={{ padding: '2px 8px', fontSize: 11 }}>
                  <Save size={11} style={{ marginRight: 2 }} /> 保存工程
                </button>
                <button onClick={() => openDialog('render')} className="rbt-btn" style={{ padding: '2px 8px', fontSize: 11, background: 'rgba(59, 130, 246, 0.25)', borderColor: '#3b82f6', color: '#60a5fa', fontWeight: 700 }}>
                  <Play size={11} style={{ marginRight: 2 }} /> 渲染导出
                </button>
              </div>

              {/* === 2. 批量参数控制 (VideoKit 风格快速批量条) === */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, marginRight: 2 }}>批量设置:</span>

                {/* 预设 */}
                <select
                  onChange={(e) => {
                    const pId = e.target.value;
                    if (!pId) return;
                    if (selectedRowIds.length > 0) batchApplyToSelected({ presetId: pId, customLayers: undefined });
                    else if (activeRowId) updateRow(activeRowId, { presetId: pId, customLayers: undefined });
                  }}
                  defaultValue=""
                  className="rbt-select"
                  style={{ width: 150, height: 22, fontSize: 11 }}
                >
                  <option value="" disabled>应用预设模版...</option>
                  {customPresets.length > 0 && (
                    <optgroup label={`✨ 个人自定义预设 (${customPresets.length})`}>
                      {customPresets.map((p) => (
                        <option key={p.id} value={p.id}>⭐ {p.name}</option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label={`🏛️ 官方系统预设 (${systemPresets.length})`}>
                    {systemPresets.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </optgroup>
                </select>

                <button
                  onClick={() => openDialog('multiPresetAssign')}
                  className="rbt-btn"
                  style={{
                    padding: '2px 8px',
                    fontSize: 11,
                    background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.22), rgba(168, 85, 247, 0.28))',
                    borderColor: 'rgba(245, 158, 11, 0.45)',
                    color: '#fbbf24',
                    fontWeight: 600,
                  }}
                  title="🎲 批量混排配片中心：画面布局混排 / 副视频防重随机填充 / 覆层预设轮配（一键防雷同）"
                >
                  <Sparkles size={11} style={{ marginRight: 2 }} /> 🎲 混排与配片
                </button>

                <button
                  onClick={() => openDialog('presetGallery')}
                  className="rbt-btn"
                  style={{
                    padding: '2px 8px',
                    fontSize: 11,
                    background: 'linear-gradient(135deg, rgba(236, 72, 153, 0.25), rgba(139, 92, 246, 0.3))',
                    borderColor: 'rgba(236, 72, 153, 0.5)',
                    color: '#f472b6',
                    fontWeight: 600,
                  }}
                  title="打开预设视觉画廊 (含6套爆款黄金WhatsApp/霓虹/iOS引流卡片视觉预览与一键应用)"
                >
                  <Palette size={11} style={{ marginRight: 2 }} /> 🎨 预设画廊
                </button>

                <button onClick={handleTogglePositionForSelected} className="rbt-btn" style={{ padding: '2px 8px', fontSize: 11 }}>
                  <ArrowUpDown size={11} style={{ marginRight: 2 }} /> 上下互换
                </button>

                <span style={{ color: 'rgba(255,255,255,0.2)' }}>|</span>

                {/* 背景长视频参数 */}
                <span style={{ fontSize: 10, color: '#60a5fa', fontWeight: 600 }}>[长视频母本]</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 11, color: '#cbd5e1' }}>
                  缩放
                  <input
                    type="number"
                    min={50}
                    max={300}
                    step={5}
                    value={batchBgScale}
                    onChange={(e) => setBatchBgScale(e.target.value)}
                    style={{ width: 52, height: 20, fontSize: 11, background: '#0a0a14', border: '1px solid #282848', color: '#fff', textAlign: 'center' }}
                  />%
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 11, color: '#cbd5e1' }}>
                  重心Y
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={batchBgY}
                    onChange={(e) => setBatchBgY(e.target.value)}
                    style={{ width: 44, height: 20, fontSize: 11, background: '#0a0a14', border: '1px solid #282848', color: '#fff', textAlign: 'center' }}
                  />%
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 11, color: '#cbd5e1' }}>
                  音量
                  <input
                    type="number"
                    min={0}
                    max={200}
                    step={10}
                    value={batchBgVol}
                    onChange={(e) => setBatchBgVol(e.target.value)}
                    style={{ width: 50, height: 20, fontSize: 11, background: '#0a0a14', border: '1px solid #282848', color: '#fff', textAlign: 'center' }}
                  />%
                </label>
                <button onClick={handleApplyBatchBg} className="rbt-btn" style={{ padding: '1px 6px', fontSize: 10 }}>应用背景</button>

                <span style={{ color: 'rgba(255,255,255,0.2)' }}>|</span>

                {/* 短视频循环参数 */}
                <span style={{ fontSize: 10, color: '#22d3ee', fontWeight: 600 }}>[循环副画面]</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 11, color: '#cbd5e1' }}>
                  缩放
                  <input
                    type="number"
                    min={50}
                    max={300}
                    step={5}
                    value={batchCvScale}
                    onChange={(e) => setBatchCvScale(e.target.value)}
                    style={{ width: 52, height: 20, fontSize: 11, background: '#0a0a14', border: '1px solid #282848', color: '#fff', textAlign: 'center' }}
                  />%
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 11, color: '#cbd5e1' }}>
                  重心Y
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={batchCvY}
                    onChange={(e) => setBatchCvY(e.target.value)}
                    style={{ width: 44, height: 20, fontSize: 11, background: '#0a0a14', border: '1px solid #282848', color: '#fff', textAlign: 'center' }}
                  />%
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 11, color: '#cbd5e1' }}>
                  音量
                  <input
                    type="number"
                    min={0}
                    max={200}
                    step={10}
                    value={batchCvVol}
                    onChange={(e) => setBatchCvVol(e.target.value)}
                    style={{ width: 50, height: 20, fontSize: 11, background: '#0a0a14', border: '1px solid #282848', color: '#fff', textAlign: 'center' }}
                  />%
                </label>
                <button onClick={handleApplyBatchCv} className="rbt-btn" style={{ padding: '1px 6px', fontSize: 10 }}>应用短视频</button>

                <span style={{ color: 'rgba(255,255,255,0.2)' }}>|</span>

                {/* AI 智能取景 */}
                <button
                  onClick={handleAiFraming}
                  disabled={isProbingAi}
                  className="rbt-btn"
                  style={{
                    padding: '2px 8px',
                    fontSize: 11,
                    background: 'rgba(168, 85, 247, 0.2)',
                    borderColor: '#a855f7',
                    color: '#c084fc',
                    cursor: isProbingAi ? 'wait' : 'pointer',
                  }}
                  title="调用人脸与主体检测，自动为长视频计算最佳垂直取景重心 Y"
                >
                  <Sparkles size={11} style={{ marginRight: 2 }} />
                  <span>{isProbingAi ? 'AI 探测中...' : '✨ AI智能取景探测'}</span>
                </button>
              </div>
            </div>
          )}

          {/* 表格容器 */}
          <div ref={parentRef} className="rbt-table-wrap">
            <table className="rbt-table" style={{ width: totalTableWidth }}>
              <thead>
                {/* 顶部分组色彩标识 */}
                <tr>
                  <th className="rbt-grp-base" style={{ width: 44, textAlign: 'center' }}>
                    <button
                      onClick={() => selectAllRows(!allSelected)}
                      className="ghost"
                      style={{ padding: 0 }}
                    >
                      {allSelected ? <CheckSquare size={14} color="#4c9eff" /> : <Square size={14} />}
                    </button>
                  </th>

                  <th className="rbt-grp-base" style={{ width: 44, textAlign: 'center' }}>
                    #
                  </th>

                  <th className="rbt-grp-base" style={{ width: 150 }}>
                    <div className="rbt-th-wrap">
                      <span>导出命名</span>
                      <button onClick={() => handlePasteToColumn('exportName')} className="rbt-th-paste" title="从剪贴板粘贴到该列">📋</button>
                      <button onClick={() => handleClearColumn('exportName')} className="rbt-th-clear" title="清空该列">清</button>
                    </div>
                  </th>

                  <th className="rbt-grp-base" style={{ width: 140 }}>
                    <span>覆层预设</span>
                  </th>

                  <th className="rbt-grp-base" style={{ width: 80, textAlign: 'center' }}>
                    <span>时长(s)</span>
                  </th>

                  {/* 🟦 长视频母本层 (VideoKit Blue) */}
                  <th className="rbt-grp-video" style={{ width: 220 }}>
                    <div className="rbt-th-wrap">
                      <span style={{ color: '#60a5fa' }}>📹 长视频母本 (主画面)</span>
                      <button onClick={() => handlePasteToColumn('longVideo')} className="rbt-th-paste" title="从剪贴板粘贴路径">📋</button>
                      <button onClick={() => handleAssignToColumn('longVideo')} className="rbt-th-folder" title="选择文件夹批量分配">📁</button>
                      <button onClick={() => handleClearColumn('longVideo')} className="rbt-th-clear" title="清空该列">清</button>
                    </div>
                  </th>

                  <th className="rbt-grp-video" style={{ width: 90, textAlign: 'center' }}>
                    <span>上下位置</span>
                  </th>

                  <th className="rbt-grp-video" style={{ width: 130 }}>
                    <span>长取景 (Y/X/缩放)</span>
                  </th>

                  <th className="rbt-grp-video" style={{ width: 80, textAlign: 'center' }}>
                    <span>长音量</span>
                  </th>

                  {/* 🎬 短视频循环段层 (VideoKit Cyan) */}
                  <th className="rbt-grp-cv" style={{ width: 180 }}>
                    <div className="rbt-th-wrap">
                      <span style={{ color: '#22d3ee' }}>🎬 短视频开头段 (Hook)</span>
                      <button onClick={() => handleAssignToColumn('shortIntro')} className="rbt-th-folder" title="选择文件夹批量分配">📁</button>
                      <button onClick={() => handleClearColumn('shortIntro')} className="rbt-th-clear" title="清空该列">清</button>
                    </div>
                  </th>

                  <th className="rbt-grp-cv" style={{ width: 90, textAlign: 'center' }}>
                    <span title="片头截取区间，例如 0-5s 或 1.5-6s。留空表示完整播放">片头截取</span>
                  </th>

                  <th className="rbt-grp-cv" style={{ width: 200 }}>
                    <div className="rbt-th-wrap">
                      <span style={{ color: '#22d3ee' }}>🔁 短视频循环段 (副画面)</span>
                      <button onClick={() => handlePasteToColumn('shortLoop')} className="rbt-th-paste" title="从剪贴板粘贴路径">📋</button>
                      <button onClick={() => handleAssignToColumn('shortLoop')} className="rbt-th-folder" title="选择文件夹批量分配">📁</button>
                      <button onClick={() => handleClearColumn('shortLoop')} className="rbt-th-clear" title="清空该列">清</button>
                    </div>
                  </th>

                  <th className="rbt-grp-cv" style={{ width: 90, textAlign: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3 }}>
                      <span title="循环片段截取区间，例如 2-6s。留空表示循环整段素材">循环截取</span>
                      <button
                        onClick={handleBatchSetTrim}
                        className="rbt-th-paste"
                        style={{ padding: '0 4px', fontSize: 10, color: '#facc15', background: 'rgba(250, 204, 21, 0.15)', border: '1px solid rgba(250, 204, 21, 0.35)', cursor: 'pointer' }}
                        title="⚡ 批量统一截取设置（如统一跳过前 2 秒）"
                      >
                        ⚡
                      </button>
                    </div>
                  </th>

                  <th className="rbt-grp-cv" style={{ width: 130 }}>
                    <span>短取景 (Y/X/缩放)</span>
                  </th>

                  <th className="rbt-grp-cv" style={{ width: 80, textAlign: 'center' }}>
                    <span>短音量</span>
                  </th>

                  {/* 🟪 音频配乐层 (VideoKit Purple) */}
                  <th className="rbt-grp-audio" style={{ width: 180 }}>
                    <div className="rbt-th-wrap">
                      <span style={{ color: '#c084fc' }}>🎵 背景配乐 (BGM)</span>
                      <button onClick={() => handlePasteToColumn('bgm')} className="rbt-th-paste" title="从剪贴板粘贴路径">📋</button>
                      <button onClick={() => handleAssignToColumn('bgm')} className="rbt-th-folder" title="选择文件夹批量分配">📁</button>
                      <button onClick={() => handleClearColumn('bgm')} className="rbt-th-clear" title="清空该列">清</button>
                    </div>
                  </th>

                  <th className="rbt-grp-audio" style={{ width: 80, textAlign: 'center' }}>
                    <span>BGM音量</span>
                  </th>

                  {/* 🟩 文字卡片层 (VideoKit Amber) */}
                  {dynamicSlots.map((slot) => (
                    <th key={slot} className="rbt-grp-ovl" style={{ width: 190 }}>
                      <div className="rbt-th-wrap">
                        <span style={{ color: '#fbbf24' }}>💬 {slot} 文案</span>
                        {slot === 'title' && (
                          <>
                            <button
                              onClick={() => {
                                const isSelected = selectedRowIds.length > 0;
                                const count = useStore.getState().reextractTitlesFromLongVideo(isSelected ? selectedRowIds : null);
                                if (count === 0) alert('未找到设置了1号视频的行！');
                                else alert(`✅ 成功从1号视频重新提取 ${count} 行标题文案！${isSelected ? '（仅针对已勾选行）' : '（全体现存行）'}`);
                              }}
                              className="rbt-th-paste"
                              style={{ color: '#38bdf8' }}
                              title="🔄 从1号视频重新提取标题文案（支持勾选行或全表）"
                            >
                              🔄
                            </button>
                            <button
                              onClick={() => {
                                const isSelected = selectedRowIds.length > 0;
                                const count = useStore.getState().batchSmartPunctuateTitles(isSelected ? selectedRowIds : null);
                                if (count === 0) alert('当前标题标点均已完整，无需补全！');
                                else alert(`✅ 已为 ${count} 行标题自动补全标点符号！${isSelected ? '（仅针对已勾选行）' : '（全体现存行）'}`);
                              }}
                              className="rbt-th-paste"
                              style={{ color: '#c084fc', fontWeight: 700 }}
                              title="✨ 批量智能补全标题问号与分句标点（支持勾选行或全表）"
                            >
                              +?
                            </button>
                          </>
                        )}
                        <button onClick={() => handlePasteToColumn(`text:${slot}`)} className="rbt-th-paste" title="粘贴到该文案列">📋</button>
                        <button onClick={() => handleClearColumn(`text:${slot}`)} className="rbt-th-clear" title="清空该文案列">清</button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={15 + dynamicSlots.length} style={{ textAlign: 'center', padding: '40px 0', color: '#666' }}>
                      当前批次尚无数据，点上方「新增行」或从左侧「素材池」拖入视频
                    </td>
                  </tr>
                ) : (
                  rowVirtualizer.getVirtualItems().map((virtualRow) => {
                    const row = rows[virtualRow.index];
                    if (!row) return null;
                    const isSelected = selectedRowIds.includes(row.id);
                    const isActive = row.id === activeRowId;
                    const longPos = row.longPosition || defaults.longPosition || 'top';
                    const currentLongFraming = row.longFraming || defaults.longFraming;
                    const currentShortFraming = row.shortFraming || defaults.shortFraming;

                    return (
                      <tr
                        key={row.id}
                        className={`rbt-row ${isSelected ? 'rbt-row-selected' : ''}`}
                        onClick={(e) => {
                          toggleRowSelection(row.id, e.shiftKey, e.ctrlKey || e.metaKey, false);
                          setActiveRow(row.id);
                        }}
                        style={{
                          height: virtualRow.size,
                          outline: isActive ? '1px solid #4c9eff' : 'none',
                        }}
                      >
                        {/* 勾选框 */}
                        <td className="rbt-grp-base" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleRowSelection(row.id, e.shiftKey, e.ctrlKey || e.metaKey, true);
                            }}
                            onChange={() => {}}
                          />
                        </td>

                        {/* 序号 */}
                        <td className="rbt-grp-base rbt-col-num" style={{ textAlign: 'center', color: '#888' }}>
                          {virtualRow.index + 1}
                        </td>

                        {/* 导出名称 */}
                        <td className="rbt-grp-base" onClick={(e) => e.stopPropagation()}>
                          <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
                            <input
                              value={row.exportName || ''}
                              placeholder={`视频_${virtualRow.index + 1} (双击放大)`}
                              onChange={(e) => updateRow(row.id, { exportName: e.target.value })}
                              onDoubleClick={() => {
                                openTextEditor({
                                  title: `编辑导出命名 (第 ${virtualRow.index + 1} 行)`,
                                  initialText: row.exportName || '',
                                  hint: '支持输入单行或多行文件名。确定后将写回当前行的导出命名。',
                                  onSave: (newText) => {
                                    updateRow(row.id, { exportName: newText.replace(/[\r\n]+/g, ' ').trim() });
                                  },
                                });
                              }}
                              className="rop-input"
                              style={{ height: 26, fontSize: 11, paddingRight: 20 }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                openTextEditor({
                                  title: `编辑导出命名 (第 ${virtualRow.index + 1} 行)`,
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
                                right: 3,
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
                        </td>

                        {/* 预设下拉 */}
                        <td className="rbt-grp-base" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={row.presetId || defaults.presetId}
                            onChange={(e) => updateRow(row.id, { presetId: e.target.value })}
                            className="rop-select"
                            style={{ height: 26, fontSize: 11 }}
                          >
                            {customPresets.length > 0 && (
                              <optgroup label="✨ 个人自定义预设">
                                {customPresets.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    ⭐ {p.name}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <optgroup label="🏛️ 官方系统预设">
                              {systemPresets.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </optgroup>
                          </select>
                        </td>

                        {/* 时长 */}
                        <td className="rbt-grp-base" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="number"
                            value={row.duration ?? ''}
                            placeholder="自动"
                            onChange={(e) => updateRow(row.id, { duration: e.target.value === '' ? null : Number(e.target.value) })}
                            className="rop-input"
                            style={{ height: 26, width: 60, textAlign: 'center' }}
                            title="留空则跟随长视频母本时长"
                          />
                        </td>

                        {/* 📹 长视频母本 */}
                        <td className="rbt-grp-video rbt-droppable" data-field="longVideo">
                          <MediaCell
                            rowId={row.id}
                            colKey="longVideo"
                            value={row.longVideo}
                            placeholder="点📄选择或拖入长视频"
                            color="#60a5fa"
                            required
                          />
                        </td>

                        {/* 长视频位置 */}
                        <td className="rbt-grp-video" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => updateRow(row.id, { longPosition: longPos === 'top' ? 'bottom' : 'top' })}
                            className="ghost"
                            style={{ padding: '2px 6px', fontSize: 10, color: longPos === 'top' ? '#38bdf8' : '#a855f7' }}
                            title="点击切换长视频在上方或下方"
                          >
                            {longPos === 'top' ? '长在上' : '长在下'}
                          </button>
                        </td>

                        {/* 长视频取景 */}
                        <td className="rbt-grp-video" onClick={(e) => e.stopPropagation()}>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 11 }}>
                            <span title="垂直重心 Y" style={{ color: '#93c5fd' }}>Y:</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={currentLongFraming.focusY ?? 30}
                              onChange={(e) =>
                                updateRow(row.id, { longFraming: { ...currentLongFraming, focusY: Number(e.target.value) } })
                              }
                              className="rop-input"
                              style={{ width: 36, height: 22, textAlign: 'center' }}
                            />
                            <span title="水平重心 X" style={{ color: '#93c5fd' }}>X:</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={currentLongFraming.focusX ?? 50}
                              onChange={(e) =>
                                updateRow(row.id, { longFraming: { ...currentLongFraming, focusX: Number(e.target.value) } })
                              }
                              className="rop-input"
                              style={{ width: 36, height: 22, textAlign: 'center' }}
                            />
                            <span title="缩放比例" style={{ color: '#93c5fd' }}>Z:</span>
                            <input
                              type="number"
                              step={0.1}
                              min={1}
                              max={3}
                              value={currentLongFraming.zoom ?? 1.0}
                              onChange={(e) =>
                                updateRow(row.id, { longFraming: { ...currentLongFraming, zoom: parseFloat(e.target.value) } })
                              }
                              className="rop-input"
                              style={{ width: 40, height: 22, textAlign: 'center' }}
                            />
                          </div>
                        </td>

                        {/* 长视频音量 */}
                        <td className="rbt-grp-video" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="number"
                            min={0}
                            max={2}
                            step={0.1}
                            value={row.longVolume ?? defaults.longVolume}
                            onChange={(e) => updateRow(row.id, { longVolume: parseFloat(e.target.value) })}
                            className="rop-input"
                            style={{ width: 50, height: 22, textAlign: 'center' }}
                          />
                        </td>

                        {/* 🎬 短视频开头段 */}
                        <td className="rbt-grp-cv rbt-droppable" data-field="shortIntro">
                          <MediaCell
                            rowId={row.id}
                            colKey="shortIntro"
                            value={row.shortIntro}
                            placeholder="可选Hook段"
                            color="#22d3ee"
                          />
                        </td>

                        {/* 片头截取 */}
                        <td className="rbt-grp-cv" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            value={formatTrimRange(row.shortIntroStart, row.shortIntroEnd)}
                            placeholder="0~5s"
                            onChange={(e) => {
                              const { start, end } = parseTrimRange(e.target.value);
                              updateRow(row.id, { shortIntroStart: start, shortIntroEnd: end });
                            }}
                            className="rop-input"
                            style={{ width: 75, height: 26, textAlign: 'center', fontSize: 11 }}
                            title="输入如 1-5 或 2~6，留空表示完整片头"
                          />
                        </td>

                        {/* 🔁 短视频循环段 */}
                        <td className="rbt-grp-cv rbt-droppable" data-field="shortLoop">
                          <MediaCell
                            rowId={row.id}
                            colKey="shortLoop"
                            value={row.shortLoop}
                            placeholder="点📄选择或拖入循环段"
                            color="#22d3ee"
                          />
                        </td>

                        {/* 循环截取 */}
                        <td className="rbt-grp-cv" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            value={formatTrimRange(row.shortLoopStart, row.shortLoopEnd)}
                            placeholder="2~6s"
                            onChange={(e) => {
                              const { start, end } = parseTrimRange(e.target.value);
                              updateRow(row.id, { shortLoopStart: start, shortLoopEnd: end });
                            }}
                            className="rop-input"
                            style={{ width: 75, height: 26, textAlign: 'center', fontSize: 11 }}
                            title="输入如 2-6 或 0~4，留空表示循环整段"
                          />
                        </td>

                        {/* 短视频取景 */}
                        <td className="rbt-grp-cv" onClick={(e) => e.stopPropagation()}>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 11 }}>
                            <span title="垂直重心 Y" style={{ color: '#67e8f9' }}>Y:</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={currentShortFraming.focusY ?? 50}
                              onChange={(e) =>
                                updateRow(row.id, { shortFraming: { ...currentShortFraming, focusY: Number(e.target.value) } })
                              }
                              className="rop-input"
                              style={{ width: 36, height: 22, textAlign: 'center' }}
                            />
                            <span title="水平重心 X" style={{ color: '#67e8f9' }}>X:</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={currentShortFraming.focusX ?? 50}
                              onChange={(e) =>
                                updateRow(row.id, { shortFraming: { ...currentShortFraming, focusX: Number(e.target.value) } })
                              }
                              className="rop-input"
                              style={{ width: 36, height: 22, textAlign: 'center' }}
                            />
                            <span title="缩放比例" style={{ color: '#67e8f9' }}>Z:</span>
                            <input
                              type="number"
                              step={0.1}
                              min={1}
                              max={3}
                              value={currentShortFraming.zoom ?? 1.0}
                              onChange={(e) =>
                                updateRow(row.id, { shortFraming: { ...currentShortFraming, zoom: parseFloat(e.target.value) } })
                              }
                              className="rop-input"
                              style={{ width: 40, height: 22, textAlign: 'center' }}
                            />
                          </div>
                        </td>

                        {/* 短视频音量 */}
                        <td className="rbt-grp-cv" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="number"
                            min={0}
                            max={2}
                            step={0.1}
                            value={row.shortVolume ?? defaults.shortVolume}
                            onChange={(e) => updateRow(row.id, { shortVolume: parseFloat(e.target.value) })}
                            className="rop-input"
                            style={{ width: 50, height: 22, textAlign: 'center' }}
                          />
                        </td>

                        {/* 🎵 背景配乐 */}
                        <td className="rbt-grp-audio rbt-droppable" data-field="bgm">
                          <MediaCell
                            rowId={row.id}
                            colKey="bgm"
                            value={row.bgm}
                            placeholder="可选BGM音轨"
                            color="#c084fc"
                          />
                        </td>

                        {/* BGM 音量 */}
                        <td className="rbt-grp-audio" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="number"
                            min={0}
                            max={2}
                            step={0.1}
                            value={row.bgmVolume ?? defaults.bgmVolume}
                            onChange={(e) => updateRow(row.id, { bgmVolume: parseFloat(e.target.value) })}
                            className="rop-input"
                            style={{ width: 50, height: 22, textAlign: 'center' }}
                          />
                        </td>

                        {/* 💬 文字卡片动态槽位 */}
                        {dynamicSlots.map((slot) => {
                          const textVal = row.texts[slot] || '';
                          return (
                            <td key={slot} className="rbt-grp-ovl" onClick={(e) => e.stopPropagation()}>
                              <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
                                <input
                                  value={textVal}
                                  placeholder={`双击放大编辑 [${slot}]`}
                                  onChange={(e) =>
                                    updateRow(row.id, {
                                      texts: { ...row.texts, [slot]: e.target.value },
                                    })
                                  }
                                  onDoubleClick={() => {
                                    openTextEditor({
                                      title: `编辑文案 [${slot}] (第 ${virtualRow.index + 1} 行)`,
                                      initialText: textVal,
                                      hint: `编辑槽位 [${slot}] 的文本内容。确定后将同步保存至表格与覆层预览。`,
                                      onSave: (newText) => {
                                        updateRow(row.id, {
                                          texts: { ...row.texts, [slot]: newText },
                                        });
                                      },
                                    });
                                  }}
                                  className="rop-input"
                                  style={{
                                    height: 26,
                                    fontSize: 11,
                                    paddingRight: 20,
                                    color: textVal ? '#fcd34d' : undefined,
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    openTextEditor({
                                      title: `编辑文案 [${slot}] (第 ${virtualRow.index + 1} 行)`,
                                      initialText: textVal,
                                      hint: `编辑槽位 [${slot}] 的文本内容。确定后将同步保存至表格与覆层预览。`,
                                      onSave: (newText) => {
                                        updateRow(row.id, {
                                          texts: { ...row.texts, [slot]: newText },
                                        });
                                      },
                                    });
                                  }}
                                  title="双击或点击展开放大编辑"
                                  style={{
                                    position: 'absolute',
                                    right: 3,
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
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
