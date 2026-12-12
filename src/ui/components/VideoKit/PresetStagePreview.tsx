import React, { useMemo, useRef, useState, useEffect } from 'react';
import type {
  CanvasRatio,
  GridNode,
  Layer,
  TabLayout,
  TextCardLayer,
  WaCardLayer,
} from '../../../shared/types.js';
import {
  DEFAULT_GRID_LAYOUT,
  getCanvasDimensions,
  primaryHorizontalSplitPx,
  resolveGridWindow,
  resolveLayerY,
  slotsFor,
  splitPxFor,
} from '../../../shared/layout.js';
import { getLayerContentZIndex, isVideoMediaPath } from '../../../shared/media-layer.js';
import { makeTextLayer } from '../../../shared/text-layer.js';
import { applyTextStyle, type TextStyleTemplate } from '../../../shared/templates.js';
import { TextCard, stripRichTextTags } from '../../../remotion/components/TextCard.js';
import { WaCard } from '../../../remotion/components/WaCard.js';

export const STANDARD_2_3_LINE_SAMPLE =
  'If a Christian Dies in Sin…\nCan They Still Enter the\nKingdom of Heaven?';

export const PRESET_TIMELINE_MAX = 35;

function resolveMediaSrc(raw: string): string {
  if (!raw) return '';
  const isLocalHttp = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(raw);
  if (/^https?:\/\//i.test(raw) && !isLocalHttp) {
    return '';
  }
  if (
    isLocalHttp ||
    raw.startsWith('data:image/') ||
    raw.startsWith('/stickers/') ||
    raw.startsWith('/fonts/') ||
    raw.startsWith('/api/stickers/')
  ) {
    return raw;
  }
  if (raw.startsWith('public/stickers/') || raw.startsWith('public/fonts/')) {
    return raw.slice('public'.length);
  }
  return `/media?path=${encodeURIComponent(raw)}`;
}

function resolveExampleTitleText(
  layer: TextCardLayer,
  sampleMode: 'example23' | 'currentRow',
  currentRowTitle?: string
): string {
  const isTitleSlot =
    layer.slot === 'title' ||
    layer.id === 'layer-title' ||
    /标题|封面|title/i.test(layer.name || '');

  if (!isTitleSlot) {
    return layer.defaultText || '示例文案展示';
  }
  if (sampleMode === 'currentRow' && currentRowTitle?.trim()) {
    return currentRowTitle.trim();
  }
  const raw = (layer.defaultText || '').trim();
  const plain = stripRichTextTags(raw).trim();
  const lines = plain.split(/\r?\n/).filter((s) => s.trim().length > 0);
  // 若预设自带 2~3 行有信息量的示例文案，直接展示其原汁原味（保留富文本高亮）；
  // 若为空或仅短短 1 行占位词，自动补为标准 2~3 行示例，方便直观评估自动适配高度效果。
  if (raw && (lines.length >= 2 || plain.length >= 34)) {
    return raw;
  }
  return STANDARD_2_3_LINE_SAMPLE;
}

export interface PresetStagePreviewProps {
  layers: Layer[];
  reviewTime: number;
  timelineMax?: number;
  maxStageW?: number;
  maxStageH?: number;
  sampleMode: 'example23' | 'currentRow';
  currentRowTitle?: string;
  onSeekTime?: (t: number) => void;
  /** 真实画幅比例（1:1 / 4:5 / 16:9 / 9:16），缺省为 9:16 */
  canvasRatio?: CanvasRatio;
  /** 参考排版模式（用于在预览底图呈现真实的双屏/三屏/对播/多格分屏参考线） */
  layout?: TabLayout;
  /** 双屏 / 三屏自定义分界线比例 (0.2~0.8) 与主视频上下位置 */
  splitY?: number | null;
  longPosition?: 'top' | 'bottom' | null;
  /** 左右对播的自定义分界线、视窗位置高度、主副互换与留白背景 */
  duetSplitX?: number | null;
  duetWindowY?: number | null;
  duetWindowH?: number | null;
  duetSwapVideos?: boolean | null;
  duetBgSource?: 'main' | 'sub' | 'color' | 'right' | 'left' | null;
  duetBgColor?: string | null;
  /** 当 layout === 'grid' 时对应的多格 BSP 切割树 */
  gridLayout?: GridNode | null;
  gridWindowY?: number | null;
  gridWindowH?: number | null;
  /** 小窗画中画自定义位置、尺寸、边框与主副互换 */
  pipX?: number | null;
  pipY?: number | null;
  pipW?: number | null;
  pipH?: number | null;
  pipBorderWidth?: number | null;
  pipBorderColor?: string | null;
  pipSwapVideos?: boolean | null;
  rowSplitPx?: number;
  defaultSplitPx?: number;
  /** 左上角紧凑画幅/排版角标（例如「1:1左2右1」「9:16」） */
  ratioBadge?: string;
}

