import React, { useEffect, useRef, useState } from 'react';
import { Switch } from '../panel/primitives.js';
import {
  getCenterPos,
  buildCenterXPatch,
  buildCenterYPatch,
  buildScalePatch,
  buildWidthPatch,
  buildHeightPatch,
  buildResetPositionPatch,
  buildResetSizePatch,
  buildResetAllPatch,
  isSplitAnchoredLayer,
  measureLiveTextCardHeight,
  DEFAULT_FONT_SIZE,
  CANVAS_W,
  CANVAS_H,
} from '../layer-editor/quickTransform.js';
import { buildSplitBiasPatch, detectSplitAnchorBias } from '../../../shared/layout.js';
import {
  buildGroupCenterPositionPatches,
  buildGroupSplitAlignPatches,
  getGroupBounds,
} from '../../../shared/layer-groups.js';
import type { Layer } from '../../../shared/types.js';
import {
  WA_FESTIVE_THEMES,
  WA_PILL_THEMES,
  WA_CARD_THEMES,
  WA_VARIANT_LABELS,
  getWaDefaultTextForVariant,
  getWaScalePct,
  buildWaFestiveThemePatch,
  buildWaVariantPatch,
  buildWaPillThemePatch,
  buildWaCardThemePatch,
  buildWaAbsoluteScalePatch,
  buildWaFullWidthPatch,
  resolveWaFestiveTheme,
} from '../../../shared/wa-card.js';
import { parsePhoneLines, reversePhoneLines } from '../../../shared/phone-groups.js';
import { isVideoMediaPath } from '../../../shared/media-layer.js';
import { hasInlineColorTags, stripInlineColorTags } from '../../../shared/rich-runs.js';
import {
  DEFAULT_ENTER_ANIM_DUR,
  DEFAULT_EXIT_ANIM_DUR,
  LAYER_ANIM_OPTIONS,
} from '../../../shared/layer-anim.js';
import { VIRAL_SOLID_THEMES } from '../VideoKit/inspector/TextContentInspector.js';

/* ─────────────────────────────────────────────────────────────
 * 数字输入框：支持鼠标左右拖动连续增减数值（VideoKit/AE/Blender 风格）
 * - 按住鼠标左键左右拖拽：左右横向无级增减数值
 * - Shift：×10 快速调节；Alt：×0.1 微调
 * - 单击/双击：进入直接输入模式，可自由键盘打字
 * - 鼠标滚轮 / ↑↓：精准微调
 * ───────────────────────────────────────────────────────────── */
interface NumFieldProps {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  width?: number;
  title?: string;
  accent?: string;
  disabled?: boolean;
}

const NumField: React.FC<NumFieldProps> = ({
  value,
  onChange,
  step = 1,
  min,
  max,
  width = 56,
  title,
  accent,
  disabled,
}) => {
  const ref = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const latest = useRef({ value, onChange, step, min, max, disabled });
  latest.current = { value, onChange, step, min, max, disabled };

  const clamp = (v: number, mult = 1) => {
    let n = v;
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    const effectiveStep = step * mult;
    const decimals = effectiveStep < 1 ? (String(effectiveStep).split('.')[1]?.length || 2) : 0;
    if (decimals > 0) {
      const factor = Math.pow(10, Math.min(decimals, 2));
      return Math.round(n * factor) / factor;
    }
    return Math.round(n);
  };

  // 左右横向拖拽调节数值
  const handlePointerDown = (e: React.PointerEvent<HTMLInputElement>) => {
    if (disabled || e.button !== 0) return;
    const startX = e.clientX;
    const startVal = latest.current.value ?? 0;
    let didDrag = false;

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!didDrag && Math.abs(dx) >= 3) {
        didDrag = true;
        setIsScrubbing(true);
        document.body.style.cursor = 'ew-resize';
        document.body.style.userSelect = 'none';
        window.getSelection()?.removeAllRanges();
        if (document.activeElement === ref.current) {
          ref.current?.blur();
        }
      }
      if (!didDrag) return;

      moveEvent.preventDefault();
      const mult = moveEvent.shiftKey ? 10 : moveEvent.altKey ? 0.1 : 1;
      const deltaSteps = Math.round(dx / 3);
      const rawNext = startVal + deltaSteps * (latest.current.step ?? 1) * mult;
      const nextVal = clamp(rawNext, mult);
      latest.current.onChange(nextVal);
    };

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      if (didDrag) {
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        setIsScrubbing(false);
      } else {
        // 未发生拖拽，属于普通点击：聚焦并全选文字，方便直接打字
        if (ref.current) {
          ref.current.focus();
          ref.current.select();
        }
      }
    };

    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
  };

  // 滚轮微调（需非 passive 监听才能阻止页面滚动）
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const cur = latest.current;
      if (cur.disabled) return;
      e.preventDefault();
      const dir = e.deltaY < 0 ? 1 : -1;
      const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      let n = cur.value + dir * cur.step * mult;
      if (cur.min !== undefined) n = Math.max(cur.min, n);
      if (cur.max !== undefined) n = Math.min(cur.max, n);
      cur.onChange(cur.step * mult < 1 ? Number(n.toFixed(2)) : Math.round(n));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const shown = draft ?? String(step < 1 ? Number(value.toFixed(2)) : Math.round(value));

  return (
    <input
      ref={ref}
      type="text"
      inputMode="decimal"
      value={shown}
      disabled={disabled}
      title={`${title ? title + '\n' : ''}左右拖拽鼠标调节数值；Shift ×10 快速调节，Alt 微调；双击/点击可直接输入；滚轮微调`}
      onPointerDown={handlePointerDown}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = parseFloat(e.target.value);
        if (!Number.isNaN(v)) onChange(clamp(v));
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const dir = e.key === 'ArrowUp' ? 1 : -1;
          setDraft(null);
          onChange(clamp(value + dir * step * (e.shiftKey ? 10 : 1)));
        } else if (e.key === 'Enter') {
          (e.target as HTMLInputElement).blur();
        }
      }}
      style={{
        width,
        height: 20,
        fontSize: 10.5,
        fontVariantNumeric: 'tabular-nums',
        background: isScrubbing ? 'rgba(56, 189, 248, 0.15)' : '#0a0a16',
        border: isScrubbing
          ? '1px solid #38bdf8'
          : isHovered && !disabled
          ? '1px solid rgba(56, 189, 248, 0.6)'
          : '1px solid #334155',
        boxShadow: isScrubbing ? '0 0 6px rgba(56, 189, 248, 0.35)' : undefined,
        borderRadius: 4,
        color: accent || '#fff',
        textAlign: 'center',
        padding: '0 2px',
        opacity: disabled ? 0.4 : 1,
        cursor: disabled ? 'default' : 'ew-resize',
        userSelect: isScrubbing ? 'none' : 'auto',
        transition: 'border-color 0.15s, background-color 0.15s',
      }}
    />
  );
};


/* ───────────────────────────── 小组件（紧凑版） ───────────────────────────── */
const Row: React.FC<{ label: string; children: React.ReactNode; title?: string }> = ({ label, children, title }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }} title={title}>
    <span style={{ color: '#94a3b8', fontSize: 10, width: 26, flexShrink: 0 }}>{label}</span>
    <div style={{ display: 'flex', alignItems: 'center', gap: 3, flex: 1, minWidth: 0, flexWrap: 'wrap', rowGap: 3 }}>
      {children}
    </div>
  </div>
);

const Axis: React.FC<{ k: string }> = ({ k }) => (
  <span style={{ color: '#64748b', fontSize: 9.5, width: 8, textAlign: 'center' }}>{k}</span>
);

