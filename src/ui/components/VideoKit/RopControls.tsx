import React from 'react';
import {
  IxColor,
  IxRow,
  IxSection,
  IxSelect,
  IxSlider,
  IxSwitch,
} from '../inspector/ix.js';

interface RopGroupProps {
  id?: string;
  title: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  actionRight?: React.ReactNode;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  isOpen?: boolean;
  onToggle?: () => void;
  accentColor?: string;
  nested?: boolean;
  children: React.ReactNode;
}

export const RopGroup: React.FC<RopGroupProps> = ({
  id,
  title,
  badge,
  defaultCollapsed = false,
  isOpen,
  children,
}) => {
  const secId = id || `rop-${title}`;
  return (
    <IxSection
      id={secId}
      title={title}
      summary={badge}
      defaultOpen={isOpen !== undefined ? isOpen : !defaultCollapsed}
    >
      {children}
    </IxSection>
  );
};

interface RopSliderComboProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  title?: string;
  disabled?: boolean;
  onChange: (val: number) => void;
  onReset?: () => void;
}

export const RopSliderCombo: React.FC<RopSliderComboProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  unit,
  title,
  disabled = false,
  onChange,
}) => (
  <IxSlider
    label={label}
    value={value}
    min={min}
    max={max}
    step={step}
    defaultValue={defaultValue}
    unit={unit}
    title={title}
    disabled={disabled}
    onChange={onChange}
  />
);

interface RopColorComboProps {
  label: string;
  value: string;
  defaultValue?: string;
  disabled?: boolean;
  onChange: (hex: string) => void;
}

export const RopColorCombo: React.FC<RopColorComboProps> = ({
  label,
  value,
  defaultValue = '#ffffff',
  disabled = false,
  onChange,
}) => (
  <IxRow
    label={label}
    disabled={disabled}
    onReset={defaultValue ? () => onChange(defaultValue) : undefined}
  >
    <IxColor
      value={value || defaultValue}
      disabled={disabled}
      onChange={onChange}
    />
  </IxRow>
);

interface RopSelectProps {
  label: string;
  value: string | number;
  options: Array<{ label: string; value: string | number }>;
  disabled?: boolean;
  onChange: (val: string) => void;
}

export const RopSelect: React.FC<RopSelectProps> = ({
  label,
  value,
  options,
  disabled = false,
  onChange,
}) => (
  <IxRow label={label} disabled={disabled}>
    <IxSelect
      value={String(value)}
      disabled={disabled}
      options={options.map((opt) => ({ value: String(opt.value), label: opt.label }))}
      onChange={onChange}
    />
  </IxRow>
);

interface RopCheckboxProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  hint?: string;
  onChange: (checked: boolean) => void;
}

export const RopCheckbox: React.FC<RopCheckboxProps> = ({
  label,
  checked,
  disabled = false,
  hint,
  onChange,
}) => (
  <IxRow label={label} title={hint} disabled={disabled}>
    <IxSwitch
      checked={checked}
      disabled={disabled}
      title={hint}
      onChange={onChange}
    />
    {hint && <span className="ix-note">{hint}</span>}
  </IxRow>
);
