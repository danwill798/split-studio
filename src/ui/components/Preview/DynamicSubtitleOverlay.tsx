import React, { useEffect, useMemo, useState } from 'react';
import { RenderSpec, TranscriptWord } from '../../../shared/types.js';
import {
  groupWordsIntoSubtitleChunks,
  remapTranscriptWordsToOutput,
} from '../../../shared/subtitles-ass.js';
import * as api from '../../api/index.js';

export const SUBTITLES_UPDATED_EVENT = 'split-studio-subtitles-updated';

interface DynamicSubtitleOverlayProps {
  spec: RenderSpec;
  previewTime: number;
  previewScale: number;
}

export const DynamicSubtitleOverlay: React.FC<DynamicSubtitleOverlayProps> = ({
  spec,
  previewTime,
  previewScale,
}) => {
  const cfg = spec.dynamicSubtitles;
  const enabled = Boolean(cfg?.enabled);
  const videoPath = spec.long.path || '';
  const [words, setWords] = useState<TranscriptWord[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ path?: string }>).detail;
      if (!detail?.path || detail.path === videoPath) {
        setRefreshTick((t) => t + 1);
      }
    };
    window.addEventListener(SUBTITLES_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(SUBTITLES_UPDATED_EVENT, onUpdated);
  }, [videoPath]);

  useEffect(() => {
    if (!enabled || !videoPath || spec.long.info?.isImage) {
      setWords([]);
      return;
    }
    let cancelled = false;
    api
      .fetchCachedSubtitles(videoPath)
      .then((res) => {
        if (!cancelled) {
          setWords(res.cached && Array.isArray(res.words) ? res.words : []);
        }
      })
      .catch(() => {
        if (!cancelled) setWords([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, videoPath, spec.long.info?.isImage, refreshTick]);

  const chunks = useMemo(() => {
    if (!enabled || words.length === 0) return [];
    const remapped = remapTranscriptWordsToOutput(words, {
      trimStart: spec.long.trimStart ?? 0,
      trimEnd: spec.long.trimEnd ?? null,
      speed: spec.long.speed ?? 1,
      delaySec: spec.long.delaySec ?? 0,
      maxDuration: spec.duration,
    });
    return groupWordsIntoSubtitleChunks(remapped, cfg?.maxWordsPerLine ?? 4);
  }, [
    enabled,
    words,
    spec.long.trimStart,
    spec.long.trimEnd,
    spec.long.speed,
    spec.long.delaySec,
    spec.duration,
    cfg?.maxWordsPerLine,
  ]);

  if (!enabled) return null;

  const posYPercent = Math.max(10, Math.min(90, cfg?.posYPercent ?? 36));
  const style = cfg?.style || 'yellow';
  const scaledFontSize = Math.max(10, Math.round((cfg?.fontSize ?? 48) * previewScale));

  const activeChunk = chunks.find(
    (c) => previewTime >= c.start - 0.04 && previewTime <= c.end + 0.04
  );

  // 未识别缓存时，给出极轻的占位提示（仅预览可见，导出时会自动调用识别引擎）
  if (words.length === 0) {
    return (
      <div
        style={{
          position: 'absolute',
          left: '6%',
          right: '6%',
          top: `${posYPercent}%`,
          transform: 'translateY(-50%)',
          display: 'flex',
          justifyContent: 'center',
          pointerEvents: 'none',
          zIndex: 18,
        }}
      >
        <div
          style={{
            padding: `${Math.max(3, Math.round(4 * previewScale))}px ${Math.max(8, Math.round(12 * previewScale))}px`,
            borderRadius: 999,
            background: 'rgba(15, 23, 42, 0.72)',
            border: '1px dashed rgba(250, 204, 21, 0.55)',
            color: '#fde047',
            fontSize: Math.max(9, Math.round(24 * previewScale)),
            fontWeight: 700,
            whiteSpace: 'nowrap',
          }}
        >
          动态字幕已开 · 点右侧「一键识别」预览或导出时自动生成
        </div>
      </div>
    );
  }

  if (!activeChunk) return null;

  const activeIdx = activeChunk.words.findIndex(
    (w, idx) =>
      previewTime >= w.start - 0.03 &&
      (previewTime <= w.end + 0.03 ||
        (idx < activeChunk.words.length - 1 && previewTime < activeChunk.words[idx + 1].start))
  );

  const fontFamily =
    style === 'serif'
      ? 'Georgia, "Times New Roman", serif'
      : 'Montserrat, "Segoe UI", Arial, sans-serif';

  return (
    <div
      style={{
        position: 'absolute',
        left: '5%',
        right: '5%',
        top: `${posYPercent}%`,
        transform: 'translateY(-50%)',
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 18,
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'center',
          gap: `${Math.max(4, Math.round(10 * previewScale))}px`,
          fontFamily,
          fontSize: scaledFontSize,
          fontWeight: style === 'serif' ? 700 : 900,
          lineHeight: 1.18,
          textAlign: 'center',
          textTransform: style === 'serif' ? 'none' : 'uppercase',
          letterSpacing: style === 'serif' ? '0.01em' : '0.02em',
        }}
      >
        {activeChunk.words.map((w, idx) => {
          const isActive = idx === activeIdx;
          if (style === 'pill') {
            return (
              <span
                key={`${w.start}-${idx}`}
                style={{
                  color: '#ffffff',
                  background: isActive ? '#16a34a' : 'rgba(0,0,0,0.58)',
                  padding: `${Math.max(1, Math.round(3 * previewScale))}px ${Math.max(4, Math.round(9 * previewScale))}px`,
                  borderRadius: Math.max(4, Math.round(9 * previewScale)),
                  textShadow: '0 2px 4px rgba(0,0,0,0.75)',
                  transform: isActive ? 'scale(1.06)' : 'scale(1)',
                  transition: 'transform 80ms ease, background 80ms ease',
                }}
              >
                {w.word}
              </span>
            );
          }
          if (style === 'serif') {
            return (
              <span
                key={`${w.start}-${idx}`}
                style={{
                  color: isActive ? '#fcd34d' : '#fef3c7',
                  textShadow:
                    '0 2px 6px rgba(0,0,0,0.92), 0 0 2px rgba(0,0,0,0.95)',
                  transform: isActive ? 'scale(1.05)' : 'scale(1)',
                  transition: 'transform 80ms ease, color 80ms ease',
                }}
              >
                {w.word}
              </span>
            );
          }
          // default: yellow
          return (
            <span
              key={`${w.start}-${idx}`}
              style={{
                color: isActive ? '#facc15' : '#ffffff',
                WebkitTextStroke: `${Math.max(1, Math.round(3 * previewScale))}px rgba(0,0,0,0.92)`,
                paintOrder: 'stroke fill',
                textShadow: '0 3px 6px rgba(0,0,0,0.85)',
                transform: isActive ? 'scale(1.07)' : 'scale(1)',
                transition: 'transform 80ms ease, color 80ms ease',
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    </div>
  );
};
