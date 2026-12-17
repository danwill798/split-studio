import React from 'react';
import { WatermarkItem, WatermarkPosition } from '../../shared/types.js';
import { PREVIEW_Z } from './Preview/previewZIndex.js';

let wmMeasureCtx: CanvasRenderingContext2D | null | undefined;
function measureWatermarkTextWidth(text: string, fontSize: number, fontFamily: string): number {
  if (!text) return 0;
  if (typeof document !== 'undefined') {
    if (wmMeasureCtx === undefined) {
      try {
        wmMeasureCtx = document.createElement('canvas').getContext('2d');
      } catch {
        wmMeasureCtx = null;
      }
    }
    if (wmMeasureCtx) {
      wmMeasureCtx.font = `500 ${fontSize}px ${fontFamily || 'Arial, sans-serif'}`;
      return wmMeasureCtx.measureText(text).width;
    }
  }
  // 无 DOM/Canvas 环境下的保守估算兜底（中文按 1.0em，ASCII 按 0.62em）
  let units = 0;
  for (const ch of text) {
    units += /[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef]/.test(ch) ? 1.0 : 0.62;
  }
  return units * fontSize;
}

/** 计算单行自动缩放后的有效字号：不超宽时保持原字号，超宽时平滑缩小至 minFontSize 保持单行 */
export function fitWatermarkSingleLineFontSize(
  text: string,
  baseFontSize: number,
  fontFamily: string,
  maxBoxWidth: number,
  minFontSize = 10
): number {
  const start = Math.max(6, Math.round(baseFontSize || 20));
  const minF = Math.max(6, Math.min(start, Math.round(minFontSize || 10)));
  const avail = Math.max(80, maxBoxWidth);
  for (let size = start; size >= minF; size -= 0.5) {
    const padH = Math.round(size * 0.5);
    const needed = measureWatermarkTextWidth(text, size, fontFamily) + padH * 2 + 4;
    if (needed <= avail) {
      return Number(size.toFixed(1));
    }
  }
  return minF;
}

