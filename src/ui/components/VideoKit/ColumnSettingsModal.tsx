import React, { useMemo } from 'react';
import { useStore } from '../../store/index.js';
import { X, Check, Eye, EyeOff, RotateCcw } from 'lucide-react';

interface ColumnGroupConfig {
  title: string;
  columns: Array<{ key: string; label: string }>;
}

export const ColumnSettingsModal: React.FC = () => {
  const { dialogs, closeDialog, project, activeTabId, setColumnVisibility, batchSetColumnVisibility } = useStore();

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const isSplit3 = currentTab?.layout === 'split3';
  const isGrid = currentTab?.layout === 'grid';
  const vis = currentTab?.columnVisibility || {};

  const columnGroups: ColumnGroupConfig[] = useMemo(() => [
    {
      title: '基础配置',
      columns: [
        { key: 'exportName', label: '导出命名' },
        { key: 'layout', label: '画面布局 (独立切换)' },
        { key: 'canvasRatio', label: '画幅比例 (9:16/1:1/4:5/16:9)' },
        { key: 'presetId', label: '预设样式' },
        { key: 'duration', label: '时长(s) (自动由1号决定)' },
      ],
    },
    {
      title: '🎬 1号主视频配置 (主导时长/提取标题)',
      columns: [
        { key: 'longVideo', label: '🎬 1号主视频' },
        { key: 'longFraming', label: '1号取景 (Y/X/Z)' },
        { key: 'longVolume', label: '1号音量' },
        { key: 'longPosition', label: '上下/主副对调' },
        { key: 'splitY', label: '分屏分界线 (splitY)' },
      ],
    },
    {
      title: '🔁 2号副视频配置 (副视频1)',
      columns: [
        { key: 'shortLoop', label: '🔁 2号副视频' },
        { key: 'shortFraming', label: '2号取景 (Y/X/Z)' },
        { key: 'shortVolume', label: '2号音量' },
        { key: 'shortIntro', label: '2号前置开场 (可选)' },
        { key: 'shortOutro', label: '2号后置收尾 (可选)' },
      ],
    },
    {
      title: '🎬 多路副视频拓展 (3~6号副屏)',
      columns: [
        { key: 'shortLoopRight', label: '🎬 3号副视频' },
        { key: 'shortRightFraming', label: '3号取景 (Y/X/Z)' },
        { key: 'shortRightVolume', label: '3号音量' },
        { key: 'shortLoop3', label: '🎬 4号副视频' },
        { key: 'short3Framing', label: '4号取景 (Y/X/Z)' },
        { key: 'short3Volume', label: '4号音量' },
        { key: 'shortLoop4', label: '🎬 5号副视频' },
        { key: 'short4Framing', label: '5号取景 (Y/X/Z)' },
        { key: 'short4Volume', label: '5号音量' },
        { key: 'shortLoop5', label: '🎬 6号副视频' },
        { key: 'short5Framing', label: '6号取景 (Y/X/Z)' },
        { key: 'short5Volume', label: '6号音量' },
        { key: 'shortLoop6', label: '🎬 7号副视频' },
        { key: 'short6Framing', label: '7号取景 (Y/X/Z)' },
        { key: 'short6Volume', label: '7号音量' },
        { key: 'shortLoop7', label: '🎬 8号副视频' },
        { key: 'short7Framing', label: '8号取景 (Y/X/Z)' },
        { key: 'short7Volume', label: '8号音量' },
        { key: 'shortLoop8', label: '🎬 9号副视频' },
        { key: 'short8Framing', label: '9号取景 (Y/X/Z)' },
        { key: 'short8Volume', label: '9号音量' },
        { key: 'shortLoop9', label: '🎬 10号副视频' },
        { key: 'short9Framing', label: '10号取景 (Y/X/Z)' },
        { key: 'short9Volume', label: '10号音量' },
      ],
    },
    {
      title: '💬 文案覆层',
      columns: [
        { key: 'text:title', label: '💬 标题文案 (提取1号)' },
        { key: 'text:invite', label: '💬 邀请文案' },
      ],
    },
    {
      title: '🎵 音频配乐',
      columns: [
        { key: 'bgm', label: '🎵 BGM 配乐文件' },
        { key: 'bgmVolume', label: 'BGM 音量' },
      ],
    },
  ], []);

  if (!dialogs.columnSettings) return null;

  // 快捷预设
  const applyPreset = (mode: 'compact' | 'standard' | 'full') => {
    const patch: Record<string, boolean> = {};
    if (mode === 'compact') {
      // 精简模式：只保留核心字段
      patch['longVideo'] = true;
      patch['shortLoop'] = true;
      if (isSplit3 || isGrid) patch['shortLoopRight'] = true;
      if (isGrid) {
        patch['shortLoop3'] = true;
        patch['shortLoop4'] = true;
        patch['shortLoop5'] = true;
        patch['shortLoop6'] = true;
        patch['shortLoop7'] = true;
        patch['shortLoop8'] = true;
        patch['shortLoop9'] = true;
      }
      patch['splitY'] = !isGrid;
      patch['text:title'] = true;
      patch['exportName'] = true;
      patch['presetId'] = false;
      patch['duration'] = false;
      patch['longPosition'] = false;
      patch['longFraming'] = false;
      patch['longVolume'] = false;
      patch['shortIntro'] = false;
      patch['shortFraming'] = false;
      patch['shortVolume'] = false;
      patch['shortRightFraming'] = false;
      patch['shortRightVolume'] = false;
      patch['short3Framing'] = false;
      patch['short3Volume'] = false;
      patch['short4Framing'] = false;
      patch['short4Volume'] = false;
      patch['short5Framing'] = false;
      patch['short5Volume'] = false;
      patch['short6Framing'] = false;
      patch['short6Volume'] = false;
      patch['short7Framing'] = false;
      patch['short7Volume'] = false;
      patch['short8Framing'] = false;
      patch['short8Volume'] = false;
      patch['short9Framing'] = false;
      patch['short9Volume'] = false;
      patch['text:invite'] = false;
      patch['bgm'] = false;
      patch['bgmVolume'] = false;
    } else if (mode === 'standard') {
      // 标准模式：常用字段全部开启
      for (const g of columnGroups) {
        for (const c of g.columns) {
          patch[c.key] = true;
        }
      }
      patch['shortIntro'] = false;
      patch['bgm'] = false;
      patch['bgmVolume'] = false;
    } else {
      // 完整模式
      for (const g of columnGroups) {
        for (const c of g.columns) {
          patch[c.key] = true;
        }
      }
    }
    batchSetColumnVisibility(patch);
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('columnSettings')}>
      <div className="modal-content" style={{ width: 560 }} onClick={(e) => e.stopPropagation()}>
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
          <div style={{ fontWeight: 700, fontSize: 15, color: '#4c9eff' }}>
            🛠️ 表格列显示设置 ({currentTab.name})
          </div>
          <button onClick={() => closeDialog('columnSettings')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 快捷预设按钮组 */}
        <div style={{ padding: '12px 20px', background: 'rgba(0,0,0,0.2)', display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>快速预设:</span>
          <button onClick={() => applyPreset('compact')} className="ghost" style={{ padding: '4px 10px', fontSize: 11 }}>
            ⚡ 精简模式
          </button>
          <button onClick={() => applyPreset('standard')} className="ghost" style={{ padding: '4px 10px', fontSize: 11 }}>
            🌟 常用标准
          </button>
          <button onClick={() => applyPreset('full')} className="ghost" style={{ padding: '4px 10px', fontSize: 11 }}>
            📋 显示完整列
          </button>
          <button
            onClick={() => batchSetColumnVisibility({})}
            className="ghost"
            style={{ padding: '4px 10px', fontSize: 11, marginLeft: 'auto', color: '#f59e0b' }}
          >
            <RotateCcw size={11} style={{ marginRight: 3 }} />
            <span>恢复默认</span>
          </button>
        </div>

        {/* 列分组勾选区 */}
        <div style={{ padding: '16px 20px', maxHeight: '60vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {columnGroups.map((g) => (
            <div key={g.title}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#9bb0ff', marginBottom: 8 }}>
                {g.title}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                {g.columns.map((c) => {
                  const isVisible = vis[c.key] !== false;
                  return (
                    <label
                      key={c.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 12,
                        padding: '4px 8px',
                        borderRadius: 4,
                        background: isVisible ? 'rgba(76, 158, 255, 0.08)' : 'rgba(255, 255, 255, 0.02)',
                        border: `1px solid ${isVisible ? 'rgba(76, 158, 255, 0.2)' : 'transparent'}`,
                        cursor: 'pointer',
                        userSelect: 'none',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isVisible}
                        onChange={(e) => setColumnVisibility(c.key, e.target.checked)}
                      />
                      <span>{c.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* 底部 */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button onClick={() => closeDialog('columnSettings')} className="primary">
            <Check size={14} />
            <span>完成</span>
          </button>
        </div>
      </div>
    </div>
  );
};
