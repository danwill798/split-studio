import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../../store/index.js';
import {
  FindReplaceOptions,
  FindReplaceTargetField,
  FindReplaceTargetRows,
  previewFindMatches,
} from '../../../shared/find-replace.js';
import {
  scanBatchPhones,
  normalizePhoneKey,
  parsePhoneLines,
} from '../../../shared/phone-groups.js';
import { Search, Replace, X, Undo2, CheckCircle2, Phone } from 'lucide-react';

export const FindReplaceModal: React.FC = () => {
  const {
    dialogs,
    closeDialog,
    project,
    presets,
    phoneGroups,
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

  const [lastReplaceResult, setLastReplaceResult] = useState<{
    count: number;
    affectedRows: number;
  } | null>(null);

  // 当弹窗打开且有选中行时，智能默认选择选中行
  useEffect(() => {
    if (dialogs.findReplace) {
      if (selectedRowIds.length > 0) {
        setTargetRows('selected');
      } else {
        setTargetRows('all');
      }
      setLastReplaceResult(null);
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

  // 自动扫描当前批次正在使用的全部手机号（穿透模板行、WA卡与普通文本图层）
  const scannedPhones = useMemo(() => {
    if (!dialogs.findReplace) return [];
    return scanBatchPhones(
      rows,
      presets,
      project.defaults.presetId,
      selectedRowIds,
      targetRows
    );
  }, [dialogs.findReplace, rows, presets, project.defaults.presetId, selectedRowIds, targetRows]);

  // 实时匹配结果预览（穿透模板行与含号码文本层）
  const matches = useMemo(() => {
    if (!dialogs.findReplace || !query.trim()) return [];
    return previewFindMatches(
      rows,
      options,
      selectedRowIds,
      presets,
      project.defaults.presetId
    );
  }, [dialogs.findReplace, rows, options, selectedRowIds, query, presets, project.defaults.presetId]);

  if (!dialogs.findReplace) return null;

  const handleExecute = () => {
    if (!query.trim()) return;
    const { count, affectedRows } = applyFindReplaceToProject(options);
    setLastReplaceResult({ count, affectedRows });
  };

  const handleUndo = () => {
    const ok = undoFindReplace();
    if (ok) {
      setLastReplaceResult(null);
    }
  };

  const activeQueryPhoneKey = query.trim() ? normalizePhoneKey(query) : '';
  const showPhoneScanner = targetField === 'invite' || targetField === 'all';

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
          width: 700,
          maxHeight: '90vh',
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
        <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 13, overflowY: 'auto' }}>
          {/* 本批检测到的在用号码一键点选条 */}
          {showPhoneScanner && (
            <div
              style={{
                padding: '9px 11px',
                background: 'rgba(6, 182, 212, 0.06)',
                border: '1px solid rgba(6, 182, 212, 0.28)',
                borderRadius: 7,
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, color: '#67e8f9' }}>
                  <Phone size={12} color="#22d3ee" />
                  <span>本批在用号码自动扫描（点击即填入查找框）</span>
                </div>
                <span style={{ fontSize: 10, color: '#94a3b8' }}>
                  {scannedPhones.length > 0
                    ? `共检出 ${scannedPhones.length} 个号码`
                    : '未检出文本/WA卡号码'}
                </span>
              </div>

              {scannedPhones.length === 0 ? (
                <div style={{ fontSize: 10.5, color: '#64748b', lineHeight: 1.4 }}>
                  当前{targetRows === 'selected' ? '已选行' : '全部任务'}未检测到 WA 邀约卡或文本图层中的手机号（若号码是纯图片贴纸，请使用右侧「图层 → 媒体 → 批量替换媒体」）。
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                    maxHeight: 84,
                    overflowY: 'auto',
                    scrollbarWidth: 'thin',
                  }}
                >
                  {scannedPhones.map((item) => {
                    const isActive =
                      activeQueryPhoneKey.length >= 6 && activeQueryPhoneKey === item.normalizedKey;
                    const sourceTitle = item.sources
                      .map((s) =>
                        s === 'waCard' ? 'WA邀约卡' : s === 'textCard' ? '文本图层' : '邀请文案'
                      )
                      .join(' / ');
                    return (
                      <button
                        key={item.normalizedKey}
                        type="button"
                        onClick={() => {
                          setQuery(item.displayPhone);
                          setFuzzyPhone(true);
                        }}
                        title={`来源：${sourceTitle}（点击自动填入上方查找框并开启手机号宽松匹配）`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '3px 8px',
                          borderRadius: 5,
                          fontSize: 11,
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                          border: isActive
                            ? '1px solid #22d3ee'
                            : '1px solid rgba(56, 189, 248, 0.25)',
                          background: isActive
                            ? 'rgba(6, 182, 212, 0.25)'
                            : 'rgba(15, 23, 42, 0.75)',
                          color: isActive ? '#ecfeff' : '#e2e8f0',
                          cursor: 'pointer',
                        }}
                      >
                        <span>{item.displayPhone}</span>
                        <span
                          style={{
                            fontSize: 9.5,
                            fontFamily: 'inherit',
                            padding: '0 4px',
                            borderRadius: 3,
                            background: isActive
                              ? 'rgba(34, 211, 238, 0.3)'
                              : 'rgba(56, 189, 248, 0.14)',
                            color: '#67e8f9',
                            fontWeight: 600,
                          }}
                        >
                          {item.rowCount}行
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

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
                placeholder="点击上方检出的号码，或手动输入原手机号 / 文案..."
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
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: '#cbd5e1',
                  marginBottom: 4,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Replace size={12} color="#10b981" />
                  <span>替换为新内容 (新手机号 / 新文案):</span>
                </div>
                {showPhoneScanner && phoneGroups.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      const group = phoneGroups.find((g) => g.id === e.target.value);
                      if (!group) return;
                      const lines = parsePhoneLines(group.phones);
                      if (lines.length > 0) {
                        setReplacement(lines.join('\n'));
                      }
                    }}
                    style={{
                      height: 22,
                      fontSize: 10.5,
                      background: '#131c2e',
                      border: '1px solid rgba(16, 185, 129, 0.45)',
                      borderRadius: 4,
                      color: '#6ee7b7',
                      padding: '0 6px',
                      cursor: 'pointer',
                    }}
                    title="从已保存的全局号码组快速填入新手机号"
                  >
                    <option value="">📇 从号码组库快填...</option>
                    {phoneGroups.map((g) => {
                      const summary = parsePhoneLines(g.phones).join(' / ');
                      return (
                        <option key={g.id} value={g.id}>
                          {g.name} ({summary})
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>
              {replacement.includes('\n') ? (
                <textarea
                  rows={2}
                  className="rop-input"
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                  placeholder="多行号码替换内容..."
                  style={{
                    width: '100%',
                    minHeight: 54,
                    fontSize: 12.5,
                    padding: '6px 10px',
                    background: '#090d16',
                    border: '1px solid #10b981',
                    borderRadius: 6,
                    color: '#fff',
                    boxSizing: 'border-box',
                    resize: 'vertical',
                    fontFamily: 'ui-monospace, Consolas, monospace',
                  }}
                />
              ) : (
                <input
                  type="text"
                  className="rop-input"
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                  placeholder="例如：+1 202 555 0199（输入新号码或留空以删除匹配项）"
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
              )}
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
            <label
              title={useRegex ? '已启用正则表达式，手机号宽松匹配不生效' : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                cursor: useRegex ? 'not-allowed' : 'pointer',
                opacity: useRegex ? 0.45 : 1,
              }}
            >
              <input
                type="checkbox"
                checked={fuzzyPhone}
                disabled={useRegex}
                onChange={(e) => setFuzzyPhone(e.target.checked)}
                style={{ accentColor: '#38bdf8' }}
              />
              <span style={{ color: fuzzyPhone && !useRegex ? '#38bdf8' : '#cbd5e1', fontWeight: fuzzyPhone && !useRegex ? 700 : 400 }}>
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

            <label
              title={useRegex ? '已启用正则表达式，全词匹配请直接在正则中使用 \\b' : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                cursor: useRegex ? 'not-allowed' : 'pointer',
                opacity: useRegex ? 0.45 : 1,
              }}
            >
              <input
                type="checkbox"
                checked={exactWord}
                disabled={useRegex}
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
          {lastReplaceResult !== null && (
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
                  <b>替换成功！</b> 共更新了 {lastReplaceResult.affectedRows} 行（{lastReplaceResult.count} 处内容），已自动独立落盘不污染原预设。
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
