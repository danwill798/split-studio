import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Scale, Search } from 'lucide-react';
import { resolveMainVideoQuotas } from '../../../shared/batch-assign.js';

export interface MainVideoFolderOption {
  folderPath: string;
  folderName: string;
  files: string[];
  sourceType?: 'folder' | 'files';
}

export interface MainVideoRatioPanelProps {
  /** 当前参与分配的主视频文件路径池（去重） */
  files: string[];
  /** 当前挂载的主视频文件夹列表（>=2 个时可切换按文件夹配比） */
  folders: MainVideoFolderOption[];
  /** 本次混排目标任务总条数（用于实时换算预计条数） */
  totalRows: number;
  ratioMode: 'file' | 'folder';
  ratios: Record<string, number>;
  onChangeMode: (mode: 'file' | 'folder') => void;
  onChangeRatios: (next: Record<string, number>) => void;
}

function getFileBaseName(p: string): string {
  const parts = String(p || '').split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

/**
 * 方案 C：主视频按比例 (%) 精准分配面板
 * - 默认折叠（等比均摊），展开后可按「单个主视频 %」或「文件夹 %」设比例
 * - 只需给重点主视频填百分比，其余留空自动均分剩余比例
 * - 填 0 表示 0% 排除不用；实时预览精确整数条数（与底层最大余数法 100% 一致）
 */
export const MainVideoRatioPanel: React.FC<MainVideoRatioPanelProps> = ({
  files,
  folders,
  totalRows,
  ratioMode,
  ratios,
  onChangeMode,
  onChangeRatios,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [searchText, setSearchText] = useState('');

  const uniqueFiles = useMemo(
    () => Array.from(new Set(files.filter((f) => f && f.trim().length > 0))),
    [files]
  );
  const validFolders = useMemo(
    () => folders.filter((f) => f.folderPath && f.files && f.files.length > 0),
    [folders]
  );

  const canUseFolderMode = validFolders.length >= 2;
  const effectiveMode: 'file' | 'folder' = ratioMode === 'folder' && canUseFolderMode ? 'folder' : 'file';

  const keys = useMemo(
    () => (effectiveMode === 'folder' ? validFolders.map((f) => f.folderPath) : uniqueFiles),
    [effectiveMode, validFolders, uniqueFiles]
  );

  const quotas = useMemo(
    () => resolveMainVideoQuotas(keys, ratios, totalRows),
    [keys, ratios, totalRows]
  );

  const quotaMap = useMemo(() => new Map(quotas.map((q) => [q.key, q])), [quotas]);

  const pinnedEntries = useMemo(() => {
    return keys
      .map((k) => ({ key: k, val: ratios[k] }))
      .filter((x) => typeof x.val === 'number' && Number.isFinite(x.val) && x.val >= 0);
  }, [keys, ratios]);

  const pinnedCount = pinnedEntries.length;
  const pinnedSum = Math.round(pinnedEntries.reduce((acc, x) => acc + x.val, 0) * 10) / 10;
  const autoCount = keys.length - pinnedCount;

  const hasEnoughFiles = uniqueFiles.length >= 2;

  const setItemRatio = (key: string, rawStr: string) => {
    const trimmed = rawStr.trim();
    const next = { ...ratios };
    if (trimmed === '') {
      delete next[key];
      onChangeRatios(next);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return;
    next[key] = Math.max(0, Math.min(100, Math.round(parsed * 10) / 10));
    onChangeRatios(next);
  };

  const clearItemRatio = (key: string) => {
    if (!Object.prototype.hasOwnProperty.call(ratios, key)) return;
    const next = { ...ratios };
    delete next[key];
    onChangeRatios(next);
  };

  const handleResetAll = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    onChangeRatios({});
  };

  const query = searchText.trim().toLowerCase();
  const displayItems =
    effectiveMode === 'folder'
      ? validFolders
          .map((fd) => ({
            key: fd.folderPath,
            label: `${fd.sourceType === 'files' ? '📄' : '📁'} ${fd.folderName}`,
            subLabel: `${fd.files.length} 个视频`,
            title: fd.folderPath,
          }))
          .filter((it) => !query || it.label.toLowerCase().includes(query))
      : uniqueFiles
          .map((fp, idx) => ({
            key: fp,
            label: getFileBaseName(fp),
            subLabel: `#${idx + 1}`,
            title: fp,
          }))
          .filter((it) => !query || it.label.toLowerCase().includes(query));

  return (
    <div
      style={{
        marginTop: 6,
        borderRadius: 6,
        background: '#0a0d17',
        border: pinnedCount > 0 ? '1px solid rgba(245, 158, 11, 0.42)' : '1px solid #1e253d',
        overflow: 'hidden',
      }}
    >
      {/* 折叠标题栏 */}
      <div
        onClick={() => {
          if (hasEnoughFiles) setExpanded((v) => !v);
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px',
          cursor: hasEnoughFiles ? 'pointer' : 'default',
          userSelect: 'none',
          background: pinnedCount > 0 ? 'rgba(245, 158, 11, 0.08)' : 'rgba(255, 255, 255, 0.02)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
          {expanded && hasEnoughFiles ? (
            <ChevronDown size={13} color="#fbbf24" />
          ) : (
            <ChevronRight size={13} color={hasEnoughFiles ? '#94a3b8' : '#475569'} />
          )}
          <Scale size={12} color={pinnedCount > 0 ? '#fbbf24' : hasEnoughFiles ? '#94a3b8' : '#475569'} />
          <span style={{ fontWeight: 700, color: pinnedCount > 0 ? '#fde68a' : hasEnoughFiles ? '#cbd5e1' : '#64748b' }}>
            主视频使用比例控制 (%)
          </span>
          {!hasEnoughFiles ? (
            <span style={{ fontSize: 10, color: '#64748b' }}>
              需至少挂载 2 个主视频（或表格内已有 ≥2 个不同主视频）后可展开按 % 分配
            </span>
          ) : pinnedCount > 0 ? (
            <span
              style={{
                fontSize: 10,
                padding: '1px 6px',
                borderRadius: 10,
                background: 'rgba(245, 158, 11, 0.2)',
                color: '#fbbf24',
                fontWeight: 600,
              }}
            >
              已指定 {pinnedCount} 项 · 合计 {pinnedSum}%
            </span>
          ) : (
            <span style={{ fontSize: 10, color: '#64748b' }}>
              当前：全池等比均摊（点击展开可单独设某主视频占比）
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {pinnedCount > 0 && (
            <button
              type="button"
              onClick={handleResetAll}
              className="ghost"
              style={{
                padding: '1px 6px',
                fontSize: 10,
                color: '#fca5a5',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                cursor: 'pointer',
              }}
              title="清空所有手动比例，恢复全池等比均摊"
            >
              <RotateCcw size={10} />
              <span>恢复均摊</span>
            </button>
          )}
        </div>
      </div>

      {/* 展开内容区 */}
      {expanded && hasEnoughFiles && (
        <div style={{ padding: '8px 10px 10px', borderTop: '1px solid #1a2138' }}>
          {/* 维度切换 + 汇总提示 */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 6,
              marginBottom: 8,
            }}
          >
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {canUseFolderMode && (
                <div
                  style={{
                    display: 'inline-flex',
                    background: '#111629',
                    border: '1px solid #242e4d',
                    borderRadius: 5,
                    padding: 2,
                    gap: 2,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onChangeMode('file')}
                    style={{
                      padding: '2px 8px',
                      borderRadius: 4,
                      border: 'none',
                      fontSize: 10.5,
                      fontWeight: effectiveMode === 'file' ? 700 : 500,
                      background: effectiveMode === 'file' ? 'rgba(245, 158, 11, 0.24)' : 'transparent',
                      color: effectiveMode === 'file' ? '#fbbf24' : '#94a3b8',
                      cursor: 'pointer',
                    }}
                  >
                    按单视频 ({uniqueFiles.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeMode('folder')}
                    style={{
                      padding: '2px 8px',
                      borderRadius: 4,
                      border: 'none',
                      fontSize: 10.5,
                      fontWeight: effectiveMode === 'folder' ? 700 : 500,
                      background: effectiveMode === 'folder' ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                      color: effectiveMode === 'folder' ? '#38bdf8' : '#94a3b8',
                      cursor: 'pointer',
                    }}
                  >
                    按文件夹 ({validFolders.length})
                  </button>
                </div>
              )}
              <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                只需给重点项填 %，留空自动均分剩余比例；填 <b style={{ color: '#f87171' }}>0</b> 可临时排除
              </span>
            </div>

            <div style={{ fontSize: 10.5, fontWeight: 600 }}>
              {pinnedSum > 100 ? (
                <span style={{ color: '#fb923c' }}>
                  ⚠ 手动合计 {pinnedSum}%（超 100% 将按比例自动归一化）
                </span>
              ) : autoCount > 0 ? (
                <span style={{ color: '#34d399' }}>
                  目标 {totalRows} 条 · 剩余 {Math.max(0, Math.round((100 - pinnedSum) * 10) / 10)}% 由 {autoCount} 项自动均摊
                </span>
              ) : (
                <span style={{ color: '#38bdf8' }}>
                  目标 {totalRows} 条 · 已全部手动指定（合计 {pinnedSum}%）
                </span>
              )}
            </div>
          </div>

          {/* 超过 6 项时提供快速筛选 */}
          {keys.length > 6 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: 6,
                padding: '3px 8px',
                borderRadius: 5,
                background: '#0f1424',
                border: '1px solid #222b45',
              }}
            >
              <Search size={11} color="#64748b" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="筛选主视频名称..."
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: '#e2e8f0',
                  fontSize: 11,
                }}
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText('')}
                  className="ghost"
                  style={{ padding: 0, fontSize: 11, color: '#94a3b8', cursor: 'pointer' }}
                >
                  ×
                </button>
              )}
            </div>
          )}

          {/* 配比列表 */}
          <div
            style={{
              maxHeight: 210,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              paddingRight: 2,
            }}
          >
            {displayItems.map((item) => {
              const q = quotaMap.get(item.key);
              const isPinned = Object.prototype.hasOwnProperty.call(ratios, item.key);
              const rawVal = isPinned ? ratios[item.key] : '';
              const effPct = q?.pct ?? 0;
              const effCount = q?.count ?? 0;

              return (
                <div
                  key={item.key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '4px 8px',
                    borderRadius: 5,
                    background: isPinned
                      ? rawVal === 0
                        ? 'rgba(239, 68, 68, 0.08)'
                        : 'rgba(245, 158, 11, 0.1)'
                      : '#0e1322',
                    border: isPinned
                      ? rawVal === 0
                        ? '1px solid rgba(239, 68, 68, 0.35)'
                        : '1px solid rgba(245, 158, 11, 0.38)'
                      : '1px solid #1a2138',
                    fontSize: 11,
                  }}
                >
                  <span style={{ fontSize: 10, color: '#64748b', minWidth: 28, flexShrink: 0 }}>
                    {item.subLabel}
                  </span>
                  <span
                    title={item.title}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      color: isPinned && rawVal === 0 ? '#94a3b8' : '#e2e8f0',
                      textDecoration: isPinned && rawVal === 0 ? 'line-through' : 'none',
                      fontWeight: isPinned ? 600 : 400,
                    }}
                  >
                    {item.label}
                  </span>

                  {/* 快捷占比按钮 */}
                  <div style={{ display: 'inline-flex', gap: 3, flexShrink: 0 }}>
                    {[20, 30, 50, 0].map((presetPct) => {
                      const isHit = isPinned && rawVal === presetPct;
                      return (
                        <button
                          key={presetPct}
                          type="button"
                          onClick={() => setItemRatio(item.key, String(presetPct))}
                          style={{
                            height: 20,
                            padding: '0 5px',
                            borderRadius: 3,
                            border: isHit
                              ? presetPct === 0
                                ? '1px solid #f87171'
                                : '1px solid #fbbf24'
                              : '1px solid #242e4d',
                            background: isHit
                              ? presetPct === 0
                                ? 'rgba(239, 68, 68, 0.22)'
                                : 'rgba(245, 158, 11, 0.25)'
                              : '#131a2e',
                            color: isHit ? '#ffffff' : presetPct === 0 ? '#f87171' : '#94a3b8',
                            fontSize: 9.5,
                            cursor: 'pointer',
                          }}
                          title={presetPct === 0 ? '设为 0%（本批不使用）' : `快速设为 ${presetPct}%`}
                        >
                          {presetPct === 0 ? '0%' : `${presetPct}%`}
                        </button>
                      );
                    })}
                  </div>

                  {/* 百分比输入框 */}
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={5}
                      value={rawVal}
                      placeholder={String(effPct)}
                      onChange={(e) => setItemRatio(item.key, e.target.value)}
                      style={{
                        width: 54,
                        height: 22,
                        padding: '0 5px',
                        borderRadius: 4,
                        border: isPinned ? '1px solid #fbbf24' : '1px solid #2b3659',
                        background: '#080b14',
                        color: isPinned ? '#fde68a' : '#94a3b8',
                        fontSize: 11,
                        fontWeight: isPinned ? 700 : 400,
                        textAlign: 'right',
                      }}
                    />
                    <span style={{ fontSize: 10, color: '#94a3b8' }}>%</span>
                    {isPinned ? (
                      <button
                        type="button"
                        onClick={() => clearItemRatio(item.key)}
                        className="ghost"
                        style={{ padding: '0 2px', fontSize: 11, color: '#94a3b8', cursor: 'pointer' }}
                        title="恢复自动均摊"
                      >
                        ×
                      </button>
                    ) : (
                      <span style={{ width: 12 }} />
                    )}
                  </div>

                  {/* 预计精确条数 */}
                  <span
                    style={{
                      minWidth: 54,
                      textAlign: 'right',
                      fontSize: 10.5,
                      fontWeight: 700,
                      color: effCount === 0 ? '#64748b' : isPinned ? '#fbbf24' : '#34d399',
                      flexShrink: 0,
                    }}
                    title={`实际占比 ${effPct}%，按最大余数法精确分配 ${effCount} 条（并防扎堆均匀打散）`}
                  >
                    → {effCount}条
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
