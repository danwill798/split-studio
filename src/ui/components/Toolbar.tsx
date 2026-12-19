import React from 'react';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import { processRowAiFraming } from '../ai/faceFraming.js';
import {
  Plus,
  FileSpreadsheet,
  Files,
  Sparkles,
  Trash2,
  Copy,
  Play,
  Layers,
} from 'lucide-react';

export const Toolbar: React.FC = () => {
  const {
    addRow,
    deleteRows,
    duplicateRow,
    selectedRowIds,
    activeRowId,
    openDialog,
    presets,
    batchApplyToSelected,
    project,
    activeTabId,
  } = useStore();

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const hasSelection = selectedRowIds.length > 0;

  const handleApplyPreset = (presetId: string) => {
    if (!presetId) return;
    if (hasSelection) {
      batchApplyToSelected({ presetId });
    } else if (activeRowId) {
      useStore.getState().updateRow(activeRowId, { presetId });
    }
  };

  const handleStartRenderSelected = () => {
    openDialog('render');
  };

  return (
    <div
      style={{
        height: 44,
        background: 'var(--bg-app)',
        borderBottom: '1px solid var(--border-subtle)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 16px',
        gap: 12,
      }}
    >
      {/* 左侧主要操作 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          onClick={() => addRow(true)}
          className="primary"
          style={{ padding: '6px 12px' }}
          title="新增行（默认继承当前选中行的取景与样式设置）"
        >
          <Plus size={15} />
          <span>添加行</span>
        </button>

        <button
          onClick={() => openDialog('import')}
          style={{ padding: '6px 12px' }}
          title="从 Excel / CSV / TSV 导入表格数据"
        >
          <FileSpreadsheet size={15} color="#10b981" />
          <span>导入表格</span>
        </button>

        <button
          onClick={() => openDialog('assign')}
          style={{ padding: '6px 12px' }}
          title="选择多个文件，按顺序填入某一列（也可以从文件夹导入）"
        >
          <Files size={15} color="#3b82f6" />
          <span>批量选文件</span>
        </button>

        <div style={{ width: 1, height: 18, background: 'var(--border-subtle)' }} />

        {/* 预设快速选择器 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <Layers size={14} color="#f59e0b" />
          <span style={{ color: 'var(--text-muted)' }}>预设:</span>
          <select
            onChange={(e) => handleApplyPreset(e.target.value)}
            defaultValue=""
            style={{ fontSize: 12, padding: '4px 8px', maxWidth: 160 }}
          >
            <option value="" disabled>
              应用预设...
            </option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={async () => {
            const targetRows = selectedRowIds.length > 0
              ? currentTab.rows.filter((r) => selectedRowIds.includes(r.id))
              : activeRowId
              ? currentTab.rows.filter((r) => r.id === activeRowId)
              : currentTab.rows;

            if (targetRows.length === 0) return;

            const { probeMap, updateRow, project, presets } = useStore.getState();
            let successCount = 0;

            for (const r of targetRows) {
              const rowIndex = Math.max(0, currentTab.rows.findIndex((x) => x.id === r.id));
              const res = await processRowAiFraming(r, project, probeMap, { presets, rowIndex });
              if (res.longFraming) {
                updateRow(r.id, {
                  longFraming: { ...r.longFraming, ...res.longFraming },
                  aiFraming: res.aiStatus,
                });
                successCount++;
              }
            }
            alert(`AI 智能取景完成！成功分析并优化了 ${successCount} 行视频的构图。`);
          }}
          className="ghost"
          style={{ color: '#c084fc', border: '1px solid rgba(192, 132, 252, 0.2)' }}
          title="使用 AI 自动识别并计算画面居中取景"
        >
          <Sparkles size={14} />
          <span>AI 取景</span>
        </button>
      </div>

      {/* 右侧批量控制与导出 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {activeRowId && (
          <button
            onClick={() => duplicateRow(activeRowId)}
            className="ghost"
            style={{ fontSize: 12, padding: '5px 8px' }}
            title="复制当前聚焦行"
          >
            <Copy size={14} />
            <span>复制行</span>
          </button>
        )}

        {hasSelection && (
          <button
            onClick={() => {
              if (confirm(`确认删除已勾选的 ${selectedRowIds.length} 行数据？`)) {
                deleteRows(selectedRowIds);
              }
            }}
            className="danger"
            style={{ fontSize: 12, padding: '5px 10px' }}
          >
            <Trash2 size={14} />
            <span>删除选中 ({selectedRowIds.length})</span>
          </button>
        )}

        <button
          onClick={handleStartRenderSelected}
          className="success"
          style={{ padding: '6px 14px' }}
          title="加入渲染队列导出 MP4 视频"
        >
          <Play size={14} />
          <span>{hasSelection ? `导出选中 (${selectedRowIds.length})` : '导出全部'}</span>
        </button>
      </div>
    </div>
  );
};
