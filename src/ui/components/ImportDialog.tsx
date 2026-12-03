import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { useStore } from '../store/index.js';
import { Row } from '../../shared/types.js';
import { createEmptyRow } from '../../shared/defaults.js';
import { cleanTitleFromFilename, hasRawFilenameArtifacts } from '../../shared/naming.js';
import { X, Upload, FileText, Check } from 'lucide-react';

export const ImportDialog: React.FC = () => {
  const { dialogs, closeDialog, project, activeTabId, setProject, probePaths } = useStore();

  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rowsData, setRowsData] = useState<any[][]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<number, string>>({});
  const [importMode, setImportMode] = useState<'append' | 'overwrite'>('append');
  const [mediaRoot, setMediaRoot] = useState('');

  if (!dialogs.import) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      alert('表格文件过大（上限 20MB），请拆分后导入');
      return;
    }

    setFileName(file.name);
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        const buffer = evt.target?.result;
        const workbook = XLSX.read(buffer, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const data = XLSX.utils.sheet_to_json<string[]>(worksheet, { header: 1 });

        if (data.length > 0) {
          const headerRow = data[0].map((h) => String(h || '').trim());
          const contentRows = data.slice(1).filter((r) => r.some((c) => c !== undefined && c !== ''));

          setHeaders(headerRow);
          setRowsData(contentRows);

          // 智能初始字段映射推断
          const initialMapping: Record<number, string> = {};
          headerRow.forEach((h, idx) => {
            const lower = h.toLowerCase();
            if (lower.includes('长视频') || lower.includes('母本') || lower.includes('long')) {
              initialMapping[idx] = 'longVideo';
            } else if (lower.includes('开头') || lower.includes('intro')) {
              initialMapping[idx] = 'shortIntro';
            } else if (lower.includes('循环') || lower.includes('loop')) {
              initialMapping[idx] = 'shortLoop';
            } else if (lower.includes('导出') || lower.includes('文件名') || lower.includes('export')) {
              initialMapping[idx] = 'exportName';
            } else if (lower.includes('标题') || lower.includes('title')) {
              initialMapping[idx] = 'text:title';
            } else if (lower.includes('邀约') || lower.includes('invite') || lower.includes('互动')) {
              initialMapping[idx] = 'text:invite';
            } else if (lower.includes('预设') || lower.includes('preset')) {
              initialMapping[idx] = 'presetId';
            }
          });
          setColumnMapping(initialMapping);
        }
      } catch (err) {
        alert(`解析表格失败: ${(err as Error).message}`);
      }
    };

    reader.readAsArrayBuffer(file);
  };

  const handleExecuteImport = () => {
    if (rowsData.length === 0) return;

    const importedRows: Row[] = [];
    const mediaPathsToProbe: string[] = [];

    for (const r of rowsData) {
      const newRow = createEmptyRow();

      Object.entries(columnMapping).forEach(([colIdxStr, fieldKey]) => {
        const colIdx = parseInt(colIdxStr, 10);
        let cellVal = String(r[colIdx] ?? '').trim();
        if (!cellVal || fieldKey === 'ignore') return;

        // 如果配置了素材根目录且是素材列且不是绝对路径 (Windows: C:\ 或 D:\)
        if (
          mediaRoot &&
          ['longVideo', 'shortIntro', 'shortLoop', 'bgm'].includes(fieldKey) &&
          !/^[a-zA-Z]:[\\\/]/.test(cellVal)
        ) {
          cellVal = `${mediaRoot.replace(/[\\\/]$/, '')}\\${cellVal.replace(/^[\\\/]/, '')}`;
        }

        // 拦截表格中可能夹带的 UNC 网络共享路径 (\\server\share)，防止导入时自动探测触发外部 SMB 握手
        if (
          ['longVideo', 'shortIntro', 'shortLoop', 'bgm'].includes(fieldKey) &&
          /^(\\\\|\/\/)/.test(cellVal)
        ) {
          return;
        }

        if (fieldKey.startsWith('text:')) {
          const slot = fieldKey.slice(5);
          if (slot === '__proto__' || slot === 'constructor' || slot === 'prototype') return;
          newRow.texts[slot] =
            slot === 'title' && hasRawFilenameArtifacts(cellVal)
              ? cleanTitleFromFilename(cellVal) || cellVal
              : cellVal;
        } else if (fieldKey === 'longVolume' || fieldKey === 'shortVolume' || fieldKey === 'bgmVolume') {
          const num = parseFloat(cellVal);
          if (!isNaN(num)) (newRow as any)[fieldKey] = num;
        } else {
          (newRow as any)[fieldKey] =
            fieldKey === 'exportName' && hasRawFilenameArtifacts(cellVal)
              ? cleanTitleFromFilename(cellVal) || cellVal
              : cellVal;
        }

        if (['longVideo', 'shortIntro', 'shortLoop', 'bgm'].includes(fieldKey)) {
          mediaPathsToProbe.push(cellVal);
        }
      });

      if (newRow.longVideo) {
        const cleanTitle = cleanTitleFromFilename(newRow.longVideo);
        if (cleanTitle) {
          if (!newRow.exportName) newRow.exportName = cleanTitle;
          if (!newRow.texts.title) newRow.texts.title = cleanTitle;
        }
      }

      importedRows.push(newRow);
    }

    useStore.setState((state) => {
      const tab = state.project.tabs.find((t) => t.id === activeTabId) || state.project.tabs[0];
      if (importMode === 'overwrite') {
        tab.rows = importedRows;
      } else {
        tab.rows = [...tab.rows.filter((r) => r.longVideo || r.shortLoop), ...importedRows];
      }
      state.activeRowId = tab.rows[0]?.id || null;
    });

    if (mediaPathsToProbe.length > 0) {
      probePaths(mediaPathsToProbe);
    }

    useStore.getState().saveProjectNow();
    closeDialog('import');
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('import')}>
      <div
        className="modal-content"
        style={{ width: 720 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 对话框头部 */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
            <FileText size={18} color="#10b981" />
            <span>导入表格数据 (Excel / CSV / TSV)</span>
          </div>
          <button onClick={() => closeDialog('import')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 主体区域 */}
        <div style={{ padding: 20, overflowY: 'auto', maxHeight: '70vh' }}>
          {!fileName ? (
            <label
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '40px 20px',
                border: '2px dashed var(--border-subtle)',
                borderRadius: 12,
                cursor: 'pointer',
                background: 'rgba(255, 255, 255, 0.02)',
              }}
            >
              <Upload size={36} color="#10b981" style={{ marginBottom: 12 }} />
              <span style={{ fontSize: 14, fontWeight: 600 }}>点击选择文件 (.xlsx, .csv, .tsv)</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                支持带表头的表格自动智能字段匹配
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.tsv"
                onChange={handleFileUpload}
                style={{ display: 'none' }}
              />
            </label>
          ) : (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#10b981' }}>
                  已加载：{fileName}（共 {rowsData.length} 行）
                </span>
                <label style={{ fontSize: 12, color: 'var(--accent-blue)', cursor: 'pointer' }}>
                  重新上传
                  <input type="file" accept=".xlsx,.xls,.csv,.tsv" onChange={handleFileUpload} style={{ display: 'none' }} />
                </label>
              </div>

              {/* 列映射规则 */}
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: 'var(--text-secondary)' }}>
                  列映射配置（为源表格各列绑定字段）：
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                  {headers.map((h, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 10px',
                        background: 'var(--bg-input)',
                        borderRadius: 6,
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <span style={{ fontSize: 12, maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {h || `第 ${idx + 1} 列`}
                      </span>
                      <select
                        value={columnMapping[idx] || 'ignore'}
                        onChange={(e) =>
                          setColumnMapping({ ...columnMapping, [idx]: e.target.value })
                        }
                        style={{ fontSize: 11, padding: '2px 6px', maxWidth: 140 }}
                      >
                        <option value="ignore">-- 忽略此列 --</option>
                        <option value="exportName">导出文件名</option>
                        <option value="longVideo">长视频路径</option>
                        <option value="shortIntro">短视频开头段</option>
                        <option value="shortLoop">短视频循环段</option>
                        <option value="text:title">标题文案 (title)</option>
                        <option value="text:invite">邀约文案 (invite)</option>
                        <option value="presetId">预设名/ID</option>
                        <option value="bgm">背景配乐</option>
                        <option value="longVolume">长视频音量</option>
                        <option value="shortVolume">短视频音量</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* 导入模式与素材根目录 */}
              <div style={{ display: 'flex', gap: 16, marginTop: 16, fontSize: 12 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', marginBottom: 4, fontWeight: 600 }}>写入模式:</label>
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as any)}
                    style={{ width: '100%' }}
                  >
                    <option value="append">追加到现有行末尾</option>
                    <option value="overwrite">覆盖当前批次全部行</option>
                  </select>
                </div>
                <div style={{ flex: 2 }}>
                  <label style={{ display: 'block', marginBottom: 4, fontWeight: 600 }}>素材根目录 (相对路径补全):</label>
                  <input
                    placeholder="例如: D:\Videos\Batch1"
                    value={mediaRoot}
                    onChange={(e) => setMediaRoot(e.target.value)}
                    style={{ width: '100%' }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 底部按钮 */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
          }}
        >
          <button onClick={() => closeDialog('import')} className="ghost">
            取消
          </button>
          <button
            onClick={handleExecuteImport}
            className="primary"
            disabled={rowsData.length === 0}
          >
            <Check size={14} />
            <span>确认导入 ({rowsData.length} 行)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
