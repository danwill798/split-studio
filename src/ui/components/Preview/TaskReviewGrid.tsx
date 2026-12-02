import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Layers,
  MonitorPlay,
  Search,
  Shuffle,
  Sparkles,
  ScanFace,
  X,
} from 'lucide-react';
import { useStore } from '../../store/index.js';
import { BatchFaceFrameButton } from './BatchFaceFrameButton.js';
import { isMediaImage, resolveRow } from '../../../shared/resolve.js';
import { cleanTitleFromFilename } from '../../../shared/naming.js';
import { getEnhanceCssFilter } from '../../../shared/video-enhance.js';
import { getLayerContentZIndex, isVideoMediaPath } from '../../../shared/media-layer.js';
import {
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
import { TextCard, cleanAllRichTextArtifacts } from '../../../remotion/components/TextCard';
import { WaCard } from '../../../remotion/components/WaCard';
import { WatermarkOverlay } from '../WatermarkOverlay.js';

function toMediaUrl(filePath?: string | null): string {
  if (!filePath) return '';
  if (filePath.startsWith('http') || filePath.startsWith('data:') || filePath.startsWith('/')) {
    return filePath;
  }
  return `/media?path=${encodeURIComponent(filePath)}`;
}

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
  zIndex = 1,
  borderCss,
  borderRadius,
  placeholder,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const url = toMediaUrl(srcPath);

  const syncSeek = (el: HTMLVideoElement, t: number) => {
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    const clamped = dur > 0 ? Math.max(0, Math.min(dur - 0.05, t)) : Math.max(0, t);
    if (Math.abs(el.currentTime - clamped) > 0.08) {
      try {
        el.currentTime = clamped;
      } catch {}
    }
  };

  useEffect(() => {
    const el = videoRef.current;
    if (!el || isImage || !url) return;
    if (!el.paused) el.pause();
    if (el.readyState >= 1) {
      syncSeek(el, targetTime);
    }
  }, [targetTime, url, isImage]);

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
      {url ? (
        isImage ? (
          <img
            src={url}
            alt=""
            style={{
              position: 'absolute',
              left: -transform.cropX * scale,
              top: -transform.cropY * scale,
              width: transform.scaledW * scale,
              height: transform.scaledH * scale,
              maxWidth: 'none',
              filter: enhanceCss || undefined,
              pointerEvents: 'none',
            }}
          />
        ) : (
          <video
            ref={videoRef}
            src={url}
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (!v.paused) v.pause();
              syncSeek(v, targetTime);
            }}
            style={{
              position: 'absolute',
              left: -transform.cropX * scale,
              top: -transform.cropY * scale,
              width: transform.scaledW * scale,
              height: transform.scaledH * scale,
              maxWidth: 'none',
              filter: enhanceCss || undefined,
              pointerEvents: 'none',
            }}
          />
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
}

const MiniBlurBackdrop: React.FC<MiniBlurBackdropProps> = ({ srcPath, targetTime, isImage }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const url = toMediaUrl(srcPath);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || isImage || !url) return;
    if (el.readyState >= 1) {
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const clamped = dur > 0 ? Math.max(0, Math.min(dur - 0.05, targetTime)) : Math.max(0, targetTime);
      if (Math.abs(el.currentTime - clamped) > 0.15) {
        try {
          el.currentTime = clamped;
        } catch {}
      }
    }
  }, [targetTime, url, isImage]);

  if (!url) return null;
  const sharedCss: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    filter: 'blur(12px) brightness(0.62)',
    transform: 'scale(1.12)',
    pointerEvents: 'none',
    zIndex: 0,
  };
  return isImage ? (
    <img src={url} alt="" style={sharedCss} />
  ) : (
    <video
      ref={videoRef}
      src={url}
      muted
      playsInline
      preload="metadata"
      onLoadedMetadata={(e) => {
        const v = e.currentTarget;
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        const clamped = dur > 0 ? Math.max(0, Math.min(dur - 0.05, targetTime)) : Math.max(0, targetTime);
        try {
          v.currentTime = clamped;
        } catch {}
      }}
      style={sharedCss}
    />
  );
};

