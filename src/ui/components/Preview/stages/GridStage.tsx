import React, { useState } from 'react';
import { ArrowLeftRight, ArrowUpDown, Ban, FolderOpen, Shuffle } from 'lucide-react';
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
}) => {
  const [draggingGridLineId, setDraggingGridLineId] = useState<string | null>(null);
  const [hoveredGridLineId, setHoveredGridLineId] = useState<string | null>(null);
  const [selectedGridCellId, setSelectedGridCellId] = useState<string | null>(null);
  const [hoveredGridCellId, setHoveredGridCellId] = useState<string | null>(null);
  const [dragOverGridCellId, setDragOverGridCellId] = useState<string | null>(null);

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
    ratio = Math.max(0.15, Math.min(0.85, ratio));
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

  return (
    <>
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
              onFramingPointerDown(slotType, e);
            }}
            onPointerMove={(e) => onFramingPointerMove(slotType, e)}
            onPointerUp={onFramingPointerUp}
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
                    return Math.min(Math.max(0.001, ls?.currentTime ?? 0.001), el.duration || 0);
                  }}
                  shouldPlay={() => {
                    const ls = getLongVideoState(spec, previewTimeRef.current);
                    return Boolean(isPlaying && ls && !ls.paused);
                  }}
                  style={longEnhanceCss ? { filter: longEnhanceCss } : undefined}
                />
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

            {showGuides && (isHoveredCell || isSelectedCell) && (
              <div
                className="pv-hover-ctrl pv-fade-in"
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  top: 3,
                  left: 2,
                  right: 2,
                  margin: '0 auto',
                  width: 'fit-content',
                  maxWidth: 'calc(100% - 4px)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexWrap: 'wrap',
                  gap: 2,
                  padding: '2px 3px',
                  borderRadius: 5,
                  background: 'rgba(15, 23, 42, 0.92)',
                  border: '1px solid rgba(255,255,255,0.18)',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.65)',
                  zIndex: 95,
                  pointerEvents: 'auto',
                }}
              >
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
                    padding: '0 3px',
                    background: cell.role === 'long' ? '#0284c7' : '#334155',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 3,
                    fontSize: 8.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                  title={`当前绑定：${roleToLabel(cell.role)}（点击切换绑定的视频槽位：主视频 / 副1~副5）`}
                >
                  {shortTag}↻
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateEffectiveGridTree(splitGridLeaf(effectiveGridTree, cell.leafId, 'h', 0.5));
                  }}
                  style={{
                    width: 17,
                    height: 17,
                    padding: 0,
                    background: 'rgba(56, 189, 248, 0.16)',
                    color: '#38bdf8',
                    border: '1px solid rgba(56, 189, 248, 0.45)',
                    borderRadius: 3,
                    fontSize: 9,
                    fontWeight: 800,
                    cursor: 'pointer',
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
                    width: 17,
                    height: 17,
                    padding: 0,
                    background: 'rgba(56, 189, 248, 0.16)',
                    color: '#38bdf8',
                    border: '1px solid rgba(56, 189, 248, 0.45)',
                    borderRadius: 3,
                    fontSize: 9,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                  title="垂直切割：在此格中间加一条竖线（左右一分为二）"
                >
                  ┃
                </button>
                {(spec.gridCells?.length || 0) > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (selectedGridCellId === cell.leafId) {
                        setSelectedGridCellId(null);
                      }
                      const next = removeGridLeaf(effectiveGridTree, cell.leafId);
                      if (next) onUpdateEffectiveGridTree(next);
                    }}
                    style={{
                      width: 17,
                      height: 17,
                      padding: 0,
                      background: 'rgba(239, 68, 68, 0.2)',
                      color: '#fca5a5',
                      border: '1px solid rgba(248, 113, 113, 0.45)',
                      borderRadius: 3,
                      fontSize: 9,
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                    title="合并删除：删除此格并将空间合并给相邻格子"
                  >
                    ✕
                  </button>
                )}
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
                    width: 17,
                    height: 17,
                    padding: 0,
                    background: 'rgba(148, 163, 184, 0.2)',
                    color: '#e2e8f0',
                    border: '1px solid rgba(148, 163, 184, 0.45)',
                    borderRadius: 3,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title={`只随机换当前这一个格子 (${roleToLabel(cell.role)}) 的视频`}
                >
                  <Shuffle size={10} />
                </button>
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
                    width: 17,
                    height: 17,
                    padding: 0,
                    background: 'rgba(239, 68, 68, 0.22)',
                    color: '#fca5a5',
                    border: '1px solid rgba(248, 113, 113, 0.55)',
                    borderRadius: 3,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title={`排除此格 (${roleToLabel(cell.role)}) 视频`}
                >
                  <Ban size={9.5} />
                </button>
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const files = await api.pickFiles({
                      kind: 'video',
                      multiple: false,
                      title: `选择 ${roleToLabel(cell.role)} 视频素材`,
                    });
                    if (files.length > 0) {
                      onUpdateRow(activeRow.id, { [rowField]: files[0] });
                      onProbePaths([files[0]]);
                    }
                  }}
                  style={{
                    width: 17,
                    height: 17,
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
                  title={`选择本地视频赋给 ${roleToLabel(cell.role)}`}
                >
                  <FolderOpen size={10} />
                </button>
              </div>
            )}

            {showGuides && (
              <div
                className="pv-hover-ctrl"
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  bottom: 3,
                  left: 3,
                  background: 'rgba(15, 23, 42, 0.85)',
                  border:
                    cell.role === 'long'
                      ? '1px solid rgba(56, 189, 248, 0.4)'
                      : '1px solid rgba(148, 163, 184, 0.35)',
                  padding: '1px 4px',
                  borderRadius: 4,
                  fontSize: 8.5,
                  fontWeight: 700,
                  color: cell.role === 'long' ? '#7dd3fc' : '#cbd5e1',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  pointerEvents: 'auto',
                  zIndex: 38,
                  boxShadow: '0 1px 4px rgba(0,0,0,0.65)',
                }}
              >
                <span>{shortTag}</span>
                {cell.role !== 'long' && (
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
                      height: 14,
                      padding: '0 3px',
                      background: 'rgba(148, 163, 184, 0.2)',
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
                    title={`随机切换 (${roleToLabel(cell.role)}) 视频`}
                  >
                    <Shuffle size={8.5} />
                  </button>
                )}
                {cell.role !== 'long' && (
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
                      height: 14,
                      padding: '0 3px',
                      background: 'rgba(239, 68, 68, 0.25)',
                      color: '#fca5a5',
                      border: '1px solid rgba(248, 113, 113, 0.55)',
                      borderRadius: 3,
                      fontSize: 8,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 1,
                    }}
                    title={`排除 (${roleToLabel(cell.role)}) 视频`}
                  >
                    <Ban size={7.5} />
                    <span>排除</span>
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {showGuides &&
        (spec.gridSplitLines || []).map((line) => {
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
                left: isH ? line.lineX * previewScale : line.lineX * previewScale - 8,
                top: isH ? line.lineY * previewScale - 8 : line.lineY * previewScale,
                width: isH ? line.lineW * previewScale : 16,
                height: isH ? 16 : line.lineH * previewScale,
                cursor: isH ? 'ns-resize' : 'ew-resize',
                zIndex: 42,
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
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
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
    </>
  );
};
