import React, { useState, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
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
  WrapText,
} from 'lucide-react';

export const TabBar: React.FC = () => {
  const {
    project,
    activeTabId,
    setActiveTab,
    addTab,
    duplicateTab,
    setTabLayout,
    setTabCanvasRatio,
    applyCanvasRatioToAllRows,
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
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      addTab: s.addTab,
      duplicateTab: s.duplicateTab,
      setTabLayout: s.setTabLayout,
      setTabCanvasRatio: s.setTabCanvasRatio,
      applyCanvasRatioToAllRows: s.applyCanvasRatioToAllRows,
      batchApplyToSelected: s.batchApplyToSelected,
      renameTab: s.renameTab,
      deleteTab: s.deleteTab,
      addRow: s.addRow,
      selectedRowIds: s.selectedRowIds,
      selectAllRows: s.selectAllRows,
      deleteRows: s.deleteRows,
    }))
  );

  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [copyTip, setCopyTip] = useState<string>('');
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  // 默认开启多行自动换行平铺，书签再多也能一眼看到全部批次，无需来回拉滚动条
  const [wrapTabs, setWrapTabs] = useState<boolean>(true);
  const tabScrollRef = useRef<HTMLDivElement | null>(null);

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rowCount = currentTab?.rows.length || 0;
  const selectedCount = selectedRowIds.length;

  const startRename = (id: string, currentName: string) => {
    setEditingTabId(id);
    setEditingName(currentName);
  };

  const saveRename = (id: string) => {
    if (editingName.trim()) {
      renameTab(id, editingName.trim());
    }
    setEditingTabId(null);
  };

  const handleInvertSelect = () => {
    const allIds = currentTab?.rows.map((r) => r.id) || [];
    const inverted = allIds.filter((id) => !selectedRowIds.includes(id));
    useStore.setState((state) => {
      state.selectedRowIds = inverted;
    });
  };

  const scrollTabsBy = (delta: number) => {
    if (tabScrollRef.current) {
      tabScrollRef.current.scrollBy({ left: delta, behavior: 'smooth' });
    }
  };

  return (
    <div
      style={{
        background: '#0d0d20',
        borderBottom: '1px solid #1a1a3a',
        display: 'flex',
        flexDirection: 'column',
        userSelect: 'none',
        flexShrink: 0,
        boxSizing: 'border-box',
      }}
    >
      {/* ==================== 第一行：固定控制操作栏（永远置顶固定，绝不被书签挤走或隐藏） ==================== */}
      <div
        style={{
          height: 32,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 8px',
          borderBottom: '1px solid #161630',
          background: '#101028',
          gap: 8,
        }}
      >
        {/* 左侧固定区：新建标签页 + 当前页排版 + 批次快速跳转 + 平铺/单行切换 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, whiteSpace: 'nowrap' }}>
          {/* ＋ 新建批次标签 (点击直接一键新建新表格，右侧小箭头可选特定排版) */}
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
              onClick={() => addTab(undefined, currentTab?.layout || 'split2')}
              style={{
                height: 22,
                padding: '0 8px',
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
              title="一键新建批次标签页（创建一张全新的独立表格）"
            >
              <Plus size={12} />
              <span>新建标签页</span>
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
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
              title="选择特定分屏排版新建标签页"
            >
              <ChevronDown size={11} />
            </button>
          </div>

          {/* 📋 复制当前批量表格（完整保留全表行、分屏排版、文案与覆层参数） */}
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
              height: 22,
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
            <span>{copyTip || '复制当前表格'}</span>
          </button>

          <div style={{ width: 1, height: 14, background: '#252545' }} />

          {/* 当前标签页排版模式切换器 (强制不换行，绝不竖排挤压) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, whiteSpace: 'nowrap' }}>
            <span style={{ fontSize: 11, color: '#94a3b8', whiteSpace: 'nowrap' }}>当前页排版:</span>
            <select
              value={currentTab.layout || 'split2'}
              onChange={(e) => setTabLayout(currentTab.id, e.target.value as any)}
              style={{
                height: 22,
                padding: '0 6px',
                fontSize: 11,
                fontWeight: 600,
                background: '#151528',
                border: '1px solid #2a2a4a',
                color: '#e2e8f0',
                borderRadius: 4,
                cursor: 'pointer',
              }}
              title="更改当前批次标签页的统一排版结构"
            >
              <option value="single">◻ 极简单屏 (9:16单视频纯享/不分屏)</option>
              <option value="split2">📱 经典双分屏 (1上1下)</option>
              <option value="pip">🖼️ 悬浮小窗 (画中画合拍)</option>
              <option value="duet">👥 左右并排 (毛玻璃背景)</option>
              <option value="split3">🔱 T型三分屏 (1上2下并排)</option>
              <option value="grid">✂️ 自由多格 (1主+4副/自由切割)</option>
            </select>
          </div>

          {/* 当前标签页画布画幅比例切换器 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, whiteSpace: 'nowrap' }}>
            <span style={{ fontSize: 11, color: '#94a3b8', whiteSpace: 'nowrap' }}>画幅比例:</span>
            <select
              value={currentTab.canvasRatio || '9:16'}
              onChange={(e) => {
                const ratio = e.target.value as any;
                setTabCanvasRatio(currentTab.id, ratio);
                applyCanvasRatioToAllRows(ratio);
              }}
              style={{
                height: 22,
                padding: '0 6px',
                fontSize: 11,
                fontWeight: 600,
                background: currentTab.canvasRatio === '1:1' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(56, 189, 248, 0.15)',
                border: currentTab.canvasRatio === '1:1' ? '1px solid #10b981' : '1px solid #38bdf8',
                color: currentTab.canvasRatio === '1:1' ? '#34d399' : '#38bdf8',
                borderRadius: 4,
                cursor: 'pointer',
              }}
              title="更改当前批次标签页的统一画布画幅比例（并同步整表）"
            >
              <option value="9:16">📱 9:16 竖屏 (1080×1920)</option>
              <option value="1:1">⬛ 1:1 正方形 (1080×1080 · 对播推荐)</option>
              <option value="4:5">🖼️ 4:5 信息流 (1080×1350)</option>
              <option value="16:9">🖥️ 16:9 横屏 (1920×1080)</option>
            </select>
            {selectedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  const targetRatio = currentTab.canvasRatio || '9:16';
                  batchApplyToSelected({ canvasRatio: targetRatio, canvasWidth: null, canvasHeight: null });
                  alert(`已将【${targetRatio}】画幅比例应用到已勾选的 ${selectedCount} 行任务！`);
                }}
                style={{
                  height: 22,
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

          {/* 批次快速跳转下拉框（多书签时一键直达任意批次） */}
          {project.tabs.length > 1 && (
            <>
              <div style={{ width: 1, height: 14, background: '#252545' }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, whiteSpace: 'nowrap' }}>
                <Layers size={11} color="#94a3b8" />
                <span style={{ fontSize: 10, color: '#94a3b8' }}>共 {project.tabs.length} 个批次:</span>
                <select
                  value={currentTab.id}
                  onChange={(e) => setActiveTab(e.target.value)}
                  style={{
                    height: 22,
                    padding: '0 6px',
                    fontSize: 10,
                    background: '#181834',
                    border: '1px solid #2e2e56',
                    color: '#e2e8f0',
                    borderRadius: 4,
                    cursor: 'pointer',
                  }}
                  title="快速跳转到任意批次标签页"
                >
                  {project.tabs.map((t, idx) => (
                    <option key={t.id} value={t.id}>
                      #{idx + 1} {t.name} ({t.rows.length}行)
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {/* 书签平铺换行 / 单行滚动 切换按钮 */}
          {project.tabs.length > 5 && (
            <button
              onClick={() => setWrapTabs(!wrapTabs)}
              className="ghost"
              style={{
                height: 22,
                padding: '0 7px',
                fontSize: 10,
                color: wrapTabs ? '#38bdf8' : '#94a3b8',
                background: wrapTabs ? 'rgba(56, 189, 248, 0.1)' : 'rgba(255, 255, 255, 0.03)',
                border: wrapTabs ? '1px solid rgba(56, 189, 248, 0.3)' : '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: 4,
                display: 'flex',
                alignItems: 'center',
                gap: 3,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              title={wrapTabs ? '当前：多行自动换行平铺（点击切换为单行横向滚动）' : '当前：单行横向滚动（点击切换为多行自动换行平铺，一眼看全所有书签）'}
            >
              <WrapText size={11} />
              <span>{wrapTabs ? '多行平铺' : '单行滚动'}</span>
            </button>
          )}
        </div>

        {/* 右侧固定区：清空行 + 全选/反选/取消/删除选中 + 添加行 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, whiteSpace: 'nowrap' }}>
          {/* 清空当前批次所有行 */}
          <button
            onClick={() => {
              if (confirm(`确定清空当前批次「${currentTab.name}」的全部 ${rowCount} 行吗？`)) {
                deleteRows(currentTab.rows.map((r) => r.id));
              }
            }}
            className="ghost"
            style={{
              height: 22,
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

          {/* 全选 */}
          <button
            onClick={() => selectAllRows(true)}
            className="ghost"
            style={{
              height: 22,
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

          {/* 反选 */}
          <button
            onClick={handleInvertSelect}
            className="ghost"
            style={{
              height: 22,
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

          {/* 取消选择 */}
          {selectedCount > 0 && (
            <button
              onClick={() => selectAllRows(false)}
              className="ghost"
              style={{
                height: 22,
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

          {/* 删除选中行 */}
          {selectedCount > 0 && (
            <button
              onClick={() => {
                if (confirm(`确定删除勾选的 ${selectedCount} 行吗？`)) {
                  deleteRows(selectedRowIds);
                }
              }}
              style={{
                height: 22,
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

          {/* ＋ 添加行 */}
          <button
            onClick={() => addRow(true)}
            style={{
              height: 22,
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

      {/* ==================== 第二行：独立书签页导航行（独占一整行，支持自动换行平铺或单行滚动） ==================== */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '4px 8px',
          background: '#0a0a1a',
          gap: 4,
          minHeight: 30,
        }}
      >
        {/* 单行模式下左翻页箭头 */}
        {!wrapTabs && project.tabs.length > 6 && (
          <button
            onClick={() => scrollTabsBy(-260)}
            className="ghost"
            style={{
              height: 24,
              width: 20,
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#94a3b8',
              background: '#14142c',
              border: '1px solid #252545',
              borderRadius: 4,
              flexShrink: 0,
              cursor: 'pointer',
            }}
            title="向左滚动书签栏"
          >
            <ChevronLeft size={13} />
          </button>
        )}

        {/* 书签页列表容器 */}
        <div
          ref={tabScrollRef}
          onWheel={(e) => {
            if (!wrapTabs && tabScrollRef.current && e.deltaY !== 0) {
              tabScrollRef.current.scrollLeft += e.deltaY;
            }
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: wrapTabs ? 'wrap' : 'nowrap',
            gap: 5,
            overflowX: wrapTabs ? 'visible' : 'auto',
            overflowY: wrapTabs ? 'auto' : 'hidden',
            maxHeight: wrapTabs ? 88 : undefined,
            flex: 1,
            minWidth: 0,
          }}
        >
          {project.tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const isEditing = editingTabId === tab.id;
            const isSingle = tab.layout === 'single';
            const isSplit3 = tab.layout === 'split3';
            const isDuet = tab.layout === 'duet';
            const isPip = tab.layout === 'pip';
            const isGrid = tab.layout === 'grid';

            return (
              <div
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                onDoubleClick={() => startRename(tab.id, tab.name)}
                style={{
                  height: 25,
                  padding: '0 8px',
                  borderRadius: 4,
                  background: isActive ? 'rgba(56, 189, 248, 0.16)' : '#13132b',
                  color: isActive ? '#38bdf8' : '#94a3b8',
                  fontSize: 11,
                  fontWeight: isActive ? 700 : 500,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: 'pointer',
                  border: isActive ? '1px solid #38bdf8' : '1px solid #222244',
                  boxShadow: isActive ? '0 0 8px rgba(56, 189, 248, 0.2)' : 'none',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  transition: 'all 0.12s ease',
                }}
                title={`「${tab.name}」(${tab.rows.length}行) — 单击切换批次，双击重命名`}
              >
                {isEditing ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3 }} onClick={(e) => e.stopPropagation()}>
                    <input
                      autoFocus
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                          saveRename(tab.id);
                        }
                        if (e.key === 'Escape') setEditingTabId(null);
                      }}
                      onBlur={() => saveRename(tab.id)}
                      style={{
                        height: 19,
                        width: 76,
                        padding: '0 4px',
                        fontSize: 10,
                        background: '#1a1a36',
                        border: '1px solid #4c9eff',
                        color: '#ffffff',
                      }}
                    />
                    <button className="ghost" style={{ padding: 1 }} onClick={() => saveRename(tab.id)}>
                      <Check size={11} color="#10b981" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span>{tab.name}</span>
                    {/* 紧凑版排版形式标识徽章（悬停显示完整名称，节省横向空间让每行容纳更多书签） */}
                    <span
                      style={{
                        fontSize: 9,
                        padding: '0px 4px',
                        borderRadius: 3,
                        background: isSingle
                          ? 'rgba(16, 185, 129, 0.18)'
                          : isGrid
                          ? 'rgba(249, 115, 22, 0.2)'
                          : isPip
                          ? 'rgba(168, 85, 247, 0.18)'
                          : isDuet
                          ? 'rgba(16, 185, 129, 0.18)'
                          : isSplit3
                          ? 'rgba(234, 179, 8, 0.18)'
                          : 'rgba(56, 189, 248, 0.15)',
                        color: isSingle ? '#10b981' : isGrid ? '#fb923c' : isPip ? '#c084fc' : isDuet ? '#34d399' : isSplit3 ? '#facc15' : '#38bdf8',
                        border: isSingle
                          ? '1px solid rgba(16, 185, 129, 0.4)'
                          : isGrid
                          ? '1px solid rgba(249, 115, 22, 0.45)'
                          : isPip
                          ? '1px solid rgba(168, 85, 247, 0.38)'
                          : isDuet
                          ? '1px solid rgba(16, 185, 129, 0.35)'
                          : isSplit3
                          ? '1px solid rgba(234, 179, 8, 0.35)'
                          : '1px solid rgba(56, 189, 248, 0.3)',
                      }}
                      title={
                        isSingle
                          ? '极简单屏纯享 (9:16单视频全屏展示/不分屏)'
                          : isGrid
                          ? '自由多格画布 (1主+4副五分屏 / 自由增删拖动切割线)'
                          : isPip
                          ? '悬浮小窗画中画合拍 (全画幅背景视频 + 右下角白框悬浮竖屏小窗)'
                          : isDuet
                          ? '左右并排对播 (左540 + 右540 + 毛玻璃背景)'
                          : isSplit3
                          ? 'T型三分屏 (1上主视频 + 2下并排副视频)'
                          : '经典双分屏 (1上1下)'
                      }
                    >
                      {isSingle ? '◻单屏' : isGrid ? '✂️多格' : isPip ? '🖼️合拍' : isDuet ? '👥并排' : isSplit3 ? '🔱1+2' : '📱1+1'}
                    </span>
                    <span style={{ fontSize: 10, opacity: 0.65 }}>({tab.rows.length})</span>
                    <button
                      type="button"
                      className="ghost"
                      style={{
                        padding: 1,
                        margin: 0,
                        opacity: isActive ? 0.85 : 0.55,
                        color: isActive ? '#38bdf8' : '#94a3b8',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        duplicateTab(tab.id);
                      }}
                      title={`复制「${tab.name}」整张批量表格（保留全部配置与行参数）`}
                    >
                      <Copy size={10} />
                    </button>
                    {project.tabs.length > 1 && (
                      <button
                        className="ghost"
                        style={{ padding: 1, margin: 0, opacity: 0.6, display: 'flex', alignItems: 'center' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (confirm(`确定删除批次标签「${tab.name}」吗？`)) {
                            deleteTab(tab.id);
                          }
                        }}
                        title="删除此批次"
                      >
                        <X size={10} />
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}

          {/* 书签队尾快捷 + 号按钮 */}
          <button
            onClick={() => addTab(undefined, currentTab?.layout || 'split2')}
            style={{
              height: 25,
              width: 25,
              padding: 0,
              borderRadius: 4,
              background: 'rgba(56, 189, 248, 0.1)',
              border: '1px dashed rgba(56, 189, 248, 0.4)',
              color: '#38bdf8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
            title="快速新建下一个批次书签页"
          >
            <Plus size={13} />
          </button>
        </div>

        {/* 单行模式下右翻页箭头 */}
        {!wrapTabs && project.tabs.length > 6 && (
          <button
            onClick={() => scrollTabsBy(260)}
            className="ghost"
            style={{
              height: 24,
              width: 20,
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#94a3b8',
              background: '#14142c',
              border: '1px solid #252545',
              borderRadius: 4,
              flexShrink: 0,
              cursor: 'pointer',
            }}
            title="向右滚动书签栏"
          >
            <ChevronRight size={13} />
          </button>
        )}
      </div>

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
                <div style={{ fontWeight: 700, color: '#34d399' }}>左右并排 (毛玻璃背景)</div>
                <div style={{ fontSize: 9, color: '#94a3b8' }}>左540 + 右540 居中并排 + 全画幅毛玻璃</div>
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
