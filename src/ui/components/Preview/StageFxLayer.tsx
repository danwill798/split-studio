import React, { useEffect, useRef } from 'react';
import { MediaInfo, ProjectDefaults, RenderSpec, Row } from '../../../shared/types.js';
import { isMediaImage } from '../../../shared/resolve.js';
import { computeStageLayer, StageSegmentSpec } from '../../../shared/stage-segments.js';

export interface StageFxLayerProps {
  spec: RenderSpec;
  activeRow: Row;
  defaults: ProjectDefaults;
  canvasW: number;
  canvasH: number;
  previewScale: number;
  previewTime: number;
  isPlaying: boolean;
  locked?: boolean;
  enhanceCss?: string;
  probeMap: Record<string, MediaInfo>;
  onUpdateRow: (rowId: string, patch: Partial<Row>) => void;
}

/**
 * 时序分段：开场 / 收尾全屏图层（预览）
 * - 与导出共用 computeStageLayer 几何算法（全屏 → 缩入槽位 / 槽位 → 放大全屏）
 * - 处于全屏阶段时，直接在画面上拖动 = 调整该段取景，滚轮 = 缩放（同步开启时改的是正文取景）
 * - 本图层静音，声音由槽位内的开场 / 收尾视频负责，避免双声道重叠
 */
export const StageFxLayer: React.FC<StageFxLayerProps> = (props) => {
  const fx = props.spec.stageFx;
  if (!fx) return null;
  return (
    <>
      {fx.intro && <StageSegmentLayer {...props} seg={fx.intro} />}
      {fx.outro && <StageSegmentLayer {...props} seg={fx.outro} />}
    </>
  );
};

