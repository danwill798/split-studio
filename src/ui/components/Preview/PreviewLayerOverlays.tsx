import React, { useEffect, useRef } from 'react';
import { Copy, EyeOff, Trash2 } from 'lucide-react';
import { RenderSpec, Row } from '../../../shared/types.js';
import { computeSplitAnchorOffset, layerAnchor } from '../../../shared/layout.js';
import { getGroupBounds } from '../../../shared/layer-groups.js';
import { normalizeTextLayer } from '../../../shared/text-layer.js';
import { computeLayerAnimFrame } from '../../../shared/layer-anim.js';
import {
  computeMediaVideoTargetTime,
  getLayerContentZIndex,
  isVideoMediaPath,
  shouldLayerPassThroughPointer,
} from '../../../shared/media-layer.js';
import { TextCard } from '../../../remotion/components/TextCard';
import { WaCard } from '../../../remotion/components/WaCard';
import { TextGuidesOverlay } from './TextGuidesOverlay.js';
import { useTextBoxOffset } from './useTextBoxOffset.js';

function isAutoTextLayer(layer: any): boolean {
  return layer?.type === 'textCard' && normalizeTextLayer(layer).sizing !== 'fixed';
}

export type LayerDragMode = 'move' | 'nw' | 'ne' | 'se' | 'sw' | 'n' | 's' | 'e' | 'w';

export interface PreviewLayerOverlaysProps {
  layers: RenderSpec['layers'];
  showLayers: boolean;
  showGuides: boolean;
  previewTime: number;
  isPlaying?: boolean;
  previewScale: number;
  canvasW?: number;
  canvasH?: number;
  splitPx?: number;
  selectedLayerId: string | null;
  setSelectedLayerId: (id: string | null) => void;
  selectedLayerIds?: string[];
  onToggleMultiSelectLayer?: (id: string) => void;
  onClearMultiSelect?: () => void;
  onGroupMultiSelected?: () => void;
  onCopyMultiSelected?: () => void;
  activeDraggingLayerId: string | null;
  layerDragMode: LayerDragMode | null;
  layerDragHint: { proportional: boolean; fromCenter: boolean } | null;
  activeRow: Row;
  onLayerPointerDown: (layer: any, mode: LayerDragMode, e: React.PointerEvent<HTMLDivElement>) => void;
  onUpdateLayerProps: (layerId: string, patch: Record<string, any>) => void;
  onDeleteLayer?: (layerId: string) => void;
  onDuplicateLayer?: (layerId: string) => void;
}

interface MediaVideoOverlayProps {
  mediaSrc: string;
  layer: any;
  previewTime: number;
  isPlaying: boolean;
  onUpdateLayerProps: (layerId: string, patch: Record<string, any>) => void;
}

/**
 * 视频类覆层素材实时同步播放器：
 * - 与主时间轴 previewTime / isPlaying 严格同步（支持暂停定格、拖动时间轴精准跳帧、循环/单次播放）
 * - 首次加载元数据后自动按真实视频宽高比校准尺寸，保持中心坐标不变
 */
