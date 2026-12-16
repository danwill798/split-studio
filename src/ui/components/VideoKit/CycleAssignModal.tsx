import React, { useState, useMemo } from 'react';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { generateCycleSequence, shuffleAssign } from '../../../shared/cycle-assign.js';
import { X, Sparkles, FolderOpen, Files, Check, Plus, Trash2 } from 'lucide-react';

const basename = (p: string) => p.split(/[\\/]/).pop() || p;

type CycleColKey =
  | 'longVideo'
  | 'shortIntro'
  | 'shortLoop'
  | 'shortLoopRight'
  | 'shortLoop3'
  | 'shortLoop4'
  | 'shortLoop5'
  | 'shortLoop6'
  | 'shortLoop7'
  | 'shortLoop8'
  | 'shortLoop9'
  | 'shortOutro'
  | 'bgm';

const CYCLE_COL_EXTS: Record<CycleColKey, string[]> = {
  longVideo: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortIntro: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortOutro: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoopRight: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop3: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop4: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop5: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop6: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop7: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop8: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  shortLoop9: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  bgm: ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg'],
};

export const CycleAssignModal: React.FC = () => {
  const { dialogs, closeDialog, project, activeTabId, applyColumnValues, selectedRowIds, saveProjectNow } = useStore();

  const [targetCol, setTargetCol] = useState<CycleColKey>('shortLoop');
  const [algoMode, setAlgoMode] = useState<'weightedCycle' | 'shuffle'>('weightedCycle');
  const [items, setItems] = useState<Array<{ path: string; weight: number }>>([]);

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const isSplit3 = currentTab?.layout === 'split3';
  const rows = currentTab?.rows || [];
  const effectiveCount = selectedRowIds.length > 0 ? selectedRowIds.length : rows.length;

  // 生成前 20 项分配序列预览
  const previewSequence = useMemo(() => {
    if (items.length === 0) return [];
    if (algoMode === 'weightedCycle') {
      return generateCycleSequence(
        items.map((i) => i.path),
        items.map((i) => i.weight),
        Math.min(20, effectiveCount || 10)
      );
    } else {
      return shuffleAssign(
        items.map((i) => i.path),
        Math.min(20, effectiveCount || 10)
      );
    }
  }, [items, algoMode, effectiveCount]);

  if (!dialogs.cycleAssign) return null;

  // 从已有行提取素材
  const handleExtractFromRows = () => {
    const existing = new Set<string>();
    for (const r of rows) {
      const v = (r as any)[targetCol];
      if (v && typeof v === 'string' && v.trim()) {
        existing.add(v.trim());
      }
    }
    const list = Array.from(existing).map((p) => ({ path: p, weight: 5 }));
    setItems(list);
  };

  // 从文件浏览挑选
  const handlePickFiles = async () => {
    const paths = await api.pickFiles({ kind: api.fileKindForColumn(targetCol), multiple: true });
    if (paths.length > 0) {
      setItems((prev) => {
        const set = new Set(prev.map((i) => i.path));
        const added = paths.filter((p) => !set.has(p)).map((p) => ({ path: p, weight: 5 }));
        return [...prev, ...added];
      });
    }
  };

  // 从文件夹批量加入
  const handlePickFolder = async () => {
    const dir = await api.pickFolder();
    if (!dir) return;
    try {
      const listed = await api.listDirectory(dir, CYCLE_COL_EXTS[targetCol] || CYCLE_COL_EXTS.shortLoop);
      const paths = listed.filter((i) => !i.isDir).map((i) => i.path);
      if (paths.length > 0) {
        setItems((prev) => {
          const set = new Set(prev.map((i) => i.path));
          const added = paths.filter((p) => !set.has(p)).map((p) => ({ path: p, weight: 5 }));
          return [...prev, ...added];
        });
      }
    } catch (err) {
      alert(`读取文件夹失败: ${(err as Error).message}`);
    }
  };

  // 执行分配
  const handleExecute = (mode: 'fillEmpty' | 'overwrite') => {
    if (items.length === 0) return;
    const targetCount = effectiveCount;
    let sequence: string[];
    if (algoMode === 'weightedCycle') {
      sequence = generateCycleSequence(
        items.map((i) => i.path),
        items.map((i) => i.weight),
        targetCount
      );
    } else {
      sequence = shuffleAssign(
        items.map((i) => i.path),
        targetCount
      );
    }

    const res = applyColumnValues(targetCol, sequence, { mode });
    saveProjectNow();
    closeDialog('cycleAssign');
    alert(
      `成功按${algoMode === 'weightedCycle' ? '加权不相邻重复' : '轮流洗牌发牌'}规则分配填入 ${res.filled} 行！`
    );
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('cycleAssign')}>
      <div className="modal-content" style={{ width: 620 }} onClick={(e) => e.stopPropagation()}>
        {/* 头部 */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: '#b8a0ff' }}>
            <Sparkles size={18} />
            <span>素材使用设置（加权循环与均衡分配）</span>
          </div>
          <button onClick={() => closeDialog('cycleAssign')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 内容区 */}
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* 配置项 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                目标分配列：
              </label>
              <select
                value={targetCol}
                onChange={(e) => setTargetCol(e.target.value as any)}
                style={{ width: '100%' }}
              >
                {isSplit3 ? (
                  <>
                    <option value="shortLoop">🎬 下左视频 (540宽)</option>
                    <option value="shortLoopRight">🎬 下右视频 (540宽)</option>
                    <option value="longVideo">📹 上方主视频 (1080宽)</option>
                    <option value="shortLoop3">🎬 宫格位 3</option>
                    <option value="shortLoop4">🎬 宫格位 4</option>
                    <option value="shortLoop5">🎬 宫格位 5</option>
                    <option value="shortLoop6">🎬 宫格位 6</option>
                    <option value="shortLoop7">🎬 宫格位 7</option>
                    <option value="shortLoop8">🎬 宫格位 8</option>
                    <option value="shortLoop9">🎬 宫格位 9</option>
                    <option value="shortIntro">下屏开头段 (可选Hook)</option>
                    <option value="shortOutro">结尾追加段 (可选Outro)</option>
                    <option value="bgm">🎵 BGM 背景配乐</option>
                  </>
                ) : (
                  <>
                    <option value="shortLoop">🔁 下方视频 (下屏素材)</option>
                    <option value="longVideo">📹 上方视频 (上屏素材)</option>
                    <option value="shortLoopRight">🎬 宫格位 2 / 右副格</option>
                    <option value="shortLoop3">🎬 宫格位 3</option>
                    <option value="shortLoop4">🎬 宫格位 4</option>
                    <option value="shortLoop5">🎬 宫格位 5</option>
                    <option value="shortLoop6">🎬 宫格位 6</option>
                    <option value="shortLoop7">🎬 宫格位 7</option>
                    <option value="shortLoop8">🎬 宫格位 8</option>
                    <option value="shortLoop9">🎬 宫格位 9</option>
                    <option value="shortIntro">下屏开头段 (可选)</option>
                    <option value="shortOutro">结尾追加段 (可选Outro)</option>
                    <option value="bgm">🎵 BGM 背景配乐</option>
                  </>
                )}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                分配算法模式：
              </label>
              <select
                value={algoMode}
                onChange={(e) => setAlgoMode(e.target.value as any)}
                style={{ width: '100%' }}
              >
                <option value="weightedCycle">🌟 加权交错分配（保证相邻不重复）</option>
                <option value="shuffle">🎲 轮流均摊洗牌（一轮用完再重复）</option>
              </select>
            </div>
          </div>

          {/* 素材池载入操作 */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={handlePickFiles} className="primary" style={{ padding: '6px 12px', fontSize: 12 }}>
              <Files size={13} />
              <span>选择文件加入池</span>
            </button>
            <button onClick={handlePickFolder} className="ghost" style={{ padding: '6px 12px', fontSize: 12 }}>
              <FolderOpen size={13} />
              <span>选文件夹加入池</span>
            </button>
            <button onClick={handleExtractFromRows} className="ghost" style={{ padding: '6px 12px', fontSize: 12 }}>
              <span>从当前行提取</span>
            </button>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 'auto' }}>
              已收集 {items.length} 个素材 · {selectedRowIds.length > 0 ? `作用于已勾选 ${selectedRowIds.length} 行` : `作用于全表 ${rows.length} 行`}
            </span>
          </div>

          {/* 素材列表与权重 */}
          <div
            style={{
              maxHeight: 180,
              overflowY: 'auto',
              background: 'var(--bg-input)',
              borderRadius: 6,
              border: '1px solid var(--border-subtle)',
              padding: '6px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {items.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0', fontSize: 12 }}>
                素材池为空，请选择文件或从当前表格中提取素材
              </div>
            ) : (
              items.map((item, idx) => (
                <div
                  key={item.path}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11,
                    padding: '2px 0',
                    borderBottom: '1px solid rgba(255,255,255,0.04)',
                  }}
                >
                  <span style={{ width: 20, color: 'var(--text-muted)' }}>{idx + 1}.</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {basename(item.path)}
                  </span>
                  {algoMode === 'weightedCycle' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ color: 'var(--text-muted)' }}>权重:</span>
                      <input
                        type="number"
                        min="1"
                        max="20"
                        value={item.weight}
                        onChange={(e) => {
                          const w = Math.max(1, Number(e.target.value));
                          setItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, weight: w } : it))
                          );
                        }}
                        style={{ width: 44, height: 20, padding: '0 4px', fontSize: 11 }}
                      />
                    </div>
                  )}
                  <button
                    className="ghost"
                    style={{ padding: 1 }}
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    title="移除"
                  >
                    <Trash2 size={12} color="#f87171" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* 前 20 条序列生成预览 */}
          {previewSequence.length > 0 && (
            <div style={{ background: 'rgba(0,0,0,0.25)', padding: '8px 12px', borderRadius: 6 }}>
              <div style={{ fontSize: 11, color: '#b8a0ff', fontWeight: 600, marginBottom: 4 }}>
                分配序列前 20 条预览效果:
              </div>
              <div style={{ fontSize: 11, color: '#aaa', maxHeight: 60, overflowY: 'auto', lineHeight: 1.5 }}>
                {previewSequence.map((p, i) => (
                  <span key={i} style={{ marginRight: 8, display: 'inline-block' }}>
                    <span style={{ color: '#64748b' }}>#{i + 1}</span> {basename(p)}
                  </span>
                ))}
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
          <button onClick={() => closeDialog('cycleAssign')} className="ghost">
            取消
          </button>
          <button
            onClick={() => handleExecute('fillEmpty')}
            className="ghost"
            disabled={items.length === 0}
            style={{ border: '1px solid #4c9eff', color: '#4c9eff' }}
          >
            仅填充空行
          </button>
          <button
            onClick={() => handleExecute('overwrite')}
            className="primary"
            disabled={items.length === 0}
          >
            <Check size={14} />
            <span>覆盖应用全部行</span>
          </button>
        </div>
      </div>
    </div>
  );
};
