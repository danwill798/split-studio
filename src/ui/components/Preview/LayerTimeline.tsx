import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Film,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { Layer, MediaInfo, RenderSpec, Row } from '../../../shared/types.js';
import {
  clampLayerMove,
  clampLayerTrimEnd,
  clampLayerTrimStart,
  clampMainVideoTrim,
  computeRulerTicks,
  formatTimelineClock,
  pxToTime,
  roundTimelineSec,
  snapTimelineTime,
  timeToPx,
} from '../../../shared/timeline.js';
import { getTopDownDisplayLayers, isVideoMediaPath } from '../../../shared/media-layer.js';

export interface LayerTimelineProps {
  spec: RenderSpec;
  activeRow: Row;
  layers: Layer[];
  probeMap: Record<string, MediaInfo>;
  duration: number;
  previewTime: number;
  isPlaying: boolean;
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onUpdateLayerProps: (layerId: string, patch: Partial<Layer>) => void;
  onUpdateRow: (rowId: string, patch: Partial<Row>) => void;
}

type DragState =
  | {
      kind: 'layer-move' | 'layer-start' | 'layer-end';
      layerId: string;
      startClientX: number;
      origStart: number;
      origEnd: number | null;
      draftStart: number;
      draftEnd: number | null;
      snappedTo: number | null;
    }
  | {
      kind: 'main-start' | 'main-end';
      startClientX: number;
      origStart: number;
      origEnd: number;
      sourceDur: number;
      baseTimelineDur: number;
      draftStart: number;
      draftEnd: number;
    };

const LEFT_COL_WIDTH = 164;

interface LayerTrackColor {
  accent: string;
  badgeBg: string;
  badgeText: string;
  clipBg: string;
  clipBgSelected: string;
  clipBorder: string;
  handleBg: string;
  handleBgSelected: string;
  textColor: string;
}

function getLayerTrackColor(layer: Layer): LayerTrackColor {
  if (layer.type === 'waCard') {
    return {
      accent: '#34d399',
      badgeBg: 'rgba(16, 185, 129, 0.18)',
      badgeText: '#34d399',
      clipBg: 'rgba(16, 185, 129, 0.22)',
      clipBgSelected: 'rgba(16, 185, 129, 0.36)',
      clipBorder: 'rgba(52, 211, 153, 0.52)',
      handleBg: 'rgba(52, 211, 153, 0.5)',
      handleBgSelected: '#34d399',
      textColor: '#d1fae5',
    };
  }
  if (layer.type === 'media') {
    if (isVideoMediaPath(layer.src)) {
      return {
        accent: '#fb923c',
        badgeBg: 'rgba(249, 115, 22, 0.2)',
        badgeText: '#fdba74',
        clipBg: 'rgba(249, 115, 22, 0.24)',
        clipBgSelected: 'rgba(249, 115, 22, 0.38)',
        clipBorder: 'rgba(251, 146, 60, 0.55)',
        handleBg: 'rgba(251, 146, 60, 0.5)',
        handleBgSelected: '#fb923c',
        textColor: '#ffedd5',
      };
    }
    return {
      accent: '#a78bfa',
      badgeBg: 'rgba(139, 92, 246, 0.2)',
      badgeText: '#c4b5fd',
      clipBg: 'rgba(139, 92, 246, 0.24)',
      clipBgSelected: 'rgba(139, 92, 246, 0.38)',
      clipBorder: 'rgba(167, 139, 250, 0.55)',
      handleBg: 'rgba(167, 139, 250, 0.5)',
      handleBgSelected: '#a78bfa',
      textColor: '#ede9fe',
    };
  }
  return {
    accent: '#38bdf8',
    badgeBg: 'rgba(56, 189, 248, 0.18)',
    badgeText: '#38bdf8',
    clipBg: 'rgba(14, 165, 233, 0.22)',
    clipBgSelected: 'rgba(56, 189, 248, 0.36)',
    clipBorder: 'rgba(56, 189, 248, 0.52)',
    handleBg: 'rgba(56, 189, 248, 0.5)',
    handleBgSelected: '#38bdf8',
    textColor: '#e0f2fe',
  };
}

function getLayerDisplayLabel(layer: Layer): { badge: string; title: string } {
  if (layer.type === 'waCard') {
    return { badge: '邀约', title: layer.name || 'WhatsApp 邀约卡' };
  }
  if (layer.type === 'media') {
    const fileName = layer.src ? layer.src.split(/[\\/]/).pop() : '';
    const isVid = isVideoMediaPath(layer.src);
    return {
      badge: isVid ? '视频' : '图片',
      title: layer.name || fileName || (isVid ? '视频图层' : '图片图层'),
    };
  }
  return { badge: '文本', title: layer.name || layer.defaultText?.slice(0, 14) || '文字卡片' };
}