const MediaVideoOverlay: React.FC<MediaVideoOverlayProps> = ({
  mediaSrc,
  layer,
  previewTime,
  isPlaying,
  onUpdateLayerProps,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const loopEnabled = layer.loop !== false;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    const target = computeMediaVideoTargetTime(previewTime, layer.start ?? 0, dur, loopEnabled);
    const rel = Math.max(0, previewTime - (layer.start ?? 0));
    const isEndedOnce = !loopEnabled && dur > 0 && rel >= dur;

    if (isPlaying && !isEndedOnce) {
      if (Math.abs(el.currentTime - target) > 0.35) {
        try {
          el.currentTime = target;
        } catch {}
      }
      if (el.paused) {
        el.play().catch(() => {});
      }
    } else {
      if (!el.paused) {
        el.pause();
      }
      if (Math.abs(el.currentTime - target) > 0.04) {
        try {
          el.currentTime = target;
        } catch {}
      }
    }
  }, [previewTime, isPlaying, layer.start, loopEnabled, mediaSrc]);

  const handleLoadedMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    const nw = v.videoWidth;
    const nh = v.videoHeight;
    if (nw > 0 && nh > 0) {
      const trueRatio = nw / nh;
      const curRatio = layer.w / layer.h;
      const isMismatch = layer.lockRatio !== false && Math.abs(curRatio - trueRatio) > 0.02;
      const isUnset = !layer.naturalWidth || !layer.naturalHeight;
      if (isMismatch || isUnset) {
        const cx = layer.x + layer.w / 2;
        const cy = layer.y + layer.h / 2;
        const newW = layer.w;
        const newH =
          layer.lockRatio === false ? layer.h : Math.max(10, Math.round(newW / trueRatio));
        const newX = Math.round(cx - newW / 2);
        const newY = Math.round(cy - newH / 2);
        onUpdateLayerProps(layer.id, {
          naturalWidth: nw,
          naturalHeight: nh,
          w: newW,
          h: newH,
          x: newX,
          y: newY,
        });
      }
    }
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const target = computeMediaVideoTargetTime(previewTime, layer.start ?? 0, dur, loopEnabled);
    try {
      v.currentTime = target;
    } catch {}
  };

  return (
    <video
      ref={videoRef}
      src={mediaSrc}
      loop={loopEnabled}
      muted
      playsInline
      preload="auto"
      onLoadedMetadata={handleLoadedMetadata}
      style={{
        width: '100%',
        height: '100%',
        objectFit: layer.fit === 'cover' ? 'cover' : 'contain',
        display: 'block',
        transform:
          [
            layer.rotation ? `rotate(${layer.rotation}deg)` : '',
            layer.flipH ? 'scaleX(-1)' : '',
            layer.flipV ? 'scaleY(-1)' : '',
          ]
            .filter(Boolean)
            .join(' ') || undefined,
        transformOrigin: 'center center',
        pointerEvents: 'none',
      }}
    />
  );
};

