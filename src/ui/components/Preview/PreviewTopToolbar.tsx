import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Check,
  Ellipsis,
  Eye,
  EyeOff,
  Frame,
  Globe,
  Grid,
  LayoutGrid,
  Lock,
  Pin,
  RefreshCw,
  Scissors,
  Shuffle,
  Smartphone,
  Unlock,
} from 'lucide-react';
import { GridNode, RenderSpec, Row } from '../../../shared/types.js';
import { flipGridTreeH, flipGridTreeV } from '../../../shared/layout.js';
import { SafeZoneMode, SAFE_ZONE_LABELS, nextSafeZoneMode } from './SafeZoneOverlay.js';

export interface PreviewTopToolbarProps {
  previewW: number;
  spec: RenderSpec;
  activeRow: Row;
  isSingle?: boolean;
  isGrid: boolean;
  isPip: boolean;
  isDuet: boolean;
  isSplit3: boolean;
  isCurrentlySwapped: boolean;
  isRowCustomGrid: boolean;
  effectiveGridTree: GridNode;
  previewLocked: boolean;
  layerClampToCanvas: boolean;
  showGuides: boolean;
  showLayers: boolean;
  safeZone?: SafeZoneMode;
  onCycleSafeZone?: () => void;
  onToggleCanvasRatio?: () => void;
  onConvertCurrentToGrid: () => void;
  onQuickShuffleSubVideos: () => void;
  onUpdateEffectiveGridTree: (next: GridNode, mirror?: 'h' | 'v') => void;
  onToggleRowCustomGrid: () => void;
  onSwapPositions: (e?: React.MouseEvent) => void;
  onSwapSplit3LeftRight: (e?: React.MouseEvent) => void;
  onTogglePreviewLock: () => void;
  onToggleLayerClamp: () => void;
  onToggleShowGuides: () => void;
  onToggleShowLayers: () => void;
}

/* ------------------------------------------------------------------ */
/* 统一中性色主题：仅「开启中」的开关使用蓝色                              */
/* ------------------------------------------------------------------ */
const C = {
  bg: '#151530',
  border: '#2a2a4a',
  text: '#cbd5e1',
  muted: '#64748b',
  onBorder: '#38bdf8',
  onBg: 'rgba(56, 189, 248, 0.18)',
  onText: '#7dd3fc',
};

/** 组与组之间：gap + 1px 分隔线 + gap */
const GROUP_GAP = 8;
const SEP_W = GROUP_GAP * 2 + 1;

const SCOPED_CSS = `
.pvtb-btn:hover:not(:disabled) { background: #1d1d3d !important; border-color: #3b3b63 !important; color: #e2e8f0 !important; }
.pvtb-btn.is-on:hover:not(:disabled) { background: rgba(56, 189, 248, 0.26) !important; border-color: #38bdf8 !important; color: #bae6fd !important; }
.pvtb-btn.is-static, .pvtb-btn.is-static:hover { transform: none !important; }
.pvtb-btn:focus-visible, .pvtb-menu-item:focus-visible { outline: 2px solid #38bdf8; outline-offset: 1px; }
.pvtb-menu-item:hover:not(:disabled) { background: rgba(255, 255, 255, 0.06) !important; transform: none !important; }
`;

