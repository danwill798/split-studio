import React from 'react';
import { FileText, Hash } from 'lucide-react';
import type { ExportNameSource, IndexFormat } from '../../shared/naming.js';

export const EXPORT_NAME_SOURCE_OPTIONS: ReadonlyArray<{
  key: ExportNameSource;
  label: string;
  desc: string;
}> = [
  {
    key: 'title',
    label: '标题文案',
    desc: '使用任务标题完整文案（自动清理问号/换行/非法字符，不截断，推荐）',
  },
  {
    key: 'longVideo',
    label: '原视频名',
    desc: '沿用导入的主视频原始文件名（去扩展名）',
  },
  {
    key: 'exportName',
    label: '表格导出名',
    desc: '沿用批量表格「导出命名」列（手填优先，留空回退工程规则/标题）',
  },
  {
    key: 'index',
    label: '纯序号',
    desc: '仅以序号命名（如 001.mp4、002.mp4）',
  },
  {
    key: 'date',
    label: '日期+序号',
    desc: '按当天日期与编号命名（如 20261202-01.mp4）',
  },
];

const VALID_SOURCES = new Set<string>(['title', 'longVideo', 'exportName', 'index', 'date']);
const VALID_FORMATS = new Set<string>(['pad3', 'pad2', 'num', 'dot']);

export interface ExportNamingPrefs {
  nameSource: ExportNameSource;
  includeIndex: boolean;
  indexFormat: 'pad3' | 'pad2' | 'num' | 'dot';
  customPrefix: string;
  includeLayoutTag: boolean;
}

export function loadExportNamingPrefs(fallback?: {
  exportNameSource?: ExportNameSource;
  includeIndex?: boolean;
  indexFormat?: 'pad3' | 'pad2' | 'num' | 'dot';
  exportNamePrefix?: string;
  exportIncludeLayoutTag?: boolean;
}): ExportNamingPrefs {
  const lsSource = localStorage.getItem('split_studio_export_name_source');
  const lsIdx = localStorage.getItem('split_studio_include_index');
  const lsFmt = localStorage.getItem('split_studio_index_format');
  const lsPre = localStorage.getItem('split_studio_export_name_prefix');
  const lsTag = localStorage.getItem('split_studio_export_layout_tag');

  return {
    nameSource:
      lsSource && VALID_SOURCES.has(lsSource)
        ? (lsSource as ExportNameSource)
        : fallback?.exportNameSource || 'title',
    includeIndex:
      lsIdx !== null ? lsIdx === 'true' : (fallback?.includeIndex ?? true),
    indexFormat:
      lsFmt && VALID_FORMATS.has(lsFmt)
        ? (lsFmt as 'pad3' | 'pad2' | 'num' | 'dot')
        : fallback?.indexFormat || 'pad3',
    customPrefix: lsPre !== null ? lsPre : (fallback?.exportNamePrefix ?? ''),
    includeLayoutTag:
      lsTag !== null ? lsTag === 'true' : (fallback?.exportIncludeLayoutTag ?? false),
  };
}

export function persistExportNamingPrefsToLocalStorage(prefs: Partial<ExportNamingPrefs>): void {
  if (prefs.nameSource !== undefined) {
    localStorage.setItem('split_studio_export_name_source', prefs.nameSource);
  }
  if (prefs.includeIndex !== undefined) {
    localStorage.setItem('split_studio_include_index', String(prefs.includeIndex));
  }
  if (prefs.indexFormat !== undefined) {
    localStorage.setItem('split_studio_index_format', prefs.indexFormat);
  }
  if (prefs.customPrefix !== undefined) {
    localStorage.setItem('split_studio_export_name_prefix', prefs.customPrefix);
  }
  if (prefs.includeLayoutTag !== undefined) {
    localStorage.setItem('split_studio_export_layout_tag', String(prefs.includeLayoutTag));
  }
  window.dispatchEvent(new Event('split-studio-settings-changed'));
}

export interface ExportNamingControlProps {
  nameSource: ExportNameSource;
  onChangeNameSource: (v: ExportNameSource) => void;
  includeIndex: boolean;
  onChangeIncludeIndex: (v: boolean) => void;
  indexFormat: IndexFormat;
  onChangeIndexFormat: (v: 'pad3' | 'pad2' | 'num' | 'dot') => void;
  customPrefix: string;
  onChangeCustomPrefix: (v: string) => void;
  includeLayoutTag: boolean;
  onChangeIncludeLayoutTag: (v: boolean) => void;
  previewNames?: string[];
  disabled?: boolean;
  compact?: boolean;
}

