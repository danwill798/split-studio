import React from 'react';
import { useStore } from '../store/index.js';
import {
  Maximize2,
  ArrowUpDown,
  RotateCcw,
  Sliders,
  Check,
} from 'lucide-react';

export const FramingPanel: React.FC = () => {
  const {
    project,
    activeTabId,
    activeRowId,
    updateRow,
    batchApplyToSelected,
    updateProjectDefaults,
    selectedRowIds,
  } = useStore();

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow = currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];
  const defaults = project.defaults;

  if (!activeRow) {
    return (
      <div style={{ padding: 20, color: 'var(--text-muted)' }}>
        请选择一行数据以调整分屏与取景视觉
      </div>
    );
  }

  const longFraming = activeRow.longFraming || defaults.longFraming;
  const shortFraming = activeRow.shortFraming || defaults.shortFraming;
  const longPos = activeRow.longPosition || defaults.longPosition || 'top';

  const updateLong = (patch: Partial<typeof longFraming>) => {
    updateRow(activeRow.id, {
      longFraming: { ...longFraming, ...patch },
    });
  };

  const updateShort = (patch: Partial<typeof shortFraming>) => {
    updateRow(activeRow.id, {
      shortFraming: { ...shortFraming, ...patch },
    });
  };

  const toggleLongPos = () => {
    const next = longPos === 'top' ? 'bottom' : 'top';
    updateRow(activeRow.id, { longPosition: next });
  };

  // 批量应用取景到选中行
  const applyToSelected = () => {
    if (selectedRowIds.length === 0) {
      alert('请先勾选要应用的行！');
      return;
    }
    batchApplyToSelected({
      longFraming,
      shortFraming,
      longPosition: longPos,
    });
    alert(`已将分屏取景参数同步到选中的 ${selectedRowIds.length} 行！`);
  };

  // 应用到全批次
  const applyToAll = () => {
    if (!currentTab) return;
    if (!confirm(`确认将当前取景参数应用到批次全部 ${currentTab.rows.length} 行？`)) return;
    currentTab.rows.forEach((r) => {
      updateRow(r.id, {
        longFraming,
        shortFraming,
        longPosition: longPos,
      });
    });
    alert(`已同步到全批次！`);
  };

  // 保存为默认取景
  const saveAsDefaults = () => {
    updateProjectDefaults({
      longFraming: {
        focusX: longFraming.focusX ?? 50,
        focusY: longFraming.focusY ?? 30,
        zoom: longFraming.zoom ?? 1.0,
      },
      shortFraming: {
        focusX: shortFraming.focusX ?? 50,
        focusY: shortFraming.focusY ?? 50,
        zoom: shortFraming.zoom ?? 1.0,
      },
      longPosition: longPos,
    });
    alert('已保存为全工程默认分屏取景规格！');
  };

  return (
    <div
      style={{
        width: 380,
        height: '100%',
        background: 'var(--bg-sidebar)',
        borderLeft: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        overflowY: 'auto',
        padding: '14px 16px',
        boxSizing: 'border-box',
        gap: 16,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-subtle)', paddingBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, color: 'var(--text-primary)' }}>
          <Sliders size={15} color="#38bdf8" />
          <span>分屏与取景视觉参数</span>
        </div>
      </div>

      {/* 分屏上下位置对调 */}
      <div style={{ background: 'var(--bg-card)', padding: '12px 14px', borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: 'var(--text-primary)' }}>
          分屏排版布局
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            当前排版: <strong style={{ color: '#38bdf8' }}>{longPos === 'top' ? '长视频在上 · 短视频在下' : '短视频在上 · 长视频在下'}</strong>
          </span>
          <button onClick={toggleLongPos} className="primary" style={{ padding: '4px 10px', fontSize: 11 }}>
            <ArrowUpDown size={12} style={{ marginRight: 4 }} />
            <span>上下互换</span>
          </button>
        </div>
      </div>

      {/* 上方视频取景 */}
      <div style={{ background: 'var(--bg-card)', padding: '12px 14px', borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#3b82f6' }}>
            📹 上方视频取景 (主画面)
          </div>
          <button
            onClick={() => updateLong({ focusY: 50, focusX: 50, zoom: 1.0 })}
            className="ghost"
            style={{ padding: '2px 6px', fontSize: 10 }}
            title="重置为默认值"
          >
            <RotateCcw size={10} style={{ marginRight: 2 }} />
            <span>重置</span>
          </button>
        </div>

        {/* 16:9 居中填满一键适配 */}
        <div style={{ marginBottom: 10 }}>
          <button
            type="button"
            onClick={() => updateLong({ focusX: 50, focusY: 50, zoom: 1.0 })}
            style={{
              width: '100%',
              padding: '6px 8px',
              fontSize: 11,
              fontWeight: 600,
              background: 'rgba(59, 130, 246, 0.15)',
              border: '1px solid rgba(59, 130, 246, 0.45)',
              color: '#60a5fa',
              borderRadius: 6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              cursor: 'pointer',
            }}
            title="高度占满分屏高度(Y轴100%)，两侧自然居中裁切，上下不留黑边"
          >
            <span>📱 16:9横屏居中占满 (Y轴撑满 · 两侧裁切)</span>
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 2 }}>
              <span>垂直重心 Focus Y (头部/身体):</span>
              <strong style={{ color: '#38bdf8' }}>{longFraming.focusY ?? 30}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={longFraming.focusY ?? 30}
              onChange={(e) => updateLong({ focusY: Number(e.target.value) })}
              style={{ width: '100%', accentColor: '#3b82f6' }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 2 }}>
              <span>水平重心 Focus X (左右居中):</span>
              <strong style={{ color: '#3b82f6' }}>{longFraming.focusX ?? 50}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={longFraming.focusX ?? 50}
              onChange={(e) => updateLong({ focusX: Number(e.target.value) })}
              style={{ width: '100%', accentColor: '#3b82f6' }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 2 }}>
              <span>画面放大 Zoom:</span>
              <strong style={{ color: '#3b82f6' }}>{(longFraming.zoom ?? 1.0).toFixed(2)}x</strong>
            </div>
            <input
              type="range"
              min={1.0}
              max={3.0}
              step={0.05}
              value={longFraming.zoom ?? 1.0}
              onChange={(e) => updateLong({ zoom: parseFloat(e.target.value) })}
              style={{ width: '100%', accentColor: '#3b82f6' }}
            />
          </div>
        </div>
      </div>

      {/* 下方视频取景 */}
      <div style={{ background: 'var(--bg-card)', padding: '12px 14px', borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#06b6d4' }}>
            🔁 下方视频取景 (副画面)
          </div>
          <button
            onClick={() => updateShort({ focusY: 50, focusX: 50, zoom: 1.0 })}
            className="ghost"
            style={{ padding: '2px 6px', fontSize: 10 }}
          >
            <RotateCcw size={10} style={{ marginRight: 2 }} />
            <span>重置</span>
          </button>
        </div>

        {/* 16:9 居中填满一键适配 */}
        <div style={{ marginBottom: 10 }}>
          <button
            type="button"
            onClick={() => updateShort({ focusX: 50, focusY: 50, zoom: 1.0 })}
            style={{
              width: '100%',
              padding: '6px 8px',
              fontSize: 11,
              fontWeight: 600,
              background: 'rgba(6, 182, 212, 0.15)',
              border: '1px solid rgba(6, 182, 212, 0.45)',
              color: '#38bdf8',
              borderRadius: 6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              cursor: 'pointer',
            }}
            title="高度占满分屏高度(Y轴100%)，两侧自然居中裁切，上下不留黑边"
          >
            <span>📱 16:9横屏居中占满 (Y轴撑满 · 两侧裁切)</span>
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 2 }}>
              <span>垂直重心 Focus Y:</span>
              <strong style={{ color: '#06b6d4' }}>{shortFraming.focusY ?? 50}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={shortFraming.focusY ?? 50}
              onChange={(e) => updateShort({ focusY: Number(e.target.value) })}
              style={{ width: '100%', accentColor: '#06b6d4' }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 2 }}>
              <span>水平重心 Focus X:</span>
              <strong style={{ color: '#06b6d4' }}>{shortFraming.focusX ?? 50}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={shortFraming.focusX ?? 50}
              onChange={(e) => updateShort({ focusX: Number(e.target.value) })}
              style={{ width: '100%', accentColor: '#06b6d4' }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 2 }}>
              <span>画面放大 Zoom:</span>
              <strong style={{ color: '#06b6d4' }}>{(shortFraming.zoom ?? 1.0).toFixed(2)}x</strong>
            </div>
            <input
              type="range"
              min={1.0}
              max={3.0}
              step={0.05}
              value={shortFraming.zoom ?? 1.0}
              onChange={(e) => updateShort({ zoom: parseFloat(e.target.value) })}
              style={{ width: '100%', accentColor: '#06b6d4' }}
            />
          </div>
        </div>
      </div>

      {/* 批量同步与默认操作 */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'auto' }}>
        <button onClick={applyToSelected} className="primary" style={{ padding: '7px 0', fontSize: 11 }}>
          <Check size={12} style={{ marginRight: 4 }} />
          <span>同步到选中行 ({selectedRowIds.length}行)</span>
        </button>
        <button onClick={applyToAll} className="ghost" style={{ padding: '6px 0', fontSize: 11 }}>
          <span>同步到批次全部行</span>
        </button>
        <button onClick={saveAsDefaults} className="ghost" style={{ padding: '6px 0', fontSize: 11, color: '#f59e0b' }}>
          <span>设为工程默认分屏参数</span>
        </button>
      </div>
    </div>
  );
};
