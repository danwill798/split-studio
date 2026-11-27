import React, { useState, useRef, useEffect } from 'react';
import { ChevronRight, RotateCcw } from 'lucide-react';

export interface SectionProps {
  title: string;
  icon?: React.ReactNode;
  summary?: React.ReactNode;
  badge?: React.ReactNode;
  actionRight?: React.ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  isOpen?: boolean;
  onToggle?: () => void;
  nested?: boolean;
  children: React.ReactNode;
}

export const Section: React.FC<SectionProps> = ({
  title,
  icon,
  summary,
  badge,
  actionRight,
  collapsible = true,
  defaultOpen = false,
  isOpen,
  onToggle,
  nested = false,
  children,
}) => {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = isOpen !== undefined;
  const open = isControlled ? isOpen : collapsible ? internalOpen : true;

  const handleToggle = () => {
    if (onToggle) {
      onToggle();
    } else if (collapsible) {
      setInternalOpen((prev) => !prev);
    }
  };

  const summaryNode = summary ?? badge;
  const summaryTitle = typeof summaryNode === 'string' ? summaryNode : undefined;

  return (
    <div className={nested ? 'vk-sec vk-sec-nested' : 'vk-sec'}>
      <div
        className="vk-sec-header"
        style={{ cursor: collapsible || isControlled ? 'pointer' : 'default' }}
        onClick={handleToggle}
      >
        {(collapsible || isControlled) && (
          <span
            className="vk-sec-chev"
            style={{
              transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
              color: open ? '#38bdf8' : '#64748b',
            }}
          >
            <ChevronRight size={13} />
          </span>
        )}
        {icon && (
          <span
            className="vk-sec-icon"
            style={{ color: open ? '#38bdf8' : '#64748b' }}
          >
            {icon}
          </span>
        )}
        <span
          className="vk-sec-title"
          style={{ color: open ? '#f1f5f9' : '#cbd5e1' }}
        >
          {title}
        </span>
        {summaryNode !== undefined && summaryNode !== null && (
          <span className="vk-sec-summary" title={summaryTitle}>
            {summaryNode}
          </span>
        )}
        {actionRight && (
          <div
            className="vk-sec-action"
            onClick={(e) => e.stopPropagation()}
          >
            {actionRight}
          </div>
        )}
      </div>
      {open && <div className="vk-sec-body">{children}</div>}
    </div>
  );
};

export interface InfoTipProps {
  text: string;
}

export const InfoTip: React.FC<InfoTipProps> = ({ text }) => {
  const [hover, setHover] = useState(false);

  return (
    <span
      className="vk-infotip"
      title={text}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      ⓘ
      {hover && (
        <span className="vk-infotip-pop" role="tooltip">
          {text}
        </span>
      )}
    </span>
  );
};

export interface SubGroupProps {
  title?: React.ReactNode;
  info?: string;
  actionRight?: React.ReactNode;
  right?: React.ReactNode;
  divider?: boolean;
  grid?: boolean;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

export const SubGroup: React.FC<SubGroupProps> = ({
  title,
  info,
  actionRight,
  right,
  divider = false,
  grid = false,
  style,
  children,
}) => {
  const rightNode = actionRight ?? right;
  const mergedStyle: React.CSSProperties | undefined = divider
    ? { borderTop: '1px solid rgba(255, 255, 255, 0.05)', paddingTop: 8, ...style }
    : style;
  return (
    <div className="vk-subgroup" style={mergedStyle}>
      {(title || rightNode) && (
        <div className="vk-subgroup-header">
          <div className="vk-subgroup-title">
            {title && <span>{title}</span>}
            {info && <InfoTip text={info} />}
          </div>
          {rightNode && <div className="vk-subgroup-action">{rightNode}</div>}
        </div>
      )}
      {grid ? <div className="rop-grid">{children}</div> : children}
    </div>
  );
};

export interface FieldProps {
  label: React.ReactNode;
  info?: string;
  onReset?: () => void;
  resetTitle?: string;
  children: React.ReactNode;
}

export const Field: React.FC<FieldProps> = ({
  label,
  info,
  onReset,
  resetTitle = '恢复默认',
  children,
}) => {
  return (
    <div className="vk-field">
      <label className="vk-field-label">
        <span>{label}</span>
        {info && <InfoTip text={info} />}
      </label>
      <div className="vk-field-control">
        <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
          {children}
        </div>
        {onReset && (
          <button
            type="button"
            className="rop-reset-btn"
            onClick={onReset}
            title={resetTitle}
          >
            <RotateCcw size={11} />
          </button>
        )}
      </div>
    </div>
  );
};

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  title?: string;
  label?: React.ReactNode;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  title,
  label,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`vk-switch-wrap ${disabled ? 'is-disabled' : ''}`}
    >
      {label && <span className="vk-switch-label">{label}</span>}
      <span className={`vk-switch ${checked ? 'is-on' : ''}`}>
        <span className="vk-switch-thumb" />
      </span>
    </button>
  );
};

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: React.ReactNode;
  title?: string;
}

export interface SegmentedProps<T extends string | number> {
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  disabled = false,
}: SegmentedProps<T>) {
  return (
    <div className="vk-segmented" style={{ opacity: disabled ? 0.5 : 1 }}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            title={opt.title}
            className={`vk-segmented-btn ${active ? 'is-active' : ''}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface MenuItem {
  key: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  title?: string;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

export interface MenuButtonProps {
  label: React.ReactNode;
  title?: string;
  iconOnly?: boolean;
  primary?: boolean;
  align?: 'left' | 'right';
  items: MenuItem[];
  style?: React.CSSProperties;
}

export const MenuButton: React.FC<MenuButtonProps> = ({
  label,
  title,
  iconOnly = false,
  primary = false,
  align = 'right',
  items,
  style,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex', ...style }}>
      <button
        type="button"
        title={title}
        onClick={() => setOpen((prev) => !prev)}
        className={`vk-btn ${iconOnly ? 'vk-btn-icon' : ''} ${primary ? 'vk-btn-primary' : ''}`}
        style={{ width: style?.width || ( style?.flex ? '100%' : undefined ) }}
      >
        {label}
      </button>
      {open && (
        <div
          className="vk-menu"
          style={{ [align === 'right' ? 'right' : 'left']: 0 }}
        >
          {items.map((item) => (
            <React.Fragment key={item.key}>
              {item.dividerBefore && <div className="vk-menu-divider" />}
              <button
                type="button"
                disabled={item.disabled}
                title={item.title}
                onClick={() => {
                  if (item.disabled) return;
                  setOpen(false);
                  item.onClick();
                }}
                className={`vk-menu-item ${item.danger ? 'is-danger' : ''}`}
              >
                {item.icon && <span className="vk-menu-icon">{item.icon}</span>}
                <span style={{ flex: 1, textAlign: 'left' }}>{item.label}</span>
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};
