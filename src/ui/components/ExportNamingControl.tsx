import React, { useState, useRef } from 'react';
import {
  FileText,
  Hash,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Calendar,
  Sparkles,
} from 'lucide-react';
import {
  EXPORT_TEMPLATE_TOKENS,
  type ExportDateFormat,
  type ExportNameSource,
  type ExportNamingConfig,
  type ExportSubfolderMode,
  type FilenameIllegalCharMode,
} from '../../shared/naming.js';
import {
  loadExportNamingConfig,
  persistExportNamingConfig,
} from '../utils/namingPrefs.js';

export const EXPORT_NAME_SOURCE_OPTIONS: ReadonlyArray<{
  key: ExportNameSource;
  label: string;
  desc: string;
}> = [
  {
    key: 'title',
    label: '标题文案（推荐）',
    desc: '用视频封面标题当文件名，自动清理问号/换行与非法字符',
  },
  {
    key: 'exportName',
    label: '表格导出名',
    desc: '用批量表「导出命名」列里的名字（没填的行自动用标题补上）',
  },
  {
    key: 'longVideo',
    label: '主视频原名',
    desc: '沿用导入的 1 号主视频原始文件名（去掉扩展名）',
  },
  {
    key: 'index',
    label: '纯序号 (001, 002...)',
    desc: '仅按顺序编号命名，可自由设定起始号与位数',
  },
  {
    key: 'date',
    label: '按日期排序',
    desc: '按日期 + 编号命名（如 20261204-01），支持设起始日期和每天条数',
  },
  {
    key: 'custom',
    label: '自由组合',
    desc: '用标签自由拼装任意顺序与分隔符（如 {日期}-{序号}-{标题}）',
  },
];

export const EXPORT_SUBFOLDER_OPTIONS: ReadonlyArray<{
  key: ExportSubfolderMode;
  label: string;
}> = [
  { key: 'date', label: '按当天日期建目录（默认，如 2026-12-04）' },
  { key: 'none', label: '不建子目录（直接放输出目录）' },
  { key: 'date_tab', label: '按当天日期 + 批次名建目录' },
  { key: 'date_layout', label: '按当天日期 + 布局画幅分目录' },
  { key: 'tab', label: '仅按批次名建目录' },
  { key: 'layout', label: '仅按布局画幅分目录' },
];

// 兼容旧导入名
export type ExportNamingPrefs = ExportNamingConfig;
export const loadExportNamingPrefs = loadExportNamingConfig;
export const persistExportNamingPrefsToLocalStorage = persistExportNamingConfig;

export interface ExportNamingControlProps {
  config: ExportNamingConfig;
  onChange: (patch: Partial<ExportNamingConfig>, debounceSync?: boolean) => void;
  previewNames?: string[];
  nextDateFolder?: string;
  showSubfolderOption?: boolean;
  disabled?: boolean;
  compact?: boolean;
}

