import React, { Suspense, lazy, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from './store/index.js';
import * as api from './api/index.js';
import { TopMenuBar } from './components/TopMenuBar.js';
import { LeftTaskSidebar } from './components/LeftTaskSidebar.js';
import { PreviewPanel } from './components/Preview/PreviewPanel.js';
import { TaskReviewGrid } from './components/Preview/TaskReviewGrid.js';
import { dispatchPreviewCommand, PreviewCommand } from './components/Preview/previewCommands.js';
import { RightWorkspace } from './components/RightWorkspace.js';
import { PromptModal } from './components/PromptModal.js';
import { FfmpegSetupModal } from './components/FfmpegSetupModal.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';

// 安全懒加载封装：若因发版或热重载导致旧 chunk 404，自动拦截并刷新拉取最新代码
function safeLazy<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  chunkName: string
) {
  return lazy(async () => {
    const key = `vk_chunk_reload_${chunkName}`;
    try {
      const mod = await factory();
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.removeItem(key);
        } catch {}
      }
      return mod;
    } catch (error: any) {
      const msg = error?.message || String(error || '');
      const isChunkError =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('error loading dynamically imported module');
      if (isChunkError && typeof window !== 'undefined') {
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1');
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      }
      throw error;
    }
  });
}

// 按需懒加载低频大型弹窗与二级工作台，显著缩减首屏 JS 体积
const BatchTableModal = safeLazy(
  () => import('./components/VideoKit/BatchTableModal.js').then((m) => ({ default: m.BatchTableModal })),
  'BatchTableModal'
);
const BatchDropDialog = safeLazy(
  () => import('./components/BatchDropDialog.js').then((m) => ({ default: m.BatchDropDialog })),
  'BatchDropDialog'
);
const ImportDialog = safeLazy(
  () => import('./components/ImportDialog.js').then((m) => ({ default: m.ImportDialog })),
  'ImportDialog'
);
const AssignDialog = safeLazy(
  () => import('./components/AssignDialog.js').then((m) => ({ default: m.AssignDialog })),
  'AssignDialog'
);
const PresetEditor = safeLazy(
  () => import('./components/PresetEditor.js').then((m) => ({ default: m.PresetEditor })),
  'PresetEditor'
);
const RenderPanel = safeLazy(
  () => import('./components/RenderPanel.js').then((m) => ({ default: m.RenderPanel })),
  'RenderPanel'
);
const SettingsDialog = safeLazy(
  () => import('./components/SettingsDialog.js').then((m) => ({ default: m.SettingsDialog })),
  'SettingsDialog'
);
const BulkCreateModal = safeLazy(
  () => import('./components/VideoKit/BulkCreateModal.js').then((m) => ({ default: m.BulkCreateModal })),
  'BulkCreateModal'
);
const AutoMatchGroupModal = safeLazy(
  () => import('./components/VideoKit/AutoMatchGroupModal.js').then((m) => ({ default: m.AutoMatchGroupModal })),
  'AutoMatchGroupModal'
);
const PresetGalleryModal = safeLazy(
  () => import('./components/VideoKit/PresetGalleryModal.js').then((m) => ({ default: m.PresetGalleryModal })),
  'PresetGalleryModal'
);
const MountChoiceModal = safeLazy(
  () => import('./components/VideoKit/MountChoiceModal.js').then((m) => ({ default: m.MountChoiceModal })),
  'MountChoiceModal'
);
const MultiPresetAssignModal = safeLazy(
  () => import('./components/VideoKit/MultiPresetAssignModal.js').then((m) => ({ default: m.MultiPresetAssignModal })),
  'MultiPresetAssignModal'
);
const TextExpandModal = safeLazy(
  () => import('./components/VideoKit/TextExpandModal.js').then((m) => ({ default: m.TextExpandModal })),
  'TextExpandModal'
);
const ColumnSettingsModal = safeLazy(
  () => import('./components/VideoKit/ColumnSettingsModal.js').then((m) => ({ default: m.ColumnSettingsModal })),
  'ColumnSettingsModal'
);
const CycleAssignModal = safeLazy(
  () => import('./components/VideoKit/CycleAssignModal.js').then((m) => ({ default: m.CycleAssignModal })),
  'CycleAssignModal'
);
const MultiColumnPasteModal = safeLazy(
  () => import('./components/VideoKit/MultiColumnPasteModal.js').then((m) => ({ default: m.MultiColumnPasteModal })),
  'MultiColumnPasteModal'
);
const ProjectManagerModal = safeLazy(
  () => import('./components/VideoKit/ProjectManagerModal.js').then((m) => ({ default: m.ProjectManagerModal })),
  'ProjectManagerModal'
);
const FindReplaceModal = safeLazy(
  () => import('./components/VideoKit/FindReplaceModal.js').then((m) => ({ default: m.FindReplaceModal })),
  'FindReplaceModal'
);
const RelinkMediaModal = safeLazy(
  () => import('./components/RelinkMediaModal.js').then((m) => ({ default: m.RelinkMediaModal })),
  'RelinkMediaModal'
);

