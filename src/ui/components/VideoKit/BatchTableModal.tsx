import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import { TabBar } from './TabBar.js';
import { ActionPanel } from './ActionPanel.js';
import { VideoKitBatchTable } from './BatchTable.js';
import { Check } from 'lucide-react';

export const BatchTableModal: React.FC = () => {
  const {
    dialogs,
    closeDialog,
    project,
    activeTabId,
    saveProjectNow,
  } = useStore(
    useShallow((s) => ({
      dialogs: s.dialogs,
      closeDialog: s.closeDialog,
      project: s.project,
      activeTabId: s.activeTabId,
      saveProjectNow: s.saveProjectNow,
    }))
  );

  if (!dialogs.batchTable) return null;

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rowCount = currentTab?.rows.length || 0;

  const handleApplyAndClose = async () => {
    await saveProjectNow();
    closeDialog('batchTable');
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9000,
        background: '#0d0d1e',
        display: 'flex',
        flexDirection: 'column',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* 顶部标签栏与工程指示 (完全对齐 VideoKit) */}
      <TabBar />

      {/* 可展开/收起的操作面板与批量参数总设置 (完全对齐 VideoKit) */}
      <ActionPanel />

      {/* 核心批量表格体 */}
      <div style={{ flex: 1, overflow: 'hidden', minHeight: 0 }}>
        <VideoKitBatchTable />
      </div>

      {/* 底部状态栏：任务计数 + 提示 + 应用更改并关闭按钮 (完全对齐 VideoKit 截图) */}
      <div
        style={{
          height: 38,
          background: '#101026',
          borderTop: '1px solid #1a1a3a',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 16px',
          fontSize: 12,
          flexShrink: 0,
        }}
      >
        {/* 左侧：任务计数 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#94a3b8', fontSize: 11, fontWeight: 600 }}>
          <span>{rowCount} 个任务</span>
        </div>

        {/* 中间：提示信息 (参考 VideoKit) */}
        <div style={{ color: '#555577', fontSize: 11, display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>💡 提示: 粘贴文本按行分隔；素材拖拽到单元格可覆盖当前行；设置素材文件夹后可一键批量分配素材文件</span>
        </div>

        {/* 右侧：应用更改并关闭大按钮 (VideoKit 绿色) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            onClick={() => closeDialog('batchTable')}
            className="ghost"
            style={{
              height: 28,
              padding: '0 12px',
              fontSize: 11,
              color: '#8888aa',
            }}
          >
            取消
          </button>

          <button
            onClick={handleApplyAndClose}
            style={{
              height: 28,
              padding: '0 16px',
              borderRadius: 4,
              background: 'linear-gradient(135deg, #10b981, #059669)',
              border: 'none',
              color: '#ffffff',
              fontSize: 12,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
              boxShadow: '0 2px 8px rgba(16, 185, 129, 0.35)',
            }}
            title="保存所有更改并返回视频预览工作台"
          >
            <Check size={14} />
            <span>应用更改并关闭</span>
          </button>
        </div>
      </div>
    </div>
  );
};
