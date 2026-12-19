import React from 'react';
import { isMediaImage } from '../../../shared/resolve';
import { MediaInfo } from '../../../shared/types';

export interface MediaSlotTransform {
  scaledW: number;
  scaledH: number;
  cropX: number;
  cropY: number;
}

export interface MediaSlotProps {
  src: string;
  probe?: MediaInfo;
  transform: MediaSlotTransform;
  previewScale: number;
  videoRef?: React.Ref<HTMLVideoElement>;
  muted: boolean;
  volume?: number;
  loop?: boolean;
  getStartTime?: (el: HTMLVideoElement) => number;
  shouldPlay?: () => boolean;
  isPlaying: boolean;
  onProbe?: (info: Partial<MediaInfo>) => void;
  onMetadata?: (e: React.SyntheticEvent<HTMLVideoElement>) => void;
  slideX?: number;
  style?: React.CSSProperties;
}

export const MediaSlot: React.FC<MediaSlotProps> = ({
  src,
  probe,
  transform,
  previewScale,
  videoRef,
  muted,
  volume,
  loop = true,
  getStartTime,
  shouldPlay,
  isPlaying,
  onProbe,
  onMetadata,
  slideX = 0,
  style,
}) => {
  const isImage = isMediaImage(src, probe);

  const baseStyle: React.CSSProperties = {
    position: 'absolute',
    width: `${transform.scaledW * previewScale}px`,
    height: `${transform.scaledH * previewScale}px`,
    left: `${(-transform.cropX + slideX) * previewScale}px`,
    top: `${-transform.cropY * previewScale}px`,
    objectFit: 'cover',
    pointerEvents: 'none',
    willChange: 'transform',
    ...style,
  };

  if (isImage) {
    return (
      <img
        src={`/media?path=${encodeURIComponent(src)}`}
        onLoad={
          onProbe
            ? (e) => {
                const img = e.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                  if (
                    !probe ||
                    probe.width !== img.naturalWidth ||
                    probe.height !== img.naturalHeight
                  ) {
                    onProbe({
                      durationSec: 10,
                      width: img.naturalWidth,
                      height: img.naturalHeight,
                      fps: 30,
                      isImage: true,
                      hasAudio: false,
                    });
                  }
                }
              }
            : undefined
        }
        style={{
          ...baseStyle,
          userSelect: 'none',
        }}
        alt=""
      />
    );
  }

  const vol = volume !== undefined ? Math.max(0, Math.min(1, volume)) : undefined;
  const isMuted = muted || (vol !== undefined && vol <= 0.001);

  return (
    <video
      ref={videoRef}
      src={`/media?path=${encodeURIComponent(src)}`}
      muted={isMuted}
      playsInline
      loop={loop}
      preload="auto"
      onLoadedMetadata={(e) => {
        onMetadata?.(e);
        const el = e.target as HTMLVideoElement;
        if (vol !== undefined) {
          el.muted = muted || vol <= 0.001;
          el.volume = vol;
        }
        if (getStartTime) {
          el.currentTime = Math.max(0.001, getStartTime(el));
        }
        const playNow = shouldPlay ? shouldPlay() : isPlaying;
        if (playNow) el.play().catch(() => {});
        else el.pause();
      }}
      onLoadedData={(e) => {
        const el = e.target as HTMLVideoElement;
        if (!isPlaying && el.currentTime === 0) el.currentTime = 0.001;
      }}
      style={baseStyle}
    />
  );
};
