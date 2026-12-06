import React, { useState, useMemo } from 'react';
import { Sparkles, Scissors, FileText, FlaskConical } from 'lucide-react';
import {
  parseIgnoreWordsInput,
  previewImportTitleExtraction,
  type ImportTitleConflictPolicy,
  type ImportTitleMode,
  type ImportTitleRule,
} from '../../shared/naming.js';

export interface ImportTitleRuleControlProps {
  rule: ImportTitleRule;
  onChange: (next: ImportTitleRule) => void;
  sampleFilename?: string;
}

const DELIMITER_PRESETS = [
  { key: '-', label: '横线 -' },
  { key: '_', label: '下划线 _' },
  { key: ' - ', label: '空格横线 ( - )' },
  { key: ' ', label: '空格' },
] as const;

export const ImportTitleRuleControl: React.FC<ImportTitleRuleControlProps> = ({
  rule,
  onChange,
  sampleFilename,
}) => {
  const defaultSample =
    sampleFilename?.trim() || '261204-张三-3-Step Guide to Prayer-终版 (1).mp4';
  const [testInput, setTestInput] = useState(defaultSample);
  const [ignoreWordsDraft, setIgnoreWordsDraft] = useState(() =>
    (rule.ignoreWords || []).join(', ')
  );
  const [delimDraft, setDelimDraft] = useState(() => rule.splitDelimiter ?? '-');

  React.useEffect(() => {
    setDelimDraft(rule.splitDelimiter ?? '-');
  }, [rule.splitDelimiter]);

  // 当外部切换方案或导入配置时同步 ignoreWords 输入框
  React.useEffect(() => {
    const joined = (rule.ignoreWords || []).join(', ');
    if (parseIgnoreWordsInput(ignoreWordsDraft).join('|') !== (rule.ignoreWords || []).join('|')) {
      setIgnoreWordsDraft(joined);
    }
  }, [rule.ignoreWords]);

  const update = (patch: Partial<ImportTitleRule>) => {
    onChange({ ...rule, ...patch });
  };

  const preview = useMemo(
    () => previewImportTitleExtraction(testInput, rule),
    [testInput, rule]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* 第 1 行：总开关 + 已有标题处理策略 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            fontWeight: 600,
            color: rule.enabled ? '#e2e8f0' : '#94a3b8',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={rule.enabled}
            onChange={(e) => update({ enabled: e.target.checked })}
          />
          <span>导入主视频时，自动把文件名识别为封面标题</span>
        </label>

        {rule.enabled && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
            <span style={{ color: '#94a3b8' }}>已有标题时:</span>
            {(
              [
                { key: 'fillEmpty', label: '仅空白时填充' },
                { key: 'overwrite', label: '换视频同步更新' },
              ] as const
            ).map((opt) => {
              const active = rule.conflictPolicy === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => update({ conflictPolicy: opt.key as ImportTitleConflictPolicy })}
                  style={{
                    padding: '2px 8px',
                    fontSize: 11,
                    fontWeight: active ? 700 : 500,
                    borderRadius: 4,
                    cursor: 'pointer',
                    border: active ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.12)',
                    background: active ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.04)',
                    color: active ? '#e0f2fe' : '#94a3b8',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {rule.enabled ? (
        <>
          {/* 第 2 行：3 种大白话提取方式 */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {(
              [
                {
                  key: 'smart',
                  icon: Sparkles,
                  title: '智能清理（推荐）',
                  desc: '自动去序号、副本号并整理标点',
                },
                {
                  key: 'split',
                  icon: Scissors,
                  title: '按符号分段截取',
                  desc: '按 _ / - 切开，去掉前几段与后几段',
                },
                {
                  key: 'raw',
                  icon: FileText,
                  title: '原样保留文件名',
                  desc: '只去掉 .mp4 后缀，其他一字不改',
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = rule.mode === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => update({ mode: item.key as ImportTitleMode })}
                  style={{
                    minWidth: 0,
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: 6,
                    cursor: 'pointer',
                    background: active ? 'rgba(56, 189, 248, 0.14)' : '#141429',
                    border: active ? '1.5px solid #38bdf8' : '1px solid #26264a',
                    color: '#e2e8f0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 12,
                      fontWeight: 700,
                      color: active ? '#7dd3fc' : '#cbd5e1',
                    }}
                  >
                    <Icon size={13} />
                    <span>{item.title}</span>
                  </div>
                  <div style={{ fontSize: 10.5, color: '#94a3b8', lineHeight: 1.35 }}>
                    {item.desc}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 模式专属子开关 */}
          {rule.mode === 'smart' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '8px 14px',
                padding: '8px 10px',
                borderRadius: 6,
                background: 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(255,255,255,0.07)',
                fontSize: 11.5,
                color: '#cbd5e1',
              }}
            >
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rule.stripLeadingIndex}
                  onChange={(e) => update({ stripLeadingIndex: e.target.checked })}
                />
                <span>去开头编号/日期</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rule.stripTrailingSuffix}
                  onChange={(e) => update({ stripTrailingSuffix: e.target.checked })}
                />
                <span>去末尾副本/版本号</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rule.underscoreToSpace}
                  onChange={(e) => update({ underscoreToSpace: e.target.checked })}
                />
                <span>下划线转空格</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rule.autoQuestionMark}
                  onChange={(e) => update({ autoQuestionMark: e.target.checked })}
                />
                <span>疑问句自动补问号</span>
              </label>
            </div>
          )}

          {rule.mode === 'split' && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '9px 10px',
                borderRadius: 6,
                background: 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(255,255,255,0.07)',
                fontSize: 11.5,
                color: '#cbd5e1',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <span style={{ color: '#94a3b8' }}>分隔符号:</span>
                {DELIMITER_PRESETS.map((p) => {
                  const active = rule.splitDelimiter === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => update({ splitDelimiter: p.key })}
                      style={{
                        padding: '2px 8px',
                        fontSize: 11,
                        fontWeight: active ? 700 : 500,
                        borderRadius: 4,
                        cursor: 'pointer',
                        border: active ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.12)',
                        background: active ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.04)',
                        color: active ? '#e0f2fe' : '#94a3b8',
                      }}
                    >
                      {p.label}
                    </button>
                  );
                })}
                <span style={{ color: '#64748b', fontSize: 11 }}>自定义:</span>
                <input
                  type="text"
                  maxLength={8}
                  value={delimDraft}
                  onChange={(e) => {
                    const v = e.target.value;
                    setDelimDraft(v);
                    if (v.length > 0) {
                      update({ splitDelimiter: v });
                    }
                  }}
                  onBlur={() => {
                    if (!delimDraft) {
                      setDelimDraft('-');
                      update({ splitDelimiter: '-' });
                    }
                  }}
                  style={{
                    width: 48,
                    height: 22,
                    fontSize: 11,
                    textAlign: 'center',
                    fontFamily: 'monospace',
                    borderRadius: 4,
                    background: '#16162e',
                    border: '1px solid rgba(255,255,255,0.16)',
                    color: '#f8fafc',
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ color: '#94a3b8' }}>去掉前</span>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={rule.skipLeadingSegments}
                    onChange={(e) =>
                      update({
                        skipLeadingSegments: Math.max(0, Math.min(15, Number(e.target.value) || 0)),
                      })
                    }
                    style={{
                      width: 44,
                      height: 22,
                      fontSize: 11,
                      padding: '0 6px',
                      borderRadius: 4,
                      background: '#16162e',
                      border: '1px solid rgba(255,255,255,0.16)',
                      color: '#f8fafc',
                    }}
                  />
                  <span style={{ color: '#94a3b8' }}>段</span>
                </span>

                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ color: '#94a3b8' }}>去掉后</span>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={rule.skipTrailingSegments}
                    onChange={(e) =>
                      update({
                        skipTrailingSegments: Math.max(0, Math.min(15, Number(e.target.value) || 0)),
                      })
                    }
                    style={{
                      width: 44,
                      height: 22,
                      fontSize: 11,
                      padding: '0 6px',
                      borderRadius: 4,
                      background: '#16162e',
                      border: '1px solid rgba(255,255,255,0.16)',
                      color: '#f8fafc',
                    }}
                  />
                  <span style={{ color: '#94a3b8' }}>段</span>
                </span>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <span style={{ color: '#94a3b8' }}>中间拼回:</span>
                  <select
                    value={rule.joinWith}
                    onChange={(e) =>
                      update({ joinWith: e.target.value === 'space' ? 'space' : 'delimiter' })
                    }
                    style={{
                      height: 22,
                      fontSize: 11,
                      padding: '0 6px',
                      borderRadius: 4,
                      background: '#16162e',
                      border: '1px solid rgba(255,255,255,0.16)',
                      color: '#e2e8f0',
                    }}
                  >
                    <option value="delimiter">用原符号拼回（保护 3-Step 连字符）</option>
                    <option value="space">用空格拼回</option>
                  </select>
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={rule.autoQuestionMark}
                    onChange={(e) => update({ autoQuestionMark: e.target.checked })}
                  />
                  <span>疑问句补问号</span>
                </label>
              </div>
            </div>
          )}

          {/* 额外忽略词 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
            <span style={{ color: '#94a3b8', flexShrink: 0 }}>额外删掉的词:</span>
            <input
              type="text"
              value={ignoreWordsDraft}
              onChange={(e) => {
                setIgnoreWordsDraft(e.target.value);
                update({ ignoreWords: parseIgnoreWordsInput(e.target.value) });
              }}
              placeholder="逗号隔开，如：自媒体口播, 终版, 已去重（自动兼容 _词 / -词 / 空格词）"
              style={{
                flex: 1,
                height: 25,
                fontSize: 11,
                padding: '0 8px',
                borderRadius: 4,
                background: '#16162e',
                border: '1px solid rgba(255,255,255,0.12)',
                color: '#e2e8f0',
                outline: 'none',
              }}
            />
          </div>

          {/* 实时试跑预览器 */}
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              background: 'rgba(15, 23, 42, 0.8)',
              border: '1px solid rgba(56, 189, 248, 0.2)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 11,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <FlaskConical size={12} color="#38bdf8" style={{ flexShrink: 0 }} />
              <span style={{ color: '#94a3b8', flexShrink: 0 }}>实时试一下:</span>
              <input
                type="text"
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                placeholder="贴入任意主视频文件名测试提取效果..."
                style={{
                  flex: 1,
                  height: 22,
                  fontSize: 11,
                  fontFamily: 'monospace',
                  padding: '0 7px',
                  borderRadius: 4,
                  background: '#0d0d1d',
                  border: '1px solid rgba(255,255,255,0.1)',
                  color: '#cbd5e1',
                  outline: 'none',
                }}
              />
            </div>

            {rule.mode === 'split' && preview.segments && preview.segments.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                <span style={{ color: '#64748b', fontSize: 10.5 }}>分段预览:</span>
                {preview.segments.map((seg, i) => (
                  <span
                    key={i}
                    style={{
                      padding: '1px 6px',
                      borderRadius: 4,
                      fontSize: 10.5,
                      fontFamily: 'monospace',
                      background: seg.kept ? 'rgba(16, 185, 129, 0.18)' : 'rgba(100, 116, 139, 0.16)',
                      border: seg.kept
                        ? '1px solid rgba(52, 211, 153, 0.45)'
                        : '1px solid rgba(148, 163, 184, 0.18)',
                      color: seg.kept ? '#6ee7b7' : '#64748b',
                      textDecoration: seg.kept ? 'none' : 'line-through',
                    }}
                  >
                    {seg.text || '(空)'}
                  </span>
                ))}
                {preview.fallbackUsed && (
                  <span style={{ color: '#fbbf24', fontSize: 10.5 }}>
                    （去掉段数过多，已自动回退保留原名）
                  </span>
                )}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span style={{ color: '#64748b', flexShrink: 0 }}>识别出的封面:</span>
              <span
                style={{
                  color: '#34d399',
                  fontWeight: 700,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={preview.result}
              >
                {preview.result || '(空)'}
              </span>
            </div>
          </div>
        </>
      ) : (
        <div
          style={{
            padding: '7px 10px',
            borderRadius: 6,
            background: 'rgba(148, 163, 184, 0.08)',
            border: '1px solid rgba(148, 163, 184, 0.16)',
            fontSize: 11,
            color: '#94a3b8',
          }}
        >
          已关闭自动识别：导入或更换主视频时只挂路径，不会改写封面标题（你可手填、粘贴或使用预设默认文案）。
        </div>
      )}
    </div>
  );
};
