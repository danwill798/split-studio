import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import { Check, X } from 'lucide-react';

export const PromptModal: React.FC = () => {
  const { promptModal, closePrompt } = useStore(
    useShallow((s) => ({ promptModal: s.promptModal, closePrompt: s.closePrompt }))
  );
  const [val, setVal] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (promptModal) {
      setVal(promptModal.defaultValue || '');
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
    }
  }, [promptModal]);

  if (!promptModal) return null;

  const handleConfirm = () => {
    const trimmed = val.trim();
    if (!trimmed && !promptModal.allowEmpty) return;
    promptModal.onConfirm(trimmed);
    closePrompt();
  };

  const handleCancel = () => {
    if (promptModal.onCancel) promptModal.onCancel();
    closePrompt();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      handleConfirm();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancel();
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999999,
        background: 'rgba(5, 5, 16, 0.78)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={handleCancel}
    >
      <div
        style={{
          width: 440,
          background: '#121226',
          border: '1px solid #2e2e54',
          borderRadius: 10,
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.65)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          animation: 'fadeInScale 0.15s ease-out',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid #1f1f3a',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>{promptModal.title}</div>
          <button
            onClick={handleCancel}
            style={{
              background: 'none',
              border: 'none',
              color: '#8888aa',
              cursor: 'pointer',
              padding: 2,
              display: 'flex',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* 内容 */}
        <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {promptModal.message && (
            <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.5 }}>{promptModal.message}</div>
          )}
          <input
            ref={inputRef}
            type="text"
            value={val}
            placeholder={promptModal.placeholder || '请输入...'}
            onChange={(e) => setVal(e.target.value)}
            onKeyDown={handleKeyDown}
            style={{
              width: '100%',
              height: 36,
              background: '#0d0d1a',
              border: '1px solid #3b82f6',
              borderRadius: 6,
              color: '#f8fafc',
              fontSize: 13,
              padding: '0 12px',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* 底部按钮 */}
        <div
          style={{
            padding: '12px 18px',
            background: 'rgba(0, 0, 0, 0.25)',
            borderTop: '1px solid #1f1f3a',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          <button
            onClick={handleCancel}
            style={{
              height: 30,
              padding: '0 14px',
              fontSize: 12,
              background: 'transparent',
              border: '1px solid #2e2e50',
              borderRadius: 5,
              color: '#94a3b8',
              cursor: 'pointer',
            }}
          >
            取消 (Esc)
          </button>
          <button
            onClick={handleConfirm}
            style={{
              height: 30,
              padding: '0 16px',
              fontSize: 12,
              fontWeight: 600,
              background: '#2563eb',
              border: 'none',
              borderRadius: 5,
              color: '#ffffff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Check size={14} />
            <span>{promptModal.confirmText || '确定 (Enter)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
