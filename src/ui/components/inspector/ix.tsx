import './ix.css';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, MoreHorizontal, RotateCcw } from 'lucide-react';

const OPEN_STORAGE_KEY = 'vk_ix_open';
let openCache: Record<string, boolean> | null = null;

function readOpenCache(): Record<string, boolean> {
  if (openCache) return openCache;
  try {
    const raw = localStorage.getItem(OPEN_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    openCache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    openCache = {};
  }
  return openCache!;
}

function writeOpenCache(next: Record<string, boolean>) {
  openCache = next;
  try {
    localStorage.setItem(OPEN_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function useIxOpen(
  id: string,
  defaultOpen = false
): [boolean, () => void, (v: boolean) => void] {
  const [open, setOpenState] = useState<boolean>(() => {
    const cache = readOpenCache();
    return Object.prototype.hasOwnProperty.call(cache, id) ? Boolean(cache[id]) : defaultOpen;
  });

  const setOpen = useCallback(
    (v: boolean) => {
      setOpenState(v);
      const cache = readOpenCache();
      writeOpenCache({ ...cache, [id]: v });
    },
    [id]
  );

  const toggle = useCallback(() => {
    setOpenState((prev) => {
      const next = !prev;
      const cache = readOpenCache();
      writeOpenCache({ ...cache, [id]: next });
      return next;
    });
  }, [id]);

  return [open, toggle, setOpen];
}

export function useFlashNote(ms = 2500): [string, (text: string) => void] {
  const [note, setNote] = useState('');
  const timerRef = useRef<number | null>(null);

  const flash = useCallback(
    (text: string) => {
      setNote(text);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setNote('');
        timerRef.current = null;
      }, ms);
    },
    [ms]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  return [note, flash];
}

export interface IxPanelProps {
  header?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const IxPanel: React.FC<IxPanelProps> = ({ header, footer, children }) => (
  <div className="ix-panel">
    {header && <div className="ix-header">{header}</div>}
    <div className="ix-scroll">{children}</div>
    {footer && <div className="ix-footer">{footer}</div>}
  </div>
);

export interface IxMenuItem {
  key: string;
  label: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
}

export interface IxMenuProps {
  items: IxMenuItem[];
  label?: React.ReactNode;
  title?: string;
  align?: 'left' | 'right';
  up?: boolean;
}

export const IxMenu: React.FC<IxMenuProps> = ({
  items,
  label,
  title = '更多操作',
  align = 'right',
  up = false,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div className="ix-menu-wrap" ref={wrapRef}>
      <IxButton
        variant={label ? undefined : 'icon'}
        title={title}
        onClick={() => setOpen((p) => !p)}
      >
        {label ?? <MoreHorizontal size={14} />}
      </IxButton>
      {open && (
        <div
          className={`ix-menu${align === 'left' ? ' is-left' : ''}${up ? ' is-up' : ''}`}
        >
          {items.map((item) => (
            <React.Fragment key={item.key}>
              {item.separatorBefore && <div className="ix-menu-sep" />}
              <button
                type="button"
                disabled={item.disabled}
                className={`ix-menu-i${item.danger ? ' is-danger' : ''}`}
                onClick={() => {
                  if (item.disabled) return;
                  setOpen(false);
                  item.onClick();
                }}
              >
                {item.label}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};

export interface IxSectionProps {
  id: string;
  title: React.ReactNode;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  menu?: IxMenuItem[];
  children: React.ReactNode;
}

export const IxSection: React.FC<IxSectionProps> = ({
  id,
  title,
  summary,
  defaultOpen = false,
  menu,
  children,
}) => {
  const [open, toggle] = useIxOpen(`sec:${id}`, defaultOpen);
  const summaryTitle = typeof summary === 'string' ? summary : undefined;

  return (
    <div className={`ix-sec${open ? ' is-open' : ''}`}>
      <div className="ix-sec-h" onClick={toggle}>
        <span className="ix-sec-chev">
          <ChevronRight size={12} />
        </span>
        <span className="ix-sec-t">{title}</span>
        {summary !== undefined && summary !== null && (
          <span className="ix-sec-s" title={summaryTitle}>
            {summary}
          </span>
        )}
        {menu && menu.length > 0 && (
          <span className="ix-sec-m" onClick={(e) => e.stopPropagation()}>
            <IxMenu items={menu} />
          </span>
        )}
      </div>
      {open && <div className="ix-sec-b">{children}</div>}
    </div>
  );
};

export interface IxSubLabelProps {
  children: React.ReactNode;
  right?: React.ReactNode;
}

export const IxSubLabel: React.FC<IxSubLabelProps> = ({ children, right }) => (
  <div className="ix-sublabel">
    <span>{children}</span>
    {right && <span className="ix-sublabel-r">{right}</span>}
  </div>
);

export interface IxRowProps {
  label: React.ReactNode;
  title?: string;
  onReset?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}

export const IxRow: React.FC<IxRowProps> = ({
  label,
  title,
  onReset,
  disabled = false,
  children,
}) => (
  <div className={`ix-row${disabled ? ' is-disabled' : ''}`}>
    <label className="ix-row-l" title={title ?? (typeof label === 'string' ? label : undefined)}>
      {label}
    </label>
    <div className="ix-row-c">{children}</div>
    {onReset && (
      <button
        type="button"
        className="ix-row-reset"
        title="恢复默认"
        onClick={onReset}
      >
        <RotateCcw size={11} />
      </button>
    )}
  </div>
);

export interface IxSliderProps {
  label: React.ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue?: number;
  title?: string;
  disabled?: boolean;
  onChange: (val: number) => void;
}

function roundToStep(val: number, step: number): number {
  const s = String(step);
  const decimals = s.includes('.') ? s.split('.')[1].length : 0;
  return decimals > 0 ? Number(val.toFixed(decimals)) : Math.round(val);
}

export const IxSlider: React.FC<IxSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  defaultValue,
  title,
  disabled = false,
  onChange,
}) => {
  const safeVal = Number.isFinite(value) ? value : defaultValue ?? min;
  const [text, setText] = useState(() => String(roundToStep(safeVal, step)));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setText(String(roundToStep(safeVal, step)));
    }
  }, [safeVal, step]);

  const commit = () => {
    const parsed = parseFloat(text);
    if (Number.isNaN(parsed)) {
      setText(String(roundToStep(safeVal, step)));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    const rounded = roundToStep(clamped, step);
    setText(String(rounded));
    if (rounded !== safeVal) onChange(rounded);
  };

  const resetHandler =
    defaultValue !== undefined ? () => onChange(defaultValue) : undefined;

  return (
    <div
      className={`ix-row${disabled ? ' is-disabled' : ''}`}
      title={title}
    >
      <label
        className="ix-row-l"
        title={title ?? (typeof label === 'string' ? label : undefined)}
        onDoubleClick={() => {
          if (resetHandler && !disabled) resetHandler();
        }}
      >
        {label}
      </label>
      <div className="ix-row-c">
        <input
          type="range"
          className="ix-range"
          min={min}
          max={max}
          step={step}
          value={Math.max(min, Math.min(max, safeVal))}
          disabled={disabled}
          onChange={(e) => onChange(parseFloat(e.target.value))}
        />
        <input
          type="number"
          className="ix-num"
          min={min}
          max={max}
          step={step}
          value={text}
          disabled={disabled}
          onFocus={() => {
            focusedRef.current = true;
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            if (raw.trim() === '' || raw === '-' || raw.endsWith('.')) return;
            const parsed = parseFloat(raw);
            if (!Number.isFinite(parsed)) return;
            const isScrubbing =
              typeof document !== 'undefined' &&
              document.body.classList.contains('is-scrubbing-number');
            if (isScrubbing || (parsed >= min && parsed <= max)) {
              const clamped = Math.max(min, Math.min(max, parsed));
              const rounded = roundToStep(clamped, step);
              if (rounded !== safeVal) onChange(rounded);
            }
          }}
          onBlur={() => {
            focusedRef.current = false;
            commit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              focusedRef.current = false;
              commit();
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
        {unit && <span className="ix-unit">{unit}</span>}
      </div>
      {resetHandler && (
        <button
          type="button"
          className="ix-row-reset"
          title="恢复默认"
          onClick={resetHandler}
        >
          <RotateCcw size={11} />
        </button>
      )}
    </div>
  );
};

export interface IxSegmentedOption<T extends string | number> {
  value: T;
  label: React.ReactNode;
  title?: string;
  disabled?: boolean;
}

export interface IxSegmentedProps<T extends string | number> {
  value: T;
  options: ReadonlyArray<IxSegmentedOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
}

export function IxSegmented<T extends string | number>({
  value,
  options,
  onChange,
  disabled = false,
}: IxSegmentedProps<T>) {
  return (
    <div className="ix-seg">
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          disabled={disabled || opt.disabled}
          title={opt.title}
          className={`ix-seg-b${opt.value === value ? ' is-on' : ''}`}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export interface IxSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  title?: string;
}

export const IxSwitch: React.FC<IxSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  title,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    title={title}
    className={`ix-switch${checked ? ' is-on' : ''}`}
    onClick={(e) => {
      e.stopPropagation();
      if (!disabled) onChange(!checked);
    }}
  />
);

export interface IxColorProps {
  value: string;
  onChange: (val: string) => void;
  disabled?: boolean;
}

const HEX6_RE = /^#[0-9a-fA-F]{6}$/;

export const IxColor: React.FC<IxColorProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const [text, setText] = useState(value || '#000000');
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setText(value || '#000000');
  }, [value]);

  const pickerVal = HEX6_RE.test(value || '') ? value : '#000000';

  return (
    <>
      <input
        type="color"
        className="ix-color"
        value={pickerVal}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      <input
        type="text"
        className="ix-input"
        style={{ maxWidth: 92 }}
        value={text}
        disabled={disabled}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          if (HEX6_RE.test(next.trim())) onChange(next.trim());
        }}
        onBlur={() => {
          focusedRef.current = false;
          const trimmed = text.trim();
          if (HEX6_RE.test(trimmed)) {
            onChange(trimmed);
          } else {
            setText(value || '#000000');
          }
        }}
      />
    </>
  );
};

export interface IxSelectOption {
  value: string;
  label: string;
}

export interface IxSelectProps {
  value: string;
  options: ReadonlyArray<IxSelectOption>;
  onChange: (value: string) => void;
  disabled?: boolean;
  title?: string;
  style?: React.CSSProperties;
}

export const IxSelect: React.FC<IxSelectProps> = ({
  value,
  options,
  onChange,
  disabled = false,
  title,
  style,
}) => (
  <select
    className="ix-select"
    value={value}
    disabled={disabled}
    title={title}
    style={style}
    onChange={(e) => onChange(e.target.value)}
  >
    {options.map((opt) => (
      <option key={opt.value} value={opt.value}>
        {opt.label}
      </option>
    ))}
  </select>
);

export interface IxButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'danger' | 'icon' | 'active';
  block?: boolean;
}

export const IxButton: React.FC<IxButtonProps> = ({
  variant,
  block = false,
  className = '',
  ...rest
}) => {
  const variantCls = variant ? ` is-${variant}` : '';
  const blockCls = block ? ' is-block' : '';
  const extra = className ? ` ${className}` : '';
  return (
    <button
      type="button"
      className={`ix-btn${variantCls}${blockCls}${extra}`}
      {...rest}
    />
  );
};

export const IxTag: React.FC<{
  tone?: 'warn' | 'ac';
  title?: string;
  children: React.ReactNode;
}> = ({ tone, title, children }) => (
  <span className={`ix-tag${tone ? ` is-${tone}` : ''}`} title={title}>
    {children}
  </span>
);

export const IxNote: React.FC<{
  tone?: 'warn' | 'danger';
  children: React.ReactNode;
}> = ({ tone, children }) => (
  <div className={`ix-note${tone ? ` is-${tone}` : ''}`}>{children}</div>
);

export const IxEmpty: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => <div className="ix-empty">{children}</div>;

export interface IxCardProps {
  icon: React.ReactNode;
  title: React.ReactNode;
  tag?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}

export const IxCard: React.FC<IxCardProps> = ({
  icon,
  title,
  tag,
  subtitle,
  actions,
  children,
}) => (
  <div className="ix-card">
    <div className="ix-card-h">
      <div className="ix-card-icon">{icon}</div>
      <div className="ix-card-main">
        <div className="ix-card-t">
          <span>{title}</span>
          {tag}
        </div>
        {subtitle !== undefined && subtitle !== null && (
          <div
            className="ix-card-s"
            title={typeof subtitle === 'string' ? subtitle : undefined}
          >
            {subtitle}
          </div>
        )}
      </div>
      {actions && <div className="ix-card-a">{actions}</div>}
    </div>
    {children}
  </div>
);

export interface IxDisclosureProps {
  id: string;
  title: React.ReactNode;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

export const IxDisclosure: React.FC<IxDisclosureProps> = ({
  id,
  title,
  summary,
  defaultOpen = false,
  children,
}) => {
  const [open, toggle] = useIxOpen(`disc:${id}`, defaultOpen);
  return (
    <div className={`ix-disc${open ? ' is-open' : ''}`}>
      <div className="ix-disc-h" onClick={toggle}>
        <span className="ix-disc-chev">
          <ChevronRight size={11} />
        </span>
        <span className="ix-disc-t">{title}</span>
        {summary !== undefined && summary !== null && (
          <span
            className="ix-disc-s"
            title={typeof summary === 'string' ? summary : undefined}
          >
            {summary}
          </span>
        )}
      </div>
      {open && <div className="ix-disc-b">{children}</div>}
    </div>
  );
};