export const ExportNamingControl: React.FC<ExportNamingControlProps> = ({
  nameSource,
  onChangeNameSource,
  includeIndex,
  onChangeIncludeIndex,
  indexFormat,
  onChangeIndexFormat,
  customPrefix,
  onChangeCustomPrefix,
  includeLayoutTag,
  onChangeIncludeLayoutTag,
  previewNames = [],
  disabled = false,
  compact = false,
}) => {
  const isSeqBody = nameSource === 'index' || nameSource === 'date';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 7 : 8, minWidth: 0 }}>
      {/* 第 1 行：文件名主体来源 */}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 12 }}>
        <span
          style={{
            color: 'var(--text-secondary)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            minWidth: compact ? 90 : 82,
            fontWeight: 600,
            flexShrink: 0,
          }}
        >
          <FileText size={14} color="#38bdf8" />
          <span>文件命名:</span>
        </span>

        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5, flex: 1, minWidth: 0 }}>
          {EXPORT_NAME_SOURCE_OPTIONS.map((opt) => {
            const active = nameSource === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                disabled={disabled}
                onClick={() => onChangeNameSource(opt.key)}
                title={opt.desc}
                style={{
                  padding: compact ? '3px 9px' : '4px 10px',
                  fontSize: 11.5,
                  fontWeight: active ? 700 : 500,
                  borderRadius: 5,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                  border: active ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.12)',
                  background: active ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.04)',
                  color: active ? '#e0f2fe' : '#94a3b8',
                  transition: 'all 0.12s ease',
                }}
              >
                {opt.label}
                {opt.key === 'title' ? ' · 推荐' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* 第 2 行：序号前缀 + 自定义前缀 + 布局标签 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          paddingLeft: compact ? 98 : 90,
          fontSize: 11.5,
        }}
      >
        {!isSeqBody ? (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                cursor: disabled ? 'not-allowed' : 'pointer',
                fontWeight: 600,
                color: includeIndex ? '#c4b5fd' : '#94a3b8',
              }}
            >
              <input
                type="checkbox"
                checked={includeIndex}
                disabled={disabled}
                onChange={(e) => onChangeIncludeIndex(e.target.checked)}
              />
              <Hash size={12} color="#a78bfa" />
              <span>序号前缀</span>
            </label>

            {includeIndex && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                {(
                  [
                    { key: 'pad3', label: '001_' },
                    { key: 'pad2', label: '01_' },
                    { key: 'num', label: '1_' },
                    { key: 'dot', label: '1. ' },
                  ] as const
                ).map((fmt) => {
                  const isSel = indexFormat === fmt.key;
                  return (
                    <button
                      key={fmt.key}
                      type="button"
                      disabled={disabled}
                      onClick={() => onChangeIndexFormat(fmt.key)}
                      style={{
                        padding: '2px 7px',
                        fontSize: 11,
                        fontWeight: isSel ? 700 : 500,
                        borderRadius: 4,
                        cursor: disabled ? 'not-allowed' : 'pointer',
                        border: isSel ? '1px solid #a78bfa' : '1px solid rgba(255,255,255,0.12)',
                        background: isSel ? 'rgba(167, 139, 250, 0.24)' : 'rgba(255,255,255,0.04)',
                        color: isSel ? '#ddd6fe' : '#94a3b8',
                      }}
                    >
                      {fmt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ color: '#94a3b8' }}>位数:</span>
            {(nameSource === 'index'
              ? ([
                  { key: 'pad3', label: '001' },
                  { key: 'pad2', label: '01' },
                  { key: 'num', label: '1' },
                ] as const)
              : ([
                  { key: 'pad2', label: '两位 (-01)' },
                  { key: 'pad3', label: '三位 (-001)' },
                ] as const)
            ).map((fmt) => {
              const isSel = indexFormat === fmt.key;
              return (
                <button
                  key={fmt.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeIndexFormat(fmt.key)}
                  style={{
                    padding: '2px 7px',
                    fontSize: 11,
                    fontWeight: isSel ? 700 : 500,
                    borderRadius: 4,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    border: isSel ? '1px solid #a78bfa' : '1px solid rgba(255,255,255,0.12)',
                    background: isSel ? 'rgba(167, 139, 250, 0.24)' : 'rgba(255,255,255,0.04)',
                    color: isSel ? '#ddd6fe' : '#94a3b8',
                  }}
                >
                  {fmt.label}
                </button>
              );
            })}
          </div>
        )}

        <span style={{ color: 'rgba(255,255,255,0.14)' }}>|</span>

        {/* 可选自定义前缀 */}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ color: '#94a3b8' }}>自定义前缀:</span>
          <input
            type="text"
            value={customPrefix}
            disabled={disabled}
            maxLength={32}
            onChange={(e) => onChangeCustomPrefix(e.target.value)}
            placeholder="留空不加"
            title="可选批次/渠道前缀（如填「琳琅」会生成「琳琅_...」，留空则不加）"
            style={{
              width: 92,
              height: 23,
              fontSize: 11,
              padding: '0 7px',
              borderRadius: 4,
              background: '#16162e',
              border: customPrefix.trim()
                ? '1px solid rgba(56, 189, 248, 0.5)'
                : '1px solid rgba(255,255,255,0.12)',
              color: '#e2e8f0',
              outline: 'none',
            }}
          />
        </div>

        {/* 可选布局后缀 */}
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            cursor: disabled ? 'not-allowed' : 'pointer',
            color: includeLayoutTag ? '#38bdf8' : '#94a3b8',
          }}
          title="勾选后在文件名末尾追加布局代号（如 _split3、_duet），默认关闭"
        >
          <input
            type="checkbox"
            checked={includeLayoutTag}
            disabled={disabled}
            onChange={(e) => onChangeIncludeLayoutTag(e.target.checked)}
          />
          <span>附布局后缀</span>
        </label>
      </div>

      {/* 第 3 行：实时文件名预览 */}
      {previewNames.length > 0 && (
        <div
          style={{
            marginLeft: compact ? 98 : 90,
            padding: '5px 9px',
            borderRadius: 5,
            background: 'rgba(15, 23, 42, 0.7)',
            border: '1px solid rgba(56, 189, 248, 0.18)',
            fontSize: 11,
            color: '#94a3b8',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            minWidth: 0,
            overflow: 'hidden',
          }}
          title={previewNames.join('\n')}
        >
          <span style={{ flexShrink: 0, color: '#64748b' }}>预览:</span>
          <code
            style={{
              color: '#38bdf8',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {previewNames[0]}
          </code>
          {previewNames[1] && (
            <span
              style={{
                color: '#64748b',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                minWidth: 0,
                flexShrink: 1,
              }}
            >
              · {previewNames[1]}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
