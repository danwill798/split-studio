import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Clock, ChevronDown, Check } from 'lucide-react';
import { useStore } from '../../store/index.js';
import type { Row } from '../../../shared/types.js';

const QUICK_START_SECS = [0, 5, 10, 15, 20, 30, 45, 60] as const;
const PANEL_WIDTH = 288;

export interface BatchWaTimingButtonProps {
  rows: Row[];
  selectedRowIds: string[];
}

/**
 * 多卡审核顶栏「邀约时间」统一控制器：
 * 一键将当前批次（或勾选行）中所有任务的邀约卡（waCard）出现时间与结束时间统一修改，
 * 自动跳过已锁定（🔒）任务，支持 Ctrl+Z 撤销。
 */
export const BatchWaTimingButton: React.FC<BatchWaTimingButtonProps> = ({ rows, selectedRowIds }) => {
  const batchUpdateWaCardTiming = useStore((s) => s.batchUpdateWaCardTiming);
  const [open, setOpen] = useState(false);
  const [startSec, setStartSec] = useState<number>(30);
  const [toEnd, setToEnd] = useState<boolean>(true);
  const [endSec, setEndSec] = useState<number>(45);
  const [tip, setTip] = useState<string>('');
  const [panelPos, setPanelPos] = useState<{ left: number; top: number }>({ left: 12, top: 64 });

  const hostRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const tipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePanelPosition = useCallback(() => {
    const el = hostRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 10;
    const left = Math.max(pad, Math.min(vw - PANEL_WIDTH - pad, rect.left));
    const top = Math.max(pad, Math.min(vh - 220, rect.bottom + 6));
    setPanelPos({ left, top });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePanelPosition();
  }, [open, updatePanelPosition]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (hostRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => updatePanelPosition();
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('resize', onResize);
    };
  }, [open, updatePanelPosition]);

  useEffect(() => {
    return () => {
      if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    };
  }, []);

  const targetCount = selectedRowIds.length > 0 ? selectedRowIds.length : rows.length;
  const targetScopeLabel = selectedRowIds.length > 0 ? `已选 ${selectedRowIds.length} 条` : `本批全部 ${rows.length} 条`;

  const applyTiming = (nextStart: number, nextToEnd: boolean, nextEnd: number) => {
    const safeStart = Math.max(0, Math.round((Number(nextStart) || 0) * 10) / 10);
    const safeEnd = nextToEnd ? null : Math.max(safeStart + 0.5, Math.round((Number(nextEnd) || safeStart + 10) * 10) / 10);
    const res = batchUpdateWaCardTiming({
      start: safeStart,
      end: safeEnd,
      rowIds: selectedRowIds.length > 0 ? selectedRowIds : undefined,
    });
    const suffix = res.skippedLocked > 0 ? `（跳过${res.skippedLocked}锁定）` : '';
    const timeLabel = safeEnd === null ? `${safeStart}s→结尾` : `${safeStart}–${safeEnd}s`;
    const msg =
      res.updatedRows > 0
        ? `已改 ${res.updatedRows} 条 · ${timeLabel}${suffix}`
        : res.skippedLocked > 0
          ? `均已锁定（跳过 ${res.skippedLocked} 条）`
          : '当前范围未找到邀约卡';
    setTip(msg);
    if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    tipTimerRef.current = setTimeout(() => setTip(''), 3500);
    setOpen(false);
  };

  return (
    <div ref={hostRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="ghost"
        style={{
          height: 24,
          padding: '0 8px',
          borderRadius: 4,
          background: open ? 'rgba(56, 189, 248, 0.24)' : 'rgba(56, 189, 248, 0.13)',
          border: '1px solid rgba(56, 189, 248, 0.38)',
          color: '#38bdf8',
          fontSize: 10.5,
          fontWeight: 600,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
        title="统一修改当前批次（或勾选任务）中所有邀约卡的出现时间与结束时间"
      >
        <Clock size={11} />
        <span>{tip || '邀约时间'}</span>
        <ChevronDown size={10} style={{ opacity: 0.75 }} />
      </button>

      {open && (
        <div
          ref={popoverRef}
          style={{
            position: 'fixed',
            left: panelPos.left,
            top: panelPos.top,
            width: PANEL_WIDTH,
            zIndex: 1200,
            background: '#0f1629',
            border: '1px solid rgba(56, 189, 248, 0.42)',
            borderRadius: 10,
            boxShadow: '0 14px 36px rgba(0, 0, 0, 0.65)',
            padding: 12,
            color: '#e2e8f0',
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontWeight: 700, color: '#38bdf8', fontSize: 12 }}>统一修改邀约卡出现时间</span>
            <span style={{ fontSize: 10.5, color: '#94a3b8' }}>{targetScopeLabel}</span>
          </div>

          <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 6 }}>快捷开始时间（点击选中）</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5, marginBottom: 10 }}>
            {QUICK_START_SECS.map((sec) => {
              const active = Math.abs(startSec - sec) < 0.05;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setStartSec(sec)}
                  style={{
                    height: 26,
                    borderRadius: 5,
                    border: active ? '1px solid #38bdf8' : '1px solid #263150',
                    background: active ? 'rgba(56, 189, 248, 0.22)' : '#141c33',
                    color: active ? '#e0f2fe' : '#cbd5e1',
                    fontSize: 11,
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {sec === 0 ? '立即 0s' : `${sec}s`}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <label style={{ fontSize: 11, color: '#cbd5e1', whiteSpace: 'nowrap' }}>开始时间 (秒)</label>
            <input
              type="number"
              min={0}
              max={600}
              step={1}
              value={startSec}
              onChange={(e) => {
                const v = Math.max(0, Number(e.target.value) || 0);
                setStartSec(v);
                if (!toEnd && endSec <= v) setEndSec(v + 10);
              }}
              style={{
                flex: 1,
                height: 28,
                padding: '0 8px',
                borderRadius: 5,
                border: '1px solid #2c3a5e',
                background: '#090e1c',
                color: '#f8fafc',
                fontSize: 12,
                fontWeight: 700,
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: toEnd ? 10 : 8 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 11, color: '#cbd5e1' }}>
              <input
                type="checkbox"
                checked={toEnd}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setToEnd(checked);
                  if (!checked && endSec <= startSec) setEndSec(startSec + 15);
                }}
              />
              <span>持续显示至视频结尾</span>
            </label>
          </div>

          {!toEnd && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <label style={{ fontSize: 11, color: '#cbd5e1', whiteSpace: 'nowrap' }}>结束时间 (秒)</label>
              <input
                type="number"
                min={startSec + 0.5}
                max={600}
                step={1}
                value={endSec}
                onChange={(e) => setEndSec(Math.max(startSec + 0.5, Number(e.target.value) || startSec + 10))}
                style={{
                  flex: 1,
                  height: 28,
                  padding: '0 8px',
                  borderRadius: 5,
                  border: '1px solid #2c3a5e',
                  background: '#090e1c',
                  color: '#f8fafc',
                  fontSize: 12,
                }}
              />
            </div>
          )}

          <button
            type="button"
            disabled={targetCount === 0}
            onClick={() => applyTiming(startSec, toEnd, endSec)}
            style={{
              width: '100%',
              height: 30,
              borderRadius: 6,
              border: '1px solid rgba(56, 189, 248, 0.5)',
              background: 'linear-gradient(135deg, #0284c7, #0ea5e9)',
              color: '#ffffff',
              fontSize: 12,
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              cursor: targetCount > 0 ? 'pointer' : 'not-allowed',
              opacity: targetCount > 0 ? 1 : 0.5,
            }}
          >
            <Check size={13} />
            <span>
              应用到 {targetScopeLabel}（{toEnd ? `${startSec}s→结尾` : `${startSec}–${endSec}s`}）
            </span>
          </button>

          <div style={{ marginTop: 6, fontSize: 10, color: '#64748b', lineHeight: 1.4 }}>
            自动跳过已锁定 🔒 的任务，支持 Ctrl+Z 一键撤销。
          </div>
        </div>
      )}
    </div>
  );
};