export const ExportNamingControl: React.FC<ExportNamingControlProps> = ({
  config,
  onChange,
  previewNames = [],
  nextDateFolder,
  showSubfolderOption = false,
  disabled = false,
  compact = false,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const templateInputRef = useRef<HTMLInputElement | null>(null);

  const isCustom = config.nameSource === 'custom';
  const isSeqBody = config.nameSource === 'index' || config.nameSource === 'date';
  const usesDateFolder =
    config.subfolderMode === 'date' ||
    config.subfolderMode === 'date_tab' ||
    config.subfolderMode === 'date_layout';

  const insertToken = (token: string) => {
    const cur = config.customTemplate || '';
    const el = templateInputRef.current;
    if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const before = cur.slice(0, start);
      const after = cur.slice(end);
      const needsSep =
        before.length > 0 && !/[_\-\s.]$/.test(before) && !before.endsWith('{') ? '_' : '';
      const next = `${before}${needsSep}${token}${after}`;
      onChange({ customTemplate: next }, true);
      requestAnimationFrame(() => {
        el.focus();
        const pos = start + needsSep.length + token.length;
        el.setSelectionRange(pos, pos);
      });
    } else {
      const needsSep = cur.length > 0 && !/[_\-\s.]$/.test(cur) ? '_' : '';
      onChange({ customTemplate: `${cur}${needsSep}${token}` }, true);
    }
  };

  const labelWidth = compact ? 74 : 78;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 7 : 9, minWidth: 0 }}>
      {/* 第 1 行：大白话命名规则下拉 + 常用快捷项 */}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 12 }}>
        <span
          style={{
            color: 'var(--text-secondary)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            minWidth: labelWidth,
            fontWeight: 600,
            flexShrink: 0,
          }}
        >
          <FileText size={14} color="#38bdf8" />
          <span>命名规则:</span>
        </span>

        <select
          value={config.nameSource}
          disabled={disabled}
          onChange={(e) => onChange({ nameSource: e.target.value as ExportNameSource })}
          title={EXPORT_NAME_SOURCE_OPTIONS.find((o) => o.key === config.nameSource)?.desc}
          style={{
            height: 27,
            fontSize: 12,
            fontWeight: 600,
            padding: '0 8px',
            borderRadius: 5,
            background: '#16162e',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            color: '#e0f2fe',
            outline: 'none',
            cursor: disabled ? 'not-allowed' : 'pointer',
            minWidth: 152,
          }}
        >
          {EXPORT_NAME_SOURCE_OPTIONS.map((opt) => (
            <option key={opt.key} value={opt.key} style={{ background: '#121226', color: '#e2e8f0' }}>
              {opt.label}
            </option>
          ))}
        </select>

        {/* 非自由组合模式：直接展示最常用的序号/日期快捷项 */}
        {!isCustom && !isSeqBody && (
          <>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11.5,
                cursor: disabled ? 'not-allowed' : 'pointer',
                fontWeight: 600,
                color: config.includeIndex ? '#c4b5fd' : '#94a3b8',
              }}
            >
              <input
                type="checkbox"
                checked={config.includeIndex}
                disabled={disabled}
                onChange={(e) => onChange({ includeIndex: e.target.checked })}
              />
              <Hash size={12} color="#a78bfa" />
              <span>序号前缀</span>
            </label>

            {config.includeIndex && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                {(
                  [
                    { key: 'pad3', label: '001_' },
                    { key: 'pad2', label: '01_' },
                    { key: 'num', label: '1_' },
                    { key: 'dot', label: '1. ' },
                  ] as const
                ).map((fmt) => {
                  const isSel = config.indexFormat === fmt.key;
                  return (
                    <button
                      key={fmt.key}
                      type="button"
                      disabled={disabled}
                      onClick={() => onChange({ indexFormat: fmt.key })}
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
          </>
        )}

        {/* 纯序号模式：直接展示起始号 + 位数 */}
        {config.nameSource === 'index' && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 11.5, flexWrap: 'wrap' }}>
            <span style={{ color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span>从</span>
              <input
                type="number"
                min={0}
                max={999999}
                value={config.startIndex}
                disabled={disabled}
                onChange={(e) =>
                  onChange({ startIndex: Math.max(0, Number(e.target.value) || 0) }, true)
                }
                style={{
                  width: 54,
                  height: 23,
                  fontSize: 11,
                  padding: '0 6px',
                  borderRadius: 4,
                  background: '#16162e',
                  border: '1px solid rgba(255,255,255,0.14)',
                  color: '#e2e8f0',
                }}
              />
              <span>开始</span>
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              {(
                [
                  { key: 'pad3', label: '001' },
                  { key: 'pad2', label: '01' },
                  { key: 'num', label: '1' },
                ] as const
              ).map((fmt) => {
                const effectiveIndexFmt = config.indexFormat === 'dot' ? 'num' : config.indexFormat;
                const isSel = effectiveIndexFmt === fmt.key;
                return (
                  <button
                    key={fmt.key}
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange({ indexFormat: fmt.key })}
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
          </div>
        )}

        {/* 按日期排序模式：起始日期 + 每天几条 + 编号位数 */}
        {config.nameSource === 'date' && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 11.5, flexWrap: 'wrap' }}>
            <span style={{ color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Calendar size={12} color="#38bdf8" />
              <span>起始日:</span>
              <input
                type="date"
                value={config.scheduleStartDate}
                disabled={disabled}
                onChange={(e) => onChange({ scheduleStartDate: e.target.value })}
                title="留空默认使用当天日期"
                style={{
                  height: 23,
                  fontSize: 11,
                  padding: '0 6px',
                  borderRadius: 4,
                  background: '#16162e',
                  border: '1px solid rgba(255,255,255,0.14)',
                  color: '#e2e8f0',
                }}
              />
            </span>
            <span style={{ color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span>每天</span>
              <input
                type="number"
                min={0}
                max={99}
                value={config.schedulePerDay}
                disabled={disabled}
                onChange={(e) =>
                  onChange({ schedulePerDay: Math.max(0, Math.min(99, Number(e.target.value) || 0)) }, true)
                }
                title="填 0 表示全用同一天顺延编号；填 3 表示每天 3 条后自动顺延到下一天"
                style={{
                  width: 46,
                  height: 23,
                  fontSize: 11,
                  padding: '0 6px',
                  borderRadius: 4,
                  background: '#16162e',
                  border: '1px solid rgba(255,255,255,0.14)',
                  color: '#e2e8f0',
                }}
              />
              <span>条 (0=不拆天)</span>
            </span>
          </div>
        )}

        {/* 右侧：更多选项折叠按钮 */}
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          style={{
            marginLeft: 'auto',
            padding: '2px 8px',
            height: 24,
            fontSize: 11,
            fontWeight: 600,
            borderRadius: 4,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            background: showAdvanced ? 'rgba(56, 189, 248, 0.16)' : 'rgba(255,255,255,0.04)',
            border: showAdvanced
              ? '1px solid rgba(56, 189, 248, 0.4)'
              : '1px solid rgba(255,255,255,0.1)',
            color: showAdvanced ? '#7dd3fc' : '#94a3b8',
          }}
        >
          {showAdvanced ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <span>更多选项</span>
        </button>
      </div>

      {/* 自由组合模式专属：模板输入框 + 可点击中文标签胶囊 */}
      {isCustom && (
        <div
          style={{
            marginLeft: labelWidth + 8,
            padding: '9px 10px',
            borderRadius: 6,
            background: 'rgba(56, 189, 248, 0.06)',
            border: '1px solid rgba(56, 189, 248, 0.24)',
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={13} color="#38bdf8" style={{ flexShrink: 0 }} />
            <input
              ref={templateInputRef}
              type="text"
              value={config.customTemplate}
              disabled={disabled}
              maxLength={120}
              onChange={(e) => onChange({ customTemplate: e.target.value }, true)}
              placeholder="例如：{序号}_{标题} 或 {日期}-{前缀}-{序号}-{标题}"
              style={{
                flex: 1,
                height: 26,
                fontSize: 12,
                fontFamily: 'monospace',
                padding: '0 8px',
                borderRadius: 4,
                background: '#101024',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                color: '#f0f9ff',
                outline: 'none',
              }}
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange({ customTemplate: '{序号}_{标题}' })}
              style={{
                height: 26,
                padding: '0 8px',
                fontSize: 11,
                borderRadius: 4,
                cursor: 'pointer',
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: '#94a3b8',
              }}
              title="恢复为 {序号}_{标题}"
            >
              重置
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
            <span style={{ fontSize: 10.5, color: '#64748b', marginRight: 2 }}>点击插入:</span>
            {EXPORT_TEMPLATE_TOKENS.map((t) => (
              <button
                key={t.token}
                type="button"
                disabled={disabled}
                onClick={() => insertToken(t.token)}
                title={`${t.token}：${t.desc}`}
                style={{
                  padding: '2px 7px',
                  fontSize: 10.5,
                  borderRadius: 10,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                  background: 'rgba(30, 41, 59, 0.9)',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                  color: '#cbd5e1',
                }}
              >
                +{t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 第 2 行：自定义前缀 + 附布局后缀 +（可选）归档子目录 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          paddingLeft: labelWidth + 8,
          fontSize: 11.5,
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ color: '#94a3b8' }}>自定义前缀:</span>
          <input
            type="text"
            value={config.customPrefix}
            disabled={disabled}
            maxLength={32}
            onChange={(e) => onChange({ customPrefix: e.target.value }, true)}
            placeholder="留空不加"
            title={
              isCustom
                ? '在自由组合模板中用 {前缀} 引用'
                : '可选批次/账号前缀（如填「琳琅」会生成「琳琅_...」，留空则不加）'
            }
            style={{
              width: 90,
              height: 23,
              fontSize: 11,
              padding: '0 7px',
              borderRadius: 4,
              background: '#16162e',
              border: config.customPrefix.trim()
                ? '1px solid rgba(56, 189, 248, 0.5)'
                : '1px solid rgba(255,255,255,0.12)',
              color: '#e2e8f0',
              outline: 'none',
            }}
          />
        </div>

        {!isCustom && (
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              cursor: disabled ? 'not-allowed' : 'pointer',
              color: config.includeLayoutTag ? '#38bdf8' : '#94a3b8',
            }}
            title="勾选后在文件名末尾追加布局代号（如 _split3、_duet）"
          >
            <input
              type="checkbox"
              checked={config.includeLayoutTag}
              disabled={disabled}
              onChange={(e) => onChange({ includeLayoutTag: e.target.checked })}
            />
            <span>附布局后缀</span>
          </label>
        )}

        {showSubfolderOption && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <FolderOpen size={12} color="#f59e0b" />
            <span style={{ color: '#94a3b8' }}>子目录:</span>
            <select
              value={config.subfolderMode}
              disabled={disabled}
              onChange={(e) =>
                onChange({ subfolderMode: e.target.value as ExportSubfolderMode })
              }
              style={{
                height: 23,
                fontSize: 11,
                padding: '0 6px',
                borderRadius: 4,
                background: '#16162e',
                border: '1px solid rgba(255,255,255,0.14)',
                color: '#cbd5e1',
                outline: 'none',
                cursor: disabled ? 'not-allowed' : 'pointer',
              }}
            >
              {EXPORT_SUBFOLDER_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key} style={{ background: '#121226', color: '#e2e8f0' }}>
                  {opt.label}
                </option>
              ))}
            </select>
            {usesDateFolder && nextDateFolder && (
              <code
                style={{
                  fontSize: 10.5,
                  color: '#38bdf8',
                  background: 'rgba(56, 189, 248, 0.1)',
                  padding: '1px 5px',
                  borderRadius: 3,
                }}
              >
                {nextDateFolder}
              </code>
            )}
          </div>
        )}
      </div>

      {/* 折叠区：更多命名细节（低频高自由度选项） */}
      {showAdvanced && (
        <div
          style={{
            marginLeft: labelWidth + 8,
            padding: '9px 11px',
            borderRadius: 6,
            background: 'rgba(15, 23, 42, 0.72)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: '8px 12px',
            fontSize: 11,
            color: '#94a3b8',
          }}
        >
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span>起始序号:</span>
            <input
              type="number"
              min={0}
              max={999999}
              value={config.startIndex}
              disabled={disabled}
              onChange={(e) =>
                onChange({ startIndex: Math.max(0, Number(e.target.value) || 0) }, true)
              }
              style={{
                width: 72,
                height: 22,
                fontSize: 11,
                padding: '0 6px',
                borderRadius: 4,
                background: '#16162e',
                border: '1px solid rgba(255,255,255,0.14)',
                color: '#e2e8f0',
              }}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span>自定义后缀:</span>
            <input
              type="text"
              maxLength={32}
              value={config.customSuffix}
              disabled={disabled}
              onChange={(e) => onChange({ customSuffix: e.target.value }, true)}
              placeholder="留空不加"
              style={{
                width: 96,
                height: 22,
                fontSize: 11,
                padding: '0 6px',
                borderRadius: 4,
                background: '#16162e',
                border: '1px solid rgba(255,255,255,0.14)',
                color: '#e2e8f0',
              }}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span>日期格式:</span>
            <select
              value={config.dateFormat}
              disabled={disabled}
              onChange={(e) => onChange({ dateFormat: e.target.value as ExportDateFormat })}
              style={{
                height: 22,
                fontSize: 11,
                padding: '0 5px',
                borderRadius: 4,
                background: '#16162e',
                border: '1px solid rgba(255,255,255,0.14)',
                color: '#e2e8f0',
              }}
            >
              <option value="YYYYMMDD">20261204</option>
              <option value="YYMMDD">261204</option>
              <option value="YYYY-MM-DD">2026-12-04</option>
              <option value="MMDD">1204</option>
            </select>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span>标题最长字数:</span>
            <select
              value={config.maxTitleLength}
              disabled={disabled}
              onChange={(e) => onChange({ maxTitleLength: Number(e.target.value) || 0 })}
              style={{
                height: 22,
                fontSize: 11,
                padding: '0 5px',
                borderRadius: 4,
                background: '#16162e',
                border: '1px solid rgba(255,255,255,0.14)',
                color: '#e2e8f0',
              }}
            >
              <option value={0}>不截断（默认）</option>
              <option value={30}>最多 30 字</option>
              <option value={50}>最多 50 字</option>
              <option value={80}>最多 80 字</option>
            </select>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span>特殊符号清理:</span>
            <select
              value={config.illegalCharMode}
              disabled={disabled}
              onChange={(e) =>
                onChange({ illegalCharMode: e.target.value as FilenameIllegalCharMode })
              }
              style={{
                height: 22,
                fontSize: 11,
                padding: '0 5px',
                borderRadius: 4,
                background: '#16162e',
                border: '1px solid rgba(255,255,255,0.14)',
                color: '#e2e8f0',
              }}
            >
              <option value="smart">智能去问号（推荐）</option>
              <option value="underscore">统一转下划线 _</option>
              <option value="space">统一转空格</option>
            </select>
          </label>

          {isCustom && (
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span>序号位数:</span>
              <select
                value={config.indexFormat === 'dot' ? 'num' : config.indexFormat}
                disabled={disabled}
                onChange={(e) =>
                  onChange({ indexFormat: e.target.value as ExportNamingConfig['indexFormat'] })
                }
                style={{
                  height: 22,
                  fontSize: 11,
                  padding: '0 5px',
                  borderRadius: 4,
                  background: '#16162e',
                  border: '1px solid rgba(255,255,255,0.14)',
                  color: '#e2e8f0',
                }}
              >
                <option value="pad3">3位 (001)</option>
                <option value="pad2">2位 (01)</option>
                <option value="num">不补零 (1)</option>
              </select>
            </label>
          )}
        </div>
      )}

      {/* 实时文件名预览 */}
      {previewNames.length > 0 && (
        <div
          style={{
            marginLeft: labelWidth + 8,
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