const StageSegmentLayer: React.FC<StageFxLayerProps & { seg: StageSegmentSpec }> = ({
  seg,
  activeRow,
  defaults,
  canvasW,
  canvasH,
  previewScale,
  previewTime,
  isPlaying,
  locked,
  enhanceCss,
  probeMap,
  onUpdateRow,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  const state = computeStageLayer(seg, previewTime, canvasW, canvasH);
  const isImg = isMediaImage(seg.path, probeMap[seg.path] || seg.info);

  // 播放同步：图层可见时跟随时间线播放 / 定位，不可见时暂停
  useEffect(() => {
    const el = videoRef.current;
    if (!el || isImg) return;
    if (!state.visible) {
      if (!el.paused) el.pause();
      return;
    }
    const target = Math.max(0.001, state.mediaTime);
    const drift = Math.abs(el.currentTime - target);
    if (isPlaying) {
      if (drift > 0.3) el.currentTime = target;
      if (el.paused) el.play().catch(() => {});
    } else {
      if (!el.paused) el.pause();
      if (drift > 0.04) el.currentTime = target;
    }
  }, [state.visible, state.mediaTime, isPlaying, isImg]);

  const sync = (activeRow.stageFramingSync ?? defaults.stageFramingSync ?? true) !== false;
  const framingKey: 'shortFraming' | 'introFraming' | 'outroFraming' = sync
    ? 'shortFraming'
    : seg.kind === 'intro'
    ? 'introFraming'
    : 'outroFraming';
  const curFraming = {
    focusX: activeRow[framingKey]?.focusX ?? activeRow.shortFraming?.focusX ?? defaults.shortFraming.focusX,
    focusY: activeRow[framingKey]?.focusY ?? activeRow.shortFraming?.focusY ?? defaults.shortFraming.focusY,
    zoom: activeRow[framingKey]?.zoom ?? activeRow.shortFraming?.zoom ?? defaults.shortFraming.zoom,
  };

  const t = seg.transform;
  const ps = previewScale;
  const scaleX = state.rect.w / canvasW;
  const scaleY = state.rect.h / canvasH;
  const interactive = state.visible && state.isFull && !locked;
  const segName = seg.kind === 'intro' ? '开场' : '收尾';

  const mediaStyle: React.CSSProperties = {
    position: 'absolute',
    width: t.scaledW * ps,
    height: t.scaledH * ps,
    left: -t.cropX * ps,
    top: -t.cropY * ps,
    objectFit: 'cover',
    pointerEvents: 'none',
    ...(enhanceCss ? { filter: enhanceCss } : {}),
  };

  return (
    <div
      onPointerDown={(e) => {
        if (!interactive) return;
        e.preventDefault();
        e.stopPropagation();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        dragRef.current = { x: e.clientX, y: e.clientY, fx: curFraming.focusX, fy: curFraming.focusY };
      }}
      onPointerMove={(e) => {
        const d = dragRef.current;
        if (!d) return;
        const nx = Math.max(0, Math.min(100, Math.round(d.fx - (e.clientX - d.x) * 0.4)));
        const ny = Math.max(0, Math.min(100, Math.round(d.fy - (e.clientY - d.y) * 0.4)));
        onUpdateRow(activeRow.id, { [framingKey]: { ...curFraming, focusX: nx, focusY: ny } } as Partial<Row>);
      }}
      onPointerUp={(e) => {
        dragRef.current = null;
        try {
          (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        } catch {}
      }}
      onWheel={(e) => {
        if (!interactive) return;
        e.stopPropagation();
        const z = Math.max(1, Math.min(3, Number((curFraming.zoom - e.deltaY * 0.001).toFixed(2))));
        onUpdateRow(activeRow.id, { [framingKey]: { ...curFraming, zoom: z } } as Partial<Row>);
      }}
      onDoubleClick={() => {
        if (!interactive) return;
        onUpdateRow(activeRow.id, { [framingKey]: { ...curFraming, focusX: 50, focusY: 50 } } as Partial<Row>);
      }}
      title={
        interactive
          ? `${segName}全屏取景：拖动移动人物，滚轮缩放，双击居中${sync ? '（已与正文取景同步）' : '（独立取景）'}`
          : undefined
      }
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: canvasW * ps,
        height: canvasH * ps,
        transformOrigin: '0 0',
        transform: `translate(${state.rect.x * ps}px, ${state.rect.y * ps}px) scale(${scaleX}, ${scaleY})`,
        opacity: state.visible ? state.opacity : 0,
        visibility: state.visible ? 'visible' : 'hidden',
        overflow: 'hidden',
        zIndex: 19,
        cursor: interactive ? (dragRef.current ? 'grabbing' : 'grab') : 'default',
        pointerEvents: interactive ? 'auto' : 'none',
        background: '#000',
        boxShadow: state.isTransitioning ? '0 10px 30px rgba(0,0,0,0.6)' : undefined,
      }}
    >
      {isImg ? (
        <img src={`/media?path=${encodeURIComponent(seg.path)}`} style={mediaStyle} alt="" />
      ) : (
        <video
          ref={videoRef}
          src={`/media?path=${encodeURIComponent(seg.path)}`}
          muted
          playsInline
          preload="auto"
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            el.currentTime = Math.max(0.001, state.mediaTime);
          }}
          style={mediaStyle}
        />
      )}

      {interactive && (
        <>
          {/* 三分线 + 中心准星，辅助对准人物 */}
          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            {[33.333, 66.666].map((p) => (
              <React.Fragment key={p}>
                <div style={{ position: 'absolute', left: `${p}%`, top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.18)' }} />
                <div style={{ position: 'absolute', top: `${p}%`, left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.18)' }} />
              </React.Fragment>
            ))}
            <div style={{ position: 'absolute', left: '50%', top: '50%', width: 18, height: 18, marginLeft: -9, marginTop: -9, border: '1px solid rgba(251,191,36,0.7)', borderRadius: '50%' }} />
          </div>
          <div
            style={{
              position: 'absolute',
              left: '50%',
              bottom: 10,
              transform: 'translateX(-50%)',
              whiteSpace: 'nowrap',
              maxWidth: '94%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              background: 'rgba(15,23,42,0.88)',
              border: '1px solid rgba(251,191,36,0.6)',
              color: '#fde68a',
              fontSize: 9.5,
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 999,
              pointerEvents: 'none',
            }}
          >
            🎬 {segName}取景：拖动 · 滚轮缩放 · 双击居中{sync ? ' · 🔗同步' : ''}
          </div>
        </>
      )}
    </div>
  );
};
