import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Film,
  Lock,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Unlock,
  X,
} from 'lucide-react';
import { Layer, MediaInfo, RenderSpec, Row } from '../../../shared/types.js';
import * as api from '../../api/index.js';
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
  onProbePaths?: (paths: string[]) => void;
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
    }
  | {
      kind: 'clip-dur';
      target: 'long' | 'short';
      segIdx: number;
      isLastSeg: boolean;
      startClientX: number;
      segStartOnTimeline: number;
      origDur: number;
      draftDur: number;
      snappedTo: number | null;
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
  onProbePaths,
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

  const isCustomDuration = typeof activeRow.duration === 'number' && activeRow.duration > 0;
  const [durationDraft, setDurationDraft] = useState<string>(() =>
    isCustomDuration ? String(activeRow.duration) : ''
  );
  const [durationFocused, setDurationFocused] = useState(false);
  const durationInputRef = useRef<HTMLInputElement | null>(null);
  const skipNextDurationBlurRef = useRef(false);

  useEffect(() => {
    if (!durationFocused) {
      setDurationDraft(isCustomDuration ? String(activeRow.duration) : '');
    }
  }, [activeRow.id, activeRow.duration, isCustomDuration, durationFocused]);

  const safeDuration = Math.max(0.5, duration || 10);

  const commitCustomDuration = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      onUpdateRow(activeRow.id, { duration: null });
      return;
    }
    const parsed = parseFloat(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDurationDraft(isCustomDuration ? String(activeRow.duration) : '');
      return;
    }
    const clamped = Math.min(600, Math.max(1, Number(parsed.toFixed(1))));
    setDurationDraft(String(clamped));
    onUpdateRow(activeRow.id, { duration: clamped });
  };

  const handleUnlockDuration = () => {
    const initial = Math.min(600, Math.max(1, Number(safeDuration.toFixed(1))));
    setDurationDraft(String(initial));
    onUpdateRow(activeRow.id, { duration: initial });
    window.requestAnimationFrame(() => {
      durationInputRef.current?.focus();
      durationInputRef.current?.select();
    });
  };

  const handleLockDuration = () => {
    setDurationFocused(false);
    setDurationDraft('');
    onUpdateRow(activeRow.id, { duration: null });
  };

  const [isMainTrackDragOver, setIsMainTrackDragOver] = useState(false);
  const [isShortTrackDragOver, setIsShortTrackDragOver] = useState(false);
  const longExtraClips = Array.isArray(activeRow.longExtraClips) ? activeRow.longExtraClips : [];
  const shortExtraClips = Array.isArray(activeRow.shortExtraClips) ? activeRow.shortExtraClips : [];
  const showShortTrack = spec.layout !== 'single';

  const appendMainExtraPaths = (paths: string[]) => {
    const valid = paths.map((p) => p.trim()).filter(Boolean);
    if (valid.length === 0) return;
    if (!activeRow.longVideo) {
      const [first, ...rest] = valid;
      const extras = rest.map((p, idx) => ({
        id: `lc-${Date.now()}-${idx}`,
        path: p,
        trimStart: null,
        trimEnd: null,
      }));
      onUpdateRow(activeRow.id, {
        longVideo: first,
        ...(extras.length > 0 ? { longExtraClips: extras } : {}),
      });
    } else {
      const added = valid.map((p, idx) => ({
        id: `lc-${Date.now()}-${idx}`,
        path: p,
        trimStart: null,
        trimEnd: null,
      }));
      onUpdateRow(activeRow.id, {
        longExtraClips: [...longExtraClips, ...added],
      });
    }
    onProbePaths?.(valid);
  };

  const handleAddMainExtraClips = async () => {
    const picked = await api.pickFiles({ kind: 'video', multiple: true });
    if (picked && picked.length > 0) {
      appendMainExtraPaths(picked);
    }
  };

  const appendShortExtraPaths = (paths: string[]) => {
    const valid = paths.map((p) => p.trim()).filter(Boolean);
    if (valid.length === 0) return;
    if (!activeRow.shortLoop) {
      const [first, ...rest] = valid;
      const extras = rest.map((p, idx) => ({
        id: `sc-${Date.now()}-${idx}`,
        path: p,
        trimStart: null,
        trimEnd: null,
      }));
      onUpdateRow(activeRow.id, {
        shortLoop: first,
        ...(extras.length > 0 ? { shortExtraClips: extras } : {}),
      });
    } else {
      const added = valid.map((p, idx) => ({
        id: `sc-${Date.now()}-${idx}`,
        path: p,
        trimStart: null,
        trimEnd: null,
      }));
      onUpdateRow(activeRow.id, {
        shortExtraClips: [...shortExtraClips, ...added],
      });
    }
    onProbePaths?.(valid);
  };

  const handleAddShortExtraClips = async () => {
    const picked = await api.pickFiles({ kind: 'video', multiple: true });
    if (picked && picked.length > 0) {
      appendShortExtraPaths(picked);
    }
  };

  const startClipDurDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    target: 'long' | 'short',
    segIdx: number,
    isLastSeg: boolean,
    segStartOnTimeline: number,
    origDur: number
  ) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragState({
      kind: 'clip-dur',
      target,
      segIdx,
      isLastSeg,
      startClientX: e.clientX,
      segStartOnTimeline,
      origDur: Math.max(0.2, origDur),
      draftDur: Math.max(0.2, origDur),
      snappedTo: null,
    });
  };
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

    if (curDrag.kind === 'clip-dur') {
      const deltaSec = (dx / Math.max(120, laneWidth)) * safeDuration;
      const snapThresholdSec = Math.max(0.08, (6 / Math.max(120, laneWidth)) * safeDuration);
      const targets = e.shiftKey ? [] : buildSnapTargets();
      const rawEnd = Math.max(curDrag.segStartOnTimeline + 0.5, curDrag.segStartOnTimeline + curDrag.origDur + deltaSec);
      const snapped = snapTimelineTime(rawEnd, targets, snapThresholdSec);
      const nextDur = Math.max(0.5, roundTimelineSec(snapped.time - curDrag.segStartOnTimeline));
      setDragState({
        ...curDrag,
        draftDur: nextDur,
        snappedTo: Math.abs(curDrag.segStartOnTimeline + nextDur - (snapped.snappedTo ?? -999)) < 0.05 ? snapped.snappedTo : null,
      });
      return;
    }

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

    if (curDrag.kind === 'clip-dur') {
      const nextDur = Math.max(0.5, roundTimelineSec(curDrag.draftDur));
      if (curDrag.target === 'short') {
        const shouldAutoAllLoop =
          curDrag.isLastSeg &&
          (activeRow.shortMultiMode || 'last-loop') === 'last-loop' &&
          curDrag.segStartOnTimeline + nextDur < mainTrackEndOnTimeline - 0.15;
        if (curDrag.segIdx === 0) {
          onUpdateRow(activeRow.id, {
            shortLoopPlayDuration: nextDur,
            ...(shouldAutoAllLoop ? { shortMultiMode: 'all-loop' } : {}),
          });
        } else {
          const nextExtras = shortExtraClips.map((c, idx) =>
            idx === curDrag.segIdx - 1 ? { ...c, playDuration: nextDur } : c
          );
          onUpdateRow(activeRow.id, {
            shortExtraClips: nextExtras,
            ...(shouldAutoAllLoop ? { shortMultiMode: 'all-loop' } : {}),
          });
        }
      } else {
        const shouldAutoAllLoop =
          curDrag.isLastSeg &&
          (activeRow.longMultiMode || 'all-loop') === 'last-loop' &&
          curDrag.segStartOnTimeline + nextDur < mainTrackEndOnTimeline - 0.15;
        if (curDrag.segIdx === 0) {
          onUpdateRow(activeRow.id, {
            longPlayDuration: nextDur,
            ...(shouldAutoAllLoop ? { longMultiMode: 'all-loop' } : {}),
          });
        } else {
          const nextExtras = longExtraClips.map((c, idx) =>
            idx === curDrag.segIdx - 1 ? { ...c, playDuration: nextDur } : c
          );
          onUpdateRow(activeRow.id, {
            longExtraClips: nextExtras,
            ...(shouldAutoAllLoop ? { longMultiMode: 'all-loop' } : {}),
          });
        }
      }
      setDragState(null);
      return;
    }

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
            {!isCustomDuration && (
              <span style={{ color: '#64748b', fontWeight: 400 }}>
                {' '}
                / {formatTimelineClock(safeDuration)}
              </span>
            )}
          </span>

          {/* 输出总时长锁：默认锁定跟随视频，点击解锁自定义输出秒数 */}
          {!isCustomDuration ? (
            <button
              type="button"
              onClick={handleUnlockDuration}
              style={{
                height: 21,
                padding: '0 6px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 10,
                fontWeight: 500,
                color: '#94a3b8',
                background: 'rgba(148, 163, 184, 0.08)',
                border: '1px solid rgba(148, 163, 184, 0.2)',
                borderRadius: 4,
                cursor: 'pointer',
                transform: 'none',
              }}
              title="输出总时长默认跟随视频；点击解锁自定义输出时长（如 30s）"
            >
              <Lock size={10} />
              <span>跟随视频</span>
            </button>
          ) : (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                height: 22,
                padding: '0 4px 0 2px',
                borderRadius: 4,
                background: 'rgba(245, 158, 11, 0.14)',
                border: '1px solid rgba(251, 191, 36, 0.45)',
              }}
            >
              <button
                type="button"
                onClick={handleLockDuration}
                style={{
                  width: 18,
                  height: 18,
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'transparent',
                  border: 'none',
                  borderRadius: 3,
                  color: '#fbbf24',
                  cursor: 'pointer',
                  transform: 'none',
                }}
                title="已解锁自定义输出时长；点击重新锁定，恢复跟随视频原时长"
              >
                <Unlock size={10} />
              </button>
              <input
                ref={durationInputRef}
                type="number"
                min={1}
                max={600}
                step={1}
                value={durationDraft}
                onFocus={() => setDurationFocused(true)}
                onBlur={() => {
                  setDurationFocused(false);
                  if (skipNextDurationBlurRef.current) {
                    skipNextDurationBlurRef.current = false;
                    return;
                  }
                  commitCustomDuration(durationDraft);
                }}
                onChange={(e) => setDurationDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitCustomDuration(durationDraft);
                    durationInputRef.current?.blur();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setDurationDraft(String(activeRow.duration));
                    durationInputRef.current?.blur();
                  }
                }}
                style={{
                  width: 42,
                  height: 17,
                  padding: '0 3px',
                  border: 'none',
                  borderRadius: 3,
                  background: 'rgba(15, 23, 42, 0.72)',
                  color: '#fde68a',
                  fontSize: 11,
                  fontWeight: 700,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  textAlign: 'right',
                  outline: 'none',
                }}
                title="自定义输出总时长（1~600 秒），回车确认"
              />
              <span
                style={{
                  fontSize: 10,
                  color: '#fbbf24',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  paddingRight: 2,
                }}
              >
                s
              </span>
              {[15, 30, 60].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                  }}
                  onClick={() => {
                    skipNextDurationBlurRef.current = true;
                    setDurationDraft(String(sec));
                    onUpdateRow(activeRow.id, { duration: sec });
                    setDurationFocused(false);
                    if (document.activeElement === durationInputRef.current) {
                      durationInputRef.current?.blur();
                    } else {
                      skipNextDurationBlurRef.current = false;
                    }
                  }}
                  style={{
                    height: 16,
                    padding: '0 4px',
                    fontSize: 9.5,
                    fontWeight: 600,
                    color: activeRow.duration === sec ? '#0f172a' : '#fde68a',
                    background:
                      activeRow.duration === sec ? '#fbbf24' : 'rgba(15, 23, 42, 0.55)',
                    border: '1px solid rgba(251, 191, 36, 0.35)',
                    borderRadius: 3,
                    cursor: 'pointer',
                    transform: 'none',
                  }}
                  title={`一键设为 ${sec} 秒`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          )}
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
            maxHeight: 214,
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
              <span>轨道 ({layers.length + (showShortTrack ? 2 : 1)})</span>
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
                    {longExtraClips.length > 0 ? `主视频 (${longExtraClips.length + 1}段)` : '主视频'}
                  </span>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => void handleAddMainExtraClips()}
                    className="ghost"
                    style={{
                      width: 18,
                      height: 18,
                      padding: 0,
                      color: '#38bdf8',
                      border: '1px solid rgba(56, 189, 248, 0.35)',
                      background: 'rgba(56, 189, 248, 0.1)',
                      borderRadius: 3,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: 'none',
                    }}
                    title="添加主视频拼接片段（也可直接把视频拖进主视频轨）"
                  >
                    <Plus size={11} />
                  </button>
                  {isLongTrimmed && longExtraClips.length === 0 && (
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
                        transform: 'none',
                      }}
                      title="重置主视频入出点裁切，恢复完整原片时长"
                    >
                      <RotateCcw size={9.5} />
                    </button>
                  )}
                </div>
              </div>

              {/* 底层：副视频（非单屏排版自动显示，支持 + 追加多片段与拖放） */}
              {showShortTrack && (
                <div
                  style={{
                    height: 28,
                    padding: '0 8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                    borderBottom: '1px solid rgba(148, 163, 184, 0.08)',
                    background: 'rgba(20, 184, 166, 0.07)',
                    fontSize: 11,
                    color: '#cbd5e1',
                  }}
                  title="底层副视频轨（支持多片段拼接、拖动边缘拉长循环时长）"
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                    <Film size={12} style={{ color: '#2dd4bf', flexShrink: 0 }} />
                    <span
                      style={{
                        fontSize: 9,
                        padding: '0 3px',
                        height: 14,
                        lineHeight: '14px',
                        borderRadius: 3,
                        background: 'rgba(20, 184, 166, 0.16)',
                        color: '#5eead4',
                        border: '1px solid rgba(45, 212, 191, 0.3)',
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
                      {shortExtraClips.length > 0
                        ? `副视频 (${shortExtraClips.length + 1}段)`
                        : '副视频'}
                    </span>
                  </div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={() => void handleAddShortExtraClips()}
                      className="ghost"
                      style={{
                        width: 18,
                        height: 18,
                        padding: 0,
                        color: '#2dd4bf',
                        border: '1px solid rgba(45, 212, 191, 0.35)',
                        background: 'rgba(20, 184, 166, 0.12)',
                        borderRadius: 3,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        transform: 'none',
                      }}
                      title="添加副视频拼接片段（也可直接把视频拖进副视频轨）"
                    >
                      <Plus size={11} />
                    </button>
                  </div>
                </div>
              )}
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

                const clipSpan = Math.max(0.1, dispEnd - dispStart);
                const mainTimelinePlaySec = Math.max(
                  0.1,
                  mainTrackEndOnTimeline - mainTrackStartOnTimeline
                );
                const isMainLooping =
                  Boolean(activeRow.longVideo) &&
                  !spec.long.info?.isImage &&
                  !isDraggingMain &&
                  mainTimelinePlaySec > clipSpan + 0.05;
                const loopCycleMarkers: number[] = [];
                if (isMainLooping && clipSpan >= 0.5) {
                  for (let tMark = clipSpan; tMark < mainTimelinePlaySec - 0.1; tMark += clipSpan) {
                    loopCycleMarkers.push((tMark / mainTimelinePlaySec) * 100);
                    if (loopCycleMarkers.length >= 24) break;
                  }
                }

                const hasLongMulti =
                  Boolean(spec.long.extraClips && spec.long.extraClips.length > 0) && !isDraggingMain;

                const mainDropProps = {
                  onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isMainTrackDragOver) setIsMainTrackDragOver(true);
                  },
                  onDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
                    e.stopPropagation();
                    setIsMainTrackDragOver(false);
                  },
                  onDrop: (e: React.DragEvent<HTMLDivElement>) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsMainTrackDragOver(false);
                    const dropped = api.pathsFromDroppedFiles(e.dataTransfer.files);
                    if (dropped.length > 0) {
                      appendMainExtraPaths(dropped);
                    }
                  },
                };

                if (hasLongMulti && spec.long.extraClips) {
                  const multiMode = spec.long.multiMode || 'all-loop';
                  const dragLongSeg =
                    dragState?.kind === 'clip-dur' && dragState.target === 'long'
                      ? dragState
                      : null;
                  const segs = [
                    {
                      id: '__primary__',
                      extraIdx: -1,
                      label: `段1`,
                      name: activeRow.longVideo.split(/[\\/]/).pop() || '段1',
                      dur:
                        dragLongSeg?.segIdx === 0
                          ? dragLongSeg.draftDur
                          : Math.max(0.2, spec.long.playDuration ?? spec.long.snippetDur ?? clipSpan),
                    },
                    ...spec.long.extraClips.map((ec, idx) => ({
                      id: ec.id,
                      extraIdx: idx,
                      label: `段${idx + 2}`,
                      name: ec.path.split(/[\\/]/).pop() || `段${idx + 2}`,
                      dur:
                        dragLongSeg?.segIdx === idx + 1
                          ? dragLongSeg.draftDur
                          : Math.max(0.2, ec.playDuration ?? ec.snippetDur),
                    })),
                  ];

                  // 展开成时间线上的可见分段块（主周期实色 + 超长自动循环半透明虚影块）
                  const blocks: Array<{
                    key: string;
                    start: number;
                    end: number;
                    segIdx: number;
                    extraIdx: number;
                    isLastSeg: boolean;
                    label: string;
                    name: string;
                    isGhost: boolean;
                  }> = [];
                  let cursor = mainTrackStartOnTimeline;
                  const maxEnd = mainTrackEndOnTimeline;
                  let round = 0;
                  while (cursor < maxEnd - 0.02 && blocks.length < 40) {
                    if (multiMode === 'last-loop' && round > 0) {
                      const lastSeg = segs[segs.length - 1];
                      blocks.push({
                        key: `ghost-last-${round}`,
                        start: cursor,
                        end: maxEnd,
                        segIdx: segs.length - 1,
                        extraIdx: -1,
                        isLastSeg: true,
                        label: `↻ ${lastSeg.label}循环`,
                        name: `${lastSeg.name} (循环补满)`,
                        isGhost: true,
                      });
                      break;
                    }
                    for (let i = 0; i < segs.length && cursor < maxEnd - 0.02; i++) {
                      const seg = segs[i];
                      const isLastInSeq = i === segs.length - 1;
                      const forceFillLast =
                        multiMode === 'last-loop' &&
                        isLastInSeq &&
                        !(dragLongSeg?.segIdx === i);
                      const segEnd = forceFillLast ? maxEnd : Math.min(maxEnd, cursor + seg.dur);
                      blocks.push({
                        key: `${seg.id}-r${round}`,
                        start: cursor,
                        end: segEnd,
                        segIdx: i,
                        extraIdx: round === 0 ? seg.extraIdx : -1,
                        isLastSeg: isLastInSeq,
                        label: round === 0 ? seg.label : `↻ ${seg.label}`,
                        name: seg.name,
                        isGhost: round > 0,
                      });
                      cursor = segEnd;
                    }
                    round++;
                  }

                  const palette = [
                    { bg: 'rgba(14, 165, 233, 0.28)', border: 'rgba(56, 189, 248, 0.6)', tx: '#e0f2fe' },
                    { bg: 'rgba(99, 102, 241, 0.28)', border: 'rgba(129, 140, 248, 0.6)', tx: '#e0e7ff' },
                    { bg: 'rgba(20, 184, 166, 0.28)', border: 'rgba(45, 212, 191, 0.6)', tx: '#ccfbf1' },
                    { bg: 'rgba(245, 158, 11, 0.26)', border: 'rgba(251, 191, 36, 0.6)', tx: '#fef3c7' },
                  ];

                  return (
                    <div
                      {...mainDropProps}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        onSeek(
                          roundTimelineSec(pxToTime(e.clientX - rect.left, safeDuration, rect.width))
                        );
                      }}
                      style={{
                        height: 28,
                        position: 'relative',
                        borderBottom: '1px solid rgba(148, 163, 184, 0.08)',
                        background: isMainTrackDragOver
                          ? 'rgba(56, 189, 248, 0.22)'
                          : 'rgba(15, 23, 42, 0.45)',
                        outline: isMainTrackDragOver ? '1px dashed #38bdf8' : 'none',
                      }}
                    >
                      {blocks.map((blk) => {
                        const leftPx = timeToPx(blk.start, safeDuration, laneWidth);
                        const rightPx = timeToPx(blk.end, safeDuration, laneWidth);
                        const wPx = Math.max(10, rightPx - leftPx - 1);
                        const pal = palette[blk.segIdx % palette.length];
                        const durText = (blk.end - blk.start).toFixed(1);
                        return (
                          <div
                            key={blk.key}
                            style={{
                              position: 'absolute',
                              left: leftPx,
                              width: wPx,
                              top: 4,
                              height: 20,
                              borderRadius: 4,
                              background: blk.isGhost ? 'rgba(245, 158, 11, 0.12)' : pal.bg,
                              border: blk.isGhost
                                ? '1px dashed rgba(251, 191, 36, 0.45)'
                                : `1px solid ${pal.border}`,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: blk.isGhost ? '0 4px' : '0 0 0 4px',
                              overflow: 'hidden',
                              boxSizing: 'border-box',
                            }}
                            title={`${blk.label}: ${blk.name} (${blk.start.toFixed(1)}s – ${blk.end.toFixed(1)}s, 共 ${durText}s)${blk.isGhost ? '' : '；拖动右边缘调整循环停留秒数，双击重置'}`}
                          >
                            <span
                              style={{
                                fontSize: 9.5,
                                color: blk.isGhost ? '#fde68a' : pal.tx,
                                fontWeight: blk.isGhost ? 400 : 600,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                pointerEvents: 'none',
                                flex: 1,
                              }}
                            >
                              {wPx > 52 ? `${blk.label} · ${durText}s` : blk.label}
                            </span>
                            {blk.extraIdx >= 0 && wPx > 36 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const next = longExtraClips.filter((_, i) => i !== blk.extraIdx);
                                  onUpdateRow(activeRow.id, { longExtraClips: next });
                                }}
                                style={{
                                  width: 14,
                                  height: 14,
                                  padding: 0,
                                  border: 'none',
                                  borderRadius: 3,
                                  background: 'rgba(15, 23, 42, 0.45)',
                                  color: '#cbd5e1',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                  marginRight: 2,
                                  transform: 'none',
                                }}
                                title={`移除 ${blk.label} (${blk.name})`}
                              >
                                <X size={9} />
                              </button>
                            )}
                            {!blk.isGhost && (
                              <div
                                onPointerDown={(e) =>
                                  startClipDurDrag(
                                    e,
                                    'long',
                                    blk.segIdx,
                                    blk.isLastSeg,
                                    blk.start,
                                    blk.end - blk.start
                                  )
                                }
                                onClick={(e) => e.stopPropagation()}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  if (blk.segIdx === 0) {
                                    onUpdateRow(activeRow.id, { longPlayDuration: null });
                                  } else {
                                    const next = longExtraClips.map((c, i) =>
                                      i === blk.segIdx - 1 ? { ...c, playDuration: null } : c
                                    );
                                    onUpdateRow(activeRow.id, { longExtraClips: next });
                                  }
                                }}
                                style={{
                                  width: 6,
                                  height: '100%',
                                  cursor: 'ew-resize',
                                  background: pal.border,
                                  flexShrink: 0,
                                }}
                                title="拖动右边缘调整本段循环停留秒数；双击恢复自然时长"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                }

                return (
                  <div
                    {...mainDropProps}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      onSeek(roundTimelineSec(pxToTime(e.clientX - rect.left, safeDuration, rect.width)));
                    }}
                    style={{
                      height: 28,
                      position: 'relative',
                      borderBottom: '1px solid rgba(148, 163, 184, 0.08)',
                      background: isMainTrackDragOver
                        ? 'rgba(56, 189, 248, 0.22)'
                        : 'rgba(15, 23, 42, 0.45)',
                      outline: isMainTrackDragOver ? '1px dashed #38bdf8' : 'none',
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
                        background: isMainLooping
                          ? 'rgba(245, 158, 11, 0.18)'
                          : 'rgba(14, 165, 233, 0.2)',
                        border: `1px solid ${
                          isMainLooping ? 'rgba(251, 191, 36, 0.45)' : 'rgba(56, 189, 248, 0.42)'
                        }`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        overflow: 'hidden',
                        boxSizing: 'border-box',
                      }}
                      title={
                        activeRow.longVideo
                          ? isMainLooping
                            ? `主视频原片 ${clipSpan.toFixed(1)}s，将自动循环至 ${mainTimelinePlaySec.toFixed(1)}s（拖动两侧边缘仍可裁切入出点）`
                            : `主视频区间: ${dispStart.toFixed(1)}s ~ ${dispEnd.toFixed(1)}s (原片 ${sourceLongDur.toFixed(1)}s)，拖动两侧边缘可裁切主视频入出点`
                          : '尚未设置主视频'
                      }
                    >
                      {loopCycleMarkers.map((pct, idx) => (
                        <div
                          key={idx}
                          style={{
                            position: 'absolute',
                            left: `${pct}%`,
                            top: 2,
                            bottom: 2,
                            borderLeft: '1px dashed rgba(251, 191, 36, 0.5)',
                            pointerEvents: 'none',
                          }}
                        />
                      ))}
                      {/* 左裁切手柄 */}
                      <div
                        onPointerDown={(e) => startMainTrimDrag(e, 'main-start')}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          width: 7,
                          height: '100%',
                          cursor: activeRow.longVideo ? 'ew-resize' : 'default',
                          background: isMainLooping
                            ? 'rgba(251, 191, 36, 0.48)'
                            : 'rgba(56, 189, 248, 0.45)',
                          flexShrink: 0,
                          position: 'relative',
                          zIndex: 1,
                        }}
                        title="拖动调整主视频入点 (longVideoStart)"
                      />
                      <span
                        style={{
                          fontSize: 10,
                          color: isMainLooping ? '#fde68a' : '#bae6fd',
                          padding: '0 6px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          pointerEvents: 'none',
                          position: 'relative',
                          zIndex: 1,
                        }}
                      >
                        {activeRow.longVideo
                          ? isMainLooping
                            ? `主视频 ${clipSpan.toFixed(1)}s ↻ 自动循环至 ${mainTimelinePlaySec.toFixed(1)}s`
                            : isLongTrimmed || isDraggingMain
                            ? `源片裁切 ${dispStart.toFixed(1)}s – ${dispEnd.toFixed(1)}s / ${sourceLongDur.toFixed(1)}s`
                            : `完整主视频 (${clipSpan.toFixed(1)}s)`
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
                          background: isMainLooping
                            ? 'rgba(251, 191, 36, 0.48)'
                            : 'rgba(56, 189, 248, 0.45)',
                          flexShrink: 0,
                          position: 'relative',
                          zIndex: 1,
                        }}
                        title="拖动调整主视频出点 (longVideoEnd)"
                      />
                    </div>
                  </div>
                );
              })()}

              {/* 底层：副视频轨道条（非单屏排版自动显示：开场 + 正文循环/多片段拖拽拉长 + 收尾） */}
              {showShortTrack &&
                (() => {
                  const loopSpec = spec.short.loop;
                  const shortExtras = spec.short.extraClips || [];
                  const hasShortMulti = shortExtras.length > 0;
                  const loopStartSec = introSec;
                  const loopEndSec = Math.max(loopStartSec, safeDuration - outroSec);
                  const loopTotalSec = Math.max(0.1, loopEndSec - loopStartSec);
                  const shortSnipDur = Math.max(
                    0.2,
                    loopSpec.snippetDur ?? (loopSpec.info?.durationSec || 5)
                  );
                  const shortDropProps = {
                    onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!isShortTrackDragOver) setIsShortTrackDragOver(true);
                    },
                    onDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
                      e.stopPropagation();
                      setIsShortTrackDragOver(false);
                    },
                    onDrop: (e: React.DragEvent<HTMLDivElement>) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsShortTrackDragOver(false);
                      const dropped = api.pathsFromDroppedFiles(e.dataTransfer.files);
                      if (dropped.length > 0) {
                        appendShortExtraPaths(dropped);
                      }
                    },
                  };

                  const shortPalette = [
                    { bg: 'rgba(20, 184, 166, 0.28)', border: 'rgba(45, 212, 191, 0.6)', tx: '#ccfbf1' },
                    { bg: 'rgba(16, 185, 129, 0.28)', border: 'rgba(52, 211, 153, 0.6)', tx: '#d1fae5' },
                    { bg: 'rgba(6, 182, 212, 0.28)', border: 'rgba(34, 211, 238, 0.6)', tx: '#cffafe' },
                    { bg: 'rgba(139, 92, 246, 0.28)', border: 'rgba(167, 139, 250, 0.6)', tx: '#ede9fe' },
                  ];

                  const dragShortSeg =
                    dragState?.kind === 'clip-dur' && dragState.target === 'short'
                      ? dragState
                      : null;

                  // 构造多片段块（如有）
                  const multiBlocks: Array<{
                    key: string;
                    start: number;
                    end: number;
                    segIdx: number;
                    extraIdx: number;
                    isLastSeg: boolean;
                    label: string;
                    name: string;
                    isGhost: boolean;
                  }> = [];

                  if (hasShortMulti) {
                    const multiMode = spec.short.multiMode || 'last-loop';
                    const segs = [
                      {
                        id: '__short_primary__',
                        extraIdx: -1,
                        label: '段1',
                        name: activeRow.shortLoop.split(/[\\/]/).pop() || '段1',
                        dur:
                          dragShortSeg?.segIdx === 0
                            ? dragShortSeg.draftDur
                            : Math.max(0.2, loopSpec.playDuration ?? shortSnipDur),
                      },
                      ...shortExtras.map((ec, idx) => ({
                        id: ec.id,
                        extraIdx: idx,
                        label: `段${idx + 2}`,
                        name: ec.path.split(/[\\/]/).pop() || `段${idx + 2}`,
                        dur:
                          dragShortSeg?.segIdx === idx + 1
                            ? dragShortSeg.draftDur
                            : Math.max(0.2, ec.playDuration ?? ec.snippetDur),
                      })),
                    ];
                    let cursor = loopStartSec;
                    let round = 0;
                    while (cursor < loopEndSec - 0.02 && multiBlocks.length < 40) {
                      if (multiMode === 'last-loop' && round > 0) {
                        const lastSeg = segs[segs.length - 1];
                        multiBlocks.push({
                          key: `short-ghost-last-${round}`,
                          start: cursor,
                          end: loopEndSec,
                          segIdx: segs.length - 1,
                          extraIdx: -1,
                          isLastSeg: true,
                          label: `↻ ${lastSeg.label}循环`,
                          name: `${lastSeg.name} (循环补满)`,
                          isGhost: true,
                        });
                        break;
                      }
                      for (let i = 0; i < segs.length && cursor < loopEndSec - 0.02; i++) {
                        const seg = segs[i];
                        const isLastInSeq = i === segs.length - 1;
                        const forceFillLast =
                          multiMode === 'last-loop' &&
                          isLastInSeq &&
                          !(dragShortSeg?.segIdx === i);
                        const segEnd = forceFillLast
                          ? loopEndSec
                          : Math.min(loopEndSec, cursor + seg.dur);
                        multiBlocks.push({
                          key: `s-${seg.id}-r${round}`,
                          start: cursor,
                          end: segEnd,
                          segIdx: i,
                          extraIdx: round === 0 ? seg.extraIdx : -1,
                          isLastSeg: isLastInSeq,
                          label: round === 0 ? seg.label : `↻ ${seg.label}`,
                          name: seg.name,
                          isGhost: round > 0,
                        });
                        cursor = segEnd;
                      }
                      round++;
                    }
                  }

                  // 单片段循环虚线刻度
                  const singleCycleMarkers: number[] = [];
                  if (
                    !hasShortMulti &&
                    activeRow.shortLoop &&
                    !loopSpec.info?.isImage &&
                    shortSnipDur >= 0.5 &&
                    loopTotalSec > shortSnipDur + 0.05
                  ) {
                    for (let tMark = shortSnipDur; tMark < loopTotalSec - 0.1; tMark += shortSnipDur) {
                      singleCycleMarkers.push((tMark / loopTotalSec) * 100);
                      if (singleCycleMarkers.length >= 24) break;
                    }
                  }

                  const loopLeftPx = timeToPx(loopStartSec, safeDuration, laneWidth);
                  const loopRightPx = timeToPx(loopEndSec, safeDuration, laneWidth);
                  const loopWidthPx = Math.max(12, loopRightPx - loopLeftPx);
                  const shortModeTag = loopSpec.loopMode === 'pingpong' ? '往返乒乓' : '自动循环';

                  return (
                    <div
                      {...shortDropProps}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        onSeek(
                          roundTimelineSec(pxToTime(e.clientX - rect.left, safeDuration, rect.width))
                        );
                      }}
                      style={{
                        height: 28,
                        position: 'relative',
                        borderBottom: '1px solid rgba(148, 163, 184, 0.08)',
                        background: isShortTrackDragOver
                          ? 'rgba(45, 212, 191, 0.22)'
                          : 'rgba(15, 23, 42, 0.42)',
                        outline: isShortTrackDragOver ? '1px dashed #2dd4bf' : 'none',
                      }}
                    >
                      {/* 前置开场段 */}
                      {introSec > 0.05 && (
                        <div
                          style={{
                            position: 'absolute',
                            left: 0,
                            width: Math.max(10, timeToPx(introSec, safeDuration, laneWidth) - 1),
                            top: 4,
                            height: 20,
                            borderRadius: 4,
                            background: 'rgba(168, 85, 247, 0.26)',
                            border: '1px solid rgba(192, 132, 252, 0.55)',
                            display: 'flex',
                            alignItems: 'center',
                            padding: '0 5px',
                            overflow: 'hidden',
                            boxSizing: 'border-box',
                          }}
                          title={`前置开场 (${introSec.toFixed(1)}s)`}
                        >
                          <span
                            style={{
                              fontSize: 9.5,
                              color: '#e9d5ff',
                              fontWeight: 600,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              pointerEvents: 'none',
                            }}
                          >
                            开场 {introSec.toFixed(1)}s
                          </span>
                        </div>
                      )}

                      {/* 正文：多片段色块或单片段循环条 */}
                      {hasShortMulti ? (
                        multiBlocks.map((blk) => {
                          const leftPx = timeToPx(blk.start, safeDuration, laneWidth);
                          const rightPx = timeToPx(blk.end, safeDuration, laneWidth);
                          const wPx = Math.max(10, rightPx - leftPx - 1);
                          const pal = shortPalette[blk.segIdx % shortPalette.length];
                          const durText = (blk.end - blk.start).toFixed(1);
                          return (
                            <div
                              key={blk.key}
                              style={{
                                position: 'absolute',
                                left: leftPx,
                                width: wPx,
                                top: 4,
                                height: 20,
                                borderRadius: 4,
                                background: blk.isGhost ? 'rgba(245, 158, 11, 0.12)' : pal.bg,
                                border: blk.isGhost
                                  ? '1px dashed rgba(251, 191, 36, 0.45)'
                                  : `1px solid ${pal.border}`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: blk.isGhost ? '0 4px' : '0 0 0 4px',
                                overflow: 'hidden',
                                boxSizing: 'border-box',
                              }}
                              title={`${blk.label}: ${blk.name} (${blk.start.toFixed(1)}s – ${blk.end.toFixed(1)}s, 共 ${durText}s)${blk.isGhost ? '' : '；拖动右边缘拉长/缩短循环停留秒数，双击重置'}`}
                            >
                              <span
                                style={{
                                  fontSize: 9.5,
                                  color: blk.isGhost ? '#fde68a' : pal.tx,
                                  fontWeight: blk.isGhost ? 400 : 600,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  pointerEvents: 'none',
                                  flex: 1,
                                }}
                              >
                                {wPx > 52 ? `${blk.label} · ${durText}s` : blk.label}
                              </span>
                              {blk.extraIdx >= 0 && wPx > 36 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const next = shortExtraClips.filter(
                                      (_, i) => i !== blk.extraIdx
                                    );
                                    onUpdateRow(activeRow.id, { shortExtraClips: next });
                                  }}
                                  style={{
                                    width: 14,
                                    height: 14,
                                    padding: 0,
                                    border: 'none',
                                    borderRadius: 3,
                                    background: 'rgba(15, 23, 42, 0.45)',
                                    color: '#cbd5e1',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                    marginRight: 2,
                                    transform: 'none',
                                  }}
                                  title={`移除 ${blk.label} (${blk.name})`}
                                >
                                  <X size={9} />
                                </button>
                              )}
                              {!blk.isGhost && (
                                <div
                                  onPointerDown={(e) =>
                                    startClipDurDrag(
                                      e,
                                      'short',
                                      blk.segIdx,
                                      blk.isLastSeg,
                                      blk.start,
                                      blk.end - blk.start
                                    )
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                  onDoubleClick={(e) => {
                                    e.stopPropagation();
                                    if (blk.segIdx === 0) {
                                      onUpdateRow(activeRow.id, { shortLoopPlayDuration: null });
                                    } else {
                                      const next = shortExtraClips.map((c, i) =>
                                        i === blk.segIdx - 1 ? { ...c, playDuration: null } : c
                                      );
                                      onUpdateRow(activeRow.id, { shortExtraClips: next });
                                    }
                                  }}
                                  style={{
                                    width: 6,
                                    height: '100%',
                                    cursor: 'ew-resize',
                                    background: pal.border,
                                    flexShrink: 0,
                                  }}
                                  title="拖动右边缘拉长/缩短本段循环秒数；双击恢复素材原长"
                                />
                              )}
                            </div>
                          );
                        })
                      ) : (
                        <div
                          style={{
                            position: 'absolute',
                            left: loopLeftPx,
                            width: loopWidthPx,
                            top: 4,
                            height: 20,
                            borderRadius: 4,
                            background: activeRow.shortLoop
                              ? 'rgba(20, 184, 166, 0.2)'
                              : 'rgba(148, 163, 184, 0.08)',
                            border: activeRow.shortLoop
                              ? '1px solid rgba(45, 212, 191, 0.45)'
                              : '1px dashed rgba(148, 163, 184, 0.25)',
                            display: 'flex',
                            alignItems: 'center',
                            padding: '0 6px',
                            overflow: 'hidden',
                            boxSizing: 'border-box',
                          }}
                          title={
                            activeRow.shortLoop
                              ? `副视频 ${shortSnipDur.toFixed(1)}s（${shortModeTag}至 ${loopTotalSec.toFixed(1)}s）；点左侧 + 或拖入视频可追加多片段`
                              : '待选副视频（点左侧 + 或直接拖入视频）'
                          }
                        >
                          {singleCycleMarkers.map((pct, idx) => (
                            <div
                              key={idx}
                              style={{
                                position: 'absolute',
                                left: `${pct}%`,
                                top: 2,
                                bottom: 2,
                                borderLeft: '1px dashed rgba(45, 212, 191, 0.45)',
                                pointerEvents: 'none',
                              }}
                            />
                          ))}
                          <span
                            style={{
                              fontSize: 10,
                              color: activeRow.shortLoop ? '#99f6e4' : '#64748b',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              pointerEvents: 'none',
                              position: 'relative',
                              zIndex: 1,
                            }}
                          >
                            {activeRow.shortLoop
                              ? loopSpec.info?.isImage
                                ? `副图片 (${loopTotalSec.toFixed(1)}s)`
                                : loopTotalSec > shortSnipDur + 0.05
                                ? `副视频 ${shortSnipDur.toFixed(1)}s ↻ ${shortModeTag}至 ${loopTotalSec.toFixed(1)}s`
                                : `副视频 (${shortSnipDur.toFixed(1)}s)`
                              : '待选副视频（点左侧 + 或拖入视频）'}
                          </span>
                        </div>
                      )}

                      {/* 后置收尾段 */}
                      {outroSec > 0.05 && (
                        <div
                          style={{
                            position: 'absolute',
                            left: timeToPx(loopEndSec, safeDuration, laneWidth) + 1,
                            width: Math.max(
                              10,
                              laneWidth - timeToPx(loopEndSec, safeDuration, laneWidth) - 1
                            ),
                            top: 4,
                            height: 20,
                            borderRadius: 4,
                            background: 'rgba(244, 63, 94, 0.24)',
                            border: '1px solid rgba(251, 113, 133, 0.55)',
                            display: 'flex',
                            alignItems: 'center',
                            padding: '0 5px',
                            overflow: 'hidden',
                            boxSizing: 'border-box',
                          }}
                          title={`后置收尾 (${outroSec.toFixed(1)}s)`}
                        >
                          <span
                            style={{
                              fontSize: 9.5,
                              color: '#fecdd3',
                              fontWeight: 600,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              pointerEvents: 'none',
                            }}
                          >
                            收尾 {outroSec.toFixed(1)}s
                          </span>
                        </div>
                      )}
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
                  暂无图层，可在右侧「图层」页点击 + 添加文字卡、邀约卡或图片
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
