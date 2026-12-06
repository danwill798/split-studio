import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, ArrowUpDown, Ban, FolderOpen, MoreHorizontal, ScanFace, Shuffle, Trash2 } from 'lucide-react';
import {
  GridNode,
  GridSlotRole,
  MediaInfo,
  RenderSpec,
  Row,
} from '../../../../shared/types.js';
import {
  removeGridLeaf,
  removeGridSplit,
  splitGridLeaf,
  swapGridSplitChildren,
  updateGridLeafRole,
  updateGridSplitRatio,
} from '../../../../shared/layout.js';
import { isMediaImage } from '../../../../shared/resolve.js';
import { runRowFaceFraming, useFaceFramingBusy } from '../../../ai/faceFramingRunner.js';
import * as api from '../../../api/index.js';
import { DropHighlight } from '../DropHighlight.js';
import { MediaSlot } from '../MediaSlot.js';
import {
  getLongVideoState,
  ShortRightPlaybackState,
} from '../previewPlayback.js';

export type FramingSlotType = 'long' | 'short' | 'shortRight' | 'short3' | 'short4' | 'short5';

export function roleToRowField(
  role: GridSlotRole
): 'longVideo' | 'shortLoop' | 'shortLoopRight' | 'shortLoop3' | 'shortLoop4' | 'shortLoop5' {
  if (role === 'long') return 'longVideo';
  if (role === 'short1') return 'shortLoop';
  if (role === 'short2') return 'shortLoopRight';
  if (role === 'short3') return 'shortLoop3';
  if (role === 'short4') return 'shortLoop4';
  return 'shortLoop5';
}

export function roleToSlotType(role: GridSlotRole): FramingSlotType {
  if (role === 'long') return 'long';
  if (role === 'short1') return 'short';
  if (role === 'short2') return 'shortRight';
  if (role === 'short3') return 'short3';
  if (role === 'short4') return 'short4';
  return 'short5';
}

export function roleToLabel(role: GridSlotRole): string {
  if (role === 'long') return '主视频';
  if (role === 'short1') return '副1';
  if (role === 'short2') return '副2';
  if (role === 'short3') return '副3';
  if (role === 'short4') return '副4';
  return '副5';
}

function cycleRole(role: GridSlotRole): GridSlotRole {
  const order: GridSlotRole[] = ['long', 'short1', 'short2', 'short3', 'short4', 'short5'];
  const idx = order.indexOf(role);
  return order[(idx + 1) % order.length];
}

export interface GridStageProps {
  spec: RenderSpec;
  activeRow: Row;
  effectiveGridTree: GridNode;
  containerRef: React.RefObject<HTMLDivElement | null>;
  previewScale: number;
  previewLocked: boolean;
  showGuides: boolean;
  muted: boolean;
  isPlaying: boolean;
  longEnhanceCss?: string;
  enhanceCss?: string;
  probeMap: Record<string, MediaInfo>;
  previewTimeRef: React.MutableRefObject<number>;
  shortRightState: ShortRightPlaybackState | null;
  videoTopRef: React.RefObject<HTMLVideoElement | null>;
  videoBottomRef: React.RefObject<HTMLVideoElement | null>;
  videoBottomRightRef: React.RefObject<HTMLVideoElement | null>;
  extraShortVideoRefs: React.MutableRefObject<Record<string, HTMLVideoElement | null>>;
  renderLongVideoStack: (
    longVidRef: React.RefObject<HTMLVideoElement | null>,
    placeholderText?: string,
    placeholderStyle?: React.CSSProperties
  ) => React.ReactNode;
  renderShortVideoStack: (
    shortVidRef: React.RefObject<HTMLVideoElement | null>,
    placeholderText: string,
    placeholderStyle?: React.CSSProperties
  ) => React.ReactNode;
  onUpdateRow: (rowId: string, patch: Partial<Row>) => void;
  onProbePaths: (paths: string[]) => void;
  onUpdateProbeInfo: (path: string, info: Partial<MediaInfo>) => void;
  onVideoMetadata: (path?: string | null) => (e: React.SyntheticEvent<HTMLVideoElement>) => void;
  onUpdateEffectiveGridTree: (nextTree: GridNode) => void;
  onQuickShuffleSubVideos: (opts: { rowId: string; slotKey: any }) => void;
  onExcludeSubVideo: (opts: { rowId: string; slotKey: any }) => void;
  onStageDrop: (e: React.DragEvent<HTMLDivElement>) => void;
  onFramingPointerDown: (slotType: FramingSlotType, e: React.PointerEvent<HTMLDivElement>) => void;
  onFramingPointerMove: (slotType: FramingSlotType, e: React.PointerEvent<HTMLDivElement>) => void;
  onFramingPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onFramingWheel: (slotType: FramingSlotType, e: React.WheelEvent) => void;
  /** 视窗模式下主视频毛玻璃背景（与播放控制器同步） */
  videoBgRef?: React.RefObject<HTMLVideoElement | null>;
}

