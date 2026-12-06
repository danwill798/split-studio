import React, { useState, useMemo } from 'react';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { Row } from '../../../shared/types.js';
import { createEmptyRow, isBuiltinPreset } from '../../../shared/defaults.js';
import { parseTSV } from '../../../shared/tsv.js';
import { cleanTitleFromFilename } from '../../../shared/naming.js';
import { loadImportTitleRule } from '../../utils/namingPrefs.js';
import { generateCycleSequence, shuffleAssign } from '../../../shared/cycle-assign.js';
import {
  X,
  Sparkles,
  ClipboardPaste,
  FolderOpen,
  Music,
  Film,
  Check,
  Layers,
  Sliders,
  Table,
} from 'lucide-react';

export const BulkCreateModal: React.FC = () => {
  const {
    dialogs,
    closeDialog,
    project,
    activeTabId,
    presets,
    saveProjectNow,
    openDialog,
  } = useStore();

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];

  // 1. 数据表格录入
  const [inputText, setInputText] = useState<string>(
    '标题文案 01\t邀请关注 01\n标题文案 02\t邀请关注 02\n标题文案 03\t邀请关注 03'
  );

  // 2. 模板配置
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    presets[0]?.id || 'split-dark'
  );
  const [splitY, setSplitY] = useState<number>(50);
  const [longPosition, setLongPosition] = useState<'top' | 'bottom'>('top');
  const [duration, setDuration] = useState<string>(''); // 空表示自动以长视频为主
  const [focusY, setFocusY] = useState<number>(30);

  // 3. 素材池循环配置
  const [shortVideoPool, setShortVideoPool] = useState<string[]>([]);
  const [bgmPool, setBgmPool] = useState<string[]>([]);
  const [cycleAlgo, setCycleAlgo] = useState<'weighted' | 'shuffle'>('weighted');

  // 解析输入的数据行为多列
  const parsedRows = useMemo(() => {
    const lines = parseTSV(inputText);
    return lines.filter((cols) => cols.some((c) => c && c.trim()));
  }, [inputText]);

  if (!dialogs.bulkCreate) return null;

  // 从剪贴板粘贴
  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        alert('剪贴板为空！');
        return;
      }
      setInputText(text.trim());
    } catch (err) {
      alert(`无法读取剪贴板: ${(err as Error).message}`);
    }
  };

  // 选择短视频素材池
  const handlePickShortPool = async () => {
    const paths = await api.pickFiles({ kind: 'video', multiple: true, title: '选择短视频片段池素材' });
    if (paths.length > 0) {
      setShortVideoPool((prev) => Array.from(new Set([...prev, ...paths])));
    }
  };

  // 选择 BGM 配乐池
  const handlePickBgmPool = async () => {
    const paths = await api.pickFiles({ kind: 'audio', multiple: true, title: '选择背景配乐池音频' });
    if (paths.length > 0) {
      setBgmPool((prev) => Array.from(new Set([...prev, ...paths])));
    }
  };

  // 一键生成派生批量任务
  const handleExecuteBulkCreate = async () => {
    if (parsedRows.length === 0) {
      alert('请先输入或粘贴表格文案数据！');
      return;
    }

    const count = parsedRows.length;

    // 生成循环短视频素材序列
    let shortAssigned: string[] = [];
    if (shortVideoPool.length > 0) {
      if (cycleAlgo === 'weighted') {
        const weights = new Array(shortVideoPool.length).fill(10);
        shortAssigned = generateCycleSequence(shortVideoPool, weights, count);
      } else {
        shortAssigned = shuffleAssign(shortVideoPool, count);
      }
    }

    // 生成循环 BGM 序列
    let bgmAssigned: string[] = [];
    if (bgmPool.length > 0) {
      if (cycleAlgo === 'weighted') {
        const weights = new Array(bgmPool.length).fill(10);
        bgmAssigned = generateCycleSequence(bgmPool, weights, count);
      } else {
        bgmAssigned = shuffleAssign(bgmPool, count);
      }
    }

    // 创建新任务行
    const importRule = loadImportTitleRule(useStore.getState().settings);
    const newRows: Row[] = parsedRows.map((cols, idx) => {
      const col0 = cols[0]?.trim() || '';
      const col1 = cols[1]?.trim() || '';
      const col2 = cols[2]?.trim() || ''; // 可选长视频文件
      const col3 = cols[3]?.trim() || ''; // 可选命名

      const resolvedTitle =
        col0 || (col2 && importRule.enabled ? cleanTitleFromFilename(col2, importRule) : '');
      const exportName = col3 || '';

      return createEmptyRow({
        exportName,
        presetId: selectedPresetId,
        duration: duration.trim() ? Math.max(1, Number(duration)) : null,
        longPosition,
        splitY: Math.max(0.2, Math.min(0.8, splitY / 100)),
        longFraming: { focusX: 50, focusY: Math.max(0, Math.min(100, focusY)), zoom: 1 },
        longVideo: col2 || '',
        shortLoop: shortAssigned[idx] || '',
        bgm: bgmAssigned[idx] || '',
        texts: {
          title: resolvedTitle,
          invite: col1,
        },
      });
    });

    useStore.setState((state) => {
      const tab = state.project.tabs.find((t) => t.id === activeTabId) || state.project.tabs[0];
      if (tab) {
        // 如果原本仅有1个空白初始行，则替换；否则追加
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
      if (r.bgm) pathsToProbe.push(r.bgm);
    }
    if (pathsToProbe.length > 0) {
      useStore.getState().probePaths(pathsToProbe);
    }

    await saveProjectNow();
    closeDialog('bulkCreate');
    openDialog('batchTable');
    alert(`🎉 成功大量派生 ${newRows.length} 条短视频任务！已载入批量表格。`);
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('bulkCreate')}>
      <div
        className="modal-content"
        style={{
          width: 820,
          maxWidth: '92vw',
          maxHeight: '90vh',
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
            background: 'linear-gradient(90deg, rgba(124, 92, 255, 0.15), rgba(168, 85, 247, 0.15))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="#a855f7" />
            <span style={{ fontSize: 15, fontWeight: 700, color: '#f1f5f9' }}>
              🧩 大量制作（表格数据 × 模板预设 = 工业化批量派生）
            </span>
          </div>
          <button onClick={() => closeDialog('bulkCreate')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 内容区 */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* STEP 1: 表格数据录入 */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <label style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Table size={14} color="#38bdf8" />
                <span>1. 灌入文案/数据（从 Excel 复制多列直接粘贴，每行代表一条视频）</span>
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button onClick={handlePasteClipboard} className="ghost" style={{ height: 24, padding: '0 8px', fontSize: 11, color: '#38bdf8' }}>
                  <ClipboardPaste size={12} />
                  <span>从剪贴板粘贴</span>
                </button>
                <span style={{ fontSize: 11, color: '#94a3b8' }}>已解析 {parsedRows.length} 行数据</span>
              </div>
            </div>

            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="第1列 标题文案 [TAB] 第2列 邀请文案/正文 [TAB] 第3列 长视频路径(可选) [TAB] 第4列 命名(可选)"
              style={{
                width: '100%',
                height: 120,
                background: '#0a0a16',
                border: '1px solid #2a2a48',
                borderRadius: 4,
                padding: '8px 10px',
                fontSize: 12,
                color: '#e2e8f0',
                fontFamily: 'monospace',
                lineHeight: 1.5,
              }}
            />
            <div style={{ fontSize: 10, color: '#64748b', marginTop: 3 }}>
              支持 Excel / Google Sheets 复制粘贴：第1列为标题文案，第2列为邀请/正文文案，制表符换列，回车换行。
            </div>
          </div>

          {/* STEP 2: 模板与分屏设置 */}
          <div style={{ background: '#0a0a1a', padding: 14, borderRadius: 6, border: '1px solid #1f1f3a' }}>
            <label style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
              <Layers size={14} color="#f59e0b" />
              <span>2. 模板与画面参数</span>
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr 1fr', gap: 12, fontSize: 12 }}>
              <div>
                <span style={{ display: 'block', color: '#94a3b8', marginBottom: 4 }}>覆层视觉预设：</span>
                <select
                  value={selectedPresetId}
                  onChange={(e) => setSelectedPresetId(e.target.value)}
                  style={{ width: '100%', height: 28, background: '#14142b', border: '1px solid #2e2e50', color: '#e2e8f0', borderRadius: 4, padding: '0 6px' }}
                >
                  {presets.filter((p) => !isBuiltinPreset(p)).length > 0 && (
                    <optgroup label="✨ 个人自定义预设">
                      {presets.filter((p) => !isBuiltinPreset(p)).map((p) => (
                        <option key={p.id} value={p.id}>⭐ {p.name}</option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="🏛️ 官方系统预设">
                    {presets.filter((p) => isBuiltinPreset(p)).map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div>
                <span style={{ display: 'block', color: '#94a3b8', marginBottom: 4 }}>分屏分界线：</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="number"
                    min={20}
                    max={80}
                    value={splitY}
                    onChange={(e) => setSplitY(Number(e.target.value))}
                    style={{ width: 50, height: 28, background: '#14142b', border: '1px solid #2e2e50', color: '#fff', borderRadius: 4, textAlign: 'center' }}
                  />
                  <span style={{ color: '#94a3b8' }}>%</span>
                </div>
              </div>

              <div>
                <span style={{ display: 'block', color: '#94a3b8', marginBottom: 4 }}>上下视频位置：</span>
                <select
                  value={longPosition}
                  onChange={(e) => setLongPosition(e.target.value as any)}
                  style={{ width: '100%', height: 28, background: '#14142b', border: '1px solid #2e2e50', color: '#e2e8f0', borderRadius: 4, padding: '0 6px' }}
                >
                  <option value="top">1号主视频在上 / 2号副视频在下</option>
                  <option value="bottom">主副对调 (1号在下 / 2号在上)</option>
                </select>
              </div>

              <div>
                <span style={{ display: 'block', color: '#94a3b8', marginBottom: 4 }}>限制时长 (s)：</span>
                <input
                  type="number"
                  placeholder="留空自动以1号主视频实际长度为主"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  style={{ width: '100%', height: 28, background: '#14142b', border: '1px solid #2e2e50', color: '#fff', borderRadius: 4, padding: '0 6px' }}
                />
              </div>
            </div>
          </div>

          {/* STEP 3: 循环素材池配置 */}
          <div style={{ background: '#0a0a1a', padding: 14, borderRadius: 6, border: '1px solid #1f1f3a' }}>
            <label style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
              <Film size={14} color="#a855f7" />
              <span>3. 2号副视频与配乐素材池（按算法非相邻轮流分配）</span>
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, fontSize: 12 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ color: '#94a3b8' }}>2号副视频池：</span>
                  <span style={{ color: '#38bdf8' }}>{shortVideoPool.length} 个文件</span>
                </div>
                <button onClick={handlePickShortPool} className="ghost" style={{ width: '100%', height: 28, background: '#14142b', border: '1px solid #2e2e50', color: '#ccc', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  <FolderOpen size={13} />
                  <span>选择2号副视频加入池</span>
                </button>
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ color: '#94a3b8' }}>背景配乐池：</span>
                  <span style={{ color: '#a855f7' }}>{bgmPool.length} 个文件</span>
                </div>
                <button onClick={handlePickBgmPool} className="ghost" style={{ width: '100%', height: 28, background: '#14142b', border: '1px solid #2e2e50', color: '#ccc', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  <Music size={13} />
                  <span>选择配乐音频加入池</span>
                </button>
              </div>

              <div>
                <span style={{ display: 'block', color: '#94a3b8', marginBottom: 4 }}>分配算法策略：</span>
                <select
                  value={cycleAlgo}
                  onChange={(e) => setCycleAlgo(e.target.value as any)}
                  style={{ width: '100%', height: 28, background: '#14142b', border: '1px solid #2e2e50', color: '#e2e8f0', borderRadius: 4, padding: '0 6px' }}
                >
                  <option value="weighted">🌟 加权交错 (相邻绝不重复)</option>
                  <option value="shuffle">🎲 轮流均摊洗牌 (每轮不重复)</option>
                </select>
              </div>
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
            即将派生：<strong style={{ color: '#38bdf8' }}>{parsedRows.length}</strong> 条独立短视频任务
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button onClick={() => closeDialog('bulkCreate')} className="ghost" style={{ padding: '6px 14px', fontSize: 12, color: '#8888aa' }}>
              取消
            </button>
            <button
              onClick={handleExecuteBulkCreate}
              style={{
                height: 32,
                padding: '0 20px',
                borderRadius: 4,
                background: 'linear-gradient(135deg, #7c5cff, #a855f7)',
                border: 'none',
                color: '#fff',
                fontSize: 12,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                boxShadow: '0 2px 10px rgba(124, 92, 255, 0.4)',
              }}
            >
              <Sparkles size={14} />
              <span>🚀 立即生成批量任务 ({parsedRows.length} 条)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
