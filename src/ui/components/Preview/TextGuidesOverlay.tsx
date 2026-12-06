import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextCardLayer } from '../../../shared/types.js';
import { normalizeTextLayer } from '../../../shared/text-layer.js';
import { layerAnchor } from '../../../shared/layout.js';
import { measureTextFit } from '../../../remotion/components/TextCard';
import { useTextGuidePrefs } from './textGuidePrefs.js';

export interface TextGuidesOverlayProps {
  layer: TextCardLayer & { text?: string };
  previewScale: number;
  canvasW: number;
  canvasH: number;
  splitPx: number;
  layerWrapperRef?: React.RefObject<HTMLDivElement | null>;
  hideLabels?: boolean;
}

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

function sameRect(a: RectBox | null, b: RectBox | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.left - b.left) <= 0.3 &&
    Math.abs(a.top - b.top) <= 0.3 &&
    Math.abs(a.width - b.width) <= 0.3 &&
    Math.abs(a.height - b.height) <= 0.3
  );
}

function toRelativeRect(el: Element | null, origin: DOMRect): RectBox | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 && r.height <= 0) return null;
  const left = r.left - origin.left;
  const top = r.top - origin.top;
  return {
    left,
    top,
    width: r.width,
    height: r.height,
    right: left + r.width,
    bottom: top + r.height,
  };
}

const PILL_BASE: React.CSSProperties = {
  position: 'absolute',
  fontSize: 9,
  fontWeight: 700,
  lineHeight: 1.25,
  padding: '0 4px',
  borderRadius: 3,
  opacity: 0.9,
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
  fontVariantNumeric: 'tabular-nums',
  boxShadow: '0 1px 4px rgba(0, 0, 0, 0.55)',
};

