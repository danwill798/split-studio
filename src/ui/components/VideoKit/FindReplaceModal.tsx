import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../../store/index.js';
import {
  FindReplaceOptions,
  FindReplaceTargetField,
  FindReplaceTargetRows,
  previewFindMatches,
} from '../../../shared/find-replace.js';
import { Search, Replace, X, Undo2, CheckCircle2, AlertCircle } from 'lucide-react';

export const FindReplaceModal: React.FC = () => {
  const {
    dialogs,
    closeDialog,
    project,
    activeTabId,
    selectedRowIds,
    applyFindReplaceToProject,
    undoFindReplace,
    findReplaceSnapshot,
  } = useStore();

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rows = currentTab?.rows || [];

  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [targetField, setTargetField] = useState<FindReplaceTargetField>('invite');
  const [targetRows, setTargetRows] = useState<FindReplaceTargetRows>(
    selectedRowIds.length > 0 ? 'selected' : 'all'
  );
  const [fuzzyPhone, setFuzzyPhone] = useState(true);
  const [matchCase, setMatchCase] = useState(false);
  const [exactWord, setExactWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);

  const [lastReplacedCount, setLastReplacedCount] = useState<number | null>(null);

  // 当弹窗打开且有选中行时，智能默认选择选中行
  useEffect(() => {
    if (dialogs.findReplace) {
      if (selectedRowIds.length > 0) {
        setTargetRows('selected');
      } else {
        setTargetRows('all');
      }
      setLastReplacedCount(null);
    }
  }, [dialogs.findReplace, selectedRowIds.length]);

  const options: FindReplaceOptions = useMemo(
    () => ({
      query,
      replacement,
      targetField,
      targetRows,
      fuzzyPhone,
      matchCase,
      exactWord,
      useRegex,
    }),
    [query, replacement, targetField, targetRows, fuzzyPhone, matchCase, exactWord, useRegex]
  );

  // 实时匹配结果预览
  const matches = useMemo(() => {
    if (!dialogs.findReplace || !query.trim()) return [];
    return previewFindMatches(rows, options, selectedRowIds);
  }, [dialogs.findReplace, rows, options, selectedRowIds, query]);

  if (!dialogs.findReplace) return null;

  const handleExecute = () => {
    if (!query.trim()) return;
    const { count, affectedRows } = applyFindReplaceToProject(options);
    setLastReplacedCount(count);
  };

  const handleUndo = () => {
    const ok = undoFindReplace();
    if (ok) {
      setLastReplacedCount(null);
    }
  };

  return (
    <div
      className="modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(4px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={() => closeDialog('findReplace')}
    >
      <div
        className="modal-content"
        style={{
          width: 660,
          maxHeight: '88vh',
          background: '#0f172a',
          border: '1px solid #334155',
          borderRadius: 10,
          boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#f8fafc',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid #1e293b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#131d33',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700, color: '#38bdf8' }}>
            <Replace size={17} />
            <span>全局搜索与批量替换 (支持手机号定向替换)</span>
          </div>
          <button
            type="button"
            onClick={() => closeDialog('findReplace')}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: 4,
              borderRadius: 4,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* 主体表单 */}
        <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
          {/* 查找与替换输入框 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                <Search size={12} color="#38bdf8" />
                <span>查找原内容 (原手机号 / 文案):</span>
              </div>
              <input
                type="text"
                autoFocus
                className="rop-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="例如：+ 44 777 842 2371 或输入任意需要替换的文本..."
                style={{
                  width: '100%',
                  height: 34,
                  fontSize: 12.5,
                  padding: '0 10px',
                  background: '#090d16',
                  border: '1px solid #3b82f6',
                  borderRadius: 6,
                  color: '#fff',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                <Replace size={12} color="#10b981" />
                <span>替换为新内容 (新手机号 / 新文案):</span>
              </div>
              <input
                type="text"
                className="rop-input"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                placeholder="例如：+ 1 202 555 0199（输入新号码或留空以删除匹配项）"
                style={{
                  width: '100%',
                  height: 34,
                  fontSize: 12.5,
                  padding: '0 10px',
                  background: '#090d16',
                  border: '1px solid #10b981',
                  borderRadius: 6,
                  color: '#fff',
                  boxSizing: 'border-box',
                }}
              />
            </div>
          </div>

          {/* 查找范围设置：字段范围 + 任务行范围 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, background: 'rgba(255,255,255,0.02)', padding: 10, borderRadius: 6, border: '1px solid #1e293b' }}>
            <div>
              <label style={{ fontSize: 10.5, fontWeight: 600, color: '#94a3b8', display: 'block', marginBottom: 4 }}>
                目标字段范围:
              </label>
              <select
                value={targetField}
                onChange={(e) => setTargetField(e.target.value as FindReplaceTargetField)}
                style={{
                  width: '100%',
                  height: 28,
                  fontSize: 11.5,
                  background: '#131c2e',
                  border: '1px solid #334155',
                  color: '#f8fafc',
                  borderRadius: 4,
                  padding: '0 6px',
                }}
              >
                <option value="invite">📱 仅邀请文案与卡片号码 (专用于改手机号)</option>
                <option value="title">💬 仅标题文案 (title)</option>
                <option value="exportName">🏷️ 仅导出命名 (exportName)</option>
                <option value="media">🎬 仅视频与素材文件路径 (主/副视频/开场/BGM)</option>
                <option value="all">🌐 全部字段 (全表所有文本与素材路径)</option>
              </select>
            </div>

            <div>
              <label style={{ fontSize: 10.5, fontWeight: 600, color: '#94a3b8', display: 'block', marginBottom: 4 }}>
                任务行范围:
              </label>
              <select
                value={targetRows}
                onChange={(e) => setTargetRows(e.target.value as FindReplaceTargetRows)}
                style={{
                  width: '100%',
                  height: 28,
                  fontSize: 11.5,
                  background: '#131c2e',
                  border: '1px solid #334155',
                  color: '#f8fafc',
                  borderRadius: 4,
                  padding: '0 6px',
                }}
              >
                <option value="all">🟢 全部任务行 (当前表共 {rows.length} 行)</option>
                <option value="selected" disabled={selectedRowIds.length === 0}>
                  🔵 仅当前勾选的任务行 ({selectedRowIds.length > 0 ? `已勾选 ${selectedRowIds.length} 行` : '暂未勾选任何行'})
                </option>
              </select>
            </div>
          </div>

          {/* 匹配规则选项 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', fontSize: 11, color: '#cbd5e1' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={fuzzyPhone}
                onChange={(e) => setFuzzyPhone(e.target.checked)}
                style={{ accentColor: '#38bdf8' }}
              />
              <span style={{ color: fuzzyPhone ? '#38bdf8' : '#cbd5e1', fontWeight: fuzzyPhone ? 700 : 400 }}>
                📱 手机号宽松匹配 (自动忽略多余空格与横杠)
              </span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={matchCase}
                onChange={(e) => setMatchCase(e.target.checked)}
                style={{ accentColor: '#38bdf8' }}
              />
              <span>区分大小写</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={exactWord}
                onChange={(e) => setExactWord(e.target.checked)}
                style={{ accentColor: '#38bdf8' }}
              />
              <span>全词匹配</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={useRegex}
                onChange={(e) => setUseRegex(e.target.checked)}
                style={{ accentColor: '#38bdf8' }}
              />
              <span>正则表达式</span>
            </label>
          </div>

          {/* 实时匹配清单预览 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>
                实时匹配结果预览 ({matches.length > 0 ? `🎯 找到 ${matches.length} 处匹配` : '无匹配'})
              </span>
              {matches.length > 0 && (
                <span style={{ fontSize: 10, color: '#64748b' }}>
                  涉及 {new Set(matches.map((m) => m.rowId)).size} 个任务行
                </span>
              )}
            </div>

            <div
              style={{
                height: 140,
                overflowY: 'auto',
                background: '#090d16',
                border: '1px solid #1e293b',
                borderRadius: 6,
                padding: '6px 8px',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {!query.trim() ? (
                <div style={{ color: '#475569', fontSize: 11, textAlign: 'center', marginTop: 45 }}>
                  请输入要查找的原内容或手机号进行实时对比
                </div>
              ) : matches.length === 0 ? (
                <div style={{ color: '#f59e0b', fontSize: 11, textAlign: 'center', marginTop: 45 }}>
                  未在指定范围中找到匹配项
                </div>
              ) : (
                matches.map((m, idx) => (
                  <div
                    key={`${m.rowId}-${m.fieldKey}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 11,
                      padding: '4px 6px',
                      background: 'rgba(255,255,255,0.02)',
                      border: '1px solid rgba(255,255,255,0.04)',
                      borderRadius: 4,
                    }}
                  >
                    <span
                      style={{
                        padding: '1px 5px',
                        borderRadius: 3,
                        background: '#1e293b',
                        color: '#38bdf8',
                        fontSize: 9.5,
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      #{m.rowIndex}
                    </span>
                    <span style={{ color: '#fbbf24', fontSize: 10, flexShrink: 0 }}>
                      {m.fieldLabel}:
                    </span>
                    <span
                      style={{
                        color: '#cbd5e1',
                        fontFamily: 'monospace',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        flex: 1,
                      }}
                    >
                      {m.matchedSnippet}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* 刚刚完成替换时的撤销横幅 */}
          {lastReplacedCount !== null && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 12px',
                background: 'rgba(16, 185, 129, 0.15)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                borderRadius: 6,
                color: '#34d399',
                fontSize: 11.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={16} />
                <span>
                  <b>替换成功！</b> 共更新了 {lastReplacedCount} 处文本。
                </span>
              </div>
              {findReplaceSnapshot && (
                <button
                  type="button"
                  onClick={handleUndo}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '3px 8px',
                    fontSize: 11,
                    fontWeight: 700,
                    background: 'rgba(245, 158, 11, 0.2)',
                    border: '1px solid #f59e0b',
                    color: '#fbbf24',
                    borderRadius: 4,
                    cursor: 'pointer',
                  }}
                  title="撤销刚才执行的替换操作，恢复上一次的内容"
                >
                  <Undo2 size={12} />
                  <span>↩️ 一键撤销本次替换</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* 底部操作条 */}
        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid #1e293b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#090d16',
          }}
        >
          <div style={{ fontSize: 10.5, color: '#64748b' }}>
            提示：快捷键 <kbd style={{ background: '#1e293b', padding: '1px 4px', borderRadius: 3, color: '#cbd5e1' }}>Ctrl + H</kbd> 可随时呼出此弹窗
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => closeDialog('findReplace')}
              style={{
                padding: '6px 14px',
                fontSize: 11.5,
                background: 'transparent',
                border: '1px solid #334155',
                color: '#94a3b8',
                borderRadius: 5,
                cursor: 'pointer',
              }}
            >
              关闭
            </button>
            <button
              type="button"
              disabled={!query.trim() || matches.length === 0}
              onClick={handleExecute}
              style={{
                padding: '6px 16px',
                fontSize: 12,
                fontWeight: 700,
                background: matches.length > 0 ? '#0284c7' : '#1e293b',
                border: matches.length > 0 ? '1px solid #38bdf8' : '1px solid #334155',
                color: matches.length > 0 ? '#ffffff' : '#64748b',
                borderRadius: 5,
                cursor: matches.length > 0 ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                boxShadow: matches.length > 0 ? '0 2px 8px rgba(2, 132, 199, 0.4)' : 'none',
              }}
            >
              <Replace size={14} />
              <span>全部替换 ({matches.length} 处)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
