import React, { useRef, useState } from 'react';
import { Layer, ProjectDefaults, Row } from '../../../shared/types.js';
import { detectSplitAnchorBias, layerAnchor, splitPxFor } from '../../../shared/layout.js';
import { normalizeTextLayer } from '../../../shared/text-layer.js';
import {
  buildGroupScalePatches,
  buildGroupTranslatePatches,
  getGroupBounds,
  getGroupMembers,
  GroupBounds,
} from '../../../shared/layer-groups.js';
import { buildScalePatch } from '../layer-editor/quickTransform.js';

export type LayerDragHandleMode = 'move' | 'nw' | 'ne' | 'se' | 'sw' | 'n' | 's' | 'e' | 'w';

export interface UsePreviewLayerDragParams {
  activeRow?: Row;
  defaults: ProjectDefaults;
  previewLocked: boolean;
  previewScale: number;
  canvasW: number;
  canvasH: number;
  splitPx?: number;
  layerClampToCanvas: boolean;
  layers?: Layer[];
  setSelectedLayerId: (id: string | null) => void;
  onUpdateLayerProps: (layerId: string, patch: Partial<any>) => void;
  onBatchUpdateLayers?: (patches: Record<string, Record<string, any>>) => void;
}

export function usePreviewLayerDrag({
  activeRow,
  defaults,
  previewLocked,
  previewScale,
  canvasW,
  canvasH,
  splitPx,
  layerClampToCanvas,
  layers,
  setSelectedLayerId,
  onUpdateLayerProps,
  onBatchUpdateLayers,
}: UsePreviewLayerDragParams) {
  const [layerDragMode, setLayerDragMode] = useState<LayerDragHandleMode | null>(null);
  const [activeDraggingLayerId, setActiveDraggingLayerId] = useState<string | null>(null);
  const [layerDragHint, setLayerDragHint] = useState<{ proportional: boolean; fromCenter: boolean } | null>(null);

  const layerDragRef = useRef<{
    startX: number;
    startY: number;
    layerX: number;
    layerY: number;
    layerW: number;
    layerH: number;
    centerX: number;
    centerY: number;
    naturalRatio: number;
    lockRatio: boolean;
    isSplitAnchored?: boolean;
    normalizedH?: boolean;
    layerType: string;
    startLayer?: any;
    groupMembers?: Layer[];
    groupBounds?: GroupBounds | null;
  }>({
    startX: 0,
    startY: 0,
    layerX: 0,
    layerY: 0,
    layerW: 400,
    layerH: 400,
    centerX: 200,
    centerY: 200,
    naturalRatio: 1,
    lockRatio: true,
    isSplitAnchored: false,
    normalizedH: false,
    layerType: 'media',
  });

  const handleLayerPointerDown = (
    layer: any,
    mode: LayerDragHandleMode,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (previewLocked) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setSelectedLayerId(layer.id);
    setLayerDragMode(mode);
    setActiveDraggingLayerId(layer.id);

    let effY = layer.y;
    let effH = layer.h;
    let normalizedH = false;

    if (layer.type === 'textCard' && normalizeTextLayer(layer).sizing !== 'fixed') {
      const escapedId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(layer.id)
          : String(layer.id).replace(/"/g, '\\"');
      const wrap = document.querySelector<HTMLElement>(`[data-pv-layer-id="${escapedId}"]`);
      const box = wrap?.querySelector('[data-tc-box]');
      if (wrap && box && previewScale > 0) {
        const wrapRect = wrap.getBoundingClientRect();
        const boxRect = box.getBoundingClientRect();
        if (boxRect.height > 0) {
          effY = Math.round(layer.y + (boxRect.top - wrapRect.top) / previewScale);
          effH = Math.max(20, Math.round(boxRect.height / previewScale));
          normalizedH = true;
        }
      }
    }

    const nw = layer.naturalWidth;
    const nh = layer.naturalHeight;
    const naturalRatio = nw && nh && nw > 0 && nh > 0 ? nw / nh : layer.w / effH || 1;
    const centerX = layer.x + layer.w / 2;
    const centerY = effY + effH / 2;
    // 仅导入的图片/视频媒体素材默认锁定原图比例；模板、蒙版、文字卡片等画布容器自由调节宽高
    const isLockedMedia = layer.type === 'media' && layer.lockRatio !== false;
    const isSplitAnchored = layerAnchor(layer as any) === 'split';
    const siblings = !e.altKey && layer.groupId && layers ? getGroupMembers(layers, layer.groupId) : [];
    const isGroupDrag = siblings.length >= 2 && Boolean(onBatchUpdateLayers);

    layerDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      layerX: layer.x,
      layerY: effY,
      layerW: layer.w,
      layerH: effH,
      centerX,
      centerY,
      naturalRatio,
      lockRatio: isLockedMedia,
      isSplitAnchored,
      normalizedH,
      layerType: layer.type || 'textCard',
      startLayer: {
        ...layer,
        y: effY,
        h: effH,
        font: layer.font ? { ...layer.font } : layer.font,
      },
      groupMembers: isGroupDrag ? structuredClone(siblings) : undefined,
      groupBounds: isGroupDrag ? getGroupBounds(siblings) : null,
    };
  };

  const handleLayerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!layerDragMode || !activeDraggingLayerId || !activeRow) return;
    const dx = (e.clientX - layerDragRef.current.startX) / previewScale;
    const dy = (e.clientY - layerDragRef.current.startY) / previewScale;
    const ref = layerDragRef.current;
    const CW = canvasW || 1080;
    const CH = canvasH;
    const actualSplitPx =
      typeof splitPx === 'number'
        ? splitPx
        : splitPxFor(activeRow.splitY ?? defaults.splitY ?? 0.5, canvasH);

    // 跟随分界线的图层：根据新的中心位置换算锚点偏移
    const applyAnchor = (patch: Record<string, any>, newY: number, newH: number) => {
      if (ref.isSplitAnchored) {
        const newOffset = Math.round(newY + newH / 2 - actualSplitPx);
        const nextBias = detectSplitAnchorBias(newOffset);
        patch.anchor = 'split';
        patch.anchorBias = nextBias;
        patch.anchorOffsetY = newOffset;
        if (ref.layerType === 'textCard' && ref.normalizedH) {
          patch.growFrom = nextBias === 'above' ? 'bottom' : nextBias === 'below' ? 'top' : 'center';
        }
      } else {
        patch.anchor = 'canvas';
        patch.anchorOffsetY = undefined;
      }
      return patch;
    };

    const clampPos = (pos: number, size: number, total: number) =>
      size <= total ? Math.max(0, Math.min(total - size, pos)) : Math.max(total - size, Math.min(0, pos));

    if (layerDragMode === 'move') {
      if (ref.groupMembers && ref.groupBounds && onBatchUpdateLayers) {
        let gDx = Math.round(dx);
        let gDy = Math.round(dy);
        if (e.shiftKey) {
          if (Math.abs(dx) >= Math.abs(dy)) gDy = 0;
          else gDx = 0;
        }
        let nextGX = ref.groupBounds.x + gDx;
        let nextGY = ref.groupBounds.y + gDy;
        if (layerClampToCanvas) {
          nextGX = Math.round(clampPos(nextGX, ref.groupBounds.w, CW));
          nextGY = Math.round(clampPos(nextGY, ref.groupBounds.h, CH));
        }
        onBatchUpdateLayers(
          buildGroupTranslatePatches(
            ref.groupMembers,
            nextGX - ref.groupBounds.x,
            nextGY - ref.groupBounds.y,
            actualSplitPx
          )
        );
        return;
      }

      let newX = Math.round(ref.layerX + dx);
      let newY = Math.round(ref.layerY + dy);
      if (e.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) newY = ref.layerY;
        else newX = ref.layerX;
      }
      if (layerClampToCanvas) {
        newX = Math.round(clampPos(newX, ref.layerW, CW));
        newY = Math.round(clampPos(newY, ref.layerH, CH));
      }
      const movePatch: Record<string, any> = { x: newX, y: newY };
      if (ref.normalizedH) {
        movePatch.h = ref.layerH;
      }
      onUpdateLayerProps(activeDraggingLayerId, applyAnchor(movePatch, newY, ref.layerH));
      return;
    }

    if (ref.groupMembers && ref.groupBounds && onBatchUpdateLayers) {
      const mode = layerDragMode;
      const hasE = mode.includes('e');
      const hasW = mode.includes('w');
      const hasN = mode.includes('n');
      const hasS = mode.includes('s');
      const isCorner = mode.length === 2;
      const proportional = !e.shiftKey;
      const fromCenter = Boolean(e.altKey);
      if (!layerDragHint || layerDragHint.proportional !== proportional || layerDragHint.fromCenter !== fromCenter) {
        setLayerDragHint({ proportional, fromCenter });
      }

      const GB = ref.groupBounds;
      const px = fromCenter ? 0.5 : hasW ? 1 : hasE ? 0 : 0.5;
      const py = fromCenter ? 0.5 : hasN ? 1 : hasS ? 0 : 0.5;
      const ax = GB.x + px * GB.w;
      const ay = GB.y + py * GB.h;
      const mult = fromCenter ? 2 : 1;

      let gW = GB.w + (hasE ? dx : hasW ? -dx : 0) * mult;
      let gH = GB.h + (hasS ? dy : hasN ? -dy : 0) * mult;

      const startInside = GB.x >= -1 && GB.y >= -1 && GB.x + GB.w <= CW + 1 && GB.y + GB.h <= CH + 1;
      const useClamp = layerClampToCanvas && startInside;
      const maxGW = useClamp
        ? Math.min(px > 0 ? ax / px : Infinity, px < 1 ? (CW - ax) / (1 - px) : Infinity)
        : Infinity;
      const maxGH = useClamp
        ? Math.min(py > 0 ? ay / py : Infinity, py < 1 ? (CH - ay) / (1 - py) : Infinity)
        : Infinity;

      if (proportional) {
        const fw = gW / Math.max(1, GB.w);
        const fh = gH / Math.max(1, GB.h);
        let f = isCorner ? (Math.abs(fw - 1) >= Math.abs(fh - 1) ? fw : fh) : hasE || hasW ? fw : fh;
        f = Math.max(f, 30 / Math.max(1, GB.w), 20 / Math.max(1, GB.h));
        f = Math.min(f, maxGW / Math.max(1, GB.w), maxGH / Math.max(1, GB.h));
        gW = Math.round(GB.w * f);
        gH = Math.round(GB.h * f);
      } else {
        gW = Math.round(Math.max(30, Math.min(maxGW, gW)));
        gH = Math.round(Math.max(20, Math.min(maxGH, gH)));
      }
      const nextBounds: GroupBounds = {
        x: Math.round(ax - px * gW),
        y: Math.round(ay - py * gH),
        w: gW,
        h: gH,
      };
      onBatchUpdateLayers(buildGroupScalePatches(ref.groupMembers, GB, nextBounds, actualSplitPx));
      return;
    }

    const mode = layerDragMode;
    const hasE = mode.includes('e');
    const hasW = mode.includes('w');
    const hasN = mode.includes('n');
    const hasS = mode.includes('s');
    const isCorner = mode.length === 2;
    const isInviteCard = ref.layerType === 'waCard';
    const waWidthOnly = isInviteCard && ref.startLayer?.sizing === 'fixed' && !isCorner && (hasE || hasW);
    const defaultProportional = ref.lockRatio || isCorner || (isInviteCard && !waWidthOnly);
    const proportional = defaultProportional ? !e.shiftKey : e.shiftKey;
    const fromCenter = e.altKey || (ref.lockRatio && proportional);
    if (!layerDragHint || layerDragHint.proportional !== proportional || layerDragHint.fromCenter !== fromCenter) {
      setLayerDragHint({ proportional, fromCenter });
    }

    const W0 = ref.layerW;
    const H0 = ref.layerH;
    const X0 = ref.layerX;
    const Y0 = ref.layerY;
    const minW = 30;
    const minH = 20;

    const px = fromCenter ? 0.5 : hasW ? 1 : hasE ? 0 : 0.5;
    const py = fromCenter ? 0.5 : hasN ? 1 : hasS ? 0 : 0.5;
    const ax = X0 + px * W0;
    const ay = Y0 + py * H0;
    const mult = fromCenter ? 2 : 1;

    let newW = W0 + (hasE ? dx : hasW ? -dx : 0) * mult;
    let newH = H0 + (hasS ? dy : hasN ? -dy : 0) * mult;

    const startInside = X0 >= -1 && Y0 >= -1 && X0 + W0 <= CW + 1 && Y0 + H0 <= CH + 1;
    const useClamp = layerClampToCanvas && startInside;
    const maxW = useClamp
      ? Math.min(px > 0 ? ax / px : Infinity, px < 1 ? (CW - ax) / (1 - px) : Infinity)
      : Infinity;
    const maxH = useClamp
      ? Math.min(py > 0 ? ay / py : Infinity, py < 1 ? (CH - ay) / (1 - py) : Infinity)
      : Infinity;

    let f = 1;
    if (proportional) {
      const ratio = ref.lockRatio ? ref.naturalRatio || W0 / H0 : W0 / H0;
      const fw = newW / W0;
      const fh = newH / H0;
      if (isCorner) f = Math.abs(fw - 1) >= Math.abs(fh - 1) ? fw : fh;
      else f = hasE || hasW ? fw : fh;
      f = Math.max(f, minW / W0, minH / H0);
      f = Math.min(f, maxW / W0, maxH / H0);
      newW = W0 * f;
      newH = ref.lockRatio ? newW / ratio : H0 * f;
    } else {
      newW = Math.max(minW, Math.min(maxW, newW));
      newH = Math.max(minH, Math.min(maxH, newH));
    }

    newW = Math.round(newW);
    newH = Math.round(newH);
    const newX = Math.round(ax - px * newW);
    const newY = Math.round(ay - py * newH);

    let patch: Record<string, any> = { x: newX, y: newY, w: newW, h: newH };

    if (isInviteCard && !proportional) {
      patch = { x: newX, w: newW };
    } else if (proportional && (ref.layerType === 'textCard' || ref.layerType === 'waCard') && ref.startLayer) {
      const scaled = buildScalePatch(ref.startLayer, f, 0);
      patch = { ...scaled, x: newX, y: newY, w: newW, h: newH };
    } else if (ref.layerType === 'media') {
      patch.lockRatio = ref.lockRatio ? proportional : false;
    }

    if (!proportional && !isInviteCard && ref.layerType === 'textCard' && (hasN || hasS)) {
      patch.heightMode = 'fixed';
      patch.sizing = 'fixed';
    }

    onUpdateLayerProps(activeDraggingLayerId, applyAnchor(patch, newY, newH));
  };

  const handleLayerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setLayerDragMode(null);
    setActiveDraggingLayerId(null);
    setLayerDragHint(null);
  };

  return {
    layerDragMode,
    activeDraggingLayerId,
    layerDragHint,
    handleLayerPointerDown,
    handleLayerPointerMove,
    handleLayerPointerUp,
  };
}
