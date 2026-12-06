import React, { useState, useEffect, useRef } from 'react';
import { useStore } from '../../store/index.js';
import { cleanTitleFromFilename } from '../../../shared/naming.js';
import { loadImportTitleRule } from '../../utils/namingPrefs.js';
import {
  X,
  Check,
  Maximize2,
  Copy,
  Trash2,
  WrapText,
  Type,
  Sparkles,
  RefreshCw,
} from 'lucide-react';

export const TextExpandModal: React.FC = () => {
  const { textEditorData, closeTextEditor, project, activeTabId, activeRowId } = useStore();
  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow = currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];
  const [val, setVal] = useState('');
  const [copyTip, setCopyTip] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (textEditorData) {
      setVal(textEditorData.initialText || '');
      // 自动聚焦并在末尾就绪
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(
            textareaRef.current.value.length,
            textareaRef.current.value.length
          );
        }
      }, 50);
    }
  }, [textEditorData]);

  if (!textEditorData) return null;

  const handleSave = () => {
    textEditorData.onSave(val);
    closeTextEditor();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeTextEditor();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSave();
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(val);
      setCopyTip(true);
      setTimeout(() => setCopyTip(false), 1500);
    } catch {}
  };

  // 换行辅助
  const handleInsertBreak = () => {
    if (!textareaRef.current) return;
    const start = textareaRef.current.selectionStart;
    const end = textareaRef.current.selectionEnd;
    const nextVal = val.substring(0, start) + '\n' + val.substring(end);
    setVal(nextVal);
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(start + 1, start + 1);
      }
    }, 10);
  };

  const RICH_TAG_TOKEN_RE =
    /(\[\/?(?:b|i|u|s|color(?:=[^\]]+)?|c(?:=[^\]]+)?|size(?:=[^\]]+)?|bg(?:=[^\]]+)?|mark(?:=[^\]]+)?)\]|<\/?(?:b|i|u|s|c|color|mark|span|font|bg)(?:\s+[^>]*)?>)/gi;

  // 英文首字母大写转换 (Title Case)，跳过 BBCode / HTML 富文本标签
  const handleTitleCase = () => {
    const transformed = val
      .split(RICH_TAG_TOKEN_RE)
      .map((seg, idx) =>
        idx % 2 === 1
          ? seg
          : seg.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase())
      )
      .join('');
    setVal(transformed);
  };

  // 大小写切换（仅转换可见文本，保留富文本标签原样）
  const handleToggleCase = () => {
    const plain = val.replace(RICH_TAG_TOKEN_RE, '');
    const toLower = plain.length > 0 && plain === plain.toUpperCase();
    const transformed = val
      .split(RICH_TAG_TOKEN_RE)
      .map((seg, idx) => (idx % 2 === 1 ? seg : toLower ? seg.toLowerCase() : seg.toUpperCase()))
      .join('');
    setVal(transformed);
  };

  const lineCount = val ? val.split(/\r?\n/).length : 0;
  const charCount = val.replace(RICH_TAG_TOKEN_RE, '').length;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999999,
        background: 'rgba(0, 0, 0, 0.82)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={closeTextEditor}
    >
      <div
        style={{
          width: '90vw',
          maxWidth: 780,
          background: '#131326',
          border: '1px solid #2e2e5e',
          borderRadius: 10,
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.8)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#e2e8f0',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题栏 */}
        <div
          style={{
            padding: '12px 18px',
            background: '#161630',
            borderBottom: '1px solid #24244c',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 5,
                background: 'linear-gradient(135deg, #38bdf8, #6366f1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              <Maximize2 size={15} />
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#f8fafc' }}>
                {textEditorData.title || '大屏幕文案编辑'}
              </div>
              <div style={{ fontSize: 10, color: '#94a3b8' }}>
                支持长篇文案舒适输入、多行排版与换行预览
              </div>
            </div>
          </div>

          <button
            onClick={closeTextEditor}
            className="ghost"
            style={{ padding: 6, color: '#94a3b8', borderRadius: 4 }}
            title="关闭 (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* 顶部快捷小工具栏 */}
        <div
          style={{
            padding: '6px 18px',
            background: '#0d0d1e',
            borderBottom: '1px solid #1f1f3e',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11,
          }}
        >
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button
              onClick={handleInsertBreak}
              className="ghost"
              style={{
                padding: '3px 8px',
                fontSize: 10.5,
                color: '#38bdf8',
                background: 'rgba(56, 189, 248, 0.1)',
                border: '1px solid rgba(56, 189, 248, 0.25)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="在光标处插入换行"
            >
              <WrapText size={12} />
              <span>插入换行</span>
            </button>

            {activeRow?.longVideo && (
              <button
                type="button"
                onClick={() => {
                  const rule = loadImportTitleRule(useStore.getState().settings);
                  const clean = cleanTitleFromFilename(activeRow.longVideo, rule) || activeRow.longVideo.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '';
                  if (clean) setVal(clean);
                }}
                className="ghost"
                style={{
                  padding: '3px 8px',
                  fontSize: 10.5,
                  color: '#fbbf24',
                  background: 'rgba(251, 191, 36, 0.1)',
                  border: '1px solid rgba(251, 191, 36, 0.25)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  borderRadius: 3,
                }}
                title={`从当前行 1号视频重新提取标题: ${activeRow.longVideo.split(/[\\/]/).pop()}`}
              >
                <RefreshCw size={12} />
                <span>从1号视频提取</span>
              </button>
            )}

            <button
              onClick={handleTitleCase}
              className="ghost"
              style={{
                padding: '3px 8px',
                fontSize: 10.5,
                color: '#c4b5fd',
                background: 'rgba(168, 85, 247, 0.1)',
                border: '1px solid rgba(168, 85, 247, 0.25)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="英文首字母大写 (Title Case)"
            >
              <Type size={12} />
              <span>首字母大写</span>
            </button>

            <button
              onClick={handleToggleCase}
              className="ghost"
              style={{
                padding: '3px 8px',
                fontSize: 10.5,
                color: '#cbd5e1',
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
              }}
              title="切换全部大写 / 全部小写"
            >
              <span>大小写切换</span>
            </button>

            <button
              onClick={handleCopy}
              className="ghost"
              style={{
                padding: '3px 8px',
                fontSize: 10.5,
                color: copyTip ? '#10b981' : '#94a3b8',
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Copy size={12} />
              <span>{copyTip ? '已复制✔' : '复制文案'}</span>
            </button>

            <button
              onClick={() => setVal('')}
              className="ghost"
              style={{
                padding: '3px 8px',
                fontSize: 10.5,
                color: '#f87171',
                background: 'rgba(239, 68, 68, 0.08)',
                border: '1px solid rgba(239, 68, 68, 0.2)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="清空当前输入"
            >
              <Trash2 size={12} />
              <span>清空</span>
            </button>
          </div>

          <div style={{ display: 'flex', gap: 10, color: '#64748b', fontSize: 10.5 }}>
            <span>
              字数: <strong style={{ color: '#38bdf8' }}>{charCount}</strong>
            </span>
            <span>
              行数: <strong style={{ color: '#fbbf24' }}>{lineCount}</strong>
            </span>
          </div>
        </div>

        {/* 核心大文本编辑区 */}
        <div style={{ padding: '14px 18px', background: '#0a0a16' }}>
          <textarea
            ref={textareaRef}
            value={val}
            onChange={(e) => setVal(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="在此输入或粘贴长篇文案..."
            style={{
              width: '100%',
              height: 320,
              background: '#101024',
              color: '#f8fafc',
              border: '1px solid #282855',
              borderRadius: 6,
              padding: '12px 14px',
              fontSize: 13.5,
              lineHeight: 1.6,
              boxSizing: 'border-box',
              fontFamily:
                "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'PingFang SC', 'Microsoft YaHei', monospace",
              resize: 'vertical',
              outline: 'none',
              boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.5)',
            }}
          />
        </div>

        {/* 底部按钮栏 */}
        <div
          style={{
            padding: '10px 18px',
            background: '#15152e',
            borderTop: '1px solid #24244c',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: 11, color: '#64748b' }}>
            💡 快捷键提示：按 <kbd style={{ padding: '1px 5px', background: '#252545', borderRadius: 3, color: '#ccc' }}>Esc</kbd> 取消退出，按 <kbd style={{ padding: '1px 5px', background: '#252545', borderRadius: 3, color: '#38bdf8' }}>Ctrl + Enter</kbd> 快速保存
          </span>

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              onClick={closeTextEditor}
              className="ghost"
              style={{ padding: '6px 14px', fontSize: 12, color: '#94a3b8' }}
            >
              取消 (Esc)
            </button>
            <button
              onClick={handleSave}
              style={{
                padding: '6px 20px',
                borderRadius: 5,
                background: 'linear-gradient(135deg, #38bdf8, #2563eb)',
                border: 'none',
                color: '#fff',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: '0 4px 14px rgba(37, 99, 235, 0.4)',
              }}
            >
              <Check size={14} />
              <span>保存修改 (Ctrl+Enter)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
