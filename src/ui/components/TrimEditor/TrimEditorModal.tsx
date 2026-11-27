import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Scissors,
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Repeat,
} from 'lucide-react';

/* ------------------------------------------------------------------ */
/* 时间解析 / 格式化                                                   */
/* ------------------------------------------------------------------ */

/** 解析 "5.2" / "1:30.5" / "01:02:03"；空串返回 null，非法返回 NaN */
export function parseTimeInput(raw: string): number | null {
  const t = raw.trim().replace(/s$/i, '').replace('：', ':');
  if (!t) return null;
  const parts = t.split(':');
  if (parts.length > 3 || parts.some((p) => p.trim() === '' || isNaN(Number(p)))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

/** 秒 → "m:ss.ss" */
export function formatTime(sec: number | null | undefined): string {
  if (sec == null || !isFinite(sec)) return '--:--';
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(2).padStart(5, '0')}`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/* ------------------------------------------------------------------ */
/* 时间输入框：失焦 / 回车时提交                                         */
/* ------------------------------------------------------------------ */

const TimeField: React.FC<{
  value: number;
  onCommit: (v: number) => void;
  accent: string;
  placeholder?: string;
}> = ({ value, onCommit, accent, placeholder }) => {
  const [draft, setDraft] = useState(formatTime(value));
  const [editing, setEditing] = useState(false);
  const [bad, setBad] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(formatTime(value));
  }, [value, editing]);

  const commit = () => {
    const v = parseTimeInput(draft);
    if (v === null || isNaN(v)) {
      setBad(v !== null);
      setDraft(formatTime(value));
    } else {
      setBad(false);
      onCommit(v);
    }
    setEditing(false);
  };

  return (
    <input
      type="text"
      value={draft}
      placeholder={placeholder}
      onFocus={(e) => {
        setEditing(true);
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          e.stopPropagation();
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      title="支持 5.2 或 1:30.5 格式"
      style={{
        width: 84,
        height: 26,
        textAlign: 'center',
        fontSize: 12,
        fontFamily: 'ui-monospace, Consolas, monospace',
        fontWeight: 700,
        color: '#fff',
        background: '#0a0a1a',
        border: `1px solid ${bad ? '#ef4444' : accent + '66'}`,
        borderRadius: 4,
      }}
    />
  );
};

/* ------------------------------------------------------------------ */
/* 主组件                                                              */
/* ------------------------------------------------------------------ */

export interface TrimExtraAction {
  label: string;
  title?: string;
  onClick: (start: number | null, end: number | null) => void;
}

export interface TrimEditorModalProps {
  src: string;
  label: string;
  accentColor?: string;
  trimStart: number | null | undefined;
  trimEnd: number | null | undefined;
  sourceDuration?: number;
  fps?: number;
  onSave: (start: number | null, end: number | null) => void;
  onClose: () => void;
  extraActions?: TrimExtraAction[];
}

type DragKind = 'in' | 'out' | 'head' | null;

export const TrimEditorModal: React.FC<TrimEditorModalProps> = ({
  src,
  label,
  accentColor = '#fbbf24',
  trimStart,
  trimEnd,
  sourceDuration,
  fps = 30,
  onSave,
  onClose,
  extraActions,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  const [duration, setDuration] = useState<number>(sourceDuration && sourceDuration > 0 ? sourceDuration : 0);
  const [inT, setInT] = useState<number>(Math.max(0, trimStart ?? 0));
  const [outT, setOutT] = useState<number | null>(trimEnd ?? null); // null = 到结尾
  const [cur, setCur] = useState<number>(Math.max(0, trimStart ?? 0));
  const [playing, setPlaying] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [loopPreview, setLoopPreview] = useState(false);
  const [rate, setRate] = useState(1);
  const [drag, setDrag] = useState<DragKind>(null);
  const [error, setError] = useState<string | null>(null);

  const effOut = outT != null ? outT : duration;
  const selDur = Math.max(0, effOut - inT);
  const frame = 1 / Math.max(1, fps);

  // 用 ref 保存最新值，供 rAF / 键盘回调读取
  const stateRef = useRef({ inT, effOut, previewing, loopPreview, duration });
  stateRef.current = { inT, effOut, previewing, loopPreview, duration };

  /* ---------------- 视频控制 ---------------- */

  const seek = useCallback((t: number) => {
    const v = videoRef.current;
    const d = stateRef.current.duration;
    const target = clamp(t, 0, d > 0 ? d : t);
    if (v) v.currentTime = Math.max(0.001, target);
    setCur(target);
  }, []);

  const stopLoop = () => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  };

  const tick = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const { inT: i, effOut: o, previewing: pv, loopPreview: lp } = stateRef.current;
    setCur(v.currentTime);
    if (pv && o > i && v.currentTime >= o - 0.03) {
      if (lp) {
        v.currentTime = Math.max(0.001, i);
      } else {
        v.pause();
        v.currentTime = o;
        setCur(o);
        setPreviewing(false);
        return;
      }
    }
    if (!v.paused) rafRef.current = requestAnimationFrame(tick);
  }, []);

  const play = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.play().catch(() => {});
  }, []);

  const pause = useCallback(() => {
    videoRef.current?.pause();
    setPreviewing(false);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) play();
    else pause();
  }, [play, pause]);

  const previewSelection = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const { inT: i } = stateRef.current;
    v.currentTime = Math.max(0.001, i);
    setPreviewing(true);
    v.play().catch(() => {});
  }, []);

  const stepFrame = useCallback(
    (dir: number, big = false) => {
      const v = videoRef.current;
      if (!v) return;
      v.pause();
      setPreviewing(false);
      seek(v.currentTime + dir * (big ? 1 : frame));
    },
    [frame, seek]
  );

  const markIn = useCallback(() => {
    const v = videoRef.current;
    const t = v ? v.currentTime : cur;
    const { effOut: o } = stateRef.current;
    setInT(round2(clamp(t, 0, Math.max(0, o - 0.1))));
    setError(null);
  }, [cur]);

  const markOut = useCallback(() => {
    const v = videoRef.current;
    const t = v ? v.currentTime : cur;
    const { inT: i, duration: d } = stateRef.current;
    const next = round2(clamp(t, i + 0.1, d > 0 ? d : t));
    setOutT(d > 0 && next >= d - 0.02 ? null : next);
    setError(null);
  }, [cur]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }, [rate]);

  useEffect(() => () => stopLoop(), []);

  /* ---------------- 时间轴拖拽 ---------------- */

  const timeFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || duration <= 0) return 0;
    const r = el.getBoundingClientRect();
    return clamp((clientX - r.left) / r.width, 0, 1) * duration;
  };

  const applyDrag = (kind: DragKind, t: number) => {
    if (kind === 'in') {
      const v = round2(clamp(t, 0, Math.max(0, effOut - 0.1)));
      setInT(v);
      seek(v);
    } else if (kind === 'out') {
      const v = round2(clamp(t, inT + 0.1, duration));
      setOutT(v >= duration - 0.02 ? null : v);
      seek(v);
    } else if (kind === 'head') {
      seek(t);
    }
  };

  const onTrackPointerDown = (e: React.PointerEvent, kind: DragKind) => {
    e.preventDefault();
    e.stopPropagation();
    if (duration <= 0) return;
    videoRef.current?.pause();
    setPreviewing(false);
    setDrag(kind);
    setError(null);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    applyDrag(kind, timeFromClientX(e.clientX));
  };

  const onTrackPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    applyDrag(drag, timeFromClientX(e.clientX));
  };

  const onTrackPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    setDrag(null);
  };

  /* ---------------- 保存 ---------------- */

  const computeResult = (): { start: number | null; end: number | null } | null => {
    if (duration > 0 && inT >= duration - 0.1) {
      setError('入点超出素材时长');
      return null;
    }
    if (effOut > 0 && effOut - inT < 0.1) {
      setError('出点必须比入点晚至少 0.1 秒');
      return null;
    }
    const start = inT <= 0.005 ? null : round2(inT);
    const end = outT == null || (duration > 0 && outT >= duration - 0.02) ? null : round2(outT);
    return { start, end };
  };

  const handleSave = () => {
    const r = computeResult();
    if (!r) return;
    onSave(r.start, r.end);
    onClose();
  };

  /* ---------------- 快捷键 ---------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inField = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (inField) return;
      const k = e.key.toLowerCase();
      let handled = true;
      if (e.key === ' ') togglePlay();
      else if (k === 'i') markIn();
      else if (k === 'o') markOut();
      else if (e.key === 'ArrowLeft') stepFrame(-1, e.shiftKey);
      else if (e.key === 'ArrowRight') stepFrame(1, e.shiftKey);
      else if (k === 'p') previewSelection();
      else if (e.key === 'Enter') handleSave();
      else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [togglePlay, markIn, markOut, stepFrame, previewSelection, inT, outT, duration]);

  /* ---------------- 渲染 ---------------- */

  const pct = (t: number) => (duration > 0 ? clamp((t / duration) * 100, 0, 100) : 0);
  const inPct = pct(inT);
  const outPct = duration > 0 ? pct(effOut) : 100;
  const curPct = pct(cur);
  const ticks = duration > 0 ? Array.from({ length: 6 }, (_, i) => (duration * i) / 5) : [];

  const btn = (active = false): React.CSSProperties => ({
    height: 28,
    minWidth: 28,
    padding: '0 8px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    fontSize: 11.5,
    fontWeight: 600,
    color: active ? '#0a0a1a' : '#e2e8f0',
    background: active ? accentColor : 'rgba(255,255,255,0.06)',
    border: `1px solid ${active ? accentColor : 'rgba(255,255,255,0.12)'}`,
    borderRadius: 5,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  });

  const presets: Array<{ label: string; s: number; e: number | null }> = [
    { label: '前3秒', s: 0, e: 3 },
    { label: '前5秒', s: 0, e: 5 },
    { label: '前8秒', s: 0, e: 8 },
    { label: '跳过前2秒', s: 2, e: null },
    { label: '↺ 全长', s: 0, e: null },
  ];

  const modal = (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        background: 'rgba(2, 2, 12, 0.72)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'default',
      }}
    >
      <div
        style={{
          width: 680,
          maxWidth: '94vw',
          maxHeight: '94vh',
          overflowY: 'auto',
          background: '#12122a',
          border: '1px solid #33335e',
          borderRadius: 10,
          boxShadow: '0 20px 60px rgba(0,0,0,0.8)',
          color: '#e2e8f0',
          fontSize: 12,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* 头部 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 14px',
            borderBottom: '1px solid #23234b',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <Scissors size={15} color={accentColor} />
            <span style={{ fontWeight: 700, fontSize: 13, color: accentColor }}>截取片段 · {label}</span>
            <span
              style={{ fontSize: 11, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title={src}
            >
              {src.split(/[\\/]/).pop()}
            </span>
          </div>
          <button type="button" className="ghost" onClick={onClose} style={{ padding: 4, color: '#94a3b8' }} title="关闭 (Esc)">
            <X size={15} />
          </button>
        </div>

        {/* 视频 */}
        <div style={{ background: '#000', display: 'flex', justifyContent: 'center', position: 'relative' }}>
          <video
            ref={videoRef}
            src={`/media?path=${encodeURIComponent(src)}`}
            preload="auto"
            playsInline
            onClick={togglePlay}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
              v.playbackRate = rate;
              v.currentTime = Math.max(0.001, stateRef.current.inT);
            }}
            onPlay={() => {
              setPlaying(true);
              stopLoop();
              rafRef.current = requestAnimationFrame(tick);
            }}
            onPause={(e) => {
              setPlaying(false);
              setCur(e.currentTarget.currentTime);
              stopLoop();
            }}
            onSeeked={(e) => {
              if (e.currentTarget.paused) setCur(e.currentTarget.currentTime);
            }}
            style={{ width: '100%', maxHeight: 380, objectFit: 'contain', cursor: 'pointer', display: 'block' }}
          />
          {previewing && (
            <div
              style={{
                position: 'absolute',
                top: 8,
                left: 8,
                padding: '2px 8px',
                fontSize: 11,
                fontWeight: 700,
                borderRadius: 4,
                background: accentColor,
                color: '#0a0a1a',
                pointerEvents: 'none',
              }}
            >
              ▶ 预览选区{loopPreview ? ' (循环)' : ''}
            </div>
          )}
        </div>

        <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* 时间轴 */}
          <div>
            <div
              ref={trackRef}
              onPointerDown={(e) => onTrackPointerDown(e, 'head')}
              onPointerMove={onTrackPointerMove}
              onPointerUp={onTrackPointerUp}
              style={{
                position: 'relative',
                height: 34,
                borderRadius: 5,
                background: 'rgba(255,255,255,0.06)',
                cursor: duration > 0 ? 'pointer' : 'default',
                userSelect: 'none',
                touchAction: 'none',
              }}
              title="点击/拖动定位播放头；拖动两侧手柄设置入点、出点"
            >
              {/* 选区 */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${inPct}%`,
                  width: `${Math.max(0, outPct - inPct)}%`,
                  background: `${accentColor}38`,
                  borderTop: `2px solid ${accentColor}`,
                  borderBottom: `2px solid ${accentColor}`,
                  boxSizing: 'border-box',
                  pointerEvents: 'none',
                }}
              />
              {/* 入点手柄 */}
              {(['in', 'out'] as const).map((kind) => {
                const p = kind === 'in' ? inPct : outPct;
                return (
                  <div
                    key={kind}
                    onPointerDown={(e) => onTrackPointerDown(e, kind)}
                    onPointerMove={onTrackPointerMove}
                    onPointerUp={onTrackPointerUp}
                    style={{
                      position: 'absolute',
                      top: -3,
                      bottom: -3,
                      left: `calc(${p}% - ${kind === 'in' ? 0 : 10}px)`,
                      width: 10,
                      background: accentColor,
                      borderRadius: kind === 'in' ? '4px 0 0 4px' : '0 4px 4px 0',
                      cursor: 'ew-resize',
                      zIndex: 3,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: drag === kind ? `0 0 8px ${accentColor}` : 'none',
                    }}
                    title={kind === 'in' ? '拖动设置入点 (I)' : '拖动设置出点 (O)'}
                  >
                    <div style={{ width: 2, height: 12, background: 'rgba(0,0,0,0.5)', borderRadius: 1 }} />
                  </div>
                );
              })}
              {/* 播放头 */}
              {duration > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    top: -6,
                    bottom: -6,
                    left: `calc(${curPct}% - 1px)`,
                    width: 2,
                    background: '#fff',
                    boxShadow: '0 0 4px rgba(0,0,0,0.8)',
                    zIndex: 4,
                    pointerEvents: 'none',
                  }}
                />
              )}
            </div>
            {/* 刻度 */}
            <div style={{ position: 'relative', height: 14, marginTop: 4 }}>
              {ticks.map((t, i) => (
                <span
                  key={i}
                  style={{
                    position: 'absolute',
                    left: `${pct(t)}%`,
                    transform: i === 0 ? 'none' : i === ticks.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)',
                    fontSize: 9.5,
                    color: '#64748b',
                    fontFamily: 'ui-monospace, Consolas, monospace',
                  }}
                >
                  {formatTime(t)}
                </span>
              ))}
              {duration <= 0 && <span style={{ fontSize: 10, color: '#64748b' }}>正在读取素材时长…</span>}
            </div>
          </div>

          {/* 播放控制 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" style={btn()} onClick={() => seek(inT)} title="跳到入点">
              <SkipBack size={13} />
            </button>
            <button type="button" style={btn()} onClick={() => stepFrame(-1)} title="上一帧 (←)，Shift+← 后退 1 秒">
              <ChevronLeft size={14} />
            </button>
            <button type="button" style={{ ...btn(true), minWidth: 40 }} onClick={togglePlay} title="播放 / 暂停 (空格)">
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <button type="button" style={btn()} onClick={() => stepFrame(1)} title="下一帧 (→)，Shift+→ 前进 1 秒">
              <ChevronRight size={14} />
            </button>
            <button type="button" style={btn()} onClick={() => seek(effOut)} title="跳到出点">
              <SkipForward size={13} />
            </button>

            <span
              style={{
                marginLeft: 4,
                fontFamily: 'ui-monospace, Consolas, monospace',
                fontSize: 12,
                color: '#cbd5e1',
              }}
            >
              {formatTime(cur)} <span style={{ color: '#475569' }}>/ {formatTime(duration)}</span>
            </span>

            <div style={{ flex: 1 }} />

            <select
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
              style={{ height: 28, fontSize: 11, background: '#0a0a1a', color: '#e2e8f0', border: '1px solid #33335e', borderRadius: 5 }}
              title="播放倍速"
            >
              {[0.5, 1, 1.5, 2].map((r) => (
                <option key={r} value={r}>
                  {r}x
                </option>
              ))}
            </select>
            <button
              type="button"
              style={btn(loopPreview)}
              onClick={() => setLoopPreview((x) => !x)}
              title="预览选区时循环播放"
            >
              <Repeat size={13} />
            </button>
            <button
              type="button"
              style={{ ...btn(), borderColor: accentColor, color: accentColor }}
              onClick={previewSelection}
              title="从入点播放到出点 (P)"
            >
              <Play size={12} /> 预览选区
            </button>
          </div>

          {/* 入点 / 出点 */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr auto',
              gap: 10,
              alignItems: 'center',
              background: 'rgba(0,0,0,0.25)',
              border: '1px solid rgba(255,255,255,0.06)',
              borderRadius: 6,
              padding: '8px 10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, color: '#94a3b8', width: 28 }}>入点</span>
              <TimeField
                value={inT}
                accent={accentColor}
                onCommit={(v) => {
                  setInT(round2(clamp(v, 0, Math.max(0, effOut - 0.1))));
                  setError(null);
                }}
              />
              <button type="button" style={btn()} onClick={markIn} title="把当前播放位置设为入点 (I)">
                <MapPin size={12} /> I
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, color: '#94a3b8', width: 28 }}>出点</span>
              <TimeField
                value={effOut}
                accent={accentColor}
                onCommit={(v) => {
                  const next = round2(clamp(v, inT + 0.1, duration > 0 ? duration : v));
                  setOutT(duration > 0 && next >= duration - 0.02 ? null : next);
                  setError(null);
                }}
              />
              <button type="button" style={btn()} onClick={markOut} title="把当前播放位置设为出点 (O)">
                <MapPin size={12} /> O
              </button>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 10, color: '#64748b' }}>选区时长</div>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#10b981', fontFamily: 'ui-monospace, Consolas, monospace' }}>
                {selDur > 0 ? `${selDur.toFixed(2)}s` : '--'}
              </div>
            </div>
          </div>

          {/* 快捷 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10.5, color: '#64748b', marginRight: 2 }}>快捷：</span>
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                className="ghost"
                onClick={() => {
                  setInT(p.s);
                  setOutT(p.e != null && duration > 0 && p.e >= duration ? null : p.e);
                  setError(null);
                  seek(p.s);
                }}
                style={{
                  padding: '2px 8px',
                  fontSize: 10.5,
                  borderRadius: 4,
                  border: '1px solid rgba(255,255,255,0.1)',
                  background: 'rgba(255,255,255,0.04)',
                  color: '#cbd5e1',
                  cursor: 'pointer',
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div style={{ fontSize: 10, color: '#475569', lineHeight: 1.5 }}>
            快捷键：空格 播放/暂停 · I / O 设入点/出点 · ← → 逐帧（Shift 为 1 秒）· P 预览选区 · Enter 保存 · Esc 关闭
          </div>
        </div>

        {/* 底部 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '10px 14px',
            borderTop: '1px solid #23234b',
          }}
        >
          <span style={{ fontSize: 11, color: '#f87171', minHeight: 14 }}>{error ? `⚠ ${error}` : ''}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ghost" style={{ padding: '5px 12px', fontSize: 12, color: '#94a3b8' }} onClick={onClose}>
              取消
            </button>
            {extraActions?.map((a) => (
              <button
                key={a.label}
                type="button"
                title={a.title}
                onClick={() => {
                  const r = computeResult();
                  if (!r) return;
                  a.onClick(r.start, r.end);
                  onClose();
                }}
                style={{
                  padding: '5px 12px',
                  fontSize: 12,
                  background: 'rgba(168, 85, 247, 0.2)',
                  border: '1px solid rgba(168, 85, 247, 0.45)',
                  color: '#d8b4fe',
                  borderRadius: 5,
                  cursor: 'pointer',
                }}
              >
                {a.label}
              </button>
            ))}
            <button
              type="button"
              onClick={handleSave}
              style={{
                padding: '5px 16px',
                fontSize: 12,
                fontWeight: 700,
                background: accentColor,
                border: 'none',
                color: '#0a0a1a',
                borderRadius: 5,
                cursor: 'pointer',
              }}
              title="保存 (Enter)"
            >
              保存截取
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
};