const MiniBtn: React.FC<{
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
  active?: boolean;
  color?: string;
  style?: React.CSSProperties;
}> = ({ onClick, children, title, active, color = '#38bdf8', style }) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    style={{
      height: 20,
      minWidth: 20,
      padding: '0 5px',
      fontSize: 10,
      borderRadius: 4,
      cursor: 'pointer',
      whiteSpace: 'nowrap',
      border: active ? `1px solid ${color}` : '1px solid rgba(148,163,184,0.25)',
      background: active ? `${color}33` : 'rgba(255,255,255,0.04)',
      color: active ? color : '#cbd5e1',
      fontWeight: active ? 700 : 500,
      ...style,
    }}
  >
    {children}
  </button>
);

const Divider = () => <div style={{ height: 1, background: 'rgba(255,255,255,0.07)' }} />;

/* ───────────────────────────── 快捷浮窗 ───────────────────────────── */
export interface QuickLayerHudProps {
  /** 预览中解析后的图层（y 为实际渲染位置） */
  layer: any;
  /** 原始未解析结束时间（null = 持续至视频结尾） */
  rawEnd?: number | null;
  /** 当前播放头时间（秒） */
  previewTime?: number;
  /** 视频总时长（秒） */
  duration?: number;
  /** 当前画布逻辑宽高（默认 1080×1920） */
  canvasW?: number;
  canvasH?: number;
  /** 当前任务分界线的实际像素位置 */
  splitPx: number;
  /** 若当前图层属于分组，传入同组已解析成员（长度 >= 2 时支持整组对齐中缝/定位） */
  groupMembers?: Layer[];
  onPatch: (patch: Record<string, any>) => void;
  onBatchPatch?: (patches: Record<string, Record<string, any>>) => void;
  onDelete: () => void;
  onDuplicate?: () => void;
  onPickMedia?: () => void;
  onSeek?: (sec: number) => void;
  onClose: () => void;
  /** 停靠位置（由预览面板根据两侧空白区计算，保证不遮挡画面） */
  placement: React.CSSProperties;
  width: number;
  maxHeight?: number | string;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** 两侧空间不足、展开时会覆盖画面 */
  overlaysPreview?: boolean;
}

const QUICK_START_PRESETS = [0, 3, 5, 10, 15];
const QUICK_TEXT_THEMES = ['纯白深蓝', '亮黄黑字', '暖米深咖', '曜石黑金', '琥珀棕', '皇家蓝', '翡翠绿']
  .map((lbl) => VIRAL_SOLID_THEMES.find((t) => t.label === lbl))
  .filter((t): t is (typeof VIRAL_SOLID_THEMES)[number] => Boolean(t));
const HUD_FONT_SWATCHES = ['#FFFFFF', '#FACC15', '#0F172A', '#0B257A', '#7C2D12', '#DC2626', '#10B981'];
const HUD_WA_PHONE_SWATCHES = ['#FFFFFF', '#FACC15', '#FEF08A', '#0F172A', '#0B257A', '#22C55E', '#EF4444'];