export default function App() {
  const {
    init,
    saveProjectNow,
    syncProjectFromServer,
    settings,
    openMountChoice,
    undo,
    redo,
    togglePreviewLock,
    workspaceViewMode,
    dialogs,
    dropFilesData,
    mountChoiceData,
    textEditorData,
    multiPasteData,
  } = useStore(
    useShallow((s) => ({
      init: s.init,
      saveProjectNow: s.saveProjectNow,
      syncProjectFromServer: s.syncProjectFromServer,
      settings: s.settings,
      openMountChoice: s.openMountChoice,
      undo: s.undo,
      redo: s.redo,
      togglePreviewLock: s.togglePreviewLock,
      workspaceViewMode: s.workspaceViewMode,
      dialogs: s.dialogs,
      dropFilesData: s.dropFilesData,
      mountChoiceData: s.mountChoiceData,
      textEditorData: s.textEditorData,
      multiPasteData: s.multiPasteData,
    }))
  );

  useEffect(() => {
    init();
  }, [init]);

  // 仅当用户在「设置」中开启 MCP 外部 AI 控制接口时，才订阅后端工程变更 SSE（关闭时零连接开销）
  useEffect(() => {
    if (!settings?.mcpEnabled || typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/projects/events');
    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data?.type === 'project-updated' && data?.source === 'mcp' && typeof data.projectName === 'string') {
          syncProjectFromServer(data.projectName);
        }
      } catch {}
    };
    return () => {
      es.close();
    };
  }, [settings?.mcpEnabled, syncProjectFromServer]);

  // 全局快捷键监听 (Ctrl+S 保存, Ctrl+Z 撤销, Ctrl+Shift+Z/Ctrl+Y 重做, L 切换预览锁定, S 换副 / W 互换主副 / R 循环画幅)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = (activeEl?.tagName || '').toLowerCase();
      const isInput = tag === 'input' || tag === 'textarea' || activeEl?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveProjectNow();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (!isInput) {
          if (e.shiftKey) {
            e.preventDefault();
            redo();
          } else {
            e.preventDefault();
            undo();
          }
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (!isInput) {
          e.preventDefault();
          redo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        useStore.getState().openDialog('findReplace');
      } else if (e.key.toLowerCase() === 'l' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!isInput) {
          e.preventDefault();
          togglePreviewLock();
        }
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !isInput && tag !== 'select') {
        // 预览快捷操作：S 换副 / W 互换主副位置 / R 循环画幅（X 排除会移动文件，刻意不绑定）
        const key = e.key.toLowerCase();
        const cmd: PreviewCommand | null =
          key === 's' ? 'shuffle' : key === 'w' ? 'swap' : key === 'r' ? 'ratio' : null;
        if (cmd) {
          const st = useStore.getState();
          const anyModalOpen =
            Object.values(st.dialogs).some(Boolean) ||
            Boolean(st.textEditorData || st.multiPasteData || st.dropFilesData || st.mountChoiceData);
          if (!anyModalOpen) {
            e.preventDefault();
            dispatchPreviewCommand(cmd);
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [saveProjectNow, undo, redo, togglePreviewLock]);

  // 全局文件拖入路由分发
  useEffect(() => {
    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const handleDrop = async (e: DragEvent) => {
      e.preventDefault();
      if (useStore.getState().dialogs.multiPresetAssign) return;
      if (!e.dataTransfer) return;
      const scanned = await api.extractDroppedMedia(e.dataTransfer);
      if (scanned.allFiles.length > 0) {
        const paths = scanned.allFiles;
        const isAudioOnly = paths.every((p) => /\.(mp3|wav|m4a|aac|flac|ogg|wma)$/i.test(p));
        const colKey = isAudioOnly ? 'bgm' : 'longVideo';
        openMountChoice({ colKey, files: paths });
      }
    };

    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, [openMountChoice]);

  // 全局数值拖拽调节与滚轮微调
  useEffect(() => {
    const triggerInputValue = (input: HTMLInputElement, nextVal: number) => {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      const strVal = String(nextVal);
      if (nativeSetter) {
        nativeSetter.call(input, strVal);
      } else {
        input.value = strVal;
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const getStepAndPrecision = (input: HTMLInputElement, startVal: number) => {
      const rawStep = input.getAttribute('step');
      let step = rawStep && rawStep !== 'any' ? parseFloat(rawStep) : NaN;
      if (Number.isNaN(step) || step <= 0) {
        const maxAttr = parseFloat(input.getAttribute('max') || '');
        if (!Number.isNaN(maxAttr) && maxAttr <= 5) {
          step = 0.05;
        } else if (Math.abs(startVal) > 0 && Math.abs(startVal) < 1 && !Number.isInteger(startVal)) {
          step = 0.05;
        } else {
          step = 1;
        }
      }
      const stepStr = String(step);
      const decimals = stepStr.includes('.') ? stepStr.split('.')[1].length : 0;
      return { step, decimals };
    };

    const clampAndRound = (val: number, input: HTMLInputElement, decimals: number) => {
      const minAttr = parseFloat(input.getAttribute('min') || '');
      const maxAttr = parseFloat(input.getAttribute('max') || '');
      let res = val;
      if (!Number.isNaN(minAttr)) res = Math.max(minAttr, res);
      if (!Number.isNaN(maxAttr)) res = Math.min(maxAttr, res);
      const factor = Math.pow(10, Math.max(decimals, 2));
      return Math.round(res * factor) / factor;
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      let targetInput: HTMLInputElement | null = null;
      if (target instanceof HTMLInputElement && target.type === 'number' && !target.disabled && !target.readOnly) {
        targetInput = target;
      } else if (
        (target.tagName === 'SPAN' || target.tagName === 'LABEL' || target.tagName === 'STRONG') &&
        !target.closest('button, a, select, textarea')
      ) {
        const parent = target.parentElement;
        if (parent && parent.children.length <= 6) {
          const numIn =
            (parent.querySelector(
              'input[type="number"]:not(:disabled), input[type="range"]:not(:disabled)'
            ) as HTMLInputElement | null) ||
            (parent.parentElement && parent.parentElement.children.length <= 4
              ? (parent.parentElement.querySelector(
                  'input[type="number"]:not(:disabled), input[type="range"]:not(:disabled)'
                ) as HTMLInputElement | null)
              : null);
          if (numIn) targetInput = numIn;
        }
      }

      if (!targetInput) return;

      const startX = e.clientX;
      const startVal = parseFloat(targetInput.value) || 0;
      const { step, decimals } = getStepAndPrecision(targetInput, startVal);
      let isScrubbing = false;

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const dx = moveEvent.clientX - startX;
        if (!isScrubbing && Math.abs(dx) >= 3) {
          isScrubbing = true;
          document.body.classList.add('is-scrubbing-number');
          if (document.activeElement === targetInput) {
            window.getSelection()?.removeAllRanges();
          }
        }
        if (!isScrubbing || !targetInput) return;

        moveEvent.preventDefault();
        const mult = moveEvent.shiftKey ? 5 : moveEvent.altKey ? 0.2 : 1;
        const deltaSteps = Math.round(dx / 2);
        const rawNext = startVal + deltaSteps * step * mult;
        const nextVal = clampAndRound(rawNext, targetInput, moveEvent.altKey ? decimals + 1 : decimals);
        triggerInputValue(targetInput, nextVal);
      };

      const handleMouseUp = () => {
        window.removeEventListener('mousemove', handleMouseMove, true);
        window.removeEventListener('mouseup', handleMouseUp, true);
        if (isScrubbing) {
          document.body.classList.remove('is-scrubbing-number');
        }
      };

      window.addEventListener('mousemove', handleMouseMove, true);
      window.addEventListener('mouseup', handleMouseUp, true);
    };

    const handleWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target instanceof HTMLInputElement &&
        target.type === 'number' &&
        document.activeElement === target &&
        !target.disabled &&
        !target.readOnly
      ) {
        e.preventDefault();
        const curVal = parseFloat(target.value) || 0;
        const { step, decimals } = getStepAndPrecision(target, curVal);
        const dir = e.deltaY < 0 ? 1 : -1;
        const mult = e.shiftKey ? 5 : e.altKey ? 0.2 : 1;
        const nextVal = clampAndRound(curVal + dir * step * mult, target, e.altKey ? decimals + 1 : decimals);
        triggerInputValue(target, nextVal);
      }
    };

    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('wheel', handleWheel);
    };
  }, []);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        background: '#090d16',
      }}
    >
      <ErrorBoundary fallbackTitle="顶部菜单栏异常">
        <TopMenuBar />
      </ErrorBoundary>

      <div
        style={{
          flex: 1,
          display: 'flex',
          width: '100%',
          overflow: 'hidden',
          minHeight: 0,
        }}
      >
        <ErrorBoundary fallbackTitle="左侧任务栏异常">
          <LeftTaskSidebar />
        </ErrorBoundary>

        <div style={{ flex: 1, height: '100%', overflow: 'hidden', minWidth: 0, background: '#070a12' }}>
          {workspaceViewMode === 'grid' ? (
            <ErrorBoundary fallbackTitle="多卡视觉审核视图异常">
              <TaskReviewGrid />
            </ErrorBoundary>
          ) : (
            <ErrorBoundary fallbackTitle="视频预览工作台异常">
              <PreviewPanel />
            </ErrorBoundary>
          )}
        </div>

        <ErrorBoundary fallbackTitle="右侧参数检查器异常">
          <RightWorkspace />
        </ErrorBoundary>
      </div>

      {/* 按需懒加载二级工作台与弹窗（未打开时不占用首屏渲染与下载） */}
      <Suspense fallback={null}>
        {dialogs.batchTable && (
          <ErrorBoundary fallbackTitle="批量表格模块异常">
            <BatchTableModal />
          </ErrorBoundary>
        )}
        {(dialogs.batchDrop || Boolean(dropFilesData)) && <BatchDropDialog />}
        {dialogs.import && <ImportDialog />}
        {dialogs.assign && <AssignDialog />}
        {dialogs.presetEditor && <PresetEditor />}
        {dialogs.render && (
          <ErrorBoundary fallbackTitle="批量渲染与导出模块异常">
            <RenderPanel />
          </ErrorBoundary>
        )}
        {dialogs.settings && <SettingsDialog />}
        {dialogs.bulkCreate && <BulkCreateModal />}
        {dialogs.autoMatch && <AutoMatchGroupModal />}
        {dialogs.presetGallery && (
          <ErrorBoundary fallbackTitle="覆层预设画廊异常">
            <PresetGalleryModal />
          </ErrorBoundary>
        )}
        {(dialogs.mountChoice || Boolean(mountChoiceData)) && <MountChoiceModal />}
        {dialogs.multiPresetAssign && <MultiPresetAssignModal />}
        {Boolean(textEditorData) && <TextExpandModal />}
        {dialogs.columnSettings && <ColumnSettingsModal />}
        {dialogs.cycleAssign && <CycleAssignModal />}
        {(dialogs.multiPaste || Boolean(multiPasteData)) && <MultiColumnPasteModal />}
        {dialogs.projectManager && <ProjectManagerModal />}
        {dialogs.findReplace && <FindReplaceModal />}
        {dialogs.relinkMedia && <RelinkMediaModal />}
      </Suspense>

      <PromptModal />
      <FfmpegSetupModal />
    </div>
  );
}