export const LayerTimeline: React.FC<LayerTimelineProps> = ({
  spec,
  activeRow,
  layers,
  probeMap,
  duration,
  previewTime,
  isPlaying,
  selectedLayerId,
  onSelectLayer,
  onSeek,
  onTogglePlay,
  onUpdateLayerProps,
  onUpdateRow,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('preview_timeline_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('preview_timeline_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  // 右侧轨道画布像素宽度监听
  const laneContainerRef = useRef<HTMLDivElement | null>(null);
  const laneObserverRef = useRef<ResizeObserver | null>(null);
  const [laneWidth, setLaneWidth] = useState<number>(480);

  const setLaneRef = React.useCallback((el: HTMLDivElement | null) => {
    laneObserverRef.current?.disconnect();
    laneObserverRef.current = null;
    laneContainerRef.current = el;
    if (!el) return;
    const update = () => setLaneWidth(Math.max(120, el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    laneObserverRef.current = ro;
  }, []);

  const [isScrubbingRuler, setIsScrubbingRuler] = useState(false);
  const [dragState, setDragState] = useState<DragState | null>(null);

  const safeDuration = Math.max(0.5, duration || 10);
  const ticks = useMemo(() => computeRulerTicks(safeDuration, laneWidth), [safeDuration, laneWidth]);

  // 主视频源时长与当前裁切入出点
  const sourceLongDur = useMemo(() => {
    const probed = activeRow.longVideo ? probeMap[activeRow.longVideo]?.durationSec : undefined;
    return Math.max(
      1,
      probed || spec.long.info?.durationSec || activeRow.longVideoEnd || safeDuration
    );
  }, [activeRow.longVideo, probeMap, spec.long.info?.durationSec, activeRow.longVideoEnd, safeDuration]);

  const curLongStart = Math.max(0, activeRow.longVideoStart ?? 0);
  const curLongEnd = Math.min(
    sourceLongDur,
    activeRow.longVideoEnd != null && activeRow.longVideoEnd > curLongStart
      ? activeRow.longVideoEnd
      : sourceLongDur
  );
  const isLongTrimmed = curLongStart > 0.05 || curLongEnd < sourceLongDur - 0.05;

  const introSec = spec.layout === 'single' ? 0 : spec.short.intro?.playSec || 0;
  const outroSec = spec.layout === 'single' ? 0 : spec.short.outro?.playSec || 0;
  const mainTrackStartOnTimeline = introSec;
  const mainTrackEndOnTimeline = Math.max(introSec + 0.1, safeDuration - outroSec);

  const selectedLayer = useMemo(
    () => layers.find((l) => l.id === selectedLayerId) || null,
    [layers, selectedLayerId]
  );

  // 全局时间线快捷键：Space 播放/暂停、←/→ 步进、[/] 设选中图层入出点
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.code === 'Space' && tag !== 'BUTTON') {
        e.preventDefault();
        onTogglePlay();
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = e.shiftKey ? 1.0 : 0.1;
        onSeek(roundTimelineSec(Math.max(0, previewTime - step)));
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 1.0 : 0.1;
        onSeek(roundTimelineSec(Math.min(safeDuration, previewTime + step)));
        return;
      }

      if (e.key === '[' && selectedLayer) {
        e.preventDefault();
        const nextStart = clampLayerTrimStart(previewTime, selectedLayer.end, safeDuration, 0.2);
        onUpdateLayerProps(selectedLayer.id, { start: nextStart });
        return;
      }

      if (e.key === ']' && selectedLayer) {
        e.preventDefault();
        const nextEnd = clampLayerTrimEnd(previewTime, selectedLayer.start ?? 0, safeDuration, 0.2);
        onUpdateLayerProps(selectedLayer.id, { end: nextEnd });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewTime, safeDuration, selectedLayer, onTogglePlay, onSeek, onUpdateLayerProps]);

  // 计算吸附目标点（0、结尾、播放头、其它图层入出点）
  const buildSnapTargets = (excludeLayerId?: string): number[] => {
    const targets: number[] = [0, safeDuration, roundTimelineSec(previewTime)];
    if (introSec > 0) targets.push(roundTimelineSec(introSec));
    if (outroSec > 0) targets.push(roundTimelineSec(safeDuration - outroSec));
    for (const l of layers) {
      if (l.id === excludeLayerId) continue;
      targets.push(roundTimelineSec(l.start ?? 0));
      if (l.end != null) targets.push(roundTimelineSec(l.end));
    }
    return targets;
  };

  // 标尺点击/拖拽跳转进度
  const seekFromClientX = (clientX: number) => {
    const el = laneContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = clientX - rect.left;
    const nextTime = pxToTime(relX, safeDuration, rect.width);
    onSeek(roundTimelineSec(nextTime));
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsScrubbingRuler(true);
    seekFromClientX(e.clientX);
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbingRuler) return;
    seekFromClientX(e.clientX);
  };

  const handleRulerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbingRuler) return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setIsScrubbingRuler(false);
  };

  // 图层条拖拽（平移 / 左裁切 / 右裁切）— 本地实时预览，松手一次性写入 undo 历史
  const startLayerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    layer: Layer,
    kind: 'layer-move' | 'layer-start' | 'layer-end'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelectLayer(layer.id);
    const origStart = layer.start ?? 0;
    const origEnd = layer.end ?? null;
    setDragState({
      kind,
      layerId: layer.id,
      startClientX: e.clientX,
      origStart,
      origEnd,
      draftStart: origStart,
      draftEnd: origEnd,
      snappedTo: null,
    });
  };

  // 主视频入出点拖拽
  const startMainTrimDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    kind: 'main-start' | 'main-end'
  ) => {
    if (!activeRow.longVideo) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragState({
      kind,
      startClientX: e.clientX,
      origStart: curLongStart,
      origEnd: curLongEnd,
      sourceDur: sourceLongDur,
      baseTimelineDur: safeDuration,
      draftStart: curLongStart,
      draftEnd: curLongEnd,
    });
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const curDrag = dragState;
    if (!curDrag) return;
    const dx = e.clientX - curDrag.startClientX;

    if (!('layerId' in curDrag)) {
      const deltaSec = (dx / Math.max(120, laneWidth)) * curDrag.sourceDur;
      if (curDrag.kind === 'main-start') {
        const clamped = clampMainVideoTrim(
          'start',
          curDrag.origStart + deltaSec,
          curDrag.origStart,
          curDrag.origEnd,
          curDrag.sourceDur,
          0.5
        );
        setDragState({ ...curDrag, draftStart: clamped.start, draftEnd: clamped.end });
      } else {
        const clamped = clampMainVideoTrim(
          'end',
          curDrag.origEnd + deltaSec,
          curDrag.origStart,
          curDrag.origEnd,
          curDrag.sourceDur,
          0.5
        );
        setDragState({ ...curDrag, draftStart: clamped.start, draftEnd: clamped.end });
      }
      return;
    }

    const deltaSec = (dx / Math.max(120, laneWidth)) * safeDuration;
    const snapThresholdSec = Math.max(0.08, (6 / Math.max(120, laneWidth)) * safeDuration);
    const targets = e.shiftKey ? [] : buildSnapTargets(curDrag.layerId);

    if (curDrag.kind === 'layer-move') {
      const moved = clampLayerMove(curDrag.origStart, curDrag.origEnd, deltaSec, safeDuration, 0.2);
      const snapStart = snapTimelineTime(moved.start, targets, snapThresholdSec);
      if (snapStart.snappedTo !== null) {
        const snapDelta = snapStart.time - curDrag.origStart;
        const snappedMove = clampLayerMove(
          curDrag.origStart,
          curDrag.origEnd,
          snapDelta,
          safeDuration,
          0.2
        );
        setDragState({
          ...curDrag,
          draftStart: snappedMove.start,
          draftEnd: snappedMove.end,
          snappedTo: snapStart.snappedTo,
        });
      } else if (moved.end != null) {
        const snapEnd = snapTimelineTime(moved.end, targets, snapThresholdSec);
        if (snapEnd.snappedTo !== null) {
          const span = moved.end - moved.start;
          const nextStart = Math.max(0, roundTimelineSec(snapEnd.time - span));
          setDragState({
            ...curDrag,
            draftStart: nextStart,
            draftEnd: snapEnd.time,
            snappedTo: snapEnd.snappedTo,
          });
          return;
        }
        setDragState({
          ...curDrag,
          draftStart: moved.start,
          draftEnd: moved.end,
          snappedTo: null,
        });
      } else {
        setDragState({
          ...curDrag,
          draftStart: moved.start,
          draftEnd: moved.end,
          snappedTo: null,
        });
      }
      return;
    }

    if (curDrag.kind === 'layer-start') {
      const rawStart = curDrag.origStart + deltaSec;
      const snapped = snapTimelineTime(rawStart, targets, snapThresholdSec);
      const nextStart = clampLayerTrimStart(snapped.time, curDrag.origEnd, safeDuration, 0.2);
      setDragState({
        ...curDrag,
        draftStart: nextStart,
        snappedTo: Math.abs(nextStart - (snapped.snappedTo ?? -999)) < 0.05 ? snapped.snappedTo : null,
      });
      return;
    }

    if (curDrag.kind === 'layer-end') {
      const baseEnd = curDrag.origEnd == null ? safeDuration : Math.min(safeDuration, curDrag.origEnd);
      const rawEnd = baseEnd + deltaSec;
      const snapped = snapTimelineTime(rawEnd, targets, snapThresholdSec);
      const nextEnd = clampLayerTrimEnd(snapped.time, curDrag.origStart, safeDuration, 0.2);
      setDragState({
        ...curDrag,
        draftEnd: nextEnd,
        snappedTo: Math.abs(nextEnd - (snapped.snappedTo ?? -999)) < 0.05 ? snapped.snappedTo : null,
      });
    }
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const curDrag = dragState;
    if (!curDrag) return;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}

    if (!('layerId' in curDrag)) {
      const nextStart = curDrag.draftStart <= 0.05 ? null : curDrag.draftStart;
      const nextEnd =
        curDrag.draftEnd >= curDrag.sourceDur - 0.05 ? null : curDrag.draftEnd;
      onUpdateRow(activeRow.id, {
        longVideoStart: nextStart,
        longVideoEnd: nextEnd,
      });
      setDragState(null);
      return;
    }

    onUpdateLayerProps(curDrag.layerId, {
      start: curDrag.draftStart,
      end: curDrag.draftEnd,
    });
    setDragState(null);
  };

  const playheadLeftPx = timeToPx(previewTime, safeDuration, laneWidth);
  const snapLineLeftPx =
    dragState && 'snappedTo' in dragState && dragState.snappedTo != null
      ? timeToPx(dragState.snappedTo, safeDuration, laneWidth)
      : null;

  return (
    <div
      style={{
        width: '100%',
        flexShrink: 0,
        background: '#0b1120',
        borderTop: '1px solid rgba(148, 163, 184, 0.16)',
        display: 'flex',
        flexDirection: 'column',
        userSelect: 'none',
        zIndex: 25,
      }}
    >
      {/* 顶部控制条 */}
      <div
        style={{
          height: 30,
          padding: '0 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#0f172a',
          borderBottom: collapsed ? 'none' : '1px solid rgba(148, 163, 184, 0.12)',
          gap: 8,
          fontSize: 11,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <button
            type="button"
            onClick={toggleCollapsed}
            className="ghost"
            style={{
              height: 22,
              padding: '0 6px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              fontWeight: 700,
              color: '#e2e8f0',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              borderRadius: 4,
              cursor: 'pointer',
            }}
            title={collapsed ? '展开图层时间线' : '收起图层时间线'}
          >
            {collapsed ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            <span>时间线</span>
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            style={{
              width: 22,
              height: 22,
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: isPlaying ? 'rgba(56, 189, 248, 0.22)' : 'rgba(148, 163, 184, 0.12)',
              border: `1px solid ${isPlaying ? 'rgba(56, 189, 248, 0.55)' : 'rgba(148, 163, 184, 0.22)'}`,
              borderRadius: 4,
              color: isPlaying ? '#38bdf8' : '#e2e8f0',
              cursor: 'pointer',
            }}
            title="播放 / 暂停 (Space)"
          >
            {isPlaying ? <Pause size={11} /> : <Play size={11} />}
          </button>

          <span
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 11,
              color: '#38bdf8',
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            {formatTimelineClock(previewTime)}
            <span style={{ color: '#64748b', fontWeight: 400 }}>
              {' '}
              / {formatTimelineClock(safeDuration)}
            </span>
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {selectedLayer ? (
            <>
              <span
                style={{
                  fontSize: 10.5,
                  color: '#94a3b8',
                  maxWidth: 110,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                当前: {getLayerDisplayLabel(selectedLayer).title}
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextStart = clampLayerTrimStart(
                    previewTime,
                    selectedLayer.end,
                    safeDuration,
                    0.2
                  );
                  onUpdateLayerProps(selectedLayer.id, { start: nextStart });
                }}
                className="ghost"
                style={{
                  height: 21,
                  padding: '0 6px',
                  fontSize: 10,
                  color: '#cbd5e1',
                  border: '1px solid rgba(148, 163, 184, 0.28)',
                  borderRadius: 4,
                  cursor: 'pointer',
                }}
                title="将选中图层的出现时间设为当前播放头位置 (快捷键 [ )"
              >
                [ 设入点
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextEnd = clampLayerTrimEnd(
                    previewTime,
                    selectedLayer.start ?? 0,
                    safeDuration,
                    0.2
                  );
                  onUpdateLayerProps(selectedLayer.id, { end: nextEnd });
                }}
                className="ghost"
                style={{
                  height: 21,
                  padding: '0 6px',
                  fontSize: 10,
                  color: '#cbd5e1',
                  border: '1px solid rgba(148, 163, 184, 0.28)',
                  borderRadius: 4,
                  cursor: 'pointer',
                }}
                title="将选中图层的结束时间设为当前播放头位置 (快捷键 ] )"
              >
                设出点 ]
              </button>
              <button
                type="button"
                onClick={() => {
                  const isToEnd = selectedLayer.end == null;
                  onUpdateLayerProps(selectedLayer.id, {
                    end: isToEnd ? roundTimelineSec(safeDuration) : null,
                  });
                }}
                className="ghost"
                style={{
                  height: 21,
                  padding: '0 6px',
                  fontSize: 10,
                  color: selectedLayer.end == null ? '#38bdf8' : '#94a3b8',
                  background:
                    selectedLayer.end == null ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                  border: `1px solid ${
                    selectedLayer.end == null
                      ? 'rgba(56, 189, 248, 0.45)'
                      : 'rgba(148, 163, 184, 0.24)'
                  }`,
                  borderRadius: 4,
                  cursor: 'pointer',
                }}
                title="切换图层是否持续显示至视频结尾（也可双击图层条右边缘手柄）"
              >
                至结尾
              </button>
            </>
          ) : (
            <span style={{ fontSize: 10, color: '#64748b' }}>
              点击标尺跳转 · 拖拽色条调图层起止 · [/] 快速打点
            </span>
          )}
        </div>
      </div>

      {/* 展开后的时间标尺与多轨列表 */}
      {!collapsed && (
        <div
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          style={{
            display: 'flex',
            flexDirection: 'column',
            maxHeight: 184,
            overflowY: 'auto',
            overflowX: 'hidden',
            position: 'relative',
          }}
        >
          {/* 1. 吸顶时间标尺行 */}
          <div
            style={{
              display: 'flex',
              height: 22,
              flexShrink: 0,
              position: 'sticky',
              top: 0,
              zIndex: 15,
              background: '#0f172a',
              borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
            }}
          >
            <div
              style={{
                width: LEFT_COL_WIDTH,
                flexShrink: 0,
                padding: '0 10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 10,
                color: '#64748b',
                borderRight: '1px solid rgba(148, 163, 184, 0.14)',
                boxSizing: 'border-box',
              }}
            >
              <span>轨道 ({layers.length + 1})</span>
              <span>秒</span>
            </div>

            <div
              ref={setLaneRef}
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={handleRulerPointerUp}
              style={{
                flex: 1,
                minWidth: 0,
                position: 'relative',
                cursor: 'ew-resize',
                overflow: 'hidden',
              }}
              title="点击或左右拖动标尺快速定位画面时间"
            >
              {ticks.map((tick) => {
                const left = timeToPx(tick.time, safeDuration, laneWidth);
                return (
                  <div
                    key={tick.time}
                    style={{
                      position: 'absolute',
                      left,
                      bottom: 0,
                      height: tick.major ? 10 : 5,
                      borderLeft: `1px solid ${
                        tick.major ? 'rgba(148, 163, 184, 0.45)' : 'rgba(148, 163, 184, 0.2)'
                      }`,
                      pointerEvents: 'none',
                    }}
                  >
                    {tick.label && (
                      <span
                        style={{
                          position: 'absolute',
                          left: tick.time === 0 ? 3 : -12,
                          bottom: 9,
                          fontSize: 9.5,
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          color: '#94a3b8',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {tick.label}
                      </span>
                    )}
                  </div>
                );
              })}

              {/* 标尺上的播放头顶部三角帽 */}
              <div
                style={{
                  position: 'absolute',
                  left: Math.max(0, Math.min(laneWidth - 1, playheadLeftPx)),
                  top: 0,
                  bottom: 0,
                  width: 0,
                  pointerEvents: 'none',
                  zIndex: 20,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: -5,
                    top: 0,
                    width: 10,
                    height: 8,
                    background: '#38bdf8',
                    clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* 2. 轨道内容区（左侧图层名 + 右侧条形时间线 + 贯穿播放头） */}
          <div style={{ display: 'flex', position: 'relative', minHeight: 28 }}>
            {/* 左列：前景覆层（按画面从上到下排序）+ 底层主视频 */}
            <div
              style={{
                width: LEFT_COL_WIDTH,
                flexShrink: 0,
                borderRight: '1px solid rgba(148, 163, 184, 0.14)',
                boxSizing: 'border-box',
                background: '#0b1120',
              }}
            >
              {/* Tracks 1..N: 覆层图层（顶层在上，底层在下） */}
              {getTopDownDisplayLayers(layers).map(({ layer }) => {
                const isSelected = layer.id === selectedLayerId;
                const isVisible = layer.enabled !== false;
                const { badge, title } = getLayerDisplayLabel(layer);
                const tc = getLayerTrackColor(layer);
                return (
                  <div
                    key={layer.id}
                    onClick={() => onSelectLayer(layer.id)}
                    style={{
                      height: 28,
                      padding: '0 8px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      borderBottom: '1px solid rgba(148, 163, 184, 0.08)',
                      background: isSelected ? `${tc.accent}1f` : 'transparent',
                      borderLeft: isSelected ? `2.5px solid ${tc.accent}` : '2.5px solid transparent',
                      cursor: 'pointer',
                      boxSizing: 'border-box',
                      opacity: isVisible ? 1 : 0.5,
                    }}
                    title={title}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateLayerProps(layer.id, { enabled: !isVisible });
                      }}
                      style={{
                        width: 18,
                        height: 18,
                        padding: 0,
                        background: 'transparent',
                        border: 'none',
                        color: isVisible ? tc.accent : '#475569',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                      title={isVisible ? '隐藏此图层' : '显示此图层'}
                    >
                      {isVisible ? <Eye size={12} /> : <EyeOff size={12} />}
                    </button>
                    <span
                      style={{
                        fontSize: 9,
                        padding: '0 4px',
                        height: 15,
                        lineHeight: '15px',
                        borderRadius: 3,
                        background: tc.badgeBg,
                        color: tc.badgeText,
                        border: `1px solid ${tc.accent}44`,
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {badge}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        color: isSelected ? '#f8fafc' : '#cbd5e1',
                        fontWeight: isSelected ? 600 : 400,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        flex: 1,
                      }}
                    >
                      {title}
                    </span>
                  </div>
                );
              })}

              {/* 底层：主视频（永远垫在所有覆层最下方） */}
              <div
                style={{
                  height: 28,
                  padding: '0 8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                  borderBottom: '1px solid rgba(148, 163, 184, 0.08)',
                  background: 'rgba(14, 165, 233, 0.06)',
                  fontSize: 11,
                  color: '#cbd5e1',
                }}
                title="底层分屏视频底片（位于所有前景覆层之下）"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                  <Film size={12} style={{ color: '#38bdf8', flexShrink: 0 }} />
                  <span
                    style={{
                      fontSize: 9,
                      padding: '0 3px',
                      height: 14,
                      lineHeight: '14px',
                      borderRadius: 3,
                      background: 'rgba(14, 165, 233, 0.16)',
                      color: '#7dd3fc',
                      border: '1px solid rgba(56, 189, 248, 0.3)',
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    底层
                  </span>
                  <span
                    style={{
                      fontWeight: 600,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    主视频
                  </span>
                </div>
                {isLongTrimmed && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateRow(activeRow.id, { longVideoStart: null, longVideoEnd: null })
                    }
                    className="ghost"
                    style={{
                      height: 18,
                      padding: '0 4px',
                      fontSize: 9.5,
                      color: '#94a3b8',
                      border: '1px solid rgba(148, 163, 184, 0.25)',
                      borderRadius: 3,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 2,
                    }}
                    title="重置主视频入出点裁切，恢复完整原片时长"
                  >
                    <RotateCcw size={9.5} />
                  </button>
                )}
              </div>
            </div>

            {/* 右列：时间轨道条区域 */}
            <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
              {/* Tracks 1..N: 覆层图层条（顶层在上，底层在下） */}
              {getTopDownDisplayLayers(layers).map(({ layer }) => {
                const isSelected = layer.id === selectedLayerId;
                const isVisible = layer.enabled !== false;
                const tc = getLayerTrackColor(layer);
                const isDraggingThis =
                  dragState &&
                  (dragState.kind === 'layer-move' ||
                    dragState.kind === 'layer-start' ||
                    dragState.kind === 'layer-end') &&
                  dragState.layerId === layer.id;

                const effStart = isDraggingThis ? dragState.draftStart : layer.start ?? 0;
                const rawEnd = isDraggingThis ? dragState.draftEnd : layer.end ?? null;
                const isToEnd = rawEnd == null;
                const effEnd = isToEnd ? safeDuration : Math.min(safeDuration, Math.max(effStart + 0.1, rawEnd));

                const leftPx = timeToPx(effStart, safeDuration, laneWidth);
                const rightPx = timeToPx(effEnd, safeDuration, laneWidth);
                const widthPx = Math.max(12, rightPx - leftPx);

                const timeLabel = isToEnd
                  ? `${effStart.toFixed(1)}s → 结尾`
                  : `${effStart.toFixed(1)}s – ${effEnd.toFixed(1)}s`;

                return (
                  <div
                    key={layer.id}
                    onClick={(e) => {
                      onSelectLayer(layer.id);
                      const rect = e.currentTarget.getBoundingClientRect();
                      onSeek(roundTimelineSec(pxToTime(e.clientX - rect.left, safeDuration, rect.width)));
                    }}
                    style={{
                      height: 28,
                      position: 'relative',
                      borderBottom: '1px solid rgba(148, 163, 184, 0.08)',
                      background: isSelected ? `${tc.accent}12` : 'transparent',
                      opacity: isVisible ? 1 : 0.45,
                    }}
                  >
                    <div
                      onPointerDown={(e) => startLayerDrag(e, layer, 'layer-move')}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectLayer(layer.id);
                      }}
                      style={{
                        position: 'absolute',
                        left: leftPx,
                        width: widthPx,
                        top: 4,
                        height: 20,
                        borderRadius: 4,
                        background: isSelected ? tc.clipBgSelected : tc.clipBg,
                        border: isSelected ? `1.5px solid ${tc.accent}` : `1px solid ${tc.clipBorder}`,
                        boxShadow: isSelected ? `0 0 8px ${tc.accent}45` : 'none',
                        borderRightStyle: isToEnd ? 'dashed' : 'solid',
                        cursor: isDraggingThis ? 'grabbing' : 'grab',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        boxSizing: 'border-box',
                        overflow: 'hidden',
                      }}
                      title={`${getLayerDisplayLabel(layer).title} (${timeLabel})：按住中部整体平移，拖拽左右两端调节起止时间，双击右端切换「至结尾」`}
                    >
                      {/* 左端入点手柄 */}
                      <div
                        onPointerDown={(e) => startLayerDrag(e, layer, 'layer-start')}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          width: 7,
                          height: '100%',
                          cursor: 'ew-resize',
                          background: isSelected ? tc.handleBgSelected : tc.handleBg,
                          flexShrink: 0,
                        }}
                        title="拖动调整出现入点 (start)"
                      />

                      <span
                        style={{
                          fontSize: 9.5,
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          color: isSelected ? '#ffffff' : tc.textColor,
                          fontWeight: isSelected ? 600 : 500,
                          padding: '0 5px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          pointerEvents: 'none',
                        }}
                      >
                        {timeLabel}
                      </span>

                      {/* 右端出点手柄（双击切换至结尾） */}
                      <div
                        onPointerDown={(e) => startLayerDrag(e, layer, 'layer-end')}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          onUpdateLayerProps(layer.id, {
                            end: isToEnd ? roundTimelineSec(safeDuration) : null,
                          });
                        }}
                        style={{
                          width: 7,
                          height: '100%',
                          cursor: 'ew-resize',
                          background: isSelected ? tc.handleBgSelected : tc.handleBg,
                          flexShrink: 0,
                        }}
                        title="拖动调整消失出点 (end)；双击切换「至结尾」"
                      />
                    </div>
                  </div>
                );
              })}

              {/* 底层：主视频轨道条 */}
              {(() => {
                const isDraggingMain =
                  dragState?.kind === 'main-start' || dragState?.kind === 'main-end';
                const dispStart = isDraggingMain ? dragState.draftStart : curLongStart;
                const dispEnd = isDraggingMain ? dragState.draftEnd : curLongEnd;

                // 若正在拖拽主视频入出点，按源视频比例实时映射预览宽度；静止时对齐合成时间线正片区间
                const barLeft = isDraggingMain
                  ? timeToPx(dispStart, sourceLongDur, laneWidth)
                  : timeToPx(mainTrackStartOnTimeline, safeDuration, laneWidth);
                const barRight = isDraggingMain
                  ? timeToPx(dispEnd, sourceLongDur, laneWidth)
                  : timeToPx(mainTrackEndOnTimeline, safeDuration, laneWidth);
                const barWidth = Math.max(14, barRight - barLeft);

                return (
                  <div
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      onSeek(roundTimelineSec(pxToTime(e.clientX - rect.left, safeDuration, rect.width)));
                    }}
                    style={{
                      height: 28,
                      position: 'relative',
                      borderBottom: '1px solid rgba(148, 163, 184, 0.08)',
                      background: 'rgba(15, 23, 42, 0.45)',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        left: barLeft,
                        width: barWidth,
                        top: 4,
                        height: 20,
                        borderRadius: 4,
                        background: 'rgba(14, 165, 233, 0.2)',
                        border: '1px solid rgba(56, 189, 248, 0.42)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        overflow: 'hidden',
                        boxSizing: 'border-box',
                      }}
                      title={
                        activeRow.longVideo
                          ? `主视频区间: ${dispStart.toFixed(1)}s ~ ${dispEnd.toFixed(1)}s (原片 ${sourceLongDur.toFixed(1)}s)，拖动两侧边缘可裁切主视频入出点`
                          : '尚未设置主视频'
                      }
                    >
                      {/* 左裁切手柄 */}
                      <div
                        onPointerDown={(e) => startMainTrimDrag(e, 'main-start')}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          width: 7,
                          height: '100%',
                          cursor: activeRow.longVideo ? 'ew-resize' : 'default',
                          background: 'rgba(56, 189, 248, 0.45)',
                          flexShrink: 0,
                        }}
                        title="拖动调整主视频入点 (longVideoStart)"
                      />
                      <span
                        style={{
                          fontSize: 10,
                          color: '#bae6fd',
                          padding: '0 6px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          pointerEvents: 'none',
                        }}
                      >
                        {activeRow.longVideo
                          ? isLongTrimmed || isDraggingMain
                            ? `源片裁切 ${dispStart.toFixed(1)}s – ${dispEnd.toFixed(1)}s / ${sourceLongDur.toFixed(1)}s`
                            : `完整主视频 (${(dispEnd - dispStart).toFixed(1)}s)`
                          : '待选主视频'}
                      </span>
                      {/* 右裁切手柄 */}
                      <div
                        onPointerDown={(e) => startMainTrimDrag(e, 'main-end')}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          width: 7,
                          height: '100%',
                          cursor: activeRow.longVideo ? 'ew-resize' : 'default',
                          background: 'rgba(56, 189, 248, 0.45)',
                          flexShrink: 0,
                        }}
                        title="拖动调整主视频出点 (longVideoEnd)"
                      />
                    </div>
                  </div>
                );
              })()}

              {layers.length === 0 && (
                <div
                  style={{
                    height: 26,
                    display: 'flex',
                    alignItems: 'center',
                    paddingLeft: 10,
                    fontSize: 10.5,
                    color: '#475569',
                  }}
                >
                  暂无覆层，可在右侧「覆层」面板点击 + 添加文字卡、邀约卡或媒体素材
                </div>
              )}

              {/* 磁吸辅助参考线 */}
              {snapLineLeftPx !== null && (
                <div
                  style={{
                    position: 'absolute',
                    left: snapLineLeftPx,
                    top: 0,
                    bottom: 0,
                    width: 1,
                    background: 'rgba(250, 204, 21, 0.75)',
                    pointerEvents: 'none',
                    zIndex: 18,
                  }}
                />
              )}

              {/* 贯穿所有轨道的播放头竖线 */}
              <div
                style={{
                  position: 'absolute',
                  left: Math.max(0, Math.min(laneWidth - 1, playheadLeftPx)),
                  top: 0,
                  bottom: 0,
                  width: 1.5,
                  background: '#38bdf8',
                  boxShadow: '0 0 6px rgba(56, 189, 248, 0.6)',
                  pointerEvents: 'none',
                  zIndex: 19,
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
