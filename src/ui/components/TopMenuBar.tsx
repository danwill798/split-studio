import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import { parseTSV } from '../../shared/tsv.js';
import { downloadJsonFile } from '../utils/download.js';
import { MediaHealthButton } from './MediaHealthButton.js';
import {
  Film,
  Save,
  Settings,
  Plus,
  ClipboardPaste,
  SlidersHorizontal,
  Palette,
  Eye,
  EyeOff,
  Folder,
  Play,
  Sparkles,
  ListOrdered,
  FileDown,
  Undo2,
  Redo2,
  LayoutGrid,
  MonitorPlay,
} from 'lucide-react';

export const TopMenuBar: React.FC = () => {
  const {
    project,
    activeTabId,
    selectedRowIds,
    isSaving,
    saveProjectNow,
    openDialog,
    openMultiPaste,
    applyColumnValues,
    addRow,
    setOutputDir,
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
      isSaving: s.isSaving,
      saveProjectNow: s.saveProjectNow,
      openDialog: s.openDialog,
      openMultiPaste: s.openMultiPaste,
      applyColumnValues: s.applyColumnValues,
      addRow: s.addRow,
      setOutputDir: s.setOutputDir,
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

  const currentTab = project?.tabs?.find((t) => t.id === activeTabId) || project?.tabs?.[0];
  const totalTasks = currentTab?.rows?.length || 0;
  const selectedCount = selectedRowIds.length;

  // 当前表格已记忆的随机素材池统计（确保顶部栏🎲按钮随时呈现当前表格的挂载状态，不丢失）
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

  const [concurrency, setConcurrency] = useState<number>(() => {
    const saved = localStorage.getItem('split_studio_concurrency');
    return saved ? Math.max(1, Math.min(4, Number(saved))) : 2;
  });

  const [perfMode, setPerfMode] = useState<'silent' | 'full'>(() => {
    const saved = localStorage.getItem('split_studio_perf_mode') as 'silent' | 'full' | null;
    return saved || 'silent';
  });

  React.useEffect(() => {
    const syncFromStorage = () => {
      const savedConc = localStorage.getItem('split_studio_concurrency');
      if (savedConc) setConcurrency(Math.max(1, Math.min(4, Number(savedConc))));
      const savedPerf = localStorage.getItem('split_studio_perf_mode') as 'silent' | 'full' | null;
      if (savedPerf) setPerfMode(savedPerf);
    };
    window.addEventListener('split-studio-settings-changed', syncFromStorage);
    return () => window.removeEventListener('split-studio-settings-changed', syncFromStorage);
  }, []);

  const handleSetConcurrency = (threads: number) => {
    setConcurrency(threads);
    localStorage.setItem('split_studio_concurrency', String(threads));
    window.dispatchEvent(new Event('split-studio-settings-changed'));
  };

  const handleTogglePerfMode = () => {
    const next = perfMode === 'silent' ? 'full' : 'silent';
    setPerfMode(next);
    localStorage.setItem('split_studio_perf_mode', next);
    window.dispatchEvent(new Event('split-studio-settings-changed'));
  };

  const [saveTip, setSaveTip] = useState(false);
  const handleSave = async () => {
    await saveProjectNow();
    setSaveTip(true);
    setTimeout(() => setSaveTip(false), 2000);
  };

  const handlePickOutputDir = async () => {
    try {
      const chosen = await api.pickFolder();
      if (chosen) {
        setOutputDir(chosen);
      }
    } catch (err) {
      console.error('Pick output dir failed:', err);
    }
  };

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

  return (
    <header
      style={{
        height: 46,
        width: '100%',
        background: '#0d0e22',
        borderBottom: '1px solid #1e2246',
        display: 'flex',
        alignItems: 'center',
        padding: '0 14px',
        flexShrink: 0,
        userSelect: 'none',
        boxSizing: 'border-box',
        zIndex: 50,
        gap: 10,
      }}
    >
      {/* 分区 1: 左侧 - 品牌与工程管理 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            paddingRight: 10,
            borderRight: '1px solid #232850',
            cursor: 'default',
          }}
        >
          <Film size={17} color="#38bdf8" />
          <span style={{ fontWeight: 800, fontSize: 13.5, color: '#f8fafc', letterSpacing: -0.3 }}>
            Split Studio
          </span>
          <span
            style={{
              fontSize: 9,
              background: 'rgba(56, 189, 248, 0.16)',
              color: '#38bdf8',
              padding: '1px 4px',
              borderRadius: 3,
              fontWeight: 800,
            }}
          >
            PRO
          </span>
        </div>

        <button
          onClick={() => openDialog('projectManager')}
          className="ghost"
          style={{
            height: 28,
            padding: '0 9px',
            fontSize: 11,
            color: '#e2e8f0',
            background: 'rgba(59, 130, 246, 0.1)',
            border: '1px solid rgba(59, 130, 246, 0.28)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            borderRadius: 5,
            cursor: 'pointer',
          }}
          title="点击管理/新建/切换工程"
        >
          <span style={{ fontSize: 11.5 }}>📦</span>
          <span style={{ color: '#60a5fa', fontWeight: 600, maxWidth: 115, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {project.name || 'UntitledProject'}
          </span>
        </button>

        <button
          onClick={handleSave}
          className="ghost"
          style={{
            width: 28,
            height: 28,
            padding: 0,
            color: '#10b981',
            background: saveTip ? 'rgba(16, 185, 129, 0.22)' : 'rgba(16, 185, 129, 0.08)',
            border: saveTip ? '1px solid #10b981' : '1px solid rgba(16, 185, 129, 0.28)',
            borderRadius: 5,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
          title={saveTip ? '工程已保存 ✔' : '保存工程 (快捷键 Ctrl+S)'}
        >
          <Save size={14} />
        </button>

        {[
          { key: 'undo', icon: <Undo2 size={14} />, enabled: canUndo, onClick: undo, tip: '撤销 (Ctrl+Z)' },
          { key: 'redo', icon: <Redo2 size={14} />, enabled: canRedo, onClick: redo, tip: '重做 (Ctrl+Y / Ctrl+Shift+Z)' },
        ].map((b) => (
          <button
            key={b.key}
            onClick={b.onClick}
            disabled={!b.enabled}
            className="ghost"
            style={{
              width: 28,
              height: 28,
              padding: 0,
              color: b.enabled ? '#e2e8f0' : '#475569',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: 5,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: b.enabled ? 'pointer' : 'default',
              opacity: b.enabled ? 1 : 0.45,
            }}
            title={b.enabled ? b.tip : `${b.tip}（暂无可${b.key === 'undo' ? '撤销' : '重做'}的操作）`}
          >
            {b.icon}
          </button>
        ))}

        <button
          onClick={() => {
            const safeName = (project.name || 'SplitStudio工程').replace(/[\\/:*?"<>|]/g, '_');
            const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            downloadJsonFile(`${safeName}_${dateStr}.json`, project);
          }}
          className="ghost"
          style={{
            width: 28,
            height: 28,
            padding: 0,
            color: '#94a3b8',
            background: 'rgba(255, 255, 255, 0.04)',
            border: '1px solid rgba(255, 255, 255, 0.09)',
            borderRadius: 5,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
          title="导出工程配置为本地 .json 文件"
        >
          <FileDown size={14} />
        </button>

        <MediaHealthButton />

        <span
          style={{
            fontSize: 10,
            color: isSaving ? '#f59e0b' : '#10b981',
            marginLeft: 1,
          }}
          title={isSaving ? '正在自动保存...' : '已自动同步保存'}
        >
          {isSaving ? '⏳' : '●'}
        </span>
      </div>

      <div style={{ width: 1, height: 20, background: '#232850', flexShrink: 0 }} />

      {/* 分区 2: 中间 - 核心工作台入口（主次分明：琥珀金主入口 + 柔和语义暗底次级入口） */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          flexShrink: 1,
          minWidth: 0,
          overflowX: 'auto',
          scrollbarWidth: 'none',
        }}
      >
        {/* 核心视觉焦点 1：批量表格（温暖醒目琥珀金） */}
        <button
          onClick={() => openDialog('batchTable')}
          style={{
            height: 29,
            padding: '0 11px',
            borderRadius: 5,
            background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
            border: 'none',
            color: '#1a1003',
            fontSize: 11.5,
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            cursor: 'pointer',
            boxShadow: '0 2px 10px rgba(245, 158, 11, 0.28)',
          }}
          title="展开全功能批量生产表格 (支持素材池、循环拼接、自由分屏排版与列设置)"
        >
          <SlidersHorizontal size={13} color="#1a1003" />
          <span>批量表格</span>
          <span
            style={{
              background: 'rgba(0, 0, 0, 0.18)',
              padding: '1px 5px',
              borderRadius: 8,
              fontSize: 10,
              fontWeight: 800,
            }}
          >
            {totalTasks}
          </span>
        </button>

        {/* 次级入口：预设画廊（克制的紫晶暗底边框，有辨识度且不刺眼） */}
        <button
          onClick={() => openDialog('presetGallery')}
          className="ghost"
          style={{
            height: 28,
            padding: '0 10px',
            borderRadius: 5,
            background: 'rgba(139, 92, 246, 0.15)',
            border: '1px solid rgba(139, 92, 246, 0.42)',
            color: '#ede9fe',
            fontSize: 11.5,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            cursor: 'pointer',
          }}
          title="打开覆层预设模板画廊"
        >
          <Palette size={13} color="#c084fc" />
          <span>预设画廊</span>
        </button>

        {/* 次级入口：大量制作（克制的天青蓝暗底边框） */}
        <button
          onClick={() => openDialog('bulkCreate')}
          className="ghost"
          style={{
            height: 28,
            padding: '0 10px',
            borderRadius: 5,
            background: 'rgba(14, 165, 233, 0.14)',
            border: '1px solid rgba(56, 189, 248, 0.38)',
            color: '#e0f2fe',
            fontSize: 11.5,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            cursor: 'pointer',
          }}
          title="大量制作：文案数据 × 视频模板 = 批量生成"
        >
          <Sparkles size={13} color="#38bdf8" />
          <span>大量制作</span>
        </button>

        <div style={{ width: 1, height: 18, background: '#232850', margin: '0 2px' }} />

        {/* 快捷添加行（翠绿提示色） */}
        <button
          onClick={() => addRow(true)}
          className="ghost"
          style={{
            width: 28,
            height: 28,
            padding: 0,
            borderRadius: 5,
            background: 'rgba(16, 185, 129, 0.14)',
            border: '1px solid rgba(16, 185, 129, 0.36)',
            color: '#34d399',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
          title="添加任务行 (继承当前行模板和取景)"
        >
          <Plus size={14} />
        </button>

        <button
          onClick={handleClipboardPaste}
          className="ghost"
          style={{
            width: 28,
            height: 28,
            padding: 0,
            borderRadius: 5,
            background: 'rgba(99, 102, 241, 0.12)',
            border: '1px solid rgba(99, 102, 241, 0.3)',
            color: '#a5b4fc',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
          title="粘贴文案：从剪贴板读取表格数据批量填入选中行"
        >
          <ClipboardPaste size={13} />
        </button>

        <button
          onClick={() => openDialog('multiPresetAssign')}
          className="ghost"
          style={{
            position: 'relative',
            height: 28,
            padding: randomMaterialCount > 0 ? '0 7px 0 6px' : 0,
            width: randomMaterialCount > 0 ? 'auto' : 28,
            minWidth: 28,
            borderRadius: 5,
            fontSize: 12.5,
            background: randomMaterialCount > 0
              ? 'linear-gradient(135deg, rgba(245, 158, 11, 0.22), rgba(217, 119, 6, 0.28))'
              : 'rgba(245, 158, 11, 0.1)',
            border: randomMaterialCount > 0
              ? '1px solid rgba(245, 158, 11, 0.58)'
              : '1px solid rgba(245, 158, 11, 0.28)',
            boxShadow: randomMaterialCount > 0 ? '0 0 10px rgba(245, 158, 11, 0.22)' : 'none',
            color: '#fbbf24',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          title={
            randomMaterialCount > 0
              ? `🎲 批量混排配片中心 · [${currentTab?.name || '当前表格'} 已记忆 ${randomMaterialCount} 个随机素材]${
                  randomFolderSummary ? `\n已挂载文件夹: ${randomFolderSummary}` : ''
                }\n💡 点击打开配片中心 / 微调素材池与轮配设置`
              : '批量混排配片中心：画面布局混排 / 副视频防重随机填充 / 覆层预设轮配'
          }
        >
          <span>🎲</span>
          {randomMaterialCount > 0 && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                color: '#fef3c7',
                background: 'rgba(245, 158, 11, 0.3)',
                padding: '0 4px',
                borderRadius: 4,
                border: '1px solid rgba(245, 158, 11, 0.45)',
                lineHeight: '16px',
                height: 16,
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              {randomMaterialCount > 99 ? '99+' : randomMaterialCount}
            </span>
          )}
        </button>
      </div>

      {/* 分区 3: 右侧 - 导出控制中心 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          flexShrink: 0,
          marginLeft: 'auto',
        }}
      >
        <button
          onClick={handlePickOutputDir}
          className="ghost"
          style={{
            height: 28,
            padding: '0 8px',
            fontSize: 11,
            color: '#cbd5e1',
            background: 'rgba(255, 255, 255, 0.05)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: 5,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            maxWidth: 115,
            cursor: 'pointer',
          }}
          title={`当前导出目录: ${project.outputDir || '默认 (桌面/Split_Export)'} (点击更改)`}
        >
          <Folder size={13} color="#f59e0b" />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {project.outputDir ? project.outputDir.split(/[\\/]/).pop() || '导出目录' : '导出目录'}
          </span>
        </button>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            background: 'rgba(0, 0, 0, 0.35)',
            padding: '2px 4px',
            borderRadius: 5,
            border: '1px solid rgba(255, 255, 255, 0.1)',
            fontSize: 10.5,
          }}
        >
          <button
            onClick={handleTogglePerfMode}
            className="ghost"
            style={{
              height: 20,
              padding: '0 5px',
              fontSize: 10,
              fontWeight: 700,
              color: perfMode === 'silent' ? '#34d399' : '#fbbf24',
              background: perfMode === 'silent' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.18)',
              border: perfMode === 'silent' ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(245, 158, 11, 0.4)',
              borderRadius: 3,
              cursor: 'pointer',
              marginRight: 2,
            }}
            title={
              perfMode === 'silent'
                ? '当前：🍃 后台静默模式 (不卡电脑) — 点击切换为 🚀 全速模式'
                : '当前：🚀 全速极速模式 (性能拉满) — 点击切换为 🍃 静默模式'
            }
          >
            {perfMode === 'silent' ? '🍃静默' : '🚀全速'}
          </button>
          {[1, 2, 3, 4].map((t) => (
            <button
              key={t}
              onClick={() => handleSetConcurrency(t)}
              className="ghost"
              style={{
                height: 20,
                padding: '0 5px',
                fontSize: 10,
                fontWeight: concurrency === t ? 800 : 500,
                color: concurrency === t ? '#38bdf8' : '#7c85a6',
                background: concurrency === t ? 'rgba(56, 189, 248, 0.18)' : 'transparent',
                borderRadius: 3,
                border: concurrency === t ? '1px solid rgba(56, 189, 248, 0.38)' : '1px solid transparent',
                cursor: 'pointer',
              }}
              title={`设置并发渲染线程数为 ${t} 线程`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* 核心视觉焦点 2：批量导出（高对比度电光宝蓝主行动按钮） */}
        <button
          onClick={() => openDialog('render')}
          style={{
            height: 31,
            padding: '0 15px',
            borderRadius: 6,
            background: 'linear-gradient(135deg, #2563eb 0%, #4f46e5 100%)',
            border: '1px solid rgba(96, 165, 250, 0.45)',
            color: '#ffffff',
            fontSize: 12,
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            cursor: 'pointer',
            boxShadow: '0 2px 14px rgba(59, 130, 246, 0.42)',
            letterSpacing: 0.2,
            transition: 'all 0.15s ease',
          }}
          title="打开批量渲染与导出队列管理工作台"
        >
          <Play size={12} fill="#ffffff" />
          <span>批量导出</span>
          <span
            style={{
              background: 'rgba(255, 255, 255, 0.24)',
              padding: '1px 7px',
              borderRadius: 10,
              fontSize: 10.5,
              fontWeight: 900,
            }}
          >
            {selectedCount > 0 ? `${selectedCount}/${totalTasks}` : totalTasks}
          </span>
        </button>

        <div style={{ width: 1, height: 18, background: '#232850', margin: '0 2px' }} />

        {/* 视图模式切换：单屏精修 ↔ 多卡视觉审核 */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
            background: 'rgba(0, 0, 0, 0.35)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            borderRadius: 6,
            padding: 2,
          }}
        >
          <button
            type="button"
            onClick={() => setWorkspaceViewMode('single')}
            className="ghost"
            style={{
              height: 22,
              padding: '0 7px',
              borderRadius: 4,
              fontSize: 10.5,
              fontWeight: workspaceViewMode === 'single' ? 700 : 500,
              color: workspaceViewMode === 'single' ? '#e0f2fe' : '#94a3b8',
              background: workspaceViewMode === 'single' ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
              border:
                workspaceViewMode === 'single'
                  ? '1px solid rgba(56, 189, 248, 0.45)'
                  : '1px solid transparent',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              cursor: 'pointer',
            }}
            title="单视频精修预览视图"
          >
            <MonitorPlay size={11} />
            <span>精修</span>
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceViewMode('grid')}
            className="ghost"
            style={{
              height: 22,
              padding: '0 7px',
              borderRadius: 4,
              fontSize: 10.5,
              fontWeight: workspaceViewMode === 'grid' ? 700 : 500,
              color: workspaceViewMode === 'grid' ? '#fef3c7' : '#94a3b8',
              background: workspaceViewMode === 'grid' ? 'rgba(245, 158, 11, 0.22)' : 'transparent',
              border:
                workspaceViewMode === 'grid'
                  ? '1px solid rgba(245, 158, 11, 0.48)'
                  : '1px solid transparent',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              cursor: 'pointer',
            }}
            title="多任务卡片视觉审核视图（支持统一时间线拖拽抽检全部任务）"
          >
            <LayoutGrid size={11} />
            <span>多卡审核</span>
          </button>
        </div>

        <button
          onClick={toggleLeftSidebar}
          className="ghost"
          style={{
            height: 28,
            width: 28,
            padding: 0,
            borderRadius: 5,
            color: isLeftSidebarCollapsed ? '#64748b' : '#38bdf8',
            background: isLeftSidebarCollapsed ? 'transparent' : 'rgba(56, 189, 248, 0.12)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
          title={isLeftSidebarCollapsed ? '展开左侧任务列表' : '收起左侧任务列表'}
        >
          <ListOrdered size={14} />
        </button>

        <button
          onClick={togglePreview}
          className="ghost"
          style={{
            height: 28,
            width: 28,
            padding: 0,
            borderRadius: 5,
            color: isPreviewCollapsed ? '#64748b' : '#38bdf8',
            background: isPreviewCollapsed ? 'transparent' : 'rgba(56, 189, 248, 0.12)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
          title={isPreviewCollapsed ? '展开右侧属性检查器' : '收起右侧属性检查器'}
        >
          {isPreviewCollapsed ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>

        <button
          onClick={() => openDialog('settings')}
          className="ghost"
          style={{
            height: 28,
            padding: '0 8px',
            borderRadius: 5,
            color: '#38bdf8',
            background: 'rgba(56, 189, 248, 0.1)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
          title="全局设置中心"
        >
          <Settings size={13} />
          <span>设置</span>
        </button>
      </div>
    </header>
  );
};
