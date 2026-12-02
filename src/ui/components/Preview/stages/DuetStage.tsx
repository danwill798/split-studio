import React, { useState } from 'react';
import { Ban, Shuffle } from 'lucide-react';
import { MediaInfo, RenderSpec, Row } from '../../../../shared/types.js';
import { isMediaImage } from '../../../../shared/resolve.js';
import * as api from '../../../api/index.js';
import { DropHighlight } from '../DropHighlight.js';
import { MediaSlot } from '../MediaSlot.js';
import { getLongVideoState, ShortVideoPlaybackState } from '../previewPlayback.js';
import { FramingSlotType } from './GridStage.js';

export interface DuetStageProps {
  spec: RenderSpec;
  activeRow: Row;
  containerRef: React.RefObject<HTMLDivElement | null>;
  previewW: number;
  previewScale: number;
  canvasW: number;
  canvasH: number;
  isSquare: boolean;
  previewLocked: boolean;
  showGuides: boolean;
  muted: boolean;
  isPlaying: boolean;
  longEnhanceCss?: string;
  probeMap: Record<string, MediaInfo>;
  previewTimeRef: React.MutableRefObject<number>;
  shortState: ShortVideoPlaybackState | null;
  videoTopRef: React.RefObject<HTMLVideoElement | null>;
  videoBottomRef: React.RefObject<HTMLVideoElement | null>;
  videoBgRef: React.RefObject<HTMLVideoElement | null>;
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
  onConvertCurrentToGrid: (extraCut?: { leafId: string; dir: 'h' | 'v' }) => void;
  onQuickShuffleSubVideos: (opts: { rowId: string; slotKey: any }) => void;
  onExcludeSubVideo: (opts: { rowId: string; slotKey: any }) => void;
  onFramingPointerDown: (slotType: FramingSlotType, e: React.PointerEvent<HTMLDivElement>) => void;
  onFramingPointerMove: (slotType: FramingSlotType, e: React.PointerEvent<HTMLDivElement>) => void;
  onFramingPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onFramingWheel: (slotType: FramingSlotType, e: React.WheelEvent) => void;
}

