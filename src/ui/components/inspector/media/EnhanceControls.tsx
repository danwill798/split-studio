import React from 'react';
import { SubVideoEnhanceMode, VideoEnhanceOptions } from '../../../../shared/types.js';
import { IxNote, IxRow, IxSegmented, IxSlider } from '../ix.js';

export const ENHANCE_MODE_OPTIONS: ReadonlyArray<{
  value: SubVideoEnhanceMode;
  label: string;
  title: string;
}> = [
  { value: 'none', label: '原画', title: '原画输出：不做任何对比度、饱和度或亮度干预' },
  { value: 'auto', label: '智能通透', title: '智能自适应通透：高光保护提亮中间调 + 微对比 + 自然增艳' },
  { value: 'soft', label: '柔和去灰', title: '柔和去灰：提亮暗部，适合偏暗素材' },
  { value: 'vivid', label: '鲜艳生动', title: '鲜艳生动：高饱和与对比增强，适合发白素材' },
  { value: 'custom', label: '自定义', title: '自定义微调：精细调节 Gamma、对比度、饱和度与亮度偏移' },
];

export const enhanceModeLabel = (mode?: SubVideoEnhanceMode | null): string => {
  const found = ENHANCE_MODE_OPTIONS.find((o) => o.value === (mode || 'none'));
  return found ? found.label : '原画';
};

export interface EnhanceControlsProps {
  variant: 'main' | 'sub';
  value: VideoEnhanceOptions;
  onChange: (next: VideoEnhanceOptions) => void;
}

export const EnhanceControls: React.FC<EnhanceControlsProps> = ({
  variant,
  value,
  onChange,
}) => {
  const mode: SubVideoEnhanceMode = value.mode || 'none';
  const isCustom = mode === 'custom';
  const isMain = variant === 'main';

  const defGamma = isMain ? 1.08 : 1.16;
  const defSat = isMain ? 1.08 : 1.14;
  const defContrast = isMain ? 1.03 : 1.06;

  const desc = ENHANCE_MODE_OPTIONS.find((o) => o.value === mode)?.title ?? '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <IxRow label="模式">
        <IxSegmented<SubVideoEnhanceMode>
          value={mode}
          options={ENHANCE_MODE_OPTIONS}
          onChange={(nextMode) => onChange({ ...value, mode: nextMode })}
        />
      </IxRow>

      <IxNote>{desc}</IxNote>

      {isCustom && (
        <>
          <IxSlider
            label="Gamma"
            value={value.gamma ?? defGamma}
            min={0.8}
            max={1.5}
            step={0.02}
            defaultValue={defGamma}
            onChange={(v) => onChange({ ...value, mode: 'custom', gamma: v })}
          />
          <IxSlider
            label="对比度"
            value={Math.round((value.contrast ?? defContrast) * 100)}
            min={80}
            max={isMain ? 140 : 130}
            step={isMain ? 1 : 2}
            unit="%"
            defaultValue={Math.round(defContrast * 100)}
            onChange={(v) => onChange({ ...value, mode: 'custom', contrast: v / 100 })}
          />
          <IxSlider
            label="饱和度"
            value={Math.round((value.saturation ?? defSat) * 100)}
            min={isMain ? 80 : 50}
            max={isMain ? 160 : 180}
            step={isMain ? 2 : 5}
            unit="%"
            defaultValue={Math.round(defSat * 100)}
            onChange={(v) => onChange({ ...value, mode: 'custom', saturation: v / 100 })}
          />
          {isMain ? (
            <IxSlider
              label="亮度偏移"
              value={value.brightness ?? 0}
              min={-0.15}
              max={0.15}
              step={0.01}
              defaultValue={0}
              onChange={(v) => onChange({ ...value, mode: 'custom', brightness: v })}
            />
          ) : (
            <IxSlider
              label="亮度偏移"
              value={value.brightness ?? 0}
              min={-30}
              max={30}
              step={1}
              defaultValue={0}
              onChange={(v) => onChange({ ...value, mode: 'custom', brightness: Math.round(v) })}
            />
          )}
        </>
      )}
    </div>
  );
};
