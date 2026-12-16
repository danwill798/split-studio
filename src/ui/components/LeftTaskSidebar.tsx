import React, { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import { CanvasRatio, TabLayout } from '../../shared/types.js';
import {
  ListOrdered,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Copy,
  Trash2,
  Plus,
  FilePlus2,
  Shuffle,
  Pencil,
  Check,
  X,
  Sparkles,
  MoreHorizontal,
} from 'lucide-react';
import {
  buildSidebarLayoutGroups,
  buildSidebarRatioGroups,
  formatRowIndex,
  getRowStatusBadge,
  getTaskDisplayTitle,
  layoutMeta,
  resolveRowLayoutGroupMeta,
} from './tasklist/taskListDisplay.js';
import { BatchAddRowsPopover } from './tasklist/BatchAddRowsPopover.js';

// 左侧任务栏：中性默认色，天蓝用于选中/激活，翡翠绿用于新增，珊瑚红用于删除，琥珀色用于状态徽章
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
.lts-row { background: rgba(255, 255, 255, 0.025); }
.lts-row:hover { background: rgba(255, 255, 255, 0.06); }
.lts-row .lts-row-meta { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }
.lts-row .lts-hover-ops { display: none; align-items: center; gap: 2px; flex-shrink: 0; }
.lts-row:hover .lts-hover-ops,
.lts-row:focus-within .lts-hover-ops { display: inline-flex; }
.lts-row:hover .lts-row-meta,
.lts-row:focus-within .lts-row-meta { display: none; }
.lts-hover-btn {
  height: 18px;
  width: 18px;
  padding: 0;
  border-radius: 3px;
  background: transparent;
  border: 1px solid transparent;
  color: #94a3b8;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}
.lts-hover-btn:hover { background: rgba(255, 255, 255, 0.12); color: #f8fafc; }
.lts-hover-btn.danger { color: #fca5a5; }
.lts-hover-btn.danger:hover { background: rgba(239, 68, 68, 0.25); color: #fee2e2; }
.lts-glyph:hover { color: #e2e8f0 !important; border-color: rgba(255, 255, 255, 0.28) !important; }
.lts-menu-item {
  width: 100%;
  padding: 6px 8px;
  border-radius: 5px;
  background: transparent;
  border: none;
  color: #cbd5e1;
  font-size: 11px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 7px;
  text-align: left;
  cursor: pointer;
}
.lts-menu-item:hover:not(:disabled) { background: rgba(56, 189, 248, 0.14); color: #f8fafc; }
.lts-menu-item.danger { color: #fca5a5; }
.lts-menu-item.danger:hover:not(:disabled) { background: rgba(239, 68, 68, 0.16); color: #fecaca; }
.lts-menu-item:disabled { opacity: 0.42; cursor: not-allowed; }
`;

export const LeftTaskSidebar: React.FC = () => {
  const {
    project,
    customGridPresets,
    activeTabId,
    setActiveTab,
    addTab,
    duplicateTab,
    renameTab,
    deleteTab,
    activeRowId,
    setActiveRow,
    selectedRowIds,
    toggleRowSelection,
    selectAllRows,
    duplicateRow,
    deleteRows,
    addRows,
    undo,
    canUndo,
    openDialog,
    isLeftSidebarCollapsed,
    toggleLeftSidebar,
    quickShuffleSubVideos,
    batchSmartPunctuateTitles,
    setSelectedRows,
    selectRowsByRatio,
    selectRowsByRange,
    invertSelection,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      customGridPresets: s.customGridPresets,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      addTab: s.addTab,
      duplicateTab: s.duplicateTab,
      renameTab: s.renameTab,
      deleteTab: s.deleteTab,
      activeRowId: s.activeRowId,
      setActiveRow: s.setActiveRow,
      selectedRowIds: s.selectedRowIds,
      toggleRowSelection: s.toggleRowSelection,
      selectAllRows: s.selectAllRows,
      duplicateRow: s.duplicateRow,
      deleteRows: s.deleteRows,
      addRows: s.addRows,
      undo: s.undo,
      canUndo: s.canUndo,
      openDialog: s.openDialog,
      isLeftSidebarCollapsed: s.isLeftSidebarCollapsed,
      toggleLeftSidebar: s.toggleLeftSidebar,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
      batchSmartPunctuateTitles: s.batchSmartPunctuateTitles,
      setSelectedRows: s.setSelectedRows,
      selectRowsByRatio: s.selectRowsByRatio,
      selectRowsByRange: s.selectRowsByRange,
      invertSelection: s.invertSelection,
    }))
  );

  const [rangeInput, setRangeInput] = useState('');
  const [punctTip, setPunctTip] = useState('');
  const [isRenamingTab, setIsRenamingTab] = useState(false);
  const [tabRenameDraft, setTabRenameDraft] = useState('');
  const [sheetMenuOpen, setSheetMenuOpen] = useState(false);
  const [confirmDeleteSheet, setConfirmDeleteSheet] = useState(false);
  const [sheetMenuPos, setSheetMenuPos] = useState<{ left: number; top: number }>({ left: 60, top: 76 });
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);
  const [batchPopoverOpen, setBatchPopoverOpen] = useState(false);
  const [freshRowIds, setFreshRowIds] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{ text: string; undoable?: boolean } | null>(null);

  const sheetMoreBtnRef = useRef<HTMLButtonElement>(null);
  const sheetMenuRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const rowListRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const freshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (text: string, undoable = false) => {
    setToast({ text, undoable });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3600);
  };

  const flashFreshRows = (ids: string[]) => {
    if (ids.length === 0) return;
    setFreshRowIds(new Set(ids));
    if (freshTimerRef.current) clearTimeout(freshTimerRef.current);
    freshTimerRef.current = setTimeout(() => {
      setFreshRowIds(new Set());
      freshTimerRef.current = null;
    }, 1800);
    const firstId = ids[0];
    requestAnimationFrame(() => {
      const el = rowListRef.current?.querySelector(`[data-row-id="${firstId}"]`) as HTMLElement | null;
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (freshTimerRef.current) clearTimeout(freshTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setIsRenamingTab(false);
    setSheetMenuOpen(false);
    setConfirmDeleteSheet(false);
    setConfirmDeleteSelected(false);
  }, [activeTabId]);

  useEffect(() => {
    if (selectedRowIds.length === 0) {
      setConfirmDeleteSelected(false);
    }
  }, [selectedRowIds.length]);

  useLayoutEffect(() => {
    if (!sheetMenuOpen) return;
    const updatePos = () => {
      const btn = sheetMoreBtnRef.current;
      if (!btn || typeof window === 'undefined') return;
      const rect = btn.getBoundingClientRect();
      const menuW = 178;
      const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.right - menuW));
      const top = Math.min(window.innerHeight - 160, rect.bottom + 5);
      setSheetMenuPos({ left, top });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [sheetMenuOpen]);

  useEffect(() => {
    if (!sheetMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (sheetMenuRef.current?.contains(target) || sheetMoreBtnRef.current?.contains(target)) return;
      setSheetMenuOpen(false);
      setConfirmDeleteSheet(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSheetMenuOpen(false);
        setConfirmDeleteSheet(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [sheetMenuOpen]);

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rows = currentTab?.rows || [];
  const totalCount = rows.length;
  const activeRowIndex = rows.findIndex((r) => r.id === activeRowId);
  const isAllSelected = totalCount > 0 && selectedRowIds.length === totalCount;

  const handleQuickPunctuate = () => {
    const targetIds = selectedRowIds.length > 0 ? selectedRowIds : null;
    const count = batchSmartPunctuateTitles(targetIds);
    setPunctTip(count > 0 ? `补${count}行✔` : '已完整');
    setTimeout(() => setPunctTip(''), 2000);
  };

  const handleApplyRange = () => {
    if (!rangeInput.trim()) return;
    const count = selectRowsByRange(rangeInput, 'replace');
    if (count === 0) {
      showToast(`无效行号（当前 1~${rows.length}）`, false);
    } else {
      showToast(`已勾选 ${count} 行`, false);
    }
  };

  const mergedCustomGridPresets = useMemo(() => {
    const map = new Map<string, (typeof customGridPresets)[number]>();
    for (const gp of customGridPresets || []) {
      if (gp?.id) map.set(gp.id, gp);
    }
    for (const gp of project.customGridPresets || []) {
      if (gp?.id && !map.has(gp.id)) map.set(gp.id, gp);
    }
    return Array.from(map.values());
  }, [customGridPresets, project.customGridPresets]);

  const selectedRowSet = useMemo(() => new Set(selectedRowIds), [selectedRowIds]);

  const layoutGroups = useMemo(
    () =>
      buildSidebarLayoutGroups(rows, {
        tabLayout: currentTab?.layout,
        tabGridLayout: currentTab?.gridLayout,
        tabCanvasRatio: currentTab?.canvasRatio,
        defaultCanvasRatio: project.defaults?.canvasRatio,
        customGridPresets: mergedCustomGridPresets,
        selectedRowSet,
      }),
    [
      rows,
      currentTab?.layout,
      currentTab?.gridLayout,
      currentTab?.canvasRatio,
      project.defaults?.canvasRatio,
      mergedCustomGridPresets,
      selectedRowSet,
    ]
  );

  const ratioGroups = useMemo(
    () =>
      buildSidebarRatioGroups(rows, {
        tabCanvasRatio: currentTab?.canvasRatio,
        defaultCanvasRatio: project.defaults.canvasRatio,
        selectedRowSet,
      }),
    [rows, currentTab?.canvasRatio, project.defaults.canvasRatio, selectedRowSet]
  );

  const hasMixedRatios = ratioGroups.length >= 2;

  const selectGroupRows = (
    groupRowIds: string[],
    isAllGroupSelected: boolean,
    additive: boolean
  ) => {
    const idSet = new Set(groupRowIds);
    if (additive) {
      if (isAllGroupSelected) {
        setSelectedRows(selectedRowIds.filter((id) => !idSet.has(id)));
      } else {
        const next = new Set(selectedRowIds);
        for (const id of groupRowIds) next.add(id);
        setSelectedRows(Array.from(next));
      }
      return;
    }
    if (isAllGroupSelected && selectedRowIds.length === groupRowIds.length) {
      setSelectedRows([]);
    } else if (isAllGroupSelected) {
      setSelectedRows(selectedRowIds.filter((id) => !idSet.has(id)));
    } else {
      setSelectedRows(groupRowIds);
    }
  };

  const handleDuplicateSelected = () => {
    if (selectedRowIds.length > 0) {
      const count = selectedRowIds.length;
      selectedRowIds.forEach((id) => duplicateRow(id));
      showToast(`已复制所选 ${count} 行`, true);
    } else if (activeRowId) {
      const idx = rows.findIndex((r) => r.id === activeRowId);
      duplicateRow(activeRowId);
      showToast(idx >= 0 ? `已复制第 ${idx + 1} 行` : '已复制当前行', true);
    } else if (rows[0]) {
      duplicateRow(rows[0].id);
      showToast('已复制第 1 行', true);
    }
  };

  const handleAddRows = (opts: { count: number; position: 'end' | 'after'; inheritCurrent: boolean }) => {
    const insertedIds = addRows(opts.count, {
      inheritCurrent: opts.inheritCurrent,
      position: opts.position,
    });
    if (insertedIds.length > 0) {
      flashFreshRows(insertedIds);
      showToast(`已新增 ${insertedIds.length} 行（共 ${totalCount + insertedIds.length} 行）`, true);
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
        title="点击展开左侧工作表与任务栏"
      >
        <ChevronRight size={14} color="#38bdf8" />
        <span style={{ writingMode: 'vertical-rl', letterSpacing: 3, fontWeight: 600, color: '#38bdf8' }}>
          工作表 ({totalCount})
        </span>
      </div>
    );
  }

  return (
    <div
      style={{
        width: 236,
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

      {/* ═══════════════ Zone 1：工作表（批次）专属区 ═══════════════ */}
      <div
        style={{
          height: 36,
          background: 'rgba(0, 0, 0, 0.28)',
          borderBottom: '1px solid #1e2246',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 6px 0 10px',
          gap: 5,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
          <ListOrdered size={13} color="#38bdf8" style={{ flexShrink: 0 }} />
          <span style={{ fontSize: 12, fontWeight: 700, color: '#f1f5f9', whiteSpace: 'nowrap' }}>工作表</span>
          <span
            style={{
              background: 'rgba(56, 189, 248, 0.16)',
              color: '#38bdf8',
              padding: '1px 6px',
              borderRadius: 10,
              fontSize: 10,
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              flexShrink: 0,
            }}
          >
            {totalCount}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => {
              addTab(undefined, currentTab?.layout || 'split2');
              showToast('已新建空白工作表', true);
            }}
            style={{ ...NEUTRAL_BTN, padding: '0 7px' }}
            title="新建一张空白批量工作表"
          >
            <FilePlus2 size={10.5} />
            <span>新表</span>
          </button>

          <button
            ref={sheetMoreBtnRef}
            type="button"
            onClick={() => {
              setBatchPopoverOpen(false);
              setSheetMenuOpen((v) => !v);
              setConfirmDeleteSheet(false);
            }}
            style={{
              ...NEUTRAL_BTN,
              width: 22,
              padding: 0,
              ...(sheetMenuOpen
                ? { borderColor: '#38bdf8', color: '#7dd3fc', background: 'rgba(56, 189, 248, 0.16)' }
                : {}),
            }}
            title="当前工作表更多操作（重命名 / 复制整张表 / 删除此表）"
          >
            <MoreHorizontal size={12} />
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

      {/* 工作表整行切换器 / 内联重命名 */}
      <div
        style={{
          minHeight: 32,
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
                height: 24,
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
                height: 24,
                width: 24,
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
                height: 24,
                width: 24,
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
          <select
            value={currentTab?.id || ''}
            onChange={(e) => setActiveTab(e.target.value)}
            style={{
              flex: 1,
              minWidth: 0,
              height: 25,
              lineHeight: '23px',
              fontSize: 11,
              fontWeight: 600,
              background: '#11142b',
              border: '1px solid rgba(56, 189, 248, 0.28)',
              borderRadius: 5,
              color: '#f1f5f9',
              padding: '0 6px',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title="切换当前编辑的批量工作表"
          >
            {project.tabs.map((t, i) => (
              <option key={t.id} value={t.id}>
                #{i + 1} {t.name}
                {/[（(]\d+[条行][）)]/.test(t.name) ? '' : ` (${t.rows.length}行)`}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* 工作表「⋯」浮动操作菜单 */}
      {sheetMenuOpen && currentTab && (
        <div
          ref={sheetMenuRef}
          style={{
            position: 'fixed',
            left: sheetMenuPos.left,
            top: sheetMenuPos.top,
            width: 178,
            zIndex: 9999,
            padding: 6,
            borderRadius: 8,
            background: '#10142c',
            border: '1px solid rgba(56, 189, 248, 0.42)',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.72)',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <div
            style={{
              padding: '3px 8px 4px',
              fontSize: 9.5,
              fontWeight: 600,
              color: '#64748b',
              letterSpacing: 0.4,
            }}
          >
            当前工作表操作
          </div>
          <button
            type="button"
            className="lts-menu-item"
            onClick={() => {
              setSheetMenuOpen(false);
              setTabRenameDraft(currentTab.name);
              setIsRenamingTab(true);
            }}
          >
            <Pencil size={11} />
            <span>重命名此表</span>
          </button>
          <button
            type="button"
            className="lts-menu-item"
            onClick={() => {
              setSheetMenuOpen(false);
              duplicateTab(currentTab.id);
              showToast(`已复制整张表「${currentTab.name}」`, true);
            }}
          >
            <Copy size={11} />
            <span>复制整张表</span>
          </button>
          <div style={{ margin: '4px 2px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }} />
          {!confirmDeleteSheet ? (
            <button
              type="button"
              className="lts-menu-item danger"
              disabled={project.tabs.length <= 1}
              title={project.tabs.length <= 1 ? '至少保留 1 张工作表' : `删除工作表「${currentTab.name}」`}
              onClick={() => setConfirmDeleteSheet(true)}
            >
              <Trash2 size={11} />
              <span>删除此工作表</span>
            </button>
          ) : (
            <div
              style={{
                padding: '6px 8px',
                borderRadius: 6,
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.32)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontSize: 10.5, color: '#fecaca', lineHeight: 1.35 }}>
                确定删除「{currentTab.name}」？
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSheet(false)}
                  style={{ ...NEUTRAL_BTN, flex: 1, height: 22 }}
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const name = currentTab.name;
                    setSheetMenuOpen(false);
                    setConfirmDeleteSheet(false);
                    deleteTab(currentTab.id);
                    showToast(`已删除工作表「${name}」`, true);
                  }}
                  style={{
                    flex: 1,
                    height: 22,
                    borderRadius: 4,
                    background: '#dc2626',
                    border: 'none',
                    color: '#ffffff',
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  确认删表
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══════════════ Zone 2：勾选与快选区（去重） ═══════════════ */}
      <div
        style={{
          background: 'rgba(0, 0, 0, 0.18)',
          borderBottom: '1px solid #1e2246',
          padding: '6px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
          flexShrink: 0,
          minWidth: 0,
          fontSize: 11,
          boxSizing: 'border-box',
        }}
      >
        {/* 行 1：☐ 全选 + 紧凑范围输入 + 反选 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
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
            title="全选或取消全选当前工作表的全部任务"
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

          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              background: '#131630',
              border: '1px solid #2d3466',
              borderRadius: 4,
              overflow: 'hidden',
            }}
          >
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
                background: 'transparent',
                color: '#e2e8f0',
                border: 'none',
                outline: 'none',
              }}
              title="输入任务编号范围（如 1-10 或 1, 3, 5-8），回车立即勾选"
            />
            {rangeInput && (
              <button
                type="button"
                onClick={() => setRangeInput('')}
                style={{
                  height: 20,
                  padding: '0 3px',
                  fontSize: 9.5,
                  color: '#94a3b8',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
                title="清空输入"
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
                background: rangeInput.trim() ? ACCENT_BG : 'transparent',
                color: rangeInput.trim() ? ACCENT : '#64748b',
                border: 'none',
                borderLeft: '1px solid #2d3466',
                cursor: rangeInput.trim() ? 'pointer' : 'not-allowed',
                flexShrink: 0,
              }}
              title="按范围批量勾选"
            >
              选
            </button>
          </div>

          <button
            type="button"
            onClick={() => invertSelection()}
            className="ghost"
            style={{ height: 20, padding: '0 4px', fontSize: 10, color: '#94a3b8', flexShrink: 0 }}
            title="反选当前勾选状态"
          >
            反选
          </button>
        </div>

        {/* 行 2：排版快选 chips（已移除与「全选」重复的「全部 N」） */}
        {layoutGroups.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', minWidth: 0 }}>
            {layoutGroups.map((g) => {
              const accentTone = g.isCustomPreset ? 'amber' : 'sky';
              const toneColor = accentTone === 'amber' ? '#fbbf24' : ACCENT;
              const toneBg = accentTone === 'amber' ? 'rgba(245, 158, 11, 0.18)' : ACCENT_BG;
              const toneBorder =
                accentTone === 'amber' ? 'rgba(245, 158, 11, 0.45)' : 'rgba(56, 189, 248, 0.55)';
              return (
                <button
                  key={g.key}
                  type="button"
                  onClick={(e) => {
                    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
                    selectGroupRows(g.rowIds, g.isAllSelected, additive);
                  }}
                  style={{
                    height: 19,
                    padding: '0 6px',
                    fontSize: 9.5,
                    maxWidth: 138,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    borderRadius: 9,
                    cursor: 'pointer',
                    fontWeight: g.isAllSelected ? 700 : 500,
                    background: g.isAllSelected
                      ? toneBg
                      : accentTone === 'amber'
                      ? 'rgba(245, 158, 11, 0.06)'
                      : 'rgba(255, 255, 255, 0.04)',
                    color: g.isAllSelected
                      ? toneColor
                      : g.isPartial
                      ? '#e2e8f0'
                      : accentTone === 'amber'
                      ? '#fde68a'
                      : '#cbd5e1',
                    border: g.isAllSelected
                      ? `1px solid ${toneColor}`
                      : g.isPartial
                      ? `1px dashed ${toneBorder}`
                      : accentTone === 'amber'
                      ? '1px solid rgba(245, 158, 11, 0.25)'
                      : '1px solid rgba(255, 255, 255, 0.1)',
                    transition: 'all 0.12s ease',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                  title={`一键勾选「${g.fullLabel}」(${g.count} 行${g.selectedCount > 0 ? `，已勾选 ${g.selectedCount}` : ''})；按住 Shift 点击可追加/移除`}
                >
                  {g.isCustomPreset && (
                    <span style={{ fontSize: 8, opacity: 0.9, flexShrink: 0 }}>★</span>
                  )}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {g.label}
                  </span>
                  <span style={{ opacity: 0.75, fontSize: 8.5, flexShrink: 0 }}>{g.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* 行 2.5：画幅快选 chips（仅混排 >= 2 种画幅时自动展示，全表单一画幅自动隐藏） */}
        {hasMixedRatios && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', minWidth: 0 }}>
            <span
              style={{
                fontSize: 9,
                color: '#64748b',
                fontWeight: 600,
                paddingRight: 2,
                flexShrink: 0,
              }}
            >
              画幅
            </span>
            {ratioGroups.map((rg) => (
              <button
                key={rg.ratio}
                type="button"
                onClick={(e) => {
                  const additive = e.shiftKey || e.ctrlKey || e.metaKey;
                  if (additive) {
                    selectGroupRows(rg.rowIds, rg.isAllSelected, true);
                  } else if (rg.isAllSelected) {
                    selectGroupRows(rg.rowIds, true, false);
                  } else {
                    selectRowsByRatio(rg.ratio, 'replace');
                  }
                }}
                style={{
                  height: 17,
                  padding: '0 6px',
                  fontSize: 9,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  borderRadius: 4,
                  cursor: 'pointer',
                  fontWeight: rg.isAllSelected ? 700 : 500,
                  background: rg.isAllSelected
                    ? 'rgba(45, 212, 191, 0.16)'
                    : 'rgba(255, 255, 255, 0.03)',
                  color: rg.isAllSelected ? '#2dd4bf' : rg.isPartial ? '#e2e8f0' : '#94a3b8',
                  border: rg.isAllSelected
                    ? '1px solid #2dd4bf'
                    : rg.isPartial
                    ? '1px dashed rgba(45, 212, 191, 0.5)'
                    : '1px solid rgba(255, 255, 255, 0.09)',
                  transition: 'all 0.12s ease',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
                title={`一键勾选全部「${rg.ratio}」画幅任务 (${rg.count} 行)；按住 Shift 点击可追加/移除`}
              >
                <span>{rg.label}</span>
                <span style={{ opacity: 0.75, fontSize: 8.5 }}>{rg.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ═══════════════ Zone 3：行操作条（常态 vs 多选态） ═══════════════ */}
      {selectedRowIds.length === 0 ? (
        <div
          style={{
            padding: '5px 8px',
            borderBottom: '1px solid #1e2246',
            background: 'rgba(0, 0, 0, 0.14)',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (activeRowId) void quickShuffleSubVideos({ rowId: activeRowId, slotKey: null });
            }}
            style={{ ...NEUTRAL_BTN, flex: 1 }}
            title="随机刷新当前选中任务的全部副视频"
          >
            <Shuffle size={10} />
            <span>换副屏</span>
          </button>

          <button
            type="button"
            onClick={handleQuickPunctuate}
            style={{ ...NEUTRAL_BTN, flex: 1, ...(punctTip ? SUCCESS_BTN : {}) }}
            title="一键为全表所有标题智能补全问号与分句标点"
          >
            <Sparkles size={10} />
            <span>{punctTip || '补标点'}</span>
          </button>

          <button
            type="button"
            onClick={handleDuplicateSelected}
            style={{ ...NEUTRAL_BTN, flex: 1 }}
            title="复制当前激活的任务行生成副本"
          >
            <Copy size={10} />
            <span>复制当前</span>
          </button>
        </div>
      ) : (
        <div
          style={{
            padding: '6px 8px',
            borderBottom: '1px solid rgba(56, 189, 248, 0.3)',
            background: 'rgba(56, 189, 248, 0.11)',
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10.5 }}>
            <span style={{ fontWeight: 700, color: '#7dd3fc', fontVariantNumeric: 'tabular-nums' }}>
              已勾选 {selectedRowIds.length} 行
            </span>
            <button
              type="button"
              onClick={() => selectAllRows(false)}
              style={{
                background: 'transparent',
                border: 'none',
                padding: 0,
                fontSize: 10,
                color: '#94a3b8',
                cursor: 'pointer',
              }}
              title="取消全部勾选"
            >
              取消勾选 ✕
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              onClick={() => void quickShuffleSubVideos({ allRows: true })}
              style={{ ...NEUTRAL_BTN, padding: '0 6px' }}
              title={`批量为已勾选的 ${selectedRowIds.length} 行随机刷新副视频`}
            >
              <Shuffle size={9.5} />
              <span>换副</span>
            </button>

            <button
              type="button"
              onClick={handleQuickPunctuate}
              style={{ ...NEUTRAL_BTN, padding: '0 6px', ...(punctTip ? SUCCESS_BTN : {}) }}
              title={`批量为已勾选的 ${selectedRowIds.length} 行标题补全标点`}
            >
              <Sparkles size={9.5} />
              <span>{punctTip || '标点'}</span>
            </button>

            <button
              type="button"
              onClick={handleDuplicateSelected}
              style={{ ...NEUTRAL_BTN, padding: '0 6px' }}
              title={`批量复制已勾选的 ${selectedRowIds.length} 行`}
            >
              <Copy size={9.5} />
              <span>复制</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmDeleteSelected((v) => !v)}
              style={{
                marginLeft: 'auto',
                height: 22,
                padding: '0 7px',
                borderRadius: 4,
                background: 'rgba(239, 68, 68, 0.18)',
                border: '1px solid rgba(239, 68, 68, 0.48)',
                color: '#fca5a5',
                fontSize: 10,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
              title={`删除选中的 ${selectedRowIds.length} 个任务行`}
            >
              <Trash2 size={10} />
              <span>删 {selectedRowIds.length} 行</span>
            </button>
          </div>

          {confirmDeleteSelected && (
            <div
              style={{
                paddingTop: 5,
                borderTop: '1px solid rgba(248, 113, 113, 0.28)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                fontSize: 10,
              }}
            >
              <span style={{ color: '#fecaca', fontWeight: 500 }}>
                删除 {selectedRowIds.length} 行？
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSelected(false)}
                  style={{ ...NEUTRAL_BTN, height: 20, padding: '0 7px' }}
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const count = selectedRowIds.length;
                    deleteRows(selectedRowIds);
                    setConfirmDeleteSelected(false);
                    showToast(`已删除 ${count} 行`, true);
                  }}
                  style={{
                    height: 20,
                    padding: '0 8px',
                    borderRadius: 4,
                    background: '#dc2626',
                    border: 'none',
                    color: '#ffffff',
                    fontSize: 10,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  确认删除
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══════════════ 任务列表滚动区 ═══════════════ */}
      <div
        ref={rowListRef}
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
              lineHeight: 1.6,
            }}
          >
            暂无任务行
            <br />
            点击下方「添加任务」或「批量」创建
          </div>
        ) : (
          rows.map((row, index) => {
            const isActive = row.id === activeRowId;
            const isChecked = selectedRowSet.has(row.id);
            const isFresh = freshRowIds.has(row.id);
            const title = getTaskDisplayTitle(row, currentTab?.name, index);
            const indexLabel = formatRowIndex(index);
            const effLayout: TabLayout = row.layout || currentTab?.layout || 'split2';
            const effRatio: CanvasRatio =
              row.canvasRatio || currentTab?.canvasRatio || project.defaults.canvasRatio || '9:16';
            const isCustom = Boolean(row.layout);
            const meta = layoutMeta(effLayout);
            const rowGroupMeta = resolveRowLayoutGroupMeta(row, {
              tabLayout: currentTab?.layout,
              tabGridLayout: currentTab?.gridLayout,
              tabCanvasRatio: currentTab?.canvasRatio,
              defaultCanvasRatio: project.defaults?.canvasRatio,
              customGridPresets: mergedCustomGridPresets,
            });
            const matchedGroup = layoutGroups.find((g) => g.key === rowGroupMeta.key);
            const badge = getRowStatusBadge(row);
            const rowTooltip = [
              `#${indexLabel} ${title}`,
              `排版：${rowGroupMeta.fullLabel} · 画幅：${effRatio}`,
              row.exportName ? `导出名：${row.exportName}` : '',
              row.longVideo ? `主视频：${row.longVideo.split(/[\\/]/).pop()}` : '主视频：未填入',
            ]
              .filter(Boolean)
              .join('\n');

            return (
              <div
                key={row.id}
                data-row-id={row.id}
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
                  ...(isFresh
                    ? {
                        background: 'rgba(16, 185, 129, 0.16)',
                        border: '1px solid rgba(52, 211, 153, 0.65)',
                        borderLeft: '3px solid #34d399',
                      }
                    : isActive
                    ? {
                        background: ACCENT_BG,
                        border: `1px solid ${ACCENT}`,
                        borderLeft: `3px solid ${ACCENT}`,
                      }
                    : isChecked
                    ? {
                        background: 'rgba(56, 189, 248, 0.08)',
                        border: '1px solid rgba(56, 189, 248, 0.25)',
                        borderLeft: '3px solid transparent',
                      }
                    : {
                        border: '1px solid rgba(255, 255, 255, 0.05)',
                        borderLeft: '3px solid transparent',
                      }),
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
                    color: isFresh ? '#34d399' : isActive ? ACCENT : '#64748b',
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
                    color: isFresh
                      ? '#6ee7b7'
                      : isActive
                      ? '#ffffff'
                      : '#cbd5e1',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={rowTooltip}
                >
                  {title}
                </span>

                {/* 非悬停态：锁定标记 / 徽章 / 画幅 / 排版图标 */}
                <div className="lts-row-meta">
                  {row.locked && (
                    <span
                      aria-label="任务已锁定"
                      title="任务已锁死：批量混排、图层批量、同类应用均不可修改，点击预览顶栏锁图标解锁"
                      style={{
                        fontSize: 10,
                        lineHeight: 1,
                        flexShrink: 0,
                      }}
                    >
                      🔒
                    </span>
                  )}
                  {Array.isArray(row.customLayers) && (
                    <span
                      aria-label="图层已单独修改"
                      title="本条图层已单独修改（与所用图层模板不同）"
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: AMBER,
                        boxShadow: '0 0 0 2px rgba(245, 158, 11, 0.18)',
                        flexShrink: 0,
                      }}
                    />
                  )}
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

                  {hasMixedRatios && (
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
                        const rg = ratioGroups.find((g) => g.ratio === effRatio);
                        if (rg) {
                          selectGroupRows(rg.rowIds, rg.isAllSelected, additive);
                        } else {
                          selectRowsByRatio(effRatio, additive ? 'add' : 'replace');
                        }
                      }}
                      style={{
                        fontSize: 8.5,
                        lineHeight: '13px',
                        padding: '0 3px',
                        borderRadius: 3,
                        color: isActive ? '#5eead4' : '#64748b',
                        background: 'rgba(45, 212, 191, 0.08)',
                        border: '1px solid rgba(45, 212, 191, 0.2)',
                        fontVariantNumeric: 'tabular-nums',
                        cursor: 'pointer',
                        flexShrink: 0,
                        whiteSpace: 'nowrap',
                      }}
                      title={`画幅：${effRatio}。点击批量勾选全部 ${effRatio} 任务，Shift 点击追加`}
                    >
                      {effRatio}
                    </span>
                  )}

                  <span
                    className="lts-glyph"
                    onClick={(e) => {
                      e.stopPropagation();
                      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
                      if (matchedGroup) {
                        selectGroupRows(matchedGroup.rowIds, matchedGroup.isAllSelected, additive);
                      }
                    }}
                    style={{
                      fontSize: 10,
                      lineHeight: '14px',
                      minWidth: 18,
                      textAlign: 'center',
                      color: rowGroupMeta.isCustomPreset
                        ? '#fbbf24'
                        : isActive
                        ? '#cbd5e1'
                        : '#7c85a6',
                      border: rowGroupMeta.isCustomPreset
                        ? '1px solid rgba(245, 158, 11, 0.35)'
                        : isCustom
                        ? '1px solid rgba(148, 163, 184, 0.35)'
                        : '1px solid transparent',
                      borderRadius: 3,
                      padding: '0 2px',
                      cursor: 'pointer',
                      flexShrink: 0,
                      whiteSpace: 'nowrap',
                    }}
                    title={`排版：${rowGroupMeta.fullLabel}${isCustom ? '（本行独立设置）' : '（跟随表格默认）'}。点击批量勾选全部「${rowGroupMeta.fullLabel}」任务`}
                  >
                    {meta.glyph}
                  </span>
                </div>

                {/* 悬停态：单行快捷操作（复制 / 一键直接删 + Ctrl+Z 撤销） */}
                <div className="lts-hover-ops">
                  <button
                    type="button"
                    className="lts-hover-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      duplicateRow(row.id);
                      showToast(`已复制第 ${index + 1} 行`, true);
                    }}
                    title="复制此任务行"
                  >
                    <Copy size={10.5} />
                  </button>
                  <button
                    type="button"
                    className="lts-hover-btn danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteRows([row.id]);
                      showToast(`已删除第 ${index + 1} 行`, true);
                    }}
                    title="直接删除此行（支持 Ctrl+Z 撤销）"
                  >
                    <Trash2 size={10.5} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 侧栏内轻提示条（支持一键撤销） */}
      {toast && (
        <div
          style={{
            margin: '0 8px 6px',
            padding: '5px 8px',
            borderRadius: 6,
            background: 'rgba(6, 78, 59, 0.92)',
            border: '1px solid rgba(52, 211, 153, 0.48)',
            color: '#d1fae5',
            fontSize: 10.5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {toast.text}
          </span>
          {toast.undoable && canUndo && (
            <button
              type="button"
              onClick={() => {
                undo();
                setToast(null);
              }}
              style={{
                background: 'transparent',
                border: 'none',
                padding: 0,
                color: '#7dd3fc',
                fontSize: 10.5,
                fontWeight: 700,
                textDecoration: 'underline',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              title="撤销刚才的操作 (Ctrl+Z)"
            >
              撤销
            </button>
          )}
        </div>
      )}

      {/* ═══════════════ Zone 4：底部唯一添加区（+ 添加任务 | 批量 ▾） ═══════════════ */}
      <div
        ref={bottomBarRef}
        style={{
          height: 40,
          background: 'rgba(0, 0, 0, 0.3)',
          borderTop: '1px solid #1e2246',
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          padding: '0 8px',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          onClick={() => handleAddRows({ count: 1, position: 'end', inheritCurrent: true })}
          style={{
            flex: 1,
            height: 27,
            borderRadius: 5,
            background: 'rgba(16, 185, 129, 0.18)',
            border: '1px solid rgba(16, 185, 129, 0.46)',
            color: '#6ee7b7',
            fontSize: 11,
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
          title="继承当前排版和预设，新增 1 条任务行"
        >
          <Plus size={12} />
          <span>添加任务</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSheetMenuOpen(false);
            setBatchPopoverOpen((v) => !v);
          }}
          style={{
            height: 27,
            padding: '0 9px',
            borderRadius: 5,
            background: batchPopoverOpen ? 'rgba(56, 189, 248, 0.28)' : 'rgba(56, 189, 248, 0.15)',
            border: '1px solid rgba(56, 189, 248, 0.46)',
            color: batchPopoverOpen ? '#e0f2fe' : '#7dd3fc',
            fontSize: 11,
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 3,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
          title="批量添加多行任务（如 +10 / +20 / +50 行）"
        >
          <span>批量</span>
          <ChevronDown size={11} />
        </button>

        <BatchAddRowsPopover
          open={batchPopoverOpen}
          anchorRef={bottomBarRef}
          totalRows={totalCount}
          activeRowIndex={activeRowIndex}
          onClose={() => setBatchPopoverOpen(false)}
          onSubmit={handleAddRows}
          onOpenBulkCreate={() => openDialog('bulkCreate')}
        />
      </div>
    </div>
  );
};