interface ReviewCardProps {
  row: Row;
  origIndex: number;
  project: Project;
  presets: Preset[];
  probeMap: Record<string, MediaInfo>;
  watermarks: WatermarkItem[];
  tabLayout: TabLayout;
  reviewTime: number;
  reviewPinEnd: boolean;
  stageFrameH: number;
  isActive: boolean;
  isSelected: boolean;
  onSelect: (rowId: string) => void;
  onToggleCheck: (rowId: string, shiftKey: boolean, ctrlKey: boolean) => void;
  onEnterEdit: (rowId: string, time: number) => void;
  onShuffleSub: (rowId: string) => void;
}

const ReviewTaskCard: React.FC<ReviewCardProps> = React.memo(
  ({
    row,
    origIndex,
    project,
    presets,
    probeMap,
    watermarks,
    tabLayout,
    reviewTime,
    reviewPinEnd,
    stageFrameH,
    isActive,
    isSelected,
    onSelect,
    onToggleCheck,
    onEnterEdit,
    onShuffleSub,
  }) => {
    const cardRef = useRef<HTMLDivElement | null>(null);
    const [isNearViewport, setIsNearViewport] = useState(origIndex < 16);

    useEffect(() => {
      const el = cardRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        setIsNearViewport(true);
        return;
      }
      const io = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((e) => e.isIntersecting);
          setIsNearViewport(visible);
        },
        { rootMargin: '280px 0px', threshold: 0 }
      );
      io.observe(el);
      return () => io.disconnect();
    }, []);

    const spec: RenderSpec | null = useMemo(() => {
      if (!isNearViewport) return null;
      try {
        return resolveRow(row, origIndex, project, presets, probeMap);
      } catch {
        return null;
      }
    }, [isNearViewport, row, origIndex, project, presets, probeMap]);

    const effLayout = (row.layout || tabLayout || 'split2') as TabLayout;
    const layoutBadge = getLayoutBadge(effLayout);
    const presetObj =
      presets.find((p) => p.id === (row.presetId || project.defaults?.presetId)) || presets[0];
    const hasCustomLayers = Array.isArray(row.customLayers);
    const layerCount = hasCustomLayers
      ? row.customLayers!.length
      : presetObj?.layers?.length || 0;

    const rawTitle =
      (row.texts?.title || '').trim() ||
      (row.longVideo ? cleanTitleFromFilename(row.longVideo) : '') ||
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

    const ratioText = row.canvasRatio || project.tabs.find((t) => t.rows.some((r) => r.id === row.id))?.canvasRatio || project.defaults?.canvasRatio || '9:16';

    return (
      <div
        ref={cardRef}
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
          transition: 'border-color 0.14s ease, box-shadow 0.14s ease, transform 0.12s ease',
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
                  zIndex={2}
                  placeholder="副格"
                />
              ))}

              {/* 覆层文字/邀约卡/贴纸 */}
              {(spec.layers || []).map((layer, lIdx) => {
                if (layer.enabled === false) return null;
                if (effTime < layer.start || effTime > layer.end) return null;
                let opacity = layer.opacity ?? 1;
                if (layer.fadeIn > 0 && effTime < layer.start + layer.fadeIn) {
                  opacity *= (effTime - layer.start) / layer.fadeIn;
                } else if (layer.fadeOut > 0 && effTime > layer.end - layer.fadeOut) {
                  opacity *= (layer.end - effTime) / layer.fadeOut;
                }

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
                        <video
                          src={toMediaUrl(layer.src)}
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
                          src={toMediaUrl(layer.src)}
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

              {/* AI 水印 */}
              <WatermarkOverlay watermarks={watermarks} scale={stageScale} />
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
                title={hasCustomLayers ? '当前任务已独立微调覆层' : `套用预设：${presetObj?.name || '默认'}`}
              >
                {hasCustomLayers ? '独立覆层' : presetObj?.name || '默认模板'}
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

export const TaskReviewGrid: React.FC = () => {
  const {
    project,
    activeTabId,
    activeRowId,
    selectedRowIds,
    presets,
    probeMap,
    watermarks,
    previewTime,
    setActiveRow,
    toggleRowSelection,
    selectAllRows,
    setPreviewTime,
    setWorkspaceViewMode,
    quickShuffleSubVideos,
    batchSmartPunctuateTitles,
    updateRow,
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
      setActiveRow: s.setActiveRow,
      toggleRowSelection: s.toggleRowSelection,
      selectAllRows: s.selectAllRows,
      setPreviewTime: s.setPreviewTime,
      setWorkspaceViewMode: s.setWorkspaceViewMode,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
      batchSmartPunctuateTitles: s.batchSmartPunctuateTitles,
      updateRow: s.updateRow,
    }))
  );

  const [filterMode, setFilterMode] = useState<ReviewFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [cols, setCols] = useState<3 | 4 | 5>(() => {
    try {
      const saved = Number(localStorage.getItem('split_studio_review_cols'));
      if (saved === 3 || saved === 4 || saved === 5) return saved;
    } catch {}
    return 4;
  });
  const [reviewTime, setReviewTime] = useState<number>(() => Math.max(0, previewTime || 0));
  const [reviewPinEnd, setReviewPinEnd] = useState(false);
  const [punctTip, setPunctTip] = useState('');

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rows = currentTab?.rows || [];
  const tabLayout = (currentTab?.layout || 'split2') as TabLayout;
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

  const handleChangeCols = (n: 3 | 4 | 5) => {
    setCols(n);
    try {
      localStorage.setItem('split_studio_review_cols', String(n));
    } catch {}
  };

  const handleSelectCard = (rowId: string) => {
    setActiveRow(rowId);
  };

  const handleEnterEdit = (rowId: string, time: number) => {
    setActiveRow(rowId);
    setPreviewTime(time);
    setWorkspaceViewMode('single');
  };

  const handleBatchPunctuate = () => {
    const targetIds = selectedRowIds.length > 0 ? selectedRowIds : null;
    const count = batchSmartPunctuateTitles(targetIds);
    setPunctTip(count > 0 ? `已补标点 ${count} 行 ✔` : '标题标点均完整');
    setTimeout(() => setPunctTip(''), 2200);
  };

  const stageFrameH = cols === 3 ? 250 : cols === 4 ? 216 : 186;
  const isAllSelected = rows.length > 0 && selectedRowIds.length === rows.length;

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
                { key: 'custom', label: `独立覆层 (${customCount})` },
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

            <BatchFaceFrameButton
              rows={rows}
              selectedRowIds={selectedRowIds}
              visibleRows={filteredItems.map((it) => it.row)}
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
              {reviewPinEnd ? '末尾-1s' : formatClock(reviewTime)}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={maxRowDuration}
            step={0.2}
            value={reviewPinEnd ? maxRowDuration : Math.min(maxRowDuration, reviewTime)}
            onChange={(e) => {
              setReviewPinEnd(false);
              setReviewTime(Number(e.target.value));
            }}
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
              const active = !reviewPinEnd && Math.abs(reviewTime - chip.val) < 0.15;
              return (
                <button
                  key={chip.val}
                  type="button"
                  onClick={() => {
                    setReviewPinEnd(false);
                    setReviewTime(chip.val);
                  }}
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
              onClick={() => setReviewPinEnd(true)}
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
      <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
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
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gap: 12,
            }}
          >
            {filteredItems.map(({ row, origIndex }) => (
              <ReviewTaskCard
                key={row.id}
                row={row}
                origIndex={origIndex}
                project={project}
                presets={presets}
                probeMap={probeMap}
                watermarks={watermarks}
                tabLayout={tabLayout}
                reviewTime={reviewTime}
                reviewPinEnd={reviewPinEnd}
                stageFrameH={stageFrameH}
                isActive={row.id === activeRowId}
                isSelected={selectedSet.has(row.id)}
                onSelect={handleSelectCard}
                onToggleCheck={(id, sKey, cKey) => toggleRowSelection(id, sKey, cKey)}
                onEnterEdit={handleEnterEdit}
                onShuffleSub={(id) => void quickShuffleSubVideos({ rowId: id, slotKey: null })}
              />
            ))}
          </div>
        )}
      </div>

      {/* 底部轻提示条 */}
      <div
        style={{
          height: 26,
          padding: '0 14px',
          background: '#0a0d1c',
          borderTop: '1px solid #171d3d',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 10.5,
          color: '#64748b',
          flexShrink: 0,
        }}
      >
        <span>
          显示 {filteredItems.length} / {rows.length} 个任务 · 单击卡片可在右侧实时改参数 · 双击或点「精修」跳转单屏精准微调
        </span>
        <span>滚出视口的卡片会自动休眠以节省内存</span>
      </div>
    </div>
  );
};
