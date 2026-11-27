import React, { useState, useMemo } from 'react';
import { useStore } from '../../store/index.js';
import { X, Check, FileSpreadsheet } from 'lucide-react';

const AVAILABLE_FIELDS = [
  { key: '__ignore__', label: '（忽略此列）' },
  { key: 'exportName', label: '导出命名' },
  { key: 'longVideo', label: '📹 上方视频 (上屏素材)' },
  { key: 'shortIntro', label: '下屏开头 (可选)' },
  { key: 'shortLoop', label: '🔁 下方视频 / 下左视频' },
  { key: 'shortLoopRight', label: '🎬 下右副视频 (540宽)' },
  { key: 'text:title', label: '💬 标题文案' },
  { key: 'text:invite', label: '💬 邀请文案' },
  { key: 'bgm', label: '🎵 BGM 配乐' },
];

export const MultiColumnPasteModal: React.FC = () => {
  const { dialogs, closeDialog, multiPasteData, applyColumnValues, saveProjectNow } = useStore();

  const data = multiPasteData?.rows || [];
  const colCount = data[0]?.length || 0;

  // 为每列分配默认映射
  const [mappings, setMappings] = useState<Record<number, string>>({});

  // 默认根据列序号做合理猜测
  useMemo(() => {
    if (colCount > 0) {
      const init: Record<number, string> = {};
      const guess = ['text:title', 'longVideo', 'shortLoop', 'exportName', 'text:invite', 'bgm'];
      for (let i = 0; i < colCount; i++) {
        init[i] = guess[i] || '__ignore__';
      }
      setMappings(init);
    }
  }, [colCount]);

  if (!dialogs.multiPaste || data.length === 0) return null;

  const handleApply = () => {
    for (let c = 0; c < colCount; c++) {
      const fieldKey = mappings[c];
      if (!fieldKey || fieldKey === '__ignore__') continue;

      const columnValues = data.map((r) => r[c] || '');
      applyColumnValues(fieldKey, columnValues, { mode: 'overwrite' });
    }

    saveProjectNow();
    closeDialog('multiPaste');
    alert(`成功将剪贴板 ${data.length} 行表格数据映射填入相应列！`);
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('multiPaste')}>
      <div className="modal-content" style={{ width: 680 }} onClick={(e) => e.stopPropagation()}>
        {/* 头部 */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: '#10b981' }}>
            <FileSpreadsheet size={18} />
            <span>多列表格粘贴导入向导（检测到 {data.length} 行 × {colCount} 列）</span>
          </div>
          <button onClick={() => closeDialog('multiPaste')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 内容 */}
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            请为剪贴板中的每一列指定要填入的目标字段：
          </div>

          {/* 列映射选择器 */}
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colCount}, 1fr)`, gap: 8 }}>
            {Array.from({ length: colCount }).map((_, c) => (
              <div key={c} style={{ background: 'var(--bg-input)', padding: 8, borderRadius: 6, border: '1px solid var(--border-subtle)' }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#38bdf8', marginBottom: 4 }}>
                  第 {c + 1} 列
                </div>
                <select
                  value={mappings[c] || '__ignore__'}
                  onChange={(e) => setMappings({ ...mappings, [c]: e.target.value })}
                  style={{ width: '100%', fontSize: 11, padding: '3px 4px' }}
                >
                  {AVAILABLE_FIELDS.map((f) => (
                    <option key={f.key} value={f.key}>{f.label}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* 前 3 行数据预览 */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, color: '#aaa' }}>
              剪贴板前 3 行数据预览:
            </div>
            <div
              style={{
                background: 'rgba(0,0,0,0.3)',
                borderRadius: 6,
                padding: '8px 12px',
                fontSize: 11,
                overflowX: 'auto',
              }}
            >
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-subtle)' }}>
                    <th style={{ padding: 4, textAlign: 'left', width: 40 }}>#</th>
                    {Array.from({ length: colCount }).map((_, c) => (
                      <th key={c} style={{ padding: 4, textAlign: 'left' }}>
                        第 {c + 1} 列 ({AVAILABLE_FIELDS.find((f) => f.key === mappings[c])?.label || '未映射'})
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.slice(0, 3).map((row, rIdx) => (
                    <tr key={rIdx} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                      <td style={{ padding: 4, color: 'var(--text-muted)' }}>{rIdx + 1}</td>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} style={{ padding: 4, color: '#e2e8f0', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* 底部 */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
          }}
        >
          <button onClick={() => closeDialog('multiPaste')} className="ghost">
            取消
          </button>
          <button onClick={handleApply} className="primary">
            <Check size={14} />
            <span>确认导入到表格</span>
          </button>
        </div>
      </div>
    </div>
  );
};
