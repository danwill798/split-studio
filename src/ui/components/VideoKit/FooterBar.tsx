import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { Play, CheckCircle2, AlertCircle, Loader2, FolderOpen, Settings2 } from 'lucide-react';

export const FooterBar: React.FC = () => {
  const {
    project,
    activeTabId,
    selectedRowIds,
    queueState,
    openDialog,
    setActiveRow,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      activeTabId: s.activeTabId,
      selectedRowIds: s.selectedRowIds,
      queueState: s.queueState,
      openDialog: s.openDialog,
      setActiveRow: s.setActiveRow,
    }))
  );

  const currentTab = project?.tabs?.find((t) => t.id === activeTabId) || project?.tabs?.[0];
  const rows = currentTab?.rows || [];
  const rowCount = rows.length;
  const targetRows = selectedRowIds.length > 0 ? rows.filter((r) => selectedRowIds.includes(r.id)) : rows;
  const targetCount = targetRows.length;
  const tabLayout = currentTab?.layout || 'split2';

  const incompleteRowIds = targetRows
    .filter((r) => {
      const effLayout = r.layout || tabLayout;
      if (!r.longVideo) return true;
      if (effLayout !== 'single' && !r.shortLoop) return true;
      return false;
    })
    .map((r) => r.id);

  const handleStartExport = () => {
    openDialog('render');
  };

  return (
    <div
      style={{
        height: 38,
        background: '#101028',
        borderTop: '1px solid #1a1a3a',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 16px',
        fontSize: 12,
        userSelect: 'none',
        flexShrink: 0,
      }}
    >
      {/* 左侧：任务计数与队列状态 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <span style={{ color: '#8888b8', fontWeight: 600 }}>
          {rowCount} 个任务
        </span>

        {targetCount > 0 && (
          incompleteRowIds.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                useStore.setState({ selectedRowIds: incompleteRowIds });
                setActiveRow(incompleteRowIds[0]);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                height: 22,
                padding: '0 8px',
                fontSize: 11,
                borderRadius: 4,
                background: 'rgba(245, 158, 11, 0.14)',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                color: '#fbbf24',
                cursor: 'pointer',
              }}
              title="点击自动勾选并定位缺失主视频或副视频的行，方便一键补齐或删除"
            >
              <AlertCircle size={12} />
              <span>{incompleteRowIds.length} 行缺素材（点击定位）</span>
            </button>
          ) : (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11,
                padding: '2px 7px',
                borderRadius: 4,
                background: 'rgba(16, 185, 129, 0.1)',
                border: '1px solid rgba(16, 185, 129, 0.25)',
                color: '#34d399',
              }}
              title="待导出行的主副视频素材均已就绪"
            >
              <CheckCircle2 size={11} />
              <span>素材齐备</span>
            </span>
          )
        )}

        {queueState && queueState.total > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              padding: '2px 8px',
              borderRadius: 4,
              background: queueState.isRunning ? 'rgba(56, 189, 248, 0.12)' : 'rgba(16, 185, 129, 0.12)',
              border: `1px solid ${queueState.isRunning ? 'rgba(56, 189, 248, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
              color: queueState.isRunning ? '#38bdf8' : '#10b981',
            }}
          >
            {queueState.isRunning ? (
              <Loader2 size={12} className="spin" />
            ) : queueState.failed > 0 ? (
              <AlertCircle size={12} color="#f87171" />
            ) : (
              <CheckCircle2 size={12} />
            )}
            <span>
              队列进度: {queueState.completed} / {queueState.total}
              {queueState.failed > 0 && ` (${queueState.failed} 失败)`}
            </span>
          </div>
        )}
      </div>

      {/* 中间：提示信息 */}
      <div style={{ color: '#555577', fontSize: 11, display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>💡 提示: 拖动左侧分界线可调整上下画幅比例 · 选中的行优先批量导出</span>
      </div>

      {/* 右侧：导出设置与开始导出按钮 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          onClick={() => openDialog('render')}
          className="ghost"
          style={{
            height: 28,
            padding: '0 12px',
            fontSize: 11,
            borderRadius: 4,
            border: '1px solid rgba(255,255,255,0.12)',
            background: 'rgba(255,255,255,0.04)',
            color: '#cbd5e1',
            display: 'flex',
            alignItems: 'center',
            gap: 5,
          }}
          title="设置导出文件夹路径、并发线程数 (1~4线程) 及覆盖规则"
        >
          <Settings2 size={13} color="#38bdf8" />
          <span>导出设置</span>
        </button>

        <button
          onClick={handleStartExport}
          className="primary"
          style={{
            height: 28,
            padding: '0 18px',
            fontSize: 12,
            fontWeight: 700,
            borderRadius: 4,
            background: 'linear-gradient(135deg, #00BBDD, #0088cc)',
            boxShadow: '0 2px 8px rgba(0, 187, 221, 0.35)',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Play size={13} fill="currentColor" />
          <span>开始导出 ({targetCount} 条)</span>
        </button>
      </div>

    </div>
  );
};
