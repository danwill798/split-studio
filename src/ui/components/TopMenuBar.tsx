import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import { parseTSV } from '../../shared/tsv.js';
import { MediaHealthButton } from './MediaHealthButton.js';
import { Dropdown, MenuDivider, MenuItem, MenuLabel, TOPBAR_CSS, useElementWidth } from './topbar/TopBarMenu.js';
import {
  Film,
  Settings,
  Plus,
  ClipboardPaste,
  SlidersHorizontal,
  Palette,
  Eye,
  EyeOff,
  Play,
  Sparkles,
  ListOrdered,
  Undo2,
  Redo2,
  LayoutGrid,
  MonitorPlay,
  Package,
  Ellipsis,
  Dices,
} from 'lucide-react';

/**
 * 顶栏 · 三段式清晰层级：
 * 左：工程直达与撤销（Logo / 点击工程名直达工程管理 / 撤销重做）
 * 中：核心工作台（[精修 | 多卡审核] + 高亮「批量表格」+ 高亮「批量混排中心」），绝不缩成角落小图标
 * 右：失效提示 / 预设 / ⋯ 更多 / 批量导出主按钮 / 设置（导出路径、并发线程、静默/全速均收进设置与导出面板）
 */

type SecondaryKey = 'presets' | 'panels';

const HEADER_PAD_X = 14;
const COL_GAP = 14;
const ITEM_GAP = 6;