export const DuetStage: React.FC<DuetStageProps> = ({
  spec,
  activeRow,
  containerRef,
  previewW,
  previewScale,
  canvasW,
  canvasH,
  isSquare,
  previewLocked,
  showGuides,
  muted,
  isPlaying,
  longEnhanceCss,
  probeMap,
  previewTimeRef,
  shortState,
  videoTopRef,
  videoBottomRef,
  videoBgRef,
  renderShortVideoStack,
  onUpdateRow,
  onProbePaths,
  onUpdateProbeInfo,
  onVideoMetadata,
  onSwapPositions,
  onConvertCurrentToGrid,
  onQuickShuffleSubVideos,
  onExcludeSubVideo,
  onFramingPointerDown,
  onFramingPointerMove,
  onFramingPointerUp,
  onFramingWheel,
}) => {
  const [isLeftDragOver, setIsLeftDragOver] = useState(false);
  const [isRightDragOver, setIsRightDragOver] = useState(false);

  const [isDraggingDuetY, setIsDraggingDuetY] = useState(false);
  const [duetDragStartY, setDuetDragStartY] = useState(0);
  const [duetStartWindowY, setDuetStartWindowY] = useState(360);
  const [duetYHovered, setDuetYHovered] = useState(false);

  const [isDraggingDuetH, setIsDraggingDuetH] = useState(false);
  const [duetDragStartClientY, setDuetDragStartClientY] = useState(0);
  const [duetStartWindowH, setDuetStartWindowH] = useState(1080);
  const [duetHHovered, setDuetHHovered] = useState(false);

  const [isDraggingDuetTop, setIsDraggingDuetTop] = useState(false);
  const [duetTopHovered, setDuetTopHovered] = useState(false);
  const [duetTopStartY, setDuetTopStartY] = useState(360);
  const [duetTopStartH, setDuetTopStartH] = useState(1080);
  const [duetTopStartClientY, setDuetTopStartClientY] = useState(0);

  const [isDraggingDuetSplit, setIsDraggingDuetSplit] = useState(false);
  const [duetSplitHovered, setDuetSplitHovered] = useState(false);

  const duetSwap = Boolean(spec.duet?.swapVideos ?? activeRow.duetSwapVideos);
  const isSolidBg = spec.duet?.bgSource === 'color' || activeRow.duetBgSource === 'color';
  const solidBgColor = spec.duet?.bgColor || activeRow.duetBgColor || '#000000';
  const resolvedBgSide: 'left' | 'right' = isSolidBg
    ? 'left'
    : spec.duet?.bgSource === 'left' || spec.duet?.bgSource === 'right'
    ? spec.duet.bgSource
    : activeRow.duetBgSource === 'sub'
    ? duetSwap
      ? 'left'
      : 'right'
    : activeRow.duetBgSource === 'left'
    ? 'left'
    : activeRow.duetBgSource === 'right'
    ? 'right'
    : duetSwap
    ? 'right'
    : 'left';

  const leftVideoSrc = duetSwap ? shortState?.activeSrc || activeRow.shortLoop : activeRow.longVideo;
  const rightVideoSrc = duetSwap ? activeRow.longVideo : shortState?.activeSrc || activeRow.shortLoop;
  const bgVideoSrc = isSolidBg ? '' : resolvedBgSide === 'left' ? leftVideoSrc : rightVideoSrc;

  const duetWindowY = isSquare ? 0 : activeRow.duetWindowY ?? 360;
  const duetWindowH = isSquare ? canvasH : activeRow.duetWindowH ?? 1080;
  const duetSplitRatio = Math.max(0.1, Math.min(0.9, activeRow.duetSplitX ?? 0.5));
  const duetLeftW = previewW * duetSplitRatio;
  const duetRightW = previewW - duetLeftW;

  const leftSlotType: 'long' | 'short' = duetSwap ? 'short' : 'long';
  const rightSlotType: 'long' | 'short' = duetSwap ? 'long' : 'short';
  const leftRef = duetSwap ? videoBottomRef : videoTopRef;
  const rightRef = duetSwap ? videoTopRef : videoBottomRef;

  const handleDuetYPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewLocked || isSquare) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDraggingDuetY(true);
    setDuetDragStartY(e.clientY);
    setDuetStartWindowY(activeRow.duetWindowY ?? 360);
  };

  const handleDuetYPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingDuetY) return;
    const deltaY = (e.clientY - duetDragStartY) / previewScale;
    const windowH = activeRow.duetWindowH ?? 1080;
    const maxY = Math.max(0, canvasH - windowH);
    const newY = Math.max(0, Math.min(maxY, Math.round((duetStartWindowY + deltaY) / 2) * 2));
    onUpdateRow(activeRow.id, { duetWindowY: newY });
  };

  const handleDuetYPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setIsDraggingDuetY(false);
  };

  // 拉动对播视窗上边线：底边固定不动，自由调整顶边位置与高度
  const handleDuetTopPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewLocked || isSquare) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDraggingDuetTop(true);
    setDuetTopStartClientY(e.clientY);
    setDuetTopStartY(activeRow.duetWindowY ?? 360);
    setDuetTopStartH(activeRow.duetWindowH ?? 1080);
  };

  const handleDuetTopPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingDuetTop) return;
    const deltaY = (e.clientY - duetTopStartClientY) / previewScale;
    const minH = 200;
    const bottom = Math.min(canvasH, duetTopStartY + duetTopStartH);
    const maxTop = Math.max(0, bottom - minH);
    const nextY = Math.max(0, Math.min(maxTop, Math.round((duetTopStartY + deltaY) / 2) * 2));
    const nextH = Math.max(minH, Math.min(canvasH, Math.round((bottom - nextY) / 2) * 2));
    onUpdateRow(activeRow.id, { duetWindowY: nextY, duetWindowH: nextH });
  };

  const handleDuetTopPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setIsDraggingDuetTop(false);
  };

  const handleDuetHPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewLocked || isSquare) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDraggingDuetH(true);
    setDuetDragStartClientY(e.clientY);
    setDuetStartWindowH(activeRow.duetWindowH ?? 1080);
  };

  const handleDuetHPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingDuetH) return;
    const deltaY = (e.clientY - duetDragStartClientY) / previewScale;
    const curY = activeRow.duetWindowY ?? 360;
    const maxH = canvasH - curY;
    const minH = 200;
    const newH = Math.max(minH, Math.min(maxH, Math.round((duetStartWindowH + deltaY) / 2) * 2));
    onUpdateRow(activeRow.id, { duetWindowH: newH });
  };

  const handleDuetHPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setIsDraggingDuetH(false);
  };

  const handleDuetSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewLocked) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDraggingDuetSplit(true);
  };

  const handleDuetSplitPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingDuetSplit || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    let ratio = relX / rect.width;
    ratio = Math.max(0.1, Math.min(0.9, ratio));
    if (Math.abs(ratio - 0.5) < 0.02) {
      ratio = 0.5;
    }
    ratio = Math.round(ratio * 100) / 100;
    onUpdateRow(activeRow.id, { duetSplitX: ratio });
  };

  const handleDuetSplitPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setIsDraggingDuetSplit(false);
  };

  const renderSlotQuickActions = (
    slotKey: 'longVideo' | 'shortLoop',
    leafId: 'cell-left' | 'cell-right',
    roleName: string
  ) => (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey });
        }}
        style={{
          height: 15,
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
        title={`随机换当前${roleName}素材`}
      >
        <Shuffle size={8.5} />
        <span>换</span>
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onExcludeSubVideo({ rowId: activeRow.id, slotKey });
        }}
        style={{
          height: 15,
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
        title={`排除当前${roleName}`}
      >
        <Ban size={8} />
        <span>排除</span>
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onConvertCurrentToGrid({ leafId, dir: 'h' });
        }}
        style={{
          width: 15,
          height: 15,
          padding: 0,
          background: 'rgba(56, 189, 248, 0.18)',
          color: '#38bdf8',
          border: '1px solid rgba(56, 189, 248, 0.45)',
          borderRadius: 3,
          fontSize: 8,
          fontWeight: 800,
          cursor: 'pointer',
        }}
        title={`水平切割${roleName}（保留现有素材并转为自由多格）`}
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
          width: 15,
          height: 15,
          padding: 0,
          background: 'rgba(56, 189, 248, 0.18)',
          color: '#38bdf8',
          border: '1px solid rgba(56, 189, 248, 0.45)',
          borderRadius: 3,
          fontSize: 8,
          fontWeight: 800,
          cursor: 'pointer',
        }}
        title={`垂直切割${roleName}（保留现有素材并转为自由多格）`}
      >
        ┃
      </button>
    </>
  );

  return (
    <>
      {/* 对播全画幅背景层（视频毛玻璃或纯色背景） */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          overflow: 'hidden',
          background: isSolidBg ? solidBgColor : '#0d1117',
          zIndex: 1,
        }}
      >
        {!isSolidBg &&
          (bgVideoSrc ? (
            isMediaImage(bgVideoSrc, probeMap[bgVideoSrc]) ? (
              <img
                src={`/media?path=${encodeURIComponent(bgVideoSrc)}`}
                style={{
                  position: 'absolute',
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  filter: 'blur(16px) brightness(0.85) contrast(1.05)',
                  transform: 'scale(1.18)',
                  pointerEvents: 'none',
                  userSelect: 'none',
                }}
                alt=""
              />
            ) : (
              <video
                ref={videoBgRef}
                src={`/media?path=${encodeURIComponent(bgVideoSrc)}`}
                muted
                playsInline
                loop
                preload="auto"
                onLoadedMetadata={(e) => {
                  onVideoMetadata(bgVideoSrc)(e);
                }}
                onLoadedData={(e) => {
                  const el = e.target as HTMLVideoElement;
                  if (!isPlaying && el.currentTime === 0) el.currentTime = 0.001;
                }}
                style={{
                  position: 'absolute',
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  filter: 'blur(16px) brightness(0.85) contrast(1.05)',
                  transform: 'scale(1.18)',
                  pointerEvents: 'none',
                }}
              />
            )
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                background: 'linear-gradient(180deg, #1e293b 0%, #0f172a 100%)',
              }}
            />
          ))}
      </div>

      {/* 左右对播主视窗 */}
      <div
        className="pv-win"
        style={{
          position: 'absolute',
          top: duetWindowY * previewScale,
          left: 0,
          width: previewW,
          height: duetWindowH * previewScale,
          zIndex: 10,
          boxShadow: isSolidBg ? 'none' : '0 8px 30px rgba(0,0,0,0.6)',
          overflow: 'visible',
        }}
      >
        {/* 顶部视窗垂直位置拖动手柄 */}
        {!isSquare && (
          <div
            className={isDraggingDuetY ? 'pv-hover-ctrl pv-show' : 'pv-hover-ctrl'}
            onPointerDown={handleDuetYPointerDown}
            onPointerMove={handleDuetYPointerMove}
            onPointerUp={handleDuetYPointerUp}
            onMouseEnter={() => setDuetYHovered(true)}
            onMouseLeave={() => setDuetYHovered(false)}
            style={{
              position: 'absolute',
              top: -28,
              left: 0,
              width: previewW,
              height: 22,
              cursor: 'ns-resize',
              zIndex: 40,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              userSelect: 'none',
            }}
            title="上下拖动调整对播视窗垂直位置"
          >
            <div
              style={{
                background: isDraggingDuetY
                  ? '#0284c7'
                  : duetYHovered
                  ? '#0ea5e9'
                  : 'rgba(15, 23, 42, 0.95)',
                border: `1px solid ${isDraggingDuetY ? '#38bdf8' : 'rgba(56, 189, 248, 0.5)'}`,
                borderRadius: 8,
                padding: '2px 8px',
                fontSize: 9.5,
                fontWeight: 700,
                color: '#fff',
                boxShadow: '0 2px 10px rgba(0,0,0,0.6)',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                pointerEvents: 'auto',
              }}
            >
              <span>↕ 视窗 Y: {duetWindowY}px</span>
              <span style={{ color: 'rgba(255,255,255,0.3)' }}>|</span>
              {[
                {
                  label: '居中',
                  title: '垂直居中',
                  onClick: () => {
                    const h = activeRow.duetWindowH ?? (isSquare ? 960 : 1080);
                    onUpdateRow(activeRow.id, {
                      duetWindowY: Math.max(0, Math.round((canvasH - h) / 2)),
                    });
                  },
                },
                {
                  label: '满屏',
                  title: '全高满屏铺满',
                  onClick: () => onUpdateRow(activeRow.id, { duetWindowY: 0, duetWindowH: canvasH }),
                },
                {
                  label: '留顶',
                  title: '下移留出顶部大标题空间',
                  onClick: () =>
                    onUpdateRow(
                      activeRow.id,
                      isSquare
                        ? { duetWindowY: 180, duetWindowH: 880 }
                        : { duetWindowY: 520, duetWindowH: 1100 }
                    ),
                },
                {
                  label: '留底',
                  title: '上移留出底部邀约卡空间',
                  onClick: () =>
                    onUpdateRow(
                      activeRow.id,
                      isSquare
                        ? { duetWindowY: 20, duetWindowH: 880 }
                        : { duetWindowY: 180, duetWindowH: 1100 }
                    ),
                },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={btn.onClick}
                  style={{
                    background: 'rgba(56, 189, 248, 0.25)',
                    border: '1px solid rgba(56, 189, 248, 0.55)',
                    color: '#38bdf8',
                    borderRadius: 3,
                    padding: '1px 5px',
                    fontSize: 8.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                  title={btn.title}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 左右视频视窗包裹容器 */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            display: 'flex',
            overflow: 'hidden',
          }}
        >
          {/* 左侧视频窗口 */}
          <div
            className="pv-win"
            onPointerDown={(e) => onFramingPointerDown(leftSlotType, e)}
            onPointerMove={(e) => onFramingPointerMove(leftSlotType, e)}
            onPointerUp={onFramingPointerUp}
            onWheel={(e) => onFramingWheel(leftSlotType, e)}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
              if (!isLeftDragOver) setIsLeftDragOver(true);
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsLeftDragOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsLeftDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsLeftDragOver(false);
              const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
              if (paths.length === 0) return;
              const firstExt = paths[0].split('.').pop()?.toLowerCase() || '';
              if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(firstExt)) {
                onUpdateRow(activeRow.id, { bgm: paths[0] });
                return;
              }
              if (paths.length >= 2) {
                onUpdateRow(activeRow.id, { longVideo: paths[0], shortLoop: paths[1] });
                onProbePaths([paths[0], paths[1]]);
              } else {
                const targetKey = duetSwap ? 'shortLoop' : 'longVideo';
                onUpdateRow(activeRow.id, { [targetKey]: paths[0] });
                onProbePaths([paths[0]]);
              }
            }}
            style={{
              position: 'relative',
              width: duetLeftW,
              height: '100%',
              overflow: 'hidden',
              cursor: 'grab',
              background: '#000',
              boxSizing: 'border-box',
            }}
            title={`左侧视频窗口(${Math.round(canvasW * duetSplitRatio)}宽)：可拖入视频，拖拽调整取景重心，滚轮缩放`}
          >
            <DropHighlight
              visible={isLeftDragOver}
              text="松开更换左侧视频"
              background="rgba(56, 189, 248, 0.7)"
              borderColor="#38bdf8"
              iconSize={20}
              fontSize={11}
            />

            {duetSwap ? (
              renderShortVideoStack(
                leftRef,
                `待选择左侧视频(${Math.round(canvasW * duetSplitRatio)}宽)`,
                {
                  color: '#64748b',
                  fontSize: 10,
                  display: 'flex',
                  height: '100%',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: 4,
                }
              )
            ) : activeRow.longVideo ? (
              <MediaSlot
                src={activeRow.longVideo}
                probe={probeMap[activeRow.longVideo]}
                transform={spec.long.transform}
                previewScale={previewScale}
                videoRef={leftRef}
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
              <div style={{ color: '#64748b', fontSize: 10, display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 4 }}>
                待选择左侧视频({Math.round(canvasW * duetSplitRatio)}宽)
              </div>
            )}

            {showGuides && (
              <div
                className="pv-hover-ctrl"
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  bottom: 4,
                  left: 4,
                  background: 'rgba(15, 23, 42, 0.85)',
                  border: duetSwap
                    ? '1px solid rgba(148, 163, 184, 0.4)'
                    : '1px solid rgba(56, 189, 248, 0.4)',
                  padding: '1px 5px',
                  borderRadius: 4,
                  fontSize: 8.5,
                  fontWeight: 700,
                  color: duetSwap ? '#cbd5e1' : '#7dd3fc',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  pointerEvents: 'auto',
                  zIndex: 38,
                }}
              >
                <span>
                  左 ({duetSwap ? '副' : '主'}) {Math.round(canvasW * duetSplitRatio)}w
                </span>
                {renderSlotQuickActions(
                  duetSwap ? 'shortLoop' : 'longVideo',
                  'cell-left',
                  duetSwap ? '左副视频' : '左主视频'
                )}
              </div>
            )}
          </div>

          {/* 左右分界线拖动手柄 */}
          <div
            className="pv-win"
            onPointerDown={handleDuetSplitPointerDown}
            onPointerMove={handleDuetSplitPointerMove}
            onPointerUp={handleDuetSplitPointerUp}
            onMouseEnter={() => setDuetSplitHovered(true)}
            onMouseLeave={() => setDuetSplitHovered(false)}
            onDoubleClick={() => onUpdateRow(activeRow.id, { duetSplitX: 0.5 })}
            style={{
              position: 'absolute',
              top: 0,
              left: duetLeftW - 8,
              width: 16,
              height: '100%',
              cursor: 'ew-resize',
              zIndex: 42,
              display: showGuides ? 'flex' : 'none',
              alignItems: 'center',
              justifyContent: 'center',
              userSelect: 'none',
            }}
            title="左右拖动调整两视频分割比例，双击50%均分"
          >
            <div
              style={{
                width: isDraggingDuetSplit ? 3 : duetSplitHovered ? 2.5 : 2,
                height: '100%',
                background: isDraggingDuetSplit
                  ? '#38bdf8'
                  : duetSplitHovered
                  ? '#7dd3fc'
                  : 'rgba(56, 189, 248, 0.85)',
                boxShadow: isDraggingDuetSplit
                  ? '0 0 8px #38bdf8'
                  : '0 0 3px rgba(0,0,0,0.9), 0 0 5px rgba(56, 189, 248, 0.45)',
                transition: 'background 0.15s ease',
              }}
            />
            <div
              className={isDraggingDuetSplit ? 'pv-hover-ctrl pv-show' : 'pv-hover-ctrl'}
              style={{
                position: 'absolute',
                top: '50%',
                transform: 'translateY(-50%)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {(isDraggingDuetSplit || duetSplitHovered || Math.abs(duetSplitRatio - 0.5) > 0.01) && (
                <div
                  style={{
                    background: isDraggingDuetSplit ? '#0284c7' : 'rgba(15, 23, 42, 0.92)',
                    border: `1px solid ${isDraggingDuetSplit ? '#38bdf8' : 'rgba(255,255,255,0.3)'}`,
                    borderRadius: 8,
                    padding: '1px 5px',
                    fontSize: 8.5,
                    fontWeight: 700,
                    color: '#fff',
                    pointerEvents: 'none',
                    whiteSpace: 'nowrap',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.6)',
                  }}
                >
                  {Math.round(duetSplitRatio * 100)}% : {100 - Math.round(duetSplitRatio * 100)}%
                </div>
              )}
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={onSwapPositions}
                style={{
                  background: duetSwap ? '#0284c7' : 'rgba(15, 23, 42, 0.92)',
                  border: `1px solid ${duetSwap ? '#38bdf8' : 'rgba(56, 189, 248, 0.65)'}`,
                  borderRadius: 10,
                  padding: '2px 6px',
                  fontSize: 9,
                  fontWeight: 700,
                  color: duetSwap ? '#fff' : '#38bdf8',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.65)',
                  lineHeight: 1.2,
                }}
                title="点击一键交换左右两侧视频位置"
              >
                ⇄ 互换
              </button>
            </div>
          </div>

          {/* 右侧视频窗口 */}
          <div
            className="pv-win"
            onPointerDown={(e) => onFramingPointerDown(rightSlotType, e)}
            onPointerMove={(e) => onFramingPointerMove(rightSlotType, e)}
            onPointerUp={onFramingPointerUp}
            onWheel={(e) => onFramingWheel(rightSlotType, e)}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
              if (!isRightDragOver) setIsRightDragOver(true);
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsRightDragOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsRightDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsRightDragOver(false);
              const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
              if (paths.length === 0) return;
              const firstExt = paths[0].split('.').pop()?.toLowerCase() || '';
              if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(firstExt)) {
                onUpdateRow(activeRow.id, { bgm: paths[0] });
                return;
              }
              const targetKey = duetSwap ? 'longVideo' : 'shortLoop';
              onUpdateRow(activeRow.id, { [targetKey]: paths[0] });
              onProbePaths([paths[0]]);
            }}
            style={{
              position: 'relative',
              width: duetRightW,
              height: '100%',
              overflow: 'hidden',
              cursor: 'grab',
              background: '#000',
              boxSizing: 'border-box',
            }}
            title={`右侧视频窗口(${canvasW - Math.round(canvasW * duetSplitRatio)}宽)：可拖入视频，拖拽调整取景重心，滚轮缩放`}
          >
            <DropHighlight
              visible={isRightDragOver}
              text="松开更换右侧视频"
              background="rgba(56, 189, 248, 0.7)"
              borderColor="#bae6fd"
              iconSize={20}
              fontSize={11}
            />

            {duetSwap ? (
              activeRow.longVideo ? (
                <MediaSlot
                  src={activeRow.longVideo}
                  probe={probeMap[activeRow.longVideo]}
                  transform={spec.long.transform}
                  previewScale={previewScale}
                  videoRef={rightRef}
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
                <div style={{ color: '#64748b', fontSize: 10, display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 4 }}>
                  待选择右侧视频({canvasW - Math.round(canvasW * duetSplitRatio)}宽)
                </div>
              )
            ) : (
              renderShortVideoStack(
                rightRef,
                `待选择右侧视频(${canvasW - Math.round(canvasW * duetSplitRatio)}宽)`,
                {
                  color: '#64748b',
                  fontSize: 10,
                  display: 'flex',
                  height: '100%',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: 4,
                }
              )
            )}

            {showGuides && (
              <div
                className="pv-hover-ctrl"
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  bottom: 4,
                  right: 4,
                  background: 'rgba(15, 23, 42, 0.85)',
                  border: !duetSwap
                    ? '1px solid rgba(148, 163, 184, 0.4)'
                    : '1px solid rgba(56, 189, 248, 0.4)',
                  padding: '1px 5px',
                  borderRadius: 4,
                  fontSize: 8.5,
                  fontWeight: 700,
                  color: !duetSwap ? '#cbd5e1' : '#7dd3fc',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  pointerEvents: 'auto',
                  zIndex: 38,
                }}
              >
                <span>
                  右 ({duetSwap ? '主' : '副'}) {canvasW - Math.round(canvasW * duetSplitRatio)}w
                </span>
                {renderSlotQuickActions(
                  duetSwap ? 'longVideo' : 'shortLoop',
                  'cell-right',
                  duetSwap ? '右主视频' : '右副视频'
                )}
              </div>
            )}
          </div>
        </div>

      </div>

      {/* 对播视窗上下边线自由拖拽条（位于顶层 zIndex: 49，不被覆层选框遮挡） */}
      {showGuides && !isSquare && (
        <>
          <div
            onPointerDown={handleDuetTopPointerDown}
            onPointerMove={handleDuetTopPointerMove}
            onPointerUp={handleDuetTopPointerUp}
            onMouseEnter={() => setDuetTopHovered(true)}
            onMouseLeave={() => setDuetTopHovered(false)}
            style={{
              position: 'absolute',
              left: 0,
              top: duetWindowY * previewScale - 6,
              width: previewW,
              height: 12,
              cursor: 'ns-resize',
              zIndex: isDraggingDuetTop ? 56 : 49,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              userSelect: 'none',
            }}
            title={`上下拖动调整对播视窗顶边（当前 Y=${duetWindowY}px，底边固定不动）`}
          >
            <div
              style={{
                width: '100%',
                height: isDraggingDuetTop || duetTopHovered ? 3 : 2,
                background: isDraggingDuetTop
                  ? '#38bdf8'
                  : duetTopHovered
                  ? '#7dd3fc'
                  : 'rgba(56, 189, 248, 0.72)',
                boxShadow:
                  isDraggingDuetTop || duetTopHovered
                    ? '0 0 8px #38bdf8, 0 0 3px rgba(0,0,0,0.95)'
                    : '0 0 3px rgba(0,0,0,0.85)',
                pointerEvents: 'none',
              }}
            />
            {(isDraggingDuetTop || duetTopHovered) && (
              <div
                style={{
                  position: 'absolute',
                  top: 10,
                  background: isDraggingDuetTop ? '#0284c7' : 'rgba(15, 23, 42, 0.92)',
                  border: '1px solid #38bdf8',
                  borderRadius: 6,
                  padding: '1px 7px',
                  fontSize: 8.5,
                  fontWeight: 700,
                  color: '#fff',
                  whiteSpace: 'nowrap',
                  pointerEvents: 'none',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.75)',
                }}
              >
                {isDraggingDuetTop
                  ? `顶边 Y: ${duetWindowY}px · 高 ${duetWindowH}px`
                  : `↕ 上下拖动顶边 (Y: ${duetWindowY}px)`}
              </div>
            )}
          </div>

          <div
            onPointerDown={handleDuetHPointerDown}
            onPointerMove={handleDuetHPointerMove}
            onPointerUp={handleDuetHPointerUp}
            onMouseEnter={() => setDuetHHovered(true)}
            onMouseLeave={() => setDuetHHovered(false)}
            onDoubleClick={() =>
              onUpdateRow(activeRow.id, { duetWindowH: 1080, duetWindowY: isSquare ? 0 : 360 })
            }
            style={{
              position: 'absolute',
              left: 0,
              top: (duetWindowY + duetWindowH) * previewScale - 6,
              width: previewW,
              height: 12,
              cursor: 'ns-resize',
              zIndex: isDraggingDuetH ? 56 : 49,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              userSelect: 'none',
            }}
            title="上下拖动调整对播视窗底边与高度 H，双击恢复 1080px 标准高度"
          >
            <div
              style={{
                width: '100%',
                height: isDraggingDuetH || duetHHovered ? 3 : 2,
                background: isDraggingDuetH
                  ? '#38bdf8'
                  : duetHHovered
                  ? '#7dd3fc'
                  : 'rgba(56, 189, 248, 0.72)',
                boxShadow:
                  isDraggingDuetH || duetHHovered
                    ? '0 0 8px #38bdf8, 0 0 3px rgba(0,0,0,0.95)'
                    : '0 0 3px rgba(0,0,0,0.85)',
                pointerEvents: 'none',
              }}
            />
            {(isDraggingDuetH || duetHHovered) && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 10,
                  background: isDraggingDuetH ? '#0284c7' : 'rgba(15, 23, 42, 0.92)',
                  border: '1px solid #38bdf8',
                  borderRadius: 6,
                  padding: '1px 7px',
                  fontSize: 8.5,
                  fontWeight: 700,
                  color: '#fff',
                  whiteSpace: 'nowrap',
                  pointerEvents: 'none',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.75)',
                }}
              >
                {isDraggingDuetH
                  ? `底边 ${duetWindowY + duetWindowH}px · 高 ${duetWindowH}px`
                  : `↕ 拖动底边 (高 ${duetWindowH}px · 双击恢复1080)`}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
};