export function hexToRgba(hex: string = '#000000', alpha: number = 1): string {
  let c = hex.replace('#', '');
  if (c.length === 3) {
    c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  }
  const r = parseInt(c.substring(0, 2), 16) || 0;
  const g = parseInt(c.substring(2, 4), 16) || 0;
  const b = parseInt(c.substring(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

interface WatermarkOverlayProps {
  watermarks: WatermarkItem[];
  /** 真实画布宽度，默认 1080（支持 9:16 / 1:1 / 4:5 / 16:9 全部画幅） */
  width?: number;
  /** 真实画布高度，默认 1920（支持 9:16 / 1:1 / 4:5 / 16:9 全部画幅） */
  height?: number;
  /** 预览缩放比例，默认 1.0 */
  scale?: number;
}

export const WatermarkOverlay: React.FC<WatermarkOverlayProps> = ({
  watermarks,
  width = 1080,
  height = 1920,
  scale = 1.0,
}) => {
  const activeWatermarks = (watermarks || []).filter((wm) => wm.enabled);
  if (activeWatermarks.length === 0) return null;
  const canvasW = width > 0 ? width : 1080;
  const canvasH = height > 0 ? height : 1920;

  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: canvasW,
        height: canvasH,
        transform: `scale(${scale})`,
        transformOrigin: 'top left',
        pointerEvents: 'none',
        zIndex: PREVIEW_Z.WATERMARK,
        overflow: 'hidden',
      }}
    >
      {activeWatermarks.map((wm, i) => {
        const isImage = wm.type === 'image';
        const pos = wm.position || 'top-right';
        const offX = wm.x || 0;
        const offY = wm.y || 0;
        const margin = 16;

        const posStyle: React.CSSProperties = {
          position: 'absolute',
          pointerEvents: 'none',
        };

        let transform = '';

        switch (pos) {
          case 'top-left':
            posStyle.top = margin + offY;
            posStyle.left = margin + offX;
            break;
          case 'top-center':
            posStyle.top = margin + offY;
            posStyle.left = `calc(50% + ${offX}px)`;
            transform += ' translateX(-50%)';
            break;
          case 'top-right':
            posStyle.top = margin + offY;
            posStyle.right = margin - offX;
            break;
          case 'center-left':
            posStyle.top = `calc(50% + ${offY}px)`;
            posStyle.left = margin + offX;
            transform += ' translateY(-50%)';
            break;
          case 'center':
            posStyle.top = `calc(50% + ${offY}px)`;
            posStyle.left = `calc(50% + ${offX}px)`;
            transform += ' translate(-50%, -50%)';
            break;
          case 'center-right':
            posStyle.top = `calc(50% + ${offY}px)`;
            posStyle.right = margin - offX;
            transform += ' translateY(-50%)';
            break;
          case 'bottom-left':
            posStyle.bottom = margin - offY;
            posStyle.left = margin + offX;
            break;
          case 'bottom-center':
            posStyle.bottom = margin - offY;
            posStyle.left = `calc(50% + ${offX}px)`;
            transform += ' translateX(-50%)';
            break;
          case 'bottom-right':
            posStyle.bottom = margin - offY;
            posStyle.right = margin - offX;
            break;
          case 'custom':
            posStyle.top = offY;
            posStyle.left = offX;
            break;
          default:
            posStyle.top = margin + offY;
            posStyle.right = margin - offX;
            break;
        }

        if (isImage) {
          if (!wm.imagePath) return null;
          const imgSrc =
            wm.imagePath.startsWith('http') || wm.imagePath.startsWith('data:')
              ? wm.imagePath
              : `/media?path=${encodeURIComponent(wm.imagePath)}`;

          const imgScale = (wm.imageScale ?? 100) / 100;
          let imgTransform = transform.trim();
          if (imgScale !== 1) imgTransform += ` scale(${imgScale})`;
          if (wm.flipH) imgTransform += ' scaleX(-1)';
          if (wm.flipV) imgTransform += ' scaleY(-1)';

          let transformOrigin = 'center center';
          if (wm.imageAnchor === 'top-left') transformOrigin = 'top left';
          else if (wm.imageAnchor === 'top-right') transformOrigin = 'top right';
          else if (wm.imageAnchor === 'bottom-left') transformOrigin = 'bottom left';
          else if (wm.imageAnchor === 'bottom-right') transformOrigin = 'bottom right';

          return (
            <div
              key={wm.id || `wm-img-${i}`}
              style={{
                ...posStyle,
                transform: imgTransform || undefined,
                transformOrigin,
                opacity: wm.opacity ?? 1.0,
              }}
            >
              <img
                src={imgSrc}
                alt="watermark"
                style={{
                  display: 'block',
                  maxWidth: 'none',
                  maxHeight: 'none',
                  pointerEvents: 'none',
                }}
              />
            </div>
          );
        }

        // 文字水印
        if (!wm.text || !wm.text.trim()) return null;
        const baseFontSize = wm.fontSize || 20;
        const fontFamily = wm.fontFamily || 'Arial, sans-serif';
        const isManualMultiLine = wm.text.includes('\n');
        const useSingleLineShrink =
          !isManualMultiLine && wm.trace?.singleLineAutoShrink !== false;
        const maxBoxW = Math.max(
          120,
          Math.min(canvasW - margin * 2, canvasW - margin * 2 - Math.abs(offX))
        );
        const fontSize = useSingleLineShrink
          ? fitWatermarkSingleLineFontSize(
              wm.text,
              baseFontSize,
              fontFamily,
              maxBoxW,
              wm.trace?.minFontSize ?? 10
            )
          : baseFontSize;
        const padV = Math.round(fontSize * 0.35);
        const padH = Math.round(fontSize * 0.5);
        const radius = Math.round(fontSize * 0.2);
        const bgRgba = hexToRgba(wm.bgColor || '#000000', wm.bgOpacity ?? 0.5);
        const textRgba = hexToRgba(wm.color || '#FFFFFF', wm.textOpacity ?? 1.0);

        return (
          <div
            key={wm.id || `wm-text-${i}`}
            style={{
              ...posStyle,
              transform: transform.trim() || undefined,
              backgroundColor: bgRgba,
              color: textRgba,
              fontSize: `${fontSize}px`,
              fontFamily,
              fontWeight: 500,
              lineHeight: 1.25,
              padding: `${padV}px ${padH}px`,
              borderRadius: `${radius}px`,
              maxWidth: Math.max(80, canvasW - margin * 2),
              whiteSpace: useSingleLineShrink ? 'nowrap' : 'pre-wrap',
              wordBreak: useSingleLineShrink ? 'normal' : 'break-word',
              overflow: useSingleLineShrink ? 'hidden' : undefined,
              textOverflow: useSingleLineShrink ? 'ellipsis' : undefined,
              userSelect: 'none',
              boxSizing: 'border-box',
              textRendering: 'geometricPrecision',
              WebkitFontSmoothing: 'antialiased',
            }}
          >
            {wm.text}
          </div>
        );
      })}
    </div>
  );
};
