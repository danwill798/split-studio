import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Ban, Shuffle } from 'lucide-react';
import {
  MediaInfo,
  ProjectDefaults,
  RenderSpec,
  Row,
} from '../../../../shared/types.js';
import { computePipGeometry } from '../../../../shared/pip-hook.js';
import * as api from '../../../api/index.js';
import { DropHighlight } from '../DropHighlight.js';
import { MediaSlot } from '../MediaSlot.js';
import { getLongVideoState } from '../previewPlayback.js';
import { FramingSlotType } from './GridStage.js';

export interface PipStageProps {
  spec: RenderSpec;
  activeRow: Row;
  defaults: ProjectDefaults;
  canvasW: number;
  canvasH: number;
  previewScale: number;
  featherVal: number;
  pipCfg: {
    x: number;
    y: number;
    w: number;
    h: number;
    borderWidth: number;
    borderColor: string;
    swapVideos: boolean;
  };
  muted: boolean;
  isPlaying: boolean;
  longEnhanceCss?: string;
  probeMap: Record<string, MediaInfo>;
  previewTime?: number;
  /** 时序分段全屏图层可见时，小窗降到覆层之下，避免盖住全屏开场 / 收尾 */
  stageActive?: boolean;
  previewTimeRef: React.MutableRefObject<number>;
  videoTopRef: React.RefObject<HTMLVideoElement | null>;
  videoBottomRef: React.RefObject<HTMLVideoElement | null>;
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

export const PipStage: React.FC<PipStageProps> = ({
  spec,
  activeRow,
  defaults,
  canvasW,
  canvasH,
  previewScale,
  featherVal,
  pipCfg,
  muted,
  isPlaying,
  longEnhanceCss,
  probeMap,
  previewTime,
  stageActive,
  previewTimeRef,
  videoTopRef,
  videoBottomRef,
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
  const [isBgDragOver, setIsBgDragOver] = useState(false);
  const [isPipDragOver, setIsPipDragOver] = useState(false);
  const [pipHovered, setPipHovered] = useState(false);
  const [pipInteractionMode, setPipInteractionMode] = useState<'move' | 'crop'>('move');
  const [pipDragMode, setPipDragMode] = useState<
    'move' | 'nw' | 'ne' | 'se' | 'sw' | 'n' | 's' | 'e' | 'w' | null
  >(null);
  const pipDragRef = useRef<{
    startX: number;
    startY: number;
    pipX: number;
    pipY: number;
    pipW: number;
    pipH: number;
  }>({ startX: 0, startY: 0, pipX: 604, pipY: 1080, pipW: 440, pipH: 780 });

  // 小窗画中画键盘方向键精准微调位置 (仅当未选中文字/覆层时响应，避免与时间轴冲突)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable) return;
      if (!e.altKey) return; // Alt+方向键微调小窗，把纯方向键留给时间轴逐帧步进
      const step = e.shiftKey ? 24 : 4;
      const curX = activeRow.pipX ?? 604;
      const curY = activeRow.pipY ?? 1080;
      const curW = activeRow.pipW ?? 440;
      const curH = activeRow.pipH ?? 780;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onUpdateRow(activeRow.id, { pipX: Math.max(0, curX - step) });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onUpdateRow(activeRow.id, { pipX: Math.min(canvasW - curW, curX + step) });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        onUpdateRow(activeRow.id, { pipY: Math.max(0, curY - step) });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onUpdateRow(activeRow.id, { pipY: Math.min(canvasH - curH, curY + step) });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeRow.id, activeRow.pipX, activeRow.pipY, activeRow.pipW, activeRow.pipH, canvasW, canvasH]);

  const curTime = previewTime ?? previewTimeRef?.current ?? 0;
  const geom = computePipGeometry(
    {
      x: pipCfg.x,
      y: pipCfg.y,
      w: pipCfg.w,
      h: pipCfg.h,
      borderWidth: pipCfg.borderWidth,
      borderColor: pipCfg.borderColor,
      swapVideos: pipCfg.swapVideos,
      // 旧版全屏 Hook 已由「时序分段」(StageFxLayer) 取代，这里小窗始终保持静态几何
      hookEnabled: false,
      hookDuration: activeRow.pipHookDuration ?? defaults.pipHookDuration ?? 3.0,
      hookTransition: (activeRow.pipHookTransition ?? defaults.pipHookTransition ?? 'smooth') as any,
      hookTransDuration: activeRow.pipHookTransDuration ?? defaults.pipHookTransDuration ?? 0.4,
      hookMuteBase: activeRow.pipHookMuteBase ?? defaults.pipHookMuteBase ?? true,
    },
    canvasW,
    canvasH,
    curTime
  );

