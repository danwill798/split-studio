import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * 顶栏通用小组件：样式表 + 下拉菜单（Portal 渲染，避免被顶栏裁切；自动夹紧在视口内）
 * 色彩语义：蓝 = 主操作/选中；琥珀 = 警告；红 = 破坏性；其余一律中性灰。
 */
export const TOPBAR_CSS = `
button.tb-btn {
  height: 28px; padding: 0 10px; border-radius: 6px;
  background: #151530; border: 1px solid #2a2a4a; color: #cbd5e1;
  font-size: 11.5px; font-weight: 600; gap: 5px; line-height: 1;
  display: inline-flex; align-items: center; justify-content: center;
  white-space: nowrap; flex-shrink: 0; box-sizing: border-box; box-shadow: none;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
button.tb-btn:hover:not(:disabled), button.tb-btn[data-open="true"] {
  background: #1d1d3d; border-color: #3a3a60; color: #f1f5f9; transform: none;
}
button.tb-btn:active { transform: none; }
button.tb-btn:disabled { opacity: 0.4; cursor: default; }
button.tb-btn.tb-icon { width: 28px; padding: 0; }
button.tb-btn.tb-primary {
  height: 30px; padding: 0 14px; background: #2563eb; border-color: #3b82f6;
  color: #ffffff; font-size: 12px; font-weight: 700; gap: 6px;
}
button.tb-btn.tb-primary:hover:not(:disabled) { background: #3b82f6; border-color: #60a5fa; color: #ffffff; }
button.tb-btn.tb-warn { background: transparent; border-color: rgba(245, 158, 11, 0.6); color: #fbbf24; }
button.tb-btn.tb-warn:hover:not(:disabled) { background: rgba(245, 158, 11, 0.1); border-color: #f59e0b; color: #fcd34d; }
button.tb-btn.tb-core-table {
  height: 29px; padding: 0 11px;
  background: linear-gradient(135deg, rgba(250, 204, 21, 0.16), rgba(245, 158, 11, 0.1));
  border-color: rgba(250, 204, 21, 0.55); color: #fde047; font-weight: 700;
}
button.tb-btn.tb-core-table:hover:not(:disabled) {
  background: linear-gradient(135deg, rgba(250, 204, 21, 0.24), rgba(245, 158, 11, 0.18));
  border-color: #facc15; color: #fef08a;
}
button.tb-btn.tb-core-remix {
  height: 29px; padding: 0 11px;
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.2), rgba(99, 102, 241, 0.14));
  border-color: rgba(168, 85, 247, 0.58); color: #e9d5ff; font-weight: 700;
}
button.tb-btn.tb-core-remix:hover:not(:disabled) {
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.3), rgba(99, 102, 241, 0.22));
  border-color: #c084fc; color: #f5f3ff;
}
button.tb-btn.tb-toggled { color: #93c5fd; }
.tb-seg {
  display: inline-flex; align-items: center; padding: 2px; gap: 2px;
  background: #151530; border: 1px solid #2a2a4a; border-radius: 7px;
}
.tb-seg button {
  height: 24px; padding: 0 12px; border-radius: 5px; border: none; background: transparent;
  color: #94a3b8; font-size: 11.5px; font-weight: 600; gap: 4px; box-shadow: none;
}
.tb-seg button:hover { color: #e2e8f0; background: rgba(255, 255, 255, 0.05); transform: none; }
.tb-seg button[aria-pressed="true"], .tb-seg button[aria-pressed="true"]:hover { background: #2563eb; color: #ffffff; }
button.tb-btn:focus-visible, .tb-seg button:focus-visible, button.tb-item:focus-visible {
  outline: 2px solid #60a5fa; outline-offset: 1px;
}
.tb-menu {
  position: fixed; z-index: 10000; background: #12122a; border: 1px solid #2a2a4a;
  border-radius: 8px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55); padding: 4px;
  overflow-y: auto; box-sizing: border-box; color: #cbd5e1; user-select: none;
}
button.tb-item {
  width: 100%; height: 30px; padding: 0 10px; gap: 8px; justify-content: flex-start;
  border: none; border-radius: 5px; background: transparent; color: #cbd5e1;
  font-size: 12px; font-weight: 500; text-align: left; box-shadow: none;
}
button.tb-item:hover:not(:disabled), button.tb-item:focus-visible { background: #1f1f42; color: #f8fafc; transform: none; }
button.tb-item:disabled { opacity: 0.45; cursor: default; }
button.tb-item.tb-item-warn { color: #fbbf24; }
.tb-item-icon { width: 16px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; color: #94a3b8; }
.tb-item-hint { margin-left: auto; padding-left: 18px; color: #64748b; font-size: 11px; font-weight: 500; }
.tb-item-check { width: 12px; color: #60a5fa; font-size: 11px; flex-shrink: 0; }
.tb-label { padding: 6px 10px 4px; font-size: 10.5px; color: #64748b; font-weight: 600; letter-spacing: 0.3px; }
.tb-divider { height: 1px; background: #2a2a4a; margin: 4px 2px; }
`;

