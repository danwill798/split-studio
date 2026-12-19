import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Minus, Plus, ScanFace } from 'lucide-react';
import type { Row } from '../../../shared/types.js';
import {
  BatchFaceTargetMode,
  FACE_FRAMING_PRESETS,
  FACE_Y_RATIO_MAX,
  FACE_Y_RATIO_MIN,
  FaceFramingPreset,
} from '../../ai/faceFraming.js';
import {
  formatFaceAxesShort,
  nudgeBatchFaceFraming,
  resetFaceFramingOptions,
  runBatchFaceFraming,
  useFaceAvoidTitle,
  useFaceFramingAxes,
  useFaceFramingBusy,
  useFaceFramingPreset,
  useFaceTargetYRatio,
} from '../../ai/faceFramingRunner.js';

/**
 * 多卡审核「批量追脸」：主按钮按上次选项直接执行，▾ 展开选项面板
 * （构图风格 / 脸部纵向位置 + 自动避让标题卡 / 追脸对象 / 作用范围 / 追后即时微调），
 * 选项持久化在本地，弹窗使用 viewport 边界自适应定位防止左侧裁切。
 */

type ScopeMode = 'auto' | 'selected' | 'visible' | 'all';

const MODE_KEY = 'split_studio_batch_face_mode';
const SCOPE_KEY = 'split_studio_batch_face_scope';
const PANEL_WIDTH = 316;

const TARGET_OPTIONS: Array<{ value: BatchFaceTargetMode; label: string; desc: string }> = [
  { value: 'subs', label: '全部副视频', desc: '副1~副5 中当前排版可见、且有素材的格子' },
  { value: 'short', label: '仅副1', desc: '只调整副视频 1（反应视频）' },
  { value: 'all', label: '主 + 全部副', desc: '主视频与所有副视频一起追脸' },
  { value: 'long', label: '仅主视频', desc: '只调整主视频取景' },
];

const PRESET_OPTIONS: FaceFramingPreset[] = ['closeup', 'extreme', 'medium'];

const Y_PRESETS: Array<{ value: number; label: string; tip: string }> = [
  { value: 0.44, label: '经典 44%', tip: '最初经典比例，适合大头特写与无遮挡人像' },
  { value: 0.50, label: '正中 50%', tip: '人脸中心落在窗口正中间（默认）' },
  { value: 0.58, label: '偏下 58%', tip: '脸部偏下多留额头空间，防止中缝标题压额头' },
];

const readLs = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  try {
    const v = localStorage.getItem(key) as T | null;
    if (v && allowed.includes(v)) return v;
  } catch {}
  return fallback;
};
const writeLs = (key: string, v: string) => {
  try {
    localStorage.setItem(key, v);
  } catch {}
};

export interface BatchFaceFrameButtonProps {
  rows: Row[];
  selectedRowIds: string[];
  /** 当前筛选 / 搜索后可见的卡片 */
  visibleRows: Row[];
}

