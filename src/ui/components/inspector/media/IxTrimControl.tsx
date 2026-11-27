import React, { Suspense, lazy, useState } from 'react';
import { RotateCcw, Scissors } from 'lucide-react';
import { useStore } from '../../../store/index.js';
import { isMediaImage } from '../../../../shared/resolve.js';
import { IxButton, IxNote, IxRow } from '../ix.js';

const LazyTrimEditorModal = lazy(() =>
  import('../../TrimEditor/TrimEditorModal.js').then((m) => ({ default: m.TrimEditorModal }))
);

export interface IxTrimControlProps {
  label?: string;
  sourceDuration?: number;
  trimStart: number | null | undefined;
  trimEnd: number | null | undefined;
  onChange: (start: number | null, end: number | null) => void;
  src?: string;
}

export const IxTrimControl: React.FC<IxTrimControlProps> = ({
  label = '片段截取',
  sourceDuration,
  trimStart,
  trimEnd,
  onChange,
  src,
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const probeMap = useStore((s) => s.probeMap);
  const srcInfo = src ? probeMap[src] : undefined;
  const canPreview = !!src && !isMediaImage(src, srcInfo);

  const fullDur = sourceDuration && sourceDuration > 0 ? Number(sourceDuration.toFixed(1)) : 0;
  const effStart = Math.max(0, Number((trimStart ?? 0).toFixed(1)));
  const effEnd =
    trimEnd !== null && trimEnd !== undefined && trimEnd > effStart
      ? fullDur > 0
        ? Math.min(fullDur, Number(trimEnd.toFixed(1)))
        : Number(trimEnd.toFixed(1))
      : fullDur;
  const playDur =
    effEnd > effStart ? Number(Math.max(0.1, effEnd - effStart).toFixed(1)) : fullDur;
  const isCustomTrim =
    (trimStart !== null && trimStart !== undefined && trimStart > 0) ||
    (trimEnd !== null && trimEnd !== undefined);

  const maxSlider = fullDur > 0 ? fullDur : Math.max(30, effEnd || 15);
  const barLeftPct = maxSlider > 0 ? Math.min(100, Math.max(0, (effStart / maxSlider) * 100)) : 0;
  const barWidthPct =
    maxSlider > 0
      ? Math.min(100 - barLeftPct, Math.max(2, (((effEnd || maxSlider) - effStart) / maxSlider) * 100))
      : 100;

  const durationInputVal =
    trimEnd !== null && trimEnd !== undefined
      ? Number(Math.max(0.1, trimEnd - effStart).toFixed(1))
      : fullDur > 0
      ? Number(Math.max(0.1, fullDur - effStart).toFixed(1))
      : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        style={{
          position: 'relative',
          height: 5,
          borderRadius: 3,
          background: 'rgba(255,255,255,0.08)',
          overflow: 'hidden',
        }}
        title={`当前区间: ${effStart}s ~ ${effEnd > 0 ? `${effEnd}s` : '结尾'}`}
      >
        <div
          style={{
            position: 'absolute',
            left: `${barLeftPct}%`,
            width: `${barWidthPct}%`,
            top: 0,
            bottom: 0,
            background: 'var(--ix-ac)',
            borderRadius: 3,
            opacity: 0.9,
          }}
        />
      </div>

      <IxRow label="时长">
        <input
          type="number"
          className="ix-num"
          style={{ flex: 1, width: 'auto', textAlign: 'left' }}
          step="0.5"
          min="0.2"
          max={fullDur > effStart ? Number((fullDur - effStart).toFixed(1)) : undefined}
          placeholder={fullDur > 0 ? String(fullDur) : '全部'}
          value={durationInputVal}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === '') {
              onChange(trimStart ?? null, null);
              return;
            }
            const dur = parseFloat(raw);
            if (!Number.isNaN(dur) && dur > 0) {
              const s = Math.max(0, trimStart ?? 0);
              const maxEnd = fullDur > 0 ? Math.min(fullDur, s + dur) : s + dur;
              onChange(s > 0 ? s : 0, Number(maxEnd.toFixed(2)));
            }
          }}
        />
        <span className="ix-unit">s</span>
        <span style={{ color: 'var(--ix-tx3)', fontSize: 11 }}>从</span>
        <input
          type="number"
          className="ix-num"
          style={{ width: 52 }}
          step="0.5"
          min="0"
          placeholder="0"
          value={trimStart ?? ''}
          onChange={(e) => {
            const val = e.target.value === '' ? null : parseFloat(e.target.value);
            const nextStart = val === null || Number.isNaN(val) ? null : Math.max(0, val);
            onChange(nextStart, trimEnd ?? null);
          }}
        />
        <span style={{ color: 'var(--ix-tx3)', fontSize: 11 }}>至</span>
        <input
          type="number"
          className="ix-num"
          style={{ width: 52 }}
          step="0.5"
          min="0"
          placeholder={fullDur > 0 ? String(fullDur) : '结尾'}
          value={trimEnd ?? ''}
          onChange={(e) => {
            const val = e.target.value === '' ? null : parseFloat(e.target.value);
            const nextEnd = val === null || Number.isNaN(val) ? null : Math.max(0.1, val);
            onChange(trimStart ?? null, nextEnd);
          }}
        />
      </IxRow>

      <IxRow label="拖动秒数">
        <input
          type="range"
          className="ix-range"
          min={0.5}
          max={Math.max(1, Number((maxSlider - effStart).toFixed(1)))}
          step={0.5}
          value={playDur > 0 ? playDur : maxSlider}
          onChange={(e) => {
            const dur = parseFloat(e.target.value);
            if (!Number.isNaN(dur) && dur > 0) {
              const s = Math.max(0, trimStart ?? 0);
              onChange(s > 0 ? s : 0, Number((s + dur).toFixed(1)));
            }
          }}
        />
        {src && (
          <IxButton
            disabled={!canPreview}
            onClick={() => canPreview && setEditorOpen(true)}
            title={canPreview ? '打开截取编辑器，边看画面边设置入点/出点' : '图片素材无需截取'}
          >
            <Scissors size={12} />
            <span>预览截取</span>
          </IxButton>
        )}
        <IxButton
          variant="icon"
          disabled={!isCustomTrim}
          onClick={() => onChange(null, null)}
          title="重置全片"
        >
          <RotateCcw size={12} />
        </IxButton>
      </IxRow>

      {editorOpen && src && (
        <Suspense fallback={null}>
          <LazyTrimEditorModal
            src={src}
            label={label}
            accentColor="#38bdf8"
            trimStart={trimStart}
            trimEnd={trimEnd}
            sourceDuration={sourceDuration}
            fps={srcInfo?.fps}
            onSave={onChange}
            onClose={() => setEditorOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

export interface IxClipPlayDurationProps {
  clipIndex: number;
  isLast: boolean;
  multiMode: 'last-loop' | 'all-loop';
  snippetDuration: number;
  playDuration: number | null | undefined;
  onChange: (val: number | null) => void;
}

export const IxClipPlayDuration: React.FC<IxClipPlayDurationProps> = ({
  clipIndex,
  isLast,
  multiMode,
  snippetDuration,
  playDuration,
  onChange,
}) => {
  const isCustom = playDuration !== null && playDuration !== undefined && playDuration > 0;
  const effSnippet = Number(Math.max(0.1, snippetDuration).toFixed(1));

  const hintText =
    multiMode === 'all-loop'
      ? isCustom
        ? `片段 ${clipIndex} 循环满 ${playDuration} 秒后接下段`
        : `单次播完截取区间 (${effSnippet}s) 后接下段`
      : isLast
      ? isCustom
        ? `末段播放 ${playDuration} 秒`
        : '末段持续循环铺满剩余时长'
      : isCustom
      ? `片段 ${clipIndex} 循环满 ${playDuration} 秒后切入片段 ${clipIndex + 1}`
      : `单次播完截取区间 (${effSnippet}s) 后切入片段 ${clipIndex + 1}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <IxRow
        label="循环时长"
        onReset={isCustom ? () => onChange(null) : undefined}
      >
        <input
          type="number"
          className="ix-num"
          style={{ width: 72 }}
          min={0.5}
          max={600}
          step={0.5}
          value={playDuration ?? ''}
          placeholder={String(effSnippet)}
          onChange={(e) => {
            const val = e.target.value ? parseFloat(e.target.value) : null;
            onChange(val && val > 0 ? val : null);
          }}
        />
        <span className="ix-unit">s</span>
        <IxNote>{hintText}</IxNote>
      </IxRow>
    </div>
  );
};