export const TopMenuBar: React.FC = () => {
  const {
    project,
    activeTabId,
    selectedRowIds,
    queueState,
    isSaving,
    openDialog,
    openMultiPaste,
    applyColumnValues,
    addRow,
    isLeftSidebarCollapsed,
    toggleLeftSidebar,
    isPreviewCollapsed,
    togglePreview,
    workspaceViewMode,
    setWorkspaceViewMode,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      activeTabId: s.activeTabId,
      selectedRowIds: s.selectedRowIds,
      queueState: s.queueState,
      isSaving: s.isSaving,
      openDialog: s.openDialog,
      openMultiPaste: s.openMultiPaste,
      applyColumnValues: s.applyColumnValues,
      addRow: s.addRow,
      isLeftSidebarCollapsed: s.isLeftSidebarCollapsed,
      toggleLeftSidebar: s.toggleLeftSidebar,
      isPreviewCollapsed: s.isPreviewCollapsed,
      togglePreview: s.togglePreview,
      workspaceViewMode: s.workspaceViewMode,
      setWorkspaceViewMode: s.setWorkspaceViewMode,
      undo: s.undo,
      redo: s.redo,
      canUndo: s.canUndo,
      canRedo: s.canRedo,
    }))
  );

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const totalTasks = currentTab?.rows.length || 0;
  const selectedCount = selectedRowIds.length;

  const { randomMaterialCount, randomFolderSummary } = React.useMemo(() => {
    if (!currentTab) return { randomMaterialCount: 0, randomFolderSummary: '' };
    const poolFiles = new Set<string>();
    const folders = new Set<string>();

    if (currentTab.randomAssignConfig?.mountedFolders) {
      currentTab.randomAssignConfig.mountedFolders.forEach((f) => {
        if (f.folderPath) folders.add(f.folderPath);
        f.files?.forEach((file) => file && poolFiles.add(file));
      });
    }
    if (currentTab.randomAssignConfig?.subVideoFiles) {
      currentTab.randomAssignConfig.subVideoFiles.forEach((f) => f && poolFiles.add(f));
    }
    if (currentTab.randomAssignConfig?.slotFiles) {
      Object.values(currentTab.randomAssignConfig.slotFiles).forEach((list) => {
        list?.forEach((f) => f && poolFiles.add(f));
      });
    }
    if (currentTab.mediaPools) {
      Object.values(currentTab.mediaPools).forEach((pool) => {
        if (pool?.folderPath) folders.add(pool.folderPath);
        pool?.files?.forEach((f) => f && poolFiles.add(f));
      });
    }

    return {
      randomMaterialCount: poolFiles.size,
      randomFolderSummary: Array.from(folders).join('; '),
    };
  }, [currentTab?.randomAssignConfig, currentTab?.mediaPools]);

  const randomTitle =
    randomMaterialCount > 0
      ? `🎲 批量混排配片中心 · [${currentTab?.name || '当前表格'} 已记忆 ${randomMaterialCount} 个随机素材]${
          randomFolderSummary ? `\n已挂载文件夹: ${randomFolderSummary}` : ''
        }\n💡 点击打开配片中心 / 微调素材池与轮配设置`
      : '批量混排配片中心：画面布局混排 / 副视频防重随机填充 / 图层预设轮配';

  const handleClipboardPaste = async () => {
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

      const singleList = tsvRows.map((r) => r[0]?.trim()).filter(Boolean);
      const res = applyColumnValues('longVideo', singleList, {
        mode: selectedRowIds.length > 0 ? 'overwrite' : 'fillEmpty',
      });
      if (res.ignored > 0) {
        alert(`已填入 ${res.filled} 行，有 ${res.ignored} 项因行数不足被忽略。`);
      }
    } catch (err) {
      alert(`无法读取系统剪贴板: ${(err as Error).message}`);
    }
  };

  // ---------- 响应式：仅右侧次级入口收纳进「⋯」，中间核心工作台始终高亮展示 ----------
  const [headerRef, headerW] = useElementWidth<HTMLElement>(typeof window !== 'undefined' ? window.innerWidth : 1600);
  const [centerRef, centerW] = useElementWidth<HTMLDivElement>(430);
  const [tailRef, tailW] = useElementWidth<HTMLDivElement>(210);

  const compactLeft = headerW < 1260;
  const tight = headerW < 1020;

  const secondaryOrder: { key: SecondaryKey; width: number }[] = [
    { key: 'presets', width: 66 },
    { key: 'panels', width: 28 * 2 + ITEM_GAP },
  ];
  const halfWidth = (headerW - HEADER_PAD_X * 2 - centerW - COL_GAP * 2) / 2;
  const secondaryBudget = halfWidth - tailW - ITEM_GAP * 2;
  const inlineSet = new Set<SecondaryKey>();
  {
    let used = 0;
    for (const item of secondaryOrder) {
      const need = item.width + ITEM_GAP;
      if (used + need > secondaryBudget) break;
      used += need;
      inlineSet.add(item.key);
    }
  }
  const collapsed = secondaryOrder.map((i) => i.key).filter((k) => !inlineSet.has(k));
  const collapsedLabel: Record<SecondaryKey, string> = {
    presets: '预设画廊',
    panels: '面板显示',
  };
  const moreTitle = `更多操作：${[...collapsed.map((k) => collapsedLabel[k]), '大量制作', '添加任务行', '粘贴文案'].join(' / ')}`;

  const [appVersion, setAppVersion] = useState('1.1.0');
  const [hasUpdateDot, setHasUpdateDot] = useState(false);

  useEffect(() => {
    const refreshInfo = () => {
      api
        .fetchUpdateInfo()
        .then((info) => {
          if (info?.version) setAppVersion(info.version);
          setHasUpdateDot(info?.status?.state === 'available' || info?.status?.state === 'ready');
        })
        .catch(() => {});
    };
    refreshInfo();
    window.addEventListener('split-studio-update-changed', refreshInfo);
    return () => window.removeEventListener('split-studio-update-changed', refreshInfo);
  }, []);

  const saveStatusTitle = isSaving ? '正在自动保存...' : '已自动同步保存';

  return (
    <header
      ref={headerRef}
      style={{
        height: 46,
        width: '100%',
        background: '#0d0e22',
        borderBottom: '1px solid #1e2246',
        display: 'grid',
        gridTemplateColumns: 'minmax(max-content, 1fr) auto minmax(max-content, 1fr)',
        alignItems: 'center',
        columnGap: COL_GAP,
        padding: `0 ${HEADER_PAD_X}px`,
        flexShrink: 0,
        userSelect: 'none',
        boxSizing: 'border-box',
        zIndex: 50,
        whiteSpace: 'nowrap',
      }}
    >
      <style>{TOPBAR_CSS}</style>

      {/* ===== 左：工程管理 + 素材管理 + 撤销重做 ===== */}
      <div style={{ display: 'flex', alignItems: 'center', gap: ITEM_GAP, justifySelf: 'start', minWidth: 0 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            paddingRight: compactLeft ? 6 : 10,
            marginRight: 2,
            borderRight: '1px solid #232850',
            cursor: 'default',
            flexShrink: 0,
          }}
          title={`Split Studio v${appVersion}\n点击查看版本与检查更新`}
          onClick={() => openDialog('settings')}
        >
          <Film size={17} color="#38bdf8" />
          {!compactLeft && (
            <>
              <span style={{ fontWeight: 800, fontSize: 13.5, color: '#f8fafc', letterSpacing: -0.3, cursor: 'pointer' }}>Split Studio</span>
              <span
                style={{
                  position: 'relative',
                  fontSize: 9.5,
                  fontFamily: 'monospace',
                  background: 'rgba(56, 189, 248, 0.14)',
                  color: '#7dd3fc',
                  border: '1px solid rgba(56, 189, 248, 0.25)',
                  padding: '1px 5px',
                  borderRadius: 4,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                }}
              >
                <span>v{appVersion}</span>
                {hasUpdateDot && (
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      background: '#34d399',
                      display: 'inline-block',
                    }}
                  />
                )}
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          className="tb-btn"
          onClick={() => openDialog('projectManager')}
          title={`工程：${project.name || 'UntitledProject'}\n点击打开工程管理（切换 / 新建 / 导入导出）\n● ${saveStatusTitle}`}
          style={{ gap: 6, paddingRight: 10 }}
        >
          <Package size={13} color="#94a3b8" />
          <span
            style={{
              color: '#e2e8f0',
              maxWidth: tight ? 96 : 148,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {project.name || 'UntitledProject'}
          </span>
          <span
            aria-label={saveStatusTitle}
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              flexShrink: 0,
              background: isSaving ? '#f59e0b' : 'rgba(16, 185, 129, 0.75)',
            }}
          />
        </button>

        {/* 素材管理与缺失状态（正常绿点 / 失效红标，一眼可见） */}
        <MediaHealthButton />

        {[
          { key: 'undo', icon: <Undo2 size={14} />, enabled: canUndo, onClick: undo, tip: '撤销 (Ctrl+Z)' },
          { key: 'redo', icon: <Redo2 size={14} />, enabled: canRedo, onClick: redo, tip: '重做 (Ctrl+Y / Ctrl+Shift+Z)' },
        ].map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={b.onClick}
            disabled={!b.enabled}
            className="tb-btn tb-icon"
            aria-label={b.key === 'undo' ? '撤销' : '重做'}
            title={b.enabled ? b.tip : `${b.tip}（暂无可${b.key === 'undo' ? '撤销' : '重做'}的操作）`}
          >
            {b.icon}
          </button>
        ))}
      </div>

      {/* ===== 中：核心工作台（按生产流程从左到右：批量表格 → 批量混排中心 | 精修 → 多卡审核） ===== */}
      <div
        ref={centerRef}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          justifySelf: 'center',
        }}
      >
        <button
          type="button"
          className="tb-btn tb-core-table"
          onClick={() => openDialog('batchTable')}
          title="展开全功能批量生产表格（支持素材池、循环拼接、自由分屏排版与列设置）"
        >
          <SlidersHorizontal size={13} />
          <span>批量表格</span>
          <span
            style={{
              background: 'rgba(250, 204, 21, 0.2)',
              color: '#fef08a',
              padding: '1px 6px',
              borderRadius: 8,
              fontSize: 10.5,
              fontWeight: 800,
              lineHeight: '14px',
            }}
          >
            {totalTasks}
          </span>
        </button>

        <button
          type="button"
          className="tb-btn tb-core-remix"
          onClick={() => openDialog('multiPresetAssign')}
          title={randomTitle}
        >
          <Dices size={13} />
          <span>{tight ? '批量混排' : '批量混排中心'}</span>
          {randomMaterialCount > 0 && (
            <span
              style={{
                background: 'rgba(168, 85, 247, 0.28)',
                color: '#f5f3ff',
                padding: '1px 6px',
                borderRadius: 8,
                fontSize: 10.5,
                fontWeight: 800,
                lineHeight: '14px',
              }}
            >
              {randomMaterialCount > 99 ? '99+' : randomMaterialCount}
            </span>
          )}
        </button>

        <span style={{ width: 1, height: 18, background: '#262b52', flexShrink: 0 }} aria-hidden="true" />

        <div className="tb-seg" role="group" aria-label="工作区视图模式">
          <button
            type="button"
            aria-pressed={workspaceViewMode === 'single'}
            onClick={() => setWorkspaceViewMode('single')}
            title="单视频精修预览视图"
          >
            {!tight && <MonitorPlay size={12} />}
            <span>精修</span>
          </button>
          <button
            type="button"
            aria-pressed={workspaceViewMode === 'grid'}
            onClick={() => setWorkspaceViewMode('grid')}
            title="多任务卡片视觉审核视图（支持统一时间线拖拽抽检全部任务）"
          >
            {!tight && <LayoutGrid size={12} />}
            <span>多卡审核</span>
          </button>
        </div>
      </div>

      {/* ===== 右：预设、更多与导出 ===== */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: ITEM_GAP,
          justifySelf: 'end',
          position: 'relative',
        }}
      >
        {inlineSet.has('presets') && (
          <button type="button" className="tb-btn" onClick={() => openDialog('presetGallery')} title="打开图层预设模板画廊">
            <Palette size={13} />
            <span>预设</span>
          </button>
        )}

        {inlineSet.has('panels') && (
          <>
            <button
              type="button"
              className={`tb-btn tb-icon${isLeftSidebarCollapsed ? '' : ' tb-toggled'}`}
              onClick={toggleLeftSidebar}
              aria-pressed={!isLeftSidebarCollapsed}
              aria-label="左侧任务列表"
              title={isLeftSidebarCollapsed ? '展开左侧任务列表' : '收起左侧任务列表'}
            >
              <ListOrdered size={14} />
            </button>
            <button
              type="button"
              className={`tb-btn tb-icon${isPreviewCollapsed ? '' : ' tb-toggled'}`}
              onClick={togglePreview}
              aria-pressed={!isPreviewCollapsed}
              aria-label="右侧属性检查器"
              title={isPreviewCollapsed ? '展开右侧属性检查器' : '收起右侧属性检查器'}
            >
              {isPreviewCollapsed ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </>
        )}

        <div ref={tailRef} style={{ display: 'flex', alignItems: 'center', gap: ITEM_GAP, flexShrink: 0 }}>
          <Dropdown
            align="right"
            minWidth={220}
            ariaLabel="更多操作"
            trigger={({ open, toggle }) => (
              <button
                type="button"
                className="tb-btn tb-icon"
                data-open={open}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label="更多操作"
                onClick={toggle}
                title={moreTitle}
              >
                <Ellipsis size={15} />
              </button>
            )}
          >
            {collapsed.length > 0 && (
              <>
                {collapsed.includes('presets') && (
                  <MenuItem
                    icon={<Palette size={14} />}
                    label="预设画廊"
                    title="打开图层预设模板画廊"
                    onSelect={() => openDialog('presetGallery')}
                  />
                )}
                {collapsed.includes('panels') && (
                  <>
                    <MenuLabel>面板显示</MenuLabel>
                    <MenuItem
                      icon={<ListOrdered size={14} />}
                      label="左侧任务列表"
                      checked={!isLeftSidebarCollapsed}
                      keepOpen
                      title={isLeftSidebarCollapsed ? '展开左侧任务列表' : '收起左侧任务列表'}
                      onSelect={toggleLeftSidebar}
                    />
                    <MenuItem
                      icon={isPreviewCollapsed ? <EyeOff size={14} /> : <Eye size={14} />}
                      label="右侧属性检查器"
                      checked={!isPreviewCollapsed}
                      keepOpen
                      title={isPreviewCollapsed ? '展开右侧属性检查器' : '收起右侧属性检查器'}
                      onSelect={togglePreview}
                    />
                  </>
                )}
                <MenuDivider />
              </>
            )}
            <MenuLabel>任务</MenuLabel>
            <MenuItem
              icon={<Sparkles size={14} />}
              label="大量制作"
              title="大量制作：文案数据 × 视频模板 = 批量生成"
              onSelect={() => openDialog('bulkCreate')}
            />
            <MenuItem
              icon={<Plus size={14} />}
              label="添加任务行"
              title="添加任务行 (继承当前行模板和取景)"
              onSelect={() => addRow(true)}
            />
            <MenuItem
              icon={<ClipboardPaste size={14} />}
              label="粘贴文案"
              title="粘贴文案：从剪贴板读取表格数据批量填入选中行"
              onSelect={handleClipboardPaste}
            />
          </Dropdown>

          {/* 唯一实心蓝主操作：批量导出 / 实时渲染队列状态 */}
          {(() => {
            const qRunning = Boolean(queueState?.isRunning);
            const qTotal = queueState?.total || 0;
            const qDone = (queueState?.completed || 0) + (queueState?.skipped || 0);
            const qPending =
              queueState?.pending ??
              (queueState?.items || []).filter((i: any) => i.status === 'pending').length;
            const hasActiveQueue = qRunning || qPending > 0;
            return (
              <button
                type="button"
                className="tb-btn tb-primary"
                onClick={() => openDialog('render')}
                style={
                  hasActiveQueue
                    ? {
                        background: 'linear-gradient(135deg, #059669, #0284c7)',
                        boxShadow: '0 0 0 1px rgba(52, 211, 153, 0.45)',
                      }
                    : undefined
                }
                title={
                  hasActiveQueue
                    ? `渲染队列运行中：已完成 ${qDone}/${qTotal}，排队 ${qPending} — 点击查看进度或继续追加排队`
                    : '打开批量渲染与导出队列管理工作台'
                }
              >
                <Play size={12} fill="#ffffff" />
                <span>{hasActiveQueue ? '渲染队列' : '批量导出'}</span>
                <span
                  style={{
                    background: 'rgba(255, 255, 255, 0.22)',
                    padding: '1px 7px',
                    borderRadius: 10,
                    fontSize: 10.5,
                    fontWeight: 800,
                    lineHeight: '14px',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {hasActiveQueue
                    ? `${qDone}/${qTotal}`
                    : selectedCount > 0
                    ? `${selectedCount}/${totalTasks}`
                    : totalTasks}
                </span>
              </button>
            );
          })()}

          <button
            type="button"
            className="tb-btn tb-icon"
            onClick={() => openDialog('settings')}
            aria-label="设置"
            title="全局设置中心（导出路径 · 静默/全速 · 并发线程 · 编码画质 · MCP 开关）"
          >
            <Settings size={15} />
          </button>
        </div>
      </div>
    </header>
  );
};