const SUB_CELL_GRADIENTS = [
  'radial-gradient(circle at 30% 45%, rgba(99, 102, 241, 0.22) 0%, transparent 66%), linear-gradient(180deg, #11182c 0%, #0b1020 100%)',
  'radial-gradient(circle at 72% 48%, rgba(20, 184, 166, 0.20) 0%, transparent 66%), linear-gradient(180deg, #0f192d 0%, #0a0f1e 100%)',
  'radial-gradient(circle at 46% 62%, rgba(56, 189, 248, 0.18) 0%, transparent 64%), linear-gradient(180deg, #131b31 0%, #0b1121 100%)',
  'radial-gradient(circle at 60% 35%, rgba(168, 85, 247, 0.18) 0%, transparent 65%), linear-gradient(180deg, #141930 0%, #0c1022 100%)',
];

const MAIN_CELL_GRADIENT =
  'radial-gradient(circle at 72% 28%, rgba(251, 191, 36, 0.24) 0%, rgba(217, 119, 6, 0.08) 38%, transparent 70%), radial-gradient(circle at 22% 76%, rgba(56, 189, 248, 0.14) 0%, transparent 62%), linear-gradient(180deg, #1b2238 0%, #14192d 100%)';

/**
 * 真实渲染引擎多画幅预设预览舞台（支持 9:16 / 1:1 / 4:5 / 16:9 及真实分屏/多格参考线）：
 * - 自适应父容器宽度（ResizeObserver 实时测量），按真实画幅比例严格等比缩放不畸变
 * - 复用与主画布/多卡审核/导出 100% 同源的 <TextCard /> 与 <WaCard />
 * - 支持统一时间线拖拽实时切换 0~8s 开头封面 ↔ 10s+ 邀约卡片（含淡入淡出透明度）
 * - 底部内置迷你时序条，点击即可直达对应秒数
 */