interface MenuCtxValue {
  close: () => void;
}
const MenuCtx = createContext<MenuCtxValue>({ close: () => {} });

export interface DropdownProps {
  /** 菜单相对触发器的对齐方式 */
  align?: 'left' | 'right';
  minWidth?: number;
  ariaLabel?: string;
  /** 渲染触发按钮：务必把 toggle 绑定到 onClick，并把 open 写到 aria-expanded / data-open */
  trigger: (p: { open: boolean; toggle: (e?: React.MouseEvent) => void }) => React.ReactNode;
  children: React.ReactNode;
}

const MARGIN = 8;

export const Dropdown: React.FC<DropdownProps> = ({ align = 'left', minWidth = 200, ariaLabel, trigger, children }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusFirstRef = useRef(false);

  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback((e?: React.MouseEvent) => {
    // 键盘触发的 click 事件 detail === 0：打开后把焦点移到第一个菜单项
    focusFirstRef.current = !!e && e.detail === 0;
    setOpen((o) => !o);
  }, []);

  const place = useCallback(() => {
    const a = anchorRef.current;
    const m = menuRef.current;
    if (!a || !m) return;
    const r = a.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = m.offsetWidth;
    let left = align === 'right' ? r.right - w : r.left;
    left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));
    const top = Math.min(r.bottom + 6, vh - 120);
    const maxHeight = Math.max(120, vh - top - MARGIN);
    setPos((p) => (p && p.top === top && p.left === left && p.maxHeight === maxHeight ? p : { top, left, maxHeight }));
  }, [align]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
  }, [open, place]);

  useEffect(() => {
    if (!open || !pos || !focusFirstRef.current) return;
    focusFirstRef.current = false;
    menuRef.current?.querySelector<HTMLButtonElement>('button[data-tb-item]:not(:disabled)')?.focus();
  }, [open, pos]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (anchorRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      anchorRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    };
    const onResize = () => place();
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', close);
    const ro = typeof ResizeObserver !== 'undefined' && menuRef.current ? new ResizeObserver(onResize) : null;
    if (ro && menuRef.current) ro.observe(menuRef.current);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', close);
      ro?.disconnect();
    };
  }, [open, place, close]);

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button[data-tb-item]:not(:disabled)') ?? []
    );
    if (items.length === 0) return;
    e.preventDefault();
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = 0;
    if (e.key === 'ArrowDown') next = idx < 0 ? 0 : (idx + 1) % items.length;
    else if (e.key === 'ArrowUp') next = idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length;
    else if (e.key === 'End') next = items.length - 1;
    items[next].focus();
  };

  return (
    <span ref={anchorRef} style={{ display: 'inline-flex', flexShrink: 0 }}>
      {trigger({ open, toggle })}
      {open &&
        createPortal(
          <MenuCtx.Provider value={{ close }}>
            <div
              ref={menuRef}
              role="menu"
              aria-label={ariaLabel}
              className="tb-menu"
              onKeyDown={onMenuKeyDown}
              style={{
                minWidth,
                top: pos?.top ?? 0,
                left: pos?.left ?? 0,
                maxHeight: pos?.maxHeight,
                visibility: pos ? 'visible' : 'hidden',
              }}
            >
              {children}
            </div>
          </MenuCtx.Provider>,
          document.body
        )}
    </span>
  );
};

export interface MenuItemProps {
  icon?: React.ReactNode;
  label: React.ReactNode;
  hint?: React.ReactNode;
  title?: string;
  disabled?: boolean;
  /** 传入布尔值时在左侧显示勾选位 */
  checked?: boolean;
  /** 选择后保持菜单打开（如连续调整的开关项） */
  keepOpen?: boolean;
  tone?: 'default' | 'warning';
  onSelect: () => void;
}

export const MenuItem: React.FC<MenuItemProps> = ({ icon, label, hint, title, disabled, checked, keepOpen, tone, onSelect }) => {
  const { close } = useContext(MenuCtx);
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={checked === undefined ? undefined : checked}
      data-tb-item=""
      className={`tb-item${tone === 'warning' ? ' tb-item-warn' : ''}`}
      disabled={disabled}
      title={title}
      onClick={() => {
        if (!keepOpen) close();
        onSelect();
      }}
    >
      {checked !== undefined && <span className="tb-item-check">{checked ? '✓' : ''}</span>}
      {icon !== undefined && <span className="tb-item-icon">{icon}</span>}
      <span>{label}</span>
      {hint !== undefined && <span className="tb-item-hint">{hint}</span>}
    </button>
  );
};

export const MenuLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="tb-label" role="presentation">
    {children}
  </div>
);

export const MenuDivider: React.FC = () => <div className="tb-divider" role="separator" />;

/** 监听元素宽度（ResizeObserver，不可用时退化为 window resize） */
export function useElementWidth<T extends HTMLElement>(fallback: number): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      setWidth((prev) => (prev === w ? prev : w));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}
