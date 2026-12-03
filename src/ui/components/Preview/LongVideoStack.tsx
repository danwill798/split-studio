import React from 'react';
import { MediaInfo, RenderSpec } from '../../../shared/types.js';
import { MediaSlot } from './MediaSlot.js';
import { getLongVideoState, LongVideoPlaybackState } from './previewPlayback.js';

export interface LongVideoStackProps {
  spec: RenderSpec;
  longVidRef: React.RefObject<HTMLVideoElement | null>;
  longExtraClipVideoRefs: React.MutableRefObject<Record<string, HTMLVideoElement | null>>;
  previewTimeRef: React.MutableRefObject<number>;
  longState: LongVideoPlaybackState | null;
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
 * 渲染主视频常驻多片段叠化栈（第 1 段主视频 + 后续多段延续拼接/循环）。
 * 常驻预加载每段独立 <video>，切段零黑屏闪烁。
 */
export const LongVideoStack: React.FC<LongVideoStackProps> = ({
  spec,
  longVidRef,
  longExtraClipVideoRefs,
  previewTimeRef,
  longState,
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
  const mainPath = spec.long.path;
  if (!mainPath) {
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

  return (
    <>
      <MediaSlot
        src={mainPath}
        probe={probeMap[mainPath]}
        transform={spec.long.transform}
        previewScale={previewScale}
        videoRef={longVidRef}
        muted={muted}
        volume={spec.long.volume ?? 1}
        loop={false}
        isPlaying={isPlaying}
        onProbe={(info) => onUpdateProbeInfo(mainPath, info)}
        onMetadata={onVideoMetadata(mainPath)}
        getStartTime={() => getLongVideoState(spec, previewTimeRef.current)?.currentTime ?? 0.001}
        shouldPlay={() => {
          const st = getLongVideoState(spec, previewTimeRef.current);
          return Boolean(isPlaying && st && !st.paused && st.activeClipIndex === 0);
        }}
        style={{ zIndex: 1, ...(enhanceCss ? { filter: enhanceCss } : {}) }}
      />

      {(spec.long.extraClips || []).map((ec, idx) => {
        const ecState = longState?.extraClipStates?.[idx];
        const ecOpacity = ecState?.opacity ?? 0;
        return (
          <MediaSlot
            key={ec.id}
            src={ec.path}
            probe={probeMap[ec.path]}
            transform={ec.transform}
            previewScale={previewScale}
            videoRef={(el) => {
              longExtraClipVideoRefs.current[ec.id] = el;
            }}
            muted={muted}
            volume={ec.volume ?? (spec.long.volume ?? 1)}
            loop={false}
            isPlaying={isPlaying}
            onProbe={(info) => onUpdateProbeInfo(ec.path, info)}
            onMetadata={onVideoMetadata(ec.path)}
            getStartTime={() => {
              const st = getLongVideoState(spec, previewTimeRef.current);
              return (
                st?.extraClipStates?.[idx]?.currentTime ?? Math.max(0.001, ec.trimStart || 0.001)
              );
            }}
            shouldPlay={() => {
              const st = getLongVideoState(spec, previewTimeRef.current);
              return Boolean(
                isPlaying && st && !st.paused && st.extraClipStates?.[idx]?.active
              );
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
    </>
  );
};