export const PresetStagePreview: React.FC<PresetStagePreviewProps> = React.memo(
  ({
    layers,
    reviewTime,
    timelineMax = PRESET_TIMELINE_MAX,
    maxStageW = 240,
    maxStageH,
    sampleMode,
    currentRowTitle,
    onSeekTime,
    canvasRatio = '9:16',
    layout = 'split2',
    splitY = null,
    longPosition = null,
    duetSplitX = null,
    duetWindowY = null,
    duetWindowH = null,
    duetSwapVideos = null,
    duetBgSource = null,
    duetBgColor = null,
    gridLayout = null,
    gridWindowY = null,
    gridWindowH = null,
    pipX = null,
    pipY = null,
    pipW = null,
    pipH = null,
    pipBorderWidth = null,
    pipBorderColor = null,
    pipSwapVideos = null,
    rowSplitPx,
    defaultSplitPx,
    ratioBadge,
  }) => {
    const { width: canvasW, height: canvasH } = getCanvasDimensions(canvasRatio);
    const hostRef = useRef<HTMLDivElement | null>(null);
    const [measuredW, setMeasuredW] = useState<number>(Math.min(200, maxStageW));

    useEffect(() => {
      const el = hostRef.current;
      if (!el) return;
      const update = () => {
        const w = Math.floor(el.clientWidth);
        if (w > 40) setMeasuredW(w);
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    const baseStageW = Math.max(120, Math.min(maxStageW, measuredW));
    const naturalStageH = (baseStageW * canvasH) / canvasW;
    const stageW =
      maxStageH && naturalStageH > maxStageH
        ? Math.max(110, Math.round((maxStageH * canvasW) / canvasH))
        : baseStageW;
    const stageH = Math.round((stageW * canvasH) / canvasW);
    const stageScale = stageW / canvasW;

    const effectiveSplitY = typeof splitY === 'number' ? splitY : 0.5;
    const effectiveLongPos: 'top' | 'bottom' = longPosition === 'bottom' ? 'bottom' : 'top';
    const effectiveDefaultSplitPx =
      typeof defaultSplitPx === 'number' ? defaultSplitPx : splitPxFor(0.5, canvasH);
    const effectiveRowSplitPx = useMemo(() => {
      if (typeof rowSplitPx === 'number') return rowSplitPx;
      const gridWin =
        layout === 'grid' && gridWindowY != null && gridWindowH != null
          ? resolveGridWindow(gridWindowY, gridWindowH, canvasH)
          : null;
      if (layout === 'grid' && !gridWin) {
        return primaryHorizontalSplitPx(gridLayout || DEFAULT_GRID_LAYOUT, canvasH);
      }
      return splitPxFor(effectiveSplitY, canvasH);
    }, [rowSplitPx, layout, gridLayout, gridWindowY, gridWindowH, effectiveSplitY, canvasH]);

    const layoutSlots = useMemo(() => {
      return slotsFor(
        effectiveSplitY,
        effectiveLongPos,
        canvasH,
        layout,
        {
          windowY: layout === 'duet' ? duetWindowY : null,
          windowH: layout === 'duet' ? duetWindowH : null,
          splitX: layout === 'duet' ? duetSplitX : null,
          duetSwapVideos: layout === 'duet' ? duetSwapVideos : null,
          pipX: layout === 'pip' ? pipX : null,
          pipY: layout === 'pip' ? pipY : null,
          pipW: layout === 'pip' ? pipW : null,
          pipH: layout === 'pip' ? pipH : null,
          pipSwapVideos: layout === 'pip' ? pipSwapVideos : null,
          gridLayout: layout === 'grid' ? gridLayout : null,
          gridWindowY: layout === 'grid' ? gridWindowY : null,
          gridWindowH: layout === 'grid' ? gridWindowH : null,
        },
        canvasW
      );
    }, [
      effectiveSplitY,
      effectiveLongPos,
      layout,
      duetWindowY,
      duetWindowH,
      duetSplitX,
      duetSwapVideos,
      pipX,
      pipY,
      pipW,
      pipH,
      pipSwapVideos,
      gridLayout,
      gridWindowY,
      gridWindowH,
      canvasW,
      canvasH,
    ]);

    const stageBackdropColor =
      (layout === 'duet' || (layout === 'grid' && gridWindowH != null)) && duetBgSource === 'color'
        ? duetBgColor || '#000000'
        : '#060913';

    // 解析出用于底部迷你时序条显示的区间段落
    const segments = useMemo(() => {
      return layers
        .filter((l) => l && l.enabled !== false)
        .map((l) => {
          const start = Math.max(0, l.start ?? 0);
          const end = l.end == null ? timelineMax : Math.min(timelineMax, Math.max(start, l.end));
          const isCover = l.type === 'textCard' && (l.slot === 'title' || /标题|封面/i.test(l.name || ''));
          return {
            id: l.id,
            leftPct: Math.min(100, (start / timelineMax) * 100),
            widthPct: Math.max(3, ((end - start) / timelineMax) * 100),
            color: isCover ? '#38bdf8' : l.type === 'waCard' ? '#34d399' : '#a78bfa',
          };
        });
    }, [layers, timelineMax]);

    const playheadPct = Math.max(0, Math.min(100, (reviewTime / timelineMax) * 100));

    const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (!onSeekTime) return;
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const next = Math.round(ratio * timelineMax * 5) / 5;
      onSeekTime(next);
    };

    const visibleLayersCount = useMemo(() => {
      let n = 0;
      for (const layer of layers) {
        if (!layer || layer.enabled === false) continue;
        const start = layer.start ?? 0;
        const end = layer.end == null ? timelineMax + 1 : layer.end;
        if (reviewTime >= start && reviewTime <= end) n++;
      }
      return n;
    }, [layers, reviewTime, timelineMax]);

    return (
      <div
        ref={hostRef}
        style={{
          width: '100%',
          display: 'flex',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: stageW,
            height: stageH,
            flexShrink: 0,
            borderRadius: 9,
            overflow: 'hidden',
            position: 'relative',
            background: '#070a14',
            border: '1px solid rgba(148, 163, 184, 0.2)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.48)',
            boxSizing: 'border-box',
          }}
        >
        {/* 真实排版分屏光影底图（根据实际保存的分界线/视窗/多格/留白背景所见即所得渲染） */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: stageBackdropColor,
            pointerEvents: 'none',
          }}
        >
          {layout === 'grid' && layoutSlots.gridCells && layoutSlots.gridCells.length > 0 ? (
            <>
              {layoutSlots.gridCells.map((cell, idx) => (
                <div
                  key={cell.leafId || idx}
                  style={{
                    position: 'absolute',
                    left: cell.slot.x * stageScale,
                    top: cell.slot.y * stageScale,
                    width: cell.slot.w * stageScale,
                    height: cell.slot.h * stageScale,
                    background:
                      cell.role === 'long'
                        ? MAIN_CELL_GRADIENT
                        : SUB_CELL_GRADIENTS[idx % SUB_CELL_GRADIENTS.length],
                    boxShadow: 'inset 0 0 0 0.5px rgba(148, 163, 184, 0.14)',
                  }}
                />
              ))}
              {layoutSlots.gridSplitLines?.map((line, idx) => (
                <div
                  key={line.splitId || idx}
                  style={
                    line.dir === 'h'
                      ? {
                          position: 'absolute',
                          left: line.lineX * stageScale,
                          top: line.lineY * stageScale,
                          width: line.lineW * stageScale,
                          height: 1,
                          background: 'rgba(148, 163, 184, 0.34)',
                          zIndex: 4,
                        }
                      : {
                          position: 'absolute',
                          left: line.lineX * stageScale,
                          top: line.lineY * stageScale,
                          width: 1,
                          height: line.lineH * stageScale,
                          background: 'rgba(148, 163, 184, 0.34)',
                          zIndex: 4,
                        }
                  }
                />
              ))}
              {(() => {
                const gridWin =
                  gridWindowY != null && gridWindowH != null
                    ? resolveGridWindow(gridWindowY, gridWindowH, canvasH)
                    : null;
                if (!gridWin) return null;
                return (
                  <>
                    {gridWin.y > 0 && (
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          top: gridWin.y * stageScale,
                          height: 1,
                          background: 'rgba(148, 163, 184, 0.28)',
                          zIndex: 4,
                        }}
                      />
                    )}
                    {gridWin.y + gridWin.h < canvasH && (
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          top: (gridWin.y + gridWin.h) * stageScale,
                          height: 1,
                          background: 'rgba(148, 163, 184, 0.28)',
                          zIndex: 4,
                        }}
                      />
                    )}
                  </>
                );
              })()}
            </>
          ) : layout === 'single' ? (
            <div style={{ position: 'absolute', inset: 0, background: MAIN_CELL_GRADIENT }} />
          ) : layout === 'duet' ? (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: (layoutSlots.long.x ?? 0) * stageScale,
                  top: layoutSlots.long.y * stageScale,
                  width: (layoutSlots.long.w ?? canvasW) * stageScale,
                  height: layoutSlots.long.h * stageScale,
                  background: MAIN_CELL_GRADIENT,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: (layoutSlots.short.x ?? 0) * stageScale,
                  top: layoutSlots.short.y * stageScale,
                  width: (layoutSlots.short.w ?? canvasW) * stageScale,
                  height: layoutSlots.short.h * stageScale,
                  background: SUB_CELL_GRADIENTS[0],
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: Math.max(layoutSlots.long.x ?? 0, layoutSlots.short.x ?? 0) * stageScale,
                  top: layoutSlots.long.y * stageScale,
                  width: 1,
                  height: layoutSlots.long.h * stageScale,
                  background: 'rgba(148, 163, 184, 0.34)',
                  zIndex: 4,
                }}
              />
              {layoutSlots.long.y > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: layoutSlots.long.y * stageScale,
                    height: 1,
                    background: 'rgba(148, 163, 184, 0.26)',
                    zIndex: 4,
                  }}
                />
              )}
              {layoutSlots.long.y + layoutSlots.long.h < canvasH && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: (layoutSlots.long.y + layoutSlots.long.h) * stageScale,
                    height: 1,
                    background: 'rgba(148, 163, 184, 0.26)',
                    zIndex: 4,
                  }}
                />
              )}
            </>
          ) : layout === 'split3' ? (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: (layoutSlots.long.x ?? 0) * stageScale,
                  top: layoutSlots.long.y * stageScale,
                  width: (layoutSlots.long.w ?? canvasW) * stageScale,
                  height: layoutSlots.long.h * stageScale,
                  background: MAIN_CELL_GRADIENT,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: (layoutSlots.short.x ?? 0) * stageScale,
                  top: layoutSlots.short.y * stageScale,
                  width: (layoutSlots.short.w ?? canvasW) * stageScale,
                  height: layoutSlots.short.h * stageScale,
                  background: SUB_CELL_GRADIENTS[0],
                }}
              />
              {layoutSlots.shortRight && (
                <div
                  style={{
                    position: 'absolute',
                    left: (layoutSlots.shortRight.x ?? 0) * stageScale,
                    top: layoutSlots.shortRight.y * stageScale,
                    width: (layoutSlots.shortRight.w ?? canvasW) * stageScale,
                    height: layoutSlots.shortRight.h * stageScale,
                    background: SUB_CELL_GRADIENTS[1],
                  }}
                />
              )}
              <div
                style={{
                  position: 'absolute',
                  top: Math.max(layoutSlots.long.y, layoutSlots.short.y) * stageScale,
                  left: 0,
                  right: 0,
                  height: 1,
                  background: 'rgba(148, 163, 184, 0.34)',
                  zIndex: 4,
                }}
              />
              {layoutSlots.shortRight && (
                <div
                  style={{
                    position: 'absolute',
                    left: (layoutSlots.shortRight.x ?? 0) * stageScale,
                    top: layoutSlots.shortRight.y * stageScale,
                    width: 1,
                    height: layoutSlots.shortRight.h * stageScale,
                    background: 'rgba(148, 163, 184, 0.3)',
                    zIndex: 4,
                  }}
                />
              )}
            </>
          ) : layout === 'pip' ? (
            (() => {
              const pipBox = pipSwapVideos ? layoutSlots.long : layoutSlots.short;
              const borderPx =
                typeof pipBorderWidth === 'number' && pipBorderWidth > 0
                  ? Math.max(1, Math.round(pipBorderWidth * stageScale))
                  : 1;
              const borderCol =
                typeof pipBorderWidth === 'number' && pipBorderWidth > 0
                  ? pipBorderColor || '#ffffff'
                  : 'rgba(148, 163, 184, 0.4)';
              return (
                <>
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: pipSwapVideos ? SUB_CELL_GRADIENTS[0] : MAIN_CELL_GRADIENT,
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      left: (pipBox.x ?? 0) * stageScale,
                      top: pipBox.y * stageScale,
                      width: (pipBox.w ?? canvasW) * stageScale,
                      height: pipBox.h * stageScale,
                      background: pipSwapVideos ? MAIN_CELL_GRADIENT : SUB_CELL_GRADIENTS[0],
                      borderRadius: 5,
                      border: `${borderPx}px solid ${borderCol}`,
                      boxSizing: 'border-box',
                      zIndex: 4,
                    }}
                  />
                </>
              );
            })()
          ) : (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: (layoutSlots.long.x ?? 0) * stageScale,
                  top: layoutSlots.long.y * stageScale,
                  width: (layoutSlots.long.w ?? canvasW) * stageScale,
                  height: layoutSlots.long.h * stageScale,
                  background: MAIN_CELL_GRADIENT,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: (layoutSlots.short.x ?? 0) * stageScale,
                  top: layoutSlots.short.y * stageScale,
                  width: (layoutSlots.short.w ?? canvasW) * stageScale,
                  height: layoutSlots.short.h * stageScale,
                  background: SUB_CELL_GRADIENTS[0],
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  top: Math.max(layoutSlots.long.y, layoutSlots.short.y) * stageScale,
                  left: 0,
                  right: 0,
                  height: 1,
                  background:
                    'linear-gradient(90deg, rgba(148,163,184,0.12), rgba(148,163,184,0.38), rgba(148,163,184,0.12))',
                  zIndex: 4,
                }}
              />
            </>
          )}
        </div>

        {/* 左上角真实画幅/排版角标 */}
        {ratioBadge && (
          <div
            style={{
              position: 'absolute',
              top: 5,
              left: 5,
              zIndex: 35,
              pointerEvents: 'none',
              padding: '1px 5px',
              borderRadius: 4,
              background: 'rgba(7, 10, 20, 0.72)',
              border:
                canvasRatio !== '9:16'
                  ? '1px solid rgba(56, 189, 248, 0.45)'
                  : '1px solid rgba(148, 163, 184, 0.22)',
              color: canvasRatio !== '9:16' ? '#7dd3fc' : '#cbd5e1',
              fontSize: 9,
              fontWeight: 700,
              lineHeight: 1.35,
              letterSpacing: '0.01em',
              maxWidth: '86%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {ratioBadge}
          </div>
        )}

        {/* 真实覆层渲染（严格按 reviewTime 显隐 + 淡入淡出 + 精确坐标缩放） */}
        {layers.map((layer, lIdx) => {
          if (!layer || layer.enabled === false) return null;
          const start = layer.start ?? 0;
          const end = layer.end == null ? timelineMax + 1 : layer.end;
          if (reviewTime < start || reviewTime > end) return null;

          let opacity = layer.opacity ?? 1;
          const fadeIn = layer.fadeIn ?? 0;
          const fadeOut = layer.fadeOut ?? 0;
          if (fadeIn > 0 && reviewTime < start + fadeIn) {
            // 静态预设预览刚好停在入场秒数（例如 start=15s、点击「15s 邀约」）时保持可见，避免因 (15-15)/fadeIn = 0 导致卡片“消失”
            if (Math.abs(reviewTime - start) > 0.001) {
              opacity *= Math.max(0, (reviewTime - start) / fadeIn);
            }
          } else if (fadeOut > 0 && layer.end != null && reviewTime > end - fadeOut) {
            opacity *= Math.max(0, (end - reviewTime) / fadeOut);
          }

          const resolvedY = resolveLayerY(
            layer,
            effectiveRowSplitPx,
            effectiveDefaultSplitPx,
            canvasH
          );
          const leftPx = (layer.x ?? 0) * stageScale;
          const topPx = resolvedY * stageScale;
          const widthPx = (layer.w ?? 960) * stageScale;
          const heightPx = (layer.h ?? 240) * stageScale;

          return (
            <div
              key={layer.id || lIdx}
              style={{
                position: 'absolute',
                left: leftPx,
                top: topPx,
                width: widthPx,
                height: heightPx,
                zIndex: getLayerContentZIndex(lIdx),
                opacity,
                pointerEvents: 'none',
              }}
            >
              {layer.type === 'textCard' && (() => {
                const tl = layer as TextCardLayer;
                const displayText = resolveExampleTitleText(tl, sampleMode, currentRowTitle);
                return (
                  <div
                    style={{
                      transform: `scale(${stageScale})`,
                      transformOrigin: 'top left',
                      width: tl.w,
                      height: tl.h,
                    }}
                  >
                    <TextCard layer={tl} text={displayText} />
                  </div>
                );
              })()}

              {layer.type === 'waCard' && (() => {
                const wl = layer as WaCardLayer;
                const renderLayer: WaCardLayer = wl.sizing === 'fullWidth' ? { ...wl, w: canvasW } : wl;
                return (
                  <div
                    style={{
                      transform: `scale(${stageScale})`,
                      transformOrigin: 'top left',
                      width: renderLayer.w,
                      height: renderLayer.h,
                    }}
                  >
                    <WaCard layer={renderLayer} text={renderLayer.defaultText} />
                  </div>
                );
              })()}

              {layer.type === 'media' && layer.src && (() => {
                const src = resolveMediaSrc(layer.src);
                if (!src) return null;
                return isVideoMediaPath(layer.src) ? (
                  <video
                    src={src}
                    muted
                    playsInline
                    preload="metadata"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: layer.fit === 'cover' ? 'cover' : 'contain',
                      display: 'block',
                    }}
                  />
                ) : (
                  <img
                    src={src}
                    alt=""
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
                    }}
                  />
                );
              })()}
            </div>
          );
        })}

        {/* 空档期温和提示（例如 8s~10s 过渡间隙） */}
        {visibleLayersCount === 0 && (
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              padding: '3px 9px',
              borderRadius: 999,
              background: 'rgba(15, 23, 42, 0.72)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              color: '#94a3b8',
              fontSize: 10,
              whiteSpace: 'nowrap',
              zIndex: 8,
              pointerEvents: 'none',
            }}
          >
            {reviewTime.toFixed(0)}s 画面留白过渡
          </div>
        )}

        {/* 底部交互式迷你时间线轨道：蓝=开头封面 · 绿=邀约卡 · 白线=当前播放头（点击直达该秒数） */}
        <div
          onClick={handleTrackClick}
          title="点击底部时间条可直接跳到该秒数预览（蓝=封面，绿=邀约卡）"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 22,
            padding: '0 8px 6px',
            background: 'linear-gradient(180deg, rgba(7,10,20,0) 0%, rgba(7,10,20,0.88) 60%)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-end',
            cursor: onSeekTime ? 'pointer' : 'default',
            zIndex: 40,
          }}
        >
          <div
            style={{
              position: 'relative',
              height: 4,
              borderRadius: 999,
              background: 'rgba(255, 255, 255, 0.14)',
              overflow: 'visible',
            }}
          >
            {segments.map((seg) => (
              <div
                key={seg.id}
                style={{
                  position: 'absolute',
                  left: `${seg.leftPct}%`,
                  width: `${seg.widthPct}%`,
                  top: 0,
                  bottom: 0,
                  borderRadius: 999,
                  background: seg.color,
                  opacity: 0.78,
                }}
              />
            ))}
            {/* 当前秒数游标 */}
            <div
              style={{
                position: 'absolute',
                left: `${playheadPct}%`,
                top: -2.5,
                width: 2.5,
                height: 9,
                borderRadius: 2,
                background: '#ffffff',
                boxShadow: '0 0 6px rgba(56, 189, 248, 0.95)',
                transform: 'translateX(-50%)',
              }}
            />
          </div>
        </div>
      </div>
      </div>
    );
  }
);