export const BatchFaceFrameButton: React.FC<BatchFaceFrameButtonProps> = ({ rows, selectedRowIds, visibleRows }) => {
  const busy = useFaceFramingBusy();
  const [open, setOpen] = useState(false);
  const [doneTip, setDoneTip] = useState('');
  const [nudgeTip, setNudgeTip] = useState('');
  const [preset, setPreset] = useFaceFramingPreset();
  const [targetYRatio, setTargetYRatio] = useFaceTargetYRatio();
  const [avoidTitleCard, setAvoidTitleCard] = useFaceAvoidTitle();
  const [axes, setAxes] = useFaceFramingAxes();
  const axesShort = formatFaceAxesShort(axes);
  const isAllAxes = axes.adjustX && axes.adjustY && axes.adjustZoom;
  const toggleAxis = (key: 'adjustX' | 'adjustY' | 'adjustZoom') => {
    const next = { ...axes, [key]: !axes[key] };
    if (!next.adjustX && !next.adjustY && !next.adjustZoom) return;
    setAxes(next);
  };
  const [mode, setMode] = useState<BatchFaceTargetMode>(() =>
    readLs<BatchFaceTargetMode>(MODE_KEY, ['subs', 'short', 'all', 'long'], 'subs')
  );
  const [scope, setScope] = useState<ScopeMode>(() =>
    readLs<ScopeMode>(SCOPE_KEY, ['auto', 'selected', 'visible', 'all'], 'auto')
  );
  const [panelPos, setPanelPos] = useState<{ left: number; top: number; maxHeight: number }>({
    left: 12,
    top: 80,
    maxHeight: 540,
  });
  const hostRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePanelPosition = useCallback(() => {
    const el = hostRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 10;
    // 优先左对齐按钮起点，右侧放不下再向左挪，始终保证不越出左右视口边界
    const idealLeft = rect.left;
    const left = Math.max(pad, Math.min(vw - PANEL_WIDTH - pad, idealLeft));
    const top = Math.max(pad, Math.min(vh - 160, rect.bottom + 6));
    const maxHeight = Math.max(220, vh - top - pad);
    setPanelPos({ left, top, maxHeight });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePanelPosition();
  }, [open, updatePanelPosition]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inHost = hostRef.current?.contains(target);
      const inPop = popoverRef.current?.contains(target);
      if (!inHost && !inPop) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePanelPosition);
    window.addEventListener('scroll', updatePanelPosition, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePanelPosition);
      window.removeEventListener('scroll', updatePanelPosition, true);
    };
  }, [open, updatePanelPosition]);

  useEffect(() => {
    return () => {
      if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
    };
  }, []);

  const selectedSet = new Set(selectedRowIds);
  const selectedRows = rows.filter((r) => selectedSet.has(r.id));
  const resolveTargetRows = (s: ScopeMode): Row[] => {
    if (s === 'selected') return selectedRows;
    if (s === 'visible') return visibleRows;
    if (s === 'all') return rows;
    return selectedRows.length > 0 ? selectedRows : rows;
  };
  const targetRows = resolveTargetRows(scope);
  const modeLabel = TARGET_OPTIONS.find((o) => o.value === mode)?.label || '全部副视频';

  const handleRun = async () => {
    setOpen(false);
    if (targetRows.length === 0) {
      setDoneTip('没有可追脸的任务');
      setTimeout(() => setDoneTip(''), 2200);
      return;
    }
    const res = await runBatchFaceFraming(targetRows, rows, {
      mode,
      preset,
      targetYRatio,
      avoidTitleCard,
      adjustX: axes.adjustX,
      adjustY: axes.adjustY,
      adjustZoom: axes.adjustZoom,
    });
    if (!res) return;
    const failed = Math.max(0, res.slotsTotal - res.slotsOk);
    const oob = res.outOfBoundsCount || 0;
    const noface = Math.max(0, failed - oob);
    const parts: string[] = [];
    if (oob > 0) parts.push(`${oob} 个越界/切头`);
    if (noface > 0) parts.push(`${noface} 个未检出脸`);
    setDoneTip(
      parts.length > 0
        ? `完成 ${res.slotsOk}/${res.slotsTotal} 个（${parts.join('，')}）`
        : `完成 ${res.rowsOk}/${res.rowsTotal} 行 · ${res.slotsOk}/${res.slotsTotal} 个视频 ✔`
    );
    setTimeout(() => setDoneTip(''), parts.length > 0 ? 4800 : 3000);
  };

  const handleResetDefaults = () => {
    resetFaceFramingOptions();
    setMode('subs');
    setScope('auto');
    try {
      localStorage.removeItem(MODE_KEY);
      localStorage.removeItem(SCOPE_KEY);
    } catch {}
    setNudgeTip('已恢复默认参数并清空识别缓存 ✔');
    if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
    nudgeTimerRef.current = setTimeout(() => setNudgeTip(''), 2600);
  };

  const handleNudge = (
    label: string,
    delta: { deltaScreenY?: number; deltaZoom?: number; resetZoom?: boolean }
  ) => {
    if (targetRows.length === 0 || busy) return;
    const res = nudgeBatchFaceFraming(targetRows, rows, { mode, ...delta });
    setNudgeTip(`${label} · 已微调 ${res.rowsUpdated} 行 (${res.slotsUpdated} 格)`);
    if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
    nudgeTimerRef.current = setTimeout(() => setNudgeTip(''), 2200);
  };

  const chip = (active: boolean): React.CSSProperties => ({
    flex: 1,
    padding: '4px 4px',
    fontSize: 10.5,
    fontWeight: active ? 700 : 500,
    borderRadius: 4,
    border: active ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.1)',
    background: active ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.03)',
    color: active ? '#e0f2fe' : '#94a3b8',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  });

  const nudgeBtnStyle: React.CSSProperties = {
    flex: 1,
    height: 24,
    padding: '0 4px',
    fontSize: 10,
    fontWeight: 600,
    borderRadius: 4,
    border: '1px solid rgba(148, 163, 184, 0.22)',
    background: 'rgba(255,255,255,0.04)',
    color: '#cbd5e1',
    cursor: targetRows.length === 0 || Boolean(busy) ? 'not-allowed' : 'pointer',
    opacity: targetRows.length === 0 || Boolean(busy) ? 0.45 : 1,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    whiteSpace: 'nowrap',
  };

  const scopeOptions: Array<{ value: ScopeMode; label: string; count: number; disabled?: boolean }> = [
    {
      value: 'auto',
      label: selectedRows.length > 0 ? '勾选优先' : '勾选优先（全表）',
      count: (selectedRows.length > 0 ? selectedRows : rows).length,
    },
    { value: 'selected', label: '仅勾选', count: selectedRows.length, disabled: selectedRows.length === 0 },
    { value: 'visible', label: '当前筛选可见', count: visibleRows.length },
    { value: 'all', label: '全表', count: rows.length },
  ];

  const yPct = Math.round(targetYRatio * 100);
  const isDone = Boolean(doneTip);
  const accent = isDone ? '#34d399' : '#7dd3fc';
  const btnBase: React.CSSProperties = {
    height: 24,
    borderRadius: 0,
    background: isDone ? 'rgba(16, 185, 129, 0.2)' : 'rgba(56, 189, 248, 0.16)',
    border: isDone ? '1px solid rgba(52, 211, 153, 0.45)' : '1px solid rgba(56, 189, 248, 0.45)',
    color: accent,
    fontSize: 10.5,
    fontWeight: 700,
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    cursor: busy ? 'wait' : 'pointer',
  };

  return (
    <div ref={hostRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        className="ghost"
        onClick={() => void handleRun()}
        disabled={Boolean(busy) || rows.length === 0}
        style={{ ...btnBase, padding: '0 8px', borderRadius: '4px 0 0 4px', borderRight: 'none' }}
        title={`批量追脸：${axesShort}${axes.adjustZoom ? ` · ${FACE_FRAMING_PRESETS[preset].label}` : '（保持原缩放）'}${axes.adjustY ? ` · 纵向 ${yPct}%${avoidTitleCard ? '（避标题）' : ''}` : ''} · ${modeLabel} · ${targetRows.length} 个任务（点 ▾ 修改选项）`}
      >
        <ScanFace size={11} />
        <span>
          {busy ||
            doneTip ||
            `批量追脸 · ${modeLabel}${isAllAxes ? '' : ` · ${axesShort}`}`}
        </span>
      </button>
      <button
        type="button"
        className="ghost"
        onClick={() => setOpen((v) => !v)}
        disabled={Boolean(busy)}
        style={{ ...btnBase, padding: '0 5px', borderRadius: '0 4px 4px 0' }}
        title="批量追脸选项与 Y 轴微调"
      >
        <ChevronDown size={11} />
      </button>

      {open && (
        <div
          ref={popoverRef}
          style={{
            position: 'fixed',
            top: panelPos.top,
            left: panelPos.left,
            zIndex: 9999,
            width: PANEL_WIDTH,
            maxHeight: panelPos.maxHeight,
            overflowY: 'auto',
            padding: 11,
            borderRadius: 8,
            background: '#0d1020',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            boxShadow: '0 14px 36px rgba(0,0,0,0.72)',
            display: 'flex',
            flexDirection: 'column',
            gap: 9,
          }}
        >
          {/* 0. 调整维度（控制 X 左右 / Y 上下 / 缩放尺寸，可自由组合） */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 4,
              }}
            >
              <span style={{ fontSize: 10.5, color: '#94a3b8' }}>调整维度（勾选生效）</span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 9.5 }}>
                <button
                  type="button"
                  onClick={() => setAxes({ adjustX: false, adjustY: true, adjustZoom: false })}
                  style={{
                    padding: 0,
                    border: 'none',
                    background: 'none',
                    color: !axes.adjustX && axes.adjustY && !axes.adjustZoom ? '#38bdf8' : '#64748b',
                    cursor: 'pointer',
                    fontSize: 9.5,
                    fontWeight: 600,
                    transform: 'none',
                  }}
                  title="仅上下移动 Y 轴对齐人脸，绝不左右偏移也不放大尺寸（适合主视频）"
                >
                  仅Y轴
                </button>
                <button
                  type="button"
                  onClick={() => setAxes({ adjustX: true, adjustY: true, adjustZoom: false })}
                  style={{
                    padding: 0,
                    border: 'none',
                    background: 'none',
                    color: axes.adjustX && axes.adjustY && !axes.adjustZoom ? '#38bdf8' : '#64748b',
                    cursor: 'pointer',
                    fontSize: 9.5,
                    fontWeight: 600,
                    transform: 'none',
                  }}
                  title="仅调整 X/Y 坐标位置，保持原有缩放比例不变"
                >
                  仅XY
                </button>
                <button
                  type="button"
                  onClick={() => setAxes({ adjustX: true, adjustY: true, adjustZoom: true })}
                  style={{
                    padding: 0,
                    border: 'none',
                    background: 'none',
                    color: isAllAxes ? '#38bdf8' : '#64748b',
                    cursor: 'pointer',
                    fontSize: 9.5,
                    fontWeight: 600,
                    transform: 'none',
                  }}
                  title="同时自动控制 XY 位置与放大缩小"
                >
                  全部
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                style={chip(axes.adjustX)}
                onClick={() => toggleAxis('adjustX')}
                title="勾选：允许自动水平居中（修改 X）；取消：保留原 X 不动"
              >
                {`${axes.adjustX ? '✓ ' : ''}X 左右`}
              </button>
              <button
                type="button"
                style={chip(axes.adjustY)}
                onClick={() => toggleAxis('adjustY')}
                title="勾选：允许自动上下对齐（修改 Y）；取消：保留原 Y 不动"
              >
                {`${axes.adjustY ? '✓ ' : ''}Y 上下`}
              </button>
              <button
                type="button"
                style={chip(axes.adjustZoom)}
                onClick={() => toggleAxis('adjustZoom')}
                title="勾选：允许自动放大特写（修改缩放）；取消：绝不放大，按原尺寸算位置"
              >
                {`${axes.adjustZoom ? '✓ ' : ''}缩放尺寸`}
              </button>
            </div>
          </div>

          {/* 1. 构图风格 */}
          <div style={{ opacity: axes.adjustZoom ? 1 : 0.48 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 10.5,
                color: '#94a3b8',
                marginBottom: 4,
              }}
            >
              <span>构图风格</span>
              {!axes.adjustZoom && (
                <span style={{ fontSize: 9.5, color: '#fbbf24' }}>未勾选缩放，保持原尺寸</span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              {PRESET_OPTIONS.map((p) => (
                <button
                  key={p}
                  type="button"
                  style={chip(preset === p)}
                  title={FACE_FRAMING_PRESETS[p].desc}
                  onClick={() => setPreset(p)}
                >
                  {FACE_FRAMING_PRESETS[p].label}
                </button>
              ))}
            </div>
          </div>

          {/* 2. 脸部纵向落位（Y 轴）+ 自动避让标题卡 */}
          <div
            style={{
              padding: '7px 8px',
              borderRadius: 6,
              background: 'rgba(255,255,255,0.03)',
              border: '1px solid rgba(148,163,184,0.14)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              opacity: axes.adjustY ? 1 : 0.48,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                脸部纵向位置（Y 轴）{!axes.adjustY ? ' · 未勾选' : ''}
              </span>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: '#7dd3fc' }}>{yPct}%</span>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              {Y_PRESETS.map((yp) => (
                <button
                  key={yp.value}
                  type="button"
                  style={chip(Math.abs(targetYRatio - yp.value) < 0.015)}
                  title={yp.tip}
                  onClick={() => setTargetYRatio(yp.value)}
                >
                  {yp.label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 9.5, color: '#64748b', whiteSpace: 'nowrap' }}>偏上</span>
              <input
                type="range"
                min={Math.round(FACE_Y_RATIO_MIN * 100)}
                max={Math.round(FACE_Y_RATIO_MAX * 100)}
                step={1}
                value={yPct}
                onChange={(e) => setTargetYRatio(Number(e.target.value) / 100)}
                style={{ flex: 1, accentColor: '#38bdf8', cursor: 'pointer' }}
              />
              <span style={{ fontSize: 9.5, color: '#64748b', whiteSpace: 'nowrap' }}>偏下</span>
            </div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 10.5,
                color: '#cbd5e1',
                cursor: 'pointer',
                userSelect: 'none',
              }}
              title="自动检测当前任务标题卡盖住副视频顶部的高度，先扣掉遮挡区再按上面百分比居中，避免压额头"
            >
              <input
                type="checkbox"
                checked={avoidTitleCard}
                onChange={(e) => setAvoidTitleCard(e.target.checked)}
                style={{ width: 13, height: 13, accentColor: '#38bdf8', cursor: 'pointer' }}
              />
              <span>自动避让标题卡（扣除压屏区域后居中）</span>
            </label>
          </div>

          {/* 3. 追脸对象 */}
          <div>
            <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 4 }}>追脸对象</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
              {TARGET_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  style={chip(mode === o.value)}
                  title={o.desc}
                  onClick={() => {
                    setMode(o.value);
                    writeLs(MODE_KEY, o.value);
                  }}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 9.5, color: '#64748b', marginTop: 3 }}>
              {TARGET_OPTIONS.find((o) => o.value === mode)?.desc}
            </div>
          </div>

          {/* 4. 作用范围 */}
          <div>
            <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 4 }}>作用范围</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
              {scopeOptions.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  disabled={o.disabled}
                  style={{
                    ...chip(scope === o.value),
                    opacity: o.disabled ? 0.4 : 1,
                    cursor: o.disabled ? 'not-allowed' : 'pointer',
                  }}
                  onClick={() => {
                    setScope(o.value);
                    writeLs(SCOPE_KEY, o.value);
                  }}
                >
                  {`${o.label} (${o.count})`}
                </button>
              ))}
            </div>
          </div>

          {/* 5. 执行批量追脸 */}
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={Boolean(busy) || targetRows.length === 0}
            style={{
              height: 28,
              borderRadius: 5,
              border: 'none',
              background: targetRows.length === 0 ? '#334155' : 'linear-gradient(135deg, #0284c7, #2563eb)',
              color: '#fff',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: targetRows.length === 0 ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
            }}
          >
            <ScanFace size={12} />
            {`开始追脸 · ${targetRows.length} 个任务`}
          </button>

          {/* 6. 追后即时微调（无需重检，点一次直接推全部目标任务） */}
          <div
            style={{
              borderTop: '1px solid rgba(148,163,184,0.16)',
              paddingTop: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, color: '#94a3b8' }}>追后批量微调（即时生效）</span>
              {nudgeTip && <span style={{ fontSize: 9.5, color: '#34d399' }}>{nudgeTip}</span>}
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                style={nudgeBtnStyle}
                disabled={targetRows.length === 0 || Boolean(busy)}
                title="画面中人脸整体向下移（多露额头，每次约 5%）"
                onClick={() => handleNudge('↓ 脸下移', { deltaScreenY: 5 })}
              >
                <ArrowDown size={10} />
                <span>脸下移</span>
              </button>
              <button
                type="button"
                style={nudgeBtnStyle}
                disabled={targetRows.length === 0 || Boolean(busy)}
                title="画面中人脸整体向上移（每次约 5%）"
                onClick={() => handleNudge('↑ 脸上移', { deltaScreenY: -5 })}
              >
                <ArrowUp size={10} />
                <span>脸上移</span>
              </button>
              <button
                type="button"
                style={nudgeBtnStyle}
                disabled={targetRows.length === 0 || Boolean(busy)}
                title="整体缩小一点，视野退远（-0.1×）"
                onClick={() => handleNudge('-0.1× 退远', { deltaZoom: -0.1 })}
              >
                <Minus size={10} />
                <span>0.1×</span>
              </button>
              <button
                type="button"
                style={nudgeBtnStyle}
                disabled={targetRows.length === 0 || Boolean(busy)}
                title="整体放大一点，特写更近（+0.1×）"
                onClick={() => handleNudge('+0.1× 拉近', { deltaZoom: 0.1 })}
              >
                <Plus size={10} />
                <span>0.1×</span>
              </button>
              <button
                type="button"
                style={{
                  ...nudgeBtnStyle,
                  flex: '0 0 auto',
                  padding: '0 6px',
                  color: '#fbbf24',
                  borderColor: 'rgba(251, 191, 36, 0.35)',
                }}
                disabled={targetRows.length === 0 || Boolean(busy)}
                title="一键把目标视频的缩放恢复回 1.0× 原尺寸（保留当前 XY 位置，支持 Ctrl+Z 撤销）"
                onClick={() => handleNudge('1.0× 复原尺寸', { resetZoom: true })}
              >
                1×
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: 9.5, color: '#64748b', lineHeight: 1.4, flex: 1 }}>
              未检测到人脸的视频保持原取景不变；微调支持 Ctrl+Z 撤销。
            </div>
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={Boolean(busy)}
              style={{
                flexShrink: 0,
                padding: '3px 7px',
                fontSize: 10,
                fontWeight: 600,
                borderRadius: 4,
                border: '1px solid rgba(148, 163, 184, 0.28)',
                background: 'rgba(255,255,255,0.04)',
                color: '#cbd5e1',
                cursor: busy ? 'not-allowed' : 'pointer',
                whiteSpace: 'nowrap',
              }}
              title="清除浏览器里保存的旧追脸设置与缓存，恢复为「大头特写 0.58 · X/Y/缩放全开 · 正中 50% · 关闭避让标题卡」"
            >
              恢复默认
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