export const GridStage: React.FC<GridStageProps> = ({
  spec,
  activeRow,
  effectiveGridTree,
  containerRef,
  previewScale,
  previewLocked,
  showGuides,
  muted,
  isPlaying,
  longEnhanceCss,
  enhanceCss,
  probeMap,
  previewTimeRef,
  shortRightState,
  videoTopRef,
  videoBottomRef,
  videoBottomRightRef,
  extraShortVideoRefs,
  renderLongVideoStack,
  renderShortVideoStack,
  onUpdateRow,
  onProbePaths,
  onUpdateProbeInfo,
  onVideoMetadata,
  onUpdateEffectiveGridTree,
  onQuickShuffleSubVideos,
  onExcludeSubVideo,
  onStageDrop,
  onFramingPointerDown,
  onFramingPointerMove,
  onFramingPointerUp,
  onFramingWheel,
  videoBgRef,
}) => {
  const [draggingGridLineId, setDraggingGridLineId] = useState<string | null>(null);
  const [hoveredGridLineId, setHoveredGridLineId] = useState<string | null>(null);
  const [selectedGridCellId, setSelectedGridCellId] = useState<string | null>(null);
  const [hoveredGridCellId, setHoveredGridCellId] = useState<string | null>(null);
  const [dragOverGridCellId, setDragOverGridCellId] = useState<string | null>(null);
  const [openCellMenuId, setOpenCellMenuId] = useState<string | null>(null);
  const [draggingCellFraming, setDraggingCellFraming] = useState(false);
  const [gridWinDrag, setGridWinDrag] = useState<{
    mode: 'top' | 'bottom' | 'move';
    startClientY: number;
    startY: number;
    startH: number;
  } | null>(null);
  const [hoveredWinEdge, setHoveredWinEdge] = useState<'top' | 'bottom' | 'move' | null>(null);
  const faceBusy = useFaceFramingBusy();

  useEffect(() => {
    if (!openCellMenuId) return;
    const onDown = () => setOpenCellMenuId(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenCellMenuId(null);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openCellMenuId]);

  const gridWin = spec.gridWindow || null;
  const canvasH = spec.height || 1920;
  const minWinH = 200;
  const maxWinH = Math.max(minWinH, canvasH - 2);

  const handleGridWinPointerDown = (
    mode: 'top' | 'bottom' | 'move',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (previewLocked) return;
    if (mode === 'move' && !gridWin) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setGridWinDrag({
      mode,
      startClientY: e.clientY,
      startY: gridWin ? gridWin.y : 0,
      startH: gridWin ? gridWin.h : canvasH,
    });
  };

  const handleGridWinPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!gridWinDrag) return;
    const deltaY = (e.clientY - gridWinDrag.startClientY) / previewScale;
    const snapEven = (v: number) => Math.round(v / 2) * 2;

    if (gridWinDrag.mode === 'move') {
      const h = Math.min(maxWinH, Math.max(minWinH, gridWinDrag.startH));
      const maxY = Math.max(0, canvasH - h);
      const nextY = Math.max(0, Math.min(maxY, snapEven(gridWinDrag.startY + deltaY)));
      onUpdateRow(activeRow.id, { gridWindowY: nextY, gridWindowH: h });
    } else if (gridWinDrag.mode === 'top') {
      // 拉动上边线：底边固定不动，自由调整顶边位置与视窗高度（拉回顶边时恢复全幅）
      const bottom = Math.min(canvasH, gridWinDrag.startY + gridWinDrag.startH);
      const maxTop = Math.max(0, bottom - minWinH);
      const nextY = Math.max(0, Math.min(maxTop, snapEven(gridWinDrag.startY + deltaY)));
      const nextH = snapEven(bottom - nextY);
      if (nextY <= 4 && nextH >= canvasH - 4) {
        onUpdateRow(activeRow.id, { gridWindowY: null, gridWindowH: null });
      } else {
        onUpdateRow(activeRow.id, {
          gridWindowY: nextY,
          gridWindowH: Math.min(maxWinH, Math.max(minWinH, nextH)),
        });
      }
    } else {
      // 拉动下边线：顶边固定不动，自由调整视窗高度与底边位置（拉回底边时恢复全幅）
      const maxH = Math.max(minWinH, canvasH - gridWinDrag.startY);
      const nextH = Math.max(minWinH, Math.min(maxH, snapEven(gridWinDrag.startH + deltaY)));
      if (gridWinDrag.startY <= 4 && nextH >= canvasH - 4) {
        onUpdateRow(activeRow.id, { gridWindowY: null, gridWindowH: null });
      } else {
        onUpdateRow(activeRow.id, {
          gridWindowY: gridWinDrag.startY,
          gridWindowH: Math.min(maxWinH, nextH),
        });
      }
    }
  };

  const handleGridWinPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setGridWinDrag(null);
  };

  const handleGridLinePointerDown = (lineId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (previewLocked) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDraggingGridLineId(lineId);
  };

  const handleGridLinePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingGridLineId || !spec.gridSplitLines || !containerRef.current) return;
    const line = spec.gridSplitLines.find((l) => l.splitId === draggingGridLineId);
    if (!line) return;
    const rect = containerRef.current.getBoundingClientRect();
    const canvasX = (e.clientX - rect.left) / previewScale;
    const canvasY = (e.clientY - rect.top) / previewScale;
    let ratio =
      line.dir === 'h'
        ? (canvasY - line.bounds.y) / Math.max(1, line.bounds.h)
        : (canvasX - line.bounds.x) / Math.max(1, line.bounds.w);
    ratio = Math.max(0.1, Math.min(0.9, ratio));
    if (Math.abs(ratio - 0.5) < 0.02) ratio = 0.5;
    ratio = Math.round(ratio * 100) / 100;
    onUpdateEffectiveGridTree(updateGridSplitRatio(effectiveGridTree, draggingGridLineId, ratio));
  };

  const handleGridLinePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setDraggingGridLineId(null);
  };

  const gridCanvasW = Math.max(1, ...(spec.gridCells || []).map((c) => c.slot.x + c.slot.w));
  const bgLongSrc = gridWin && gridWin.bgSource === 'long' ? activeRow.longVideo : '';

  return (
    <>
      {gridWin && (
        // 视窗模式背景层：与对播一致（主视频毛玻璃 / 纯色），格子只铺在视窗区域
        <div
          style={{
            position: 'absolute',
            inset: 0,
            overflow: 'hidden',
            background: gridWin.bgSource === 'color' ? gridWin.bgColor : '#0d1117',
            zIndex: 1,
            pointerEvents: 'none',
          }}
        >
          {bgLongSrc &&
            (isMediaImage(bgLongSrc, probeMap[bgLongSrc]) ? (
              <img
                src={`/media?path=${encodeURIComponent(bgLongSrc)}`}
                style={{
                  position: 'absolute',
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  filter: 'blur(16px) brightness(0.85) contrast(1.05)',
                  transform: 'scale(1.18)',
                  userSelect: 'none',
                }}
                alt=""
              />
            ) : (
              <video
                ref={videoBgRef}
                src={`/media?path=${encodeURIComponent(bgLongSrc)}`}
                muted
                playsInline
                loop
                preload="auto"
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
                }}
              />
            ))}
        </div>
      )}
      {!gridWin && showGuides && !previewLocked && (
        <>
          {/* 全幅状态下悬停画布顶边即可向下拉出顶部留白 */}
          <div
            onPointerDown={(e) => handleGridWinPointerDown('top', e)}
            onPointerMove={handleGridWinPointerMove}
            onPointerUp={handleGridWinPointerUp}
            onMouseEnter={() => setHoveredWinEdge('top')}
            onMouseLeave={() => setHoveredWinEdge((cur) => (cur === 'top' ? null : cur))}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: '100%',
              height: 10,
              cursor: 'ns-resize',
              zIndex: gridWinDrag?.mode === 'top' ? 58 : 54,
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'center',
              userSelect: 'none',
            }}
            title="向下拖动开启视窗顶部留白"
          >
            {(hoveredWinEdge === 'top' || gridWinDrag?.mode === 'top') && (
              <div
                style={{
                  width: '100%',
                  height: 3,
                  background: '#38bdf8',
                  boxShadow: '0 0 8px #38bdf8',
                  position: 'relative',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: 6,
                    transform: 'translateX(-50%)',
                    padding: '1px 7px',
                    borderRadius: 999,
                    background: 'rgba(15, 23, 42, 0.9)',
                    border: '1px solid rgba(56, 189, 248, 0.65)',
                    color: '#bae6fd',
                    fontSize: 9.5,
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none',
                  }}
                >
                  ▼ 向下拖动拉出顶部留白
                </span>
              </div>
            )}
          </div>
          {/* 全幅状态下悬停画布底边即可向上拉出底部留白 */}
          <div
            onPointerDown={(e) => handleGridWinPointerDown('bottom', e)}
            onPointerMove={handleGridWinPointerMove}
            onPointerUp={handleGridWinPointerUp}
            onMouseEnter={() => setHoveredWinEdge('bottom')}
            onMouseLeave={() => setHoveredWinEdge((cur) => (cur === 'bottom' ? null : cur))}
            style={{
              position: 'absolute',
              left: 0,
              bottom: 0,
              width: '100%',
              height: 10,
              cursor: 'ns-resize',
              zIndex: gridWinDrag?.mode === 'bottom' ? 58 : 54,
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
              userSelect: 'none',
            }}
            title="向上拖动开启视窗底部留白"
          >
            {(hoveredWinEdge === 'bottom' || gridWinDrag?.mode === 'bottom') && (
              <div
                style={{
                  width: '100%',
                  height: 3,
                  background: '#38bdf8',
                  boxShadow: '0 0 8px #38bdf8',
                  position: 'relative',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    left: '50%',
                    bottom: 6,
                    transform: 'translateX(-50%)',
                    padding: '1px 7px',
                    borderRadius: 999,
                    background: 'rgba(15, 23, 42, 0.9)',
                    border: '1px solid rgba(56, 189, 248, 0.65)',
                    color: '#bae6fd',
                    fontSize: 9.5,
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none',
                  }}
                >
                  ▲ 向上拖动拉出底部留白
                </span>
              </div>
            )}
          </div>
        </>
      )}
      {gridWin && showGuides && (
        <>
          {/* 视窗上边线：直接上下拖动独立调整顶边位置（底边保持不动） */}
          <div
            onPointerDown={(e) => handleGridWinPointerDown('top', e)}
            onPointerMove={handleGridWinPointerMove}
            onPointerUp={handleGridWinPointerUp}
            onMouseEnter={() => setHoveredWinEdge('top')}
            onMouseLeave={() => setHoveredWinEdge((cur) => (cur === 'top' ? null : cur))}
            style={{
              position: 'absolute',
              left: 0,
              top: gridWin.y * previewScale - 6,
              width: '100%',
              height: 12,
              cursor: 'ns-resize',
              zIndex: gridWinDrag?.mode === 'top' ? 58 : 54,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              userSelect: 'none',
            }}
            title={`上下拖动调整视窗顶边（当前 Y=${gridWin.y}px，底边固定不动）`}
          >
            <div
              style={{
                width: '100%',
                height: gridWinDrag?.mode === 'top' || hoveredWinEdge === 'top' ? 3 : 2,
                background:
                  gridWinDrag?.mode === 'top'
                    ? '#38bdf8'
                    : hoveredWinEdge === 'top'
                    ? '#7dd3fc'
                    : 'rgba(56, 189, 248, 0.85)',
                boxShadow:
                  gridWinDrag?.mode === 'top' || hoveredWinEdge === 'top'
                    ? '0 0 8px #38bdf8, 0 0 3px rgba(0,0,0,0.95)'
                    : '0 0 3px rgba(0,0,0,0.9)',
                pointerEvents: 'none',
              }}
            />
            {(gridWinDrag?.mode === 'top' || hoveredWinEdge === 'top') && (
              <div
                style={{
                  position: 'absolute',
                  top: 10,
                  background: gridWinDrag?.mode === 'top' ? '#0284c7' : 'rgba(15, 23, 42, 0.92)',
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
                {gridWinDrag?.mode === 'top'
                  ? `顶边 Y: ${gridWin.y}px · 高 ${gridWin.h}px`
                  : `↕ 上下拖动顶边 (Y: ${gridWin.y}px)`}
              </div>
            )}
          </div>

          {/* 视窗整体平移 & 快捷定位胶囊（按住条本身整体上下挪动视窗，高度不变） */}
          <div
            onPointerDown={(e) => handleGridWinPointerDown('move', e)}
            onPointerMove={handleGridWinPointerMove}
            onPointerUp={handleGridWinPointerUp}
            onMouseEnter={() => setHoveredWinEdge('move')}
            onMouseLeave={() => setHoveredWinEdge((cur) => (cur === 'move' ? null : cur))}
            style={{
              position: 'absolute',
              left: '50%',
              transform: 'translateX(-50%)',
              top:
                gridWin.y * previewScale >= 28
                  ? gridWin.y * previewScale - 24
                  : gridWin.y * previewScale + 8,
              zIndex: gridWinDrag?.mode === 'move' ? 58 : 55,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              padding: '2px 6px',
              borderRadius: 7,
              background:
                gridWinDrag?.mode === 'move'
                  ? '#0284c7'
                  : hoveredWinEdge === 'move'
                  ? 'rgba(14, 165, 233, 0.92)'
                  : 'rgba(15, 23, 42, 0.9)',
              border: `1px solid ${
                gridWinDrag?.mode === 'move' || hoveredWinEdge === 'move'
                  ? '#7dd3fc'
                  : 'rgba(56, 189, 248, 0.5)'
              }`,
              boxShadow: '0 2px 10px rgba(0,0,0,0.7)',
              fontSize: 8.5,
              fontWeight: 700,
              color: '#e0f2fe',
              whiteSpace: 'nowrap',
              cursor: 'ns-resize',
              userSelect: 'none',
              pointerEvents: 'auto',
            }}
            title="按住此处上下拖动整体平移视窗位置；拖动上下蓝线可单独调整顶边/底边"
          >
            <span>↕ 视窗 Y:{gridWin.y}</span>
            <span style={{ opacity: 0.35 }}>|</span>
            {[
              {
                label: '居中',
                title: '视窗垂直居中',
                onClick: () =>
                  onUpdateRow(activeRow.id, {
                    gridWindowY: Math.max(0, Math.round((canvasH - gridWin.h) / 2 / 2) * 2),
                    gridWindowH: gridWin.h,
                  }),
              },
              {
                label: '留顶',
                title: '下移视窗，为上方大标题留出充足空间',
                onClick: () => {
                  const h = Math.min(maxWinH, canvasH <= 1400 ? 880 : 1080);
                  const y = Math.min(Math.max(0, canvasH - h), canvasH <= 1400 ? 220 : 520);
                  onUpdateRow(activeRow.id, { gridWindowY: y, gridWindowH: h });
                },
              },
              {
                label: '留底',
                title: '上移视窗，为底部邀约卡留出空间',
                onClick: () => {
                  const h = Math.min(maxWinH, canvasH <= 1400 ? 880 : 1080);
                  const y = Math.min(Math.max(0, canvasH - h), canvasH <= 1400 ? 40 : 180);
                  onUpdateRow(activeRow.id, { gridWindowY: y, gridWindowH: h });
                },
              },
              {
                label: '铺满',
                title: '取消视窗模式，让多格铺满整张画布',
                onClick: () =>
                  onUpdateRow(activeRow.id, { gridWindowY: null, gridWindowH: null }),
              },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  btn.onClick();
                }}
                style={{
                  padding: '0 4px',
                  height: 15,
                  fontSize: 8.5,
                  fontWeight: 700,
                  background: 'rgba(56, 189, 248, 0.22)',
                  border: '1px solid rgba(56, 189, 248, 0.5)',
                  borderRadius: 3,
                  color: '#bae6fd',
                  cursor: 'pointer',
                }}
                title={btn.title}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* 视窗下边线：直接上下拖动独立调整底边位置与视窗高度（顶边保持不动） */}
          <div
            onPointerDown={(e) => handleGridWinPointerDown('bottom', e)}
            onPointerMove={handleGridWinPointerMove}
            onPointerUp={handleGridWinPointerUp}
            onMouseEnter={() => setHoveredWinEdge('bottom')}
            onMouseLeave={() => setHoveredWinEdge((cur) => (cur === 'bottom' ? null : cur))}
            onDoubleClick={(e) => {
              e.stopPropagation();
              const stdH = Math.min(maxWinH, 1080);
              const nextY = Math.min(gridWin.y, Math.max(0, canvasH - stdH));
              onUpdateRow(activeRow.id, { gridWindowY: nextY, gridWindowH: stdH });
            }}
            style={{
              position: 'absolute',
              left: 0,
              top: (gridWin.y + gridWin.h) * previewScale - 6,
              width: '100%',
              height: 12,
              cursor: 'ns-resize',
              zIndex: gridWinDrag?.mode === 'bottom' ? 58 : 54,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              userSelect: 'none',
            }}
            title={`上下拖动调整视窗底边与高度（当前高 ${gridWin.h}px，双击恢复 1080px）`}
          >
            <div
              style={{
                width: '100%',
                height: gridWinDrag?.mode === 'bottom' || hoveredWinEdge === 'bottom' ? 3 : 2,
                background:
                  gridWinDrag?.mode === 'bottom'
                    ? '#38bdf8'
                    : hoveredWinEdge === 'bottom'
                    ? '#7dd3fc'
                    : 'rgba(56, 189, 248, 0.85)',
                boxShadow:
                  gridWinDrag?.mode === 'bottom' || hoveredWinEdge === 'bottom'
                    ? '0 0 8px #38bdf8, 0 0 3px rgba(0,0,0,0.95)'
                    : '0 0 3px rgba(0,0,0,0.9)',
                pointerEvents: 'none',
              }}
            />
            {(gridWinDrag?.mode === 'bottom' || hoveredWinEdge === 'bottom') && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 10,
                  background: gridWinDrag?.mode === 'bottom' ? '#0284c7' : 'rgba(15, 23, 42, 0.92)',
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
                {gridWinDrag?.mode === 'bottom'
                  ? `底边 ${gridWin.y + gridWin.h}px · 高 ${gridWin.h}px`
                  : `↕ 拖动底边 (高 ${gridWin.h}px · 双击恢复1080)`}
              </div>
            )}
          </div>
        </>
      )}
      {(spec.gridCells || []).map((cell) => {
        const slotType = roleToSlotType(cell.role);
        const rowField = roleToRowField(cell.role);
        const cellLeft = cell.slot.x * previewScale;
        const cellTop = cell.slot.y * previewScale;
        const cellW = cell.slot.w * previewScale;
        const cellH = cell.slot.h * previewScale;
        const isSelectedCell = selectedGridCellId === cell.leafId;
        const isHoveredCell = hoveredGridCellId === cell.leafId;
        const isDragOverCell = dragOverGridCellId === cell.leafId;
        const extraSpec = (spec.extraShorts || []).find(
          (ex) => ex.leafId === cell.leafId || ex.role === cell.role
        );
        const shortTag =
          cell.role === 'long'
            ? '主'
            : cell.role === 'short1'
            ? '副1'
            : cell.role === 'short2'
            ? '副2'
            : cell.role === 'short3'
            ? '副3'
            : cell.role === 'short4'
            ? '副4'
            : '副5';

        return (
          <div
            key={cell.leafId}
            className="pv-win"
            onMouseEnter={() => setHoveredGridCellId(cell.leafId)}
            onMouseLeave={() => setHoveredGridCellId((prev) => (prev === cell.leafId ? null : prev))}
            onPointerDown={(e) => {
              setSelectedGridCellId(cell.leafId);
              setOpenCellMenuId(null);
              if (e.button === 0 && !previewLocked) setDraggingCellFraming(true);
              onFramingPointerDown(slotType, e);
            }}
            onPointerMove={(e) => onFramingPointerMove(slotType, e)}
            onPointerUp={(e) => {
              setDraggingCellFraming(false);
              onFramingPointerUp(e);
            }}
            onPointerCancel={() => setDraggingCellFraming(false)}
            onWheel={(e) => onFramingWheel(slotType, e)}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
              if (dragOverGridCellId !== cell.leafId) setDragOverGridCellId(cell.leafId);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (dragOverGridCellId === cell.leafId) setDragOverGridCellId(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOverGridCellId(null);
              const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
              if (paths.length === 0) return;
              const first = paths[0];
              const ext = first.split('.').pop()?.toLowerCase() || '';
              if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(ext)) {
                onUpdateRow(activeRow.id, { bgm: first });
                return;
              }
              if (paths.length >= 2) {
                onStageDrop(e);
                return;
              }
              onUpdateRow(activeRow.id, { [rowField]: first });
              onProbePaths([first]);
            }}
            style={{
              position: 'absolute',
              left: cellLeft,
              top: cellTop,
              width: cellW,
              height: cellH,
              overflow: 'hidden',
              background: '#080b16',
              cursor: 'grab',
              boxSizing: 'border-box',
              border:
                showGuides && (isSelectedCell || isHoveredCell)
                  ? `1px solid ${cell.role === 'long' ? '#38bdf8' : '#94a3b8'}`
                  : '0.5px solid rgba(255,255,255,0.18)',
              zIndex: 8,
            }}
            title={`${roleToLabel(cell.role)} (${cell.slot.w}×${cell.slot.h})：按住拖拽调整人物取景重心，滚轮缩放，拖入视频直接更换`}
          >
            <DropHighlight
              visible={isDragOverCell}
              text={shortTag}
              background="rgba(56, 189, 248, 0.65)"
              borderColor="#fff"
              iconSize={18}
              fontSize={10}
            />

            {cell.role === 'long' ? (
              activeRow.longVideo ? (
                renderLongVideoStack(videoTopRef)
              ) : (
                <div style={{ color: '#60a5fa', fontSize: 10, display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 4 }}>
                  📹 主
                </div>
              )
            ) : cell.role === 'short1' ? (
              renderShortVideoStack(videoBottomRef, '🎬 副1', {
                color: '#94a3b8',
                fontSize: 10,
                display: 'flex',
                height: '100%',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: 4,
              })
            ) : cell.role === 'short2' ? (
              shortRightState?.src ? (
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
                <div style={{ color: '#94a3b8', fontSize: 10, display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 4 }}>
                  🎬 副2
                </div>
              )
            ) : extraSpec?.loop.path ? (
              <MediaSlot
                src={extraSpec.loop.path}
                probe={probeMap[extraSpec.loop.path]}
                transform={extraSpec.loop.transform}
                previewScale={previewScale}
                videoRef={(el) => {
                  extraShortVideoRefs.current[extraSpec.leafId] = el;
                }}
                muted={muted}
                loop
                isPlaying={isPlaying}
                onProbe={(info) => onUpdateProbeInfo(extraSpec.loop.path, info)}
                onMetadata={onVideoMetadata(extraSpec.loop.path)}
                getStartTime={() => {
                  const ls = Math.max(0, extraSpec.loop.trimStart ?? 0);
                  const rawLe =
                    typeof extraSpec.loop.trimEnd === 'number' && extraSpec.loop.trimEnd > ls
                      ? extraSpec.loop.trimEnd
                      : (extraSpec.loop.info?.durationSec || 10);
                  const le = Math.max(ls + 0.05, rawLe - 0.04);
                  const dur = Math.max(0.1, le - ls);
                  return ls + (previewTimeRef.current % dur);
                }}
                style={enhanceCss ? { filter: enhanceCss } : undefined}
              />
            ) : (
              <div style={{ color: '#94a3b8', fontSize: 10, display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 4 }}>
                🎬 {shortTag}
              </div>
            )}

            {showGuides && (isHoveredCell || openCellMenuId === cell.leafId) && !draggingCellFraming && (() => {
              // 按格子像素尺寸自动精简为单行（绝不折行铺满画面），其余操作收进顶层「···」菜单
              const isTiny = cellW < 96 || cellH < 64;
              const isCompact = !isTiny && (cellW < 168 || cellH < 96);
              const isMenuOpen = openCellMenuId === cell.leafId;
              const iconBtnBase: React.CSSProperties = {
                width: 17,
                height: 17,
                padding: 0,
                borderRadius: 3,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              };
              return (
                <div
                  className="pv-fade-in"
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    top: Math.min(8, Math.max(4, Math.floor(cellH * 0.08))),
                    right: Math.min(8, Math.max(4, Math.floor(cellW * 0.06))),
                    maxWidth: 'calc(100% - 12px)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    flexWrap: 'nowrap',
                    gap: 2,
                    padding: isTiny ? 1 : '2px 3px',
                    borderRadius: 5,
                    background: 'rgba(15, 23, 42, 0.9)',
                    border: isMenuOpen
                      ? '1px solid rgba(56, 189, 248, 0.7)'
                      : '1px solid rgba(255,255,255,0.18)',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.65)',
                    zIndex: 45,
                    pointerEvents: 'auto',
                  }}
                >
                  {!isTiny && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateEffectiveGridTree(
                          updateGridLeafRole(effectiveGridTree, cell.leafId, cycleRole(cell.role))
                        );
                      }}
                      style={{
                        height: 17,
                        padding: '0 4px',
                        background: cell.role === 'long' ? '#0284c7' : '#334155',
                        color: '#fff',
                        border: 'none',
                        borderRadius: 3,
                        fontSize: 8.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                      title={`当前绑定：${roleToLabel(cell.role)}（点击切换绑定的视频槽位：主视频 / 副1~副5）`}
                    >
                      {shortTag}↻
                    </button>
                  )}

                  {!isTiny && !isCompact && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateEffectiveGridTree(splitGridLeaf(effectiveGridTree, cell.leafId, 'h', 0.5));
                        }}
                        style={{
                          ...iconBtnBase,
                          background: 'rgba(56, 189, 248, 0.16)',
                          color: '#38bdf8',
                          border: '1px solid rgba(56, 189, 248, 0.45)',
                          fontSize: 9,
                          fontWeight: 800,
                        }}
                        title="水平切割：在此格中间加一条横线（上下一分为二）"
                      >
                        ━
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateEffectiveGridTree(splitGridLeaf(effectiveGridTree, cell.leafId, 'v', 0.5));
                        }}
                        style={{
                          ...iconBtnBase,
                          background: 'rgba(56, 189, 248, 0.16)',
                          color: '#38bdf8',
                          border: '1px solid rgba(56, 189, 248, 0.45)',
                          fontSize: 9,
                          fontWeight: 800,
                        }}
                        title="垂直切割：在此格中间加一条竖线（左右一分为二）"
                      >
                        ┃
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(faceBusy)}
                        onClick={async (e) => {
                          e.stopPropagation();
                          await runRowFaceFraming(activeRow.id, [roleToSlotType(cell.role)]);
                        }}
                        style={{
                          ...iconBtnBase,
                          background: 'rgba(56, 189, 248, 0.2)',
                          color: '#7dd3fc',
                          border: '1px solid rgba(56, 189, 248, 0.5)',
                          cursor: faceBusy ? 'wait' : 'pointer',
                        }}
                        title={`AI 追脸：只对这一格 (${roleToLabel(cell.role)}) 识别人脸并缩放居正`}
                      >
                        <ScanFace size={10} />
                      </button>
                    </>
                  )}

                  {!isTiny && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickShuffleSubVideos({
                          rowId: activeRow.id,
                          slotKey: rowField,
                        });
                      }}
                      style={{
                        ...iconBtnBase,
                        background: 'rgba(148, 163, 184, 0.2)',
                        color: '#e2e8f0',
                        border: '1px solid rgba(148, 163, 184, 0.45)',
                      }}
                      title={`随机换当前这格 (${roleToLabel(cell.role)}) 的视频`}
                    >
                      <Shuffle size={10} />
                    </button>
                  )}

                  {!isTiny && !isCompact && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onExcludeSubVideo({
                          rowId: activeRow.id,
                          slotKey: rowField,
                        });
                      }}
                      style={{
                        ...iconBtnBase,
                        background: 'rgba(239, 68, 68, 0.22)',
                        color: '#fca5a5',
                        border: '1px solid rgba(248, 113, 113, 0.55)',
                      }}
                      title={`排除此格 (${roleToLabel(cell.role)}) 视频`}
                    >
                      <Ban size={9.5} />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenCellMenuId((cur) => (cur === cell.leafId ? null : cell.leafId));
                    }}
                    style={{
                      ...iconBtnBase,
                      background: isMenuOpen ? 'rgba(56, 189, 248, 0.3)' : 'rgba(148, 163, 184, 0.16)',
                      color: isMenuOpen ? '#e0f2fe' : '#cbd5e1',
                      border: isMenuOpen
                        ? '1px solid rgba(56, 189, 248, 0.7)'
                        : '1px solid rgba(148, 163, 184, 0.4)',
                    }}
                    title={`${roleToLabel(cell.role)} 更多操作（切割 / 追脸 / 选文件 / 删除）`}
                  >
                    <MoreHorizontal size={11} />
                  </button>
                </div>
              );
            })()}

            {/* 左下角极简只读角标（pointerEvents: none，不遮挡、不抢拖拽） */}
            {showGuides && !draggingCellFraming && cellH >= 52 && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 4,
                  left: 5,
                  background: 'rgba(15, 23, 42, 0.72)',
                  border:
                    cell.role === 'long'
                      ? '1px solid rgba(56, 189, 248, 0.35)'
                      : '1px solid rgba(148, 163, 184, 0.25)',
                  padding: '0 4px',
                  borderRadius: 3,
                  fontSize: 8,
                  fontWeight: 700,
                  lineHeight: '14px',
                  color: cell.role === 'long' ? '#7dd3fc' : '#cbd5e1',
                  pointerEvents: 'none',
                  zIndex: 18,
                }}
              >
                {shortTag}
              </div>
            )}
          </div>
        );
      })}

      {showGuides &&
        (spec.gridSplitLines || []).map((line) => {
          const gridStageW = gridCanvasW;
          const isH = line.dir === 'h';
          const isDragging = draggingGridLineId === line.splitId;
          const isHovered = hoveredGridLineId === line.splitId;
          const pct = Math.round(line.ratio * 100);
          return (
            <div
              key={line.splitId}
              className="pv-win"
              onPointerDown={(e) => handleGridLinePointerDown(line.splitId, e)}
              onPointerMove={handleGridLinePointerMove}
              onPointerUp={handleGridLinePointerUp}
              onMouseEnter={() => setHoveredGridLineId(line.splitId)}
              onMouseLeave={() => setHoveredGridLineId((prev) => (prev === line.splitId ? null : prev))}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onUpdateEffectiveGridTree(updateGridSplitRatio(effectiveGridTree, line.splitId, 0.5));
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onUpdateEffectiveGridTree(removeGridSplit(effectiveGridTree, line.splitId));
              }}
              style={{
                position: 'absolute',
                left: isH ? line.lineX * previewScale : line.lineX * previewScale - 6,
                top: isH ? line.lineY * previewScale - 6 : line.lineY * previewScale,
                width: isH ? line.lineW * previewScale : 12,
                height: isH ? 12 : line.lineH * previewScale,
                cursor: isH ? 'ns-resize' : 'ew-resize',
                zIndex: isDragging ? 58 : 54,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                userSelect: 'none',
              }}
              title={`${isH ? '上下拖动水平切割线' : '左右拖动垂直切割线'} (${pct}% : ${100 - pct}%)，双击恢复 50% 均分`}
            >
              <div
                style={{
                  width: isH ? '100%' : isDragging ? 3.5 : isHovered ? 3 : 2,
                  height: isH ? (isDragging ? 3.5 : isHovered ? 3 : 2) : '100%',
                  background: isDragging
                    ? '#38bdf8'
                    : isHovered
                    ? '#7dd3fc'
                    : 'rgba(56, 189, 248, 0.88)',
                  boxShadow:
                    isDragging || isHovered
                      ? '0 0 8px #38bdf8, 0 0 3px rgba(0,0,0,0.95)'
                      : '0 0 3px rgba(0,0,0,0.9), 0 0 5px rgba(56, 189, 248, 0.45)',
                  transition: 'background 0.1s ease',
                }}
              />

              {isDragging && (
                <div
                  style={{
                    position: 'absolute',
                    background: '#0284c7',
                    border: '1px solid #fff',
                    borderRadius: 6,
                    padding: '1px 6px',
                    fontSize: 8.5,
                    fontWeight: 700,
                    color: '#fff',
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.7)',
                    zIndex: 40,
                  }}
                >
                  {pct}%:{100 - pct}%
                </div>
              )}

              {!isDragging && !isHovered && (
                <button
                  type="button"
                  className="pv-hover-ctrl"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateEffectiveGridTree(swapGridSplitChildren(effectiveGridTree, line.splitId));
                  }}
                  style={{
                    position: 'absolute',
                    width: 18,
                    height: 18,
                    padding: 0,
                    background: 'rgba(15, 23, 42, 0.92)',
                    border: '1px solid rgba(56, 189, 248, 0.55)',
                    borderRadius: '50%',
                    color: '#38bdf8',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.75)',
                    zIndex: 44,
                    pointerEvents: 'auto',
                  }}
                  title={isH ? '上下交换此切割线两侧视频位置' : '左右交换此切割线两侧视频位置'}
                >
                  {isH ? <ArrowUpDown size={9.5} /> : <ArrowLeftRight size={9.5} />}
                </button>
              )}

              {isHovered && !isDragging && (
                <div
                  className="pv-fade-in"
                  // 工具条整体偏移到切割线一侧（与拖拽热区无缝衔接，悬停不丢失），不再盖住线本身；
                  // 底板/比例标签本身也可直接按住拖动切割线，只有按钮会拦截指针事件
                  onClick={(e) => e.stopPropagation()}
                  title={`${isH ? '按住此处上下拖动切割线' : '按住此处左右拖动切割线'}，双击恢复 50% 均分`}
                  style={{
                    position: 'absolute',
                    ...(isH
                      ? {
                          left: '50%',
                          transform: 'translateX(-50%)',
                          ...(line.lineY * previewScale > 30 ? { bottom: '100%' } : { top: '100%' }),
                        }
                      : {
                          top: '50%',
                          transform: 'translateY(-50%)',
                          ...(line.lineX > gridStageW / 2 ? { right: '100%' } : { left: '100%' }),
                        }),
                    cursor: isH ? 'ns-resize' : 'ew-resize',
                    background: 'rgba(15, 23, 42, 0.96)',
                    border: '1px solid rgba(56, 189, 248, 0.6)',
                    borderRadius: 6,
                    padding: '2px 5px',
                    fontSize: 9,
                    fontWeight: 700,
                    color: '#fff',
                    whiteSpace: 'nowrap',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    boxShadow: '0 2px 10px rgba(0,0,0,0.85)',
                    zIndex: 45,
                    pointerEvents: 'auto',
                  }}
                >
                  <span style={{ color: '#7dd3fc', fontSize: 8.5 }}>{pct}%:{100 - pct}%</span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateEffectiveGridTree(swapGridSplitChildren(effectiveGridTree, line.splitId));
                    }}
                    style={{
                      padding: '1px 4px',
                      fontSize: 8.5,
                      background: 'rgba(56, 189, 248, 0.22)',
                      border: '1px solid rgba(56, 189, 248, 0.5)',
                      borderRadius: 3,
                      color: '#7dd3fc',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 2,
                    }}
                    title="交换此分割线两侧的视频位置"
                  >
                    {isH ? <ArrowUpDown size={8.5} /> : <ArrowLeftRight size={8.5} />}
                    <span>互换</span>
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateEffectiveGridTree(updateGridSplitRatio(effectiveGridTree, line.splitId, 0.5));
                    }}
                    style={{
                      padding: '1px 4px',
                      fontSize: 8.5,
                      background: 'rgba(56, 189, 248, 0.2)',
                      border: '1px solid rgba(56, 189, 248, 0.45)',
                      borderRadius: 3,
                      color: '#38bdf8',
                      cursor: 'pointer',
                    }}
                    title="恢复 50% 均分"
                  >
                    50%
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateEffectiveGridTree(removeGridSplit(effectiveGridTree, line.splitId));
                    }}
                    style={{
                      padding: '1px 5px',
                      fontSize: 9,
                      fontWeight: 800,
                      background: 'rgba(239, 68, 68, 0.35)',
                      border: '1px solid rgba(248, 113, 113, 0.65)',
                      borderRadius: 3,
                      color: '#fca5a5',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 2,
                    }}
                    title="删除此分割线（将两侧合并为一个格子）"
                  >
                    ✕ 删线
                  </button>
                </div>
              )}
            </div>
          );
        })}

      {/* 格子「···」完整操作菜单（渲染在画布顶层，脱离小格子 overflow:hidden 裁切） */}
      {showGuides &&
        openCellMenuId &&
        (() => {
          const cell = (spec.gridCells || []).find((c) => c.leafId === openCellMenuId);
          if (!cell) return null;
          const rowField = roleToRowField(cell.role);
          const stageW = (spec.width || 1080) * previewScale;
          const stageH = (spec.height || 1920) * previewScale;
          const menuW = 136;
          const menuEstH = cell.role === 'long' ? 168 : 210;
          const cellRightPx = (cell.slot.x + cell.slot.w) * previewScale;
          const cellTopPx = cell.slot.y * previewScale;
          const left = Math.max(6, Math.min(stageW - menuW - 6, cellRightPx - menuW - 4));
          const top = Math.max(6, Math.min(stageH - menuEstH - 6, cellTopPx + 24));

          const itemStyle: React.CSSProperties = {
            width: '100%',
            padding: '4px 8px',
            background: 'transparent',
            border: 'none',
            borderRadius: 4,
            color: '#e2e8f0',
            fontSize: 10.5,
            fontWeight: 500,
            textAlign: 'left',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            whiteSpace: 'nowrap',
          };

          const closeAnd = (fn: () => unknown) => (e: React.MouseEvent) => {
            e.stopPropagation();
            setOpenCellMenuId(null);
            void fn();
          };

          return (
            <div
              className="pv-fade-in"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                left,
                top,
                width: menuW,
                padding: 4,
                borderRadius: 7,
                background: 'rgba(13, 17, 34, 0.97)',
                border: '1px solid rgba(56, 189, 248, 0.45)',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.8)',
                zIndex: 98,
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
                pointerEvents: 'auto',
              }}
            >
              <div
                style={{
                  padding: '2px 7px 4px',
                  fontSize: 9.5,
                  fontWeight: 700,
                  color: '#7dd3fc',
                  borderBottom: '1px solid rgba(255,255,255,0.08)',
                  marginBottom: 2,
                }}
              >
                {roleToLabel(cell.role)} ({cell.slot.w}×{cell.slot.h})
              </div>
              <button
                type="button"
                style={itemStyle}
                onClick={closeAnd(() =>
                  onUpdateEffectiveGridTree(
                    updateGridLeafRole(effectiveGridTree, cell.leafId, cycleRole(cell.role))
                  )
                )}
              >
                <span style={{ width: 12, textAlign: 'center', color: '#38bdf8' }}>↻</span>
                <span>切换槽位</span>
              </button>
              <button
                type="button"
                style={itemStyle}
                onClick={closeAnd(() =>
                  onUpdateEffectiveGridTree(splitGridLeaf(effectiveGridTree, cell.leafId, 'h', 0.5))
                )}
              >
                <span style={{ width: 12, textAlign: 'center', color: '#38bdf8', fontWeight: 800 }}>━</span>
                <span>水平切割</span>
              </button>
              <button
                type="button"
                style={itemStyle}
                onClick={closeAnd(() =>
                  onUpdateEffectiveGridTree(splitGridLeaf(effectiveGridTree, cell.leafId, 'v', 0.5))
                )}
              >
                <span style={{ width: 12, textAlign: 'center', color: '#38bdf8', fontWeight: 800 }}>┃</span>
                <span>垂直切割</span>
              </button>
              <button
                type="button"
                disabled={Boolean(faceBusy)}
                style={{ ...itemStyle, color: '#7dd3fc' }}
                onClick={closeAnd(() => runRowFaceFraming(activeRow.id, [roleToSlotType(cell.role)]))}
              >
                <ScanFace size={11} />
                <span>AI 追脸</span>
              </button>
              <button
                type="button"
                style={itemStyle}
                onClick={closeAnd(() =>
                  onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey: rowField })
                )}
              >
                <Shuffle size={11} />
                <span>随机换视频</span>
              </button>
              <button
                type="button"
                style={{ ...itemStyle, color: '#fca5a5' }}
                onClick={closeAnd(() =>
                  onExcludeSubVideo({ rowId: activeRow.id, slotKey: rowField })
                )}
              >
                <Ban size={11} />
                <span>排除并换下个</span>
              </button>
              <button
                type="button"
                style={itemStyle}
                onClick={closeAnd(async () => {
                  const files = await api.pickFiles({
                    kind: 'video',
                    multiple: false,
                    title: `选择 ${roleToLabel(cell.role)} 视频素材`,
                  });
                  if (files.length > 0) {
                    onUpdateRow(activeRow.id, { [rowField]: files[0] });
                    onProbePaths([files[0]]);
                  }
                })}
              >
                <FolderOpen size={11} />
                <span>选择本地视频…</span>
              </button>
              {(spec.gridCells?.length || 0) > 1 && (
                <button
                  type="button"
                  style={{
                    ...itemStyle,
                    color: '#fca5a5',
                    borderTop: '1px solid rgba(255,255,255,0.08)',
                    marginTop: 2,
                    paddingTop: 5,
                  }}
                  onClick={closeAnd(() => {
                    if (selectedGridCellId === cell.leafId) setSelectedGridCellId(null);
                    const next = removeGridLeaf(effectiveGridTree, cell.leafId);
                    if (next) onUpdateEffectiveGridTree(next);
                  })}
                >
                  <Trash2 size={11} />
                  <span>合并删除此格</span>
                </button>
              )}
            </div>
          );
        })()}
    </>
  );
};
