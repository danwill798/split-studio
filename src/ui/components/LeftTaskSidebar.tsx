import React, { useState, useMemo, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import { TabLayout } from '../../shared/types.js';
import {
  ListOrdered,
  ChevronLeft,
  ChevronRight,
  Copy,
  Trash2,
  Plus,
  FilePlus2,
  Shuffle,
  Pencil,
  Check,
  X,
  Sparkles,
} from 'lucide-react';
import {
  LAYOUT_META,
  formatRowIndex,
  getRowStatusBadge,
  getTaskDisplayTitle,
  layoutMeta,
} from './tasklist/taskListDisplay.js';

// 方案 A · 标题优先（紧凑）：中性默认色，蓝色仅用于选中/激活，琥珀色仅用于偏离默认的徽章
const ACCENT = '#38bdf8';
const ACCENT_BG = 'rgba(56, 189, 248, 0.18)';
const AMBER = '#f59e0b';
const NEUTRAL_BTN: React.CSSProperties = {
  height: 22,
  padding: '0 6px',
  fontSize: 10,
  fontWeight: 600,
  borderRadius: 4,
  background: 'rgba(255, 255, 255, 0.05)',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  color: '#cbd5e1',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 3,
  cursor: 'pointer',
  flexShrink: 0,
  whiteSpace: 'nowrap',
};
const SUCCESS_BTN: React.CSSProperties = {
  background: 'rgba(16, 185, 129, 0.2)',
  border: '1px solid rgba(52, 211, 153, 0.45)',
  color: '#34d399',
};
const TASK_LIST_CSS = `
.lts-row .lts-shuffle { opacity: 0; transition: opacity 0.12s ease; }
.lts-row:hover .lts-shuffle,
.lts-row[data-active="true"] .lts-shuffle,
.lts-row .lts-shuffle:focus-visible { opacity: 1; }
.lts-row { background: rgba(255, 255, 255, 0.025); }
.lts-row:hover { background: rgba(255, 255, 255, 0.055); }
.lts-glyph:hover { color: #e2e8f0 !important; border-color: rgba(255, 255, 255, 0.28) !important; }
`;

export const LeftTaskSidebar: React.FC = () => {
  const {
    project,
    activeTabId,
    setActiveTab,
    addTab,
    duplicateTab,
    renameTab,
    activeRowId,
    setActiveRow,
    selectedRowIds,
    toggleRowSelection,
    selectAllRows,
    duplicateRow,
    deleteRows,
    addRow,
    isLeftSidebarCollapsed,
    toggleLeftSidebar,
    quickShuffleSubVideos,
    batchSmartPunctuateTitles,
    setSelectedRows,
    selectRowsByLayout,
    selectRowsByRange,
    invertSelection,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      addTab: s.addTab,
      duplicateTab: s.duplicateTab,
      renameTab: s.renameTab,
      activeRowId: s.activeRowId,
      setActiveRow: s.setActiveRow,
      selectedRowIds: s.selectedRowIds,
      toggleRowSelection: s.toggleRowSelection,
      selectAllRows: s.selectAllRows,
      duplicateRow: s.duplicateRow,
      deleteRows: s.deleteRows,
      addRow: s.addRow,
      isLeftSidebarCollapsed: s.isLeftSidebarCollapsed,
      toggleLeftSidebar: s.toggleLeftSidebar,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
      batchSmartPunctuateTitles: s.batchSmartPunctuateTitles,
      setSelectedRows: s.setSelectedRows,
      selectRowsByLayout: s.selectRowsByLayout,
      selectRowsByRange: s.selectRowsByRange,
      invertSelection: s.invertSelection,
    }))
  );

  const [rangeInput, setRangeInput] = useState('');
  const [tabCopyTip, setTabCopyTip] = useState(false);
  const [punctTip, setPunctTip] = useState('');
  const [isRenamingTab, setIsRenamingTab] = useState(false);
  const [tabRenameDraft, setTabRenameDraft] = useState('');

  const handleQuickPunctuate = () => {
    const targetIds = selectedRowIds.length > 0 ? selectedRowIds : null;
    const count = batchSmartPunctuateTitles(targetIds);
    setPunctTip(count > 0 ? `补${count}行✔` : '已完整');
    setTimeout(() => setPunctTip(''), 2000);
  };

  useEffect(() => {
    setIsRenamingTab(false);
  }, [activeTabId]);

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rows = currentTab?.rows || [];
  const totalCount = rows.length;
  const isAllSelected = totalCount > 0 && selectedRowIds.length === totalCount;

  const handleApplyRange = () => {
    if (!rangeInput.trim()) return;
    const count = selectRowsByRange(rangeInput, 'replace');
    if (count === 0) {
      alert(`未找到有效任务行号！请输入如 1-10 或 1, 3, 5 (当前任务编号 1~${rows.length})`);
    }
  };

  // 排版筛选：按「三屏 · 双屏 · 对播 · 小窗 · 多格 · 单屏」顺序展示
  const layoutConfig: Array<{ key: TabLayout; label: string; icon: string }> = (
    ['split3', 'split2', 'duet', 'pip', 'grid', 'single'] as TabLayout[]
  ).map((key) => ({ key, label: LAYOUT_META[key].label, icon: LAYOUT_META[key].glyph }));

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

  const handleDuplicateSelected = () => {
    if (selectedRowIds.length > 0) {
      selectedRowIds.forEach((id) => duplicateRow(id));
    } else if (activeRowId) {
      duplicateRow(activeRowId);
    } else if (rows[0]) {
      duplicateRow(rows[0].id);
    }
  };

  if (isLeftSidebarCollapsed) {
    return (
      <div
        onClick={toggleLeftSidebar}
        style={{
          width: 32,
          height: '100%',
          background: '#0d0e22',
          borderRight: '1px solid #1e2246',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          color: '#8b8bb0',
          fontSize: 11,
          gap: 8,
          userSelect: 'none',
          flexShrink: 0,
          transition: 'all 0.15s ease',
        }}
        title="点击展开左侧任务列表栏"
      >
        <ChevronRight size={14} color="#38bdf8" />
        <span style={{ writingMode: 'vertical-rl', letterSpacing: 3, fontWeight: 600, color: '#38bdf8' }}>
          任务列表 ({totalCount})
        </span>
      </div>
    );
  }

  return (
    <div
      style={{
        width: 224,
        height: '100%',
        background: '#0f1126',
        borderRight: '1px solid #1e2246',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        userSelect: 'none',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      <style>{TASK_LIST_CSS}</style>
      {/* 栏目标题、新建任务与收起按钮 */}
      <div
        style={{
          height: 38,
          background: 'rgba(0, 0, 0, 0.25)',
          borderBottom: '1px solid #1e2246',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 8px 0 10px',
          gap: 6,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
          <ListOrdered size={14} color="#38bdf8" style={{ flexShrink: 0 }} />
          <span style={{ fontSize: 12, fontWeight: 700, color: '#f1f5f9', whiteSpace: 'nowrap' }}>任务列表</span>
          <span
            style={{
              background: 'rgba(56, 189, 248, 0.16)',
              color: '#38bdf8',
              padding: '1px 6px',
              borderRadius: 10,
              fontSize: 10,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            {totalCount}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => addRow(true)}
            style={{
              height: 22,
              padding: '0 7px',
              borderRadius: 4,
              background: 'rgba(16, 185, 129, 0.2)',
              border: '1px solid rgba(16, 185, 129, 0.48)',
              color: '#6ee7b7',
              fontSize: 10.5,
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
            title="在当前表格中新增一条任务"
          >
            <Plus size={11} />
            <span>新任务</span>
          </button>

          <button
            type="button"
            onClick={toggleLeftSidebar}
            className="ghost"
            style={{ padding: 3, color: '#94a3b8', borderRadius: 4 }}
            title="收起任务侧边栏"
          >
            <ChevronLeft size={14} />
          </button>
        </div>
      </div>

      {/* 当前批量表格切换与一键复制/改名栏（独占一行） */}
      <div
        style={{
          minHeight: 30,
          background: 'rgba(20, 24, 52, 0.72)',
          borderBottom: '1px solid #1e2246',
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '4px 8px',
          flexShrink: 0,
          minWidth: 0,
          boxSizing: 'border-box',
        }}
      >
        {isRenamingTab && currentTab ? (
          <>
            <input
              autoFocus
              value={tabRenameDraft}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setTabRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  const trimmed = tabRenameDraft.trim();
                  if (trimmed) renameTab(currentTab.id, trimmed);
                  setIsRenamingTab(false);
                } else if (e.key === 'Escape') {
                  setIsRenamingTab(false);
                }
              }}
              onBlur={() => {
                const trimmed = tabRenameDraft.trim();
                if (trimmed) renameTab(currentTab.id, trimmed);
                setIsRenamingTab(false);
              }}
              style={{
                flex: 1,
                minWidth: 0,
                height: 22,
                fontSize: 11,
                fontWeight: 600,
                background: '#0d1024',
                border: '1px solid #38bdf8',
                borderRadius: 4,
                color: '#ffffff',
                padding: '0 6px',
                outline: 'none',
              }}
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const trimmed = tabRenameDraft.trim();
                if (trimmed) renameTab(currentTab.id, trimmed);
                setIsRenamingTab(false);
              }}
              style={{
                height: 22,
                width: 22,
                padding: 0,
                borderRadius: 4,
                background: 'rgba(16, 185, 129, 0.2)',
                border: '1px solid rgba(16, 185, 129, 0.45)',
                color: '#34d399',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              title="保存名称 (Enter)"
            >
              <Check size={11} />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setIsRenamingTab(false)}
              style={{
                height: 22,
                width: 22,
                padding: 0,
                borderRadius: 4,
                background: 'rgba(148, 163, 184, 0.14)',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                color: '#94a3b8',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              title="取消重命名 (Esc)"
            >
              <X size={11} />
            </button>
          </>
        ) : (
          <>
            <select
              value={currentTab?.id || ''}
              onChange={(e) => setActiveTab(e.target.value)}
              style={{
                flex: 1,
                minWidth: 0,
                height: 24,
                lineHeight: '22px',
                fontSize: 11,
                fontWeight: 600,
                background: '#11142b',
                border: '1px solid rgba(56, 189, 248, 0.28)',
                borderRadius: 4,
                color: '#e2e8f0',
                padding: '0 4px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title="切换当前编辑的批量工作表"
            >
              {project.tabs.map((t, i) => (
                <option key={t.id} value={t.id}>
                  #{i + 1} {t.name}{/[（(]\d+[条行][）)]/.test(t.name) ? '' : ` (${t.rows.length}行)`}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                if (!currentTab) return;
                setTabRenameDraft(currentTab.name);
                setIsRenamingTab(true);
              }}
              style={{
                height: 22,
                width: 22,
                padding: 0,
                borderRadius: 4,
                background: 'rgba(148, 163, 184, 0.12)',
                border: '1px solid rgba(148, 163, 184, 0.28)',
                color: '#cbd5e1',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              title="重命名当前批量表格"
            >
              <Pencil size={10} />
            </button>

            <button
              type="button"
              onClick={() => {
                if (!currentTab) return;
                duplicateTab(currentTab.id);
                setTabCopyTip(true);
                setTimeout(() => setTabCopyTip(false), 1600);
              }}
              style={{
                ...NEUTRAL_BTN,
                width: 22,
                padding: 0,
                ...(tabCopyTip ? SUCCESS_BTN : {}),
              }}
              title={
                tabCopyTip
                  ? '已复制出新表格'
                  : `复制当前批量表格「${currentTab?.name || ''}」（完整保留全部行、分屏与覆层参数）`
              }
            >
              {tabCopyTip ? <Check size={10.5} /> : <Copy size={10} />}
            </button>

            <button
              type="button"
              onClick={() => addTab(undefined, currentTab?.layout || 'split2')}
              style={{ ...NEUTRAL_BTN, padding: '0 6px' }}
              title="新建一张空白批量表格（会开新表，非新增任务行）"
            >
              <FilePlus2 size={10} />
              <span>新表</span>
            </button>
          </>
        )}
      </div>

      {/* 勾选 / 筛选 / 批量操作工具区（flex-wrap + minWidth:0，窄栏下不重叠） */}
      <div
        style={{
          background: 'rgba(0, 0, 0, 0.18)',
          borderBottom: '1px solid #1e2246',
          padding: '6px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          flexShrink: 0,
          minWidth: 0,
          fontSize: 11,
          boxSizing: 'border-box',
        }}
      >
        {/* 行 1：☐ 全选 · 范围 [输入] 勾选 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', minWidth: 0 }}>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
              color: '#cbd5e1',
              flexShrink: 0,
              whiteSpace: 'nowrap',
            }}
            title="全选或取消全选当前批次的所有任务（用于批量导出）"
          >
            <input
              type="checkbox"
              checked={isAllSelected}
              ref={(el) => {
                if (el) el.indeterminate = selectedRowIds.length > 0 && !isAllSelected;
              }}
              onChange={(e) => selectAllRows(e.target.checked)}
              style={{ accentColor: ACCENT, cursor: 'pointer', width: 13, height: 13, margin: 0 }}
            />
            <span style={{ fontSize: 11 }}>全选</span>
          </label>
          <span style={{ color: '#475569', flexShrink: 0 }}>·</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: '1 1 110px', minWidth: 0 }}>
            <span
              style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, flexShrink: 0 }}
              title="按任务编号范围批量勾选"
            >
              范围
            </span>
            <input
              type="text"
              value={rangeInput}
              onChange={(e) => setRangeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  handleApplyRange();
                }
              }}
              placeholder="1-10 或 1,3,5"
              style={{
                flex: 1,
                minWidth: 0,
                height: 20,
                fontSize: 10,
                padding: '0 5px',
                background: '#131630',
                color: '#e2e8f0',
                border: '1px solid #2d3466',
                borderRadius: 3,
                outline: 'none',
              }}
              title="输入任务编号范围（如 1-10 或 1, 3, 5-8），按回车立即批量勾选"
            />
            {rangeInput && (
              <button
                type="button"
                onClick={() => setRangeInput('')}
                className="ghost"
                style={{ height: 20, padding: '0 3px', fontSize: 10, color: '#94a3b8', flexShrink: 0 }}
                title="清空输入框"
              >
                ✕
              </button>
            )}
            <button
              type="button"
              onClick={handleApplyRange}
              disabled={!rangeInput.trim()}
              style={{
                height: 20,
                padding: '0 6px',
                fontSize: 10,
                fontWeight: 600,
                background: rangeInput.trim() ? ACCENT_BG : 'rgba(255, 255, 255, 0.05)',
                color: rangeInput.trim() ? ACCENT : '#64748b',
                border: rangeInput.trim() ? `1px solid ${ACCENT}` : '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: 3,
                cursor: rangeInput.trim() ? 'pointer' : 'not-allowed',
                flexShrink: 0,
              }}
              title="点击批量勾选指定范围"
            >
              勾选
            </button>
          </div>
        </div>

        {/* 行 2：排版筛选 chips：全部 N · 三屏 N · 双屏 N · 对播 N … + 反选 / 清空 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', minWidth: 0 }}>
          {(() => {
            const chipStyle = (on: boolean, partial: boolean): React.CSSProperties => ({
              height: 18,
              padding: '0 5px',
              fontSize: 9.5,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              borderRadius: 9,
              cursor: 'pointer',
              fontWeight: on ? 700 : 500,
              background: on ? ACCENT_BG : 'rgba(255, 255, 255, 0.04)',
              color: on ? ACCENT : partial ? '#e2e8f0' : '#cbd5e1',
              border: on
                ? `1px solid ${ACCENT}`
                : partial
                  ? '1px dashed rgba(56, 189, 248, 0.55)'
                  : '1px solid rgba(255, 255, 255, 0.1)',
              transition: 'all 0.12s ease',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            });
            const isPartialAll = selectedRowIds.length > 0 && !isAllSelected;
            return (
              <>
                <button
                  type="button"
                  onClick={() => selectAllRows(!isAllSelected)}
                  style={chipStyle(isAllSelected, isPartialAll)}
                  title={`一键勾选全部任务 (${totalCount} 行)${isAllSelected ? ' [已全选，点击取消]' : ''}`}
                >
                  <span>全部</span>
                  <span style={{ opacity: 0.75, fontSize: 8.5 }}>{totalCount}</span>
                </button>
                {layoutStats
                  .filter((s) => s.count > 0)
                  .map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={(e) => {
                        const mode = e.shiftKey || e.ctrlKey || e.metaKey ? 'add' : s.isAllSelected ? 'remove' : 'replace';
                        if (mode === 'remove') {
                          const idsToRemove = new Set(
                            rows.filter((r) => (r.layout || currentTab?.layout || 'split2') === s.key).map((r) => r.id)
                          );
                          setSelectedRows(selectedRowIds.filter((id) => !idsToRemove.has(id)));
                        } else {
                          selectRowsByLayout(s.key, mode);
                        }
                      }}
                      style={chipStyle(s.isAllSelected, s.isPartial)}
                      title={`一键勾选全部「${s.label}」排版 (${s.count} 行${s.selectedCount > 0 ? `，已勾选 ${s.selectedCount}` : ''})${s.isAllSelected ? ' [已全选，点击取消]' : ''}，按住 Shift 点击可追加勾选`}
                    >
                      <span>{s.label}</span>
                      <span style={{ opacity: 0.75, fontSize: 8.5 }}>{s.count}</span>
                    </button>
                  ))}
              </>
            );
          })()}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 2, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => invertSelection()}
              className="ghost"
              style={{ height: 18, padding: '0 4px', fontSize: 9.5, color: '#94a3b8' }}
              title="反选任务勾选状态"
            >
              反选
            </button>
            {selectedRowIds.length > 0 && (
              <button
                type="button"
                onClick={() => selectAllRows(false)}
                className="ghost"
                style={{ height: 18, padding: '0 4px', fontSize: 9.5, color: '#94a3b8' }}
                title="清空勾选"
              >
                清空
              </button>
            )}
          </div>
        </div>

        {/* 行 3：批量操作按钮 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', minWidth: 0 }}>
          <button
            type="button"
            onClick={() => {
              if (selectedRowIds.length > 0) {
                void quickShuffleSubVideos({ allRows: true });
              } else if (activeRowId) {
                void quickShuffleSubVideos({ rowId: activeRowId, slotKey: null });
              }
            }}
            className="ghost"
            style={NEUTRAL_BTN}
            title={
              selectedRowIds.length > 0
                ? `批量为勾选的 ${selectedRowIds.length} 个任务随机刷新全部副视频`
                : '随机刷新当前选中任务的全部副视频'
            }
          >
            <Shuffle size={10} />
            <span>换副屏</span>
          </button>

          <button
            type="button"
            onClick={handleQuickPunctuate}
            className="ghost"
            style={{ ...NEUTRAL_BTN, ...(punctTip ? SUCCESS_BTN : {}) }}
            title={
              selectedRowIds.length > 0
                ? `一键为已勾选的 ${selectedRowIds.length} 行标题智能补全问号与分句标点`
                : '一键为全表所有标题智能补全问号与分句标点（有勾选行时仅处理勾选行）'
            }
          >
            <Sparkles size={10} />
            <span>{punctTip || '补标点'}</span>
          </button>

          <button
            type="button"
            onClick={handleDuplicateSelected}
            className="ghost"
            style={NEUTRAL_BTN}
            title="批量复制选中的任务生成副本"
          >
            <Copy size={10} />
            <span>复制行</span>
          </button>

          {selectedRowIds.length > 0 && (
            <span
              style={{ marginLeft: 'auto', fontSize: 10, color: ACCENT, fontWeight: 600, whiteSpace: 'nowrap' }}
              title="当前已勾选的任务数"
            >
              已选 {selectedRowIds.length}
            </span>
          )}
        </div>
      </div>

      {/* 任务列表滚动区 */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '6px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        {rows.length === 0 ? (
          <div
            style={{
              padding: '24px 10px',
              textAlign: 'center',
              color: '#64748b',
              fontSize: 11,
            }}
          >
            暂无任务行，点击下方按钮添加
          </div>
        ) : (
          rows.map((row, index) => {
            const isActive = row.id === activeRowId;
            const isChecked = selectedRowSet.has(row.id);
            // 标题优先：texts.title → 主视频文件名清洗 → exportName（去表名/序号前缀）
            const title = getTaskDisplayTitle(row, currentTab?.name, index);
            const indexLabel = formatRowIndex(index);
            const effLayout: TabLayout = row.layout || currentTab?.layout || 'split2';
            const isCustom = Boolean(row.layout);
            const meta = layoutMeta(effLayout);
            // 原「自动」徽章默认隐藏；仅手动时长 / 缺主视频时显示琥珀色徽章
            const badge = getRowStatusBadge(row);
            const rowTooltip = [
              `#${indexLabel} ${title}`,
              row.exportName ? `导出名：${row.exportName}` : '',
              row.longVideo ? `主视频：${row.longVideo.split(/[\\/]/).pop()}` : '主视频：未填入',
            ]
              .filter(Boolean)
              .join('\n');

            return (
              <div
                key={row.id}
                className="lts-row"
                data-active={isActive ? 'true' : 'false'}
                onClick={(e) => {
                  toggleRowSelection(row.id, e.shiftKey, e.ctrlKey || e.metaKey, false);
                  setActiveRow(row.id);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  minWidth: 0,
                  minHeight: 26,
                  padding: '4px 6px 4px 5px',
                  borderRadius: 5,
                  boxSizing: 'border-box',
                  ...(isActive
                    ? { background: ACCENT_BG }
                    : isChecked
                      ? { background: 'rgba(56, 189, 248, 0.07)' }
                      : {}),
                  border: isActive ? `1px solid ${ACCENT}` : '1px solid rgba(255, 255, 255, 0.05)',
                  borderLeft: isActive ? `3px solid ${ACCENT}` : '3px solid transparent',
                  cursor: 'pointer',
                  transition: 'background 0.12s ease, border-color 0.12s ease',
                  ...(index >= 18
                    ? {
                        contentVisibility: 'auto' as const,
                        containIntrinsicSize: 'auto none auto 26px',
                      }
                    : {}),
                }}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleRowSelection(row.id, e.shiftKey, e.ctrlKey || e.metaKey, true);
                  }}
                  onChange={() => {}}
                  style={{ accentColor: ACCENT, width: 13, height: 13, margin: 0, cursor: 'pointer', flexShrink: 0 }}
                />

                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                    color: isActive ? ACCENT : '#64748b',
                    minWidth: 16,
                    flexShrink: 0,
                  }}
                >
                  {indexLabel}
                </span>

                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: 11,
                    fontWeight: isActive ? 600 : 400,
                    color: isActive ? '#ffffff' : '#cbd5e1',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={rowTooltip}
                >
                  {title}
                </span>

                {badge && (
                  <span
                    style={{
                      fontSize: 9,
                      lineHeight: '12px',
                      color: AMBER,
                      background: 'rgba(245, 158, 11, 0.08)',
                      border: '1px solid rgba(245, 158, 11, 0.55)',
                      padding: '0 3px',
                      borderRadius: 3,
                      fontWeight: 600,
                      flexShrink: 0,
                      whiteSpace: 'nowrap',
                    }}
                    title={badge.tooltip}
                  >
                    {badge.text}
                  </span>
                )}

                {effLayout !== 'single' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void quickShuffleSubVideos({ rowId: row.id, slotKey: null });
                    }}
                    className="ghost lts-shuffle"
                    style={{
                      padding: '0 2px',
                      borderRadius: 3,
                      fontSize: 10,
                      lineHeight: '14px',
                      background: 'transparent',
                      border: '1px solid transparent',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                    title="随机更换本任务的全部副视频"
                  >
                    🎲
                  </button>
                )}

                <span
                  className="lts-glyph"
                  onClick={(e) => {
                    e.stopPropagation();
                    selectRowsByLayout(effLayout, e.shiftKey || e.ctrlKey || e.metaKey ? 'add' : 'replace');
                  }}
                  style={{
                    fontSize: 10,
                    lineHeight: '14px',
                    minWidth: 18,
                    textAlign: 'center',
                    color: isActive ? '#cbd5e1' : '#7c85a6',
                    border: isCustom ? '1px solid rgba(148, 163, 184, 0.35)' : '1px solid transparent',
                    borderRadius: 3,
                    padding: '0 2px',
                    cursor: 'pointer',
                    flexShrink: 0,
                    whiteSpace: 'nowrap',
                  }}
                  title={`排版：${meta.label}${isCustom ? '（📌 本行独立设置，不跟随表格默认）' : '（跟随表格默认）'}。点击批量勾选所有「${meta.label}」排版任务，Shift 点击追加勾选`}
                >
                  {meta.glyph}
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* 底部快速添加与删除 */}
      <div
        style={{
          height: 36,
          background: 'rgba(0, 0, 0, 0.25)',
          borderTop: '1px solid #1e2246',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '0 8px',
          flexShrink: 0,
        }}
      >
        <button
          onClick={() => addRow(true)}
          style={{
            flex: 1,
            height: 25,
            borderRadius: 4,
            background: 'rgba(16, 185, 129, 0.18)',
            border: '1px solid rgba(16, 185, 129, 0.42)',
            color: '#6ee7b7',
            fontSize: 11,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            cursor: 'pointer',
          }}
          title="新增任务行"
        >
          <Plus size={12} />
          <span>添加任务</span>
        </button>

        {selectedRowIds.length > 0 && (
          <button
            onClick={() => {
              if (confirm(`确定删除选中的 ${selectedRowIds.length} 个任务行吗？`)) {
                deleteRows(selectedRowIds);
              }
            }}
            style={{
              height: 25,
              padding: '0 8px',
              borderRadius: 4,
              background: 'rgba(239, 68, 68, 0.18)',
              border: '1px solid rgba(239, 68, 68, 0.42)',
              color: '#fca5a5',
              fontSize: 11,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
            title="删除选中的任务行"
          >
            <Trash2 size={12} />
          </button>
        )}
      </div>
    </div>
  );
};
