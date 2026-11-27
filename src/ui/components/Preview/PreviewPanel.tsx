import React, { useEffect, useMemo, useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import { useShallow } from 'zustand/react/shallow';
import { getRowLayers } from '../../../shared/row-layers.js';
import { isVideoMediaPath } from '../../../shared/media-layer.js';
import { useStore } from '../../store/index.js';
import { resolveRow } from '../../../shared/resolve.js';
import {
  compactSubVideoSlotsAfterTreeChange,
  DEFAULT_GRID_LAYOUT,
  resolveLayerY,
  splitGridLeaf,
  splitPxFor,
} from '../../../shared/layout.js';
import { CanvasRatio, GridNode, Row } from '../../../shared/types.js';
import { WatermarkOverlay } from '../WatermarkOverlay.js';
import { QuickLayerHud } from './QuickLayerHud.js';
import { getEnhanceCssFilter } from '../../../shared/video-enhance.js';
import * as api from '../../api/index.js';
import { PreviewLayerOverlays } from './PreviewLayerOverlays.js';
import { StageFxLayer } from './StageFxLayer.js';
import { computeStageLayer } from '../../../shared/stage-segments.js';
import { PreviewTopToolbar } from './PreviewTopToolbar.js';
import { PreviewTransportBar } from './PreviewTransportBar.js';
import { LayerTimeline } from './LayerTimeline.js';
import { ShortVideoStack } from './ShortVideoStack.js';
import { usePreviewPlaybackController } from './usePreviewPlaybackController.js';
import { usePreviewLayerDrag } from './usePreviewLayerDrag.js';
import { FramingSlotType, GridStage, roleToRowField } from './stages/GridStage.js';
import { PipStage } from './stages/PipStage.js';
import { DuetStage } from './stages/DuetStage.js';
import { SplitStage } from './stages/SplitStage.js';
import {
  SafeZoneMode,
  SafeZoneOverlay,
  SAFE_ZONE_STORAGE_KEY,
  nextSafeZoneMode,
  readSafeZoneMode,
} from './SafeZoneOverlay.js';
import './preview-hover.css';
import { PREVIEW_CMD_EVENT, PreviewCommand } from './previewCommands.js';

interface PreviewPanelProps {
  hideTopHeader?: boolean;
}

export const PreviewPanel: React.FC<PreviewPanelProps> = ({ hideTopHeader }) => {
  const {
    project,
    watermarks,
    activeTabId,
    activeRowId,
    selectedLayerId,
    setSelectedLayerId,
    presets,
    probeMap,
    previewTime,
    setPreviewTime,
    updateRow,
    probePaths,
    updateProbeInfo,
    previewLocked,
    togglePreviewLock,
    quickShuffleSubVideos,
    excludeSubVideo,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      watermarks: s.watermarks,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      selectedLayerId: s.selectedLayerId,
      setSelectedLayerId: s.setSelectedLayerId,
      presets: s.presets,
      probeMap: s.probeMap,
      previewTime: s.previewTime,
      setPreviewTime: s.setPreviewTime,
      updateRow: s.updateRow,
      probePaths: s.probePaths,
      updateProbeInfo: s.updateProbeInfo,
      previewLocked: s.previewLocked,
      togglePreviewLock: s.togglePreviewLock,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
      excludeSubVideo: s.excludeSubVideo,
    }))
  );

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow = currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];
  const defaults = project.defaults;

  const [showGuides, setShowGuides] = useState<boolean>(() => {
    try {
      return localStorage.getItem('preview_show_guides') !== 'false';
    } catch {
      return true;
    }
  });
  const [showLayers, setShowLayers] = useState<boolean>(() => {
    try {
      return localStorage.getItem('preview_show_layers') !== 'false';
    } catch {
      return true;
    }
  });

  // 全局快捷键 H：切换参考线显隐（排除 Ctrl+H 查找替换，移除与 App.tsx 锁定快捷键 L 的双触发冲突）
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setShowGuides((v) => {
          const next = !v;
          try {
            localStorage.setItem('preview_show_guides', String(next));
          } catch {}
          return next;
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const activeRowIndex = useMemo(() => {
    if (!activeRow || !currentTab) return 0;
    const idx = currentTab.rows.findIndex((r) => r.id === activeRow.id);
    return Math.max(0, idx);
  }, [activeRow, currentTab]);

  // 解析当前行的渲染规格 RenderSpec（细化依赖，避免其他无关行编辑触发当前预览规格重复计算）
  const spec = useMemo(() => {
    if (!activeRow) return null;
    return resolveRow(
      activeRow,
      activeRowIndex,
      project,
      presets,
      probeMap,
      undefined,
      currentTab?.layout,
      currentTab?.gridLayout
    );
  }, [
    activeRow,
    activeRowIndex,
    project.defaults,
    project.width,
    project.height,
    project.outputDir,
    project.naming,
    currentTab?.layout,
    currentTab?.gridLayout,
    currentTab?.canvasRatio,
    currentTab?.width,
    currentTab?.height,
    presets,
    probeMap,
  ]);

  const isSingle = spec?.layout === 'single';
  const isGrid = spec?.layout === 'grid';
  const isSplit3 = spec?.layout === 'split3';
  const isDuet = spec?.layout === 'duet';
  const isPip = spec?.layout === 'pip';

  const isLongTop = isPip || isDuet || isSingle ? true : spec?.long?.slot?.y === 0;
  const isLongRefOnTop = isSingle || isGrid || isPip || isDuet || isSplit3 ? true : isLongTop;

  const {
    isPlaying,
    muted,
    setMuted,
    videoTopRef,
    videoBottomRef,
    videoShortIntroRef,
    videoShortOutroRef,
    videoBottomRightRef,
    videoBgRef,
    extraShortVideoRefs,
    shortExtraClipVideoRefs,
    previewTimeRef,
    shortState,
    shortRightState,
    duration,
    handleVideoMetadata,
    handleSeek,
    handleTogglePlay,
  } = usePreviewPlaybackController({
    activeRow,
    spec,
    defaults,
    probeMap,
    previewTime,
    setPreviewTime,
    probePaths,
    updateProbeInfo,
    isLongRefOnTop,
    isSplit3,
    isGrid,
  });

  // 主视频与副视频色彩增强实时预览 CSS Filter
  const longEnhanceCss = useMemo(
    () => getEnhanceCssFilter(activeRow?.longEnhance || spec?.long?.enhance),
    [activeRow?.longEnhance, spec?.long?.enhance]
  );
  const enhanceCss = useMemo(() => getEnhanceCssFilter(spec?.short?.enhance), [spec?.short?.enhance]);
  const isEnhanceActive =
    (activeRow?.shortEnhance?.mode ?? project.defaults?.shortEnhance?.mode ?? 'none') !== 'none';

  const previewContainerRef = useRef<HTMLDivElement>(null);

  // 预览根容器宽度（用于把快捷浮窗停靠到画面外侧空白区，避免遮挡画面）
  const previewRootObserverRef = useRef<ResizeObserver | null>(null);
  const [previewRootW, setPreviewRootW] = useState(0);
  const previewRootRef = React.useCallback((el: HTMLDivElement | null) => {
    previewRootObserverRef.current?.disconnect();
    previewRootObserverRef.current = null;
    if (!el) return;
    const update = () => setPreviewRootW(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    previewRootObserverRef.current = ro;
  }, []);

  const [hudCollapsed, setHudCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('quick_hud_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const toggleHudCollapsed = () => {
    setHudCollapsed((v) => {
      try {
        localStorage.setItem('quick_hud_collapsed', String(!v));
      } catch {}
      return !v;
    });
  };

  const [layerClampToCanvas, setLayerClampToCanvas] = useState<boolean>(() => {
    try {
      return localStorage.getItem('preview_layer_clamp') !== 'false';
    } catch {
      return true;
    }
  });
  const toggleLayerClamp = () => {
    setLayerClampToCanvas((v) => {
      try {
        localStorage.setItem('preview_layer_clamp', String(!v));
      } catch {}
      return !v;
    });
  };

  const canvasW = spec?.width || 1080;
  const canvasH = spec?.height || 1920;
  const isSquare = canvasW === canvasH;
  const previewW = 300;
  const previewScale = previewW / canvasW;
  const previewH = previewW * (canvasH / canvasW);

  const handleUpdateLayerProps = (layerId: string, patch: Partial<any>) => {
    if (!activeRow) return;
    const activePreset =
      presets.find((p) => p.id === (activeRow.presetId || project.defaults.presetId)) || presets[0];
    const currentLayers = getRowLayers(activeRow, activePreset?.layers);
    const updated = currentLayers.map((l) => (l.id === layerId ? { ...l, ...patch } : l));
    updateRow(activeRow.id, { customLayers: updated });
  };

  const handleDeleteLayer = (layerId: string) => {
    if (!activeRow) return;
    const activePreset =
      presets.find((p) => p.id === (activeRow.presetId || project.defaults.presetId)) || presets[0];
    const currentLayers = getRowLayers(activeRow, activePreset?.layers);
    const updated = currentLayers.filter((l) => l.id !== layerId);
    updateRow(activeRow.id, { customLayers: updated });
    if (selectedLayerId === layerId) {
      setSelectedLayerId(null);
    }
  };

  const handleDuplicateLayer = (layerId: string) => {
    if (!activeRow) return;
    const activePreset =
      presets.find((p) => p.id === (activeRow.presetId || project.defaults.presetId)) || presets[0];
    const currentLayers = getRowLayers(activeRow, activePreset?.layers);
    const target = currentLayers.find((l) => l.id === layerId);
    if (!target) return;
    const newId = `layer-${nanoid(6)}`;
    const cloned = structuredClone(target);
    cloned.id = newId;
    cloned.name = `${target.name || '图层'} (副本)`;
    cloned.y = Math.min(canvasH - 60, (cloned.y ?? 0) + 40);
    if (cloned.anchor === 'split') {
      const curOff = typeof cloned.anchorOffsetY === 'number' ? cloned.anchorOffsetY : 0;
      cloned.anchorOffsetY = curOff + 40;
    }
    updateRow(activeRow.id, { customLayers: [...currentLayers, cloned] });
    setSelectedLayerId(newId);
  };

  const handlePickLayerMedia = async (layerId: string) => {
    if (!activeRow) return;
    try {
      const files = await api.pickFiles({ kind: 'media', multiple: false, title: '选择图片或视频素材' });
      if (!files || files.length === 0) return;
      const filePath = files[0];
      const isVideo = isVideoMediaPath(filePath);
      const applyReplacement = (nw?: number, nh?: number) => {
        const st = useStore.getState();
        const tab = st.project.tabs.find((t) => t.id === st.activeTabId) || st.project.tabs[0];
        const row = tab?.rows.find((r) => r.id === activeRow.id);
        if (!row) return;
        const preset =
          st.presets.find((p) => p.id === (row.presetId || st.project.defaults.presetId)) || st.presets[0];
        const curLayers = getRowLayers(row, preset?.layers);
        const cur = curLayers.find((l) => l.id === layerId);
        if (!cur) return;
        const patch: Record<string, any> = {
          src: filePath,
          naturalWidth: nw || undefined,
          naturalHeight: nh || undefined,
        };
        if (nw && nh && nw > 0 && nh > 0) {
          const aspect = nw / nh;
          const cx = (cur.x ?? 0) + (cur.w ?? 200) / 2;
          const cy = (cur.y ?? 0) + (cur.h ?? 200) / 2;
          const newW = Math.max(20, Math.round(cur.w || 400));
          const newH = Math.max(20, Math.round(newW / aspect));
          patch.w = newW;
          patch.h = newH;
          patch.x = Math.round(cx - newW / 2);
          patch.y = Math.round(cy - newH / 2);
        }
        st.updateRow(row.id, {
          customLayers: curLayers.map((l) => (l.id === layerId ? ({ ...l, ...patch } as any) : l)),
        });
      };

      if (isVideo) {
        try {
          const map = await api.probeMediaPaths([filePath]);
          const info = map[filePath];
          applyReplacement(info?.width, info?.height);
        } catch {
          applyReplacement();
        }
        return;
      }

      const img = new Image();
      img.onload = () => applyReplacement(img.naturalWidth || undefined, img.naturalHeight || undefined);
      img.onerror = () => applyReplacement();
      img.src =
        filePath.startsWith('http') || filePath.startsWith('data:')
          ? filePath
          : `/media?path=${encodeURIComponent(filePath)}`;
    } catch (err) {
      console.error('Replace layer media failed:', err);
    }
  };

  const layerShortcutRef = useRef({
    selectedLayerId,
    previewLocked,
    handleDeleteLayer,
  });
  layerShortcutRef.current = {
    selectedLayerId,
    previewLocked,
    handleDeleteLayer,
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'b' || e.key === 'B') {
        setLayerClampToCanvas((v) => {
          try {
            localStorage.setItem('preview_layer_clamp', String(!v));
          } catch {}
          return !v;
        });
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const st = useStore.getState();
        const anyModalOpen =
          Object.values(st.dialogs).some(Boolean) ||
          Boolean(st.textEditorData || st.multiPasteData || st.dropFilesData || st.mountChoiceData);
        const latest = layerShortcutRef.current;
        if (!anyModalOpen && !latest.previewLocked && latest.selectedLayerId) {
          e.preventDefault();
          latest.handleDeleteLayer(latest.selectedLayerId);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // 平台安全区参考叠层（off → FB/Reels → TikTok → off），仅预览 DOM，不参与导出
  const [safeZone, setSafeZone] = useState<SafeZoneMode>(() => readSafeZoneMode());
  const cycleSafeZone = () => {
    setSafeZone((cur) => {
      const next = nextSafeZoneMode(cur);
      try {
        localStorage.setItem(SAFE_ZONE_STORAGE_KEY, next);
      } catch {}
      return next;
    });
  };

  // 全局快捷命令（S 换副 / W 互换主副 / R 循环画幅）：App.tsx 派发 vk:preview-cmd，这里复用工具栏同一套处理函数
  const previewCmdRef = useRef<Partial<Record<PreviewCommand, () => void>>>({});
  useEffect(() => {
    const onCmd = (e: Event) => {
      const cmd = (e as CustomEvent<PreviewCommand>).detail;
      previewCmdRef.current[cmd]?.();
    };
    window.addEventListener(PREVIEW_CMD_EVENT, onCmd);
    return () => window.removeEventListener(PREVIEW_CMD_EVENT, onCmd);
  }, []);

  const {
    layerDragMode,
    activeDraggingLayerId,
    layerDragHint,
    handleLayerPointerDown,
    handleLayerPointerMove,
    handleLayerPointerUp,
  } = usePreviewLayerDrag({
    activeRow,
    defaults,
    previewLocked,
    previewScale,
    canvasW,
    canvasH,
    layerClampToCanvas,
    setSelectedLayerId,
    onUpdateLayerProps: handleUpdateLayerProps,
  });

  // 视频画面取景拖动与滚轮缩放状态
  const [activeDragSlot, setActiveDragSlot] = useState<
    'top' | 'bottom' | 'bottomRight' | 'short3' | 'short4' | 'short5' | null
  >(null);
  const dragStartRef = useRef<{ y: number; x: number; startFocusY: number; startFocusX: number }>({
    y: 0,
    x: 0,
    startFocusY: 30,
    startFocusX: 50,
  });

  if (!activeRow || !spec) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: '#070714',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          fontSize: 13,
        }}
      >
        请选择一行任务数据以进行实时预览
      </div>
    );
  }

  const handleFramingPointerDown = (
    slotType: FramingSlotType,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (previewLocked) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);

    const isLong = slotType === 'long';
    const isRight = slotType === 'shortRight';
    const isS3 = slotType === 'short3';
    const isS4 = slotType === 'short4';
    const isS5 = slotType === 'short5';
    const currentFraming = isLong
      ? activeRow.longFraming || project.defaults.longFraming
      : isRight
      ? activeRow.shortRightFraming || activeRow.shortFraming || project.defaults.shortFraming
      : isS3
      ? activeRow.short3Framing || activeRow.shortFraming || project.defaults.shortFraming
      : isS4
      ? activeRow.short4Framing || activeRow.shortFraming || project.defaults.shortFraming
      : isS5
      ? activeRow.short5Framing || activeRow.shortFraming || project.defaults.shortFraming
      : activeRow.shortFraming || project.defaults.shortFraming;

    dragStartRef.current = {
      y: e.clientY,
      x: e.clientX,
      startFocusY: currentFraming.focusY ?? (isLong ? 30 : 50),
      startFocusX: currentFraming.focusX ?? 50,
    };
    setActiveDragSlot(
      isLong ? 'top' : isRight ? 'bottomRight' : isS3 ? 'short3' : isS4 ? 'short4' : isS5 ? 'short5' : 'bottom'
    );
  };

  const handleFramingPointerMove = (
    slotType: FramingSlotType,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!activeDragSlot) return;
    const isLong = slotType === 'long';
    const isRight = slotType === 'shortRight';
    const isS3 = slotType === 'short3';
    const isS4 = slotType === 'short4';
    const isS5 = slotType === 'short5';
    const deltaY = e.clientY - dragStartRef.current.y;
    const deltaX = e.clientX - dragStartRef.current.x;

    const newFocusY = Math.max(0, Math.min(100, Math.round(dragStartRef.current.startFocusY - deltaY * 0.4)));
    const newFocusX = Math.max(0, Math.min(100, Math.round(dragStartRef.current.startFocusX - deltaX * 0.4)));

    if (isLong) {
      updateRow(activeRow.id, {
        longFraming: {
          focusX: newFocusX,
          focusY: newFocusY,
          zoom: activeRow.longFraming?.zoom ?? project.defaults.longFraming.zoom,
        },
      });
    } else if (isRight) {
      const baseZoom =
        activeRow.shortRightFraming?.zoom ?? activeRow.shortFraming?.zoom ?? project.defaults.shortFraming.zoom;
      updateRow(activeRow.id, {
        shortRightFraming: { focusX: newFocusX, focusY: newFocusY, zoom: baseZoom },
      });
    } else if (isS3) {
      const baseZoom =
        activeRow.short3Framing?.zoom ?? activeRow.shortFraming?.zoom ?? project.defaults.shortFraming.zoom;
      updateRow(activeRow.id, {
        short3Framing: { focusX: newFocusX, focusY: newFocusY, zoom: baseZoom },
      });
    } else if (isS4) {
      const baseZoom =
        activeRow.short4Framing?.zoom ?? activeRow.shortFraming?.zoom ?? project.defaults.shortFraming.zoom;
      updateRow(activeRow.id, {
        short4Framing: { focusX: newFocusX, focusY: newFocusY, zoom: baseZoom },
      });
    } else if (isS5) {
      const baseZoom =
        activeRow.short5Framing?.zoom ?? activeRow.shortFraming?.zoom ?? project.defaults.shortFraming.zoom;
      updateRow(activeRow.id, {
        short5Framing: { focusX: newFocusX, focusY: newFocusY, zoom: baseZoom },
      });
    } else {
      updateRow(activeRow.id, {
        shortFraming: {
          focusX: newFocusX,
          focusY: newFocusY,
          zoom: activeRow.shortFraming?.zoom ?? project.defaults.shortFraming.zoom,
        },
      });
    }
  };

  const handleFramingPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setActiveDragSlot(null);
  };

  const handleFramingWheel = (slotType: FramingSlotType, e: React.WheelEvent) => {
    e.preventDefault();
    const isLong = slotType === 'long';
    const isRight = slotType === 'shortRight';
    const isS3 = slotType === 'short3';
    const isS4 = slotType === 'short4';
    const isS5 = slotType === 'short5';
    const currentZoom =
      (isLong
        ? activeRow.longFraming?.zoom
        : isRight
        ? activeRow.shortRightFraming?.zoom ?? activeRow.shortFraming?.zoom
        : isS3
        ? activeRow.short3Framing?.zoom ?? activeRow.shortFraming?.zoom
        : isS4
        ? activeRow.short4Framing?.zoom ?? activeRow.shortFraming?.zoom
        : isS5
        ? activeRow.short5Framing?.zoom ?? activeRow.shortFraming?.zoom
        : activeRow.shortFraming?.zoom) ?? 1.0;
    const newZoom = Math.max(1.0, Math.min(3.0, Number((currentZoom - e.deltaY * 0.001).toFixed(2))));

    if (isLong) {
      updateRow(activeRow.id, {
        longFraming: {
          focusX: activeRow.longFraming?.focusX ?? project.defaults.longFraming.focusX,
          focusY: activeRow.longFraming?.focusY ?? project.defaults.longFraming.focusY,
          zoom: newZoom,
        },
      });
    } else if (isRight) {
      const baseFraming = activeRow.shortRightFraming || activeRow.shortFraming || project.defaults.shortFraming;
      updateRow(activeRow.id, {
        shortRightFraming: { focusX: baseFraming.focusX ?? 50, focusY: baseFraming.focusY ?? 50, zoom: newZoom },
      });
    } else if (isS3) {
      const baseFraming = activeRow.short3Framing || activeRow.shortFraming || project.defaults.shortFraming;
      updateRow(activeRow.id, {
        short3Framing: { focusX: baseFraming.focusX ?? 50, focusY: baseFraming.focusY ?? 50, zoom: newZoom },
      });
    } else if (isS4) {
      const baseFraming = activeRow.short4Framing || activeRow.shortFraming || project.defaults.shortFraming;
      updateRow(activeRow.id, {
        short4Framing: { focusX: baseFraming.focusX ?? 50, focusY: baseFraming.focusY ?? 50, zoom: newZoom },
      });
    } else if (isS5) {
      const baseFraming = activeRow.short5Framing || activeRow.shortFraming || project.defaults.shortFraming;
      updateRow(activeRow.id, {
        short5Framing: { focusX: baseFraming.focusX ?? 50, focusY: baseFraming.focusY ?? 50, zoom: newZoom },
      });
    } else {
      updateRow(activeRow.id, {
        shortFraming: {
          focusX: activeRow.shortFraming?.focusX ?? project.defaults.shortFraming.focusX,
          focusY: activeRow.shortFraming?.focusY ?? project.defaults.shortFraming.focusY,
          zoom: newZoom,
        },
      });
    }
  };

  const effectiveGridTree: GridNode = activeRow.gridLayout || currentTab?.gridLayout || DEFAULT_GRID_LAYOUT;
  const isRowCustomGrid = Boolean(activeRow.gridLayout);

  const updateEffectiveGridTree = (nextTree: GridNode) => {
    const shiftPatch = compactSubVideoSlotsAfterTreeChange(activeRow, effectiveGridTree, nextTree, defaults);
    updateRow(activeRow.id, { gridLayout: nextTree, ...shiftPatch });
  };

  const convertCurrentToGrid = (extraCut?: { leafId: string; dir: 'h' | 'v' }) => {
    const curSplitY = activeRow.splitY ?? defaults.splitY ?? 0.5;
    if (isSingle) {
      const mainLeaf: GridNode = { type: 'leaf', id: 'cell-main', role: 'long' };
      const finalTree = splitGridLeaf(mainLeaf, 'cell-main', extraCut?.dir || 'h', 0.5);
      updateRow(activeRow.id, {
        layout: 'grid',
        gridLayout: finalTree,
      });
      return;
    }

    if (isPip) {
      const pipSwapped = Boolean(pipCfg.swapVideos);
      const finalTree: GridNode = {
        type: 'split',
        id: 'pip-root-cut',
        dir: extraCut?.dir || 'h',
        ratio: 0.5,
        first: { type: 'leaf', id: 'cell-main', role: pipSwapped ? 'short1' : 'long' },
        second: { type: 'leaf', id: 'cell-sub', role: pipSwapped ? 'long' : 'short1' },
      };
      updateRow(activeRow.id, {
        layout: 'grid',
        gridLayout: finalTree,
      });
      return;
    }

    let baseTree: GridNode;
    if (isSplit3) {
      const subV: GridNode = {
        type: 'split',
        id: 'split3-sub-v',
        dir: 'v',
        ratio: 0.5,
        first: { type: 'leaf', id: 'cell-left', role: 'short1' },
        second: { type: 'leaf', id: 'cell-right', role: 'short2' },
      };
      const mainLeaf: GridNode = { type: 'leaf', id: 'cell-main', role: 'long' };
      baseTree = {
        type: 'split',
        id: 'split3-root-h',
        dir: 'h',
        ratio: curSplitY,
        first: isLongTop ? mainLeaf : subV,
        second: isLongTop ? subV : mainLeaf,
      };
    } else if (isDuet) {
      const swap = Boolean(spec.duet?.swapVideos ?? activeRow.duetSwapVideos);
      baseTree = {
        type: 'split',
        id: 'duet-root-v',
        dir: 'v',
        ratio: activeRow.duetSplitX ?? 0.5,
        first: { type: 'leaf', id: 'cell-left', role: swap ? 'short1' : 'long' },
        second: { type: 'leaf', id: 'cell-right', role: swap ? 'long' : 'short1' },
      };
    } else {
      baseTree = {
        type: 'split',
        id: 'split2-root-h',
        dir: 'h',
        ratio: curSplitY,
        first: { type: 'leaf', id: 'cell-top', role: isLongTop ? 'long' : 'short1' },
        second: { type: 'leaf', id: 'cell-bottom', role: isLongTop ? 'short1' : 'long' },
      };
    }
    const finalTree = extraCut ? splitGridLeaf(baseTree, extraCut.leafId, extraCut.dir, 0.5) : baseTree;
    updateRow(activeRow.id, {
      layout: 'grid',
      gridLayout: finalTree,
    });
  };

  const pipCfg = spec.pip || {
    x: activeRow.pipX ?? 604,
    y: activeRow.pipY ?? 1080,
    w: activeRow.pipW ?? 440,
    h: activeRow.pipH ?? 780,
    borderWidth: activeRow.pipBorderWidth ?? 0,
    borderColor: activeRow.pipBorderColor || '#ffffff',
    swapVideos: Boolean(activeRow.pipSwapVideos),
  };

  const handleStageDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
    if (paths.length === 0) {
      if (!api.isElectron()) {
        alert(
          '提示：当前为普通浏览器环境，受浏览器安全限制无法直接读取本地文件路径。请在桌面端 Electron 应用中拖入，或点击表格中的选择按钮！'
        );
      }
      return;
    }

    const first = paths[0];
    const ext = first.split('.').pop()?.toLowerCase() || '';
    const isImage = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext);
    const isAudio = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(ext);

    if (isAudio) {
      updateRow(activeRow.id, { bgm: first });
      return;
    }

    if (isImage) {
      const activePreset =
        presets.find((p) => p.id === (activeRow.presetId || project.defaults.presetId)) || presets[0];
      const baseLayers = Array.isArray(activeRow.customLayers)
        ? [...activeRow.customLayers]
        : (activePreset?.layers || []).map((l) => ({ ...l }));

      const selectedMediaIdx = baseLayers.findIndex((l) => l.id === selectedLayerId && l.type === 'media');
      if (selectedMediaIdx >= 0) {
        baseLayers[selectedMediaIdx] = {
          ...baseLayers[selectedMediaIdx],
          src: first,
          lockRatio: true,
          naturalWidth: undefined,
          naturalHeight: undefined,
        } as any;
        updateRow(activeRow.id, { customLayers: baseLayers });
        return;
      }
    }

    const rect = previewContainerRef.current?.getBoundingClientRect();
    const relX = rect ? (e.clientX - rect.left) / previewScale : 540;
    const relY = rect ? (e.clientY - rect.top) / previewScale : 960;

    if (isGrid && spec.gridCells && spec.gridCells.length > 0) {
      if (paths.length >= 2) {
        const patch: Record<string, string> = {};
        const fields: Array<'longVideo' | 'shortLoop' | 'shortLoopRight' | 'shortLoop3' | 'shortLoop4' | 'shortLoop5'> = [
          'shortLoop',
          'shortLoopRight',
          'shortLoop3',
          'shortLoop4',
          'shortLoop5',
        ];
        if (paths.length >= 6) {
          patch.longVideo = paths[0];
          patch.shortLoop = paths[1];
          patch.shortLoopRight = paths[2];
          patch.shortLoop3 = paths[3];
          patch.shortLoop4 = paths[4];
          patch.shortLoop5 = paths[5];
        } else if (paths.length === 5 && (spec.gridCells?.length || 0) <= 5) {
          patch.longVideo = paths[0];
          patch.shortLoop = paths[1];
          patch.shortLoopRight = paths[2];
          patch.shortLoop3 = paths[3];
          patch.shortLoop4 = paths[4];
        } else {
          paths.slice(0, 5).forEach((p, idx) => {
            patch[fields[idx]] = p;
          });
        }
        updateRow(activeRow.id, patch);
        probePaths(paths.slice(0, 6));
        return;
      }
      const hitCell =
        spec.gridCells.find(
          (c) =>
            relX >= c.slot.x &&
            relX <= c.slot.x + c.slot.w &&
            relY >= c.slot.y &&
            relY <= c.slot.y + c.slot.h
        ) || spec.gridCells[0];
      const field = roleToRowField(hitCell.role);
      updateRow(activeRow.id, { [field]: first });
      probePaths([first]);
      return;
    }

    if (isSingle) {
      updateRow(activeRow.id, { longVideo: first });
      probePaths([first]);
      return;
    }

    if (paths.length >= 2) {
      updateRow(activeRow.id, { longVideo: paths[0], shortLoop: paths[1] });
      probePaths([paths[0], paths[1]]);
      return;
    }

    if (isPip) {
      const inPipBox =
        relX >= pipCfg.x &&
        relX <= pipCfg.x + pipCfg.w &&
        relY >= pipCfg.y &&
        relY <= pipCfg.y + pipCfg.h;
      const targetKey = inPipBox
        ? pipCfg.swapVideos
          ? 'longVideo'
          : 'shortLoop'
        : pipCfg.swapVideos
        ? 'shortLoop'
        : 'longVideo';
      updateRow(activeRow.id, { [targetKey]: first });
      probePaths([first]);
    } else if (isDuet) {
      const splitX = canvasW * Math.max(0.2, Math.min(0.8, activeRow.duetSplitX ?? 0.5));
      const duetSwapped = Boolean(spec.duet?.swapVideos ?? activeRow.duetSwapVideos);
      const targetKey =
        relX <= splitX
          ? duetSwapped
            ? 'shortLoop'
            : 'longVideo'
          : duetSwapped
          ? 'longVideo'
          : 'shortLoop';
      updateRow(activeRow.id, { [targetKey]: first });
      probePaths([first]);
    } else if (isSplit3) {
      const splitYPx = isLongTop ? spec.long.slot.h : spec.short.slot.h;
      const isTopHalf = relY <= splitYPx;
      const targetKey = (isLongTop ? isTopHalf : !isTopHalf)
        ? 'longVideo'
        : relX <= canvasW / 2
        ? 'shortLoop'
        : 'shortLoopRight';
      updateRow(activeRow.id, { [targetKey]: first });
      probePaths([first]);
    } else {
      const splitYPx = isLongTop ? spec.long.slot.h : spec.short.slot.h;
      const isTopHalf = relY <= splitYPx;
      const targetKey = isTopHalf
        ? isLongTop
          ? 'longVideo'
          : 'shortLoop'
        : !isLongTop
        ? 'longVideo'
        : 'shortLoop';
      updateRow(activeRow.id, { [targetKey]: first });
      probePaths([first]);
    }
  };

  const duetSwap = Boolean(spec.duet?.swapVideos ?? activeRow.duetSwapVideos);

  const handleSwapPositions = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (isPip) {
      updateRow(activeRow.id, { pipSwapVideos: !pipCfg.swapVideos });
    } else if (isDuet) {
      updateRow(activeRow.id, { duetSwapVideos: !duetSwap });
    } else {
      const curPos = activeRow.longPosition || project.defaults.longPosition || 'top';
      updateRow(activeRow.id, { longPosition: curPos === 'top' ? 'bottom' : 'top' });
    }
  };

  const handleSwapSplit3LeftRight = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    updateRow(activeRow.id, {
      shortLoop: activeRow.shortLoopRight || '',
      shortLoopStart: activeRow.shortLoopRightStart ?? null,
      shortLoopEnd: activeRow.shortLoopRightEnd ?? null,
      shortFraming: activeRow.shortRightFraming || { focusX: null, focusY: null, zoom: null },
      shortVolume: activeRow.shortRightVolume ?? null,
      shortLoopRight: activeRow.shortLoop || '',
      shortLoopRightStart: activeRow.shortLoopStart ?? null,
      shortLoopRightEnd: activeRow.shortLoopEnd ?? null,
      shortRightFraming: activeRow.shortFraming || { focusX: null, focusY: null, zoom: null },
      shortRightVolume: activeRow.shortVolume ?? null,
    });
  };

  const handleDeleteSplit3SubVideo = (side: 'left' | 'right') => {
    if (side === 'left') {
      updateRow(activeRow.id, {
        layout: 'split2',
        shortLoop: activeRow.shortLoopRight || '',
        shortLoopStart: activeRow.shortLoopRightStart ?? null,
        shortLoopEnd: activeRow.shortLoopRightEnd ?? null,
        shortFraming: activeRow.shortRightFraming || { focusX: null, focusY: null, zoom: null },
        shortVolume: activeRow.shortRightVolume ?? null,
        shortLoopRight: '',
        shortLoopRightStart: null,
        shortLoopRightEnd: null,
        shortRightFraming: { focusX: null, focusY: null, zoom: null },
        shortRightVolume: null,
      });
    } else {
      updateRow(activeRow.id, {
        layout: 'split2',
        shortLoopRight: '',
        shortLoopRightStart: null,
        shortLoopRightEnd: null,
        shortRightFraming: { focusX: null, focusY: null, zoom: null },
        shortRightVolume: null,
      });
    }
  };

  const splitRatio = activeRow.splitY ?? defaults.splitY ?? 0.5;
  const topHeight = Math.round(splitRatio * previewH);
  const topRatio = Math.round((topHeight / previewH) * 100);
  const bottomRatio = 100 - topRatio;
  const featherVal = spec.splitFeather ?? 0;
  const duetSplitRatio = Math.max(0.2, Math.min(0.8, activeRow.duetSplitX ?? 0.5));
  const isCurrentlySwapped = isPip ? pipCfg.swapVideos : isDuet ? duetSwap : !isLongTop;
  const stageActive = Boolean(
    spec.stageFx &&
      ((spec.stageFx.intro && computeStageLayer(spec.stageFx.intro, previewTime, canvasW, canvasH).visible) ||
        (spec.stageFx.outro && computeStageLayer(spec.stageFx.outro, previewTime, canvasW, canvasH).visible))
  );
  const activePresetForRow =
    presets.find((p) => p.id === (activeRow.presetId || project.defaults.presetId)) || presets[0];
  const timelineLayers = getRowLayers(activeRow, activePresetForRow?.layers);

  // 快捷循环：9:16 竖屏 → 4:5 信息流 → 1:1 方形 → 9:16（16:9 也回到 9:16）
  const handleToggleCanvasRatio = () => {
    const w = spec.width;
    const h = spec.height;
    const current = w === h ? '1:1' : w > h ? '16:9' : Math.abs(w / h - 0.8) < 0.02 ? '4:5' : '9:16';
    const nextRatio: CanvasRatio = current === '9:16' ? '4:5' : current === '4:5' ? '1:1' : '9:16';
    const patch: Partial<Row> = { canvasRatio: nextRatio, canvasWidth: null, canvasHeight: null };
    if (isDuet) {
      patch.duetWindowH = 1080;
      patch.duetWindowY = nextRatio === '1:1' ? 0 : nextRatio === '4:5' ? 135 : 360;
    }
    updateRow(activeRow.id, patch);
  };

  const handleQuickShuffleActiveRow = () => quickShuffleSubVideos({ rowId: activeRow.id, slotKey: null });

  // 键盘快捷命令与工具栏按钮保持同等可用条件（单屏无换副/互换，多格无主副互换）
  previewCmdRef.current = {
    shuffle: isSingle ? undefined : handleQuickShuffleActiveRow,
    swap: isSingle || isGrid ? undefined : () => handleSwapPositions(),
    ratio: handleToggleCanvasRatio,
  };

  const renderShortVideoStack = (
    shortVidRef: React.RefObject<HTMLVideoElement | null>,
    placeholderText: string,
    placeholderStyle?: React.CSSProperties
  ) => (
    <ShortVideoStack
      spec={spec}
      activeRow={activeRow}
      shortVidRef={shortVidRef}
      videoShortIntroRef={videoShortIntroRef}
      videoShortOutroRef={videoShortOutroRef}
      shortExtraClipVideoRefs={shortExtraClipVideoRefs}
      previewTimeRef={previewTimeRef}
      shortState={shortState}
      probeMap={probeMap}
      previewScale={previewScale}
      muted={muted}
      isPlaying={isPlaying}
      enhanceCss={enhanceCss}
      onUpdateProbeInfo={updateProbeInfo}
      onVideoMetadata={handleVideoMetadata}
      placeholderText={placeholderText}
      placeholderStyle={placeholderStyle}
    />
  );

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: '#070714',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <div
        ref={previewRootRef}
        style={{
          flex: 1,
          minHeight: 0,
          width: '100%',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          padding: '12px 20px',
          boxSizing: 'border-box',
          overflowY: 'auto',
        }}
      >
        <div style={{ margin: 'auto 0', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        {!hideTopHeader && (
          <PreviewTopToolbar
            previewW={previewW}
            spec={spec}
            onToggleCanvasRatio={handleToggleCanvasRatio}
            activeRow={activeRow}
            isSingle={isSingle}
            isGrid={isGrid}
            isPip={isPip}
            isDuet={isDuet}
            isSplit3={isSplit3}
            isCurrentlySwapped={isCurrentlySwapped}
            isRowCustomGrid={isRowCustomGrid}
            effectiveGridTree={effectiveGridTree}
            previewLocked={previewLocked}
            layerClampToCanvas={layerClampToCanvas}
            showGuides={showGuides}
            showLayers={showLayers}
            safeZone={safeZone}
            onCycleSafeZone={cycleSafeZone}
            onConvertCurrentToGrid={convertCurrentToGrid}
            onQuickShuffleSubVideos={handleQuickShuffleActiveRow}
            onUpdateEffectiveGridTree={updateEffectiveGridTree}
            onToggleRowCustomGrid={() => {
              if (isRowCustomGrid) {
                updateRow(activeRow.id, { gridLayout: null });
              } else {
                updateRow(activeRow.id, {
                  gridLayout: structuredClone(effectiveGridTree),
                });
              }
            }}
            onSwapPositions={handleSwapPositions}
            onSwapSplit3LeftRight={handleSwapSplit3LeftRight}
            onTogglePreviewLock={togglePreviewLock}
            onToggleLayerClamp={toggleLayerClamp}
            onToggleShowGuides={() => {
              setShowGuides((v) => {
                const next = !v;
                try {
                  localStorage.setItem('preview_show_guides', String(next));
                } catch {}
                return next;
              });
            }}
            onToggleShowLayers={() => {
              setShowLayers((v) => {
                const next = !v;
                try {
                  localStorage.setItem('preview_show_layers', String(next));
                } catch {}
                return next;
              });
            }}
          />
        )}

        {/* 播放器舞台 */}
        <div
          ref={previewContainerRef}
          onPointerMove={(e) => {
            if (layerDragMode) handleLayerPointerMove(e);
          }}
          onPointerUp={(e) => {
            if (layerDragMode) handleLayerPointerUp(e);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={handleStageDrop}
          style={{
            width: previewW,
            height: previewH,
            borderRadius: 12,
            overflow: 'hidden',
            background: '#000',
            position: 'relative',
            boxShadow: '0 8px 30px rgba(0,0,0,0.7)',
            border: '1px solid rgba(255,255,255,0.1)',
          }}
        >
          {isGrid ? (
            <GridStage
              spec={spec}
              activeRow={activeRow}
              effectiveGridTree={effectiveGridTree}
              containerRef={previewContainerRef}
              previewScale={previewScale}
              previewLocked={previewLocked}
              showGuides={showGuides}
              muted={muted}
              isPlaying={isPlaying}
              longEnhanceCss={longEnhanceCss}
              enhanceCss={enhanceCss}
              probeMap={probeMap}
              previewTimeRef={previewTimeRef}
              shortRightState={shortRightState}
              videoTopRef={videoTopRef}
              videoBottomRef={videoBottomRef}
              videoBottomRightRef={videoBottomRightRef}
              extraShortVideoRefs={extraShortVideoRefs}
              renderShortVideoStack={renderShortVideoStack}
              onUpdateRow={updateRow}
              onProbePaths={probePaths}
              onUpdateProbeInfo={updateProbeInfo}
              onVideoMetadata={handleVideoMetadata}
              onUpdateEffectiveGridTree={updateEffectiveGridTree}
              onQuickShuffleSubVideos={quickShuffleSubVideos}
              onExcludeSubVideo={excludeSubVideo}
              onStageDrop={handleStageDrop}
              onFramingPointerDown={handleFramingPointerDown}
              onFramingPointerMove={handleFramingPointerMove}
              onFramingPointerUp={handleFramingPointerUp}
              onFramingWheel={handleFramingWheel}
            />
          ) : isPip ? (
            <PipStage
              spec={spec}
              activeRow={activeRow}
              defaults={defaults}
              canvasW={canvasW}
              canvasH={canvasH}
              previewScale={previewScale}
              featherVal={featherVal}
              pipCfg={pipCfg}
              muted={muted}
              isPlaying={isPlaying}
              longEnhanceCss={longEnhanceCss}
              probeMap={probeMap}
              previewTime={previewTime}
              stageActive={stageActive}
              previewTimeRef={previewTimeRef}
              videoTopRef={videoTopRef}
              videoBottomRef={videoBottomRef}
              renderShortVideoStack={renderShortVideoStack}
              onUpdateRow={updateRow}
              onProbePaths={probePaths}
              onUpdateProbeInfo={updateProbeInfo}
              onVideoMetadata={handleVideoMetadata}
              onSwapPositions={handleSwapPositions}
              onConvertCurrentToGrid={convertCurrentToGrid}
              onQuickShuffleSubVideos={quickShuffleSubVideos}
              onExcludeSubVideo={excludeSubVideo}
              onFramingPointerDown={handleFramingPointerDown}
              onFramingPointerMove={handleFramingPointerMove}
              onFramingPointerUp={handleFramingPointerUp}
              onFramingWheel={handleFramingWheel}
            />
          ) : isDuet ? (
            <DuetStage
              spec={spec}
              activeRow={activeRow}
              containerRef={previewContainerRef}
              previewW={previewW}
              previewScale={previewScale}
              canvasW={canvasW}
              canvasH={canvasH}
              isSquare={isSquare}
              previewLocked={previewLocked}
              showGuides={showGuides}
              muted={muted}
              isPlaying={isPlaying}
              longEnhanceCss={longEnhanceCss}
              probeMap={probeMap}
              previewTimeRef={previewTimeRef}
              shortState={shortState}
              videoTopRef={videoTopRef}
              videoBottomRef={videoBottomRef}
              videoBgRef={videoBgRef}
              renderShortVideoStack={renderShortVideoStack}
              onUpdateRow={updateRow}
              onProbePaths={probePaths}
              onUpdateProbeInfo={updateProbeInfo}
              onVideoMetadata={handleVideoMetadata}
              onSwapPositions={handleSwapPositions}
              onConvertCurrentToGrid={convertCurrentToGrid}
              onQuickShuffleSubVideos={quickShuffleSubVideos}
              onExcludeSubVideo={excludeSubVideo}
              onFramingPointerDown={handleFramingPointerDown}
              onFramingPointerMove={handleFramingPointerMove}
              onFramingPointerUp={handleFramingPointerUp}
              onFramingWheel={handleFramingWheel}
            />
          ) : (
            <SplitStage
              spec={spec}
              activeRow={activeRow}
              defaults={defaults}
              containerRef={previewContainerRef}
              previewW={previewW}
              previewH={previewH}
              previewScale={previewScale}
              canvasH={canvasH}
              isSingle={isSingle}
              isSplit3={isSplit3}
              isLongTop={isLongTop}
              previewLocked={previewLocked}
              showGuides={showGuides}
              muted={muted}
              isPlaying={isPlaying}
              longEnhanceCss={longEnhanceCss}
              enhanceCss={enhanceCss}
              isEnhanceActive={isEnhanceActive}
              featherVal={featherVal}
              probeMap={probeMap}
              previewTime={previewTime}
              stageActive={stageActive}
              previewTimeRef={previewTimeRef}
              shortRightState={shortRightState}
              videoTopRef={videoTopRef}
              videoBottomRef={videoBottomRef}
              videoBottomRightRef={videoBottomRightRef}
              renderShortVideoStack={renderShortVideoStack}
              onUpdateRow={updateRow}
              onProbePaths={probePaths}
              onUpdateProbeInfo={updateProbeInfo}
              onVideoMetadata={handleVideoMetadata}
              onSwapPositions={handleSwapPositions}
              onSwapSplit3LeftRight={handleSwapSplit3LeftRight}
              onDeleteSplit3SubVideo={handleDeleteSplit3SubVideo}
              onConvertCurrentToGrid={convertCurrentToGrid}
              onQuickShuffleSubVideos={quickShuffleSubVideos}
              onExcludeSubVideo={excludeSubVideo}
              onFramingPointerDown={handleFramingPointerDown}
              onFramingPointerMove={handleFramingPointerMove}
              onFramingPointerUp={handleFramingPointerUp}
              onFramingWheel={handleFramingWheel}
            />
          )}

          {/* 时序分段：开场 / 收尾全屏图层（全屏 → 缩入槽位，槽位 → 放大全屏），位于覆层之下 */}
          <StageFxLayer
            spec={spec}
            activeRow={activeRow}
            defaults={defaults}
            canvasW={canvasW}
            canvasH={canvasH}
            previewScale={previewScale}
            previewTime={previewTime}
            isPlaying={isPlaying}
            locked={previewLocked}
            enhanceCss={enhanceCss}
            probeMap={probeMap}
            onUpdateRow={updateRow}
          />

          {/* 图层覆层 */}
          <PreviewLayerOverlays
            layers={spec.layers}
            showLayers={showLayers}
            showGuides={showGuides}
            previewTime={previewTime}
            isPlaying={isPlaying}
            previewScale={previewScale}
            canvasW={canvasW}
            canvasH={canvasH}
            splitPx={splitPxFor(activeRow.splitY ?? defaults.splitY ?? 0.5, canvasH)}
            selectedLayerId={selectedLayerId}
            setSelectedLayerId={setSelectedLayerId}
            activeDraggingLayerId={activeDraggingLayerId}
            layerDragMode={layerDragMode}
            layerDragHint={layerDragHint}
            activeRow={activeRow}
            onLayerPointerDown={handleLayerPointerDown}
            onUpdateLayerProps={handleUpdateLayerProps}
            onDeleteLayer={handleDeleteLayer}
            onDuplicateLayer={handleDuplicateLayer}
          />

          {/* AI 水印 */}
          <WatermarkOverlay watermarks={watermarks} scale={previewScale} />

          {/* 平台安全区参考（仅预览，pointer-events: none，不进入导出） */}
          <SafeZoneOverlay mode={safeZone} />

          {/* 前置开场 / 后置收尾 状态提示浮标 */}
          {!isSingle &&
            ((shortState?.phase === 'intro' && !spec.stageFx?.intro) ||
              (shortState?.phase === 'outro' && !spec.stageFx?.outro)) && (
            <div
              style={{
                position: 'absolute',
                top: 6,
                left: 6,
                right: 6,
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(56, 189, 248, 0.45)',
                borderRadius: 6,
                padding: '3px 8px',
                fontSize: 10,
                fontWeight: 700,
                color: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                zIndex: 55,
                pointerEvents: 'none',
                boxShadow: '0 4px 12px rgba(0,0,0,0.55)',
              }}
            >
              <span>
                {shortState?.phase === 'intro'
                  ? '🎬 开场段（原位播放）· 主视频首帧暂停等待'
                  : '🏁 收尾段（原位播放）· 主视频尾帧定格等待'}
              </span>
              <span style={{ fontSize: 9, color: '#94a3b8' }}>可在「时序分段」切换为全屏</span>
            </div>
          )}
        </div>

        {/* 画布选中元素悬浮快捷属性条 (Quick HUD) */}
        {showGuides &&
          (() => {
            const rawQuickLayer = timelineLayers.find((l) => l.id === selectedLayerId);
            const specQuickLayer = (spec.layers || []).find((l) => l.id === selectedLayerId);
            const hudSplitPx = splitPxFor(activeRow.splitY ?? defaults.splitY ?? 0.5, canvasH);
            const defaultHudSplitPx = splitPxFor(defaults.splitY ?? 0.5, canvasH);
            const activeQuickLayer = rawQuickLayer
              ? {
                  ...rawQuickLayer,
                  ...(specQuickLayer || {}),
                  end: rawQuickLayer.end ?? null,
                  y:
                    specQuickLayer?.y ??
                    resolveLayerY(rawQuickLayer as any, hudSplitPx, defaultHudSplitPx, canvasH),
                }
              : specQuickLayer;
            if (!activeQuickLayer) return null;
            const rootW = previewRootW || 0;
            const dockLeft = Math.round(rootW / 2 + previewW / 2 + 10);
            const gutter = rootW - dockLeft - 16;
            const canDock = gutter >= 256;
            const hudWidth = canDock ? Math.min(282, gutter) : 256;
            const placement: React.CSSProperties = canDock
              ? { left: dockLeft, top: 16 }
              : hudCollapsed
              ? { right: 8, top: 16 }
              : { right: 12, top: 16 };
            return (
              <QuickLayerHud
                layer={activeQuickLayer}
                rawEnd={rawQuickLayer ? rawQuickLayer.end ?? null : null}
                previewTime={previewTime}
                duration={duration}
                canvasW={canvasW}
                canvasH={canvasH}
                splitPx={hudSplitPx}
                onPatch={(patch) => handleUpdateLayerProps(activeQuickLayer.id, patch)}
                onDelete={() => handleDeleteLayer(activeQuickLayer.id)}
                onDuplicate={() => handleDuplicateLayer(activeQuickLayer.id)}
                onPickMedia={
                  activeQuickLayer.type === 'media'
                    ? () => handlePickLayerMedia(activeQuickLayer.id)
                    : undefined
                }
                onSeek={handleSeek}
                onClose={() => setSelectedLayerId(null)}
                placement={placement}
                width={hudWidth}
                maxHeight="calc(100% - 32px)"
                collapsed={hudCollapsed}
                onToggleCollapsed={toggleHudCollapsed}
                overlaysPreview={!canDock}
              />
            );
          })()}

        {/* 进度条与播放控制器 */}
        <PreviewTransportBar
          previewW={previewW}
          spec={spec}
          activeRow={activeRow}
          defaults={defaults}
          duration={duration}
          previewTime={previewTime}
          isPlaying={isPlaying}
          muted={muted}
          shortState={shortState}
          isSingle={isSingle}
          isGrid={isGrid}
          isPip={isPip}
          isDuet={isDuet}
          pipCfg={pipCfg}
          duetSplitRatio={duetSplitRatio}
          topRatio={topRatio}
          bottomRatio={bottomRatio}
          featherVal={featherVal}
          isCurrentlySwapped={isCurrentlySwapped}
          onSeek={handleSeek}
          onTogglePlay={handleTogglePlay}
          onToggleMuted={() => setMuted(!muted)}
          onSwapPositions={handleSwapPositions}
          onUpdateRow={updateRow}
        />
        </div>
      </div>

      {!hideTopHeader && (
        <LayerTimeline
          spec={spec}
          activeRow={activeRow}
          layers={timelineLayers}
          probeMap={probeMap}
          duration={duration}
          previewTime={previewTime}
          isPlaying={isPlaying}
          selectedLayerId={selectedLayerId}
          onSelectLayer={setSelectedLayerId}
          onSeek={handleSeek}
          onTogglePlay={handleTogglePlay}
          onUpdateLayerProps={handleUpdateLayerProps}
          onUpdateRow={updateRow}
        />
      )}
    </div>
  );
};
