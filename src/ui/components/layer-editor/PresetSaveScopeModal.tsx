import React from 'react';
import { Save, X } from 'lucide-react';

export interface PresetSaveScopeModalProps {
  presetName: string;
  otherCount: number;
  onIsolate: () => void;
  onSyncAll: () => void;
  onSaveAsNew: () => void;
  onClose: () => void;
}

/** 更新模板时的范围选择弹窗（图层面板与预设画廊共用） */
export const PresetSaveScopeModal: React.FC<PresetSaveScopeModalProps> = ({
  presetName,
  otherCount,
  onIsolate,
  onSyncAll,
  onSaveAsNew,
  onClose,
}) => {
  const optionStyle = (bg: string, border: string): React.CSSProperties => ({
    width: '100%',
    height: 'auto',
    minHeight: 0,
    boxSizing: 'border-box',
    padding: '11px 14px',
    borderRadius: 8,
    background: bg,
    border: `1px solid ${border}`,
    cursor: 'pointer',
    textAlign: 'left',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    gap: 4,
    whiteSpace: 'normal',
    wordBreak: 'break-word',
    overflowWrap: 'anywhere',
    lineHeight: 1.45,
  });

  const subTextStyle = (color: string): React.CSSProperties => ({
    width: '100%',
    fontSize: 11,
    color,
    lineHeight: 1.45,
    whiteSpace: 'normal',
    wordBreak: 'break-word',
    overflowWrap: 'anywhere',
    textAlign: 'left',
  });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100010,
        background: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: 470,
          maxWidth: '92vw',
          boxSizing: 'border-box',
          background: '#151626',
          border: '1px solid #2e3252',
          borderRadius: 12,
          padding: '18px 20px',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.8)',
          color: '#e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              fontSize: 15,
              fontWeight: 700,
              minWidth: 0,
              flex: 1,
              lineHeight: 1.4,
              wordBreak: 'break-word',
              overflowWrap: 'anywhere',
            }}
          >
            <Save size={17} color="#38bdf8" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>更新模板「{presetName}」</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ghost"
            style={{ padding: 4, color: '#94a3b8', flexShrink: 0 }}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>
          当前工作表还有 <b style={{ color: '#38bdf8' }}>{otherCount} 条任务</b> 在使用这个模板，
          它们要不要一起变成新样式？（各行标题文案不受影响，可 Ctrl+Z 撤销）
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            onClick={onSyncAll}
            style={optionStyle('linear-gradient(135deg, #1e3a5f 0%, #172554 100%)', '#3b82f6')}
          >
            <div style={{ width: '100%', fontSize: 13, fontWeight: 700, color: '#ffffff', whiteSpace: 'normal' }}>
              🔄 更新模板并同步全部 {otherCount + 1} 条（批量矩阵推荐）
            </div>
            <div style={subTextStyle('#93c5fd')}>
              所有使用「{presetName}」的任务立即换成最新样式，后续新套用也都是新样式
            </div>
          </button>

          <button
            type="button"
            onClick={onIsolate}
            style={optionStyle('linear-gradient(135deg, #064e3b 0%, #065f46 100%)', '#10b981')}
          >
            <div style={{ width: '100%', fontSize: 13, fontWeight: 700, color: '#ffffff', whiteSpace: 'normal' }}>
              🔒 只更新模板 + 当前这条
            </div>
            <div style={subTextStyle('#a7f3d0')}>
              已配好的其余 {otherCount} 条保持现在的样子不动，只有以后新套用的才是新样式
            </div>
          </button>

          <button type="button" onClick={onSaveAsNew} style={optionStyle('#1e1b38', '#4c3d8f')}>
            <div style={{ width: '100%', fontSize: 12.5, fontWeight: 700, color: '#f3e8ff', whiteSpace: 'normal' }}>
              ➕ 不动原模板，另存为新模板…
            </div>
            <div style={subTextStyle('#c4b5fd')}>
              原模板「{presetName}」保持不变，当前画布存为一个新名称的模板
            </div>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="ghost"
          style={{
            marginTop: 2,
            padding: '7px 12px',
            borderRadius: 6,
            background: 'rgba(255,255,255,0.05)',
            border: '1px solid rgba(255,255,255,0.1)',
            color: '#94a3b8',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          取消
        </button>
      </div>
    </div>
  );
};
