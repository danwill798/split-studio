import React from 'react';
import { MediaInfo, RenderSpec, Row } from '../../../shared/types.js';
import { MediaSlot } from './MediaSlot.js';
import { getShortVideoState, ShortVideoPlaybackState } from './previewPlayback.js';

export interface ShortVideoStackProps {
  spec: RenderSpec;
  activeRow: Row;
  shortVidRef: React.RefObject<HTMLVideoElement | null>;
  videoShortIntroRef: React.RefObject<HTMLVideoElement | null>;
  videoShortOutroRef: React.RefObject<HTMLVideoElement | null>;
  shortExtraClipVideoRefs: React.MutableRefObject<Record<string, HTMLVideoElement | null>>;
  previewTimeRef: React.MutableRefObject<number>;
  shortState: ShortVideoPlaybackState | null;
  probeMap: Record<string, MediaInfo>;
  previewScale: number;
  muted: boolean;
  isPlaying: boolean;
  enhanceCss?: string;
  onUpdateProbeInfo: (path: string, info: Partial<MediaInfo>) => void;
  onVideoMetadata: (path?: string | null) => (e: React.SyntheticEvent<HTMLVideoElement>) => void;
  placeholderText: string;
  placeholderStyle?: React.CSSProperties;
}

/**
 * 渲染副视频三层常驻叠化栈（底层正片循环 + 多片段接力 + 中层前置开场 + 顶层后置收尾 + 闪白/暗场过渡层）
 * 彻底杜绝切换 <video src> 引发的浏览器解码黑屏闪现与动作跳帧。
 */
export const ShortVideoStack: React.FC<ShortVideoStackProps> = ({
  spec,
  activeRow,
  shortVidRef,
  videoShortIntroRef,
  videoShortOutroRef,
  shortExtraClipVideoRefs,
  previewTimeRef,
  shortState,
  probeMap,
  previewScale,
  muted,
  isPlaying,
  enhanceCss,
  onUpdateProbeInfo,
  onVideoMetadata,
  placeholderText,
  placeholderStyle,
}) => {
  const loopPath = spec.short.loop.path;
  const introPath = spec.short.intro?.path;
  const outroPath = spec.short.outro?.path;

  if (!loopPath && !introPath && !outroPath) {
    return (
      <div
        style={
          placeholderStyle || {
            color: '#64748b',
            fontSize: 11,
            display: 'flex',
            height: '100%',
            alignItems: 'center',
            justifyContent: 'center',
          }
        }
      >
        {placeholderText}
      </div>
    );
  }

  const loopTransform = spec.short.loop.transform;
  const introTransform = spec.short.intro?.transform || loopTransform;
  const outroTransform = spec.short.outro?.transform || loopTransform;

  return (
    <>
      {loopPath && (
        <MediaSlot
          src={loopPath}
          probe={probeMap[loopPath]}
          transform={loopTransform}
          previewScale={previewScale}
          videoRef={shortVidRef}
          muted={muted}
          volume={spec.short.loop.volume ?? 1}
          loop
          isPlaying={isPlaying}
          onProbe={(info) => onUpdateProbeInfo(loopPath, info)}
          onMetadata={onVideoMetadata(loopPath)}
          getStartTime={() => getShortVideoState(spec, previewTimeRef.current)?.currentTime ?? 0.001}
          shouldPlay={() => {
            const st = getShortVideoState(spec, previewTimeRef.current);
            return Boolean(isPlaying && st?.phase === 'loop' && st?.activeClipIndex === 0);
          }}
          style={{ zIndex: 1, ...(enhanceCss ? { filter: enhanceCss } : {}) }}
        />
      )}

      {(spec.short.extraClips || []).map((ec, idx) => {
        const ecState = shortState?.extraClipStates?.[idx];
        const ecOpacity = ecState?.opacity ?? 0;
        return (
          <MediaSlot
            key={ec.id}
            src={ec.path}
            probe={probeMap[ec.path]}
            transform={ec.transform}
            previewScale={previewScale}
            videoRef={(el) => {
              shortExtraClipVideoRefs.current[ec.id] = el;
            }}
            muted={muted}
            volume={ec.volume ?? (spec.short.loop.volume ?? 1)}
            loop
            isPlaying={isPlaying}
            onProbe={(info) => onUpdateProbeInfo(ec.path, info)}
            onMetadata={onVideoMetadata(ec.path)}
            getStartTime={() => {
              const st = getShortVideoState(spec, previewTimeRef.current);
              return st?.extraClipStates?.[idx]?.currentTime ?? Math.max(0.001, ec.trimStart || 0.001);
            }}
            shouldPlay={() => {
              const st = getShortVideoState(spec, previewTimeRef.current);
              return Boolean(isPlaying && st?.phase === 'loop' && st?.extraClipStates?.[idx]?.active);
            }}
            style={{
              opacity: ecOpacity,
              visibility: ecOpacity > 0.005 ? 'visible' : 'hidden',
              willChange: 'opacity',
              zIndex: 1,
              ...(enhanceCss ? { filter: enhanceCss } : {}),
            }}
          />
        );
      })}

      {introPath && (
        <MediaSlot
          src={introPath}
          probe={probeMap[introPath]}
          transform={introTransform}
          previewScale={previewScale}
          videoRef={videoShortIntroRef}
          muted={muted}
          volume={spec.short.intro?.volume ?? (activeRow?.shortIntroOutroVolume ?? 1.0)}
          loop={false}
          isPlaying={isPlaying}
          onMetadata={onVideoMetadata(introPath)}
          getStartTime={() => getShortVideoState(spec, previewTimeRef.current)?.introTime ?? 0.001}
          shouldPlay={() => isPlaying && getShortVideoState(spec, previewTimeRef.current)?.phase === 'intro'}
          slideX={shortState?.introSlideX || 0}
          style={{
            opacity: shortState?.introOpacity ?? 0,
            visibility: (shortState?.introOpacity ?? 0) > 0.005 ? 'visible' : 'hidden',
            willChange: 'opacity, transform',
            zIndex: 2,
            ...(enhanceCss ? { filter: enhanceCss } : {}),
          }}
        />
      )}

      {outroPath && (
        <MediaSlot
          src={outroPath}
          probe={probeMap[outroPath]}
          transform={outroTransform}
          previewScale={previewScale}
          videoRef={videoShortOutroRef}
          muted={muted}
          volume={spec.short.outro?.volume ?? (activeRow?.shortIntroOutroVolume ?? 1.0)}
          loop={false}
          isPlaying={isPlaying}
          onMetadata={onVideoMetadata(outroPath)}
          getStartTime={() => getShortVideoState(spec, previewTimeRef.current)?.outroTime ?? 0.001}
          shouldPlay={() => isPlaying && getShortVideoState(spec, previewTimeRef.current)?.phase === 'outro'}
          slideX={shortState?.outroSlideX || 0}
          style={{
            opacity: shortState?.outroOpacity ?? 0,
            visibility: (shortState?.outroOpacity ?? 0) > 0.005 ? 'visible' : 'hidden',
            willChange: 'opacity, transform',
            zIndex: 3,
            ...(enhanceCss ? { filter: enhanceCss } : {}),
          }}
        />
      )}

      {(shortState?.flashOverlayOpacity ?? 0) > 0.01 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: shortState?.flashOverlayColor || '#ffffff',
            opacity: shortState?.flashOverlayOpacity ?? 0,
            pointerEvents: 'none',
            zIndex: 4,
          }}
        />
      )}
    </>
  );
};