export const TextGuidesOverlay: React.FC<TextGuidesOverlayProps> = ({
  layer,
  previewScale,
  canvasW,
  canvasH,
  splitPx,
  layerWrapperRef,
  hideLabels = false,
}) => {
  const prefs = useTextGuidePrefs();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [boxRect, setBoxRect] = useState<RectBox | null>(null);
  const [textRect, setTextRect] = useState<RectBox | null>(null);

  const norm = useMemo(() => normalizeTextLayer(layer), [layer]);
  const effectiveText = useMemo(() => {
    if (layer.fixedText) return layer.defaultText || '';
    return layer.text && layer.text.trim() !== '' ? layer.text : layer.defaultText || '';
  }, [layer.fixedText, layer.text, layer.defaultText]);

  const fit = useMemo(() => measureTextFit(effectiveText, norm), [effectiveText, norm]);

  useEffect(() => {
    let rafId = 0;
    let ro: ResizeObserver | null = null;

    const findLayerRoot = (): HTMLElement | null => {
      if (layerWrapperRef?.current) return layerWrapperRef.current;
      const parent = overlayRef.current?.parentElement;
      if (!parent) return null;
      const candidates = parent.querySelectorAll<HTMLElement>('[data-pv-layer-id]');
      for (let i = 0; i < candidates.length; i++) {
        if (candidates[i].dataset.pvLayerId === layer.id) {
          return candidates[i];
        }
      }
      return null;
    };

    const measure = () => {
      const overlayEl = overlayRef.current;
      if (!overlayEl) return;
      const origin = overlayEl.getBoundingClientRect();
      const rootEl = findLayerRoot();
      if (!rootEl) {
        setBoxRect((prev) => (prev === null ? prev : null));
        setTextRect((prev) => (prev === null ? prev : null));
        return;
      }
      const boxEl = rootEl.querySelector('[data-tc-box]');
      const textEl = rootEl.querySelector('[data-tc-text]');
      const nextBox = toRelativeRect(boxEl, origin);
      const nextText = toRelativeRect(textEl, origin);
      setBoxRect((prev) => (sameRect(prev, nextBox) ? prev : nextBox));
      setTextRect((prev) => (sameRect(prev, nextText) ? prev : nextText));
    };

    const scheduleMeasure = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        measure();
      });
    };

    scheduleMeasure();

    if (typeof ResizeObserver !== 'undefined') {
      const rootEl = findLayerRoot();
      const boxEl = rootEl?.querySelector('[data-tc-box]');
      const textEl = rootEl?.querySelector('[data-tc-text]');
      ro = new ResizeObserver(scheduleMeasure);
      if (boxEl) ro.observe(boxEl);
      if (textEl) ro.observe(textEl);
      if (overlayRef.current) ro.observe(overlayRef.current);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [layer, layer.id, layer.text, previewScale, canvasW, canvasH, splitPx, layerWrapperRef]);

  const containerW = canvasW * previewScale;

  const isShrink = norm.overflow === 'shrink' || Boolean(layer.autoShrink);
  const isSplit = layerAnchor(layer) === 'split';
  const pad = norm.box.padding;

  // 最大高度 / 行数上限参考线坐标
  let maxHBounds: { topY: number; botY: number } | null = null;
  if (prefs.maxHeight && isShrink) {
    if (norm.sizing === 'fixed') {
      maxHBounds = {
        topY: layer.y * previewScale,
        botY: (layer.y + layer.h) * previewScale,
      };
    } else if (norm.maxLines > 0 && boxRect) {
      const scales = norm.text.lineScales.slice(0, norm.maxLines);
      const avgScale =
        scales.length > 0 ? scales.reduce((acc, s) => acc + s, 0) / scales.length : 1;
      const estH =
        norm.maxLines * norm.text.size * norm.text.lineHeight * avgScale +
        pad.top +
        pad.bottom;
      const estHPx = estH * previewScale;
      let topY: number;
      let botY: number;
      if (norm.growFrom === 'top') {
        topY = boxRect.top;
        botY = boxRect.top + estHPx;
      } else if (norm.growFrom === 'bottom') {
        botY = boxRect.bottom;
        topY = boxRect.bottom - estHPx;
      } else {
        const midY = (boxRect.top + boxRect.bottom) / 2;
        topY = midY - estHPx / 2;
        botY = midY + estHPx / 2;
      }
      maxHBounds = {
        topY,
        botY,
      };
    }
  }

  const ext = 20 * previewScale;
  const guideBoxLeft = boxRect ? boxRect.left : layer.x * previewScale;
  const guideBoxW = boxRect ? boxRect.width : layer.w * previewScale;
  const maxHLineLeft = guideBoxLeft - ext;
  const maxHLineW = guideBoxW + ext * 2;
  const splitLineY = splitPx * previewScale;

  return (
    <div
      ref={overlayRef}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 47,
        pointerEvents: 'none',
        userSelect: 'none',
      }}
    >
      {/* 5. 分界线 */}
      {prefs.split && isSplit && (
        <>
          <div
            style={{
              position: 'absolute',
              left: 0,
              width: '100%',
              top: splitLineY,
              height: 0,
              borderTop: '1.5px dashed #f59e0b',
            }}
          />
          {!hideLabels && (() => {
            // 避免「分界线 · 偏移」标签压在选中文字卡片正文上方（例如居中贴中缝时挡住首行左侧文字）
            const defaultTop = splitLineY > 20 ? splitLineY - 17 : splitLineY + 3;
            const overlapsBox =
              boxRect != null &&
              defaultTop + 16 > boxRect.top &&
              defaultTop < boxRect.bottom;
            const pillTop = overlapsBox && boxRect
              ? boxRect.bottom + 4 <= canvasH * previewScale - 18
                ? boxRect.bottom + 4
                : Math.max(4, boxRect.top - 22)
              : defaultTop;
            return (
              <div
                style={{
                  ...PILL_BASE,
                  left: 6,
                  top: pillTop,
                  background: 'rgba(28, 25, 23, 0.9)',
                  color: '#fcd34d',
                  border: '1px solid rgba(245, 158, 11, 0.65)',
                }}
              >
                分界线 · 偏移 {Math.round(layer.anchorOffsetY ?? 0)}px
              </div>
            );
          })()}
        </>
      )}

      {/* 4. 最大高度 / 行数上限 */}
      {maxHBounds && (
        <>
          <div
            style={{
              position: 'absolute',
              left: maxHLineLeft,
              width: maxHLineW,
              top: maxHBounds.topY,
              height: 0,
              borderTop: '2px dashed rgba(76, 158, 255, 0.85)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: maxHLineLeft,
              width: maxHLineW,
              top: maxHBounds.botY,
              height: 0,
              borderTop: '2px dashed rgba(76, 158, 255, 0.85)',
            }}
          />
        </>
      )}

      {/* 2. 卡片框 + 上下边距 */}
      {prefs.card && boxRect && (
        <>
          <div
            style={{
              position: 'absolute',
              left: boxRect.left,
              top: boxRect.top,
              width: boxRect.width,
              height: boxRect.height,
              boxSizing: 'border-box',
              border: `1.5px dashed ${fit.fits ? '#ff00ff' : '#ef4444'}`,
            }}
          />
          {pad.top > 0 && (
            <div
              style={{
                position: 'absolute',
                left: boxRect.left,
                width: boxRect.width,
                top: boxRect.top + pad.top * previewScale,
                height: 0,
                borderTop: '1px dashed #22c55e',
              }}
            />
          )}
          {pad.bottom > 0 && (
            <div
              style={{
                position: 'absolute',
                left: boxRect.left,
                width: boxRect.width,
                top: boxRect.bottom - pad.bottom * previewScale,
                height: 0,
                borderTop: '1px dashed #22c55e',
              }}
            />
          )}
        </>
      )}

      {/* 3. 文字区 */}
      {prefs.text && textRect && (
        <div
          style={{
            position: 'absolute',
            left: textRect.left,
            top: textRect.top,
            width: textRect.width,
            height: textRect.height,
            boxSizing: 'border-box',
            border: '1.5px dashed #ff5555',
          }}
        />
      )}

      {/* 1. 适配状态徽标（右对齐放在卡片右上角上方，避免遮挡左上角选中标签） */}
      {!hideLabels && boxRect && (
        <div
          style={{
            ...PILL_BASE,
            left: Math.min(containerW - 2, boxRect.right),
            transform: 'translateX(-100%)',
            top: Math.max(2, boxRect.top - 17),
            background: fit.fits ? 'rgba(6, 78, 59, 0.94)' : 'rgba(127, 29, 29, 0.95)',
            color: fit.fits ? '#a7f3d0' : '#fecaca',
            border: `1px solid ${fit.fits ? '#10b981' : '#ef4444'}`,
          }}
        >
          {fit.fits
            ? `✓ ${fit.size}px · ${fit.lines}${norm.maxLines > 0 ? `/${norm.maxLines}` : ''} 行`
            : `✗ 放不下 ${fit.lines} 行`}
        </div>
      )}
    </div>
  );
};
