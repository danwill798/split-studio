import React, { useState, useEffect, useMemo } from 'react';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import type { AssignMode } from '../../shared/assign.js';
import { X, Files, FolderOpen, Check, ArrowUp, ArrowDown, Trash2, Video, Music, Sparkles, Shuffle } from 'lucide-react';

const COLUMN_EXTS: Record<string, string[]> = {
  longVideo: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortIntro: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortOutro: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoopRight: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  bgm: ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg'],
  cover: ['.jpg', '.jpeg', '.png', '.webp', '.mp4'],
};

const basename = (p: string) => p.split(/[\\/]/).pop() || p;

export const AssignDialog: React.FC = () => {
  const {
    dialogs,
    closeDialog,
    assignColumnKey,
    assignInitialFiles,
    applyColumnValues,
    selectedRowIds,
    project,
    activeTabId,
  } = useStore();

  const currentTab = project?.tabs.find((t) => t.id === activeTabId) || project?.tabs[0];
  const isSplit3 = currentTab?.layout === 'split3';

  const [targetCol, setTargetCol] = useState(assignColumnKey || '');
  const [files, setFiles] = useState<string[]>([]);
  const [mode, setMode] = useState<AssignMode>('fillEmpty');
  const [isRandom, setIsRandom] = useState(false);

  useEffect(() => {
    setTargetCol(assignColumnKey || '');
  }, [assignColumnKey]);

  useEffect(() => {
    if (dialogs.assign) {
      if (assignInitialFiles && assignInitialFiles.length > 0) {
        setFiles(assignInitialFiles);
      } else {
        setFiles([]);
      }
    }
  }, [dialogs.assign, assignInitialFiles]);

  // 判断拖入的文件类型（音频 vs 视频/图片）
  const isAudioDrop = useMemo(() => {
    if (files.length === 0) return false;
    const audioExts = new Set(['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'wma']);
    return files.every((f) => {
      const ext = f.split('.').pop()?.toLowerCase() || '';
      return audioExts.has(ext);
    });
  }, [files]);

  if (!dialogs.assign) return null;

  const addFiles = (paths: string[]) => {
    setFiles((prev) => [...prev, ...paths.filter((p) => !prev.includes(p))]);
  };

  const handlePickFiles = async () => {
    if (!targetCol) {
      alert('请先选择目标列！');
      return;
    }
    addFiles(await api.pickFiles({ kind: api.fileKindForColumn(targetCol), multiple: true }));
  };

  const handlePickFolder = async () => {
    if (!targetCol) {
      alert('请先选择目标列！');
      return;
    }
    const dir = await api.pickFolder();
    if (!dir) return;
    try {
      const items = await api.listDirectory(dir, COLUMN_EXTS[targetCol] || COLUMN_EXTS.longVideo);
      addFiles(items.filter((i) => !i.isDir).map((i) => i.path));
    } catch (err) {
      alert(`列出目录失败: ${(err as Error).message}`);
    }
  };

  const move = (i: number, d: -1 | 1) => {
    setFiles((prev) => {
      const j = i + d;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  const handleExecuteAssign = (selectedCol?: string, selectedMode?: AssignMode) => {
    const finalCol = selectedCol || targetCol;
    const finalMode = selectedMode || mode;
    if (!finalCol) {
      alert('请先选择要填入哪一列！');
      return;
    }
    if (files.length === 0) return;
    const r = applyColumnValues(finalCol, files, { mode: finalMode, randomOrder: isRandom });
    useStore.getState().saveProjectNow();
    closeDialog('assign');
    if (r.ignored > 0) {
      alert(`已填入 ${r.filled} 行，另有 ${r.ignored} 个文件因选中行不够被忽略。`);
    }
  };

  const colNames: Record<string, string> = {
    longVideo: isSplit3 ? '上方主视频(1080宽)' : '长视频母本',
    shortLoop: isSplit3 ? '下左视频(540宽)' : '短视频循环段',
    shortLoopRight: '下右视频(540宽)',
    shortIntro: '前置开场视频',
    shortOutro: '后置收尾视频',
    bgm: '背景配乐',
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('assign')}>
      <div
        className="modal-content"
        style={{
          width: 580,
          background: '#141424',
          border: '1px solid #2e2e54',
          borderRadius: 12,
          boxShadow: '0 16px 40px rgba(0,0,0,0.7)',
          color: '#e2e8f0',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 (VideoKit 风格) */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid #242444',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#1a1a2e',
            borderRadius: '12px 12px 0 0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            {isAudioDrop ? <Music size={16} color="#c084fc" /> : <Video size={16} color="#38bdf8" />}
            <span>
              {isAudioDrop
                ? `🎵 导入音频文件 · ${files.length} 个文件`
                : `🎬 导入视频素材 · ${files.length} 个文件`}
            </span>
          </div>
          <button onClick={() => closeDialog('assign')} className="ghost" style={{ padding: 4, color: '#94a3b8' }}>
            <X size={16} />
          </button>
        </div>

        {/* 主体 */}
        <div style={{ padding: 18 }}>
          {/* 角色用途选择 (VideoKit 核心逻辑) */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 10, lineHeight: 1.4 }}>
              {isAudioDrop
                ? '检测到您拖入了音频文件，请选择它们的用途（分配到哪个角色）：'
                : '检测到您拖入了视频素材，请选择用途（上方视频 / 下方视频 / 前置开场 / 后置收尾）：'}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
              {isAudioDrop ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetCol('bgm');
                    }}
                    style={{
                      padding: '12px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      background: targetCol === 'bgm' ? 'rgba(168, 85, 247, 0.22)' : '#1c1c32',
                      border: targetCol === 'bgm' ? '2px solid #a855f7' : '1px solid #2e2e50',
                      borderRadius: 8,
                      color: '#f3e8ff',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ fontSize: 20 }}>🎵</span>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#c084fc' }}>导入为背景配乐 (BGM)</div>
                      <div style={{ fontSize: 10, color: '#a855f7' }}>整段视频背景BGM音乐</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTargetCol('longVideo');
                    }}
                    style={{
                      padding: '12px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      background: targetCol === 'longVideo' ? 'rgba(59, 130, 246, 0.22)' : '#1c1c32',
                      border: targetCol === 'longVideo' ? '2px solid #3b82f6' : '1px solid #2e2e50',
                      borderRadius: 8,
                      color: '#e0f2fe',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ fontSize: 20 }}>🎙️</span>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#60a5fa' }}>导入为人声音频 (Audio)</div>
                      <div style={{ fontSize: 10, color: '#93c5fd' }}>口播音频与动态字幕主音轨</div>
                    </div>
                  </button>
                </>
              ) : (
                (isSplit3 ? [
                  {
                    key: 'longVideo',
                    icon: '📹',
                    label: '导入为上方主视频 (1080宽)',
                    desc: '上屏通栏画面素材，基准时长',
                    color: '#3b82f6',
                  },
                  {
                    key: 'shortLoop',
                    icon: '🎬',
                    label: '导入为下左副视频 (540宽)',
                    desc: '下半屏左侧画面素材，循环播放',
                    color: '#06b6d4',
                  },
                  {
                    key: 'shortLoopRight',
                    icon: '🎬',
                    label: '导入为下右副视频 (540宽)',
                    desc: '下半屏右侧画面素材，循环播放',
                    color: '#38bdf8',
                  },
                  {
                    key: 'shortIntro',
                    icon: '⏳',
                    label: '导入为前置开场视频 (主视频暂停)',
                    desc: '开头播放一次，期间主视频暂停，随后接正文循环',
                    color: '#f59e0b',
                  },
                  {
                    key: 'shortOutro',
                    icon: '🏁',
                    label: '导入为后置收尾视频 (主视频定格)',
                    desc: '主视频播完后定格尾帧，播放此收尾片段',
                    color: '#c084fc',
                  },
                  {
                    key: 'bgm',
                    icon: '🎵',
                    label: '提取音频作为配乐',
                    desc: '仅使用视频里的音频轨作为BGM',
                    color: '#a855f7',
                  },
                ] : [
                  {
                    key: 'longVideo',
                    icon: '📹',
                    label: '导入为上方视频 (主视频)',
                    desc: '主画面素材，基准时长',
                    color: '#3b82f6',
                  },
                  {
                    key: 'shortLoop',
                    icon: '🔁',
                    label: '导入为下方视频 (正文循环素材)',
                    desc: '副窗口画面素材，主视频播放期间自动循环',
                    color: '#06b6d4',
                  },
                  {
                    key: 'shortIntro',
                    icon: '⏳',
                    label: '导入为前置开场视频 (主视频暂停)',
                    desc: '开头播放一次，期间主视频首帧暂停等待',
                    color: '#f59e0b',
                  },
                  {
                    key: 'shortOutro',
                    icon: '🏁',
                    label: '导入为后置收尾视频 (主视频定格)',
                    desc: '主视频播完后定格尾帧，播放此收尾片段',
                    color: '#c084fc',
                  },
                  {
                    key: 'bgm',
                    icon: '🎵',
                    label: '提取音频作为配乐',
                    desc: '仅使用视频里的音频轨作为BGM',
                    color: '#a855f7',
                  },
                ]).map((col) => {
                  const isSelected = targetCol === col.key;
                  return (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => setTargetCol(col.key)}
                      style={{
                        padding: '10px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        background: isSelected ? 'rgba(56, 189, 248, 0.18)' : '#1c1c32',
                        border: isSelected ? `2px solid ${col.color}` : '1px solid #2e2e50',
                        borderRadius: 8,
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <span style={{ fontSize: 20 }}>{col.icon}</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: isSelected ? col.color : '#e2e8f0' }}>
                          {col.label}
                        </div>
                        <div style={{ fontSize: 10, color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {col.desc}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 顺序 vs 随机乱序切换 (对齐用户需求) */}
          <div style={{ marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(0,0,0,0.25)', padding: '6px 10px', borderRadius: 6, border: '1px solid #252542' }}>
            <div style={{ fontSize: 11, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Shuffle size={13} color={isRandom ? '#38bdf8' : '#64748b'} />
              <span>分配顺序:</span>
            </div>
            <div style={{ display: 'flex', background: '#0e0e1c', borderRadius: 4, padding: 2, border: '1px solid #232342' }}>
              <button
                type="button"
                onClick={() => setIsRandom(false)}
                style={{
                  padding: '3px 8px',
                  fontSize: 10.5,
                  fontWeight: !isRandom ? 700 : 500,
                  background: !isRandom ? '#2563eb' : 'transparent',
                  color: !isRandom ? '#ffffff' : '#94a3b8',
                  border: 'none',
                  borderRadius: 3,
                  cursor: 'pointer',
                }}
              >
                ➡️ 按序分配
              </button>
              <button
                type="button"
                onClick={() => setIsRandom(true)}
                style={{
                  padding: '3px 8px',
                  fontSize: 10.5,
                  fontWeight: isRandom ? 700 : 500,
                  background: isRandom ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                  border: isRandom ? '1px solid #38bdf8' : 'none',
                  color: isRandom ? '#38bdf8' : '#94a3b8',
                  borderRadius: 3,
                  cursor: 'pointer',
                }}
              >
                🎲 随机乱序
              </button>
            </div>
          </div>

          {/* 填充分配模式 (VideoKit 按钮风格) */}
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#cbd5e1', marginBottom: 6 }}>
              选择分配填充规则：
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
              {[
                { id: 'fillEmpty', title: '📥 补全空位', desc: '填入空缺，多出加新行' },
                { id: 'overwrite', title: '✏️ 顺序覆盖', desc: '从第1行或勾选行覆盖' },
                { id: 'append', title: '➕ 追加新行', desc: '全部作为新行追加' },
                { id: 'sameForAll', title: '🔄 应用全部', desc: '所有行共用此素材' },
              ].map((m) => {
                const isSelected = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id as AssignMode)}
                    style={{
                      padding: '8px 6px',
                      background: isSelected ? '#1e293b' : '#141424',
                      border: isSelected ? '1px solid #38bdf8' : '1px solid #282848',
                      borderRadius: 6,
                      color: isSelected ? '#38bdf8' : '#94a3b8',
                      cursor: 'pointer',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 700 }}>{m.title}</div>
                    <div style={{ fontSize: 9, opacity: 0.8, marginTop: 2 }}>{m.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 素材文件列表（支持上下调序与单项移除） */}
          <div style={{ background: '#0e0e1a', borderRadius: 6, padding: '6px 10px', border: '1px solid #1e1e36', maxHeight: 150, overflowY: 'auto' }}>
            <div style={{ fontSize: 11, color: '#64748b', marginBottom: 4, display: 'flex', justifyContent: 'space-between' }}>
              <span>待填入文件 ({files.length} 个):</span>
              <span>{selectedRowIds.length > 0 ? `当前勾选了 ${selectedRowIds.length} 行` : '未勾选行（默认作用于全表）'}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {files.map((f, i) => (
                <div
                  key={`${f}-${i}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    color: '#cbd5e1',
                    padding: '2px 4px',
                    borderRadius: 4,
                    background: 'rgba(255,255,255,0.02)',
                  }}
                >
                  <span style={{ color: '#64748b', minWidth: 22, fontSize: 10 }}>{i + 1}.</span>
                  <span
                    title={f}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {basename(f)}
                  </span>
                  <button
                    type="button"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    title="上移一位"
                    className="ghost"
                    style={{ width: 20, height: 20, padding: 0, opacity: i === 0 ? 0.3 : 0.9 }}
                  >
                    <ArrowUp size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(i, 1)}
                    disabled={i === files.length - 1}
                    title="下移一位"
                    className="ghost"
                    style={{ width: 20, height: 20, padding: 0, opacity: i === files.length - 1 ? 0.3 : 0.9 }}
                  >
                    <ArrowDown size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                    title="移除该文件"
                    className="ghost"
                    style={{ width: 20, height: 20, padding: 0, color: '#f87171' }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 底部确认操作 */}
        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid #242444',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: '#1a1a2e',
            borderRadius: '0 0 12px 12px',
          }}
        >
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={handlePickFiles} className="ghost" style={{ fontSize: 11, padding: '4px 8px' }}>
              <Files size={12} /> 添加文件
            </button>
            <button onClick={handlePickFolder} className="ghost" style={{ fontSize: 11, padding: '4px 8px' }}>
              <FolderOpen size={12} /> 选文件夹
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => closeDialog('assign')} className="ghost" style={{ fontSize: 12, padding: '6px 12px' }}>
              取消
            </button>
            <button
              onClick={() => handleExecuteAssign()}
              className="primary"
              disabled={!targetCol || files.length === 0}
              style={{
                fontSize: 12,
                padding: '6px 16px',
                background: !targetCol ? '#334155' : '#2563eb',
                cursor: !targetCol ? 'not-allowed' : 'pointer',
                fontWeight: 700,
              }}
            >
              <Check size={13} style={{ marginRight: 4 }} />
              <span>
                {!targetCol
                  ? '👈 请在上方选择导入用途'
                  : `确定填入「${colNames[targetCol] || targetCol}」`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
