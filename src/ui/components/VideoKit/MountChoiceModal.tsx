import React, { useState } from 'react';
import { useStore } from '../../store/index.js';
import { shuffleArray } from '../../../shared/assign.js';
import {
  FolderOpen,
  BookOpen,
  PenLine,
  Plus,
  Repeat,
  Anchor,
  Mic,
  Film,
  FileVideo,
  ArrowDownToLine,
  X,
  Shuffle,
  CheckSquare,
} from 'lucide-react';

const COLUMN_NAMES: Record<string, string> = {
  longVideo: '上方视频',
  shortLoop: '背景素材/下左视频',
  shortLoopRight: '下右视频(540宽)',
  shortIntro: '前置Hook',
  bgm: '音频素材',
  cover: '封面素材',
};

export const MountChoiceModal: React.FC = () => {
  const {
    dialogs,
    mountChoiceData,
    closeMountChoice,
    applyColumnValues,
    setColumnMediaPool,
    updateRow,
    probePaths,
    project,
    activeTabId,
    saveProjectNow,
    selectedRowIds,
  } = useStore();

  const [isRandom, setIsRandom] = useState(false);

  if (!dialogs.mountChoice || !mountChoiceData || mountChoiceData.files.length === 0) {
    return null;
  }

  const { colKey, files, targetRowId, targetRowIndex } = mountChoiceData;
  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const isSplit3 = currentTab?.layout === 'split3';
  const rows = currentTab?.rows || [];
  const colTitle = (colKey === 'shortLoop' && isSplit3)
    ? '下左副视频(540宽)'
    : (colKey === 'longVideo' && isSplit3)
    ? '上方主视频(1080宽)'
    : (COLUMN_NAMES[colKey] || colKey);

  // 0a. 🔗 拼接为当前行的多段延续副视频 (当在某行的 2号副视频 单元格拖入/选择多个视频时)
  const handleChainShortClipsOnRow = () => {
    if (!targetRowId) return;
    let ordered = [...files];
    if (isRandom) {
      ordered = shuffleArray(ordered);
    }
    const targetRow = rows.find((r) => r.id === targetRowId);
    const existingPrimary = targetRow?.shortLoop?.trim() || '';
    const existingExtras = Array.isArray(targetRow?.shortExtraClips) ? [...targetRow!.shortExtraClips!] : [];

    const [first, ...rest] = ordered;
    const newExtras = rest.map((p, idx) => ({
      id: `sc-${Date.now()}-${idx}`,
      path: p,
      trimStart: null,
      trimEnd: null,
    }));

    updateRow(targetRowId, {
      shortLoop: first,
      shortExtraClips: !existingPrimary ? [...existingExtras, ...newExtras] : newExtras,
    });
    probePaths(ordered, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 0. 🎯 仅填充已勾选的指定行
  const handleFillSelectedRows = () => {
    setColumnMediaPool(colKey, files);
    applyColumnValues(colKey, files, {
      mode: 'overwrite',
      ignoreSelection: false,
      randomOrder: isRandom,
    });
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 1. 📖 补全 — 填入空位，多余的添加新行
  const handleFillEmpty = () => {
    setColumnMediaPool(colKey, files);
    applyColumnValues(colKey, files, {
      mode: 'fillEmpty',
      startRowId: null,
      ignoreSelection: true,
      randomOrder: isRandom,
    });
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 2. ✏️ 覆盖 — 从第 1 行开始覆盖
  const handleOverwriteFromFirst = () => {
    setColumnMediaPool(colKey, files);
    applyColumnValues(colKey, files, {
      mode: 'overwrite',
      startRowId: null,
      ignoreSelection: true,
      randomOrder: isRandom,
    });
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 2b. 📍 覆盖 — 从当前点击行开始顺延覆盖
  const handleStartFromCurrent = () => {
    setColumnMediaPool(colKey, files);
    applyColumnValues(colKey, files, {
      mode: 'overwrite',
      startRowId: targetRowId || null,
      ignoreSelection: true,
      randomOrder: isRandom,
    });
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 3. ➕ 添加新行 — 全部作为新行追加
  const handleAppendNewRows = () => {
    setColumnMediaPool(colKey, files);
    applyColumnValues(colKey, files, {
      mode: 'append',
      randomOrder: isRandom,
    });
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 4. 🔄 应用到全部行 — 单文件统一使用 / 多文件循环填满
  const handleApplyAll = () => {
    setColumnMediaPool(colKey, files);
    if (files.length === 1) {
      applyColumnValues(colKey, files, {
        mode: 'sameForAll',
        ignoreSelection: true,
      });
    } else {
      let candidateFiles = [...files];
      if (isRandom) {
        candidateFiles = shuffleArray(candidateFiles);
      }
      const cycled = rows.map((_, i) => candidateFiles[i % candidateFiles.length]);
      applyColumnValues(colKey, cycled, {
        mode: 'overwrite',
        startRowId: null,
        ignoreSelection: true,
      });
      // 确保完整素材池（哪怕文件数多于行数）被完整保留
      setColumnMediaPool(colKey, files);
    }
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 5. 🪝 填充到前置Hook
  const handleFillToHook = () => {
    setColumnMediaPool('shortIntro', files);
    applyColumnValues('shortIntro', files, {
      mode: 'fillEmpty',
      startRowId: null,
      ignoreSelection: true,
    });
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 6. 🎙️ 填充到音频
  const handleFillToAudio = () => {
    setColumnMediaPool('bgm', files);
    applyColumnValues('bgm', files, {
      mode: 'fillEmpty',
      startRowId: null,
      ignoreSelection: true,
    });
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 7. 填充到下方视频 (当当前列是上方视频时可用)
  const handleFillToShortLoop = () => {
    setColumnMediaPool('shortLoop', files);
    applyColumnValues('shortLoop', files, {
      mode: 'fillEmpty',
      startRowId: null,
      ignoreSelection: true,
    });
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  // 8. 填充到上方视频 (当当前列是下方视频时可用)
  const handleFillToLongVideo = () => {
    setColumnMediaPool('longVideo', files);
    applyColumnValues('longVideo', files, {
      mode: 'fillEmpty',
      startRowId: null,
      ignoreSelection: true,
    });
    probePaths(files, true);
    saveProjectNow();
    closeMountChoice();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        background: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeMountChoice();
      }}
    >
      <div
        style={{
          background: '#171822',
          border: '1px solid #2e2f42',
          borderRadius: 12,
          padding: '20px 22px',
          width: 440,
          maxWidth: '92vw',
          color: '#e2e8f0',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.75)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {/* 头部标题 (完全对齐 VideoKit 截图) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 700, color: '#f3f4f6' }}>
            <FolderOpen size={20} color="#f59e0b" />
            <span>📁 批量{colTitle} · {files.length} 个文件</span>
          </div>
          <button onClick={closeMountChoice} className="ghost" style={{ padding: 4, color: '#8888aa' }}>
            <X size={16} />
          </button>
        </div>

        {/* 顺序与随机填充切换卡 (符合用户要求：默认顺序，可选随机) */}
        <div
          style={{
            background: 'rgba(0, 0, 0, 0.35)',
            border: '1px solid #282845',
            borderRadius: 8,
            padding: '7px 10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <div style={{ fontSize: 12, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <Shuffle size={14} color={isRandom ? '#38bdf8' : '#64748b'} />
            <span>分配填充模式:</span>
          </div>
          <div style={{ display: 'flex', background: '#0e0e1c', borderRadius: 6, padding: 2, border: '1px solid #232342' }}>
            <button
              type="button"
              onClick={() => setIsRandom(false)}
              style={{
                padding: '4px 10px',
                fontSize: 11,
                fontWeight: !isRandom ? 700 : 500,
                background: !isRandom ? '#2563eb' : 'transparent',
                color: !isRandom ? '#ffffff' : '#94a3b8',
                border: 'none',
                borderRadius: 4,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              ➡️ 顺序填充 (默认)
            </button>
            <button
              type="button"
              onClick={() => setIsRandom(true)}
              style={{
                padding: '4px 10px',
                fontSize: 11,
                fontWeight: isRandom ? 700 : 500,
                background: isRandom ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                border: isRandom ? '1px solid #38bdf8' : 'none',
                color: isRandom ? '#38bdf8' : '#94a3b8',
                borderRadius: 4,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              🎲 随机乱序打乱
            </button>
          </div>
        </div>

        {/* 选项按钮列表 (完全还原 VideoKit 截图布局与色调) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {/* 0a. 拼接为当前行的多段延续副视频 (当从某行的 shortLoop 单元格拖入多个文件时置顶显示) */}
          {colKey === 'shortLoop' && targetRowId && files.length > 1 && (
            <button
              onClick={handleChainShortClipsOnRow}
              style={{
                padding: '11px 14px',
                borderRadius: 8,
                background: 'linear-gradient(135deg, #064e3b 0%, #065f46 100%)',
                border: '1px solid #10b981',
                color: '#a7f3d0',
                cursor: 'pointer',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 13,
                fontWeight: 600,
                boxShadow: '0 4px 12px rgba(16, 185, 129, 0.25)',
                transition: 'all 0.15s ease',
              }}
            >
              <Film size={18} color="#34d399" />
              <div>
                <span style={{ fontWeight: 800, color: '#ffffff' }}>
                  🔗 多段拼接到第 {(targetRowIndex ?? 0) + 1} 行 ({files.length} 段延续)
                </span>
                <span style={{ color: '#a7f3d0', fontSize: 12, marginLeft: 6 }}>
                  — 作为同一条任务的「片段 1 → 片段 2...」接力/循环播放
                </span>
              </div>
            </button>
          )}

          {/* 0. 仅填充勾选的指定行 (当用户勾选了表格行时自动置顶高亮显示) */}
          {selectedRowIds.length > 0 && (
            <button
              onClick={handleFillSelectedRows}
              style={{
                padding: '11px 14px',
                borderRadius: 8,
                background: 'linear-gradient(135deg, #1e3a5f 0%, #172554 100%)',
                border: '1px solid #3b82f6',
                color: '#93c5fd',
                cursor: 'pointer',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 13,
                fontWeight: 600,
                boxShadow: '0 4px 12px rgba(37, 99, 235, 0.25)',
                transition: 'all 0.15s ease',
              }}
            >
              <CheckSquare size={18} color="#60a5fa" />
              <div>
                <span style={{ fontWeight: 800, color: '#ffffff' }}>🎯 仅填充已勾选的 {selectedRowIds.length} 行</span>
                <span style={{ color: '#bfdbfe', fontSize: 12, marginLeft: 6 }}>
                  — 只覆盖指定勾选行 ({isRandom ? '随机乱序' : '按序填充'})
                </span>
              </div>
            </button>
          )}

          {/* 1. 补全 */}
          <button
            onClick={handleFillEmpty}
            style={{
              padding: '11px 14px',
              borderRadius: 8,
              background: '#233544',
              border: '1px solid #33526c',
              color: '#e0f2fe',
              cursor: 'pointer',
              textAlign: 'left',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 13,
              fontWeight: 600,
              transition: 'all 0.15s ease',
            }}
          >
            <BookOpen size={16} color="#38bdf8" />
            <div>
              <span style={{ fontWeight: 700, color: '#ffffff' }}>补全</span>
              <span style={{ color: '#93c5fd', fontSize: 12, marginLeft: 6 }}>— 填入空位，多余的添加新行</span>
            </div>
          </button>

          {/* 2. 覆盖 */}
          <button
            onClick={handleOverwriteFromFirst}
            style={{
              padding: '11px 14px',
              borderRadius: 8,
              background: '#3e2825',
              border: '1px solid #5a3630',
              color: '#fed7aa',
              cursor: 'pointer',
              textAlign: 'left',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 13,
              fontWeight: 600,
              transition: 'all 0.15s ease',
            }}
          >
            <PenLine size={16} color="#f87171" />
            <div>
              <span style={{ fontWeight: 700, color: '#fed7aa' }}>覆盖</span>
              <span style={{ color: '#fdba74', fontSize: 12, marginLeft: 6 }}>— 从第1行开始覆盖</span>
            </div>
          </button>

          {/* 2b. 仅从当前点击行开始覆盖 (如果从特定行触发) */}
          {targetRowIndex !== undefined && targetRowIndex > 0 && (
            <button
              onClick={handleStartFromCurrent}
              style={{
                padding: '11px 14px',
                borderRadius: 8,
                background: '#33281a',
                border: '1px solid #54412a',
                color: '#fef08a',
                cursor: 'pointer',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 13,
                fontWeight: 600,
                transition: 'all 0.15s ease',
              }}
            >
              <ArrowDownToLine size={16} color="#fbbf24" />
              <div>
                <span style={{ fontWeight: 700, color: '#fef08a' }}>覆盖当前</span>
                <span style={{ color: '#fde047', fontSize: 12, marginLeft: 6 }}>— 从第 {targetRowIndex + 1} 行开始顺延覆盖</span>
              </div>
            </button>
          )}

          {/* 3. 添加新行 */}
          <button
            onClick={handleAppendNewRows}
            style={{
              padding: '11px 14px',
              borderRadius: 8,
              background: '#1d3a24',
              border: '1px solid #2d5837',
              color: '#bbf7d0',
              cursor: 'pointer',
              textAlign: 'left',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 13,
              fontWeight: 600,
              transition: 'all 0.15s ease',
            }}
          >
            <Plus size={16} color="#4ade80" />
            <div>
              <span style={{ fontWeight: 700, color: '#bbf7d0' }}>添加新行</span>
              <span style={{ color: '#86efac', fontSize: 12, marginLeft: 6 }}>— 全部作为新行追加</span>
            </div>
          </button>

          {/* 4. 应用到全部行 */}
          <button
            onClick={handleApplyAll}
            style={{
              padding: '11px 14px',
              borderRadius: 8,
              background: '#2d1f47',
              border: '1px solid #452b71',
              color: '#e9d5ff',
              cursor: 'pointer',
              textAlign: 'left',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 13,
              fontWeight: 600,
              transition: 'all 0.15s ease',
            }}
          >
            <Repeat size={16} color="#c084fc" />
            <div>
              <span style={{ fontWeight: 700, color: '#e9d5ff' }}>应用到全部行</span>
              <span style={{ color: '#d8b4fe', fontSize: 12, marginLeft: 6 }}>
                {files.length === 1 ? '— 所有行都用这个文件' : '— 循环轮流填满所有行'}
              </span>
            </div>
          </button>

          {/* 5. 填充到前置Hook */}
          {colKey !== 'shortIntro' && (
            <button
              onClick={handleFillToHook}
              style={{
                padding: '11px 14px',
                borderRadius: 8,
                background: '#333120',
                border: '1px solid #4d492d',
                color: '#fef08a',
                cursor: 'pointer',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 13,
                fontWeight: 600,
                transition: 'all 0.15s ease',
              }}
            >
              <Anchor size={16} color="#fbbf24" />
              <div>
                <span style={{ fontWeight: 700, color: '#fef08a' }}>填充到前置Hook</span>
                <span style={{ color: '#fde047', fontSize: 12, marginLeft: 6 }}>— 将视频/图片填入Hook列</span>
              </div>
            </button>
          )}

          {/* 6. 填充到音频 */}
          {colKey !== 'bgm' && (
            <button
              onClick={handleFillToAudio}
              style={{
                padding: '11px 14px',
                borderRadius: 8,
                background: '#18352b',
                border: '1px solid #265243',
                color: '#a7f3d0',
                cursor: 'pointer',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 13,
                fontWeight: 600,
                transition: 'all 0.15s ease',
              }}
            >
              <Mic size={16} color="#34d399" />
              <div>
                <span style={{ fontWeight: 700, color: '#a7f3d0' }}>填充到音频</span>
                <span style={{ color: '#6ee7b7', fontSize: 12, marginLeft: 6 }}>— 将视频填入音频列</span>
              </div>
            </button>
          )}

          {/* 7. 额外快捷重定向：填充到下方视频 (当目标是上方视频时) */}
          {colKey === 'longVideo' && (
            <button
              onClick={handleFillToShortLoop}
              style={{
                padding: '11px 14px',
                borderRadius: 8,
                background: '#1c2642',
                border: '1px solid #2e4474',
                color: '#bfdbfe',
                cursor: 'pointer',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 13,
                fontWeight: 600,
                transition: 'all 0.15s ease',
              }}
            >
              <Film size={16} color="#60a5fa" />
              <div>
                <span style={{ fontWeight: 700, color: '#bfdbfe' }}>填充到下方视频</span>
                <span style={{ color: '#93c5fd', fontSize: 12, marginLeft: 6 }}>— 将素材填入背景循环素材列</span>
              </div>
            </button>
          )}

          {/* 8. 额外快捷重定向：填充到上方视频 (当目标是下方视频时) */}
          {colKey === 'shortLoop' && (
            <button
              onClick={handleFillToLongVideo}
              style={{
                padding: '11px 14px',
                borderRadius: 8,
                background: '#2f2c1c',
                border: '1px solid #58502d',
                color: '#fef08a',
                cursor: 'pointer',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 13,
                fontWeight: 600,
                transition: 'all 0.15s ease',
              }}
            >
              <FileVideo size={16} color="#fbbf24" />
              <div>
                <span style={{ fontWeight: 700, color: '#fef08a' }}>填充到上方视频</span>
                <span style={{ color: '#fde047', fontSize: 12, marginLeft: 6 }}>— 将素材填入主视频列</span>
              </div>
            </button>
          )}
        </div>

        {/* 底部取消按钮 */}
        <button
          onClick={closeMountChoice}
          style={{
            marginTop: 4,
            padding: '10px 16px',
            borderRadius: 8,
            background: '#2a2b30',
            border: '1px solid #3a3b44',
            color: '#94a3b8',
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
            width: '100%',
            textAlign: 'center',
            transition: 'background 0.15s ease',
          }}
        >
          取消
        </button>
      </div>
    </div>
  );
};