  const handlePipPointerDown = (
    mode: 'move' | 'nw' | 'ne' | 'se' | 'sw' | 'n' | 's' | 'e' | 'w',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (geom.isFullStage) return; // 全屏开场生效期间锁定拖拽，防止破坏小窗预设坐标
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setPipDragMode(mode);
    pipDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      pipX: pipCfg.x,
      pipY: pipCfg.y,
      pipW: pipCfg.w,
      pipH: pipCfg.h,
    };
  };

  const handlePipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pipDragMode) return;
    const dx = (e.clientX - pipDragRef.current.startX) / previewScale;
    const dy = (e.clientY - pipDragRef.current.startY) / previewScale;
    const ref = pipDragRef.current;

    if (pipDragMode === 'move') {
      const nx = Math.max(0, Math.min(canvasW - ref.pipW, Math.round(ref.pipX + dx)));
      const ny = Math.max(0, Math.min(canvasH - ref.pipH, Math.round(ref.pipY + dy)));
      onUpdateRow(activeRow.id, { pipX: nx, pipY: ny });
    } else {
      let nx = ref.pipX;
      let ny = ref.pipY;
      let nw = ref.pipW;
      let nh = ref.pipH;

      if (pipDragMode.includes('e')) {
        nw = Math.max(160, Math.min(canvasW - ref.pipX, Math.round(ref.pipW + dx)));
      }
      if (pipDragMode.includes('s')) {
        nh = Math.max(160, Math.min(canvasH - ref.pipY, Math.round(ref.pipH + dy)));
      }
      if (pipDragMode.includes('w')) {
        const maxDx = ref.pipW - 160;
        const clampedDx = Math.max(-ref.pipX, Math.min(maxDx, Math.round(dx)));
        nx = ref.pipX + clampedDx;
        nw = ref.pipW - clampedDx;
      }
      if (pipDragMode.includes('n')) {
        const maxDy = ref.pipH - 160;
        const clampedDy = Math.max(-ref.pipY, Math.min(maxDy, Math.round(dy)));
        ny = ref.pipY + clampedDy;
        nh = ref.pipH - clampedDy;
      }
      onUpdateRow(activeRow.id, { pipX: nx, pipY: ny, pipW: nw, pipH: nh });
    }
  };

  const handlePipPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setPipDragMode(null);
  };

  const swap = pipCfg.swapVideos;
  const mainSlotType: 'long' | 'short' = swap ? 'short' : 'long';
  const subSlotType: 'long' | 'short' = swap ? 'long' : 'short';
  const pipFeatherPx =
    featherVal > 0 && !geom.isFullStage
      ? Math.min(
          geom.w * previewScale * 0.45,
          geom.h * previewScale * 0.45,
          featherVal * previewScale
        )
      : 0;
  const bwPx = pipFeatherPx > 0 ? 0 : Math.max(0, geom.borderWidth * previewScale);
  const boxLeft = geom.x * previewScale - bwPx;
  const boxTop = geom.y * previewScale - bwPx;
  const boxW = geom.w * previewScale + bwPx * 2;
  const boxH = geom.h * previewScale + bwPx * 2;
  const canvasPreviewW = canvasW * previewScale;
  const canvasPreviewH = canvasH * previewScale;
  const toolbarW = 198;
  const toolbarLocalLeft = Math.round(
    Math.max(4 - boxLeft, Math.min(canvasPreviewW - toolbarW - 4 - boxLeft, (boxW - toolbarW) / 2))
  );
  const placeToolbarBelow = boxTop < 32 && boxTop + boxH <= canvasPreviewH - 32;
  const placeToolbarInside = boxTop < 32 && boxTop + boxH > canvasPreviewH - 32;

  return (
    <>
      {/* 1. 全画幅背景底片视频 */}
      <div
        className="pv-win"
        onPointerDown={(e) => onFramingPointerDown(mainSlotType, e)}
        onPointerMove={(e) => onFramingPointerMove(mainSlotType, e)}
        onPointerUp={onFramingPointerUp}
        onWheel={(e) => onFramingWheel(mainSlotType, e)}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          if (!isBgDragOver) setIsBgDragOver(true);
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsBgDragOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsBgDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsBgDragOver(false);
          const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
          if (paths.length === 0) return;
          const first = paths[0];
          const ext = first.split('.').pop()?.toLowerCase() || '';
          if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(ext)) {
            onUpdateRow(activeRow.id, { bgm: first });
            return;
          }
          if (paths.length >= 2) {
            onUpdateRow(activeRow.id, { longVideo: paths[0], shortLoop: paths[1] });
            onProbePaths([paths[0], paths[1]]);
          } else {
            const targetKey = swap ? 'shortLoop' : 'longVideo';
            onUpdateRow(activeRow.id, { [targetKey]: first });
            onProbePaths([first]);
          }
        }}
        style={{
          position: 'absolute',
          inset: 0,
          overflow: 'hidden',
          cursor: 'grab',
          background: '#050510',
          zIndex: 5,
        }}
        title="全屏背景底片：可直接拖入视频更换，按住拖拽调整画面取景，滚轮缩放"
      >
        <DropHighlight
          visible={isBgDragOver}
          text="松开更换全屏背景主视频"
          background="rgba(56, 189, 248, 0.55)"
          borderColor="#38bdf8"
          iconSize={24}
          fontSize={12}
        />

        {swap ? (
          renderShortVideoStack(videoBottomRef, `待拖入或选择全屏背景视频 (${canvasW}×${canvasH})`)
        ) : activeRow.longVideo ? (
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
            待拖入或选择全屏背景视频 ({canvasW}×{canvasH})
          </div>
        )}

        {!stageActive && (
          <div
            className="pv-hover-ctrl"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              bottom: 6,
              left: 6,
              background: 'rgba(15, 23, 42, 0.88)',
              border: '1px solid rgba(56, 189, 248, 0.4)',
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
            <span>背景({swap ? '副' : '主'})</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey: swap ? 'shortLoop' : 'longVideo' });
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
              title={`随机换全屏背景 (${swap ? '副视频' : '主视频'}) 素材`}
            >
              <Shuffle size={8.5} />
              <span>换</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onExcludeSubVideo({ rowId: activeRow.id, slotKey: swap ? 'shortLoop' : 'longVideo' });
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
              title={`排除全屏背景 (${swap ? '副视频' : '主视频'})`}
            >
              <Ban size={8.5} />
              <span>排除</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onConvertCurrentToGrid({ leafId: 'cell-main', dir: 'h' });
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
              title="水平切分画中画（保留主副素材并转为上下双格）"
            >
              ━
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onConvertCurrentToGrid({ leafId: 'cell-main', dir: 'v' });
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
              title="垂直切分画中画（保留主副素材并转为左右双格）"
            >
              ┃
            </button>
          </div>
        )}
      </div>

      {/* 2. 悬浮小窗 */}
      <div
        className="pv-win"
        onMouseEnter={() => setPipHovered(true)}
        onMouseLeave={() => setPipHovered(false)}
        onPointerMove={handlePipPointerMove}
        onPointerUp={handlePipPointerUp}
        style={{
          position: 'absolute',
          left: geom.x * previewScale - bwPx,
          top: geom.y * previewScale - bwPx,
          width: geom.w * previewScale + bwPx * 2,
          height: geom.h * previewScale + bwPx * 2,
          padding: bwPx,
          background: bwPx > 0 ? (pipCfg.borderColor || '#ffffff') : 'transparent',
          boxShadow:
            geom.isFullStage
              ? 'none'
              : pipHovered || pipDragMode
              ? '0 0 0 2px #38bdf8, 0 12px 32px rgba(0,0,0,0.75)'
              : pipFeatherPx > 0
              ? 'none'
              : '0 8px 26px rgba(0,0,0,0.65)',
          zIndex: stageActive ? 8 : 10,
          boxSizing: 'border-box',
          overflow: 'visible',
          borderRadius: geom.borderRadius,
          transition: pipDragMode ? 'none' : 'box-shadow 0.15s ease',
        }}
      >
        {/* 顶部悬浮小窗位置拖拽手柄条与模式切换工具条（自动钳制在画布水平/垂直边界内，绝不溢出被裁切） */}
        {!stageActive && (
        <div
          className={pipDragMode ? 'pv-hover-ctrl pv-show' : 'pv-hover-ctrl'}
          onPointerDown={(e) => handlePipPointerDown('move', e)}
          onDoubleClick={() => {
            if (geom.isFullStage) return;
            onUpdateRow(activeRow.id, {
              pipX: Math.max(0, canvasW - pipCfg.w - 36),
              pipY: Math.max(0, canvasH - pipCfg.h - 60),
            });
          }}
          style={{
            position: 'absolute',
            top: placeToolbarBelow ? undefined : placeToolbarInside ? 4 : -30,
            bottom: placeToolbarBelow ? -30 : undefined,
            left: toolbarLocalLeft,
            width: toolbarW,
            height: 26,
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 6px',
            background:
              geom.isFullStage
                ? 'rgba(2, 132, 199, 0.94)'
                : pipInteractionMode === 'crop'
                ? 'rgba(15, 23, 42, 0.96)'
                : 'rgba(15, 23, 42, 0.94)',
            border:
              geom.isFullStage
                ? '1px solid #38bdf8'
                : pipInteractionMode === 'crop'
                ? '1px solid #f59e0b'
                : '1px solid rgba(56, 189, 248, 0.5)',
            borderRadius: 6,
            cursor: geom.isFullStage ? 'default' : 'move',
            zIndex: 60,
            userSelect: 'none',
            boxShadow: '0 4px 14px rgba(0,0,0,0.6)',
            backdropFilter: 'blur(8px)',
            gap: 4,
            whiteSpace: 'nowrap',
            opacity: geom.isFullStage && !pipHovered ? 0.45 : 1,
            transition: 'opacity 0.2s ease',
          }}
          title="按住此栏可任意拖拽小窗位置；双击恢复右下角默认位置"
        >
          <span style={{ color: '#38bdf8', fontSize: 11, cursor: geom.isFullStage ? 'default' : 'move', paddingLeft: 2 }}>
            ⠿
          </span>

          <div
            style={{ display: 'flex', alignItems: 'center', gap: 3 }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPipInteractionMode('move')}
              style={{
                padding: '2px 5px',
                fontSize: 9.5,
                fontWeight: 700,
                background: pipInteractionMode === 'move' ? '#0284c7' : 'rgba(255,255,255,0.1)',
                color: '#fff',
                border: 'none',
                borderRadius: 4,
                cursor: 'pointer',
              }}
              title="【移动小窗模式】：在小窗任意处拖拽移动小窗位置，双击切为移动人物"
            >
              移动窗
            </button>
            <button
              type="button"
              onClick={() => setPipInteractionMode('crop')}
              style={{
                padding: '2px 5px',
                fontSize: 9.5,
                fontWeight: 700,
                background: pipInteractionMode === 'crop' ? '#d97706' : 'rgba(255,255,255,0.1)',
                color: '#fff',
                border: pipInteractionMode === 'crop' ? '1px solid #f59e0b' : 'none',
                borderRadius: 4,
                cursor: 'pointer',
              }}
              title="【移动人物模式】：按住小窗画面拖动调整人物居中与重心，滚轮缩放"
            >
              移人物
            </button>
            <button
              type="button"
              onClick={() => {
                const targetKey = swap ? 'longFraming' : 'shortFraming';
                const curF = (activeRow as any)[targetKey] || {};
                onUpdateRow(activeRow.id, {
                  [targetKey]: { ...curF, focusX: 50, focusY: 50, zoom: curF.zoom ?? 1.0 },
                });
              }}
              style={{
                padding: '2px 5px',
                fontSize: 9.5,
                fontWeight: 700,
                background: 'rgba(56, 189, 248, 0.2)',
                color: '#38bdf8',
                border: '1px solid rgba(56, 189, 248, 0.4)',
                borderRadius: 4,
                cursor: 'pointer',
              }}
              title="一键将人物居中在小窗正中央"
            >
              居中
            </button>
            <button
              type="button"
              onClick={() => onQuickShuffleSubVideos({ rowId: activeRow.id, slotKey: swap ? 'longVideo' : 'shortLoop' })}
              style={{
                width: 18,
                height: 18,
                padding: 0,
                background: 'rgba(148, 163, 184, 0.25)',
                border: '1px solid rgba(148, 163, 184, 0.5)',
                borderRadius: 4,
                color: '#e2e8f0',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title={swap ? '随机换小窗主视频素材' : '随机换小窗副视频素材'}
            >
              <Shuffle size={9.5} />
            </button>
            <button
              type="button"
              onClick={() => onExcludeSubVideo({ rowId: activeRow.id, slotKey: swap ? 'longVideo' : 'shortLoop' })}
              style={{
                width: 18,
                height: 18,
                padding: 0,
                background: 'rgba(239, 68, 68, 0.25)',
                border: '1px solid rgba(248, 113, 113, 0.65)',
                borderRadius: 4,
                color: '#fca5a5',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title={swap ? '排除此小窗主视频' : '排除此小窗副视频'}
            >
              <Ban size={9.5} />
            </button>
            <button
              type="button"
              onClick={onSwapPositions}
              style={{
                width: 18,
                height: 18,
                padding: 0,
                background: pipCfg.swapVideos ? '#0284c7' : 'rgba(255,255,255,0.12)',
                border: 'none',
                borderRadius: 4,
                color: '#fff',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="一键互换全屏背景与悬浮小窗画面"
            >
              <ArrowLeftRight size={9.5} />
            </button>
          </div>
        </div>
        )}

        {/* 八向尺寸缩放控制点 */}
        {!stageActive && (pipHovered || pipDragMode || pipInteractionMode === 'crop') && !geom.isFullStage && (
          <>
            {(['nw', 'ne', 'se', 'sw'] as const).map((corner) => {
              const isN = corner.startsWith('n');
              const isW = corner.endsWith('w');
              return (
                <div
                  key={corner}
                  onPointerDown={(e) => handlePipPointerDown(corner, e)}
                  style={{
                    position: 'absolute',
                    top: isN ? -5 : undefined,
                    bottom: !isN ? -5 : undefined,
                    left: isW ? -5 : undefined,
                    right: !isW ? -5 : undefined,
                    width: 10,
                    height: 10,
                    background: '#ffffff',
                    border: '2px solid #0284c7',
                    borderRadius: 2,
                    cursor: corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize',
                    zIndex: 55,
                    boxShadow: '0 1px 4px rgba(0,0,0,0.6)',
                  }}
                  title="拖拽调整小窗尺寸"
                />
              );
            })}
            <div
              onPointerDown={(e) => handlePipPointerDown('n', e)}
              style={{
                position: 'absolute',
                top: -5,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 20,
                height: 8,
                background: '#ffffff',
                border: '2px solid #0284c7',
                borderRadius: 2,
                cursor: 'ns-resize',
                zIndex: 55,
              }}
            />
            <div
              onPointerDown={(e) => handlePipPointerDown('s', e)}
              style={{
                position: 'absolute',
                bottom: -5,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 20,
                height: 8,
                background: '#ffffff',
                border: '2px solid #0284c7',
                borderRadius: 2,
                cursor: 'ns-resize',
                zIndex: 55,
              }}
            />
            <div
              onPointerDown={(e) => handlePipPointerDown('w', e)}
              style={{
                position: 'absolute',
                left: -5,
                top: '50%',
                transform: 'translateY(-50%)',
                width: 8,
                height: 20,
                background: '#ffffff',
                border: '2px solid #0284c7',
                borderRadius: 2,
                cursor: 'ew-resize',
                zIndex: 55,
              }}
            />
            <div
              onPointerDown={(e) => handlePipPointerDown('e', e)}
              style={{
                position: 'absolute',
                right: -5,
                top: '50%',
                transform: 'translateY(-50%)',
                width: 8,
                height: 20,
                background: '#ffffff',
                border: '2px solid #0284c7',
                borderRadius: 2,
                cursor: 'ew-resize',
                zIndex: 55,
              }}
            />
          </>
        )}

        {/* 小窗内部视频视口 */}
        <div
          onPointerDown={(e) => {
            if (pipInteractionMode === 'move') {
              handlePipPointerDown('move', e);
            } else {
              onFramingPointerDown(subSlotType, e);
            }
          }}
          onPointerMove={(e) => {
            if (pipInteractionMode === 'crop') {
              onFramingPointerMove(subSlotType, e);
            }
          }}
          onPointerUp={(e) => {
            if (pipInteractionMode === 'crop') {
              onFramingPointerUp(e);
            }
          }}
          onWheel={(e) => {
            if (pipInteractionMode === 'crop') {
              onFramingWheel(subSlotType, e);
            }
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setPipInteractionMode((prev) => (prev === 'move' ? 'crop' : 'move'));
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            if (!isPipDragOver) setIsPipDragOver(true);
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsPipDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsPipDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsPipDragOver(false);
            const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
            if (paths.length === 0) return;
            const first = paths[0];
            const ext = first.split('.').pop()?.toLowerCase() || '';
            if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(ext)) {
              onUpdateRow(activeRow.id, { bgm: first });
              return;
            }
            const targetKey = swap ? 'longVideo' : 'shortLoop';
            onUpdateRow(activeRow.id, { [targetKey]: first });
            onProbePaths([first]);
          }}
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            overflow: 'hidden',
            background: pipFeatherPx > 0 ? 'transparent' : '#0f172a',
            cursor: pipInteractionMode === 'move' ? 'move' : 'grab',
          }}
          title={
            pipInteractionMode === 'move'
              ? '【移动模式】：直接拖拽小窗到任意位置，双击切换【裁切取景】'
              : '【裁切模式】：按住拖动调整画面重心，滚轮缩放，双击回到【移动】'
          }
        >
          <DropHighlight
            visible={isPipDragOver}
            text="松开更换小窗视频"
            background="rgba(56, 189, 248, 0.72)"
            borderColor="#bae6fd"
            iconSize={18}
            fontSize={10}
            gap={3}
          />

          <div
            style={{
              width: '100%',
              height: '100%',
              WebkitMaskImage:
                pipFeatherPx > 0
                  ? `linear-gradient(to right, transparent 0px, #000 ${pipFeatherPx}px, #000 calc(100% - ${pipFeatherPx}px), transparent 100%)`
                  : undefined,
              maskImage:
                pipFeatherPx > 0
                  ? `linear-gradient(to right, transparent 0px, #000 ${pipFeatherPx}px, #000 calc(100% - ${pipFeatherPx}px), transparent 100%)`
                  : undefined,
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                WebkitMaskImage:
                  pipFeatherPx > 0
                    ? `linear-gradient(to bottom, transparent 0px, #000 ${pipFeatherPx}px, #000 calc(100% - ${pipFeatherPx}px), transparent 100%)`
                    : undefined,
                maskImage:
                  pipFeatherPx > 0
                    ? `linear-gradient(to bottom, transparent 0px, #000 ${pipFeatherPx}px, #000 calc(100% - ${pipFeatherPx}px), transparent 100%)`
                    : undefined,
              }}
            >
              {swap ? (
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
                  <div
                    style={{
                      color: '#94a3b8',
                      fontSize: 9.5,
                      display: 'flex',
                      height: '100%',
                      alignItems: 'center',
                      justifyContent: 'center',
                      textAlign: 'center',
                      padding: 6,
                    }}
                  >
                    待拖入悬浮小窗视频
                  </div>
                )
              ) : (
                renderShortVideoStack(videoBottomRef, '待拖入悬浮小窗视频', {
                  color: '#94a3b8',
                  fontSize: 9.5,
                  display: 'flex',
                  height: '100%',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: 6,
                })
              )}
            </div>
          </div>

          {/* 移动人物/取景模式辅助对齐九宫格 */}
          {pipInteractionMode === 'crop' && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                zIndex: 40,
                border: '1.5px dashed rgba(245, 158, 11, 0.85)',
              }}
            >
              {/* 水平三等分线 */}
              <div style={{ position: 'absolute', top: '33.33%', left: 0, right: 0, height: 1, borderTop: '1px dashed rgba(255, 255, 255, 0.35)' }} />
              <div style={{ position: 'absolute', top: '66.66%', left: 0, right: 0, height: 1, borderTop: '1px dashed rgba(255, 255, 255, 0.35)' }} />
              {/* 垂直三等分线 */}
              <div style={{ position: 'absolute', left: '33.33%', top: 0, bottom: 0, width: 1, borderLeft: '1px dashed rgba(255, 255, 255, 0.35)' }} />
              <div style={{ position: 'absolute', left: '66.66%', top: 0, bottom: 0, width: 1, borderLeft: '1px dashed rgba(255, 255, 255, 0.35)' }} />
              {/* 中心十字瞄准器 */}
              <div
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  border: '1.5px solid rgba(245, 158, 11, 0.9)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div style={{ width: 4, height: 4, borderRadius: '50%', background: '#f59e0b' }} />
              </div>
            </div>
          )}

          {pipInteractionMode === 'crop' && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                bottom: 4,
                left: '50%',
                transform: 'translateX(-50%)',
                maxWidth: '94%',
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(245, 158, 11, 0.85)',
                borderRadius: 999,
                padding: '2px 6px',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                zIndex: 65,
                boxShadow: '0 2px 8px rgba(0,0,0,0.65)',
                fontSize: 8.5,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              <span style={{ color: '#fde68a', fontWeight: 700 }}>🎯 拖移 · 滚轮缩放</span>
              <button
                type="button"
                onClick={() => setPipInteractionMode('move')}
                style={{
                  padding: '1px 5px',
                  fontSize: 8.5,
                  background: '#0284c7',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 999,
                  cursor: 'pointer',
                  fontWeight: 700,
                }}
              >
                ✓完成
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