interface ToolItem {
  key: string;
  icon: React.ReactNode;
  /** 工具栏上的短文字（编辑组）/ 下拉菜单中的名称 */
  label: string;
  /** 下拉菜单中的名称（缺省用 label） */
  menuLabel?: string;
  title: string;
  shortcut?: string;
  /** 是否为开关（开启中显示蓝色；菜单内点击后不关闭菜单） */
  toggle?: boolean;
  active?: boolean;
  /** 图标按钮右侧附加的小字（如安全区 Reels / TT） */
  extra?: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

const btnStyle = (opts: { active?: boolean; iconOnly?: boolean; dim?: boolean }): React.CSSProperties => ({
  height: 22,
  minWidth: 22,
  padding: opts.iconOnly ? 0 : '0 6px',
  borderRadius: 5,
  border: `1px solid ${opts.active ? C.onBorder : C.border}`,
  background: opts.active ? C.onBg : C.bg,
  color: opts.active ? C.onText : C.text,
  fontSize: 11,
  fontWeight: 600,
  lineHeight: 1,
  cursor: opts.dim ? 'default' : 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 3,
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

const ToolGroup: React.FC<{
  caption: string;
  children: React.ReactNode;
  groupRef?: React.Ref<HTMLDivElement>;
}> = ({ caption, children, groupRef }) => (
  <div
    ref={groupRef}
    role="group"
    aria-label={caption.trim() || undefined}
    style={{
      display: 'inline-flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 2,
      flexShrink: 0,
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>{children}</div>
    <span
      style={{
        fontSize: 11,
        lineHeight: '12px',
        color: C.muted,
        userSelect: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      {caption}
    </span>
  </div>
);

const Divider: React.FC = () => (
  <div aria-hidden style={{ width: 1, alignSelf: 'stretch', background: C.border, flexShrink: 0 }} />
);

const withShortcut = (title: string, key?: string) =>
  key && !title.includes(`快捷键 ${key}`) ? `${title}（快捷键 ${key}）` : title;

/** 折叠级别：0 全展开；1 视图仅外留参考线与图层、其余进「⋯」；2 再收起编辑组文字；3 全部视图进「更多」；4 编辑组也进「更多」 */
type Level = 0 | 1 | 2 | 3 | 4;

export const PreviewTopToolbar: React.FC<PreviewTopToolbarProps> = ({
  previewW,
  spec,
  isSingle,
  isGrid,
  isPip,
  isDuet,
  isSplit3,
  isCurrentlySwapped,
  isRowCustomGrid,
  effectiveGridTree,
  previewLocked,
  layerClampToCanvas,
  showGuides,
  showLayers,
  safeZone = 'off',
  onCycleSafeZone,
  onToggleCanvasRatio,
  onConvertCurrentToGrid,
  onQuickShuffleSubVideos,
  onUpdateEffectiveGridTree,
  onToggleRowCustomGrid,
  onSwapPositions,
  onSwapSplit3LeftRight,
  onTogglePreviewLock,
  onToggleLayerClamp,
  onToggleShowGuides,
  onToggleShowLayers,
}) => {
  /* ---------------------------- 布局组 ---------------------------- */
  const layoutName = isSingle
    ? '单屏'
    : isGrid
    ? `${spec.gridCells?.length || 5}格`
    : isPip
    ? '小窗'
    : isDuet
    ? '对播'
    : isSplit3
    ? '三屏'
    : '双屏';
  const layoutTitle = isGrid
    ? `当前排版：自由切割多格 (${spec.gridCells?.length || 5}格) — 可自由拖动裁切线或对任意格横/竖切割`
    : `当前排版：${
        isSingle
          ? '极简单屏纯享 (不分屏)'
          : isPip
          ? '悬浮小窗'
          : isDuet
          ? '左右对播'
          : isSplit3
          ? 'T型三分屏 (1主+2副)'
          : '上下双分屏'
      }\n点击可一键转为「✂️ 自由多格」模式（解锁自由裁切线与多格拆分）`;

  const ratio = (() => {
    const w = spec?.width || 1080;
    const h = spec?.height || 1920;
    const cur = w === h ? '1:1' : w > h ? '16:9' : Math.abs(w / h - 0.8) < 0.02 ? '4:5' : '9:16';
    const next = cur === '9:16' ? '4:5' : cur === '4:5' ? '1:1' : '9:16';
    return {
      cur,
      title: `当前画幅 ${cur}（${w}×${h}）— 点击切换为 ${next}（快捷键 R）\n快捷循环：9:16 竖屏 → 4:5 信息流 → 1:1 方形`,
    };
  })();

  const renderLayoutGroup = (measure: boolean) => (
    <>
      <button
        type="button"
        className={`pvtb-btn${isGrid ? ' is-static' : ''}`}
        tabIndex={measure ? -1 : undefined}
        onClick={
          measure
            ? undefined
            : () => {
                if (!isGrid) onConvertCurrentToGrid();
              }
        }
        style={btnStyle({ dim: isGrid })}
        title={measure ? undefined : layoutTitle}
      >
        <LayoutGrid size={11} />
        <span>{layoutName}</span>
        {!isGrid && <Scissors size={9} style={{ opacity: 0.55, marginLeft: 1 }} />}
      </button>
      {onToggleCanvasRatio && (
        <button
          type="button"
          className="pvtb-btn"
          tabIndex={measure ? -1 : undefined}
          onClick={measure ? undefined : onToggleCanvasRatio}
          style={btnStyle({})}
          title={measure ? undefined : ratio.title}
        >
          <span>{ratio.cur}</span>
          <RefreshCw size={9} style={{ opacity: 0.55 }} />
        </button>
      )}
    </>
  );

  /* ---------------------------- 编辑组 ---------------------------- */
  const editItems: ToolItem[] = [];
  if (!isSingle) {
    editItems.push({
      key: 'shuffle',
      icon: <Shuffle size={11} />,
      label: '换副',
      menuLabel: '随机换副视频',
      shortcut: 'S',
      title: '一键随机换一遍本任务的所有副视频（自动保持同行各格不重复，快捷键 S）',
      onClick: () => onQuickShuffleSubVideos(),
    });
  }
  if (isGrid) {
    editItems.push(
      {
        key: 'flipH',
        icon: <ArrowLeftRight size={11} />,
        label: '镜像',
        menuLabel: '左右镜像多格',
        title: '左右镜像翻转多格排版（右上主讲 ↔ 左上主讲、右下主讲 ↔ 左下主讲）',
        onClick: () => onUpdateEffectiveGridTree(flipGridTreeH(effectiveGridTree), 'h'),
      },
      {
        key: 'flipV',
        icon: <ArrowUpDown size={11} />,
        label: '翻转',
        menuLabel: '上下翻转多格',
        title: '上下翻转多格排版（右上主讲 ↔ 右下主讲、左上主讲 ↔ 左下主讲）',
        onClick: () => onUpdateEffectiveGridTree(flipGridTreeV(effectiveGridTree), 'v'),
      },
      {
        key: 'rowGrid',
        icon: isRowCustomGrid ? <Pin size={11} /> : <Globe size={11} />,
        label: isRowCustomGrid ? '独立' : '默认',
        menuLabel: isRowCustomGrid ? '本任务独立切割' : '使用标签页默认切割',
        toggle: true,
        active: isRowCustomGrid,
        title: isRowCustomGrid
          ? '📌 本任务的多格切割已单独修改（只影响本任务）\n点击：恢复为标签页默认切割'
          : '🌐 本任务使用标签页默认切割\n拖动分界线或拆分格子时会自动变为本任务独立，不影响其他任务',
        onClick: () => onToggleRowCustomGrid(),
      }
    );
  } else if (!isSingle) {
    editItems.push({
      key: 'swap',
      icon: isDuet ? <ArrowLeftRight size={11} /> : <ArrowUpDown size={11} />,
      label: '互换',
      menuLabel: isPip ? '互换背景与小窗' : isDuet ? '左右互换主副' : '上下互换主副',
      shortcut: 'W',
      toggle: true,
      active: isCurrentlySwapped,
      title:
        (isPip
          ? '互换全屏背景与悬浮小窗视频位置（快捷键 W）'
          : isDuet
          ? '左右互换视频位置（含前置/后置与取景，快捷键 W）'
          : '上下互换主副视频位置（含前置/后置与取景，快捷键 W）') +
        (isCurrentlySwapped ? '\n当前：已互换' : ''),
      onClick: (e) => onSwapPositions(e),
    });
  }
  if (isSplit3) {
    editItems.push({
      key: 'swapSplit3',
      icon: <ArrowLeftRight size={11} />,
      label: '左右',
      menuLabel: '副屏左右互换',
      title: '左右互换三分屏的左副屏与右副屏视频',
      onClick: (e) => onSwapSplit3LeftRight(e),
    });
  }

  /* ---------------------------- 视图组 ---------------------------- */
  // 高频开关常驻外放：参考线与控制器、文字/贴纸图层
  const pinnedViewItems: ToolItem[] = [
    {
      key: 'guides',
      icon: <Grid size={12} />,
      label: '参考线与控制器',
      shortcut: 'H',
      toggle: true,
      active: showGuides,
      title: showGuides
        ? '参考线与控制器：显示中（点击切换纯净画面，快捷键 H）'
        : '纯净画面：已隐藏参考线与控制器（点击恢复显示，快捷键 H）',
      onClick: () => onToggleShowGuides(),
    },
    {
      key: 'layers',
      icon: showLayers ? <Eye size={12} /> : <EyeOff size={12} />,
      label: '文字/贴纸图层',
      toggle: true,
      active: showLayers,
      title: showLayers
        ? '文字/贴纸图层：显示中（点击一键隐藏所有图层）'
        : '文字/贴纸图层：已隐藏（点击恢复显示所有图层）',
      onClick: () => onToggleShowLayers(),
    },
    {
      key: 'lock',
      icon: previewLocked ? <Lock size={12} /> : <Unlock size={12} />,
      label: '锁定任务',
      shortcut: 'L',
      toggle: true,
      active: previewLocked,
      title: previewLocked
        ? '当前任务已锁死：画布编辑、批量混排、图层批量与同类应用均不可修改（点击解锁，快捷键 L）'
        : '点击锁死当前任务：锁定后批量混排、图层批量、同类应用均会自动跳过本条（快捷键 L）',
      onClick: () => onTogglePreviewLock(),
    },
  ];
  const secondaryViewItems: ToolItem[] = [
    {
      key: 'clamp',
      icon: <Frame size={12} />,
      label: '边界限制',
      shortcut: 'B',
      toggle: true,
      active: layerClampToCanvas,
      title: layerClampToCanvas
        ? '边界限制：开启 — 图层拖动/缩放不会超出画面（点击允许超出边界，快捷键 B）\n\n缩放快捷键：Shift = 等比缩放 · Alt = 以中心缩放 · 移动时 Shift = 锁定水平/垂直'
        : '边界限制：关闭 — 图层可自由拖出画面（点击限制在画面内，快捷键 B）\n\n缩放快捷键：Shift = 等比缩放 · Alt = 以中心缩放 · 移动时 Shift = 锁定水平/垂直',
      onClick: () => onToggleLayerClamp(),
    },
  ];
  if (onCycleSafeZone) {
    secondaryViewItems.push({
      key: 'safeZone',
      icon: <Smartphone size={12} />,
      label: '平台安全区',
      menuLabel: `平台安全区 · ${SAFE_ZONE_LABELS[safeZone]}`,
      toggle: true,
      active: safeZone !== 'off',
      extra: safeZone !== 'off' ? (safeZone === 'reels' ? 'Reels' : 'TT') : undefined,
      title: `平台安全区参考：${SAFE_ZONE_LABELS[safeZone]}（点击切换为 ${
        SAFE_ZONE_LABELS[nextSafeZoneMode(safeZone)]
      }）\n循环：关闭 → FB/Reels → TikTok → 关闭\n红色斜纹区域会被平台按钮/文案遮挡，仅预览显示，不会导出`,
      onClick: () => onCycleSafeZone(),
    });
  }
  const viewItems: ToolItem[] = [...pinnedViewItems, ...secondaryViewItems];

  const renderItemButton = (item: ToolItem, showLabel: boolean, measure: boolean) => {
    const iconOnly = !showLabel && !item.extra;
    return (
      <button
        key={item.key}
        type="button"
        className={`pvtb-btn${item.active ? ' is-on' : ''}`}
        tabIndex={measure ? -1 : undefined}
        aria-pressed={!measure && item.toggle ? Boolean(item.active) : undefined}
        aria-label={measure ? undefined : item.menuLabel || item.label}
        onClick={measure ? undefined : item.onClick}
        style={btnStyle({ active: item.active, iconOnly })}
        title={measure ? undefined : withShortcut(item.title, item.shortcut)}
      >
        {item.icon}
        {showLabel && <span>{item.label}</span>}
        {!showLabel && item.extra && <span style={{ fontSize: 10 }}>{item.extra}</span>}
      </button>
    );
  };

  /* ------------------------- 响应式折叠测量 ------------------------- */
  const rootRef = useRef<HTMLDivElement>(null);
  const mLayoutRef = useRef<HTMLDivElement>(null);
  const mEditFullRef = useRef<HTMLDivElement>(null);
  const mEditIconRef = useRef<HTMLDivElement>(null);
  const mViewRef = useRef<HTMLDivElement>(null);
  const mViewPinnedRef = useRef<HTMLDivElement>(null);
  const mMoreRef = useRef<HTMLDivElement>(null);
  const [containerW, setContainerW] = useState<number>(previewW);
  const [widths, setWidths] = useState({ layout: 0, editFull: 0, editIcon: 0, view: 0, viewPinned: 0, more: 0 });

  useLayoutEffect(() => {
    const next = {
      layout: mLayoutRef.current?.offsetWidth || 0,
      editFull: mEditFullRef.current?.offsetWidth || 0,
      editIcon: mEditIconRef.current?.offsetWidth || 0,
      view: mViewRef.current?.offsetWidth || 0,
      viewPinned: mViewPinnedRef.current?.offsetWidth || 0,
      more: mMoreRef.current?.offsetWidth || 0,
    };
    setWidths((prev) =>
      prev.layout === next.layout &&
      prev.editFull === next.editFull &&
      prev.editIcon === next.editIcon &&
      prev.view === next.view &&
      prev.viewPinned === next.viewPinned &&
      prev.more === next.more
        ? prev
        : next
    );
  }, [previewW, isSingle, isGrid, isPip, isDuet, isSplit3, isCurrentlySwapped, isRowCustomGrid, previewLocked, layerClampToCanvas, showGuides, showLayers, safeZone]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    setContainerW(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number') setContainerW((prev) => (Math.abs(prev - w) < 0.5 ? prev : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hasEdit = editItems.length > 0;
  const total = (parts: number[]) => {
    const present = parts.filter((p) => p > 0);
    return present.reduce((a, b) => a + b, 0) + Math.max(0, present.length - 1) * SEP_W;
  };
  const level: Level = (() => {
    if (!widths.layout) return 0; // 尚未测量
    const avail = containerW - 1;
    const e = hasEdit ? widths.editFull : 0;
    const ei = hasEdit ? widths.editIcon : 0;
    if (total([widths.layout, e, widths.view]) <= avail) return 0;
    if (total([widths.layout, e, widths.viewPinned]) <= avail) return 1;
    if (hasEdit && total([widths.layout, ei, widths.viewPinned]) <= avail) return 2;
    if (hasEdit && total([widths.layout, ei, widths.more]) <= avail) return 3;
    return hasEdit ? 4 : 3;
  })();

  const viewMode: 'full' | 'pinned' | 'menu' = level === 0 ? 'full' : level <= 2 ? 'pinned' : 'menu';
  const editMode: 'full' | 'icon' | 'menu' = level <= 1 ? 'full' : level <= 3 ? 'icon' : 'menu';
  const menuEditItems = hasEdit && editMode === 'menu' ? editItems : [];
  const menuViewItems = viewMode === 'full' ? [] : viewMode === 'pinned' ? secondaryViewItems : viewItems;
  const hasMenu = menuEditItems.length + menuViewItems.length > 0;

  /* ---------------------------- 更多菜单 ---------------------------- */
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number; maxH: number } | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const openMenu = () => {
    const r = moreBtnRef.current?.getBoundingClientRect();
    if (!r) return;
    setMenuPos({
      top: Math.round(r.bottom + 4),
      right: Math.max(4, Math.round(window.innerWidth - r.right)),
      maxH: Math.max(160, Math.round(window.innerHeight - r.bottom - 12)),
    });
    setMenuOpen(true);
  };

  useEffect(() => {
    if (!hasMenu && menuOpen) setMenuOpen(false);
  }, [hasMenu, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const inside = (t: EventTarget | null) =>
      t instanceof Node &&
      (Boolean(menuRef.current?.contains(t)) || Boolean(moreBtnRef.current?.contains(t)));
    const onPointerDown = (e: PointerEvent) => {
      if (!inside(e.target)) closeMenu();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMenu();
        moreBtnRef.current?.focus();
      }
    };
    const onScroll = (e: Event) => {
      if (!inside(e.target)) closeMenu();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('blur', closeMenu);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', closeMenu);
      window.removeEventListener('blur', closeMenu);
    };
  }, [menuOpen, closeMenu]);

  const renderMenuItem = (item: ToolItem) => (
    <button
      key={item.key}
      type="button"
      role={item.toggle ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={item.toggle ? Boolean(item.active) : undefined}
      className="pvtb-menu-item"
      title={withShortcut(item.title, item.shortcut)}
      onClick={(e) => {
        item.onClick(e);
        if (!item.toggle) closeMenu();
      }}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '6px 10px',
        border: 'none',
        borderRadius: 5,
        background: item.active ? 'rgba(56, 189, 248, 0.12)' : 'transparent',
        color: item.active ? C.onText : C.text,
        fontSize: 12,
        fontWeight: 600,
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
        <span style={{ display: 'inline-flex', width: 14, justifyContent: 'center' }}>{item.icon}</span>
        <span>{item.menuLabel || item.label}</span>
      </span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {item.shortcut && (
          <kbd
            style={{
              fontFamily: 'inherit',
              fontSize: 11,
              lineHeight: '14px',
              padding: '0 4px',
              borderRadius: 3,
              border: `1px solid ${C.border}`,
              color: C.muted,
            }}
          >
            {item.shortcut}
          </kbd>
        )}
        <span style={{ display: 'inline-flex', width: 12 }}>
          {item.toggle && item.active && <Check size={12} />}
        </span>
      </span>
    </button>
  );

  const menuSection = (caption: string, items: ToolItem[]) =>
    items.length > 0 && (
      <div key={caption} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <div style={{ fontSize: 11, color: C.muted, padding: '4px 10px 2px', userSelect: 'none' }}>
          {caption}
        </div>
        {items.map(renderMenuItem)}
      </div>
    );

  const renderMoreButton = (measure: boolean, iconOnly = false) => (
    <button
      ref={measure ? undefined : moreBtnRef}
      type="button"
      className={`pvtb-btn${!measure && menuOpen ? ' is-on' : ''}`}
      tabIndex={measure ? -1 : undefined}
      aria-haspopup={measure ? undefined : 'menu'}
      aria-expanded={measure ? undefined : menuOpen}
      aria-label={measure ? undefined : '更多视图选项'}
      onClick={measure ? undefined : () => (menuOpen ? closeMenu() : openMenu())}
      style={btnStyle({ active: !measure && menuOpen, iconOnly })}
      title={measure ? undefined : '更多视图选项（锁定画布 / 边界限制 / 平台安全区）'}
    >
      <Ellipsis size={12} />
      {!iconOnly && <span>更多</span>}
    </button>
  );

  const anyOn = menuViewItems.some((i) => i.active) || menuEditItems.some((i) => i.active);

  return (
    <div
      ref={rootRef}
      role="toolbar"
      aria-label="预览工具栏"
      style={{
        width: '100%',
        maxWidth: Math.max(previewW, 620),
        position: 'relative',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        marginBottom: 8,
        gap: GROUP_GAP,
        minWidth: 0,
      }}
    >
      <style>{SCOPED_CSS}</style>

      {/* 布局 */}
      <ToolGroup caption="布局">{renderLayoutGroup(false)}</ToolGroup>

      {/* 编辑 */}
      {hasEdit && editMode !== 'menu' && (
        <>
          <Divider />
          <ToolGroup caption="编辑">
            {editItems.map((it) => renderItemButton(it, editMode === 'full', false))}
          </ToolGroup>
        </>
      )}

      {/* 视图 */}
      {viewMode === 'full' && (
        <>
          <Divider />
          <ToolGroup caption="视图">{viewItems.map((it) => renderItemButton(it, false, false))}</ToolGroup>
        </>
      )}
      {viewMode === 'pinned' && (
        <>
          <Divider />
          <ToolGroup caption="视图">
            {pinnedViewItems.map((it) => renderItemButton(it, false, false))}
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              {renderMoreButton(false, true)}
              {anyOn && !menuOpen && (
                <span
                  aria-hidden
                  style={{
                    position: 'absolute',
                    top: -2,
                    right: -2,
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: C.onBorder,
                    pointerEvents: 'none',
                  }}
                />
              )}
            </span>
          </ToolGroup>
        </>
      )}

      {/* 更多（仅当空间极窄、连高频视图也收起时显示） */}
      {viewMode === 'menu' && hasMenu && (
        <>
          <Divider />
          <ToolGroup caption={menuEditItems.length ? '编辑 · 视图' : '视图'}>
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              {renderMoreButton(false)}
              {anyOn && !menuOpen && (
                <span
                  aria-hidden
                  style={{
                    position: 'absolute',
                    top: -2,
                    right: -2,
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: C.onBorder,
                    pointerEvents: 'none',
                  }}
                />
              )}
            </span>
          </ToolGroup>
        </>
      )}

      {/* 隐藏测量层：始终渲染所有形态，用于计算折叠级别（不可见、不可交互） */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: 0,
          height: 0,
          overflow: 'hidden',
          visibility: 'hidden',
          pointerEvents: 'none',
          display: 'flex',
        }}
      >
        <ToolGroup groupRef={mLayoutRef} caption="布局">
          {renderLayoutGroup(true)}
        </ToolGroup>
        <ToolGroup groupRef={mEditFullRef} caption="编辑">
          {editItems.map((it) => renderItemButton(it, true, true))}
        </ToolGroup>
        <ToolGroup groupRef={mEditIconRef} caption="编辑">
          {editItems.map((it) => renderItemButton(it, false, true))}
        </ToolGroup>
        <ToolGroup groupRef={mViewRef} caption="视图">
          {viewItems.map((it) => renderItemButton(it, false, true))}
        </ToolGroup>
        <ToolGroup groupRef={mViewPinnedRef} caption="视图">
          {pinnedViewItems.map((it) => renderItemButton(it, false, true))}
          {renderMoreButton(true, true)}
        </ToolGroup>
        <ToolGroup groupRef={mMoreRef} caption="编辑 · 视图">
          {renderMoreButton(true)}
        </ToolGroup>
      </div>

      {menuOpen &&
        menuPos &&
        hasMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="更多工具"
            style={{
              position: 'fixed',
              top: menuPos.top,
              right: menuPos.right,
              zIndex: 10000,
              minWidth: 200,
              maxHeight: menuPos.maxH,
              overflowY: 'auto',
              padding: 4,
              borderRadius: 8,
              border: `1px solid ${C.border}`,
              background: C.bg,
              boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {menuSection('编辑', menuEditItems)}
            {menuSection('视图', menuViewItems)}
          </div>,
          document.body
        )}
    </div>
  );
};