export const PreviewLayerOverlays: React.FC<PreviewLayerOverlaysProps> = ({
  layers,
  showLayers,
  showGuides,
  previewTime,
  isPlaying = false,
  previewScale,
  canvasW = 1080,
  canvasH = 1920,
  splitPx,
  selectedLayerId,
  setSelectedLayerId,
  selectedLayerIds = [],
  onToggleMultiSelectLayer,
  onClearMultiSelect,
  onGroupMultiSelected,
  onCopyMultiSelected,
  activeDraggingLayerId,
  layerDragMode,
  layerDragHint,
  activeRow,
  onLayerPointerDown,
  onUpdateLayerProps,
  onDeleteLayer,
  onDuplicateLayer,
}) => {
  const selectedLayerRef = useRef<HTMLDivElement | null>(null);
  const selectedIdx = layers.findIndex((l) => l.id === selectedLayerId);
  const selectedLayer = selectedIdx >= 0 ? layers[selectedIdx] : null;
  const selectedBoxOffset = useTextBoxOffset(
    selectedLayerRef,
    Boolean(selectedLayer && isAutoTextLayer(selectedLayer)),
    [selectedLayerId, selectedLayer, previewScale, previewTime]
  );

  if (!showLayers) return null;

  const effectiveCanvasW = canvasW || 1080;
  const effectiveCanvasH = canvasH || 1920;
  const effectiveSplitPx =
    splitPx ?? (activeRow.splitY ?? 0.5) * effectiveCanvasH;

  const handleSize = 8;
  const isSelectedVisible =
    selectedLayer &&
    selectedLayer.enabled !== false &&
    previewTime >= selectedLayer.start &&
    previewTime <= selectedLayer.end;

  const visibleGroupMembers =
    showGuides && selectedLayer && isSelectedVisible && selectedLayer.groupId
      ? layers.filter(
          (l) =>
            l.groupId === selectedLayer.groupId &&
            l.enabled !== false &&
            previewTime >= l.start &&
            previewTime <= l.end
        )
      : [];
  const activeGroupBounds =
    visibleGroupMembers.length >= 2 ? getGroupBounds(visibleGroupMembers) : null;

  const visibleMultiLayers =
    showGuides && selectedLayerIds.length >= 2
      ? layers.filter(
          (l) =>
            selectedLayerIds.includes(l.id) &&
            l.enabled !== false &&
            previewTime >= l.start &&
            previewTime <= l.end
        )
      : [];
  const multiSelectBounds =
    visibleMultiLayers.length >= 2 ? getGroupBounds(visibleMultiLayers) : null;

  return (
    <>
      {/* 1. 真实遮挡关系渲染层：严格按数组顺序叠加（layers[0]在最下，layers[last]在最顶），绝不因选中而篡改谁遮挡谁 */}
      {layers.map((layer, layerIdx) => {
        if (layer.enabled === false) return null;
        const isVisible = previewTime >= layer.start && previewTime <= layer.end;
        if (!isVisible) return null;

        const anim = computeLayerAnimFrame(
          layer,
          previewTime,
          layer.end,
          effectiveCanvasW,
          effectiveCanvasH
        );
        const opacity = (layer.opacity ?? 1) * anim.opacityFactor;
        const animTransform =
          anim.dx !== 0 || anim.dy !== 0 || anim.scale !== 1
            ? `translate(${(anim.dx * previewScale).toFixed(2)}px, ${(anim.dy * previewScale).toFixed(2)}px) scale(${anim.scale.toFixed(4)})`
            : undefined;

        const isSelected = layer.id === selectedLayerId;
        const autoText = isAutoTextLayer(layer);
        const passThrough = shouldLayerPassThroughPointer(
          layer,
          effectiveCanvasW,
          effectiveCanvasH
        );
        const leftPx = layer.x * previewScale;
        const topPx = layer.y * previewScale;
        const widthPx = layer.w * previewScale;
        const heightPx = layer.h * previewScale;

        const rawBlend = layer.type === 'media' ? (layer as any).blendMode : undefined;
        const activeBlend = rawBlend && rawBlend !== 'source-over' ? rawBlend : undefined;

        return (
          <div
            key={layer.id}
            ref={isSelected ? selectedLayerRef : undefined}
            data-pv-layer-id={layer.id}
            className={autoText ? 'pv-text-auto' : undefined}
            onClick={(e) => {
              e.stopPropagation();
              if ((e.ctrlKey || e.metaKey || e.shiftKey) && onToggleMultiSelectLayer) {
                e.preventDefault();
                onToggleMultiSelectLayer(layer.id);
                return;
              }
              onClearMultiSelect?.();
              setSelectedLayerId(layer.id);
            }}
            style={{
              position: 'absolute',
              left: leftPx,
              top: topPx,
              width: widthPx,
              height: heightPx,
              zIndex: getLayerContentZIndex(layerIdx),
              mixBlendMode: activeBlend as any,
              pointerEvents: autoText || passThrough ? 'none' : 'auto',
              cursor: isSelected && showGuides ? 'move' : 'pointer',
              userSelect: 'none',
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                opacity,
                transform: animTransform,
                transformOrigin: 'center center',
                overflow:
                  layer.type === 'media' &&
                  (layer as any).fit === 'cover' &&
                  !((layer as any).rotation && (layer as any).rotation % 360 !== 0)
                    ? 'hidden'
                    : 'visible',
                pointerEvents: 'none',
              }}
            >
              {layer.type === 'media' &&
                (() => {
                  const mediaSrc = layer.src
                    ? layer.src.startsWith('http') || layer.src.startsWith('data:')
                      ? layer.src
                      : `/media?path=${encodeURIComponent(layer.src)}`
                    : '';
                  const isVideo = isVideoMediaPath(layer.src);
                  return mediaSrc ? (
                    isVideo ? (
                      <MediaVideoOverlay
                        mediaSrc={mediaSrc}
                        layer={layer}
                        previewTime={previewTime}
                        isPlaying={isPlaying}
                        onUpdateLayerProps={onUpdateLayerProps}
                      />
                    ) : (
                      <img
                        src={mediaSrc}
                        alt={layer.name}
                        onLoad={(e) => {
                          const imgEl = e.currentTarget;
                          const nw = imgEl.naturalWidth;
                          const nh = imgEl.naturalHeight;
                          if (nw > 0 && nh > 0) {
                            const curL = layer as any;
                            const trueRatio = nw / nh;
                            const curRatio = curL.w / curL.h;
                            const isMismatch =
                              curL.lockRatio !== false && Math.abs(curRatio - trueRatio) > 0.02;
                            const isUnset = !curL.naturalWidth || !curL.naturalHeight;
                            if (isMismatch || isUnset) {
                              const cx = curL.x + curL.w / 2;
                              const cy = curL.y + curL.h / 2;
                              const newW = curL.w;
                              const newH =
                                curL.lockRatio === false
                                  ? curL.h
                                  : Math.max(10, Math.round(newW / trueRatio));
                              const newX = Math.round(cx - newW / 2);
                              const newY = Math.round(cy - newH / 2);
                              onUpdateLayerProps(curL.id, {
                                naturalWidth: nw,
                                naturalHeight: nh,
                                w: newW,
                                h: newH,
                                x: newX,
                                y: newY,
                              });
                            }
                          }
                        }}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: (layer as any).fit === 'cover' ? 'cover' : 'contain',
                          display: 'block',
                          transform:
                            [
                              (layer as any).rotation ? `rotate(${(layer as any).rotation}deg)` : '',
                              (layer as any).flipH ? 'scaleX(-1)' : '',
                              (layer as any).flipV ? 'scaleY(-1)' : '',
                            ]
                              .filter(Boolean)
                              .join(' ') || undefined,
                          transformOrigin: 'center center',
                        }}
                      />
                    )
                  ) : (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        border: '1px dashed #38bdf8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#38bdf8',
                        fontSize: 10,
                        background: 'rgba(56, 189, 248, 0.1)',
                        borderRadius: 4,
                      }}
                    >
                      媒体素材
                    </div>
                  );
                })()}

              {layer.type === 'textCard' && (
                <div
                  style={{
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top left',
                    width: layer.w,
                    height: layer.h,
                  }}
                >
                  <TextCard layer={layer} text={layer.text} />
                </div>
              )}

              {layer.type === 'waCard' && (
                <div
                  style={{
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top left',
                    width: layer.w,
                    height: layer.h,
                  }}
                >
                  <WaCard
                    layer={layer}
                    text={layer.text}
                    onMeasure={(mw, mh) => {
                      const isFull = layer.sizing === 'fullWidth';
                      const isAuto = !layer.sizing || layer.sizing === 'auto';
                      const nw = Math.round(mw);
                      const nh = Math.round(mh);
                      if (!nw || !nh) return;
                      const dh = Math.abs(nh - layer.h);

                      // 若图层跟随中缝且带有上/下贴缝偏向，尺寸高度变化时同步刷新 anchorOffsetY 保持贴缝间距恒定
                      const splitPatch: Record<string, any> = {};
                      let nextY = Math.round(layer.y + (layer.h - nh) / 2);
                      if (
                        layerAnchor(layer) === 'split' &&
                        (layer.anchorBias === 'above' || layer.anchorBias === 'below')
                      ) {
                        const bias = layer.anchorBias;
                        const oldOffset =
                          typeof layer.anchorOffsetY === 'number'
                            ? layer.anchorOffsetY
                            : computeSplitAnchorOffset(bias, layer.h);
                        const nudge = oldOffset - computeSplitAnchorOffset(bias, layer.h);
                        const newOffset = computeSplitAnchorOffset(bias, nh, nudge);
                        splitPatch.anchor = 'split';
                        splitPatch.anchorOffsetY = newOffset;
                        nextY = Math.round(
                          layer.y + layer.h / 2 + (newOffset - oldOffset) - nh / 2
                        );
                      }

                      if (isFull) {
                        // 通栏满宽平铺：宽度始终锁定当前画布宽度，x=0，高度随内容自适应
                        if (layer.w === effectiveCanvasW && layer.x === 0 && dh < 2) return;
                        const hasCustom = Boolean(Array.isArray(activeRow.customLayers));
                        if (!isSelected && !hasCustom) return;
                        onUpdateLayerProps(layer.id, {
                          w: effectiveCanvasW,
                          x: 0,
                          h: nh,
                          y: nextY,
                          ...splitPatch,
                        });
                        return;
                      }
                      const dw = isAuto ? Math.abs(nw - layer.w) : 0;
                      if (dw < 2 && dh < 2) return;
                      const hasCustom = Boolean(Array.isArray(activeRow.customLayers));
                      if (!isSelected && !hasCustom) return;
                      const tw = isAuto ? nw : layer.w;
                      onUpdateLayerProps(layer.id, {
                        w: tw,
                        h: nh,
                        x: Math.round(layer.x + (layer.w - tw) / 2),
                        y: nextY,
                        ...splitPatch,
                      });
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })}

      {/* 1.5 文字卡排版参考线层（仅预览，zIndex: 47 位于选框手柄之下） */}
      {showGuides &&
        selectedLayer &&
        isSelectedVisible &&
        selectedLayer.type === 'textCard' && (
          <TextGuidesOverlay
            layer={selectedLayer}
            previewScale={previewScale}
            canvasW={effectiveCanvasW}
            canvasH={effectiveCanvasH}
            splitPx={effectiveSplitPx}
            layerWrapperRef={selectedLayerRef}
            hideLabels={activeDraggingLayerId === selectedLayer.id}
          />
        )}

      {/* 1.6 分组组合联动虚线框（仅预览，显示同组其它成员与联合包围盒） */}
      {showGuides &&
        selectedLayer &&
        isSelectedVisible &&
        activeGroupBounds && (
          <>
            {visibleGroupMembers
              .filter((m) => m.id !== selectedLayer.id)
              .map((m) => (
                <div
                  key={`grp-sib-${m.id}`}
                  style={{
                    position: 'absolute',
                    left: m.x * previewScale,
                    top: m.y * previewScale,
                    width: m.w * previewScale,
                    height: m.h * previewScale,
                    zIndex: 47,
                    pointerEvents: 'none',
                    border: '1px dashed rgba(251, 191, 36, 0.6)',
                    borderRadius: 3,
                  }}
                />
              ))}
            <div
              style={{
                position: 'absolute',
                left: activeGroupBounds.x * previewScale - 3,
                top: activeGroupBounds.y * previewScale - 3,
                width: activeGroupBounds.w * previewScale + 6,
                height: activeGroupBounds.h * previewScale + 6,
                zIndex: 47,
                pointerEvents: 'none',
                border: '1.5px dashed rgba(251, 191, 36, 0.85)',
                borderRadius: 4,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  bottom: '100%',
                  left: 0,
                  marginBottom: 2,
                  background: 'rgba(245, 158, 11, 0.92)',
                  color: '#0f172a',
                  fontSize: 8.5,
                  fontWeight: 700,
                  padding: '0 5px',
                  borderRadius: 3,
                  whiteSpace: 'nowrap',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.45)',
                }}
              >
                📦 {selectedLayer.groupName || '组合'} ({visibleGroupMembers.length}层 · Alt单调)
              </div>
            </div>
          </>
        )}

      {/* 1.7 画布 Ctrl/Shift+点击多选外框与「一键合并打组」浮条 */}
      {showGuides && visibleMultiLayers.length >= 2 && multiSelectBounds && (
        <>
          {visibleMultiLayers.map((m) => (
            <div
              key={`ms-${m.id}`}
              style={{
                position: 'absolute',
                left: m.x * previewScale,
                top: m.y * previewScale,
                width: m.w * previewScale,
                height: m.h * previewScale,
                zIndex: 51,
                pointerEvents: 'none',
                border: '1.5px solid #f59e0b',
                borderRadius: 3,
              }}
            />
          ))}
          <div
            style={{
              position: 'absolute',
              left: multiSelectBounds.x * previewScale - 4,
              top: multiSelectBounds.y * previewScale - 4,
              width: multiSelectBounds.w * previewScale + 8,
              height: multiSelectBounds.h * previewScale + 8,
              zIndex: 52,
              pointerEvents: 'none',
              border: '1.5px dashed #fbbf24',
              borderRadius: 5,
            }}
          >
            <div
              style={{
                position: 'absolute',
                bottom: '100%',
                left: 0,
                marginBottom: 4,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                background: 'rgba(15, 23, 42, 0.94)',
                border: '1px solid rgba(251, 191, 36, 0.65)',
                borderRadius: 5,
                padding: '2px 6px',
                pointerEvents: 'auto',
                whiteSpace: 'nowrap',
                boxShadow: '0 4px 12px rgba(0,0,0,0.6)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <span style={{ fontSize: 9.5, fontWeight: 700, color: '#fde68a' }}>
                已选 {visibleMultiLayers.length} 层
              </span>
              {onGroupMultiSelected && (
                <button
                  type="button"
                  onClick={() => onGroupMultiSelected()}
                  style={{
                    height: 18,
                    padding: '0 6px',
                    borderRadius: 3,
                    border: 'none',
                    background: '#f59e0b',
                    color: '#0f172a',
                    fontSize: 9.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  🔗 合并打组
                </button>
              )}
              {onCopyMultiSelected && (
                <button
                  type="button"
                  onClick={() => onCopyMultiSelected()}
                  style={{
                    height: 18,
                    padding: '0 6px',
                    borderRadius: 3,
                    border: '1px solid rgba(56, 189, 248, 0.5)',
                    background: 'rgba(56, 189, 248, 0.16)',
                    color: '#7dd3fc',
                    fontSize: 9.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  复制
                </button>
              )}
              {onClearMultiSelect && (
                <button
                  type="button"
                  onClick={() => onClearMultiSelect()}
                  style={{
                    height: 18,
                    padding: '0 4px',
                    borderRadius: 3,
                    border: 'none',
                    background: 'transparent',
                    color: '#94a3b8',
                    fontSize: 10,
                    cursor: 'pointer',
                  }}
                  title="取消多选"
                >
                  ×
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {/* 2. 独立顶层选框与缩放手柄层：即使选中的是下层被遮挡图层，线框与手柄依然清晰可拖拽，且绝不破坏真实遮挡层级 */}
      {showGuides &&
        selectedLayer &&
        isSelectedVisible &&
        (() => {
          const useVisualBox = isAutoTextLayer(selectedLayer) && selectedBoxOffset !== null;
          const selectedPassThrough = shouldLayerPassThroughPointer(
            selectedLayer,
            effectiveCanvasW,
            effectiveCanvasH
          );
          const leftPx = selectedLayer.x * previewScale;
          const topPx = useVisualBox
            ? selectedLayer.y * previewScale + selectedBoxOffset!.top
            : selectedLayer.y * previewScale;
          const widthPx = selectedLayer.w * previewScale;
          const heightPx = useVisualBox ? selectedBoxOffset!.height : selectedLayer.h * previewScale;
          const total = layers.length;
          const stackBadge =
            total <= 1
              ? '顶层'
              : selectedIdx === total - 1
              ? '顶层'
              : selectedIdx === 0
              ? '下层'
              : `第${total - selectedIdx}层`;

          return (
            <div
              style={{
                position: 'absolute',
                left: leftPx,
                top: topPx,
                width: widthPx,
                height: heightPx,
                zIndex: 48,
                pointerEvents: 'none',
                userSelect: 'none',
              }}
            >
              <div
                onPointerDown={(e) => {
                  if ((e.ctrlKey || e.metaKey || e.shiftKey) && onToggleMultiSelectLayer) {
                    e.stopPropagation();
                    e.preventDefault();
                    onToggleMultiSelectLayer(selectedLayer.id);
                    return;
                  }
                  onLayerPointerDown(selectedLayer, 'move', e);
                }}
                onDoubleClick={() => {
                  onUpdateLayerProps(selectedLayer.id, {
                    x: Math.round((1080 - selectedLayer.w) / 2),
                  });
                }}
                style={{
                  position: 'absolute',
                  inset: -2,
                  border: selectedPassThrough
                    ? '1.5px dashed rgba(56, 189, 248, 0.72)'
                    : '1.5px solid #38bdf8',
                  boxShadow: selectedPassThrough
                    ? 'none'
                    : '0 0 10px rgba(56, 189, 248, 0.55)',
                  borderRadius: 3,
                  pointerEvents: selectedPassThrough ? 'none' : 'auto',
                  cursor: selectedPassThrough ? 'default' : 'move',
                }}
                title={
                  selectedPassThrough
                    ? '全画布氛围/锁定层已自动开启鼠标穿透，可在右侧图层列表微调或删除'
                    : activeGroupBounds
                    ? '按住拖拽整组移动（按住 Alt 可单独微调本层），双击水平居中'
                    : '按住拖拽移动图层坐标，双击水平居中'
                }
              />

              <div
                style={{
                  position: 'absolute',
                  top: -20,
                  left: 0,
                  background: '#0284c7',
                  color: '#fff',
                  fontSize: 9,
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: '3px 3px 0 0',
                  whiteSpace: 'nowrap',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  boxShadow: '0 2px 4px rgba(0,0,0,0.5)',
                  pointerEvents: 'auto',
                }}
              >
                <span
                  style={{
                    background: 'rgba(0,0,0,0.28)',
                    padding: '0 4px',
                    borderRadius: 2,
                    fontSize: 8,
                    color: '#bae6fd',
                  }}
                >
                  {stackBadge}
                </span>
                <span>{selectedLayer.name || '图层'}</span>
                {selectedPassThrough && (
                  <span
                    style={{
                      background: 'rgba(16, 185, 129, 0.35)',
                      padding: '0 4px',
                      borderRadius: 2,
                      fontSize: 8,
                      color: '#d1fae5',
                    }}
                  >
                    画布穿透
                  </span>
                )}
                <span style={{ opacity: 0.85, fontSize: 8 }}>
                  {Math.round(selectedLayer.w)}×
                  {Math.round(useVisualBox ? selectedBoxOffset!.height / previewScale : selectedLayer.h)}
                </span>
                {activeDraggingLayerId === selectedLayer.id &&
                  layerDragMode &&
                  layerDragMode !== 'move' &&
                  layerDragHint && (
                    <span
                      style={{
                        fontSize: 8,
                        padding: '0 4px',
                        borderRadius: 3,
                        background: layerDragHint.proportional
                          ? '#10b981'
                          : 'rgba(255,255,255,0.22)',
                      }}
                    >
                      {layerDragHint.proportional ? '等比' : '自由 · Shift等比'}
                      {layerDragHint.fromCenter ? ' · 中心' : ' · Alt中心'}
                    </span>
                  )}
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateLayerProps(selectedLayer.id, { enabled: false });
                  }}
                  style={{
                    width: 16,
                    height: 16,
                    padding: 0,
                    background: 'rgba(255, 255, 255, 0.2)',
                    border: 'none',
                    color: '#fff',
                    borderRadius: 3,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="隐藏此图层 (可在右侧图层列表中点眼睛重新显示)"
                >
                  <EyeOff size={10} />
                </button>
                {onDuplicateLayer && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicateLayer(selectedLayer.id);
                    }}
                    style={{
                      width: 16,
                      height: 16,
                      padding: 0,
                      background: 'rgba(255, 255, 255, 0.2)',
                      border: 'none',
                      color: '#fff',
                      borderRadius: 3,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    title="复制此图层"
                  >
                    <Copy size={10} />
                  </button>
                )}
                {onDeleteLayer && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteLayer(selectedLayer.id);
                    }}
                    style={{
                      width: 16,
                      height: 16,
                      padding: 0,
                      background: 'rgba(239, 68, 68, 0.85)',
                      border: 'none',
                      color: '#fff',
                      borderRadius: 3,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    title="删除此图层 (Delete)"
                  >
                    <Trash2 size={10} />
                  </button>
                )}
              </div>

              {(selectedLayer.type === 'media' && (selectedLayer as any).lockRatio !== false
                ? (['nw', 'ne', 'se', 'sw'] as const)
                : (['nw', 'ne', 'se', 'sw', 'n', 's', 'e', 'w'] as const)
              ).map((dir) => {
                const isCorner = dir.length === 2;
                const isNorth = dir.includes('n');
                const isSouth = dir.includes('s');
                const isWest = dir.includes('w');
                const isEast = dir.includes('e');
                const cursor =
                  dir === 'nw' || dir === 'se'
                    ? 'nwse-resize'
                    : dir === 'ne' || dir === 'sw'
                    ? 'nesw-resize'
                    : dir === 'n' || dir === 's'
                    ? 'ns-resize'
                    : 'ew-resize';
                const isLockedMedia =
                  selectedLayer.type === 'media' && (selectedLayer as any).lockRatio !== false;
                return (
                  <div
                    key={dir}
                    onPointerDown={(e) => onLayerPointerDown(selectedLayer, dir, e)}
                    style={{
                      position: 'absolute',
                      top: isNorth
                        ? -handleSize / 2
                        : !isSouth
                        ? `calc(50% - ${handleSize / 2}px)`
                        : undefined,
                      bottom: isSouth ? -handleSize / 2 : undefined,
                      left: isWest
                        ? -handleSize / 2
                        : !isEast
                        ? `calc(50% - ${handleSize / 2}px)`
                        : undefined,
                      right: isEast ? -handleSize / 2 : undefined,
                      width: dir === 'n' || dir === 's' ? handleSize + 6 : handleSize,
                      height: dir === 'e' || dir === 'w' ? handleSize + 6 : handleSize,
                      background: isCorner ? '#ffffff' : '#38bdf8',
                      border: '2px solid #0284c7',
                      borderRadius: isCorner ? 2 : 4,
                      boxShadow: '0 1px 4px rgba(0,0,0,0.6)',
                      cursor,
                      pointerEvents: 'auto',
                    }}
                    title={
                      isLockedMedia
                        ? '中心等比缩放（保持导入素材原比例，四周对称展开）'
                        : '自由调节模板/蒙版/卡片画布宽高尺寸'
                    }
                  />
                );
              })}
            </div>
          );
        })()}
    </>
  );
};
