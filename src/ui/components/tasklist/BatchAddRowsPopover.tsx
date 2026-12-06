import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LayoutGrid, Plus, X } from 'lucide-react';

export interface BatchAddRowsPopoverProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  totalRows: number;
  activeRowIndex: number; // 0-based; -1 if none
  onClose: () => void;
  onSubmit: (options: { count: number; position: 'end' | 'after'; inheritCurrent: boolean }) => void;
  onOpenBulkCreate: () => void;
}

const QUICK_COUNTS = [5, 10, 20, 50, 100] as const;
const POPOVER_WIDTH = 248;

export const BatchAddRowsPopover: React.FC<BatchAddRowsPopoverProps> = ({
  open,
  anchorRef,
  totalRows,
  activeRowIndex,
  onClose,
  onSubmit,
  onOpenBulkCreate,
}) => {
  const [countRaw, setCountRaw] = useState('50');
  const [position, setPosition] = useState<'end' | 'after'>('end');
  const [inheritCurrent, setInheritCurrent] = useState(true);
  const [coords, setCoords] = useState<{ left: number; bottom: number }>({ left: 8, bottom: 48 });
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const safeCount = Math.max(1, Math.min(500, Math.floor(Number(countRaw) || 1)));

  useLayoutEffect(() => {
    if (!open) return;
    const updatePos = () => {
      const anchor = anchorRef.current;
      if (!anchor || typeof window === 'undefined') return;
      const rect = anchor.getBoundingClientRect();
      const left = Math.max(8, Math.min(window.innerWidth - POPOVER_WIDTH - 8, rect.left));
      const bottom = Math.max(12, window.innerHeight - rect.top + 6);
      setCoords({ left, bottom });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  const canInsertAfter = totalRows > 0 && activeRowIndex >= 0;
  const effectivePos = canInsertAfter ? position : 'end';
  const previewText =
    effectivePos === 'end'
      ? `将在表尾新增 #${totalRows + 1} ~ #${totalRows + safeCount}（共 ${safeCount} 行），总计 ${totalRows + safeCount} 行`
      : `将在 #${activeRowIndex + 1} 之后插入 ${safeCount} 行，总计 ${totalRows + safeCount} 行`;

  const handleConfirm = () => {
    onSubmit({ count: safeCount, position: effectivePos, inheritCurrent });
    onClose();
  };

  return (
    <div
      ref={popRef}
      style={{
        position: 'fixed',
        left: coords.left,
        bottom: coords.bottom,
        width: POPOVER_WIDTH,
        zIndex: 9999,
        padding: 12,
        borderRadius: 10,
        background: '#10142c',
        border: '1px solid rgba(56, 189, 248, 0.42)',
        boxShadow: '0 18px 44px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(15, 23, 42, 0.85)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        color: '#e2e8f0',
        fontSize: 11,
        boxSizing: 'border-box',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* 标题栏 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#f1f5f9' }}>
          <LayoutGrid size={13} color="#34d399" />
          <span>批量添加任务行</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#94a3b8',
            padding: 2,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 4,
          }}
          title="关闭 (Esc)"
        >
          <X size={13} />
        </button>
      </div>

      {/* 快捷数量胶囊 */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {QUICK_COUNTS.map((v) => {
            const active = safeCount === v;
            return (
              <button
                key={v}
                type="button"
                onClick={() => setCountRaw(String(v))}
                style={{
                  flex: 1,
                  height: 23,
                  borderRadius: 5,
                  fontSize: 10.5,
                  fontWeight: active ? 700 : 600,
                  fontVariantNumeric: 'tabular-nums',
                  background: active ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                  border: active ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.1)',
                  color: active ? '#7dd3fc' : '#cbd5e1',
                  cursor: 'pointer',
                }}
              >
                +{v}
              </button>
            );
          })}
        </div>

        {/* 自定义行数 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span style={{ fontSize: 10.5, color: '#94a3b8', flexShrink: 0 }}>自定义</span>
          <input
            ref={inputRef}
            type="number"
            min={1}
            max={500}
            value={countRaw}
            onChange={(e) => setCountRaw(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                handleConfirm();
              }
            }}
            style={{
              width: 72,
              height: 24,
              borderRadius: 5,
              padding: '0 8px',
              background: '#131630',
              border: '1px solid #2d3466',
              color: '#f8fafc',
              fontSize: 12,
              fontWeight: 700,
              textAlign: 'center',
              fontVariantNumeric: 'tabular-nums',
              outline: 'none',
            }}
          />
          <span style={{ fontSize: 10.5, color: '#94a3b8' }}>行（1~500）</span>
        </div>
      </div>

      {/* 插入位置 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 10.5, color: '#94a3b8', flexShrink: 0 }}>位置</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1 }}>
          {(
            [
              { key: 'end', label: '表尾追加', disabled: false },
              { key: 'after', label: '当前行后', disabled: !canInsertAfter },
            ] as const
          ).map((item) => {
            const active = effectivePos === item.key;
            return (
              <button
                key={item.key}
                type="button"
                disabled={item.disabled}
                onClick={() => setPosition(item.key)}
                style={{
                  flex: 1,
                  height: 23,
                  borderRadius: 5,
                  fontSize: 10.5,
                  fontWeight: active ? 700 : 500,
                  background: active ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255, 255, 255, 0.04)',
                  border: active ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.1)',
                  color: active ? '#7dd3fc' : item.disabled ? '#475569' : '#cbd5e1',
                  cursor: item.disabled ? 'not-allowed' : 'pointer',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 继承当前行排版与预设 */}
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 10.5,
          color: '#cbd5e1',
          cursor: 'pointer',
          userSelect: 'none',
        }}
      >
        <input
          type="checkbox"
          checked={inheritCurrent}
          onChange={(e) => setInheritCurrent(e.target.checked)}
          style={{ accentColor: '#38bdf8', width: 13, height: 13, margin: 0, cursor: 'pointer' }}
        />
        <span>继承当前行的排版、画幅与预设</span>
      </label>

      {/* 实时编号预览 */}
      <div
        style={{
          padding: '6px 8px',
          borderRadius: 6,
          background: 'rgba(16, 185, 129, 0.1)',
          border: '1px solid rgba(16, 185, 129, 0.3)',
          color: '#6ee7b7',
          fontSize: 10.5,
          lineHeight: 1.35,
          fontWeight: 500,
        }}
      >
        {previewText}
      </div>

      {/* 确认按钮 */}
      <button
        type="button"
        onClick={handleConfirm}
        style={{
          width: '100%',
          height: 29,
          borderRadius: 6,
          background: 'linear-gradient(135deg, #059669, #10b981)',
          border: '1px solid rgba(52, 211, 153, 0.6)',
          color: '#ffffff',
          fontSize: 11.5,
          fontWeight: 700,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          cursor: 'pointer',
        }}
      >
        <Plus size={13} />
        <span>确认添加 {safeCount} 行</span>
      </button>

      {/* 已有 Excel 文案直达入口 */}
      <div
        style={{
          paddingTop: 7,
          borderTop: '1px solid rgba(255, 255, 255, 0.09)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 10,
          color: '#94a3b8',
        }}
      >
        <span>已有 Excel 文案？</span>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenBulkCreate();
          }}
          style={{
            background: 'transparent',
            border: 'none',
            padding: 0,
            color: '#38bdf8',
            fontSize: 10.5,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          粘贴多列批量生成 →
        </button>
      </div>
    </div>
  );
};
