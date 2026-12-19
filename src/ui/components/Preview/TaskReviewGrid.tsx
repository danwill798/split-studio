import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  MonitorPlay,
  Search,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import { useStore } from '../../store/index.js';
import { BatchFaceFrameButton } from './BatchFaceFrameButton.js';
import { BatchWaTimingButton } from './BatchWaTimingButton.js';
import { BatchTitleEmojiButton } from './BatchTitleEmojiButton.js';
import { isMediaImage, resolveRow } from '../../../shared/resolve.js';
import { cleanTitleFromFilename } from '../../../shared/naming.js';
import { getEnhanceCssFilter } from '../../../shared/video-enhance.js';
import { getLayerContentZIndex, isVideoMediaPath } from '../../../shared/media-layer.js';
import { countMainVideoUsage, normalizeMediaPathKey } from '../../../shared/main-video-selection.js';
import {
  CanvasRatio,
  GridNode,
  MediaInfo,
  Preset,
  Project,
  RenderSpec,
  Row,
  SlotSpec,
  TabLayout,
  WatermarkItem,
} from '../../../shared/types.js';
import {
  getLongVideoState,
  getShortRightVideoState,
  getShortVideoState,
} from './previewPlayback.js';
import {
  computePaginationSlice,
  findPageForRowId,
  releaseIdleVideoDecoders,
  toMediaUrl,
  useVideoFrameUrl,
} from './videoFramePool.js';
import { TextCard, cleanAllRichTextArtifacts } from '../../../remotion/components/TextCard';
import { WaCard } from '../../../remotion/components/WaCard';
import { WatermarkOverlay } from '../WatermarkOverlay.js';
import {
  collectActiveTracePrefixes,
  resolveWatermarksForRow,
} from '../../../shared/watermark-trace.js';
import { computeLayerAnimFrame } from '../../../shared/layer-anim.js';

function getLayoutBadge(layout?: TabLayout | null) {
  switch (layout) {
    case 'single':
      return { label: '单屏', color: '#2dd4bf', bg: 'rgba(45, 212, 191, 0.2)', border: 'rgba(45, 212, 191, 0.45)' };
    case 'duet':
      return { label: '对播', color: '#34d399', bg: 'rgba(16, 185, 129, 0.22)', border: 'rgba(16, 185, 129, 0.45)' };
    case 'split3':
      return { label: '三屏', color: '#fbbf24', bg: 'rgba(234, 179, 8, 0.22)', border: 'rgba(234, 179, 8, 0.45)' };
    case 'pip':
      return { label: '小窗', color: '#c084fc', bg: 'rgba(168, 85, 247, 0.22)', border: 'rgba(168, 85, 247, 0.45)' };
    case 'grid':
      return { label: '多格', color: '#fb923c', bg: 'rgba(249, 115, 22, 0.22)', border: 'rgba(249, 115, 22, 0.45)' };
    default:
      return { label: '双屏', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.2)', border: 'rgba(56, 189, 248, 0.42)' };
  }
}

