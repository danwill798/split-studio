import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import {
  BUILTIN_GRID_PRESETS,
  buildRowPatchFromGridPreset,
  matchGridPresetForRow,
} from '../../../shared/layout.js';
import { mergeCustomGridPresets } from '../../../shared/preset-layout-binding.js';
import type { TabLayout } from '../../../shared/types.js';
import {
  Plus,
  Copy,
  Trash2,
  Check,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  Pencil,
  Search,
} from 'lucide-react';

interface LayoutBadgeMeta {
  shortLabel: string;
  title: string;
  color: string;
  bg: string;
  border: string;
}

function getLayoutBadgeMeta(layout?: string): LayoutBadgeMeta {
  if (layout === 'single') {
    return {
      shortLabel: '◻单屏',
      title: '极简单屏纯享 (9:16单视频全屏展示/不分屏)',
      color: '#10b981',
      bg: 'rgba(16, 185, 129, 0.18)',
      border: 'rgba(16, 185, 129, 0.4)',
    };
  }
  if (layout === 'grid') {
    return {
      shortLabel: '✂️多格',
      title: '自由多格画布 (1主+4副五分屏 / 自由增删拖动切割线)',
      color: '#fb923c',
      bg: 'rgba(249, 115, 22, 0.2)',
      border: 'rgba(249, 115, 22, 0.45)',
    };
  }
  if (layout === 'pip') {
    return {
      shortLabel: '🖼️合拍',
      title: '悬浮小窗画中画合拍 (全画幅背景视频 + 右下角白框悬浮竖屏小窗)',
      color: '#c084fc',
      bg: 'rgba(168, 85, 247, 0.18)',
      border: 'rgba(168, 85, 247, 0.38)',
    };
  }
  if (layout === 'duet') {
    return {
      shortLabel: '👥并排',
      title: '左右并排对播 (左540 + 右540 + 背景设置)',
      color: '#34d399',
      bg: 'rgba(16, 185, 129, 0.18)',
      border: 'rgba(16, 185, 129, 0.35)',
    };
  }
  if (layout === 'split3') {
    return {
      shortLabel: '🔱1+2',
      title: 'T型三分屏 (1上主视频 + 2下并排副视频)',
      color: '#facc15',
      bg: 'rgba(234, 179, 8, 0.18)',
      border: 'rgba(234, 179, 8, 0.35)',
    };
  }
  return {
    shortLabel: '📱1+1',
    title: '经典双分屏 (1上1下)',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.15)',
    border: 'rgba(56, 189, 248, 0.3)',
  };
}

