import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';

export const VIEWPORT_ZOOM_MIN = 0.45;
export const VIEWPORT_ZOOM_MAX = 2.6;
const PRESET_ZOOMS = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5];

export function clampViewportZoom(z: number): number {
  return Math.max(VIEWPORT_ZOOM_MIN, Math.min(VIEWPORT_ZOOM_MAX, Math.round(z * 100) / 100));
}

export interface PreviewViewportZoomBarProps {
  zoom: number;
  isAutoFit?: boolean;
  onChangeZoom: (next: number) => void;
  onFitZoom: () => void;
}

/**
 * 预览画布视图缩放控制条（固定悬浮在预览区右下角，方便精细调整小窗口与覆层）
 */
export const PreviewViewportZoomBar: React.FC<PreviewViewportZoomBarProps> = ({
  zoom,
  isAutoFit = false,
  onChangeZoom,
  onFitZoom,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (hostRef.current && !hostRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const pct = Math.round(zoom * 100);
  const btnStyle: React.CSSProperties = {
    height: 22,
    minWidth: 22,
    padding: '0 5px',
    borderRadius: 4,
    border: 'none',
    background: 'transparent',
    color: '#cbd5e1',
    fontSize: 10.5,
    fontWeight: 700,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  };

  return (
    <div
      ref={hostRef}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        right: 12,
        bottom: 12,
        zIndex: 60,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        padding: '3px 4px',
        borderRadius: 7,
        background: 'rgba(13, 17, 34, 0.9)',
        border: '1px solid rgba(148, 163, 184, 0.25)',
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.55)',
        backdropFilter: 'blur(6px)',
        userSelect: 'none',
      }}
      title="画布视图缩放（仅放大预览视野方便精细操作，不影响导出分辨率；支持 Ctrl+滚轮缩放、中键拖拽平移）"
    >
      <button
        type="button"
        style={{ ...btnStyle, opacity: zoom <= VIEWPORT_ZOOM_MIN ? 0.35 : 1 }}
        disabled={zoom <= VIEWPORT_ZOOM_MIN}
        onClick={() => onChangeZoom(clampViewportZoom(zoom - 0.15))}
        title="缩小视图 (Ctrl + -)"
      >
        <Minus size={11} />
      </button>

      <button
        type="button"
        style={{
          ...btnStyle,
          minWidth: 42,
          color: pct === 100 ? '#cbd5e1' : '#7dd3fc',
          background: menuOpen ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255,255,255,0.04)',
          fontVariantNumeric: 'tabular-nums',
        }}
        onClick={() => setMenuOpen((v) => !v)}
        onDoubleClick={() => {
          setMenuOpen(false);
          onChangeZoom(1.0);
        }}
        title="点击选择缩放比例，双击恢复 100% (Ctrl + 0)"
      >
        {pct}%
      </button>

      <button
        type="button"
        style={{ ...btnStyle, opacity: zoom >= VIEWPORT_ZOOM_MAX ? 0.35 : 1 }}
        disabled={zoom >= VIEWPORT_ZOOM_MAX}
        onClick={() => onChangeZoom(clampViewportZoom(zoom + 0.15))}
        title="放大视图 (Ctrl + +)"
      >
        <Plus size={11} />
      </button>

      <span style={{ width: 1, height: 14, background: 'rgba(255,255,255,0.12)', margin: '0 2px' }} />

      <button
        type="button"
        style={{
          ...btnStyle,
          padding: '0 6px',
          color: isAutoFit ? '#e0f2fe' : '#7dd3fc',
          background: isAutoFit ? 'rgba(56, 189, 248, 0.28)' : 'rgba(56, 189, 248, 0.12)',
          border: isAutoFit ? '1px solid #38bdf8' : '1px solid rgba(56, 189, 248, 0.32)',
        }}
        onClick={() => {
          setMenuOpen(false);
          onFitZoom();
        }}
        title="自适应当前预览区最大无滚动视野（窗口变化时自动跟随）"
      >
        <Maximize2 size={10.5} />
        <span>适应</span>
      </button>

      {menuOpen && (
        <div
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 6px)',
            right: 0,
            width: 148,
            padding: 5,
            borderRadius: 7,
            background: '#0d1020',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.75)',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
            {PRESET_ZOOMS.map((z) => {
              const active = Math.abs(zoom - z) < 0.03;
              return (
                <button
                  key={z}
                  type="button"
                  onClick={() => {
                    onChangeZoom(z);
                    setMenuOpen(false);
                  }}
                  style={{
                    height: 22,
                    borderRadius: 4,
                    border: active ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.08)',
                    background: active ? 'rgba(56, 189, 248, 0.22)' : 'rgba(255,255,255,0.03)',
                    color: active ? '#e0f2fe' : '#cbd5e1',
                    fontSize: 10.5,
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {Math.round(z * 100)}%
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                onFitZoom();
                setMenuOpen(false);
              }}
              style={{
                height: 22,
                borderRadius: 4,
                border: '1px solid rgba(56, 189, 248, 0.4)',
                background: 'rgba(56, 189, 248, 0.14)',
                color: '#7dd3fc',
                fontSize: 10.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              适应窗口
            </button>
          </div>
          <div
            style={{
              marginTop: 4,
              paddingTop: 4,
              borderTop: '1px solid rgba(255,255,255,0.08)',
              fontSize: 9.5,
              color: '#64748b',
              lineHeight: 1.4,
            }}
          >
            Ctrl+滚轮 缩放视图
            <br />
            中键/拖黑底 平移画布
          </div>
        </div>
      )}
    </div>
  );
};
