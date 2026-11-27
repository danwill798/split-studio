import React from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ProjectDefaults, RenderSpec, Row } from '../../../shared/types.js';
import { ShortVideoPlaybackState } from './previewPlayback.js';
import { useStore } from '../../store/index.js';

export interface PreviewTransportBarProps {
  previewW: number;
  spec: RenderSpec;
  activeRow: Row;
  defaults: ProjectDefaults;
  duration: number;
  previewTime: number;
  isPlaying: boolean;
  muted: boolean;
  shortState: ShortVideoPlaybackState | null;
  isSingle?: boolean;
  isGrid: boolean;
  isPip: boolean;
  isDuet: boolean;
  pipCfg: { w: number; h: number };
  duetSplitRatio: number;
  topRatio: number;
  bottomRatio: number;
  featherVal: number;
  isCurrentlySwapped: boolean;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onToggleMuted: () => void;
  onSwapPositions: (e?: React.MouseEvent) => void;
  onUpdateRow: (rowId: string, patch: Partial<Row>) => void;
}

export const PreviewTransportBar: React.FC<PreviewTransportBarProps> = ({
  previewW,
  spec,
  activeRow,
  defaults,
  duration,
  previewTime,
  isPlaying,
  muted,
  shortState,
  isSingle,
  isGrid,
  isPip,
  isDuet,
  pipCfg,
  duetSplitRatio,
  topRatio,
  bottomRatio,
  featherVal,
  isCurrentlySwapped,
  onSeek,
  onTogglePlay,
  onToggleMuted,
  onSwapPositions,
  onUpdateRow,
}) => {
  const introSec = spec.short.intro?.playSec || 0;
  const outroSec = spec.short.outro?.playSec || 0;
  const mainSec = Math.max(0.1, duration - introSec - outroSec);
  const curLongVol =
    activeRow.longVolume !== null && activeRow.longVolume !== undefined && activeRow.longVolume >= 0
      ? activeRow.longVolume
      : (defaults.longVolume ?? 1);
  const curShortVol =
    activeRow.shortVolume !== null && activeRow.shortVolume !== undefined && activeRow.shortVolume >= 0
      ? activeRow.shortVolume
      : (defaults.shortVolume ?? 0);
  const isMainAudible = !muted && curLongVol > 0.001;
  const isSubAudible = !muted && curShortVol > 0.001;
  // 分段显示位置标签（全屏 / 小窗 / 上屏 / 下屏），方便确认“点哪段调哪段”
  const slotLabel = isPip ? '小窗' : spec.layout === 'split2' ? ((spec.short.slot.y ?? 0) === 0 ? '上屏' : '下屏') : '';
  const introStageLabel = spec.stageFx?.intro ? '全屏' : slotLabel;
  const outroStageLabel = spec.stageFx?.outro ? '全屏' : slotLabel;

  return (
    <div style={{ width: previewW, marginTop: 12 }}>
      {!isSingle && (introSec > 0 || outroSec > 0) && (
        <div style={{ marginBottom: 6 }}>
          <div
            style={{
              display: 'flex',
              width: '100%',
              height: 18,
              borderRadius: 4,
              overflow: 'hidden',
              border: '1px solid rgba(255,255,255,0.18)',
              fontSize: 9.5,
              fontWeight: 700,
              cursor: 'pointer',
              marginBottom: 4,
            }}
          >
            {introSec > 0 && (
              <div
                onClick={() => onSeek(0)}
                style={{
                  flex: Math.max(0.15, introSec / duration),
                  background:
                    shortState?.phase === 'intro' ? '#f59e0b' : 'rgba(245, 158, 11, 0.32)',
                  color: shortState?.phase === 'intro' ? '#0f172a' : '#fde68a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  whiteSpace: 'nowrap',
                  padding: '0 4px',
                  borderRight: '1px solid rgba(0,0,0,0.4)',
                }}
                title={`点击跳至开场段并调整开场取景 (0s ~ ${introSec.toFixed(1)}s)`}
              >
                🎬开场 {introSec.toFixed(1)}s{introStageLabel ? ` · ${introStageLabel}` : ''}
              </div>
            )}
            <div
              onClick={() => onSeek(introSec)}
              style={{
                flex: Math.max(0.3, mainSec / duration),
                background:
                  shortState?.phase === 'loop' ? '#0284c7' : 'rgba(2, 132, 199, 0.28)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                whiteSpace: 'nowrap',
                padding: '0 4px',
                borderRight: outroSec > 0 ? '1px solid rgba(0,0,0,0.4)' : undefined,
              }}
              title={`点击跳至正文主视频开始 (${introSec.toFixed(1)}s ~ ${(introSec + mainSec).toFixed(1)}s)`}
            >
              ▶ 正文 {mainSec.toFixed(1)}s{slotLabel ? ` · ${slotLabel}` : ''}
            </div>
            {outroSec > 0 && (
              <div
                onClick={() => onSeek(introSec + mainSec)}
                style={{
                  flex: Math.max(0.15, outroSec / duration),
                  background:
                    shortState?.phase === 'outro' ? '#a855f7' : 'rgba(168, 85, 247, 0.32)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  whiteSpace: 'nowrap',
                  padding: '0 4px',
                }}
                title={`点击跳至后置收尾 (${(introSec + mainSec).toFixed(1)}s ~ ${duration.toFixed(1)}s)，期间主视频尾帧定格`}
              >
                🏁收尾 {outroSec.toFixed(1)}s{outroStageLabel ? ` · ${outroStageLabel}` : ''}
              </div>
            )}
            <div
              onClick={(e) => {
                e.stopPropagation();
                window.dispatchEvent(new CustomEvent('vk:inspector-mode', { detail: 'subfx' }));
              }}
              style={{
                flex: '0 0 auto',
                padding: '0 8px',
                display: 'flex',
                alignItems: 'center',
                background: 'rgba(245, 158, 11, 0.18)',
                color: '#fbbf24',
                borderLeft: '1px solid rgba(0,0,0,0.4)',
                whiteSpace: 'nowrap',
              }}
              title="打开「副视频效果」面板：分段显示位置、转场、取景、小窗边框"
            >
              🎬 效果
            </div>
          </div>
        </div>
      )}

      <input
        type="range"
        min={0}
        max={duration}
        step={0.1}
        value={previewTime}
        onChange={(e) => onSeek(parseFloat(e.target.value))}
        style={{ width: '100%', margin: '0 0 8px 0', accentColor: '#3b82f6', cursor: 'pointer' }}
      />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 4,
          fontSize: 11,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
          <button
            onClick={onTogglePlay}
            className="primary"
            style={{ padding: '4px 8px', fontSize: 12 }}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <button
            onClick={() => onSeek(0)}
            className="ghost"
            style={{ padding: '4px 5px' }}
            title="重置到开头"
          >
            <RotateCcw size={13} />
          </button>
          <button
            onClick={onToggleMuted}
            className="ghost"
            style={{ padding: '4px 5px', color: muted ? '#f87171' : undefined }}
            title={muted ? '开启全部预监声音' : '总开关：一键静音全部预监声音'}
          >
            {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (muted) {
                if (curLongVol <= 0.001) onUpdateRow(activeRow.id, { longVolume: 1 });
                onToggleMuted();
              } else {
                onUpdateRow(activeRow.id, { longVolume: curLongVol > 0.001 ? 0 : 1 });
              }
            }}
            className="ghost"
            style={{
              height: 22,
              padding: '0 6px',
              fontSize: 10,
              fontWeight: 600,
              borderRadius: 5,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              whiteSpace: 'nowrap',
              color: isMainAudible ? '#38bdf8' : '#94a3b8',
              background: isMainAudible ? 'rgba(56, 189, 248, 0.14)' : 'rgba(255, 255, 255, 0.04)',
              border: isMainAudible
                ? '1px solid rgba(56, 189, 248, 0.4)'
                : '1px solid rgba(255, 255, 255, 0.1)',
            }}
            title={`1号主视频原声：当前${isMainAudible ? ` ${Math.round(curLongVol * 100)}%（点击静音）` : '已静音（点击开启）'}`}
          >
            {isMainAudible ? <Volume2 size={11} /> : <VolumeX size={11} />}
            <span>1主</span>
          </button>
          {!isSingle && (
            <button
              type="button"
              onClick={() => {
                if (muted) {
                  if (curShortVol <= 0.001) onUpdateRow(activeRow.id, { shortVolume: 1 });
                  onToggleMuted();
                } else {
                  onUpdateRow(activeRow.id, { shortVolume: curShortVol > 0.001 ? 0 : 1 });
                }
              }}
              className="ghost"
              style={{
                height: 22,
                padding: '0 6px',
                fontSize: 10,
                fontWeight: 600,
                borderRadius: 5,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                whiteSpace: 'nowrap',
                color: isSubAudible ? '#34d399' : '#94a3b8',
                background: isSubAudible ? 'rgba(16, 185, 129, 0.14)' : 'rgba(255, 255, 255, 0.04)',
                border: isSubAudible
                  ? '1px solid rgba(16, 185, 129, 0.4)'
                  : '1px solid rgba(255, 255, 255, 0.1)',
              }}
              title={`2号副视频原声：当前${isSubAudible ? ` ${Math.round(curShortVol * 100)}%（点击静音）` : '已静音（点击开启）'}`}
            >
              {isSubAudible ? <Volume2 size={11} /> : <VolumeX size={11} />}
              <span>2副</span>
            </button>
          )}
        </div>

        <span style={{ fontFamily: 'monospace', color: 'var(--text-secondary)', whiteSpace: 'nowrap', flexShrink: 0 }}>
          {previewTime.toFixed(1)}s / {duration.toFixed(1)}s
        </span>
      </div>

      {/* 关键帧快速跳跃 */}
      <div style={{ display: 'flex', gap: 5, marginTop: 8 }}>
        <button
          onClick={() => onSeek(0)}
          className="ghost"
          style={{ flex: 1, padding: '3px 0', fontSize: 10.5, textAlign: 'center' }}
          title={introSec > 0 ? '跳至前置开场 (0s)' : '跳至视频开头 (0s)'}
        >
          0s
        </button>
        {introSec > 0 ? (
          <button
            onClick={() => onSeek(introSec)}
            className="ghost"
            style={{
              flex: 1,
              padding: '3px 0',
              fontSize: 10.5,
              textAlign: 'center',
              color: '#fbbf24',
            }}
            title="跳到前置结束、主视频正文开始播放时刻"
          >
            {introSec.toFixed(1)}s
          </button>
        ) : (
          <button
            onClick={() => onSeek(4)}
            className="ghost"
            style={{
              flex: 1,
              padding: '3px 0',
              fontSize: 10.5,
              textAlign: 'center',
              color: '#fbbf24',
            }}
            title="跳至 4s 查看标题卡片呈现"
          >
            4s
          </button>
        )}
        {outroSec > 0 ? (
          <button
            onClick={() => onSeek(Math.max(0, duration - outroSec))}
            className="ghost"
            style={{
              flex: 1,
              padding: '3px 0',
              fontSize: 10.5,
              textAlign: 'center',
              color: '#c084fc',
            }}
            title="跳到主视频结束、后置收尾开始播放时刻"
          >
            {Math.max(0, duration - outroSec).toFixed(1)}s
          </button>
        ) : (
          <button
            onClick={() => onSeek(Math.min(35, duration - 1))}
            className="ghost"
            style={{
              flex: 1,
              padding: '3px 0',
              fontSize: 10.5,
              textAlign: 'center',
              color: '#38bdf8',
            }}
            title="跳至 35s 查看结尾邀约互动卡片"
          >
            35s
          </button>
        )}
      </div>

      {/* 分界线比例与一键互换控制栏（单屏模式下无需显示） */}
      {!isSingle && (
      <div
        style={{
          marginTop: 8,
          padding: '5px 8px',
          background: 'rgba(0,0,0,0.28)',
          borderRadius: 6,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          gap: 6,
        }}
      >
        <div
          style={{
            color: '#9bb0ff',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title="当前画面分界比例"
        >
          {isGrid ? (
            <strong>多格 ({spec.gridCells?.length || 5})</strong>
          ) : isPip ? (
            <strong>
              {pipCfg.w}×{pipCfg.h}
              {featherVal > 0 ? ` · ✨羽化${featherVal}px` : ''}
            </strong>
          ) : isDuet ? (
            <strong>
              {Math.round(duetSplitRatio * 100)}% / {100 - Math.round(duetSplitRatio * 100)}%
            </strong>
          ) : (
            <strong>
              {topRatio}% / {bottomRatio}%{featherVal > 0 ? ` · ✨羽化${featherVal}px` : ''}
            </strong>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {!isGrid && !isDuet && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '0 6px',
                height: 24,
                borderRadius: 5,
                border:
                  featherVal > 0
                    ? '1px solid rgba(56, 189, 248, 0.45)'
                    : '1px solid rgba(255, 255, 255, 0.12)',
                background:
                  featherVal > 0 ? 'rgba(56, 189, 248, 0.14)' : 'rgba(255, 255, 255, 0.03)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  const next = featherVal > 0 ? 0 : isPip ? 80 : 120;
                  onUpdateRow(activeRow.id, { splitFeather: next });
                }}
                className="ghost"
                style={{
                  height: 20,
                  padding: '0 2px',
                  fontSize: 10,
                  color: featherVal > 0 ? '#38bdf8' : '#94a3b8',
                  border: 'none',
                  background: 'transparent',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  cursor: 'pointer',
                }}
                title={
                  featherVal > 0
                    ? '点击切换为硬切 (0px)'
                    : isPip
                    ? '点击开启小窗四周边缘羽化融合 (80px)'
                    : '点击开启中缝羽化融合 (120px)'
                }
              >
                <Sparkles size={11} />
                <span>{featherVal > 0 ? `${featherVal}px` : '羽化'}</span>
              </button>
              <input
                type="range"
                min={0}
                max={200}
                step={4}
                value={Math.min(200, featherVal)}
                onChange={(e) => {
                  onUpdateRow(activeRow.id, { splitFeather: Number(e.target.value) });
                }}
                style={{
                  width: 58,
                  height: 4,
                  accentColor: '#38bdf8',
                  cursor: 'pointer',
                }}
                title={
                  isPip
                    ? `拖动自由调节小窗四周边界羽化大小 (${featherVal}px)`
                    : `拖动自由调节分屏中缝羽化过渡大小 (${featherVal}px)`
                }
              />
            </div>
          )}
          {!isGrid && (
            <button
              type="button"
              onClick={onSwapPositions}
              className="ghost"
              style={{
                width: 24,
                height: 24,
                padding: 0,
                color: isCurrentlySwapped ? '#fbbf24' : '#34d399',
                border: isCurrentlySwapped
                  ? '1px solid rgba(245, 158, 11, 0.5)'
                  : '1px solid rgba(16, 185, 129, 0.4)',
                background: isCurrentlySwapped
                  ? 'rgba(245, 158, 11, 0.16)'
                  : 'rgba(16, 185, 129, 0.14)',
                borderRadius: 5,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title={
                isPip
                  ? '一键互换大小窗视频位置'
                  : isDuet
                  ? '一键左右互换视频位置'
                  : '一键上下互换视频位置'
              }
            >
              {isDuet ? <ArrowLeftRight size={12} /> : <ArrowUpDown size={12} />}
            </button>
          )}
          {!isGrid && !isPip && !isDuet && activeRow.splitY != null && (
            <button
              onClick={() => onUpdateRow(activeRow.id, { splitY: null })}
              className="ghost"
              style={{
                width: 24,
                height: 24,
                padding: 0,
                color: '#f59e0b',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                borderRadius: 5,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="恢复跟随工程默认分界线比例"
            >
              <RotateCcw size={12} />
            </button>
          )}
          {!isGrid && !isPip && !isDuet && (
            <button
              onClick={() => {
                const currentRatio = activeRow.splitY ?? defaults.splitY;
                useStore.getState().updateProjectDefaults({ splitY: currentRatio });
                alert(`已将分界线比例 (上 ${Math.round(currentRatio * 100)}%) 设为当前项目默认！`);
              }}
              className="ghost"
              style={{
                width: 24,
                height: 24,
                padding: 0,
                color: '#38bdf8',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                borderRadius: 5,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="将当前分界线比例设为所有行的默认比例"
            >
              <Star size={12} />
            </button>
          )}
        </div>
      </div>
      )}
    </div>
  );
};