export const QuickLayerHud: React.FC<QuickLayerHudProps> = ({
  layer,
  rawEnd,
  previewTime,
  duration,
  canvasW = CANVAS_W,
  canvasH = CANVAS_H,
  splitPx,
  groupMembers,
  onPatch,
  onBatchPatch,
  onDelete,
  onDuplicate,
  onPickMedia,
  onSeek,
  onClose,
  placement,
  width,
  maxHeight,
  collapsed,
  onToggleCollapsed,
  overlaysPreview,
}) => {
  const isText = layer.type === 'textCard';
  const isWa = layer.type === 'waCard';
  const isMedia = layer.type === 'media';
  const cw = canvasW || CANVAS_W;
  const ch = canvasH || CANVAS_H;

  const [lockRatio, setLockRatio] = useState(true);
  const [groupAlignMode, setGroupAlignMode] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(() => {
    try {
      return localStorage.getItem('quick_hud_advanced') === 'true';
    } catch {
      return false;
    }
  });
  const toggleAdvanced = () => {
    setShowAdvanced((v) => {
      try {
        localStorage.setItem('quick_hud_advanced', String(!v));
      } catch {}
      return !v;
    });
  };

  // 缩放基准：WA 邀约卡使用确定性字号基准 (50px = 100%)，其他图层按初始宽度计算
  const baseRef = useRef<{ id: string; w: number }>({ id: layer.id, w: layer.w || 1 });
  if (baseRef.current.id !== layer.id) baseRef.current = { id: layer.id, w: layer.w || 1 };
  const scalePct = isWa ? getWaScalePct(layer) : Math.round(((layer.w || 1) / baseRef.current.w) * 100);

  const hasGroup = Boolean(groupMembers && groupMembers.length >= 2 && onBatchPatch);
  const useGroupAlign = hasGroup && groupAlignMode;
  const groupBounds = useGroupAlign && groupMembers ? getGroupBounds(groupMembers) : null;

  const singleCenter = getCenterPos(layer, cw, ch);
  const cx = groupBounds ? Math.round(groupBounds.x + groupBounds.w / 2 - cw / 2) : singleCenter.cx;
  const cy = groupBounds ? Math.round(groupBounds.y + groupBounds.h / 2 - ch / 2) : singleCenter.cy;
  const anchored = useGroupAlign && groupMembers
    ? groupMembers.every((m) => isSplitAnchoredLayer(m))
    : isSplitAnchoredLayer(layer);
  const offset = groupBounds
    ? Math.round(groupBounds.y + groupBounds.h / 2 - splitPx)
    : Math.round(layer.anchorOffsetY ?? 0);
  const bias: 'above' | 'center' | 'below' = useGroupAlign
    ? detectSplitAnchorBias(offset)
    : layer.anchorBias || detectSplitAnchorBias(offset);

  const font = layer.font || {};
  const fontSize = Math.round(font.size ?? DEFAULT_FONT_SIZE);
  const pLeft = layer.padLeft ?? layer.paddingX ?? 40;
  const pRight = layer.padRight ?? layer.paddingX ?? 40;
  const autoTextW = Math.max(50, Math.round((layer.w ?? 1000) - pLeft - pRight));
  const curTextW = Math.round(layer.textWidth ?? autoTextW);
  const isShrink = layer.overflow === 'shrink' || Boolean(layer.autoShrink);
  const sizing: 'autoHeight' | 'hug' | 'fixed' = layer.sizing ?? (layer.heightMode === 'fixed' ? 'fixed' : 'autoHeight');
  const opacityPct = Math.round((layer.opacity ?? 1) * 100);
  const rotationDeg = Math.round(layer.rotation ?? 0);
  const fadeInSec = Number((layer.fadeIn ?? 0).toFixed(1));
  const fadeOutSec = Number((layer.fadeOut ?? 0).toFixed(1));

  const isHidden = layer.enabled === false;
  const layerStart = Math.max(0, Number((layer.start ?? 0).toFixed(1)));
  const effectiveRawEnd = rawEnd !== undefined ? rawEnd : layer.end;
  const toEnd = effectiveRawEnd === null || effectiveRawEnd === undefined;
  const resolvedEndNum = toEnd
    ? Number(Math.max(layerStart + 1, duration || layer.end || 30).toFixed(1))
    : Number(Math.max(layerStart + 0.1, Number(effectiveRawEnd)).toFixed(1));
  const isOutOfTime =
    previewTime !== undefined &&
    !isHidden &&
    (previewTime < layerStart - 0.05 || (!toEnd && typeof effectiveRawEnd === 'number' && previewTime > effectiveRawEnd + 0.05));

  const applyStartTime = (nextStartRaw: number) => {
    const nextStart = Math.max(0, Number(nextStartRaw.toFixed(1)));
    const patch: Record<string, any> = { start: nextStart, tailSec: null };
    if (!toEnd && typeof effectiveRawEnd === 'number' && nextStart >= effectiveRawEnd) {
      patch.end = Number((nextStart + 5).toFixed(1));
    }
    onPatch(patch);
  };

  const isTail10Active = typeof layer.tailSec === 'number' && Math.abs(layer.tailSec - 10) < 0.05;
  const applyTail10 = () => {
    const estStart = Math.max(0, Number(((duration || 20) - 10).toFixed(1)));
    onPatch({
      tailSec: 10,
      start: estStart,
      end: null,
      fadeIn: layer.fadeIn && layer.fadeIn > 0 ? layer.fadeIn : 0.3,
    });
    if (onSeek && duration && duration > 0) {
      onSeek(Math.min(duration, estStart + 1));
    }
  };

  const hasWaText = Boolean((layer.defaultText || '').trim());

  const applyScalePct = (pct: number) => {
    if (isWa) {
      onPatch(buildWaAbsoluteScalePatch(layer, pct));
      return;
    }
    const target = Math.max(10, Math.min(500, pct));
    const curPct = ((layer.w || 1) / baseRef.current.w) * 100;
    if (curPct <= 0) return;
    onPatch(buildScalePatch(layer, target / curPct, splitPx));
  };

  const setBias = (b: 'above' | 'center' | 'below') => {
    if (useGroupAlign && groupMembers && onBatchPatch) {
      onBatchPatch(buildGroupSplitAlignPatches(groupMembers, b, { splitPx }));
      return;
    }
    onPatch(buildSplitBiasPatch(layer, b, measureLiveTextCardHeight(layer)));
  };

  const applySplitOffset = (v: number) => {
    if (useGroupAlign && groupMembers && onBatchPatch) {
      onBatchPatch(buildGroupSplitAlignPatches(groupMembers, 'offset', { splitPx, offsetY: v }));
      return;
    }
    onPatch({ anchor: 'split', anchorBias: detectSplitAnchorBias(v), anchorOffsetY: v });
  };

  const detachSplitAnchor = () => {
    if (useGroupAlign && groupMembers && onBatchPatch) {
      onBatchPatch(buildGroupSplitAlignPatches(groupMembers, 'canvas', { splitPx }));
      return;
    }
    onPatch({
      y: Math.round(Number(layer.y) || 0),
      anchor: 'canvas',
      anchorBias: undefined,
      anchorOffsetY: undefined,
    });
  };

  const applyCenterX = (v: number) => {
    if (useGroupAlign && groupMembers && onBatchPatch) {
      onBatchPatch(buildGroupCenterPositionPatches(groupMembers, { cx: v }, { canvasW: cw, canvasH: ch, splitPx }));
      return;
    }
    onPatch(buildCenterXPatch(layer, v, cw));
  };

  const applyCenterY = (v: number) => {
    if (useGroupAlign && groupMembers && onBatchPatch) {
      onBatchPatch(buildGroupCenterPositionPatches(groupMembers, { cy: v }, { canvasW: cw, canvasH: ch, splitPx }));
      return;
    }
    onPatch(buildCenterYPatch(layer, v, splitPx, ch));
  };

  const applyResetPosition = () => {
    if (useGroupAlign && groupMembers && onBatchPatch) {
      onBatchPatch(
        buildGroupCenterPositionPatches(groupMembers, { cx: 0, cy: 0 }, { canvasW: cw, canvasH: ch, splitPx })
      );
      return;
    }
    onPatch(buildResetPositionPatch(layer, cw, ch));
  };

  const stop = {
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  };

  /* ── 收起状态：一枚竖向小标签，停靠在画面外侧，点击展开 ── */
  if (collapsed) {
    return (
      <button
        type="button"
        {...stop}
        onClick={(e) => {
          e.stopPropagation();
          onToggleCollapsed();
        }}
        title={`展开「${layer.name || '图层'}」快捷属性`}
        style={{
          position: 'absolute',
          ...placement,
          zIndex: 88,
          width: 26,
          padding: '8px 0',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 4,
          background: 'rgba(15, 23, 42, 0.94)',
          border: '1px solid rgba(56, 189, 248, 0.55)',
          borderRadius: 6,
          color: '#38bdf8',
          fontSize: 10.5,
          fontWeight: 700,
          cursor: 'pointer',
          boxShadow: '0 4px 14px rgba(0,0,0,0.55)',
          writingMode: 'vertical-rl',
          letterSpacing: 2,
        }}
      >
        ⚙ 属性
      </button>
    );
  }

  return (
    <div
      {...stop}
      style={{
        position: 'absolute',
        ...placement,
        width: Math.max(256, width),
        minWidth: 256,
        maxHeight,
        overflowY: 'auto',
        background: 'rgba(15, 23, 42, 0.96)',
        backdropFilter: 'blur(10px)',
        border: '1px solid rgba(56, 189, 248, 0.5)',
        borderRadius: 8,
        padding: '6px 8px',
        zIndex: 88,
        boxShadow: '0 8px 24px rgba(0,0,0,0.65)',
        color: '#e2e8f0',
        fontSize: 10.5,
        display: 'flex',
        flexDirection: 'column',
        gap: 5,
        boxSizing: 'border-box',
      }}
    >
      {/* 标题栏：名称 + 显隐 / 复制 / 删除 / 全重置 / 收起 / 关闭 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 3, borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: 4 }}>
        <span style={{ fontSize: 11 }}>{isWa ? '💬' : isText ? '🔤' : '🖼'}</span>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontWeight: 700,
            color: isHidden ? '#64748b' : '#38bdf8',
            fontSize: 11,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            textDecoration: isHidden ? 'line-through' : 'none',
          }}
          title={layer.name}
        >
          {layer.name || '图层属性'}
        </span>
        <MiniBtn
          onClick={() => onPatch({ enabled: isHidden })}
          active={isHidden}
          color="#fbbf24"
          title={isHidden ? '图层已隐藏（点击恢复显示）' : '隐藏此图层'}
          style={{ padding: '0 4px' }}
        >
          {isHidden ? '🚫' : '👁'}
        </MiniBtn>
        {onDuplicate && (
          <MiniBtn onClick={onDuplicate} title="复制此图层" style={{ padding: '0 4px' }}>
            📋
          </MiniBtn>
        )}
        <MiniBtn
          onClick={onDelete}
          title="删除此图层 (Delete)"
          color="#f87171"
          style={{
            color: '#fca5a5',
            borderColor: 'rgba(248,113,113,0.45)',
            background: 'rgba(239,68,68,0.14)',
            padding: '0 4px',
          }}
        >
          🗑
        </MiniBtn>
        <MiniBtn
          onClick={() => onPatch(buildResetAllPatch(layer, splitPx, cw, ch))}
          title="全部重置为系统默认：画面中心 (0,0)、默认尺寸与字号、不透明 100%、旋转 0°"
          style={{ padding: '0 4px' }}
        >
          ↺
        </MiniBtn>
        <MiniBtn onClick={onToggleCollapsed} title="收起到画面外侧（不遮挡预览）" style={{ padding: 0, width: 18 }}>
          –
        </MiniBtn>
        <MiniBtn onClick={onClose} title="关闭（取消选中图层）" style={{ padding: 0, width: 18 }}>
          ✕
        </MiniBtn>
      </div>

      {overlaysPreview && (
        <div style={{ fontSize: 9.5, color: '#fbbf24', lineHeight: 1.35 }}>
          窗口较窄，面板会覆盖画面；拉宽预览区可自动停靠到画面外侧，或点 – 收起。
        </div>
      )}

      {isHidden && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            padding: '4px 6px',
            borderRadius: 5,
            background: 'rgba(251, 191, 36, 0.12)',
            border: '1px solid rgba(251, 191, 36, 0.35)',
            fontSize: 9.5,
            color: '#fde68a',
          }}
        >
          <span>🙈 当前图层已隐藏</span>
          <MiniBtn active color="#fbbf24" onClick={() => onPatch({ enabled: true })}>
            恢复显示
          </MiniBtn>
        </div>
      )}

      {isOutOfTime && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            padding: '4px 6px',
            borderRadius: 5,
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.38)',
            fontSize: 9.5,
            color: '#fcd34d',
            lineHeight: 1.35,
          }}
        >
          <span>
            ⏱ 当前在 <b>{previewTime?.toFixed(1)}s</b>，此层于{' '}
            <b>
              {layerStart}s~{toEnd ? '结尾' : `${resolvedEndNum}s`}
            </b>{' '}
            出现
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            {onSeek && (
              <MiniBtn active color="#f59e0b" onClick={() => onSeek(layerStart)}>
                跳到 {layerStart}s 预览
              </MiniBtn>
            )}
            <MiniBtn onClick={() => onPatch({ start: 0, end: null })} color="#38bdf8">
              改 0s 全程
            </MiniBtn>
          </div>
        </div>
      )}

      {/* 分组整体对齐模式开关（仅当前图层处于分组中时显示） */}
      {hasGroup && groupMembers && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            padding: '3px 6px',
            borderRadius: 5,
            background: useGroupAlign ? 'rgba(245, 158, 11, 0.14)' : 'rgba(148, 163, 184, 0.08)',
            border: useGroupAlign
              ? '1px solid rgba(245, 158, 11, 0.42)'
              : '1px solid rgba(148, 163, 184, 0.22)',
            fontSize: 9.5,
          }}
        >
          <span style={{ color: useGroupAlign ? '#fcd34d' : '#94a3b8', fontWeight: 700, whiteSpace: 'nowrap' }}>
            📦 {useGroupAlign ? `整组对齐 (${groupMembers.length}层联动)` : `仅调当前层`}
          </span>
          <div style={{ display: 'inline-flex', gap: 3 }}>
            <MiniBtn
              active={useGroupAlign}
              color="#f59e0b"
              onClick={() => setGroupAlignMode(true)}
              title="位置与中缝按钮作为整体联动同组全部图层，保持组内间距不变"
              style={{ height: 18, padding: '0 6px', fontSize: 9.5 }}
            >
              整组
            </MiniBtn>
            <MiniBtn
              active={!useGroupAlign}
              color="#38bdf8"
              onClick={() => setGroupAlignMode(false)}
              title="只微调当前这一层的位置与中缝，不带动同组其他层"
              style={{ height: 18, padding: '0 6px', fontSize: 9.5 }}
            >
              单层
            </MiniBtn>
          </div>
        </div>
      )}

      {/* 位置（画面中心原点坐标） */}
      <Row
        label="位置"
        title={
          useGroupAlign
            ? '整组模式：移动整个组合的中心位置，组内各层相对间距不变'
            : '以画面正中心为原点 (0,0)：X 向右为正，Y 向下为正（与右侧面板一致）'
        }
      >
        <Axis k="X" />
        <NumField value={cx} width={44} onChange={applyCenterX} />
        <Axis k="Y" />
        <NumField value={cy} width={44} onChange={applyCenterY} />
        <MiniBtn onClick={() => applyCenterX(0)} title={useGroupAlign ? '整组水平居中 (X=0)' : '水平居中 (X=0)'}>⇔</MiniBtn>
        <MiniBtn onClick={applyResetPosition} title={useGroupAlign ? '整组重置到画面正中心 (0,0)' : '重置位置：回到画面正中心 (0,0)'}>↺</MiniBtn>
      </Row>

      {/* 中缝联动 */}
      <Row
        label="中缝"
        title={
          useGroupAlign
            ? '整组对齐分界线：将整个组合作为一个整体贴中缝上方 / 居中 / 下方，保持组内间距不变'
            : '跟随分界线：分屏比例变化时，图层自动随中缝移动'
        }
      >
        {(['above', 'center', 'below'] as const).map((b) => (
          <MiniBtn
            key={b}
            onClick={() => setBias(b)}
            active={anchored && bias === b}
            title={
              useGroupAlign
                ? b === 'above'
                  ? '整组偏上：整组底边贴紧中缝上方'
                  : b === 'center'
                  ? '整组居中：整组中心正对分界线中缝'
                  : '整组偏下：整组顶边贴紧中缝下方'
                : b === 'above'
                ? '偏上：底边贴紧中缝上方'
                : b === 'center'
                ? '居中：中心对齐中缝'
                : '偏下：顶边贴紧中缝下方'
            }
          >
            {b === 'above' ? '▲' : b === 'center' ? '■' : '▼'}
          </MiniBtn>
        ))}
        {anchored ? (
          <>
            <NumField
              value={offset}
              width={38}
              accent="#38bdf8"
              title={useGroupAlign ? '整组相对中缝的偏移：负值向上，正值向下' : '中缝微调偏移：负值向上，正值向下'}
              onChange={applySplitOffset}
            />
            <MiniBtn
              onClick={detachSplitAnchor}
              title={useGroupAlign ? '取消整组跟随分界线，改为画布固定坐标' : '取消跟随分界线，改为画布固定坐标'}
            >
              ✕
            </MiniBtn>
          </>
        ) : (
          <MiniBtn onClick={() => setBias('center')} title={useGroupAlign ? '整组开启跟随分屏中缝线并居中' : '点击开启跟随分屏中缝线'}>
            ⚓开启跟随
          </MiniBtn>
        )}
      </Row>

      <Divider />

      {/* 出现时间（直接显示，不再折叠隐藏） */}
      <Row label="时间" title="设置图层何时开始出现与结束消失">
        <span style={{ color: '#64748b', fontSize: 9.5 }}>入</span>
        <NumField value={layerStart} width={40} step={0.5} min={0} onChange={applyStartTime} title="开始出现时间（秒）" />
        <span style={{ color: '#64748b', fontSize: 9.5 }}>~</span>
        <NumField
          value={resolvedEndNum}
          width={40}
          step={0.5}
          min={0.1}
          disabled={toEnd}
          title={toEnd ? '当前已设为持续至视频结尾' : '结束时间（秒）'}
          onChange={(v) => onPatch({ end: Math.max(layerStart + 0.1, Number(v.toFixed(1))) })}
        />
        <MiniBtn
          active={toEnd}
          onClick={() =>
            onPatch({
              end: toEnd
                ? Math.max(layerStart + 1, Math.min(duration || 30, Math.round((layerStart + 5) * 10) / 10))
                : null,
            })
          }
          title="一直持续显示到视频结尾"
        >
          至尾
        </MiniBtn>
      </Row>
      <Row label="快设" title="一键设置开始出现时间（秒）">
        {QUICK_START_PRESETS.map((sec) => (
          <MiniBtn
            key={sec}
            active={!layer.tailSec && Math.abs(layerStart - sec) < 0.05}
            onClick={() => applyStartTime(sec)}
            title={`设为第 ${sec} 秒开始出现`}
            style={{ padding: '0 4px' }}
          >
            {sec}s
          </MiniBtn>
        ))}
        <MiniBtn
          active={isTail10Active}
          onClick={applyTail10}
          title="自动在视频结尾最后 10 秒出现直到结尾（适配任意视频时长）"
          style={{ padding: '0 4px' }}
        >
          结尾10s
        </MiniBtn>
        {previewTime !== undefined && (
          <MiniBtn
            onClick={() => applyStartTime(previewTime)}
            title={`将开始时间设为当前播放头 (${previewTime.toFixed(1)}s)`}
            style={{ padding: '0 4px' }}
          >
            当前帧
          </MiniBtn>
        )}
      </Row>

      <Divider />

      {/* WA 邀约卡专属：版式 / 配色 / 图标 / 字号 / 文案 / 尺寸模式 */}
      {isWa && (
        <>
          <Row label="版式" title="切换邀约卡版式（支持圣诞双段贺卡 / 胶囊 / 单卡 / 三明治 / 自由版式）">
            {(['dual-pill', 'festive-banner', 'phones-first', 'text-first', 'sandwich', 'free'] as const).map((v) => (
              <MiniBtn
                key={v}
                active={layer.variant === v}
                onClick={() => onPatch(buildWaVariantPatch(layer, v, cw))}
                title={WA_VARIANT_LABELS[v]}
              >
                {v === 'dual-pill'
                  ? '胶囊'
                  : v === 'festive-banner'
                  ? '🎄圣诞'
                  : v === 'phones-first'
                  ? '上号'
                  : v === 'text-first'
                  ? '上文'
                  : v === 'sandwich'
                  ? '三明治'
                  : '自由'}
              </MiniBtn>
            ))}
            <MiniBtn
              active={layer.iconStyle === 'none'}
              onClick={() => onPatch({ iconStyle: layer.iconStyle === 'none' ? 'whatsapp-classic' : 'none' })}
              title="切换左侧 WhatsApp 图标显示/隐藏"
            >
              {layer.iconStyle === 'none' ? '无标' : '有标'}
            </MiniBtn>
          </Row>
          <Row
            label="配色"
            title={
              layer.variant === 'festive-banner'
                ? '圣诞贺卡主题色'
                : layer.variant === 'dual-pill'
                ? '胶囊主题色'
                : '卡片底色'
            }
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
              {layer.variant === 'festive-banner'
                ? WA_FESTIVE_THEMES.map((t) => {
                    const isAct =
                      !layer.bannerBg && resolveWaFestiveTheme(layer.pillTheme).id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onPatch(buildWaFestiveThemePatch(layer, t.id))}
                        style={{
                          width: 17,
                          height: 15,
                          borderRadius: 4,
                          background: `linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 45%, ${t.bannerColor} 45%, ${t.bannerColor} 100%)`,
                          border: isAct ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.35)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                        title={t.label}
                      />
                    );
                  })
                : layer.variant === 'dual-pill'
                ? WA_PILL_THEMES.slice(0, 9).map((c) => {
                    const isAct = !layer.pillColor && (layer.pillTheme || 'emerald-green') === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onPatch(buildWaPillThemePatch(layer, c.id))}
                        style={{
                          width: 15,
                          height: 15,
                          borderRadius: '50%',
                          background: c.color,
                          border: isAct
                            ? '2px solid #38bdf8'
                            : c.id.startsWith('white-') || c.id === 'minimal-white'
                            ? '1.5px solid #94a3b8'
                            : '1px solid rgba(255,255,255,0.28)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                        title={c.label}
                      />
                    );
                  })
                : WA_CARD_THEMES.slice(0, 8).map((c) => {
                    const isAct =
                      layer.boxEnabled !== false &&
                      (layer.cardBg || '').toUpperCase() === c.bg.toUpperCase() &&
                      (layer.phoneColor || '').toUpperCase() === c.phone.toUpperCase();
                    return (
                      <button
                        key={c.label}
                        type="button"
                        onClick={() => onPatch(buildWaCardThemePatch(layer, c))}
                        style={{
                          width: 15,
                          height: 15,
                          borderRadius: 3,
                          background: c.bg,
                          border: isAct ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.3)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                        title={c.label}
                      />
                    );
                  })}
              <input
                type="color"
                value={
                  layer.variant === 'festive-banner'
                    ? layer.bannerBg || resolveWaFestiveTheme(layer.pillTheme).bannerColor
                    : layer.variant === 'dual-pill'
                    ? layer.pillColor || '#059669'
                    : layer.cardBg || '#FFFFFF'
                }
                onChange={(e) =>
                  onPatch(
                    layer.variant === 'festive-banner'
                      ? { bannerBg: e.target.value, cardBorderColor: e.target.value }
                      : layer.variant === 'dual-pill'
                      ? { pillColor: e.target.value }
                      : { boxEnabled: true, bgGradient: null, cardBg: e.target.value }
                  )
                }
                style={{ width: 17, height: 17, border: 'none', cursor: 'pointer', padding: 0, background: 'transparent' }}
                title="自定义卡片/胶囊底色"
              />
              {layer.variant !== 'dual-pill' && (
                <>
                  <MiniBtn
                    active={layer.boxEnabled === false}
                    onClick={() => onPatch({ boxEnabled: layer.boxEnabled === false ? true : false })}
                    title="开关背景底板（关闭 = 纯文字号码无底框）"
                  >
                    无底
                  </MiniBtn>
                  <MiniBtn
                    active={Boolean(layer.boxEnabled !== false && layer.feather?.enabled)}
                    onClick={() => {
                      const on = !(layer.boxEnabled !== false && layer.feather?.enabled);
                      onPatch(
                        on
                          ? {
                              boxEnabled: true,
                              feather: { enabled: true, dir: 'left-right', start: 55, end: 100 },
                              cardBorderWidth: 0,
                              cardShadow: undefined,
                            }
                          : { feather: { ...(layer.feather || { dir: 'left-right' }), enabled: false } }
                      );
                    }}
                    title="开启/关闭背景左右透明渐隐羽化"
                  >
                    渐隐
                  </MiniBtn>
                </>
              )}
            </div>
          </Row>
          <Row label="号色" title="单独修改号码文字颜色">
            <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
              {HUD_WA_PHONE_SWATCHES.map((hex) => {
                const isAct = (layer.phoneColor || '').toUpperCase() === hex.toUpperCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() =>
                      onPatch({
                        phoneColor: hex,
                        ...(hasInlineColorTags(layer.phones)
                          ? { phones: stripInlineColorTags(layer.phones) }
                          : {}),
                      })
                    }
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: '50%',
                      background: hex,
                      border: isAct ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.35)',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                    title={`号码设为 ${hex}`}
                  />
                );
              })}
              <input
                type="color"
                value={/^#[0-9a-f]{6}$/i.test(layer.phoneColor || '') ? layer.phoneColor : '#FACC15'}
                onChange={(e) =>
                  onPatch({
                    phoneColor: e.target.value,
                    ...(hasInlineColorTags(layer.phones)
                      ? { phones: stripInlineColorTags(layer.phones) }
                      : {}),
                  })
                }
                style={{ width: 17, height: 17, border: 'none', cursor: 'pointer', padding: 0, background: 'transparent' }}
                title="自定义号码颜色"
              />
            </div>
          </Row>
          {hasWaText && (
            <Row label="文色" title="单独修改底部引导文案颜色">
              <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
                {['#FFFFFF', '#1E293B', '#0B257A', '#44403C', '#FACC15'].map((hex) => {
                  const isAct = (layer.textColor || '').toUpperCase() === hex.toUpperCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() =>
                        onPatch({
                          textColor: hex,
                          ...(hasInlineColorTags(layer.defaultText)
                            ? { defaultText: stripInlineColorTags(layer.defaultText) }
                            : {}),
                        })
                      }
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        background: hex,
                        border: isAct ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.35)',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                      title={`文案设为 ${hex}`}
                    />
                  );
                })}
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(layer.textColor || '') ? layer.textColor : '#FFFFFF'}
                  onChange={(e) =>
                    onPatch({
                      textColor: e.target.value,
                      ...(hasInlineColorTags(layer.defaultText)
                        ? { defaultText: stripInlineColorTags(layer.defaultText) }
                        : {}),
                    })
                  }
                  style={{ width: 17, height: 17, border: 'none', cursor: 'pointer', padding: 0, background: 'transparent' }}
                  title="自定义文案颜色"
                />
              </div>
            </Row>
          )}
          <Row label="号码" title="号码字号与排列方向">
            <MiniBtn onClick={() => onPatch({ phoneSize: Math.max(12, layer.phoneSize - 2) })} title="号码字号 −2">A−</MiniBtn>
            <NumField value={layer.phoneSize} width={38} min={12} max={200} onChange={(v) => onPatch({ phoneSize: v })} />
            <MiniBtn onClick={() => onPatch({ phoneSize: layer.phoneSize + 2 })} title="号码字号 +2">A+</MiniBtn>
            {(() => {
              const effHoriz =
                (layer.phoneLayout ?? (layer.variant === 'sandwich' ? 'horizontal' : 'vertical')) ===
                'horizontal';
              return (
                <MiniBtn
                  active={effHoriz}
                  onClick={() =>
                    onPatch({ phoneLayout: effHoriz ? 'vertical' : 'horizontal' })
                  }
                  title="切换号码排列：竖排（上下两行） / 横排（左右并排）"
                >
                  {effHoriz ? '⇄横排' : '⇅竖排'}
                </MiniBtn>
              );
            })()}
            {parsePhoneLines(layer.phones).length >= 2 && (
              <MiniBtn
                onClick={() => onPatch({ phones: reversePhoneLines(layer.phones) })}
                title="上下对调双号显示顺序"
              >
                ⇅换位
              </MiniBtn>
            )}
          </Row>
          <Row label="文案" title="说明文案显示开关与字号">
            <MiniBtn
              active={hasWaText}
              onClick={() => onPatch({ defaultText: hasWaText ? '' : getWaDefaultTextForVariant(layer.variant) })}
              title={hasWaText ? '点击清空说明文案，切换为仅号码卡片' : '恢复显示默认 WhatsApp 引导文案'}
            >
              {hasWaText ? '切仅号码' : '+ 加文案'}
            </MiniBtn>
            {hasWaText && (
              <>
                <MiniBtn onClick={() => onPatch({ textSize: Math.max(10, layer.textSize - 2) })} title="文案字号 −2">A−</MiniBtn>
                <NumField value={layer.textSize} width={36} min={10} max={120} onChange={(v) => onPatch({ textSize: v })} />
                <MiniBtn onClick={() => onPatch({ textSize: layer.textSize + 2 })} title="文案字号 +2">A+</MiniBtn>
              </>
            )}
          </Row>
          <Row label="尺寸" title="通栏平铺：左右贴满屏幕边界；自适应：随内容自动伸缩；定宽：锁定宽度">
            <MiniBtn
              active={layer.sizing === 'fullWidth'}
              onClick={() => onPatch(buildWaFullWidthPatch(layer, cw))}
              title="一键通栏：左右平铺铺满整个画面，两侧无缝贴边"
            >
              ↔ 铺满
            </MiniBtn>
            <MiniBtn
              active={!layer.sizing || layer.sizing === 'auto'}
              onClick={() => onPatch({ sizing: 'auto', cardRadius: layer.cardRadius === 0 ? 16 : layer.cardRadius })}
              title="自适应包裹：紧贴内容"
            >
              自适应
            </MiniBtn>
            <MiniBtn
              active={layer.sizing === 'fixed'}
              onClick={() => onPatch({ sizing: 'fixed', w: Math.min(cw, layer.w || 880) })}
              title="固定宽度"
            >
              定宽
            </MiniBtn>
            {layer.sizing === 'fixed' && (
              <>
                <Axis k="W" />
                <NumField
                  value={Math.round(layer.w)}
                  width={44}
                  min={160}
                  max={cw}
                  onChange={(v) => {
                    const nw = Math.max(160, Math.min(cw, Math.round(v)));
                    onPatch({ w: nw, x: Math.round(layer.x + layer.w / 2 - nw / 2) });
                  }}
                />
              </>
            )}
          </Row>
        </>
      )}

      {/* 媒体素材快捷控制 */}
      {isMedia && (
        <Row label="素材" title="替换素材、镜像翻转或画面填充方式">
          {onPickMedia && (
            <MiniBtn onClick={onPickMedia} title="选择本地图片或视频替换当前素材">
              📁 换素材
            </MiniBtn>
          )}
          <MiniBtn
            active={Boolean(layer.flipH)}
            onClick={() => onPatch({ flipH: !layer.flipH })}
            title="水平镜像翻转"
          >
            ↔ 翻转
          </MiniBtn>
          <MiniBtn
            active={layer.fit === 'cover'}
            onClick={() => onPatch({ fit: layer.fit === 'cover' ? 'contain' : 'cover' })}
            title="切换完整显示 (Contain) / 裁切铺满 (Cover)"
          >
            {layer.fit === 'cover' ? '铺满' : '完整'}
          </MiniBtn>
          {isVideoMediaPath(layer.src) && (
            <MiniBtn
              active={layer.loop !== false}
              onClick={() => onPatch({ loop: layer.loop === false })}
              title="视频播完后是否循环播放"
            >
              循环
            </MiniBtn>
          )}
        </Row>
      )}

      {/* 等比缩放 */}
      <Row label="缩放" title={isText ? '等比缩放：宽高、字号、内边距、圆角同步放大/缩小，中心不变' : '等比缩放：宽高同步放大/缩小，中心不变'}>
        <MiniBtn onClick={() => applyScalePct(scalePct - 5)} title="缩小 5%">−</MiniBtn>
        <input
          type="range"
          className="rop-range"
          min={20}
          max={300}
          step={1}
          value={Math.max(20, Math.min(300, scalePct))}
          onChange={(e) => applyScalePct(Number(e.target.value))}
          style={{ flex: 1, minWidth: 40 }}
        />
        <MiniBtn onClick={() => applyScalePct(scalePct + 5)} title="放大 5%">+</MiniBtn>
        <NumField value={scalePct} width={38} min={10} max={500} onChange={applyScalePct} title="相对选中时的大小 (%)" />
      </Row>

      {/* 尺寸 W / H + 比例锁（邀约卡由内容决定尺寸，不显示） */}
      {!isWa && (
        <Row label="尺寸">
          <Axis k="W" />
          <NumField value={layer.w} width={42} min={10} onChange={(v) => onPatch(buildWidthPatch(layer, v, lockRatio, splitPx))} />
          <MiniBtn
            onClick={() => setLockRatio(!lockRatio)}
            active={lockRatio}
            title={lockRatio ? '已锁定宽高比：改宽度时高度按比例联动（点击解锁）' : '未锁定：宽高独立调整（点击锁定比例）'}
            style={{ padding: 0, width: 18 }}
          >
            {lockRatio ? '🔒' : '🔓'}
          </MiniBtn>
          <Axis k="H" />
          <NumField value={layer.h} width={42} min={10} onChange={(v) => onPatch(buildHeightPatch(layer, v, lockRatio, splitPx))} />
          {isText && (
            <MiniBtn
              active={layer.w === cw && layer.x === 0}
              onClick={() => onPatch({ x: 0, w: cw })}
              title="横向铺满画布宽度"
            >
              ↔铺满
            </MiniBtn>
          )}
          <MiniBtn onClick={() => onPatch(buildResetSizePatch(layer, splitPx))} title={isText ? '重置尺寸：系统默认 910×320、字号 52' : '重置尺寸：按原图比例，默认最大宽 600'}>
            ↺
          </MiniBtn>
        </Row>
      )}

      {/* 文字卡常用参数（字号 / 字宽 / 自缩 / 排版 / 快捷配色 全部直接显示） */}
      {isText && (
        <>
          <Row label="字号">
            <MiniBtn onClick={() => onPatch({ font: { ...font, size: Math.max(8, fontSize - 2) } })} title="字号 −2">A−</MiniBtn>
            <NumField value={fontSize} width={38} min={8} max={400} onChange={(v) => onPatch({ font: { ...font, size: v } })} />
            <MiniBtn onClick={() => onPatch({ font: { ...font, size: fontSize + 2 } })} title="字号 +2">A+</MiniBtn>
            <MiniBtn onClick={() => onPatch({ font: { ...font, size: DEFAULT_FONT_SIZE } })} title="恢复系统默认字号 52">↺</MiniBtn>
          </Row>
          <Row label="字宽" title="以中心对称调节文字排版/折行宽度（px），独立于背景框宽度">
            <MiniBtn onClick={() => onPatch({ textWidth: Math.max(50, curTextW - 20) })} title="字宽 −20px">−</MiniBtn>
            <input
              type="range"
              className="rop-range"
              min={50}
              max={1080}
              step={2}
              value={Math.max(50, Math.min(1080, curTextW))}
              onChange={(e) => onPatch({ textWidth: Math.max(20, Number(e.target.value)) })}
              style={{ flex: 1, minWidth: 40 }}
            />
            <MiniBtn onClick={() => onPatch({ textWidth: Math.min(1080, curTextW + 20) })} title="字宽 +20px">+</MiniBtn>
            <NumField
              value={curTextW}
              width={40}
              min={20}
              max={1080}
              onChange={(v) => onPatch({ textWidth: Math.max(20, v) })}
            />
            <MiniBtn
              active={layer.textWidth == null}
              onClick={() => onPatch({ textWidth: undefined })}
              title={`跟随外框宽度 (${autoTextW}px)`}
            >
              ↺
            </MiniBtn>
          </Row>
          <Row label="自缩" title="自动缩放：文字超出最大高度或限制行数时自动缩小字号">
            <Switch checked={isShrink} onChange={(on) => onPatch({ overflow: on ? 'shrink' : 'visible', autoShrink: on })} />
            <button
              type="button"
              disabled={!isShrink}
              onClick={() => onPatch({ smartLines: !layer.smartLines })}
              title="智能行数（方案C）：≤10词优先2行，≥11词或字号被压低于75%自动放宽到3行，超长兜底4行"
              style={{
                height: 20,
                padding: '0 6px',
                borderRadius: 4,
                border: layer.smartLines && isShrink
                  ? '1px solid #38bdf8'
                  : '1px solid #2b3556',
                background: layer.smartLines && isShrink
                  ? 'rgba(56, 189, 248, 0.22)'
                  : '#0e1426',
                color: layer.smartLines && isShrink ? '#e0f2fe' : isShrink ? '#94a3b8' : '#475569',
                fontSize: 9.5,
                fontWeight: layer.smartLines && isShrink ? 700 : 500,
                cursor: isShrink ? 'pointer' : 'not-allowed',
              }}
            >
              智能
            </button>
            <span style={{ fontSize: 9.5, color: isShrink && !layer.smartLines ? '#94a3b8' : '#475569' }}>行</span>
            <NumField
              value={layer.maxLines ?? 0}
              width={28}
              min={0}
              max={10}
              disabled={!isShrink || Boolean(layer.smartLines)}
              title={layer.smartLines ? '已开启智能行数（自动 2~4 行）' : '最多行数（0 = 不限制）'}
              onChange={(v) => onPatch({ maxLines: v })}
            />
            <span style={{ fontSize: 9.5, color: isShrink ? '#94a3b8' : '#475569' }}>最小</span>
            <NumField
              value={font.minSize ?? 20}
              width={32}
              min={6}
              max={Math.max(8, fontSize - 2)}
              disabled={!isShrink}
              title="字号缩小下限（需小于当前字号）"
              onChange={(v) => onPatch({ font: { ...font, minSize: v } })}
            />
          </Row>
          <Row label="排版" title="尺寸行为：宽固定·高自适应 / 全自适应 / 固定大小">
            {([
              { v: 'autoHeight', l: '高自适应' },
              { v: 'hug', l: '全自适应' },
              { v: 'fixed', l: '固定' },
            ] as const).map((o) => (
              <MiniBtn key={o.v} active={sizing === o.v} onClick={() => onPatch({ sizing: o.v, heightMode: o.v === 'fixed' ? 'fixed' : 'auto' })}>
                {o.l}
              </MiniBtn>
            ))}
          </Row>
          <Row label="套餐" title="一键套用高反差底色+字色组合，也可调节底色、底框与连体包裹">
            {(() => {
              const isInlineBgMode =
                layer.boxEnabled === false &&
                (layer.textBg?.mode === 'inline-joined' || layer.textBg?.mode === 'inline');
              const isJoinedBg = layer.boxEnabled === false && layer.textBg?.mode === 'inline-joined';
              const activeBgHex = isInlineBgMode
                ? layer.textBg?.color || layer.bgColor || '#FFFFFF'
                : layer.bgColor || '#B5651D';
              return (
                <>
                  {QUICK_TEXT_THEMES.map((t) => {
                    const isAct =
                      (isInlineBgMode || layer.boxEnabled !== false) &&
                      !layer.bgGradient &&
                      activeBgHex.toUpperCase() === t.bg.toUpperCase();
                    return (
                      <button
                        key={t.label}
                        type="button"
                        onClick={() =>
                          onPatch(
                            isInlineBgMode
                              ? {
                                  boxEnabled: false,
                                  bgGradient: null,
                                  bgColor: t.bg,
                                  textBg: { ...(layer.textBg || {}), color: t.bg, opacity: 1 },
                                  font: { ...font, color: t.fg },
                                }
                              : {
                                  boxEnabled: true,
                                  bgGradient: null,
                                  bgColor: t.bg,
                                  bgOpacity: 1,
                                  font: { ...font, color: t.fg },
                                }
                          )
                        }
                        style={{
                          width: 17,
                          height: 16,
                          borderRadius: 3,
                          background: t.bg,
                          color: t.fg,
                          fontSize: 9,
                          fontWeight: 900,
                          lineHeight: '14px',
                          textAlign: 'center',
                          border: isAct ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.32)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                        title={`套用：${t.label}（底 ${t.bg} / 字 ${t.fg}）`}
                      >
                        A
                      </button>
                    );
                  })}
                  <input
                    type="color"
                    value={/^#[0-9a-f]{6}$/i.test(activeBgHex) ? activeBgHex : '#B5651D'}
                    onChange={(e) =>
                      onPatch(
                        isInlineBgMode
                          ? {
                              boxEnabled: false,
                              bgGradient: null,
                              bgColor: e.target.value,
                              textBg: { ...(layer.textBg || {}), color: e.target.value },
                            }
                          : { boxEnabled: true, bgGradient: null, bgColor: e.target.value }
                      )
                    }
                    style={{ width: 17, height: 17, border: 'none', cursor: 'pointer', padding: 0, background: 'transparent' }}
                    title="单独修改背景底色（不改文字色）"
                  />
                  <MiniBtn
                    active={layer.boxEnabled !== false}
                    onClick={() => onPatch({ boxEnabled: layer.boxEnabled === false })}
                    title="开启/关闭背景蒙版底框"
                  >
                    {layer.boxEnabled === false ? '无底框' : '底框'}
                  </MiniBtn>
                  <MiniBtn
                    active={isJoinedBg}
                    onClick={() => {
                      if (isJoinedBg) {
                        onPatch({
                          boxEnabled: true,
                          bgOpacity: layer.bgOpacity ?? 1,
                          textBgMode: 'block',
                          textBg: {
                            ...(layer.textBg || {}),
                            mode: 'none',
                            color: layer.textBg?.color || layer.bgColor || '#FFFFFF',
                            opacity: layer.textBg?.opacity ?? 1,
                            radius: layer.textBg?.radius ?? 16,
                            padX: layer.textBg?.padX ?? 28,
                            padY: layer.textBg?.padY ?? 12,
                          },
                        });
                      } else {
                        const bgCol =
                          isInlineBgMode && layer.textBg?.color
                            ? layer.textBg.color
                            : layer.bgColor || '#FFFFFF';
                        onPatch({
                          boxEnabled: false,
                          textBgMode: 'inline-joined',
                          textBg: {
                            mode: 'inline-joined',
                            color: bgCol,
                            opacity: layer.textBg?.opacity ?? 1,
                            radius: layer.textBg?.radius && layer.textBg.radius > 0 ? layer.textBg.radius : 16,
                            padX: layer.textBg?.padX ?? 28,
                            padY: layer.textBg?.padY ?? 12,
                            padTop: layer.textBg?.padTop ?? 12,
                            padBottom: layer.textBg?.padBottom ?? 12,
                          },
                        });
                      }
                    }}
                    title="一键开启/关闭多行一体连体包裹底色"
                  >
                    连体
                  </MiniBtn>
                </>
              );
            })()}
          </Row>
          <Row label="字色" title="单独修改整体文字颜色，不改变背景底色">
            {HUD_FONT_SWATCHES.map((hex) => {
              const isAct = (font.color || '#FFFFFF').toUpperCase() === hex.toUpperCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onPatch({ font: { ...font, color: hex } })}
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    background: hex,
                    border: isAct ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.35)',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                  title={`整体文字设为 ${hex}`}
                />
              );
            })}
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(font.color || '') ? font.color : '#FFFFFF'}
              onChange={(e) => onPatch({ font: { ...font, color: e.target.value } })}
              style={{ width: 17, height: 17, border: 'none', cursor: 'pointer', padding: 0, background: 'transparent' }}
              title="自定义整体文字颜色"
            />
          </Row>
        </>
      )}

      {/* 透明度直接可见 */}
      <Row label="透明">
        <input
          type="range"
          className="rop-range"
          min={0}
          max={100}
          step={1}
          value={opacityPct}
          onChange={(e) => onPatch({ opacity: Number(e.target.value) / 100 })}
          style={{ flex: 1, minWidth: 50 }}
        />
        <NumField value={opacityPct} width={34} min={0} max={100} onChange={(v) => onPatch({ opacity: v / 100 })} />
      </Row>

      {/* 可折叠的次要微调：旋转 / 淡入 / 淡出 */}
      <button
        type="button"
        onClick={toggleAdvanced}
        style={{
          height: 18,
          fontSize: 9.5,
          color: '#64748b',
          background: 'transparent',
          border: 'none',
          borderTop: '1px dashed rgba(148,163,184,0.18)',
          cursor: 'pointer',
          padding: 0,
          marginTop: 1,
        }}
      >
        {showAdvanced ? '收起微调 ▴' : '动效 / 旋转 ▾'}
      </button>

      {showAdvanced && (
        <>
          <Row label="动效" title="入场与出场动画（默认无动画）">
            <select
              value={layer.enterAnim || 'none'}
              onChange={(e) =>
                onPatch({
                  enterAnim: e.target.value,
                  ...(e.target.value !== 'none' && layer.enterAnimDur === undefined
                    ? { enterAnimDur: DEFAULT_ENTER_ANIM_DUR }
                    : {}),
                })
              }
              style={{
                flex: 1,
                minWidth: 0,
                height: 22,
                padding: '0 4px',
                lineHeight: '20px',
                boxSizing: 'border-box',
                fontSize: 10.5,
                background: '#0f172a',
                color: '#e2e8f0',
                border: '1px solid rgba(148,163,184,0.28)',
                borderRadius: 4,
              }}
              title="入场动画"
            >
              {LAYER_ANIM_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  入:{o.enterLabel}
                </option>
              ))}
            </select>
            <select
              value={layer.exitAnim || 'none'}
              onChange={(e) =>
                onPatch({
                  exitAnim: e.target.value,
                  ...(e.target.value !== 'none' && layer.exitAnimDur === undefined
                    ? { exitAnimDur: DEFAULT_EXIT_ANIM_DUR }
                    : {}),
                })
              }
              style={{
                flex: 1,
                minWidth: 0,
                height: 22,
                padding: '0 4px',
                lineHeight: '20px',
                boxSizing: 'border-box',
                fontSize: 10.5,
                background: '#0f172a',
                color: '#e2e8f0',
                border: '1px solid rgba(148,163,184,0.28)',
                borderRadius: 4,
              }}
              title="出场动画"
            >
              {LAYER_ANIM_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  出:{o.exitLabel}
                </option>
              ))}
            </select>
          </Row>
          <Row label="旋转">
            <NumField value={rotationDeg} width={44} min={-180} max={180} onChange={(v) => onPatch({ rotation: v })} />
            <span style={{ color: '#64748b', fontSize: 9.5 }}>°</span>
            <MiniBtn onClick={() => onPatch({ rotation: 0 })} title="旋转归零">↺ 0°</MiniBtn>
          </Row>
          <Row label="淡入">
            <NumField value={fadeInSec} width={38} step={0.1} min={0} max={5} onChange={(v) => onPatch({ fadeIn: Math.max(0, v) })} />
            <span style={{ color: '#64748b', fontSize: 9.5 }}>s  淡出</span>
            <NumField value={fadeOutSec} width={38} step={0.1} min={0} max={5} onChange={(v) => onPatch({ fadeOut: Math.max(0, v) })} />
            <span style={{ color: '#64748b', fontSize: 9.5 }}>s</span>
          </Row>
        </>
      )}

      {/* 底部快捷操作栏（始终可见：显隐 / 复制 / 删除） */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          paddingTop: 4,
          borderTop: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <MiniBtn
          onClick={() => onPatch({ enabled: isHidden })}
          active={isHidden}
          color="#fbbf24"
          style={{ flex: 1 }}
          title={isHidden ? '恢复显示此图层' : '隐藏此图层'}
        >
          {isHidden ? '👁 恢复显示' : '👁 隐藏'}
        </MiniBtn>
        {onDuplicate && (
          <MiniBtn onClick={onDuplicate} style={{ flex: 1 }} title="复制此图层">
            📋 复制
          </MiniBtn>
        )}
        <MiniBtn
          onClick={onDelete}
          color="#f87171"
          style={{
            flex: 1,
            color: '#fca5a5',
            borderColor: 'rgba(248,113,113,0.45)',
            background: 'rgba(239,68,68,0.14)',
          }}
          title="删除此图层 (Delete)"
        >
          🗑 删除
        </MiniBtn>
      </div>
    </div>
  );
};