function formatClock(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${secs < 10 ? '0' : ''}${secs.toFixed(1)}`;
}

interface MiniSlotMediaProps {
  srcPath?: string | null;
  transform: { scaledW: number; scaledH: number; cropX: number; cropY: number };
  slot: SlotSpec;
  canvasW: number;
  scale: number;
  targetTime: number;
  enhanceCss?: string;
  isImage: boolean;
  enabled: boolean;
  zIndex?: number;
  borderCss?: string;
  borderRadius?: number;
  placeholder?: string;
}

const MiniSlotMedia: React.FC<MiniSlotMediaProps> = ({
  srcPath,
  transform,
  slot,
  canvasW,
  scale,
  targetTime,
  enhanceCss,
  isImage,
  enabled,
  zIndex = 1,
  borderCss,
  borderRadius,
  placeholder,
}) => {
  const frameUrl = useVideoFrameUrl(srcPath, targetTime, enabled && !isImage);
  const directUrl = toMediaUrl(srcPath);
  const imgUrl = isImage ? directUrl : frameUrl;

  const left = (slot.x ?? 0) * scale;
  const top = slot.y * scale;
  const width = (slot.w ?? canvasW) * scale;
  const height = slot.h * scale;

  return (
    <div
      style={{
        position: 'absolute',
        left,
        top,
        width,
        height,
        overflow: 'hidden',
        background: '#080b14',
        zIndex,
        border: borderCss,
        borderRadius,
        boxSizing: 'border-box',
      }}
    >
      {directUrl ? (
        imgUrl ? (
          <img
            src={imgUrl}
            decoding="async"
            alt=""
            style={{
              position: 'absolute',
              left: -transform.cropX * scale,
              top: -transform.cropY * scale,
              width: transform.scaledW * scale,
              height: transform.scaledH * scale,
              maxWidth: 'none',
              objectFit: 'cover',
              filter: enhanceCss || undefined,
              pointerEvents: 'none',
            }}
          />
        ) : (
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'linear-gradient(135deg, #0b1020 0%, #111932 100%)',
              color: '#475569',
              fontSize: 9,
            }}
          >
            读取帧...
          </div>
        )
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#475569',
            fontSize: 9,
          }}
        >
          {placeholder || '缺素材'}
        </div>
      )}
    </div>
  );
};

interface MiniBlurBackdropProps {
  srcPath?: string | null;
  targetTime: number;
  isImage: boolean;
  enabled: boolean;
}

const MiniBlurBackdrop: React.FC<MiniBlurBackdropProps> = ({
  srcPath,
  targetTime,
  isImage,
  enabled,
}) => {
  const frameUrl = useVideoFrameUrl(srcPath, targetTime, enabled && !isImage);
  const imgUrl = isImage ? toMediaUrl(srcPath) : frameUrl;

  if (!imgUrl) return null;
  return (
    <img
      src={imgUrl}
      decoding="async"
      alt=""
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        filter: 'blur(8px) brightness(0.62)',
        transform: 'scale(1.1)',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
};

const MiniLayerVideoThumb: React.FC<{
  src: string;
  targetTime: number;
  enabled: boolean;
  fit?: string;
}> = ({ src, targetTime, enabled, fit }) => {
  const url = useVideoFrameUrl(src, targetTime, enabled);
  if (!url) return null;
  return (
    <img
      src={url}
      decoding="async"
      alt=""
      style={{
        width: '100%',
        height: '100%',
        objectFit: fit === 'cover' ? 'cover' : 'contain',
        display: 'block',
        pointerEvents: 'none',
      }}
    />
  );
};

interface ReviewCardProps {
  row: Row;
  origIndex: number;
  resolveProjectStub: Project;
  presets: Preset[];
  probeMap: Record<string, MediaInfo>;
  watermarks: WatermarkItem[];
  tabLayout: TabLayout;
  tabGridLayout?: GridNode | null;
  tabCanvasRatio?: CanvasRatio;
  tabWidth?: number | null;
  tabHeight?: number | null;
  reviewTime: number;
  reviewPinEnd: boolean;
  stageFrameH: number;
  isActive: boolean;
  isSelected: boolean;
  isVisibleAndActive: boolean;
  isNearViewport: boolean;
  sameMainCount: number;
  onSelect: (rowId: string) => void;
  onToggleCheck: (rowId: string, shiftKey: boolean, ctrlKey: boolean) => void;
  onSelectSameMainVideo: (longVideoPath: string, addMode: boolean) => void;
  onEnterEdit: (rowId: string, time: number) => void;
  onShuffleSub: (rowId: string) => void;
}

const ReviewTaskCard: React.FC<ReviewCardProps> = React.memo(
  ({
    row,
    origIndex,
    resolveProjectStub,
    presets,
    probeMap,
    watermarks,
    tabLayout,
    tabGridLayout,
    tabCanvasRatio,
    tabWidth,
    tabHeight,
    reviewTime,
    reviewPinEnd,
    stageFrameH,
    isActive,
    isSelected,
    isVisibleAndActive,
    isNearViewport,
    sameMainCount,
    onSelect,
    onToggleCheck,
    onSelectSameMainVideo,
    onEnterEdit,
    onShuffleSub,
  }) => {
    const framesEnabled = isVisibleAndActive && isNearViewport;

    const effectiveRow = useMemo(
      () =>
        row.canvasRatio &&
        (row.canvasWidth != null || tabWidth == null) &&
        (row.canvasHeight != null || tabHeight == null)
          ? row
          : {
              ...row,
              canvasRatio: row.canvasRatio || tabCanvasRatio,
              canvasWidth: row.canvasWidth ?? tabWidth ?? undefined,
              canvasHeight: row.canvasHeight ?? tabHeight ?? undefined,
            },
      [row, tabCanvasRatio, tabWidth, tabHeight]
    );

    const spec: RenderSpec | null = useMemo(() => {
      if (!isNearViewport) return null;
      try {
        return resolveRow(
          effectiveRow,
          origIndex,
          resolveProjectStub,
          presets,
          probeMap,
          undefined,
          tabLayout,
          tabGridLayout
        );
      } catch {
        return null;
      }
    }, [
      isNearViewport,
      effectiveRow,
      origIndex,
      resolveProjectStub,
      presets,
      probeMap,
      tabLayout,
      tabGridLayout,
    ]);

    const effLayout = (row.layout || tabLayout || 'split2') as TabLayout;
    const layoutBadge = getLayoutBadge(effLayout);
    const presetObj =
      presets.find((p) => p.id === (row.presetId || resolveProjectStub.defaults?.presetId)) ||
      presets[0];
    const hasCustomLayers = Array.isArray(row.customLayers);
    const layerCount = hasCustomLayers
      ? row.customLayers!.length
      : presetObj?.layers?.length || 0;

    const tracePrefixes = collectActiveTracePrefixes(watermarks);
    const rawTitle =
      (row.texts?.title || '').trim() ||
      (row.longVideo
        ? cleanTitleFromFilename(
            row.longVideo,
            tracePrefixes.length > 0 ? { tracePrefixes } : undefined
          )
        : '') ||
      (row.exportName || '').trim() ||
      `任务 #${origIndex + 1}`;
    const displayTitle = cleanAllRichTextArtifacts(rawTitle) || rawTitle;

    const estDur = Number(
      spec?.duration ??
        row.duration ??
        (row.longVideo ? probeMap[row.longVideo]?.durationSec : 0) ??
        0
    );
    const effTime = reviewPinEnd
      ? Math.max(0, (estDur || 1) - 1)
      : Math.min(reviewTime, Math.max(0, (estDur || 30) - 0.05));

    const missingLong = !row.longVideo?.trim();
    const missingSub = effLayout !== 'single' && !row.shortLoop?.trim();
    const hasMissing = missingLong || missingSub;

    // 尺寸适配到固定高度预览盒内（兼容 9:16、1:1、4:5、16:9 不裁剪不变形）
    const canvasW = spec?.width || 1080;
    const canvasH = spec?.height || 1920;
    const stageMaxW = 240;
    const stageMaxH = stageFrameH - 12;
    const stageScale = Math.min(stageMaxW / canvasW, stageMaxH / canvasH);
    const stageW = Math.round(canvasW * stageScale);
    const stageH = Math.round(canvasH * stageScale);

    const longState = spec ? getLongVideoState(spec, effTime) : null;
    const shortState = spec ? getShortVideoState(spec, effTime) : null;
    const shortRightState =
      spec && (effLayout === 'split3' || effLayout === 'grid')
        ? getShortRightVideoState(spec, effTime)
        : null;

    const longEnhanceCss = spec ? getEnhanceCssFilter(row.longEnhance || spec.long?.enhance) : undefined;
    const shortEnhanceCss = spec ? getEnhanceCssFilter(spec.short?.enhance) : undefined;

    const duetBgIsColor = Boolean(spec?.duet && spec.duet.bgSource === 'color');
    const gridWinBgIsColor = Boolean(spec?.gridWindow && spec.gridWindow.bgSource === 'color');
    const stageBgColor = duetBgIsColor
      ? spec?.duet?.bgColor || '#000000'
      : gridWinBgIsColor
      ? spec?.gridWindow?.bgColor || '#000000'
      : '#000000';
    const duetBgClip =
      spec?.duet && spec.duet.bgSource !== 'color'
        ? spec.duet.bgSource === 'right'
          ? spec.duet.swapVideos
            ? { path: spec.long.path, info: spec.long.info, t: longState?.currentTime ?? effTime }
            : {
                path: shortState?.activeSrc || spec.short.loop.path,
                info: spec.short.loop.info,
                t: shortState?.currentTime ?? effTime,
              }
          : spec.duet.swapVideos
          ? {
              path: shortState?.activeSrc || spec.short.loop.path,
              info: spec.short.loop.info,
              t: shortState?.currentTime ?? effTime,
            }
          : { path: spec.long.path, info: spec.long.info, t: longState?.currentTime ?? effTime }
        : spec?.gridWindow && spec.gridWindow.bgSource === 'long'
        ? { path: spec.long.path, info: spec.long.info, t: longState?.currentTime ?? effTime }
        : null;

    const pipIsShortSmall = Boolean(spec?.pip && !spec.pip.swapVideos);
    const pipIsLongSmall = Boolean(spec?.pip && spec.pip.swapVideos);
    const pipBorderCss =
      spec?.pip && spec.pip.borderWidth > 0
        ? `${Math.max(1, spec.pip.borderWidth * stageScale)}px solid ${spec.pip.borderColor || '#ffffff'}`
        : undefined;

    const ratioText =
      row.canvasRatio ||
      tabCanvasRatio ||
      resolveProjectStub.defaults?.canvasRatio ||
      '9:16';

    return (
      <div
        data-review-row-id={row.id}
        onClick={() => onSelect(row.id)}
        onDoubleClick={() => onEnterEdit(row.id, effTime)}
        style={{
          background: isActive ? '#121933' : '#0f1428',
          border: isActive
            ? '1.5px solid #38bdf8'
            : isSelected
            ? '1px solid rgba(59, 130, 246, 0.55)'
            : '1px solid #1e2547',
          borderRadius: 10,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          cursor: 'pointer',
          boxShadow: isActive
            ? '0 0 0 1px rgba(56, 189, 248, 0.35), 0 8px 22px rgba(2, 132, 199, 0.22)'
            : '0 4px 12px rgba(0, 0, 0, 0.35)',
          transition: 'border-color 0.14s ease, box-shadow 0.14s ease',
        }}
      >
        {/* 1. 画面实时预览区 */}
        <div
          style={{
            position: 'relative',
            height: stageFrameH,
            background: '#05070e',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            borderBottom: '1px solid #1a2142',
          }}
        >
          {spec ? (
            <div
              style={{
                position: 'relative',
                width: stageW,
                height: stageH,
                background: stageBgColor,
                overflow: 'hidden',
                borderRadius: 4,
                boxShadow: '0 2px 12px rgba(0,0,0,0.65)',
              }}
            >
              {/* Duet 毛玻璃背景 */}
              {duetBgClip && duetBgClip.path && (
                <MiniBlurBackdrop
                  srcPath={duetBgClip.path}
                  targetTime={duetBgClip.t}
                  isImage={isMediaImage(duetBgClip.path, duetBgClip.info)}
                  enabled={framesEnabled}
                />
              )}

              {/* 主视频槽 */}
              <MiniSlotMedia
                srcPath={spec.long.path}
                transform={spec.long.transform}
                slot={spec.long.slot}
                canvasW={canvasW}
                scale={stageScale}
                targetTime={longState?.currentTime ?? effTime}
                enhanceCss={longEnhanceCss}
                isImage={isMediaImage(spec.long.path, spec.long.info)}
                enabled={framesEnabled}
                zIndex={pipIsLongSmall ? 3 : 1}
                borderCss={pipIsLongSmall ? pipBorderCss : undefined}
                borderRadius={pipIsLongSmall ? Math.round(10 * stageScale) : undefined}
                placeholder="主视频未选"
              />

              {/* 1号副视频槽 */}
              {effLayout !== 'single' && (
                <MiniSlotMedia
                  srcPath={shortState?.activeSrc || spec.short.loop.path}
                  transform={shortState?.transform || spec.short.loop.transform}
                  slot={spec.short.slot}
                  canvasW={canvasW}
                  scale={stageScale}
                  targetTime={shortState?.currentTime ?? effTime}
                  enhanceCss={shortEnhanceCss}
                  isImage={isMediaImage(shortState?.activeSrc || spec.short.loop.path, spec.short.loop.info)}
                  enabled={framesEnabled}
                  zIndex={pipIsShortSmall ? 3 : 2}
                  borderCss={pipIsShortSmall ? pipBorderCss : undefined}
                  borderRadius={pipIsShortSmall ? Math.round(10 * stageScale) : undefined}
                  placeholder="副视频未选"
                />
              )}

              {/* 2号右副视频 (split3 / grid) */}
              {spec.shortRight && (effLayout === 'split3' || effLayout === 'grid') && (
                <MiniSlotMedia
                  srcPath={spec.shortRight.loop.path}
                  transform={spec.shortRight.loop.transform}
                  slot={spec.shortRight.slot}
                  canvasW={canvasW}
                  scale={stageScale}
                  targetTime={shortRightState?.currentTime ?? effTime}
                  enhanceCss={getEnhanceCssFilter(spec.shortRight.enhance)}
                  isImage={isMediaImage(spec.shortRight.loop.path, spec.shortRight.loop.info)}
                  enabled={framesEnabled}
                  zIndex={2}
                  placeholder="右副视频"
                />
              )}

              {/* 多格分屏额外副视频槽 */}
              {spec.extraShorts?.map((ex) => (
                <MiniSlotMedia
                  key={ex.leafId}
                  srcPath={ex.loop.path}
                  transform={ex.loop.transform}
                  slot={ex.slot}
                  canvasW={canvasW}
                  scale={stageScale}
                  targetTime={effTime}
                  enhanceCss={getEnhanceCssFilter(ex.enhance)}
                  isImage={isMediaImage(ex.loop.path, ex.loop.info)}
                  enabled={framesEnabled}
                  zIndex={2}
                  placeholder="副格"
                />
              ))}

              {/* 覆层文字/邀约卡/贴纸 */}
              {(spec.layers || []).map((layer, lIdx) => {
                if (layer.enabled === false) return null;
                if (effTime < layer.start || effTime > layer.end) return null;
                const anim = computeLayerAnimFrame(layer, effTime, layer.end, canvasW, canvasH);
                const opacity = (layer.opacity ?? 1) * anim.opacityFactor;
                const animTransform =
                  anim.dx !== 0 || anim.dy !== 0 || anim.scale !== 1
                    ? `translate(${(anim.dx * stageScale).toFixed(2)}px, ${(anim.dy * stageScale).toFixed(2)}px) scale(${anim.scale.toFixed(4)})`
                    : undefined;

                return (
                  <div
                    key={layer.id}
                    style={{
                      position: 'absolute',
                      left: layer.x * stageScale,
                      top: layer.y * stageScale,
                      width: layer.w * stageScale,
                      height: layer.h * stageScale,
                      zIndex: getLayerContentZIndex(lIdx),
                      opacity,
                      transform: animTransform,
                      transformOrigin: 'center center',
                      pointerEvents: 'none',
                    }}
                  >
                    {layer.type === 'textCard' && (
                      <div
                        style={{
                          transform: `scale(${stageScale})`,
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
                          transform: `scale(${stageScale})`,
                          transformOrigin: 'top left',
                          width: layer.w,
                          height: layer.h,
                        }}
                      >
                        <WaCard layer={layer} text={layer.text} />
                      </div>
                    )}
                    {layer.type === 'media' && layer.src && (
                      isVideoMediaPath(layer.src) ? (
                        <MiniLayerVideoThumb
                          src={layer.src}
                          targetTime={Math.max(0, effTime - (layer.start || 0))}
                          enabled={framesEnabled}
                          fit={layer.fit}
                        />
                      ) : (
                        <img
                          src={toMediaUrl(layer.src)}
                          decoding="async"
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
                      )
                    )}
                  </div>
                );
              })}

              {/* AI 水印（每张卡片按各自素材实时解析溯源水印） */}
              <WatermarkOverlay
                watermarks={resolveWatermarksForRow(watermarks, row, {
                  layout: tabLayout,
                  gridLayout: tabGridLayout,
                  defaults: resolveProjectStub.defaults,
                })}
                width={canvasW}
                height={canvasH}
                scale={stageScale}
              />
            </div>
          ) : (
            <div style={{ color: '#475569', fontSize: 11 }}>加载预览中...</div>
          )}

          {/* 左上角角标：勾选导出 + 序号 + 排版 */}
          <div
            style={{
              position: 'absolute',
              top: 6,
              left: 6,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              zIndex: 40,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="checkbox"
              checked={isSelected}
              onChange={(e) => {
                const ne = e.nativeEvent as MouseEvent;
                onToggleCheck(row.id, Boolean(ne.shiftKey), Boolean(ne.ctrlKey || ne.metaKey));
              }}
              style={{ width: 13, height: 13, accentColor: '#3b82f6', cursor: 'pointer', margin: 0 }}
              title="勾选导出/批处理"
            />
            <span
              style={{
                background: 'rgba(9, 13, 28, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.35)',
                color: '#f1f5f9',
                fontSize: 10,
                fontWeight: 800,
                padding: '1px 5px',
                borderRadius: 4,
                fontFamily: 'monospace',
              }}
            >
              #{String(origIndex + 1).padStart(2, '0')}
            </span>
            <span
              style={{
                background: layoutBadge.bg,
                border: `1px solid ${layoutBadge.border}`,
                color: layoutBadge.color,
                fontSize: 9.5,
                fontWeight: 700,
                padding: '1px 5px',
                borderRadius: 4,
              }}
            >
              {layoutBadge.label}
            </span>
          </div>

          {/* 右上角角标：画幅 + 时长 + 缺素材警告 */}
          <div
            style={{
              position: 'absolute',
              top: 6,
              right: 6,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              zIndex: 40,
              pointerEvents: 'none',
            }}
          >
            {hasMissing && (
              <span
                style={{
                  background: 'rgba(220, 38, 38, 0.85)',
                  color: '#fff',
                  fontSize: 9.5,
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 4,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                }}
              >
                <AlertTriangle size={9} />
                缺素材
              </span>
            )}
            <span
              style={{
                background: 'rgba(9, 13, 28, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.28)',
                color: '#cbd5e1',
                fontSize: 9.5,
                fontWeight: 600,
                padding: '1px 5px',
                borderRadius: 4,
              }}
            >
              {ratioText} · {estDur > 0 ? `${Math.round(estDur)}s` : '--'}
            </span>
          </div>

          {/* 仅当本表有 ≥2 条共用同一主视频时，左下角显示极简角标：点击一键勾选同主视频任务 */}
          {sameMainCount >= 2 && row.longVideo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectSameMainVideo(row.longVideo, Boolean(e.ctrlKey || e.metaKey || e.shiftKey));
              }}
              style={{
                position: 'absolute',
                left: 6,
                bottom: 6,
                zIndex: 40,
                background: 'rgba(9, 13, 28, 0.82)',
                border: '1px solid rgba(56, 189, 248, 0.42)',
                color: '#7dd3fc',
                fontSize: 9.5,
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: 4,
                cursor: 'pointer',
                lineHeight: 1.4,
              }}
              title={`本表有 ${sameMainCount} 条任务共用此主视频；点击一键勾选这 ${sameMainCount} 条（按住 Ctrl/Shift 追加勾选）`}
            >
              同主×{sameMainCount}
            </button>
          )}
        </div>

        {/* 2. 底部标题信息与快捷操作区 */}
        <div
          style={{
            padding: '8px 10px 9px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            flex: 1,
            justifyContent: 'space-between',
          }}
        >
          <div
            title={displayTitle}
            style={{
              fontSize: 11.5,
              lineHeight: 1.38,
              color: isActive ? '#f8fafc' : '#cbd5e1',
              fontWeight: isActive ? 600 : 400,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              minHeight: 32,
              wordBreak: 'break-word',
            }}
          >
            {displayTitle}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 4,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, flex: 1 }}>
              <span
                style={{
                  fontSize: 9.5,
                  padding: '1px 5px',
                  borderRadius: 3,
                  background: hasCustomLayers
                    ? 'rgba(245, 158, 11, 0.14)'
                    : 'rgba(148, 163, 184, 0.1)',
                  border: hasCustomLayers
                    ? '1px solid rgba(245, 158, 11, 0.35)'
                    : '1px solid rgba(148, 163, 184, 0.2)',
                  color: hasCustomLayers ? '#fcd34d' : '#94a3b8',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  maxWidth: 110,
                }}
                title={hasCustomLayers ? '当前任务已独立微调图层' : `套用预设：${presetObj?.name || '默认'}`}
              >
                {hasCustomLayers ? '独立图层' : presetObj?.name || '默认模板'}
              </span>
              <span
                style={{
                  fontSize: 9.5,
                  color: '#64748b',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                  flexShrink: 0,
                }}
              >
                <Layers size={9} />
                {layerCount}
              </span>
              {(row.aiFraming?.long === 'noface' || row.aiFraming?.long === 'outofbounds') && (
                <span
                  style={{
                    fontSize: 9.5,
                    padding: '1px 5px',
                    borderRadius: 3,
                    background:
                      row.aiFraming.long === 'outofbounds'
                        ? 'rgba(245, 158, 11, 0.16)'
                        : 'rgba(239, 68, 68, 0.14)',
                    border:
                      row.aiFraming.long === 'outofbounds'
                        ? '1px solid rgba(245, 158, 11, 0.42)'
                        : '1px solid rgba(239, 68, 68, 0.35)',
                    color: row.aiFraming.long === 'outofbounds' ? '#fcd34d' : '#fca5a5',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                  title={
                    row.aiFraming.long === 'outofbounds'
                      ? 'AI 追脸终检发现人脸仍可能切头或偏出画布（例如锁定了缩放或构图受限），建议进精修微调或允许缩放后重试'
                      : '上次 AI 追脸未在主视频中识别到人脸，保持原取景未改动；可再次点击批量追脸或点精修微调'
                  }
                >
                  {row.aiFraming.long === 'outofbounds' ? '主越界' : '主未检出脸'}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              {effLayout !== 'single' && (
                <button
                  type="button"
                  onClick={() => onShuffleSub(row.id)}
                  className="ghost"
                  style={{
                    height: 22,
                    padding: '0 6px',
                    borderRadius: 4,
                    background: 'rgba(16, 185, 129, 0.14)',
                    border: '1px solid rgba(16, 185, 129, 0.34)',
                    color: '#34d399',
                    fontSize: 10,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    cursor: 'pointer',
                  }}
                  title="随机更换当前任务的副视频"
                >
                  <Shuffle size={10} />
                  <span>换副</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onEnterEdit(row.id, effTime)}
                className="ghost"
                style={{
                  height: 22,
                  padding: '0 7px',
                  borderRadius: 4,
                  background: 'rgba(56, 189, 248, 0.16)',
                  border: '1px solid rgba(56, 189, 248, 0.42)',
                  color: '#7dd3fc',
                  fontSize: 10,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  cursor: 'pointer',
                }}
                title="带着当前审片时间点跳转回单屏精修界面"
              >
                <MonitorPlay size={10} />
                <span>精修</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

type ReviewFilter = 'all' | 'selected' | 'missing' | 'custom';
type ReviewPageSize = 0 | 8 | 12 | 16 | 24;

interface TabReviewSession {
  page: number;
  scrollTop: number;
  filterMode: ReviewFilter;
  searchQuery: string;
  reviewTime: number;
  reviewPinEnd: boolean;
  lastActiveRowId: string | null;
}

const tabReviewSessionMap = new Map<string, TabReviewSession>();

function readInitialPageSize(): ReviewPageSize {
  try {
    const raw = localStorage.getItem('split_studio_review_page_size');
    if (raw === null || raw === '') return 12;
    const saved = Number(raw);
    if (saved === 0 || saved === 8 || saved === 12 || saved === 16 || saved === 24) {
      return saved;
    }
  } catch {}
  return 12;
}

function buildPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i);
  }
  const pages: Array<number | 'ellipsis'> = [0];
  if (current > 2) pages.push('ellipsis');
  const start = Math.max(1, current - 1);
  const end = Math.min(total - 2, current + 1);
  for (let i = start; i <= end; i++) pages.push(i);
  if (current < total - 3) pages.push('ellipsis');
  pages.push(total - 1);
  return pages;
}

export interface TaskReviewGridProps {
  isVisible?: boolean;
}

export const TaskReviewGrid: React.FC<TaskReviewGridProps> = ({ isVisible = true }) => {
  const {
    project,
    activeTabId,
    activeRowId,
    selectedRowIds,
    presets,
    probeMap,
    watermarks,
    previewTime,
    selectAllRows,
    setWorkspaceViewMode,
    quickShuffleSubVideos,
    batchSmartPunctuateTitles,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      selectedRowIds: s.selectedRowIds,
      presets: s.presets,
      probeMap: s.probeMap,
      watermarks: s.watermarks,
      previewTime: s.previewTime,
      selectAllRows: s.selectAllRows,
      setWorkspaceViewMode: s.setWorkspaceViewMode,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
      batchSmartPunctuateTitles: s.batchSmartPunctuateTitles,
    }))
  );

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const sessionTabId = currentTab?.id || activeTabId || '__default__';
  const rows = currentTab?.rows || [];
  const tabLayout = (currentTab?.layout || 'split2') as TabLayout;
  const tabGridLayout = currentTab?.gridLayout;
  const tabCanvasRatio = currentTab?.canvasRatio;
  const tabWidth = currentTab?.width;
  const tabHeight = currentTab?.height;

  const initialSession = tabReviewSessionMap.get(sessionTabId);
  const [filterMode, setFilterMode] = useState<ReviewFilter>(initialSession?.filterMode || 'all');
  const [searchQuery, setSearchQuery] = useState(initialSession?.searchQuery || '');
  const [cols, setCols] = useState<3 | 4 | 5>(() => {
    try {
      const saved = Number(localStorage.getItem('split_studio_review_cols'));
      if (saved === 3 || saved === 4 || saved === 5) return saved;
    } catch {}
    return 4;
  });
  const [pageSize, setPageSize] = useState<ReviewPageSize>(readInitialPageSize);
  const [currentPage, setCurrentPage] = useState<number>(initialSession?.page || 0);
  const [reviewTime, setReviewTime] = useState<number>(
    () => initialSession?.reviewTime ?? Math.max(0, previewTime || 0)
  );
  const [sliderTime, setSliderTime] = useState<number>(
    () => initialSession?.reviewTime ?? Math.max(0, previewTime || 0)
  );
  const [reviewPinEnd, setReviewPinEnd] = useState<boolean>(initialSession?.reviewPinEnd || false);
  const [punctTip, setPunctTip] = useState('');
  const [mainSelectTip, setMainSelectTip] = useState('');

  const mainVideoCountMap = useMemo(() => countMainVideoUsage(rows), [rows]);

  const handleSelectSameMainVideo = useCallback((longVideoPath: string, addMode: boolean) => {
    const count = useStore.getState().selectRowsByMainVideo(longVideoPath, addMode ? 'add' : 'toggle');
    if (count > 0) {
      setMainSelectTip(`已同步勾选本表同主视频 ${count} 条任务`);
      window.setTimeout(() => setMainSelectTip(''), 2600);
    }
  }, []);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const gridWrapperRef = useRef<HTMLDivElement | null>(null);
  const savedScrollTopRef = useRef<number>(initialSession?.scrollTop || 0);
  const prevTabIdRef = useRef<string>(sessionTabId);
  const lastHandledActiveRowIdRef = useRef<string | null>(
    initialSession?.lastActiveRowId ?? activeRowId ?? null
  );
  const sessionTabIdRef = useRef(sessionTabId);
  sessionTabIdRef.current = sessionTabId;

  // 稳定传入每个卡片的 resolveProjectStub，避免单行修改导致全部卡片失效重算
  const resolveProjectStub = useMemo<Project>(
    () => ({
      ...project,
      tabs: [],
    }),
    [project.name, project.outputDir, project.fps, project.defaults, project.naming]
  );

  // 切换到“精修”时自动卸载空闲硬件视频解码器
  useEffect(() => {
    if (!isVisible) {
      releaseIdleVideoDecoders();
    }
  }, [isVisible]);

  // 切换工程或分批页签时，保存旧页签状态并恢复新页签页码与滚动位置
  useEffect(() => {
    const prevId = prevTabIdRef.current;
    if (prevId !== sessionTabId) {
      prevTabIdRef.current = sessionTabId;
      const saved = tabReviewSessionMap.get(sessionTabId);
      setFilterMode(saved?.filterMode || 'all');
      setSearchQuery(saved?.searchQuery || '');
      setCurrentPage(saved?.page || 0);
      const nextTime = saved?.reviewTime ?? Math.max(0, previewTime || 0);
      setReviewTime(nextTime);
      setSliderTime(nextTime);
      setReviewPinEnd(saved?.reviewPinEnd || false);
      savedScrollTopRef.current = saved?.scrollTop || 0;
      lastHandledActiveRowIdRef.current = saved?.lastActiveRowId ?? activeRowId ?? null;
    }
  }, [sessionTabId, previewTime, activeRowId]);

  // 同步持久会话状态
  useEffect(() => {
    tabReviewSessionMap.set(sessionTabId, {
      page: currentPage,
      scrollTop: savedScrollTopRef.current,
      filterMode,
      searchQuery,
      reviewTime,
      reviewPinEnd,
      lastActiveRowId: lastHandledActiveRowIdRef.current,
    });
  }, [sessionTabId, currentPage, filterMode, searchQuery, reviewTime, reviewPinEnd]);

  const selectedSet = useMemo(() => new Set(selectedRowIds), [selectedRowIds]);

  const { missingCount, customCount, maxRowDuration } = useMemo(() => {
    let missing = 0;
    let custom = 0;
    let maxDur = 30;
    for (const r of rows) {
      const effLayout = (r.layout || tabLayout) as TabLayout;
      if (!r.longVideo?.trim() || (effLayout !== 'single' && !r.shortLoop?.trim())) missing++;
      if (Array.isArray(r.customLayers)) custom++;
      const d = Number(r.duration || (r.longVideo ? probeMap[r.longVideo]?.durationSec : 0) || 0);
      if (d > maxDur) maxDur = d;
    }
    return {
      missingCount: missing,
      customCount: custom,
      maxRowDuration: Math.max(30, Math.min(300, Math.ceil(maxDur))),
    };
  }, [rows, tabLayout, probeMap]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows
      .map((row, origIndex) => ({ row, origIndex }))
      .filter(({ row, origIndex }) => {
        if (filterMode === 'selected' && !selectedSet.has(row.id)) return false;
        if (filterMode === 'custom' && !Array.isArray(row.customLayers)) return false;
        if (filterMode === 'missing') {
          const effLayout = (row.layout || tabLayout) as TabLayout;
          const isMissing = !row.longVideo?.trim() || (effLayout !== 'single' && !row.shortLoop?.trim());
          if (!isMissing) return false;
        }
        if (q) {
          const idxStr = `#${origIndex + 1} ${String(origIndex + 1).padStart(2, '0')}`;
          const title = (row.texts?.title || '').toLowerCase();
          const exp = (row.exportName || '').toLowerCase();
          const file = (row.longVideo || '').toLowerCase();
          if (
            !idxStr.includes(q) &&
            !title.includes(q) &&
            !exp.includes(q) &&
            !file.includes(q)
          ) {
            return false;
          }
        }
        return true;
      });
  }, [rows, filterMode, searchQuery, selectedSet, tabLayout]);

  const { pageItems, safePage, totalPages, startIndex, endIndex } = useMemo(
    () => computePaginationSlice(filteredItems, currentPage, pageSize),
    [filteredItems, currentPage, pageSize]
  );

  // 当筛选导致总页数缩小时收敛页码
  useEffect(() => {
    if (safePage !== currentPage) {
      setCurrentPage(safePage);
    }
  }, [safePage, currentPage]);

  // 分页较密或“全部”模式时，使用单个共享 IntersectionObserver 门控屏幕外卡片
  const needsObserver = pageSize === 0 || pageSize > 16;
  const [observedVisibleIds, setObservedVisibleIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!needsObserver || !isVisible) return;
    const root = scrollContainerRef.current;
    const wrapper = gridWrapperRef.current;
    if (!root || !wrapper || typeof IntersectionObserver === 'undefined') return;

    setObservedVisibleIds((prev) => {
      const next = new Set(prev);
      for (let i = 0; i < Math.min(12, pageItems.length); i++) {
        next.add(pageItems[i].row.id);
      }
      return next;
    });

    const io = new IntersectionObserver(
      (entries) => {
        setObservedVisibleIds((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).getAttribute('data-review-row-id');
            if (!id) continue;
            if (entry.isIntersecting) {
              if (!next.has(id)) {
                next.add(id);
                changed = true;
              }
            } else if (next.has(id)) {
              next.delete(id);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { root, rootMargin: '360px 0px', threshold: 0 }
    );

    const cards = wrapper.querySelectorAll('[data-review-row-id]');
    cards.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [needsObserver, isVisible, pageItems]);

  // 视图切回“多卡审核”或切换分批页签时，精确恢复之前的 scrollTop
  useLayoutEffect(() => {
    if (!isVisible) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    if (Math.abs(el.scrollTop - savedScrollTopRef.current) > 1) {
      el.scrollTop = savedScrollTopRef.current;
    }
  }, [isVisible, sessionTabId]);

  // 若用户在左侧任务列表切换了活动任务（外部改变 activeRowId），自动翻页并滚动定位
  useEffect(() => {
    if (!isVisible || !activeRowId) return;
    if (activeRowId === lastHandledActiveRowIdRef.current) return;
    lastHandledActiveRowIdRef.current = activeRowId;

    const existing = tabReviewSessionMap.get(sessionTabId);
    if (existing) {
      existing.lastActiveRowId = activeRowId;
    }

    const targetPage = findPageForRowId(filteredItems, activeRowId, pageSize);
    if (targetPage === null) return;
    if (targetPage !== safePage) {
      setCurrentPage(targetPage);
    }

    const rafId = requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const cardEl = Array.from(container.querySelectorAll('[data-review-row-id]')).find(
        (node) => node.getAttribute('data-review-row-id') === activeRowId
      ) as HTMLElement | undefined;
      if (cardEl) {
        cardEl.scrollIntoView({ block: 'nearest' });
        savedScrollTopRef.current = container.scrollTop;
        const cur = tabReviewSessionMap.get(sessionTabId);
        if (cur) cur.scrollTop = container.scrollTop;
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [isVisible, activeRowId, filteredItems, pageSize, safePage, sessionTabId]);

  // 时间线拖拽节流（保持滑块 60fps 响应，卡片 120ms 节流刷新，松手立即落盘同步）
  const timelineThrottleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingTimeRef = useRef<number>(reviewTime);

  const commitReviewTimeNow = useCallback((t: number) => {
    if (timelineThrottleTimerRef.current) {
      clearTimeout(timelineThrottleTimerRef.current);
      timelineThrottleTimerRef.current = null;
    }
    setReviewPinEnd(false);
    setSliderTime(t);
    setReviewTime(t);
  }, []);

  const handleSliderScrub = useCallback((t: number) => {
    setReviewPinEnd(false);
    setSliderTime(t);
    pendingTimeRef.current = t;
    if (!timelineThrottleTimerRef.current) {
      timelineThrottleTimerRef.current = setTimeout(() => {
        timelineThrottleTimerRef.current = null;
        setReviewTime(pendingTimeRef.current);
      }, 120);
    }
  }, []);

  const flushSliderScrub = useCallback(() => {
    if (timelineThrottleTimerRef.current) {
      clearTimeout(timelineThrottleTimerRef.current);
      timelineThrottleTimerRef.current = null;
      setReviewTime(pendingTimeRef.current);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (timelineThrottleTimerRef.current) {
        clearTimeout(timelineThrottleTimerRef.current);
      }
    };
  }, []);

  // 键盘 PageUp / PageDown 快速翻页
  const goToPage = useCallback(
    (nextPage: number, resetScroll = true) => {
      const clamped = Math.max(0, Math.min(totalPages - 1, nextPage));
      setCurrentPage(clamped);
      if (resetScroll && scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
        savedScrollTopRef.current = 0;
      }
    },
    [totalPages]
  );

  useEffect(() => {
    if (!isVisible || totalPages <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = (activeEl?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || activeEl?.isContentEditable) {
        return;
      }
      if (e.key === 'PageDown') {
        e.preventDefault();
        goToPage(safePage + 1);
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        goToPage(safePage - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, totalPages, safePage, goToPage]);

  const handleChangeCols = (n: 3 | 4 | 5) => {
    setCols(n);
    try {
      localStorage.setItem('split_studio_review_cols', String(n));
    } catch {}
  };

  const handleChangePageSize = (nextSize: ReviewPageSize) => {
    const firstVisibleGlobalIdx = pageSize > 0 ? safePage * pageSize : 0;
    const nextPage = nextSize > 0 ? Math.floor(firstVisibleGlobalIdx / nextSize) : 0;
    setPageSize(nextSize);
    setCurrentPage(nextPage);
    savedScrollTopRef.current = 0;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    try {
      localStorage.setItem('split_studio_review_page_size', String(nextSize));
    } catch {}
  };

  // 保持回调引用稳定，确保 React.memo 真正隔离未变化卡片
  const handleSelectCard = useCallback((rowId: string) => {
    lastHandledActiveRowIdRef.current = rowId;
    const cur = tabReviewSessionMap.get(sessionTabIdRef.current);
    if (cur) cur.lastActiveRowId = rowId;
    useStore.getState().setActiveRow(rowId);
  }, []);

  const handleToggleCheck = useCallback(
    (rowId: string, shiftKey: boolean, ctrlKey: boolean) => {
      useStore.getState().toggleRowSelection(rowId, shiftKey, ctrlKey, true);
    },
    []
  );

  const handleEnterEdit = useCallback((rowId: string, time: number) => {
    lastHandledActiveRowIdRef.current = rowId;
    if (scrollContainerRef.current) {
      savedScrollTopRef.current = scrollContainerRef.current.scrollTop;
    }
    const cur = tabReviewSessionMap.get(sessionTabIdRef.current);
    if (cur) {
      cur.lastActiveRowId = rowId;
      cur.scrollTop = savedScrollTopRef.current;
    }
    const st = useStore.getState();
    st.setActiveRow(rowId);
    st.setPreviewTime(time);
    st.setWorkspaceViewMode('single');
  }, []);

  const handleShuffleSub = useCallback((rowId: string) => {
    void useStore.getState().quickShuffleSubVideos({ rowId, slotKey: null });
  }, []);

  const handleBatchPunctuate = () => {
    const targetIds = selectedRowIds.length > 0 ? selectedRowIds : null;
    const count = batchSmartPunctuateTitles(targetIds);
    setPunctTip(count > 0 ? `已补标点 ${count} 行 ✔` : '标题标点均完整');
    setTimeout(() => setPunctTip(''), 2200);
  };

  const stageFrameH = cols === 3 ? 250 : cols === 4 ? 216 : 186;
  const isAllSelected = rows.length > 0 && selectedRowIds.length === rows.length;
  const pageNumbers = useMemo(() => buildPageNumbers(safePage, totalPages), [safePage, totalPages]);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        background: '#070a12',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* 顶部控制栏 + 统一全局时间线 */}
      <div
        style={{
          background: '#0d1022',
          borderBottom: '1px solid #1d2347',
          padding: '8px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          flexShrink: 0,
        }}
      >
        {/* Row 1：返回单屏 + 筛选 + 搜索 + 快捷批处理 + 列数切换 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setWorkspaceViewMode('single')}
              style={{
                height: 26,
                padding: '0 9px',
                borderRadius: 5,
                background: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.42)',
                color: '#7dd3fc',
                fontSize: 11,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title="返回单视频精修预览界面"
            >
              <ArrowLeft size={12} />
              <span>返回精修</span>
            </button>

            <div style={{ width: 1, height: 16, background: '#232850' }} />

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11,
                color: '#cbd5e1',
                cursor: 'pointer',
                padding: '0 4px',
              }}
            >
              <input
                type="checkbox"
                checked={isAllSelected}
                onChange={(e) => selectAllRows(e.target.checked)}
                style={{ width: 13, height: 13, accentColor: '#3b82f6', cursor: 'pointer' }}
              />
              <span>全选</span>
            </label>

            {(
              [
                { key: 'all', label: `全部 (${rows.length})` },
                { key: 'selected', label: `已勾选 (${selectedRowIds.length})` },
                { key: 'missing', label: `缺素材 (${missingCount})` },
                { key: 'custom', label: `独立图层 (${customCount})` },
              ] as Array<{ key: ReviewFilter; label: string }>
            ).map((item) => {
              const active = filterMode === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setFilterMode(item.key)}
                  className="ghost"
                  style={{
                    height: 24,
                    padding: '0 8px',
                    borderRadius: 4,
                    fontSize: 10.5,
                    fontWeight: active ? 700 : 500,
                    color: active ? '#e0f2fe' : '#94a3b8',
                    background: active ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    border: active
                      ? '1px solid rgba(56, 189, 248, 0.45)'
                      : '1px solid rgba(255, 255, 255, 0.08)',
                    cursor: 'pointer',
                  }}
                >
                  {item.label}
                </button>
              );
            })}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                background: '#090c1a',
                border: '1px solid #252c56',
                borderRadius: 5,
                padding: '0 7px',
                height: 24,
                width: 170,
              }}
            >
              <Search size={11} color="#64748b" style={{ flexShrink: 0 }} />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜标题 / #序号..."
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: '#e2e8f0',
                  fontSize: 11,
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => setSearchQuery('')}
                  style={{ padding: 1, color: '#64748b', display: 'flex', alignItems: 'center' }}
                >
                  <X size={10} />
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={handleBatchPunctuate}
              className="ghost"
              style={{
                height: 24,
                padding: '0 8px',
                borderRadius: 4,
                background: punctTip ? 'rgba(16, 185, 129, 0.2)' : 'rgba(168, 85, 247, 0.16)',
                border: punctTip
                  ? '1px solid rgba(52, 211, 153, 0.45)'
                  : '1px solid rgba(168, 85, 247, 0.45)',
                color: punctTip ? '#34d399' : '#d8b4fe',
                fontSize: 10.5,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title="一键为勾选行（未勾选则全表）标题智能补全问号与分句标点"
            >
              <Sparkles size={11} />
              <span>{punctTip || '批量补标点'}</span>
            </button>

            <BatchTitleEmojiButton
              rows={rows}
              selectedRowIds={selectedRowIds}
            />

            <BatchFaceFrameButton
              rows={rows}
              selectedRowIds={selectedRowIds}
              visibleRows={filteredItems.map((it) => it.row)}
            />

            <BatchWaTimingButton
              rows={rows}
              selectedRowIds={selectedRowIds}
            />

            <button
              type="button"
              onClick={() => void quickShuffleSubVideos({ allRows: true })}
              className="ghost"
              style={{
                height: 24,
                padding: '0 8px',
                borderRadius: 4,
                background: 'rgba(16, 185, 129, 0.14)',
                border: '1px solid rgba(16, 185, 129, 0.36)',
                color: '#34d399',
                fontSize: 10.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title="为勾选行（未勾选则全表）一键重新随机换副视频"
            >
              <Shuffle size={11} />
              <span>批量换副屏</span>
            </button>

            <div
              style={{
                display: 'inline-flex',
                background: '#090c1a',
                border: '1px solid #242b52',
                borderRadius: 5,
                padding: 2,
                gap: 2,
              }}
            >
              {([3, 4, 5] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => handleChangeCols(n)}
                  className="ghost"
                  style={{
                    height: 20,
                    padding: '0 6px',
                    borderRadius: 3,
                    fontSize: 10,
                    fontWeight: cols === n ? 700 : 500,
                    color: cols === n ? '#fbbf24' : '#94a3b8',
                    background: cols === n ? 'rgba(245, 158, 11, 0.18)' : 'transparent',
                    cursor: 'pointer',
                  }}
                >
                  {n}列
                </button>
              ))}
            </div>

            {/* 每页显示数量 + 顶部快捷翻页 */}
            <select
              value={pageSize}
              onChange={(e) => handleChangePageSize(Number(e.target.value) as ReviewPageSize)}
              title="设置每页展示卡片数量（分页越少越流畅，切换精修后会保留当前页与滚动位置）"
              style={{
                height: 24,
                padding: '0 6px',
                borderRadius: 5,
                fontSize: 10.5,
                fontWeight: 600,
                background: '#090c1a',
                border: '1px solid #242b52',
                color: '#cbd5e1',
                cursor: 'pointer',
              }}
            >
              <option value={8}>8/页</option>
              <option value={12}>12/页</option>
              <option value={16}>16/页</option>
              <option value={24}>24/页</option>
              <option value={0}>全部</option>
            </select>

            {totalPages > 1 && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                  background: '#090c1a',
                  border: '1px solid #242b52',
                  borderRadius: 5,
                  padding: 2,
                }}
              >
                <button
                  type="button"
                  onClick={() => goToPage(safePage - 1)}
                  disabled={safePage <= 0}
                  className="ghost"
                  title="上一页 (PageUp)"
                  style={{
                    width: 20,
                    height: 20,
                    padding: 0,
                    borderRadius: 3,
                    color: safePage <= 0 ? '#475569' : '#e2e8f0',
                    cursor: safePage <= 0 ? 'default' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ChevronLeft size={12} />
                </button>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: '#e2e8f0',
                    padding: '0 5px',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  第 {safePage + 1}/{totalPages} 页
                </span>
                <button
                  type="button"
                  onClick={() => goToPage(safePage + 1)}
                  disabled={safePage >= totalPages - 1}
                  className="ghost"
                  title="下一页 (PageDown)"
                  style={{
                    width: 20,
                    height: 20,
                    padding: 0,
                    borderRadius: 3,
                    color: safePage >= totalPages - 1 ? '#475569' : '#e2e8f0',
                    cursor: safePage >= totalPages - 1 ? 'default' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ChevronRight size={12} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Row 2：统一全局抽帧时间线 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: '#090c1a',
            border: '1px solid #1e254a',
            borderRadius: 7,
            padding: '5px 10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            <Clock size={12} color="#38bdf8" />
            <span style={{ fontSize: 11, fontWeight: 700, color: '#e2e8f0' }}>统一审片时间线</span>
            <span
              style={{
                fontSize: 11,
                fontFamily: 'monospace',
                fontWeight: 700,
                color: reviewPinEnd ? '#fbbf24' : '#38bdf8',
                background: 'rgba(56, 189, 248, 0.1)',
                border: '1px solid rgba(56, 189, 248, 0.25)',
                borderRadius: 4,
                padding: '1px 6px',
                minWidth: 56,
                textAlign: 'center',
              }}
            >
              {reviewPinEnd ? '末尾-1s' : formatClock(sliderTime)}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={maxRowDuration}
            step={0.2}
            value={reviewPinEnd ? maxRowDuration : Math.min(maxRowDuration, sliderTime)}
            onChange={(e) => handleSliderScrub(Number(e.target.value))}
            onPointerUp={flushSliderScrub}
            onMouseUp={flushSliderScrub}
            onKeyUp={flushSliderScrub}
            style={{ flex: 1, minWidth: 120, accentColor: '#38bdf8', cursor: 'pointer' }}
            title="左右拖拽统一时间线，所有任务卡片实时跳转到该秒数画面"
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {[
              { label: '0s 开头', val: 0 },
              { label: '2s', val: 2 },
              { label: '4s', val: 4 },
              { label: '10s 中段', val: 10 },
              { label: '20s', val: 20 },
              { label: '35s', val: 35 },
            ].map((chip) => {
              const active = !reviewPinEnd && Math.abs(sliderTime - chip.val) < 0.15;
              return (
                <button
                  key={chip.val}
                  type="button"
                  onClick={() => commitReviewTimeNow(chip.val)}
                  className="ghost"
                  style={{
                    height: 21,
                    padding: '0 6px',
                    borderRadius: 4,
                    fontSize: 10,
                    fontWeight: active ? 700 : 500,
                    color: active ? '#e0f2fe' : '#94a3b8',
                    background: active ? 'rgba(56, 189, 248, 0.22)' : 'rgba(255, 255, 255, 0.04)',
                    border: active
                      ? '1px solid rgba(56, 189, 248, 0.45)'
                      : '1px solid rgba(255, 255, 255, 0.08)',
                    cursor: 'pointer',
                  }}
                >
                  {chip.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                if (timelineThrottleTimerRef.current) {
                  clearTimeout(timelineThrottleTimerRef.current);
                  timelineThrottleTimerRef.current = null;
                }
                setReviewPinEnd(true);
              }}
              className="ghost"
              style={{
                height: 21,
                padding: '0 7px',
                borderRadius: 4,
                fontSize: 10,
                fontWeight: reviewPinEnd ? 700 : 500,
                color: reviewPinEnd ? '#fef3c7' : '#cbd5e1',
                background: reviewPinEnd ? 'rgba(245, 158, 11, 0.22)' : 'rgba(255, 255, 255, 0.04)',
                border: reviewPinEnd
                  ? '1px solid rgba(245, 158, 11, 0.48)'
                  : '1px solid rgba(255, 255, 255, 0.08)',
                cursor: 'pointer',
              }}
              title="所有视频统一定位到各自结束前 1 秒查看收尾/卡片状态"
            >
              末尾 (-1s)
            </button>
          </div>
        </div>
      </div>

      {/* 卡片网格主体 */}
      <div
        ref={scrollContainerRef}
        className="review-grid-scroll"
        onScroll={(e) => {
          if (!isVisible) return;
          const st = e.currentTarget.scrollTop;
          savedScrollTopRef.current = st;
          const cur = tabReviewSessionMap.get(sessionTabId);
          if (cur) cur.scrollTop = st;
        }}
        style={{ flex: 1, overflowY: 'auto', padding: 14 }}
      >
        {filteredItems.length === 0 ? (
          <div
            style={{
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#64748b',
              gap: 8,
              fontSize: 13,
            }}
          >
            <span>当前筛选条件下暂无任务卡片</span>
            {filterMode !== 'all' || searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setFilterMode('all');
                  setSearchQuery('');
                }}
                style={{
                  height: 28,
                  padding: '0 12px',
                  borderRadius: 5,
                  background: 'rgba(56, 189, 248, 0.14)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  color: '#7dd3fc',
                  fontSize: 11.5,
                  cursor: 'pointer',
                }}
              >
                显示全部任务
              </button>
            ) : null}
          </div>
        ) : (
          <div
            ref={gridWrapperRef}
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gap: 12,
            }}
          >
            {pageItems.map(({ row, origIndex }) => {
              const cardNear = !needsObserver || observedVisibleIds.has(row.id) || row.id === activeRowId;
              return (
                <ReviewTaskCard
                  key={row.id}
                  row={row}
                  origIndex={origIndex}
                  resolveProjectStub={resolveProjectStub}
                  presets={presets}
                  probeMap={probeMap}
                  watermarks={watermarks}
                  tabLayout={tabLayout}
                  tabGridLayout={tabGridLayout}
                  tabCanvasRatio={tabCanvasRatio}
                  tabWidth={tabWidth}
                  tabHeight={tabHeight}
                  reviewTime={reviewTime}
                  reviewPinEnd={reviewPinEnd}
                  stageFrameH={stageFrameH}
                  isActive={row.id === activeRowId}
                  isSelected={selectedSet.has(row.id)}
                  isVisibleAndActive={isVisible}
                  isNearViewport={cardNear}
                  sameMainCount={
                    row.longVideo ? mainVideoCountMap.get(normalizeMediaPathKey(row.longVideo)) || 0 : 0
                  }
                  onSelect={handleSelectCard}
                  onToggleCheck={handleToggleCheck}
                  onSelectSameMainVideo={handleSelectSameMainVideo}
                  onEnterEdit={handleEnterEdit}
                  onShuffleSub={handleShuffleSub}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* 底部状态与分页导航栏 */}
      <div
        style={{
          minHeight: 30,
          padding: '4px 14px',
          background: '#0a0d1c',
          borderTop: '1px solid #171d3d',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          fontSize: 10.5,
          color: '#64748b',
          flexShrink: 0,
        }}
      >
        <span>
          {mainSelectTip ? (
            <strong style={{ color: '#7dd3fc' }}>{mainSelectTip}</strong>
          ) : (
            <>
              {filteredItems.length > 0
                ? `显示第 ${startIndex + 1}–${endIndex} 项 / 共 ${filteredItems.length} 项`
                : `共 0 / ${rows.length} 项`}{' '}
              · 静态帧池低耗渲染 · 切换精修再返回会保留页码与滚动位置
            </>
          )}
        </span>

        {totalPages > 1 ? (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              onClick={() => goToPage(safePage - 1)}
              disabled={safePage <= 0}
              className="ghost"
              style={{
                height: 22,
                padding: '0 8px',
                borderRadius: 4,
                fontSize: 10.5,
                color: safePage <= 0 ? '#475569' : '#cbd5e1',
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                cursor: safePage <= 0 ? 'default' : 'pointer',
              }}
            >
              上一页
            </button>

            {pageNumbers.map((p, idx) =>
              p === 'ellipsis' ? (
                <span key={`el-${idx}`} style={{ padding: '0 3px', color: '#475569' }}>
                  ...
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => goToPage(p)}
                  className="ghost"
                  style={{
                    minWidth: 22,
                    height: 22,
                    padding: '0 6px',
                    borderRadius: 4,
                    fontSize: 10.5,
                    fontWeight: p === safePage ? 700 : 500,
                    color: p === safePage ? '#e0f2fe' : '#94a3b8',
                    background: p === safePage ? 'rgba(56, 189, 248, 0.22)' : 'rgba(255, 255, 255, 0.04)',
                    border:
                      p === safePage
                        ? '1px solid rgba(56, 189, 248, 0.45)'
                        : '1px solid rgba(255, 255, 255, 0.08)',
                    cursor: 'pointer',
                  }}
                >
                  {p + 1}
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => goToPage(safePage + 1)}
              disabled={safePage >= totalPages - 1}
              className="ghost"
              style={{
                height: 22,
                padding: '0 8px',
                borderRadius: 4,
                fontSize: 10.5,
                color: safePage >= totalPages - 1 ? '#475569' : '#cbd5e1',
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                cursor: safePage >= totalPages - 1 ? 'default' : 'pointer',
              }}
            >
              下一页
            </button>
          </div>
        ) : (
          <span>双击卡片或点「精修」跳转单屏微调</span>
        )}
      </div>
    </div>
  );
};
