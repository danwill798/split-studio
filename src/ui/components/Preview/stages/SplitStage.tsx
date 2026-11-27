import React, { useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Ban,
  FolderOpen,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import {
  MediaInfo,
  ProjectDefaults,
  RenderSpec,
  Row,
} from '../../../../shared/types.js';
import * as api from '../../../api/index.js';
import { DropHighlight } from '../DropHighlight.js';
import { MediaSlot } from '../MediaSlot.js';
import {
  getLongVideoState,
  ShortRightPlaybackState,
} from '../previewPlayback.js';
import { FramingSlotType } from './GridStage.js';

export interface SplitStageProps {
  spec: RenderSpec;
  activeRow: Row;
  defaults: ProjectDefaults;
  containerRef: React.RefObject<HTMLDivElement | null>;
  previewW: number;
  previewH: number;
  previewScale: number;
  canvasH: number;
  isSingle: boolean;
  isSplit3: boolean;
  isLongTop: boolean;
  previewLocked: boolean;
  showGuides: boolean;
  muted: boolean;
  isPlaying: boolean;
  longEnhanceCss?: string;
  enhanceCss?: string;
  isEnhanceActive: boolean;
  featherVal: number;
  probeMap: Record<string, MediaInfo>;
  previewTime?: number;
  stageActive?: boolean;
  previewTimeRef: React.MutableRefObject<number>;
  shortRightState: ShortRightPlaybackState | null;
  videoTopRef: React.RefObject<HTMLVideoElement | null>;
  videoBottomRef: React.RefObject<HTMLVideoElement | null>;
  videoBottomRightRef: React.RefObject<HTMLVideoElement | null>;
  renderShortVideoStack: (
    shortVidRef: React.RefObject<HTMLVideoElement | null>,
    placeholderText: string,
    placeholderStyle?: React.CSSProperties
  ) => React.ReactNode;
  onUpdateRow: (rowId: string, patch: Partial<Row>) => void;
  onProbePaths: (paths: string[]) => void;
  onUpdateProbeInfo: (path: string, info: Partial<MediaInfo>) => void;
  onVideoMetadata: (path?: string | null) => (e: React.SyntheticEvent<HTMLVideoElement>) => void;
  onSwapPositions: (e?: React.MouseEvent) => void;
  onSwapSplit3LeftRight: (e?: React.MouseEvent) => void;
  onDeleteSplit3SubVideo: (side: 'left' | 'right') => void;
  onConvertCurrentToGrid: (extraCut?: { leafId: string; dir: 'h' | 'v' }) => void;
  onQuickShuffleSubVideos: (opts: { rowId: string; slotKey: any }) => void;
  onExcludeSubVideo: (opts: { rowId: string; slotKey: any }) => void;
  onFramingPointerDown: (slotType: FramingSlotType, e: React.PointerEvent<HTMLDivElement>) => void;
  onFramingPointerMove: (slotType: FramingSlotType, e: React.PointerEvent<HTMLDivElement>) => void;
  onFramingPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onFramingWheel: (slotType: FramingSlotType, e: React.WheelEvent) => void;
}

export const SplitStage: React.FC<SplitStageProps> = ({
  spec,
  activeRow,
  defaults,
  containerRef,
  previewW,
  previewH,
  previewScale,
  canvasH,
  isSingle,
  isSplit3,
  isLongTop,
  previewLocked,
  showGuides,
  muted,
  isPlaying,
  longEnhanceCss,
  enhanceCss,
  isEnhanceActive,
  featherVal,
  probeMap,
  previewTime,
  stageActive,
  previewTimeRef,
  shortRightState,
  videoTopRef,
  videoBottomRef,
  videoBottomRightRef,
  renderShortVideoStack,
  onUpdateRow,
  onProbePaths,
  onUpdateProbeInfo,
  onVideoMetadata,
  onSwapPositions,
  onSwapSplit3LeftRight,
  onDeleteSplit3SubVideo,
  onConvertCurrentToGrid,
  onQuickShuffleSubVideos,
  onExcludeSubVideo,
  onFramingPointerDown,
  onFramingPointerMove,
  onFramingPointerUp,
  onFramingWheel,
}) => {
  const [isTopDragOver, setIsTopDragOver] = useState(false);
  const [isBottomDragOver, setIsBottomDragOver] = useState(false);
  const [isBottomRightDragOver, setIsBottomRightDragOver] = useState(false);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [splitHovered, setSplitHovered] = useState(false);

  const splitRatio = activeRow.splitY ?? defaults.splitY ?? 0.5;
  const nominalTopHeight = Math.round(splitRatio * previewH);
  const featherPx = (featherVal / canvasH) * previewH;
  const halfFeatherPx = featherPx / 2;

  const topHeight = nominalTopHeight;
  const bottomHeight = previewH - topHeight;
  const topRatio = Math.round((topHeight / previewH) * 100);
  const bottomRatio = 100 - topRatio;

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewLocked) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDraggingSplit(true);
  };

  const handleSplitPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSplit || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const relY = e.clientY - rect.top;
    let ratio = relY / rect.height;
    ratio = Math.max(0.2, Math.min(0.8, ratio));
    if (Math.abs(ratio - 0.5) < 0.02) {
      ratio = 0.5;
    }
    ratio = Math.round(ratio * 100) / 100;
    onUpdateRow(activeRow.id, { splitY: ratio });
  };

  const handleSplitPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setIsDraggingSplit(false);
  };

  const handleTopDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsTopDragOver(false);

    const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
    if (paths.length === 0) {
      if (!api.isElectron()) {
        alert(
          '提示：当前为普通浏览器环境，受浏览器安全限制无法直接读取本地文件路径。请在桌面端 Electron 应用中拖入，或点击表格中的选择按钮！'
        );
      }
      return;
    }

    const firstExt = paths[0].split('.').pop()?.toLowerCase() || '';
    if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(firstExt)) {
      onUpdateRow(activeRow.id, { bgm: paths[0] });
      return;
    }

    if (isSingle) {
      onUpdateRow(activeRow.id, { longVideo: paths[0] });
      onProbePaths([paths[0]]);
      return;
    }

    if (paths.length >= 3 && isSplit3) {
      onUpdateRow(activeRow.id, {
        longVideo: paths[0],
        shortLoop: paths[1],
        shortLoopRight: paths[2],
      });
      onProbePaths([paths[0], paths[1], paths[2]]);
    } else if (paths.length >= 2) {
      if (isSplit3) {
        onUpdateRow(activeRow.id, {
          longVideo: paths[0],
          shortLoop: paths[1],
        });
      } else {
        const topKey = isLongTop ? 'longVideo' : 'shortLoop';
        const bottomKey = isLongTop ? 'shortLoop' : 'longVideo';
        onUpdateRow(activeRow.id, {
          [topKey]: paths[0],
          [bottomKey]: paths[1],
        });
      }
      onProbePaths([paths[0], paths[1]]);
    } else {
      const targetKey = isLongTop ? 'longVideo' : 'shortLoop';
      onUpdateRow(activeRow.id, { [targetKey]: paths[0] });
      onProbePaths([paths[0]]);
    }
  };

  const handleBottomDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsBottomDragOver(false);

    const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
    if (paths.length === 0) return;

    const firstExt = paths[0].split('.').pop()?.toLowerCase() || '';
    if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(firstExt)) {
      onUpdateRow(activeRow.id, { bgm: paths[0] });
      return;
    }

    if (isSplit3) {
      if (paths.length >= 2) {
        onUpdateRow(activeRow.id, {
          shortLoop: paths[0],
          shortLoopRight: paths[1],
        });
        onProbePaths([paths[0], paths[1]]);
      } else {
        onUpdateRow(activeRow.id, { shortLoop: paths[0] });
        onProbePaths([paths[0]]);
      }
    } else {
      const targetKey = !isLongTop ? 'longVideo' : 'shortLoop';
      onUpdateRow(activeRow.id, { [targetKey]: paths[0] });
      onProbePaths([paths[0]]);
    }
  };

  const handleBottomRightDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsBottomRightDragOver(false);

    const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
    if (paths.length === 0) return;

    const firstExt = paths[0].split('.').pop()?.toLowerCase() || '';
    if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(firstExt)) {
      onUpdateRow(activeRow.id, { bgm: paths[0] });
      return;
    }

    onUpdateRow(activeRow.id, { shortLoopRight: paths[0] });
    onProbePaths([paths[0]]);
  };

  const toggleSubEnhance = (e: React.MouseEvent) => {
    e.stopPropagation();
    const curMode = activeRow.shortEnhance?.mode ?? defaults?.shortEnhance?.mode ?? 'none';
    const nextMode = curMode === 'none' ? 'auto' : 'none';
    onUpdateRow(activeRow.id, {
      shortEnhance: {
        ...(activeRow.shortEnhance || defaults?.shortEnhance || { mode: 'auto' }),
        mode: nextMode,
      },
    });
  };

  const renderCutButtons = (leafId: string, slotDesc: string) => (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onConvertCurrentToGrid({ leafId, dir: 'h' });
        }}
        style={{
          width: 16,
          height: 16,
          padding: 0,
          background: 'rgba(56, 189, 248, 0.16)',
          color: '#38bdf8',
          border: '1px solid rgba(56, 189, 248, 0.45)',
          borderRadius: 3,
          fontSize: 8.5,
          fontWeight: 800,
          cursor: 'pointer',
        }}
        title={`水平切割${slotDesc}（保留现有素材并转为自由多格模式）`}
      >
        ━
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onConvertCurrentToGrid({ leafId, dir: 'v' });
        }}
        style={{
          width: 16,
          height: 16,
          padding: 0,
          background: 'rgba(56, 189, 248, 0.16)',
          color: '#38bdf8',
          border: '1px solid rgba(56, 189, 248, 0.45)',
          borderRadius: 3,
          fontSize: 8.5,
          fontWeight: 800,
          cursor: 'pointer',
        }}
        title={`垂直切割${slotDesc}（保留现有素材并转为自由多格模式）`}
      >
        ┃
      </button>
    </>
  );

  const renderMainQuickBadge = (leafId: string, posStyle: React.CSSProperties) => (
    <div
      className="pv-hover-ctrl"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        ...posStyle,
        background: 'rgba(15, 23, 42, 0.88)',
        border: '1px solid rgba(56, 189, 248, 0.45)',
        padding: '2px 5px',
        borderRadius: 5,
        fontSize: 8.5,
        fontWeight: 700,
        color: '#7dd3fc',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 3,
        pointerEvents: 'auto',
        zIndex: 38,
        boxShadow: '0 2px 6px rgba(0,0,0,0.7)',
      }}
    >
      <span>主屏</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey: 'longVideo' });
        }}
        style={{
          height: 16,
          padding: '0 4px',
          background: 'rgba(148, 163, 184, 0.22)',
          color: '#e2e8f0',
          border: '1px solid rgba(148, 163, 184, 0.45)',
          borderRadius: 3,
          fontSize: 8,
          fontWeight: 700,
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 2,
        }}
        title="随机换主视频素材"
      >
        <Shuffle size={8.5} />
        <span>换</span>
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onExcludeSubVideo({ rowId: activeRow.id, slotKey: 'longVideo' });
        }}
        style={{
          height: 16,
          padding: '0 4px',
          background: 'rgba(239, 68, 68, 0.25)',
          color: '#fca5a5',
          border: '1px solid rgba(248, 113, 113, 0.65)',
          borderRadius: 3,
          fontSize: 8,
          fontWeight: 700,
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 1.5,
        }}
        title="排除此主视频（移入「已排除」并自动换新）"
      >
        <Ban size={8.5} />
        <span>排除</span>
      </button>
      <button
        type="button"
        onClick={async (e) => {
          e.stopPropagation();
          const files = await api.pickFiles({
            kind: 'video',
            multiple: false,
            title: '选择主视频素材',
          });
          if (files.length > 0) {
            onUpdateRow(activeRow.id, { longVideo: files[0] });
            onProbePaths([files[0]]);
          }
        }}
        style={{
          width: 16,
          height: 16,
          padding: 0,
          background: 'rgba(148, 163, 184, 0.16)',
          color: '#cbd5e1',
          border: '1px solid rgba(148, 163, 184, 0.4)',
          borderRadius: 3,
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        title="选择本地视频赋给主屏"
      >
        <FolderOpen size={8.5} />
      </button>
      {renderCutButtons(leafId, '主屏')}
    </div>
  );

  if (isSingle) {
    return (
      <div
        className="pv-win"
        onPointerDown={(e) => onFramingPointerDown('long', e)}
        onPointerMove={(e) => onFramingPointerMove('long', e)}
        onPointerUp={onFramingPointerUp}
        onWheel={(e) => onFramingWheel('long', e)}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          if (!isTopDragOver) setIsTopDragOver(true);
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsTopDragOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsTopDragOver(false);
        }}
        onDrop={handleTopDrop}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: previewW,
          height: previewH,
          overflow: 'hidden',
          cursor: 'grab',
          zIndex: 10,
          border: isTopDragOver ? '2px dashed #38bdf8' : undefined,
          boxSizing: 'border-box',
        }}
        title="单视频全画幅展示；可直接拖入更换视频，按住拖拽取景，滚轮缩放"
      >
        <DropHighlight
          visible={isTopDragOver}
          text="松开立即更换主视频"
          subtext="(单屏纯享模式)"
          background="rgba(56, 189, 248, 0.55)"
          borderColor="#38bdf8"
          boxShadow="inset 0 0 15px rgba(56, 189, 248, 0.5)"
          iconSize={24}
          fontSize={12}
        />

        {activeRow.longVideo ? (
          <MediaSlot
            src={activeRow.longVideo}
            probe={probeMap[activeRow.longVideo]}
            transform={spec.long.transform}
            previewScale={previewScale}
            videoRef={videoTopRef}
            muted={muted}
            volume={spec.long.volume ?? 1}
            loop
            isPlaying={isPlaying}
            onProbe={(info) => onUpdateProbeInfo(activeRow.longVideo, info)}
            onMetadata={onVideoMetadata(activeRow.longVideo)}
            getStartTime={(el) => {
              const ls = getLongVideoState(spec, previewTimeRef.current);
              return Math.min(ls?.currentTime ?? 0.001, el.duration || 0.001);
            }}
            shouldPlay={() => {
              const ls = getLongVideoState(spec, previewTimeRef.current);
              return Boolean(isPlaying && ls && !ls.paused);
            }}
            style={longEnhanceCss ? { filter: longEnhanceCss } : undefined}
          />
        ) : (
          <div
            style={{
              color: '#64748b',
              fontSize: 12,
              display: 'flex',
              height: '100%',
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <span style={{ fontSize: 24 }}>◻</span>
            <span>待选择主视频 (拖入或点击下方更换)</span>
          </div>
        )}

        {showGuides && (
          <div
            className="pv-hover-ctrl"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              bottom: 8,
              left: 8,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              zIndex: 30,
              background: 'rgba(15, 23, 42, 0.85)',
              backdropFilter: 'blur(8px)',
              borderRadius: 5,
              padding: '3px 6px',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              fontSize: 10,
              color: '#e2e8f0',
              pointerEvents: 'auto',
            }}
          >
            <span style={{ color: '#38bdf8', fontWeight: 700 }}>◻ 主视频</span>
            <span style={{ opacity: 0.45 }}>|</span>
            <span style={{ color: '#94a3b8' }}>
              {Math.round(spec.long.transform.scaledW)}×{Math.round(spec.long.transform.scaledH)}
            </span>
            <button
              type="button"
              className="vk-btn sm ghost"
              style={{ padding: '0 4px', height: 18, fontSize: 10 }}
              onClick={(e) => {
                e.stopPropagation();
                onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey: 'longVideo' });
              }}
              title="随机换主视频素材"
            >
              <Shuffle size={10} />
              <span>换</span>
            </button>
            <button
              type="button"
              className="vk-btn sm ghost"
              style={{ padding: '0 4px', height: 18, fontSize: 10, color: '#fca5a5' }}
              onClick={(e) => {
                e.stopPropagation();
                onExcludeSubVideo({ rowId: activeRow.id, slotKey: 'longVideo' });
              }}
              title="排除此主视频（移入「已排除」并自动换新）"
            >
              <Ban size={10} />
              <span>排除</span>
            </button>
            <button
              type="button"
              className="vk-btn sm ghost"
              style={{ padding: '0 4px', height: 18, fontSize: 10 }}
              onClick={async (e) => {
                e.stopPropagation();
                const files = await api.pickFiles({
                  kind: 'video',
                  multiple: false,
                  title: '选择主视频素材',
                });
                if (files.length > 0) {
                  onUpdateRow(activeRow.id, { longVideo: files[0] });
                  onProbePaths([files[0]]);
                }
              }}
              title="选择并更换主视频文件"
            >
              <FolderOpen size={10} />
            </button>
            {renderCutButtons('cell-main', '单屏画面')}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {/* 通栏/上半部分视窗 */}
      <div
        className="pv-win"
        onPointerDown={(e) => onFramingPointerDown(isSplit3 || isLongTop ? 'long' : 'short', e)}
        onPointerMove={(e) => onFramingPointerMove(isSplit3 || isLongTop ? 'long' : 'short', e)}
        onPointerUp={onFramingPointerUp}
        onWheel={(e) => onFramingWheel(isSplit3 || isLongTop ? 'long' : 'short', e)}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          if (!isTopDragOver) setIsTopDragOver(true);
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsTopDragOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsTopDragOver(false);
        }}
        onDrop={handleTopDrop}
        style={{
          position: 'absolute',
          top: isSplit3 && !isLongTop ? Math.max(0, nominalTopHeight - halfFeatherPx) : 0,
          left: 0,
          width: previewW,
          height:
            isSplit3 && !isLongTop
              ? previewH - Math.max(0, nominalTopHeight - halfFeatherPx)
              : nominalTopHeight + halfFeatherPx,
          overflow: 'hidden',
          cursor: 'grab',
          zIndex: isSplit3 && !isLongTop ? 1 : 10,
          WebkitMaskImage:
            (!isSplit3 || isLongTop) && featherPx > 0
              ? `linear-gradient(to bottom, #000 0%, #000 calc(100% - ${featherPx}px), transparent 100%)`
              : undefined,
          maskImage:
            (!isSplit3 || isLongTop) && featherPx > 0
              ? `linear-gradient(to bottom, #000 0%, #000 calc(100% - ${featherPx}px), transparent 100%)`
              : undefined,
        }}
        title="可直接拖入视频；按住拖拽调整取景，滚轮缩放"
      >
        <DropHighlight
          visible={isTopDragOver}
          text="松开立即更换此区域视频"
          subtext={`(${isSplit3 || isLongTop ? '主视频' : '副视频'})`}
          background="rgba(14, 165, 233, 0.55)"
          borderColor="#38bdf8"
          boxShadow="inset 0 0 15px rgba(56, 189, 248, 0.5)"
          iconSize={24}
          fontSize={12}
        />
        {isSplit3 || isLongTop ? (
          activeRow.longVideo ? (
            <MediaSlot
              src={activeRow.longVideo}
              probe={probeMap[activeRow.longVideo]}
              transform={spec.long.transform}
              previewScale={previewScale}
              videoRef={videoTopRef}
              muted={muted}
              volume={spec.long.volume ?? 1}
              loop
              isPlaying={isPlaying}
              onProbe={(info) => onUpdateProbeInfo(activeRow.longVideo, info)}
              onMetadata={onVideoMetadata(activeRow.longVideo)}
              getStartTime={(el) => {
                const ls = getLongVideoState(spec, previewTimeRef.current);
                return Math.min(ls?.currentTime ?? 0.001, el.duration || 0.001);
              }}
              shouldPlay={() => {
                const ls = getLongVideoState(spec, previewTimeRef.current);
                return Boolean(isPlaying && ls && !ls.paused);
              }}
              style={longEnhanceCss ? { filter: longEnhanceCss } : undefined}
            />
          ) : (
            <div style={{ color: '#64748b', fontSize: 11, display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
              待选择主视频 (1080宽)
            </div>
          )
        ) : (
          renderShortVideoStack(videoTopRef, '待选择上方副视频')
        )}

        {(isSplit3 || isLongTop) && showGuides && !stageActive &&
          renderMainQuickBadge(isSplit3 ? 'cell-main' : 'cell-top', { top: 4, left: 4 })}

        {!isSplit3 && !isLongTop && showGuides && !stageActive && (
          <div
            className="pv-hover-ctrl"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              top: 4,
              left: 4,
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.4)',
              padding: '2px 5px',
              borderRadius: 5,
              fontSize: 8.5,
              fontWeight: 700,
              color: '#cbd5e1',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              pointerEvents: 'auto',
              zIndex: 38,
              boxShadow: '0 2px 6px rgba(0,0,0,0.65)',
            }}
          >
            <span>副屏</span>
            <button
              type="button"
              onClick={toggleSubEnhance}
              style={{
                height: 16,
                padding: '0 4px',
                background: isEnhanceActive ? 'rgba(56, 189, 248, 0.3)' : 'rgba(148, 163, 184, 0.15)',
                color: isEnhanceActive ? '#38bdf8' : '#94a3b8',
                border: isEnhanceActive
                  ? '1px solid rgba(56, 189, 248, 0.65)'
                  : '1px solid rgba(148, 163, 184, 0.3)',
                borderRadius: 3,
                fontSize: 8,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 1.5,
              }}
            >
              <Sparkles size={8.5} />
              <span>{isEnhanceActive ? '通透' : '原画'}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const curF = activeRow.shortFraming || defaults.shortFraming || {};
                onUpdateRow(activeRow.id, {
                  shortFraming: { ...curF, focusX: 50, focusY: 50, zoom: curF.zoom ?? 1.0 },
                });
              }}
              style={{
                height: 16,
                padding: '0 4px',
                background: 'rgba(56, 189, 248, 0.22)',
                color: '#38bdf8',
                border: '1px solid rgba(56, 189, 248, 0.5)',
                borderRadius: 3,
                fontSize: 8,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 1.5,
              }}
              title="一键将人物居中对准窗口正中央 (FocusX: 50%, FocusY: 50%)"
            >
              <span>🎯 居中</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey: 'shortLoop' });
              }}
              style={{
                height: 16,
                padding: '0 4px',
                background: 'rgba(148, 163, 184, 0.22)',
                color: '#e2e8f0',
                border: '1px solid rgba(148, 163, 184, 0.45)',
                borderRadius: 3,
                fontSize: 8,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 2,
              }}
            >
              <Shuffle size={8.5} />
              <span>换</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onExcludeSubVideo({ rowId: activeRow.id, slotKey: 'shortLoop' });
              }}
              style={{
                height: 16,
                padding: '0 4px',
                background: 'rgba(239, 68, 68, 0.25)',
                color: '#fca5a5',
                border: '1px solid rgba(248, 113, 113, 0.65)',
                borderRadius: 3,
                fontSize: 8,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 1.5,
              }}
            >
              <Ban size={8.5} />
              <span>排除</span>
            </button>
            {renderCutButtons('cell-top', '此副屏')}
          </div>
        )}
      </div>

      {/* 交互式分界线拖动手柄 */}
      <div
        className="pv-win"
        onPointerDown={handleSplitPointerDown}
        onPointerMove={handleSplitPointerMove}
        onPointerUp={handleSplitPointerUp}
        onMouseEnter={() => setSplitHovered(true)}
        onMouseLeave={() => setSplitHovered(false)}
        onDoubleClick={() => {
          onUpdateRow(activeRow.id, { splitY: null });
        }}
        style={{
          position: 'absolute',
          top: topHeight - 8,
          left: 0,
          width: '100%',
          height: 16,
          display: showGuides && !stageActive ? 'flex' : 'none',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 4px',
          boxSizing: 'border-box',
          cursor: 'ns-resize',
          zIndex: 42,
          userSelect: 'none',
        }}
        title="上下拖动调整画幅分界线，双击恢复默认50%"
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            height: isDraggingSplit ? 3 : splitHovered ? 2.5 : 2,
            background: isDraggingSplit
              ? '#38bdf8'
              : splitHovered
              ? '#7dd3fc'
              : 'rgba(56, 189, 248, 0.88)',
            boxShadow: isDraggingSplit
              ? '0 0 8px #38bdf8, 0 0 3px rgba(0,0,0,0.95)'
              : '0 0 3px rgba(0,0,0,0.9), 0 0 6px rgba(56, 189, 248, 0.5)',
            transition: 'background 0.15s ease',
            pointerEvents: 'none',
          }}
        />

        <div
          className={isDraggingSplit ? 'pv-hover-ctrl pv-show' : 'pv-hover-ctrl'}
          style={{
            position: 'relative',
            background: isDraggingSplit ? '#0284c7' : 'rgba(15, 23, 42, 0.9)',
            border: `1px solid ${isDraggingSplit ? '#38bdf8' : 'rgba(56, 189, 248, 0.65)'}`,
            borderRadius: 8,
            padding: '1px 5px',
            fontSize: 8.5,
            fontWeight: 700,
            color: '#7dd3fc',
            boxShadow: '0 2px 6px rgba(0,0,0,0.75)',
            whiteSpace: 'nowrap',
            zIndex: 45,
          }}
          title="按住上下拖动分界线，双击恢复 50%"
        >
          ↕ {topRatio}%/{bottomRatio}%{featherVal > 0 ? ` · ${featherVal}` : ''}
        </div>

        <div
          className={isDraggingSplit ? 'pv-hover-ctrl pv-show' : 'pv-hover-ctrl'}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            zIndex: 45,
          }}
        >
          <button
            type="button"
            onClick={onSwapPositions}
            style={{
              width: 19,
              height: 19,
              padding: 0,
              background: !isLongTop ? '#0284c7' : 'rgba(15, 23, 42, 0.92)',
              border: `1px solid ${!isLongTop ? '#38bdf8' : 'rgba(56, 189, 248, 0.65)'}`,
              borderRadius: '50%',
              color: !isLongTop ? '#fff' : '#38bdf8',
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(0,0,0,0.7)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title="点击一键交换上下两个画面的位置"
          >
            <ArrowUpDown size={10} />
          </button>
        </div>
      </div>

      {/* 副视频视窗 */}
      {isSplit3 ? (
        <div
          className="pv-win"
          style={{
            position: 'absolute',
            top: isLongTop ? Math.max(0, nominalTopHeight - halfFeatherPx) : 0,
            left: 0,
            width: previewW,
            height: isLongTop
              ? previewH - Math.max(0, nominalTopHeight - halfFeatherPx)
              : nominalTopHeight + halfFeatherPx,
            overflow: 'hidden',
            display: 'flex',
            zIndex: isLongTop ? 1 : 10,
            WebkitMaskImage:
              !isLongTop && featherPx > 0
                ? `linear-gradient(to bottom, #000 0%, #000 calc(100% - ${featherPx}px), transparent 100%)`
                : undefined,
            maskImage:
              !isLongTop && featherPx > 0
                ? `linear-gradient(to bottom, #000 0%, #000 calc(100% - ${featherPx}px), transparent 100%)`
                : undefined,
          }}
        >
          {/* 左副视频视窗 */}
          <div
            className="pv-win"
            onPointerDown={(e) => onFramingPointerDown('short', e)}
            onPointerMove={(e) => onFramingPointerMove('short', e)}
            onPointerUp={onFramingPointerUp}
            onWheel={(e) => onFramingWheel('short', e)}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
              if (!isBottomDragOver) setIsBottomDragOver(true);
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsBottomDragOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsBottomDragOver(false);
            }}
            onDrop={handleBottomDrop}
            style={{
              position: 'relative',
              width: previewW / 2,
              height: isLongTop ? bottomHeight : topHeight,
              overflow: 'hidden',
              cursor: 'grab',
              borderRight: showGuides
                ? '2px solid rgba(56, 189, 248, 0.85)'
                : '1px solid rgba(255,255,255,0.25)',
              boxSizing: 'border-box',
            }}
            title="左副屏窗口(540宽)：可拖入视频，拖拽调整取景，滚轮缩放"
          >
            <DropHighlight
              visible={isBottomDragOver}
              text="左副屏"
              background="rgba(56, 189, 248, 0.65)"
              borderColor="#38bdf8"
              iconSize={20}
              fontSize={11}
            />

            {renderShortVideoStack(videoBottomRef, '🎬 左副', {
              color: '#64748b',
              fontSize: 10,
              display: 'flex',
              height: '100%',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              padding: 4,
            })}

            {showGuides && (
              <div
                className="pv-hover-ctrl"
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  bottom: 4,
                  left: 4,
                  background: 'rgba(15, 23, 42, 0.88)',
                  border: '1px solid rgba(148, 163, 184, 0.4)',
                  padding: '2px 4px',
                  borderRadius: 5,
                  fontSize: 8.5,
                  fontWeight: 700,
                  color: '#cbd5e1',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2.5,
                  pointerEvents: 'auto',
                  zIndex: 38,
                  boxShadow: '0 2px 6px rgba(0,0,0,0.7)',
                }}
              >
                <span>左副</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey: 'shortLoop' });
                  }}
                  style={{
                    height: 16,
                    padding: '0 4px',
                    background: 'rgba(148, 163, 184, 0.22)',
                    color: '#e2e8f0',
                    border: '1px solid rgba(148, 163, 184, 0.45)',
                    borderRadius: 3,
                    fontSize: 8,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 1.5,
                  }}
                  title="只随机换「左副屏」这一个视频"
                >
                  <Shuffle size={8.5} />
                  <span>换</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onExcludeSubVideo({ rowId: activeRow.id, slotKey: 'shortLoop' });
                  }}
                  style={{
                    height: 16,
                    padding: '0 4px',
                    background: 'rgba(239, 68, 68, 0.25)',
                    color: '#fca5a5',
                    border: '1px solid rgba(248, 113, 113, 0.65)',
                    borderRadius: 3,
                    fontSize: 8,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 1.5,
                  }}
                  title="排除左副屏视频"
                >
                  <Ban size={8.5} />
                  <span>排除</span>
                </button>
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const files = await api.pickFiles({
                      kind: 'video',
                      multiple: false,
                      title: '选择左副屏视频素材',
                    });
                    if (files.length > 0) {
                      onUpdateRow(activeRow.id, { shortLoop: files[0] });
                      onProbePaths([files[0]]);
                    }
                  }}
                  style={{
                    width: 16,
                    height: 16,
                    padding: 0,
                    background: 'rgba(148, 163, 184, 0.16)',
                    color: '#cbd5e1',
                    border: '1px solid rgba(148, 163, 184, 0.4)',
                    borderRadius: 3,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="选择本地视频赋给左副屏"
                >
                  <FolderOpen size={8.5} />
                </button>
                {renderCutButtons('cell-left', '左副屏')}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteSplit3SubVideo('left');
                  }}
                  style={{
                    width: 16,
                    height: 16,
                    padding: 0,
                    background: 'rgba(239, 68, 68, 0.22)',
                    color: '#f87171',
                    border: '1px solid rgba(239, 68, 68, 0.55)',
                    borderRadius: 3,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="删除左副视频：移除此格并将布局降维转为上下双分屏（保留右副视频）"
                >
                  <X size={10} />
                </button>
              </div>
            )}
          </div>

          {showGuides && (
            <button
              type="button"
              className="pv-hover-ctrl"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onSwapSplit3LeftRight}
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: 22,
                height: 22,
                padding: 0,
                background: 'rgba(15, 23, 42, 0.9)',
                border: '1px solid rgba(56, 189, 248, 0.55)',
                borderRadius: '50%',
                color: '#7dd3fc',
                cursor: 'pointer',
                zIndex: 38,
                boxShadow: '0 2px 6px rgba(0,0,0,0.6)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="点击一键交换左右两个副屏视频"
            >
              <ArrowLeftRight size={11} />
            </button>
          )}

          {/* 右副视频视窗 */}
          <div
            className="pv-win"
            onPointerDown={(e) => onFramingPointerDown('shortRight', e)}
            onPointerMove={(e) => onFramingPointerMove('shortRight', e)}
            onPointerUp={onFramingPointerUp}
            onWheel={(e) => onFramingWheel('shortRight', e)}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
              if (!isBottomRightDragOver) setIsBottomRightDragOver(true);
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsBottomRightDragOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsBottomRightDragOver(false);
            }}
            onDrop={handleBottomRightDrop}
            style={{
              position: 'relative',
              width: previewW / 2,
              height: isLongTop ? bottomHeight : topHeight,
              overflow: 'hidden',
              cursor: 'grab',
              boxSizing: 'border-box',
            }}
            title="右副屏窗口(540宽)：可拖入视频，拖拽调整取景，滚轮缩放"
          >
            <DropHighlight
              visible={isBottomRightDragOver}
              text="右副屏"
              background="rgba(56, 189, 248, 0.7)"
              borderColor="#38bdf8"
              iconSize={20}
              fontSize={11}
            />

            {shortRightState?.src ? (
              <MediaSlot
                src={shortRightState.src}
                probe={probeMap[shortRightState.src]}
                transform={shortRightState.transform}
                previewScale={previewScale}
                videoRef={videoBottomRightRef}
                muted={muted}
                loop
                isPlaying={isPlaying}
                onProbe={(info) => onUpdateProbeInfo(shortRightState.src, info)}
                onMetadata={onVideoMetadata(shortRightState.src)}
                getStartTime={() => shortRightState.currentTime || 0.001}
                style={enhanceCss ? { filter: enhanceCss } : undefined}
              />
            ) : (
              <div style={{ color: '#64748b', fontSize: 10, display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 4 }}>
                🎬 右副
              </div>
            )}

            {showGuides && (
              <div
                className="pv-hover-ctrl"
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  bottom: 4,
                  right: 4,
                  background: 'rgba(15, 23, 42, 0.88)',
                  border: '1px solid rgba(148, 163, 184, 0.4)',
                  padding: '2px 4px',
                  borderRadius: 5,
                  fontSize: 8.5,
                  fontWeight: 700,
                  color: '#cbd5e1',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2.5,
                  pointerEvents: 'auto',
                  zIndex: 38,
                  boxShadow: '0 2px 6px rgba(0,0,0,0.7)',
                }}
              >
                <span>右副</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey: 'shortLoopRight' });
                  }}
                  style={{
                    height: 16,
                    padding: '0 4px',
                    background: 'rgba(148, 163, 184, 0.22)',
                    color: '#e2e8f0',
                    border: '1px solid rgba(148, 163, 184, 0.45)',
                    borderRadius: 3,
                    fontSize: 8,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 1.5,
                  }}
                  title="只随机换「右副屏」这一个视频"
                >
                  <Shuffle size={8.5} />
                  <span>换</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onExcludeSubVideo({ rowId: activeRow.id, slotKey: 'shortLoopRight' });
                  }}
                  style={{
                    height: 16,
                    padding: '0 4px',
                    background: 'rgba(239, 68, 68, 0.25)',
                    color: '#fca5a5',
                    border: '1px solid rgba(248, 113, 113, 0.65)',
                    borderRadius: 3,
                    fontSize: 8,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 1.5,
                  }}
                  title="排除右副屏视频"
                >
                  <Ban size={8.5} />
                  <span>排除</span>
                </button>
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const files = await api.pickFiles({
                      kind: 'video',
                      multiple: false,
                      title: '选择右副屏视频素材',
                    });
                    if (files.length > 0) {
                      onUpdateRow(activeRow.id, { shortLoopRight: files[0] });
                      onProbePaths([files[0]]);
                    }
                  }}
                  style={{
                    width: 16,
                    height: 16,
                    padding: 0,
                    background: 'rgba(148, 163, 184, 0.16)',
                    color: '#cbd5e1',
                    border: '1px solid rgba(148, 163, 184, 0.4)',
                    borderRadius: 3,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="选择本地视频赋给右副屏"
                >
                  <FolderOpen size={8.5} />
                </button>
                {renderCutButtons('cell-right', '右副屏')}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteSplit3SubVideo('right');
                  }}
                  style={{
                    width: 16,
                    height: 16,
                    padding: 0,
                    background: 'rgba(239, 68, 68, 0.22)',
                    color: '#f87171',
                    border: '1px solid rgba(239, 68, 68, 0.55)',
                    borderRadius: 3,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="删除右副视频：移除此格并将布局降维转为上下双分屏（保留左副视频）"
                >
                  <X size={10} />
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          className="pv-win"
          onPointerDown={(e) => onFramingPointerDown(!isLongTop ? 'long' : 'short', e)}
          onPointerMove={(e) => onFramingPointerMove(!isLongTop ? 'long' : 'short', e)}
          onPointerUp={onFramingPointerUp}
          onWheel={(e) => onFramingWheel(!isLongTop ? 'long' : 'short', e)}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            if (!isBottomDragOver) setIsBottomDragOver(true);
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsBottomDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsBottomDragOver(false);
          }}
          onDrop={handleBottomDrop}
          style={{
            position: 'absolute',
            top: Math.max(0, nominalTopHeight - halfFeatherPx),
            left: 0,
            width: previewW,
            height: previewH - Math.max(0, nominalTopHeight - halfFeatherPx),
            overflow: 'hidden',
            cursor: 'grab',
            zIndex: 1,
          }}
          title="下窗口：可直接拖入视频；上下拖拽调整取景，滚轮缩放"
        >
          <DropHighlight
            visible={isBottomDragOver}
            text="松开立即更换下半部视频"
            subtext={`(${!isLongTop ? '主视频' : '副视频'})`}
            background="rgba(56, 189, 248, 0.55)"
            borderColor="#38bdf8"
            iconSize={24}
            fontSize={12}
          />
          {!isLongTop ? (
            activeRow.longVideo ? (
              <MediaSlot
                src={activeRow.longVideo}
                probe={probeMap[activeRow.longVideo]}
                transform={spec.long.transform}
                previewScale={previewScale}
                videoRef={videoBottomRef}
                muted={muted}
                volume={spec.long.volume ?? 1}
                loop
                isPlaying={isPlaying}
                onProbe={(info) => onUpdateProbeInfo(activeRow.longVideo, info)}
                onMetadata={onVideoMetadata(activeRow.longVideo)}
                getStartTime={(el) => {
                  const ls = getLongVideoState(spec, previewTimeRef.current);
                  return Math.min(ls?.currentTime ?? 0.001, el.duration || 0.001);
                }}
                shouldPlay={() => {
                  const ls = getLongVideoState(spec, previewTimeRef.current);
                  return Boolean(isPlaying && ls && !ls.paused);
                }}
                style={longEnhanceCss ? { filter: longEnhanceCss } : undefined}
              />
            ) : (
              <div style={{ color: '#64748b', fontSize: 11, display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
                待选择下方主视频
              </div>
            )
          ) : (
            renderShortVideoStack(videoBottomRef, '待选择下方副视频')
          )}

          {!isLongTop && showGuides && !stageActive &&
            renderMainQuickBadge('cell-bottom', { bottom: 4, left: 4 })}

          {isLongTop && showGuides && !stageActive && (
            <div
              className="pv-hover-ctrl"
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                bottom: 4,
                left: 4,
                background: 'rgba(15, 23, 42, 0.88)',
                border: '1px solid rgba(148, 163, 184, 0.4)',
                padding: '2px 5px',
                borderRadius: 5,
                fontSize: 8.5,
                fontWeight: 700,
                color: '#cbd5e1',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                pointerEvents: 'auto',
                zIndex: 38,
                boxShadow: '0 2px 6px rgba(0,0,0,0.7)',
              }}
            >
              <span>副屏</span>
              <button
                type="button"
                onClick={toggleSubEnhance}
                style={{
                  height: 16,
                  padding: '0 4px',
                  background: isEnhanceActive ? 'rgba(56, 189, 248, 0.3)' : 'rgba(148, 163, 184, 0.15)',
                  color: isEnhanceActive ? '#38bdf8' : '#94a3b8',
                  border: isEnhanceActive
                    ? '1px solid rgba(56, 189, 248, 0.65)'
                    : '1px solid rgba(148, 163, 184, 0.3)',
                  borderRadius: 3,
                  fontSize: 8,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 1.5,
                }}
              >
                <Sparkles size={8.5} />
                <span>{isEnhanceActive ? '通透' : '原画'}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const curF = activeRow.shortFraming || defaults.shortFraming || {};
                  onUpdateRow(activeRow.id, {
                    shortFraming: { ...curF, focusX: 50, focusY: 50, zoom: curF.zoom ?? 1.0 },
                  });
                }}
                style={{
                  height: 16,
                  padding: '0 4px',
                  background: 'rgba(56, 189, 248, 0.22)',
                  color: '#38bdf8',
                  border: '1px solid rgba(56, 189, 248, 0.5)',
                  borderRadius: 3,
                  fontSize: 8,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 1.5,
                }}
                title="一键将人物居中对准窗口正中央 (FocusX: 50%, FocusY: 50%)"
              >
                <span>🎯 居中</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey: 'shortLoop' });
                }}
                style={{
                  height: 16,
                  padding: '0 4px',
                  background: 'rgba(148, 163, 184, 0.22)',
                  color: '#e2e8f0',
                  border: '1px solid rgba(148, 163, 184, 0.45)',
                  borderRadius: 3,
                  fontSize: 8,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 1.5,
                }}
                title="随机换下方副视频素材"
              >
                <Shuffle size={8.5} />
                <span>换</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onExcludeSubVideo({ rowId: activeRow.id, slotKey: 'shortLoop' });
                }}
                style={{
                  height: 16,
                  padding: '0 4px',
                  background: 'rgba(239, 68, 68, 0.25)',
                  color: '#fca5a5',
                  border: '1px solid rgba(248, 113, 113, 0.65)',
                  borderRadius: 3,
                  fontSize: 8,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 1.5,
                }}
                title="排除此副视频"
              >
                <Ban size={8.5} />
                <span>排除</span>
              </button>
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  const files = await api.pickFiles({
                    kind: 'video',
                    multiple: false,
                    title: '选择副屏视频素材',
                  });
                  if (files.length > 0) {
                    onUpdateRow(activeRow.id, { shortLoop: files[0] });
                    onProbePaths([files[0]]);
                  }
                }}
                style={{
                  width: 16,
                  height: 16,
                  padding: 0,
                  background: 'rgba(148, 163, 184, 0.16)',
                  color: '#cbd5e1',
                  border: '1px solid rgba(148, 163, 184, 0.4)',
                  borderRadius: 3,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title="选择本地视频赋给副屏"
              >
                <FolderOpen size={8.5} />
              </button>
              {renderCutButtons('cell-bottom', '此副屏')}
            </div>
          )}
        </div>
      )}
    </>
  );
};
