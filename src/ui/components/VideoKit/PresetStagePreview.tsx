import React, { useMemo, useRef, useState, useEffect } from 'react';
import type { Layer, TextCardLayer, WaCardLayer } from '../../../shared/types.js';
import { resolveLayerY } from '../../../shared/layout.js';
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
  sampleMode: 'example23' | 'currentRow';
  currentRowTitle?: string;
  onSeekTime?: (t: number) => void;
}

/**
 * 真实渲染引擎 9:16 预设预览舞台：
 * - 自适应父容器宽度（ResizeObserver 实时测量），在任意屏幕分辨率与 3/4/5 列下都严丝合缝不偏移不溢出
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
    sampleMode,
    currentRowTitle,
    onSeekTime,
  }) => {
    const canvasW = 1080;
    const canvasH = 1920;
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

    const stageW = Math.max(120, Math.min(maxStageW, measuredW));
    const stageH = Math.round((stageW * canvasH) / canvasW);
    const stageScale = stageW / canvasW;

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
        {/* 电影感双分屏光影底图（让亮白卡、黑金卡、磨砂玻璃与羽化带都能清晰呈现层次，去掉廉价占位文字） */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            pointerEvents: 'none',
          }}
        >
          {/* 上半屏：暖调讲堂光斑氛围 */}
          <div
            style={{
              flex: 1,
              background:
                'radial-gradient(circle at 72% 28%, rgba(251, 191, 36, 0.24) 0%, rgba(217, 119, 6, 0.08) 38%, transparent 70%), radial-gradient(circle at 22% 76%, rgba(56, 189, 248, 0.14) 0%, transparent 62%), linear-gradient(180deg, #1b2238 0%, #14192d 100%)',
            }}
          />
          {/* 下半屏：冷调人像双格光斑氛围 */}
          <div
            style={{
              flex: 1,
              background:
                'radial-gradient(circle at 28% 58%, rgba(99, 102, 241, 0.22) 0%, transparent 62%), radial-gradient(circle at 78% 42%, rgba(20, 184, 166, 0.2) 0%, transparent 62%), linear-gradient(180deg, #11182c 0%, #0b1020 100%)',
              position: 'relative',
            }}
          />
        </div>

        {/* 细腻中缝参考线 */}
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: 0,
            right: 0,
            height: 1,
            background:
              'linear-gradient(90deg, rgba(148,163,184,0.08), rgba(148,163,184,0.28), rgba(148,163,184,0.08))',
            pointerEvents: 'none',
            zIndex: 4,
          }}
        />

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
            opacity *= Math.max(0, (reviewTime - start) / fadeIn);
          } else if (fadeOut > 0 && layer.end != null && reviewTime > end - fadeOut) {
            opacity *= Math.max(0, (end - reviewTime) / fadeOut);
          }

          const resolvedY = resolveLayerY(layer, 960, 960, canvasH);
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
                return (
                  <div
                    style={{
                      transform: `scale(${stageScale})`,
                      transformOrigin: 'top left',
                      width: wl.w,
                      height: wl.h,
                    }}
                  >
                    <WaCard layer={wl} text={wl.defaultText} />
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
