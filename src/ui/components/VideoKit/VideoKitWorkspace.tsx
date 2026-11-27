import React from 'react';
import { TabBar } from './TabBar.js';
import { ActionPanel } from './ActionPanel.js';
import { VideoKitBatchTable } from './BatchTable.js';
import { FooterBar } from './FooterBar.js';
import { ColumnSettingsModal } from './ColumnSettingsModal.js';
import { CycleAssignModal } from './CycleAssignModal.js';
import { MultiColumnPasteModal } from './MultiColumnPasteModal.js';
import { ProjectManagerModal } from './ProjectManagerModal.js';

export const VideoKitWorkspace: React.FC = () => {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        background: '#0d0d1e',
        overflow: 'hidden',
      }}
    >
      {/* 顶部标签栏 */}
      <TabBar />

      {/* 可折叠的操作面板与批量参数总设置 */}
      <ActionPanel />

      {/* 核心批量表格体 */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        <VideoKitBatchTable />
      </div>

      {/* 底部任务与导出状态栏 */}
      <FooterBar />

      {/* VideoKit 专属对话框 */}
      <ColumnSettingsModal />
      <CycleAssignModal />
      <MultiColumnPasteModal />
      <ProjectManagerModal />
    </div>
  );
};