export interface StyleTemplateStagePreviewProps {
  template: TextStyleTemplate;
  sampleText?: string;
}

/**
 * 文字样式模板实时 2~3 行自适应预览舞台（自适应父宽并显式锁定 16:9 像素高度，直接渲染真实 <TextCard />）
 */
export const StyleTemplateStagePreview: React.FC<StyleTemplateStagePreviewProps> = React.memo(
  ({ template, sampleText = STANDARD_2_3_LINE_SAMPLE }) => {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const [measuredW, setMeasuredW] = useState<number>(300);

    useEffect(() => {
      const el = hostRef.current;
      if (!el) return;
      const update = () => {
        const w = Math.floor(el.clientWidth);
        if (w > 60) setMeasuredW(w);
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    const stageW = Math.max(180, measuredW);
    const stageH = Math.round((stageW * 9) / 16);
    const scale = stageW / 1080;
    const previewLayer = useMemo(() => {
      const base = makeTextLayer('style-preview', {
        name: template.name,
        slot: 'title',
        defaultText: sampleText,
        x: 50,
        y: 0,
        w: 980,
        h: 260,
        sizing: 'autoHeight',
        growFrom: 'center',
        overflow: 'visible',
      });
      const styled = applyTextStyle(base, template.style);
      const isFull =
        styled.radius === 0 &&
        (styled.feather?.enabled || styled.borderSides === 'top-bottom');
      return {
        ...styled,
        x: isFull ? 0 : 50,
        w: isFull ? 1080 : 980,
        h: 260,
        sizing: 'autoHeight' as const,
        growFrom: 'center' as const,
      };
    }, [template, sampleText]);

    return (
      <div
        ref={hostRef}
        style={{
          width: '100%',
          height: stageH,
          flexShrink: 0,
          borderRadius: 9,
          overflow: 'hidden',
          position: 'relative',
          background:
            'radial-gradient(circle at 75% 22%, rgba(251, 191, 36, 0.24) 0%, transparent 55%), radial-gradient(circle at 22% 78%, rgba(56, 189, 248, 0.22) 0%, transparent 58%), linear-gradient(145deg, #17203a 0%, #0b1020 100%)',
          border: '1px solid rgba(148, 163, 184, 0.2)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: stageW,
            height: 260 * scale,
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: previewLayer.x * scale,
              top: 0,
              width: previewLayer.w * scale,
              height: 260 * scale,
            }}
          >
            <div
              style={{
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
                width: previewLayer.w,
                height: 260,
              }}
            >
              <TextCard layer={previewLayer} text={sampleText} />
            </div>
          </div>
        </div>
      </div>
    );
  }
);