export const TabBar: React.FC = () => {
  const {
    project,
    customGridPresets,
    activeTabId,
    setActiveTab,
    addTab,
    duplicateTab,
    setTabLayout,
    setTabGridLayout,
    setTabCanvasRatio,
    applyCanvasRatioToAllRows,
    applyPatchToTabRows,
    batchApplyToSelected,
    renameTab,
    deleteTab,
    addRow,
    selectedRowIds,
    selectAllRows,
    deleteRows,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      customGridPresets: s.customGridPresets,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      addTab: s.addTab,
      duplicateTab: s.duplicateTab,
      setTabLayout: s.setTabLayout,
      setTabGridLayout: s.setTabGridLayout,
      setTabCanvasRatio: s.setTabCanvasRatio,
      applyCanvasRatioToAllRows: s.applyCanvasRatioToAllRows,
      applyPatchToTabRows: s.applyPatchToTabRows,
      batchApplyToSelected: s.batchApplyToSelected,
      renameTab: s.renameTab,
      deleteTab: s.deleteTab,
      addRow: s.addRow,
      selectedRowIds: s.selectedRowIds,
      selectAllRows: s.selectAllRows,
      deleteRows: s.deleteRows,
    }))
  );

  const mergedCustomGridPresets = useMemo(
    () => mergeCustomGridPresets(customGridPresets, project.customGridPresets),
    [customGridPresets, project.customGridPresets]
  );

  // 浮层内指定批次重命名状态
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  // 顶栏当前批次直接改名状态
  const [editingTopBar, setEditingTopBar] = useState(false);
  const [topBarName, setTopBarName] = useState('');

  // 纵向堆叠批次浮层状态
  const [showTabPopover, setShowTabPopover] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const [tabSearch, setTabSearch] = useState('');

  const [copyTip, setCopyTip] = useState<string>('');
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);

  const switcherRef = useRef<HTMLButtonElement | null>(null);
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  const tabs = project.tabs;
  const currentTabIndexRaw = tabs.findIndex((t) => t.id === activeTabId);
  const currentTabIndex = currentTabIndexRaw >= 0 ? currentTabIndexRaw : 0;
  const currentTab = tabs[currentTabIndex] || tabs[0];
  const rowCount = currentTab?.rows.length || 0;
  const selectedCount = selectedRowIds.length;
  const currentBadge = getLayoutBadgeMeta(currentTab?.layout);

  // 切换当前页时退出顶栏编辑态
  useEffect(() => {
    setEditingTopBar(false);
  }, [activeTabId]);

  // 浮层打开时自动滚动到当前批次，并监听 Esc 关闭（未处于行内改名时）
  useEffect(() => {
    if (!showTabPopover) return;
    const rafId = requestAnimationFrame(() => {
      activeItemRef.current?.scrollIntoView({ block: 'nearest' });
    });
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && editingTabId === null) {
        setShowTabPopover(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showTabPopover, editingTabId]);

  const filteredTabs = useMemo(() => {
    const q = tabSearch.trim().toLowerCase();
    return tabs
      .map((tab, origIdx) => ({ tab, origIdx }))
      .filter(({ tab }) => !q || tab.name.toLowerCase().includes(q));
  }, [tabs, tabSearch]);

  const startRename = (id: string, currentName: string) => {
    setEditingTabId(id);
    setEditingName(currentName);
  };

  const saveRename = (id: string) => {
    const trimmed = editingName.trim();
    if (trimmed) {
      renameTab(id, trimmed);
    }
    setEditingTabId(null);
  };

  const startTopBarRename = () => {
    if (!currentTab) return;
    setShowTabPopover(false);
    setShowAddMenu(false);
    setTopBarName(currentTab.name);
    setEditingTopBar(true);
  };

  const saveTopBarRename = () => {
    if (currentTab) {
      const trimmed = topBarName.trim();
      if (trimmed) {
        renameTab(currentTab.id, trimmed);
      }
    }
    setEditingTopBar(false);
  };

  const toggleTabPopover = () => {
    if (showTabPopover) {
      setShowTabPopover(false);
      setEditingTabId(null);
      return;
    }
    setShowAddMenu(false);
    setTabSearch('');
    setEditingTabId(null);
    if (switcherRef.current) {
      const rect = switcherRef.current.getBoundingClientRect();
      setPopoverPos({
        top: rect.bottom + 5,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 460)),
      });
    }
    setShowTabPopover(true);
  };

  const stepActiveTab = (delta: number) => {
    if (tabs.length <= 1) return;
    const nextIdx = (currentTabIndex + delta + tabs.length) % tabs.length;
    const target = tabs[nextIdx];
    if (target) setActiveTab(target.id);
  };

  const handleInvertSelect = () => {
    const allIds = currentTab?.rows.map((r) => r.id) || [];
    const inverted = allIds.filter((id) => !selectedRowIds.includes(id));
    useStore.setState((state) => {
      state.selectedRowIds = inverted;
    });
  };

  return (
    <div
      style={{
        background: '#101028',
        borderBottom: '1px solid #1a1a3a',
        display: 'flex',
        flexDirection: 'column',
        userSelect: 'none',
        flexShrink: 0,
        boxSizing: 'border-box',
      }}
    >
      {/* ==================== 单行顶部控制栏（彻底告别杂乱标签墙，把视野留给表格） ==================== */}
      <div
        style={{
          height: 36,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 8px',
          background: '#101028',
          gap: 8,
        }}
      >
        {/* 左侧区：当前批次切换器 + 一键改名 + 前后翻页 + 新建 + 复制 + 排版/画幅 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            minWidth: 0,
            flex: 1,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
          }}
        >
          {/* 1. 当前批次切换胶囊 + 直接改名 + 前后切表 */}
          {editingTopBar && currentTab ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                flexShrink: 0,
                background: '#161936',
                border: '1px solid #38bdf8',
                borderRadius: 5,
                padding: '0 4px',
                height: 26,
              }}
            >
              <input
                autoFocus
                value={topBarName}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setTopBarName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    saveTopBarRename();
                  } else if (e.key === 'Escape') {
                    setEditingTopBar(false);
                  }
                }}
                onBlur={saveTopBarRename}
                style={{
                  width: 220,
                  height: 20,
                  padding: '0 6px',
                  fontSize: 12,
                  fontWeight: 600,
                  background: '#0d1024',
                  border: '1px solid #2c3566',
                  borderRadius: 3,
                  color: '#ffffff',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                className="ghost"
                onMouseDown={(e) => e.preventDefault()}
                onClick={saveTopBarRename}
                style={{
                  height: 20,
                  width: 20,
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#10b981',
                }}
                title="确认重命名 (Enter)"
              >
                <Check size={12} />
              </button>
              <button
                type="button"
                className="ghost"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setEditingTopBar(false)}
                style={{
                  height: 20,
                  width: 20,
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#94a3b8',
                }}
                title="取消重命名 (Esc)"
              >
                <X size={12} />
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, flexShrink: 1 }}>
              {/* 批次切换胶囊（点击展开纵向堆叠浮层面板） */}
              <button
                ref={switcherRef}
                type="button"
                onClick={toggleTabPopover}
                style={{
                  height: 24,
                  padding: '0 8px',
                  borderRadius: 5,
                  background: showTabPopover ? 'rgba(56, 189, 248, 0.2)' : 'rgba(56, 189, 248, 0.12)',
                  border: showTabPopover
                    ? '1px solid rgba(56, 189, 248, 0.65)'
                    : '1px solid rgba(56, 189, 248, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: 'pointer',
                  minWidth: 0,
                  maxWidth: 420,
                }}
                title={`当前：#${currentTabIndex + 1} ${currentTab?.name || ''} — 点击展开全部 ${tabs.length} 个批次（纵向堆叠列表）`}
              >
                <Layers size={12} color="#38bdf8" style={{ flexShrink: 0 }} />
                <span style={{ fontSize: 10, color: '#38bdf8', fontWeight: 700, flexShrink: 0 }}>
                  #{currentTabIndex + 1}
                </span>
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: '#f1f5f9',
                    maxWidth: 230,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {currentTab?.name || '未命名批次'}
                </span>
                <span
                  style={{
                    fontSize: 9.5,
                    padding: '0 4px',
                    borderRadius: 3,
                    background: currentBadge.bg,
                    color: currentBadge.color,
                    border: `1px solid ${currentBadge.border}`,
                    flexShrink: 0,
                  }}
                  title={currentBadge.title}
                >
                  {currentBadge.shortLabel}
                </span>
                <span style={{ fontSize: 10, color: '#94a3b8', flexShrink: 0 }}>
                  ({rowCount}行 · 共{tabs.length}表)
                </span>
                <ChevronDown
                  size={12}
                  color="#38bdf8"
                  style={{
                    flexShrink: 0,
                    transform: showTabPopover ? 'rotate(180deg)' : 'none',
                    transition: 'transform 0.15s ease',
                  }}
                />
              </button>

              {/* 显眼的直接改名按钮 */}
              <button
                type="button"
                onClick={startTopBarRename}
                style={{
                  height: 24,
                  padding: '0 7px',
                  fontSize: 11,
                  fontWeight: 600,
                  color: '#e2e8f0',
                  background: 'rgba(148, 163, 184, 0.12)',
                  border: '1px solid rgba(148, 163, 184, 0.28)',
                  borderRadius: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
                title="重命名当前批次工作表"
              >
                <Pencil size={11} />
                <span>改名</span>
              </button>

              {/* 前后快切批次按钮 */}
              {tabs.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => stepActiveTab(-1)}
                    className="ghost"
                    style={{
                      width: 22,
                      height: 24,
                      padding: 0,
                      borderRadius: 4,
                      background: '#161835',
                      border: '1px solid #262a52',
                      color: '#cbd5e1',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                    title="切换到上一张批量表"
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepActiveTab(1)}
                    className="ghost"
                    style={{
                      width: 22,
                      height: 24,
                      padding: 0,
                      borderRadius: 4,
                      background: '#161835',
                      border: '1px solid #262a52',
                      color: '#cbd5e1',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                    title="切换到下一张批量表"
                  >
                    <ChevronRight size={12} />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 2. ＋ 新建批次（右侧小箭头可选特定排版） */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(56, 189, 248, 0.12)',
              borderRadius: 4,
              border: '1px solid rgba(56, 189, 248, 0.35)',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onClick={() => addTab(undefined, currentTab?.layout || 'split2')}
              style={{
                height: 22,
                padding: '0 7px',
                fontSize: 11,
                fontWeight: 600,
                color: '#38bdf8',
                background: 'transparent',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                gap: 3,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              title="一键新建批次工作表（创建一张全新的独立表格）"
            >
              <Plus size={12} />
              <span>新建</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowTabPopover(false);
                const rect = e.currentTarget.getBoundingClientRect();
                setMenuPos({ top: rect.bottom + 4, left: Math.max(8, rect.left - 110) });
                setShowAddMenu(!showAddMenu);
              }}
              style={{
                height: 22,
                padding: '0 5px',
                color: '#38bdf8',
                background: 'transparent',
                border: 'none',
                borderLeft: '1px solid rgba(56, 189, 248, 0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
              title="选择特定分屏排版新建批次表"
            >
              <ChevronDown size={11} />
            </button>
          </div>

          {/* 3. 📋 复制当前批量表格 */}
          <button
            type="button"
            onClick={() => {
              if (!currentTab) return;
              const newId = duplicateTab(currentTab.id);
              if (newId) {
                setCopyTip('已复制 ✔');
                setTimeout(() => setCopyTip(''), 1800);
              }
            }}
            style={{
              height: 24,
              padding: '0 8px',
              fontSize: 11,
              fontWeight: 600,
              color: copyTip ? '#34d399' : '#fcd34d',
              background: copyTip ? 'rgba(16, 185, 129, 0.16)' : 'rgba(245, 158, 11, 0.14)',
              border: copyTip
                ? '1px solid rgba(52, 211, 153, 0.45)'
                : '1px solid rgba(245, 158, 11, 0.38)',
              borderRadius: 4,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
            title={`完整复制当前批量表格「${currentTab?.name || ''}」的全部 ${rowCount} 行任务、排版、画幅与覆层配置，快速生成新批次`}
          >
            <Copy size={11} />
            <span>{copyTip || '复制表'}</span>
          </button>

          <div style={{ width: 1, height: 14, background: '#252545', flexShrink: 0 }} />

          {/* 4. 当前页排版切换器（含已保存的自定义多格布局） */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, whiteSpace: 'nowrap' }}>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>排版:</span>
            {(() => {
              const allGridPresets = [...mergedCustomGridPresets, ...BUILTIN_GRID_PRESETS];
              const tabMatchedGrid =
                currentTab?.layout === 'grid' && currentTab.gridLayout
                  ? matchGridPresetForRow(
                      { gridLayout: currentTab.gridLayout, canvasRatio: currentTab.canvasRatio },
                      allGridPresets,
                      currentTab.gridLayout,
                      currentTab.canvasRatio || project.defaults.canvasRatio || '9:16'
                    )
                  : null;
              const tabSelectVal =
                currentTab?.layout === 'grid' && tabMatchedGrid
                  ? `${tabMatchedGrid.isBuiltin ? 'builtinGrid' : 'customGrid'}:${tabMatchedGrid.id}`
                  : currentTab?.layout || 'split2';
              return (
                <select
                  value={tabSelectVal}
                  onChange={(e) => {
                    if (!currentTab) return;
                    const val = e.target.value;
                    if (val.startsWith('customGrid:') || val.startsWith('builtinGrid:')) {
                      const gpId = val.slice(val.indexOf(':') + 1);
                      const gp = allGridPresets.find((p) => p.id === gpId);
                      if (!gp) return;
                      const fallbackRatio = currentTab.canvasRatio || project.defaults.canvasRatio || '9:16';
                      setTabLayout(currentTab.id, 'grid');
                      setTabGridLayout(currentTab.id, structuredClone(gp.tree));
                      if (gp.canvasRatio) {
                        setTabCanvasRatio(currentTab.id, gp.canvasRatio);
                      }
                      applyPatchToTabRows(
                        buildRowPatchFromGridPreset(gp, { applyBoundRatio: true, fallbackRatio })
                      );
                      return;
                    }
                    setTabLayout(currentTab.id, val as TabLayout);
                  }}
                  style={{
                    height: 24,
                    padding: '0 6px',
                    fontSize: 11,
                    fontWeight: 600,
                    background: '#151528',
                    border: '1px solid #2a2a4a',
                    color: '#e2e8f0',
                    borderRadius: 4,
                    cursor: 'pointer',
                    maxWidth: 195,
                  }}
                  title="更改当前批次的统一排版结构（支持已保存的自定义多格布局）"
                >
                  <optgroup label="基础排版">
                    <option value="single">◻ 极简单屏 (9:16单视频纯享/不分屏)</option>
                    <option value="split2">📱 经典双分屏 (1上1下)</option>
                    <option value="pip">🖼️ 悬浮小窗 (画中画合拍)</option>
                    <option value="duet">👥 左右并排 (可设模糊/纯色背景)</option>
                    <option value="split3">🔱 T型三分屏 (1上2下并排)</option>
                    <option value="grid">✂️ 自由多格 (1主+4副/自由切割)</option>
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
              );
            })()}
          </div>

          {/* 5. 画幅比例切换器 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, whiteSpace: 'nowrap' }}>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>画幅:</span>
            <select
              value={currentTab?.canvasRatio || '9:16'}
              onChange={(e) => {
                if (!currentTab) return;
                const ratio = e.target.value as any;
                setTabCanvasRatio(currentTab.id, ratio);
                applyCanvasRatioToAllRows(ratio);
              }}
              style={{
                height: 24,
                padding: '0 6px',
                fontSize: 11,
                fontWeight: 600,
                background: currentTab?.canvasRatio === '1:1' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(56, 189, 248, 0.15)',
                border: currentTab?.canvasRatio === '1:1' ? '1px solid #10b981' : '1px solid #38bdf8',
                color: currentTab?.canvasRatio === '1:1' ? '#34d399' : '#38bdf8',
                borderRadius: 4,
                cursor: 'pointer',
              }}
              title="更改当前批次的统一画布画幅比例（并同步整表）"
            >
              <option value="9:16">📱 9:16 竖屏 (1080×1920)</option>
              <option value="1:1">⬛ 1:1 正方形 (1080×1080 · 对播推荐)</option>
              <option value="4:5">🖼️ 4:5 信息流 (1080×1350)</option>
              <option value="16:9">🖥️ 16:9 横屏 (1920×1080)</option>
            </select>
            {selectedCount > 0 && currentTab && (
              <button
                type="button"
                onClick={() => {
                  const targetRatio = currentTab.canvasRatio || '9:16';
                  batchApplyToSelected({ canvasRatio: targetRatio, canvasWidth: null, canvasHeight: null });
                  alert(`已将【${targetRatio}】画幅比例应用到已勾选的 ${selectedCount} 行任务！`);
                }}
                style={{
                  height: 24,
                  padding: '0 7px',
                  fontSize: 10.5,
                  fontWeight: 600,
                  background: 'rgba(16, 185, 129, 0.2)',
                  border: '1px solid #10b981',
                  color: '#34d399',
                  borderRadius: 4,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                }}
                title={`仅将当前选中的【${currentTab.canvasRatio || '9:16'}】画幅应用到勾选的 ${selectedCount} 行`}
              >
                <span>⚡ 应用勾选 ({selectedCount})</span>
              </button>
            )}
          </div>
        </div>

        {/* 右侧固定区：清空行 + 全选/反选/取消/删除选中 + 添加行 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, whiteSpace: 'nowrap' }}>
          <button
            type="button"
            onClick={() => {
              if (!currentTab) return;
              if (confirm(`确定清空当前批次「${currentTab.name}」的全部 ${rowCount} 行吗？`)) {
                deleteRows(currentTab.rows.map((r) => r.id));
              }
            }}
            className="ghost"
            style={{
              height: 24,
              padding: '0 7px',
              fontSize: 10,
              color: '#f87171',
              background: 'rgba(248, 113, 113, 0.08)',
              border: '1px solid rgba(248, 113, 113, 0.25)',
              borderRadius: 3,
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
            title="清空当前批次的所有行"
          >
            <Trash2 size={11} />
            <span>清空当前页行</span>
          </button>

          <div style={{ width: 1, height: 14, background: '#252545', margin: '0 2px' }} />

          <button
            type="button"
            onClick={() => selectAllRows(true)}
            className="ghost"
            style={{
              height: 24,
              padding: '0 6px',
              fontSize: 10,
              color: '#cbd5e1',
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: 3,
              whiteSpace: 'nowrap',
            }}
            title="全选当前批次的所有行"
          >
            全选
          </button>

          <button
            type="button"
            onClick={handleInvertSelect}
            className="ghost"
            style={{
              height: 24,
              padding: '0 6px',
              fontSize: 10,
              color: '#cbd5e1',
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: 3,
              whiteSpace: 'nowrap',
            }}
            title="反选当前行的选择状态"
          >
            反选
          </button>

          {selectedCount > 0 && (
            <button
              type="button"
              onClick={() => selectAllRows(false)}
              className="ghost"
              style={{
                height: 24,
                padding: '0 6px',
                fontSize: 10,
                color: '#94a3b8',
                borderRadius: 3,
                whiteSpace: 'nowrap',
              }}
              title="取消所有行选择"
            >
              取消
            </button>
          )}

          {selectedCount > 0 && (
            <button
              type="button"
              onClick={() => {
                if (confirm(`确定删除勾选的 ${selectedCount} 行吗？`)) {
                  deleteRows(selectedRowIds);
                }
              }}
              style={{
                height: 24,
                padding: '0 6px',
                fontSize: 10,
                background: 'rgba(220, 38, 38, 0.2)',
                border: '1px solid rgba(220, 38, 38, 0.4)',
                color: '#fca5a5',
                borderRadius: 3,
                display: 'flex',
                alignItems: 'center',
                gap: 3,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              title="删除选中的行"
            >
              <Trash2 size={11} />
              <span>删除选中 ({selectedCount})</span>
            </button>
          )}

          <div style={{ width: 1, height: 14, background: '#252545', margin: '0 2px' }} />

          <button
            type="button"
            onClick={() => addRow(true)}
            style={{
              height: 24,
              padding: '0 8px',
              borderRadius: 3,
              background: 'rgba(40, 90, 40, 0.6)',
              border: '1px solid rgba(80, 200, 80, 0.35)',
              color: '#a0e8b0',
              fontSize: 10,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
            title="在末尾新增一行 (继承当前行参数)"
          >
            <Plus size={11} />
            <span>添加行</span>
          </button>
        </div>
      </div>

      {/* ==================== 纵向堆叠批次工作表浮层面板 ==================== */}
      {showTabPopover && popoverPos && (
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 99998 }}
            onClick={() => {
              setShowTabPopover(false);
              setEditingTabId(null);
            }}
          />
          <div
            style={{
              position: 'fixed',
              top: popoverPos.top,
              left: popoverPos.left,
              width: 450,
              maxWidth: 'calc(100vw - 16px)',
              maxHeight: 'min(540px, calc(100vh - 76px))',
              zIndex: 99999,
              background: '#11132a',
              border: '1px solid #2e3464',
              borderRadius: 10,
              boxShadow: '0 16px 44px rgba(0, 0, 0, 0.78)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* 浮层头部：总数 + 新建空白表 + 搜索框 */}
            <div
              style={{
                padding: '10px 12px 8px',
                borderBottom: '1px solid #1e2347',
                background: '#141634',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                flexShrink: 0,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Layers size={13} color="#38bdf8" />
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#f1f5f9' }}>
                    全部批次工作表 ({tabs.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    addTab(undefined, currentTab?.layout || 'split2');
                  }}
                  style={{
                    height: 22,
                    padding: '0 8px',
                    borderRadius: 4,
                    background: 'rgba(56, 189, 248, 0.14)',
                    border: '1px solid rgba(56, 189, 248, 0.38)',
                    color: '#38bdf8',
                    fontSize: 11,
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 3,
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={11} />
                  <span>新建空白表</span>
                </button>
              </div>

              {tabs.length >= 4 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    background: '#0c0e22',
                    border: '1px solid #252a54',
                    borderRadius: 5,
                    padding: '0 8px',
                    height: 28,
                  }}
                >
                  <Search size={12} color="#64748b" style={{ flexShrink: 0 }} />
                  <input
                    autoFocus
                    value={tabSearch}
                    onChange={(e) => setTabSearch(e.target.value)}
                    placeholder="搜索批次名称（如日期、项目名）..."
                    style={{
                      flex: 1,
                      minWidth: 0,
                      background: 'transparent',
                      border: 'none',
                      outline: 'none',
                      color: '#e2e8f0',
                      fontSize: 11.5,
                    }}
                  />
                  {tabSearch && (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setTabSearch('')}
                      style={{
                        padding: 2,
                        color: '#64748b',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                      title="清空搜索"
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 纵向堆叠列表体 */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: 6,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {filteredTabs.length === 0 ? (
                <div
                  style={{
                    padding: '28px 12px',
                    textAlign: 'center',
                    fontSize: 12,
                    color: '#64748b',
                  }}
                >
                  未找到包含「{tabSearch}」的批次工作表
                </div>
              ) : (
                filteredTabs.map(({ tab, origIdx }) => {
                  const isActive = tab.id === activeTabId;
                  const isEditing = editingTabId === tab.id;
                  const badge = getLayoutBadgeMeta(tab.layout);

                  return (
                    <div
                      key={tab.id}
                      ref={isActive ? activeItemRef : undefined}
                      onClick={() => {
                        if (isEditing) return;
                        setActiveTab(tab.id);
                        setShowTabPopover(false);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '7px 9px',
                        borderRadius: 6,
                        background: isActive ? 'rgba(56, 189, 248, 0.14)' : '#161835',
                        border: isActive
                          ? '1px solid rgba(56, 189, 248, 0.5)'
                          : '1px solid #22264a',
                        boxShadow: isActive ? 'inset 3px 0 0 #38bdf8' : 'none',
                        cursor: isEditing ? 'default' : 'pointer',
                        transition: 'background 0.12s ease, border-color 0.12s ease',
                      }}
                    >
                      {isEditing ? (
                        <div
                          style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 1, minWidth: 0 }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span
                            style={{
                              fontSize: 10.5,
                              fontFamily: 'monospace',
                              color: '#38bdf8',
                              minWidth: 26,
                              flexShrink: 0,
                            }}
                          >
                            #{origIdx + 1}
                          </span>
                          <input
                            autoFocus
                            value={editingName}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => setEditingName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                                saveRename(tab.id);
                              } else if (e.key === 'Escape') {
                                setEditingTabId(null);
                              }
                            }}
                            onBlur={() => saveRename(tab.id)}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              height: 24,
                              padding: '0 7px',
                              fontSize: 12,
                              background: '#0c0e22',
                              border: '1px solid #38bdf8',
                              borderRadius: 4,
                              color: '#ffffff',
                              outline: 'none',
                            }}
                          />
                          <button
                            type="button"
                            className="ghost"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => saveRename(tab.id)}
                            style={{
                              height: 24,
                              width: 24,
                              padding: 0,
                              color: '#10b981',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                            title="保存名称 (Enter)"
                          >
                            <Check size={13} />
                          </button>
                          <button
                            type="button"
                            className="ghost"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setEditingTabId(null)}
                            style={{
                              height: 24,
                              width: 24,
                              padding: 0,
                              color: '#94a3b8',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                            title="取消 (Esc)"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span
                            style={{
                              fontSize: 10.5,
                              fontFamily: 'monospace',
                              fontWeight: isActive ? 700 : 500,
                              color: isActive ? '#38bdf8' : '#64748b',
                              minWidth: 26,
                              flexShrink: 0,
                            }}
                          >
                            #{origIdx + 1}
                          </span>

                          <div
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              startRename(tab.id, tab.name);
                            }}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              fontSize: 12,
                              lineHeight: 1.35,
                              wordBreak: 'break-word',
                              color: isActive ? '#f0f9ff' : '#e2e8f0',
                              fontWeight: isActive ? 700 : 500,
                            }}
                            title="点击切换到此批次 · 双击或点右侧 ✎ 重命名"
                          >
                            {tab.name}
                          </div>

                          <span
                            style={{
                              fontSize: 9.5,
                              padding: '1px 5px',
                              borderRadius: 3,
                              background: badge.bg,
                              color: badge.color,
                              border: `1px solid ${badge.border}`,
                              flexShrink: 0,
                            }}
                            title={badge.title}
                          >
                            {badge.shortLabel}
                          </span>

                          <span
                            style={{
                              fontSize: 10,
                              color: '#94a3b8',
                              minWidth: 34,
                              textAlign: 'right',
                              flexShrink: 0,
                            }}
                          >
                            {tab.rows.length}行
                          </span>

                          <div
                            style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className="ghost"
                              onClick={() => startRename(tab.id, tab.name)}
                              style={{
                                width: 22,
                                height: 22,
                                padding: 0,
                                borderRadius: 4,
                                background: 'rgba(148, 163, 184, 0.1)',
                                border: '1px solid rgba(148, 163, 184, 0.22)',
                                color: '#cbd5e1',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                              }}
                              title="重命名此批次"
                            >
                              <Pencil size={11} />
                            </button>

                            <button
                              type="button"
                              className="ghost"
                              onClick={() => duplicateTab(tab.id)}
                              style={{
                                width: 22,
                                height: 22,
                                padding: 0,
                                borderRadius: 4,
                                background: 'rgba(245, 158, 11, 0.1)',
                                border: '1px solid rgba(245, 158, 11, 0.24)',
                                color: '#fcd34d',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                              }}
                              title={`复制「${tab.name}」整张批量表格`}
                            >
                              <Copy size={11} />
                            </button>

                            {tabs.length > 1 && (
                              <button
                                type="button"
                                className="ghost"
                                onClick={() => {
                                  if (confirm(`确定删除批次标签「${tab.name}」吗？`)) {
                                    deleteTab(tab.id);
                                  }
                                }}
                                style={{
                                  width: 22,
                                  height: 22,
                                  padding: 0,
                                  borderRadius: 4,
                                  background: 'rgba(248, 113, 113, 0.1)',
                                  border: '1px solid rgba(248, 113, 113, 0.24)',
                                  color: '#f87171',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                }}
                                title="删除此批次"
                              >
                                <Trash2 size={11} />
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* 浮层底部提示 */}
            <div
              style={{
                padding: '6px 12px',
                borderTop: '1px solid #1e2347',
                background: '#0d0f24',
                fontSize: 10.5,
                color: '#64748b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexShrink: 0,
              }}
            >
              <span>点击切换批次 · 点 ✎ 或双击名称即可改名 · Esc 关闭</span>
            </div>
          </div>
        </>
      )}

      {/* 浮动排版选择菜单 (使用 fixed 定位，绝不被父容器高度和 overflow 裁剪) */}
      {showAddMenu && menuPos && (
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 99998 }}
            onClick={() => setShowAddMenu(false)}
          />
          <div
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              zIndex: 99999,
              background: '#181830',
              border: '1px solid #333360',
              borderRadius: 6,
              boxShadow: '0 8px 24px rgba(0,0,0,0.8)',
              padding: '4px',
              width: 245,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
            }}
          >
            <button
              onClick={() => {
                addTab(undefined, 'grid');
                setShowAddMenu(false);
              }}
              className="ghost"
              style={{
                padding: '6px 8px',
                borderRadius: 4,
                textAlign: 'left',
                fontSize: 11,
                color: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                background: 'rgba(249, 115, 22, 0.14)',
              }}
            >
              <span style={{ fontSize: 14 }}>✂️</span>
              <div>
                <div style={{ fontWeight: 700, color: '#fb923c' }}>自由多格 (1主+4副 / 自由切割)</div>
                <div style={{ fontSize: 9, color: '#94a3b8' }}>内置爆款五分屏 + 自由增删拖拽切割线</div>
              </div>
            </button>

            <button
              onClick={() => {
                addTab(undefined, 'single');
                setShowAddMenu(false);
              }}
              className="ghost"
              style={{
                padding: '6px 8px',
                borderRadius: 4,
                textAlign: 'left',
                fontSize: 11,
                color: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
              }}
            >
              <span style={{ fontSize: 14 }}>◻</span>
              <div>
                <div style={{ fontWeight: 700, color: '#10b981' }}>极简单屏纯享 (不分屏)</div>
                <div style={{ fontSize: 9, color: '#94a3b8' }}>单个9:16主视频全画幅/自由调色与字幕</div>
              </div>
            </button>

            <button
              onClick={() => {
                addTab(undefined, 'split2');
                setShowAddMenu(false);
              }}
              className="ghost"
              style={{
                padding: '6px 8px',
                borderRadius: 4,
                textAlign: 'left',
                fontSize: 11,
                color: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
              }}
            >
              <span style={{ fontSize: 14 }}>📱</span>
              <div>
                <div style={{ fontWeight: 700, color: '#38bdf8' }}>经典双分屏 (1+1)</div>
                <div style={{ fontSize: 9, color: '#94a3b8' }}>1个长视频 + 1个短视频</div>
              </div>
            </button>

            <button
              onClick={() => {
                addTab(undefined, 'pip');
                setShowAddMenu(false);
              }}
              className="ghost"
              style={{
                padding: '6px 8px',
                borderRadius: 4,
                textAlign: 'left',
                fontSize: 11,
                color: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                background: 'rgba(168, 85, 247, 0.12)',
              }}
            >
              <span style={{ fontSize: 14 }}>🖼️</span>
              <div>
                <div style={{ fontWeight: 700, color: '#c084fc' }}>悬浮小窗合拍 (画中画)</div>
                <div style={{ fontSize: 9, color: '#94a3b8' }}>全屏底片 + 白框悬浮竖屏小窗口</div>
              </div>
            </button>

            <button
              onClick={() => {
                addTab(undefined, 'duet');
                setShowAddMenu(false);
              }}
              className="ghost"
              style={{
                padding: '6px 8px',
                borderRadius: 4,
                textAlign: 'left',
                fontSize: 11,
                color: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                background: 'rgba(16, 185, 129, 0.1)',
              }}
            >
              <span style={{ fontSize: 14 }}>👥</span>
              <div>
                <div style={{ fontWeight: 700, color: '#34d399' }}>左右并排 (可设背景)</div>
                <div style={{ fontSize: 9, color: '#94a3b8' }}>左540 + 右540 居中并排 + 模糊/纯色背景</div>
              </div>
            </button>

            <button
              onClick={() => {
                addTab(undefined, 'split3');
                setShowAddMenu(false);
              }}
              className="ghost"
              style={{
                padding: '6px 8px',
                borderRadius: 4,
                textAlign: 'left',
                fontSize: 11,
                color: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                background: 'rgba(234, 179, 8, 0.1)',
              }}
            >
              <span style={{ fontSize: 14 }}>🔱</span>
              <div>
                <div style={{ fontWeight: 700, color: '#facc15' }}>T型三分屏 (1+2)</div>
                <div style={{ fontSize: 9, color: '#94a3b8' }}>1上大主视频 + 2下并排双副视频</div>
              </div>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
