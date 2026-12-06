import React, { useState, useMemo } from 'react';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { Row } from '../../../shared/types.js';
import { createEmptyRow } from '../../../shared/defaults.js';
import { cleanTitleFromFilename } from '../../../shared/naming.js';
import { loadImportTitleRule } from '../../utils/namingPrefs.js';
import {
  X,
  FolderOpen,
  Check,
  Sparkles,
  Layers,
  FileVideo,
  Music,
  FileText,
  RefreshCw,
} from 'lucide-react';

interface MatchedGroup {
  baseName: string;
  longVideo?: string;
  shortLoop?: string;
  shortLoopRight?: string;
  bgm?: string;
  subtitleText?: string;
}

const normalizeBaseName = (filename: string): string => {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  // 去除常见标记如 _v1, _short, _loop, _bgm, _audio, _raw 等
  return withoutExt
    .replace(/[_\-\s]+(v\d+|short|loop|bgm|audio|raw|sub|srt|cut)$/i, '')
    .trim();
};

export const AutoMatchGroupModal: React.FC = () => {
  const {
    dialogs,
    closeDialog,
    project,
    activeTabId,
    saveProjectNow,
    openDialog,
  } = useStore();

  const [matchMode, setMatchMode] = useState<'strict' | 'free'>('strict');
  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const [scannedFiles, setScannedFiles] = useState<string[]>([]);
  const [isScanning, setIsScanning] = useState<boolean>(false);

  // 智能配对算法（源自 VideoKit reelsAutoMatchFiles）
  const matchedGroups = useMemo<MatchedGroup[]>(() => {
    if (scannedFiles.length === 0) return [];

    const videoExts = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi']);
    const audioExts = new Set(['.mp3', '.wav', '.aac', '.m4a', '.flac']);
    const textExts = new Set(['.srt', '.txt']);

    if (matchMode === 'strict') {
      // 严格同名配对模式
      const map = new Map<string, MatchedGroup>();

      for (const filePath of scannedFiles) {
        const fileName = filePath.split(/[\\/]/).pop() || '';
        const ext = '.' + (fileName.split('.').pop() || '').toLowerCase();
        const base = normalizeBaseName(fileName);

        if (!map.has(base)) {
          map.set(base, { baseName: base });
        }
        const grp = map.get(base)!;

        if (videoExts.has(ext)) {
          if (!grp.longVideo) {
            grp.longVideo = filePath;
          } else if (!grp.shortLoop) {
            grp.shortLoop = filePath;
          } else if (!grp.shortLoopRight) {
            grp.shortLoopRight = filePath;
          }
        } else if (audioExts.has(ext)) {
          if (!grp.bgm) {
            grp.bgm = filePath;
          }
        } else if (textExts.has(ext)) {
          grp.subtitleText = base;
        }
      }

      return Array.from(map.values()).filter((g) => g.longVideo || g.shortLoop || g.shortLoopRight || g.bgm);
    } else {
      // 自由分配模式：所有视频按顺序排，短视频与音频循环
      const videos = scannedFiles.filter((p) => {
        const ext = '.' + (p.split('.').pop() || '').toLowerCase();
        return videoExts.has(ext);
      });
      const audios = scannedFiles.filter((p) => {
        const ext = '.' + (p.split('.').pop() || '').toLowerCase();
        return audioExts.has(ext);
      });

      return videos.map((v, i) => {
        const fileName = v.split(/[\\/]/).pop() || '';
        const base = normalizeBaseName(fileName);
        return {
          baseName: base,
          longVideo: v,
          bgm: audios.length > 0 ? audios[i % audios.length] : undefined,
          subtitleText: base,
        };
      });
    }
  }, [scannedFiles, matchMode]);

  if (!dialogs.autoMatch) return null;

  // 选择文件夹并扫描文件
  const handlePickFolder = async () => {
    try {
      const folder = await api.pickFolder();
      if (!folder) return;
      setSelectedFolder(folder);
      setIsScanning(true);

      const items = await api.listDirectory(folder);
      if (items && Array.isArray(items)) {
        const paths = items.filter((i) => !i.isDir).map((i) => i.path);
        setScannedFiles(paths);
      }
      setIsScanning(false);
    } catch (err) {
      setIsScanning(false);
      console.error(err);
      alert(`扫描文件夹失败: ${(err as Error).message}`);
    }
  };

  // 手动多选文件添加
  const handlePickFiles = async () => {
    try {
      const paths = await api.pickFiles({ kind: 'media', multiple: true, title: '多选素材文件导入配对' });
      if (paths.length > 0) {
        setScannedFiles((prev) => Array.from(new Set([...prev, ...paths])));
      }
    } catch (err) {
      console.error(err);
    }
  };

  // 确认导入配对任务
  const handleExecuteImport = async () => {
    if (matchedGroups.length === 0) {
      alert('未检测到有效的配对素材，请先选择包含视频或音频的文件夹！');
      return;
    }

    const importRule = loadImportTitleRule(useStore.getState().settings);
    const newRows: Row[] = matchedGroups.map((g) => {
      const autoTitle = importRule.enabled
        ? cleanTitleFromFilename(g.longVideo || g.subtitleText || g.baseName, importRule) ||
          g.baseName ||
          ''
        : '';
      return createEmptyRow({
        exportName: '',
        longVideo: g.longVideo || '',
        shortLoop: g.shortLoop || '',
        shortLoopRight: g.shortLoopRight || '',
        bgm: g.bgm || '',
        duration: null, // 以长视频母本长度为主
        texts: autoTitle ? { title: autoTitle } : {},
      });
    });

    useStore.setState((state) => {
      const tab = state.project.tabs.find((t) => t.id === activeTabId) || state.project.tabs[0];
      if (tab) {
        if (tab.rows.length === 1 && !tab.rows[0].longVideo && !tab.rows[0].texts?.title) {
          tab.rows = newRows;
        } else {
          tab.rows.push(...newRows);
        }
        state.activeRowId = newRows[0]?.id || null;
        state.selectedRowIds = newRows.map((r) => r.id);
      }
    });

    const pathsToProbe: string[] = [];
    for (const r of newRows) {
      if (r.longVideo) pathsToProbe.push(r.longVideo);
      if (r.shortLoop) pathsToProbe.push(r.shortLoop);
      if (r.shortLoopRight) pathsToProbe.push(r.shortLoopRight);
      if (r.bgm) pathsToProbe.push(r.bgm);
    }
    if (pathsToProbe.length > 0) {
      useStore.getState().probePaths(pathsToProbe);
    }

    await saveProjectNow();
    closeDialog('autoMatch');
    openDialog('batchTable');
    alert(`🎉 成功智能导入并配对 ${newRows.length} 条视频任务！`);
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('autoMatch')}>
      <div
        className="modal-content"
        style={{
          width: 780,
          maxWidth: '92vw',
          maxHeight: '88vh',
          background: '#101026',
          border: '1px solid #2a2a50',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 20px 60px rgba(0,0,0,0.7)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div
          style={{
            height: 48,
            padding: '0 20px',
            borderBottom: '1px solid #1f1f3f',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'linear-gradient(90deg, rgba(245, 158, 11, 0.15), rgba(217, 119, 6, 0.15))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="#f59e0b" />
            <span style={{ fontSize: 15, fontWeight: 700, color: '#f1f5f9' }}>
              📁 导入素材组（VideoKit 智能同名配对与自动组装）
            </span>
          </div>
          <button onClick={() => closeDialog('autoMatch')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 内容区 */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* 选择文件夹与模式 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 12 }}>
            <div>
              <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#e2e8f0', marginBottom: 6 }}>
                选择素材目录：
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  onClick={handlePickFolder}
                  className="primary"
                  style={{ height: 32, padding: '0 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <FolderOpen size={14} />
                  <span>选择整个文件夹扫描</span>
                </button>
                <button
                  onClick={handlePickFiles}
                  className="ghost"
                  style={{ height: 32, padding: '0 10px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
                >
                  <span>多选文件加入</span>
                </button>
              </div>
              {selectedFolder && (
                <div style={{ fontSize: 11, color: '#38bdf8', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  📂 {selectedFolder} ({scannedFiles.length} 个文件)
                </div>
              )}
            </div>

            <div>
              <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#e2e8f0', marginBottom: 6 }}>
                配对策略模式：
              </span>
              <select
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value as any)}
                style={{ width: '100%', height: 32, background: '#14142b', border: '1px solid #2e2e50', color: '#e2e8f0', borderRadius: 4, padding: '0 8px', fontSize: 12 }}
              >
                <option value="strict">🔗 严格同名配对 (同名视频+音频+字幕合并为1行)</option>
                <option value="free">🎲 自由分配 (视频逐个建行，音频循环轮流填充)</option>
              </select>
            </div>
          </div>

          {/* 配对结果预览表格 */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#e2e8f0' }}>
                配对结果预览 ({matchedGroups.length} 组任务)：
              </span>
              {isScanning && <span style={{ fontSize: 11, color: '#fbbf24' }}>正在扫描目录...</span>}
            </div>

            <div
              style={{
                maxHeight: 280,
                overflowY: 'auto',
                border: '1px solid #1f1f3a',
                borderRadius: 4,
                background: '#090914',
              }}
            >
              {matchedGroups.length === 0 ? (
                <div style={{ padding: 30, textAlign: 'center', color: '#64748b', fontSize: 12 }}>
                  暂未扫描到素材，请点击上方“选择整个文件夹扫描”或多选文件
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, textAlign: 'left' }}>
                  <thead>
                    <tr style={{ background: '#14142e', color: '#94a3b8', borderBottom: '1px solid #1f1f3f' }}>
                      <th style={{ padding: '6px 10px', width: 40 }}>#</th>
                      <th style={{ padding: '6px 10px' }}>任务标识 / 命名</th>
                      <th style={{ padding: '6px 10px' }}>🎬 1号主视频</th>
                      <th style={{ padding: '6px 10px' }}>🔁 2号副视频</th>
                      <th style={{ padding: '6px 10px' }}>BGM 配乐</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matchedGroups.map((g, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid #16162d', color: '#cbd5e1' }}>
                        <td style={{ padding: '6px 10px', color: '#64748b' }}>{idx + 1}</td>
                        <td style={{ padding: '6px 10px', fontWeight: 600, color: '#38bdf8' }}>{g.baseName}</td>
                        <td style={{ padding: '6px 10px', color: g.longVideo ? '#a7f3d0' : '#64748b' }}>
                          {g.longVideo ? `🎬 1号: ${g.longVideo.split(/[\\/]/).pop()}` : '—'}
                        </td>
                        <td style={{ padding: '6px 10px', color: g.shortLoop ? '#c4b5fd' : '#64748b' }}>
                          {g.shortLoop ? `🔁 2号: ${g.shortLoop.split(/[\\/]/).pop()}` : '—'}
                        </td>
                        <td style={{ padding: '6px 10px', color: g.bgm ? '#fde047' : '#64748b' }}>
                          {g.bgm ? `🎵 ${g.bgm.split(/[\\/]/).pop()}` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>

        {/* 底部按钮栏 */}
        <div
          style={{
            height: 52,
            padding: '0 20px',
            borderTop: '1px solid #1f1f3f',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#0d0d20',
          }}
        >
          <div style={{ fontSize: 12, color: '#94a3b8' }}>
            已配对：<strong style={{ color: '#fbbf24' }}>{matchedGroups.length}</strong> 组任务
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button onClick={() => closeDialog('autoMatch')} className="ghost" style={{ padding: '6px 14px', fontSize: 12, color: '#8888aa' }}>
              取消
            </button>
            <button
              onClick={handleExecuteImport}
              style={{
                height: 32,
                padding: '0 20px',
                borderRadius: 4,
                background: 'linear-gradient(135deg, #f59e0b, #d97706)',
                border: 'none',
                color: '#fff',
                fontSize: 12,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                boxShadow: '0 2px 10px rgba(245, 158, 11, 0.4)',
              }}
            >
              <Check size={14} />
              <span>确认导入配对任务 ({matchedGroups.length} 条)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
