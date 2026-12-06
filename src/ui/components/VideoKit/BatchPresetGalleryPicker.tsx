import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  Clock,
  Maximize2,
  Search,
  Square,
  X,
} from 'lucide-react';
import type { Preset } from '../../../shared/types.js';
import {
  BUILTIN_STYLE_GROUPS,
  getPresetStyleGroupMeta,
  isBuiltinPreset,
} from '../../../shared/defaults.js';
import {
  getPresetCategory,
  getPresetLayoutMeta,
  getPresetStyleGroup,
  PRESET_LAYOUT_TAGS,
} from '../../../shared/templates.js';
import {
  resolvePresetLayoutBinding,
  type PresetPreviewSpec,
} from '../../../shared/preset-layout-binding.js';
import type { LayoutChoiceItem } from '../../../shared/batch-assign.js';
import { PRESET_TIMELINE_MAX, PresetStagePreview } from './PresetStagePreview.js';

export interface LazyPresetThumbProps {
  preset: Preset;
  previewSpec: PresetPreviewSpec;
  reviewTime: number;
  maxStageW: number;
  maxStageH: number;
  onSeekTime?: (t: number) => void;
}

/**
 * 视口懒加载缩略舞台：未滚动到视口附近时渲染轻量化占位盒，滚入即挂载真实 PresetStagePreview，
 * 兼顾 30+ 套模板同时展示时的流畅打开速度与实时分屏/渐变预览精度。
 */
export const LazyPresetThumb: React.FC<LazyPresetThumbProps> = ({
  preset,
  previewSpec,
  reviewTime,
  maxStageW,
  maxStageH,
  onSeekTime,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [mountedOnce, setMountedOnce] = useState<boolean>(
    () => typeof IntersectionObserver === 'undefined'
  );

  useEffect(() => {
    if (mountedOnce) return;
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setMountedOnce(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setMountedOnce(true);
          io.disconnect();
        }
      },
      { rootMargin: '220px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mountedOnce]);

  return (
    <div
      ref={hostRef}
      style={{
        width: '100%',
        height: maxStageH,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {mountedOnce ? (
        <PresetStagePreview
          layers={preset.layers}
          reviewTime={reviewTime}
          maxStageW={maxStageW}
          maxStageH={maxStageH}
          sampleMode="example23"
          onSeekTime={onSeekTime}
          canvasRatio={previewSpec.canvasRatio}
          layout={previewSpec.layout}
          splitY={previewSpec.splitY}
          longPosition={previewSpec.longPosition}
          duetSplitX={previewSpec.duetSplitX}
          duetWindowY={previewSpec.duetWindowY}
          duetWindowH={previewSpec.duetWindowH}
          duetSwapVideos={previewSpec.duetSwapVideos}
          duetBgSource={previewSpec.duetBgSource}
          duetBgColor={previewSpec.duetBgColor}
          gridLayout={previewSpec.gridLayout}
          gridWindowY={previewSpec.gridWindowY}
          gridWindowH={previewSpec.gridWindowH}
          pipX={previewSpec.pipX}
          pipY={previewSpec.pipY}
          pipW={previewSpec.pipW}
          pipH={previewSpec.pipH}
          pipBorderWidth={previewSpec.pipBorderWidth}
          pipBorderColor={previewSpec.pipBorderColor}
          pipSwapVideos={previewSpec.pipSwapVideos}
          rowSplitPx={previewSpec.rowSplitPx}
          defaultSplitPx={previewSpec.defaultSplitPx}
          ratioBadge={previewSpec.badgeLabel}
        />
      ) : (
        <div
          style={{
            width: Math.min(maxStageW, Math.round(maxStageH * 0.56)),
            height: maxStageH - 8,
            borderRadius: 8,
            background: '#0b0f1e',
            border: '1px solid rgba(148, 163, 184, 0.14)',
          }}
        />
      )}
    </div>
  );
};

function renderPresetBindingBadge(preset: Preset, allLayoutChoices: LayoutChoiceItem[]) {
  const binding = resolvePresetLayoutBinding(preset, allLayoutChoices);
  if (binding.mode !== 'any') {
    return (
      <span
        style={{
          fontSize: 9,
          color: '#7dd3fc',
          background: 'rgba(56, 189, 248, 0.14)',
          border:
            binding.source === 'explicit'
              ? '1px solid rgba(56, 189, 248, 0.45)'
              : '1px dashed rgba(56, 189, 248, 0.35)',
          padding: '0 4px',
          borderRadius: 3,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 2,
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
        title={binding.label}
      >
        <span>🔗</span>
        <span>{binding.shortLabel}</span>
      </span>
    );
  }
  const lMeta = getPresetLayoutMeta(preset);
  return (
    <span
      style={{
        fontSize: 9,
        color: lMeta.badgeColor,
        background: lMeta.badgeBg,
        border: `1px solid ${lMeta.badgeBorder}`,
        padding: '0 4px',
        borderRadius: 3,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        whiteSpace: 'nowrap',
      }}
      title={`适用布局：${lMeta.label}`}
    >
      <span>{lMeta.icon}</span>
      <span>{lMeta.short}</span>
    </span>
  );
}

function renderPresetStyleTag(preset: Preset) {
  const sg = isBuiltinPreset(preset)
    ? getPresetStyleGroupMeta(getPresetStyleGroup(preset))
    : undefined;
  return (
    <span
      style={{
        fontSize: 9,
        color: sg ? sg.accent : '#c084fc',
        background: sg ? 'rgba(255, 255, 255, 0.06)' : 'rgba(168, 85, 247, 0.15)',
        border: sg
          ? '1px solid rgba(255, 255, 255, 0.12)'
          : '1px solid rgba(168, 85, 247, 0.25)',
        padding: '0 4px',
        borderRadius: 3,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        maxWidth: 92,
      }}
    >
      {sg ? `${sg.icon} ${sg.shortLabel}` : getPresetCategory(preset)}
    </span>
  );
}

export interface BatchPresetGridCardsProps {
  orderedPresets: Preset[];
  selectedPresetOrderMap: Map<string, number>;
  orderedSelectedPresetsInView: Preset[];
  previewSpecById: Map<string, PresetPreviewSpec>;
  allLayoutChoices: LayoutChoiceItem[];
  reviewTime: number;
  onSeekTime: (t: number) => void;
  onTogglePreset: (id: string) => void;
  onSwapVisible: (id: string, delta: -1 | 1, e: React.MouseEvent) => void;
  draggingPresetId: string | null;
  dragOverPresetId: string | null;
  setDraggingPresetId: (id: string | null) => void;
  setDragOverPresetId: (id: string | null) => void;
  onDropReorder: (srcId: string, dstId: string) => void;
  cardSize?: 'compact' | 'large';
}

export const BatchPresetGridCards: React.FC<BatchPresetGridCardsProps> = ({
  orderedPresets,
  selectedPresetOrderMap,
  orderedSelectedPresetsInView,
  previewSpecById,
  allLayoutChoices,
  reviewTime,
  onSeekTime,
  onTogglePreset,
  onSwapVisible,
  draggingPresetId,
  dragOverPresetId,
  setDraggingPresetId,
  setDragOverPresetId,
  onDropReorder,
  cardSize = 'compact',
}) => {
  if (orderedPresets.length === 0) {
    return (
      <div style={{ padding: 28, textAlign: 'center', color: '#64748b', fontSize: 12 }}>
        未找到匹配的预设
      </div>
    );
  }

  const isLarge = cardSize === 'large';
  const minColW = isLarge ? 215 : 158;
  const maxStageW = isLarge ? 205 : 148;
  const maxStageH = isLarge ? 260 : 190;

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(auto-fill, minmax(${minColW}px, 1fr))`,
        gap: isLarge ? 12 : 8,
      }}
    >
      {orderedPresets.map((preset) => {
        const orderIdx = selectedPresetOrderMap.get(preset.id) ?? -1;
        const isChecked = orderIdx !== -1;
        const visibleSelectedIdx = isChecked
          ? orderedSelectedPresetsInView.findIndex((p) => p.id === preset.id)
          : -1;
        const previewSpec: PresetPreviewSpec = previewSpecById.get(preset.id) || {
          canvasRatio: '9:16',
          width: 1080,
          height: 1920,
          layout: 'split2',
          gridLayout: null,
          gridWindowY: null,
          gridWindowH: null,
          rowSplitPx: 960,
          defaultSplitPx: 960,
          badgeLabel: '9:16',
          binding: {
            mode: 'any',
            layoutIds: [],
            ratios: [],
            label: '全布局通用',
            shortLabel: '通用',
            source: 'default',
          },
        };

        return (
          <div
            key={preset.id}
            draggable={isChecked}
            onDragStart={(e) => {
              if (!isChecked) return;
              setDraggingPresetId(preset.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (!isChecked || !draggingPresetId || draggingPresetId === preset.id) return;
              e.preventDefault();
              setDragOverPresetId(preset.id);
            }}
            onDragLeave={() => {
              if (dragOverPresetId === preset.id) setDragOverPresetId(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (isChecked && draggingPresetId) {
                onDropReorder(draggingPresetId, preset.id);
              }
              setDraggingPresetId(null);
              setDragOverPresetId(null);
            }}
            onDragEnd={() => {
              setDraggingPresetId(null);
              setDragOverPresetId(null);
            }}
            onClick={() => onTogglePreset(preset.id)}
            style={{
              position: 'relative',
              background: isChecked
                ? 'linear-gradient(180deg, rgba(168, 85, 247, 0.16) 0%, rgba(15, 23, 42, 0.94) 100%)'
                : 'rgba(255, 255, 255, 0.025)',
              border:
                dragOverPresetId === preset.id
                  ? '1.5px dashed #38bdf8'
                  : isChecked
                  ? '1.5px solid #a855f7'
                  : '1px solid #1e253b',
              borderRadius: 8,
              padding: isLarge ? '8px' : '6px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              cursor: 'pointer',
              opacity: draggingPresetId === preset.id ? 0.5 : 1,
              transition: 'border-color 0.15s, background 0.15s',
            }}
          >
            {/* 顶部状态栏：勾选与序号徽标 + 顺序左右微调 */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 4,
                minHeight: 20,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                {isChecked ? (
                  <CheckSquare size={14} color="#c084fc" />
                ) : (
                  <Square size={14} color="#64748b" />
                )}
                {isChecked ? (
                  <span
                    style={{
                      minWidth: 18,
                      height: 18,
                      padding: '0 5px',
                      borderRadius: 9,
                      background: '#a855f7',
                      color: '#fff',
                      fontSize: 10,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    #{orderIdx + 1}
                  </span>
                ) : (
                  <span style={{ fontSize: 10, color: '#64748b' }}>点击加入</span>
                )}
              </div>

              {isChecked && (
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 2 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={visibleSelectedIdx <= 0}
                    onClick={(e) => onSwapVisible(preset.id, -1, e)}
                    className="ghost"
                    style={{
                      padding: '2px 3px',
                      opacity: visibleSelectedIdx <= 0 ? 0.3 : 1,
                      color: '#38bdf8',
                    }}
                    title="排到前一位"
                  >
                    <ArrowLeft size={11} />
                  </button>
                  <button
                    type="button"
                    disabled={
                      visibleSelectedIdx < 0 ||
                      visibleSelectedIdx >= orderedSelectedPresetsInView.length - 1
                    }
                    onClick={(e) => onSwapVisible(preset.id, 1, e)}
                    className="ghost"
                    style={{
                      padding: '2px 3px',
                      opacity:
                        visibleSelectedIdx < 0 ||
                        visibleSelectedIdx >= orderedSelectedPresetsInView.length - 1
                          ? 0.3
                          : 1,
                      color: '#38bdf8',
                    }}
                    title="排到后一位"
                  >
                    <ArrowRight size={11} />
                  </button>
                </div>
              )}
            </div>

            {/* 中部：真实画幅与排版缩略预览 */}
            <div
              style={{
                background: '#070a14',
                borderRadius: 6,
                padding: 4,
                border: '1px solid rgba(255,255,255,0.04)',
              }}
            >
              <LazyPresetThumb
                preset={preset}
                previewSpec={previewSpec}
                reviewTime={reviewTime}
                maxStageW={maxStageW}
                maxStageH={maxStageH}
                onSeekTime={onSeekTime}
              />
            </div>

            {/* 底部：模板名称 + 布局/分组徽标 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
              <div
                style={{
                  fontSize: isLarge ? 12 : 11,
                  fontWeight: isChecked ? 700 : 500,
                  color: isChecked ? '#f8fafc' : '#cbd5e1',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                title={preset.name}
              >
                {preset.name}
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  flexWrap: 'wrap',
                  minWidth: 0,
                }}
              >
                {renderPresetBindingBadge(preset, allLayoutChoices)}
                {renderPresetStyleTag(preset)}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export interface BatchPresetHoverPreviewProps {
  preset: Preset | null;
  previewSpec: PresetPreviewSpec | null;
  reviewTime: number;
  onSeekTime: (t: number) => void;
  allLayoutChoices: LayoutChoiceItem[];
  onOpenFullGallery: () => void;
}

/** 列表模式右侧实时悬停预览窗 */
export const BatchPresetHoverPreview: React.FC<BatchPresetHoverPreviewProps> = ({
  preset,
  previewSpec,
  reviewTime,
  onSeekTime,
  allLayoutChoices,
  onOpenFullGallery,
}) => {
  if (!preset || !previewSpec) {
    return (
      <div
        style={{
          padding: 12,
          borderRadius: 6,
          background: '#0b0e1c',
          border: '1px solid #1e243c',
          textAlign: 'center',
          color: '#64748b',
          fontSize: 11,
        }}
      >
        鼠标移到左侧任意预设可实时预览画面
      </div>
    );
  }

  return (
    <div
      style={{
        padding: 10,
        borderRadius: 7,
        background: '#0b0e1d',
        border: '1px solid rgba(168, 85, 247, 0.28)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: '#e9d5ff',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={preset.name}
        >
          {preset.name}
        </span>
        <button
          type="button"
          onClick={onOpenFullGallery}
          style={{
            padding: '2px 6px',
            fontSize: 10,
            borderRadius: 4,
            border: '1px solid rgba(56, 189, 248, 0.4)',
            background: 'rgba(56, 189, 248, 0.12)',
            color: '#7dd3fc',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            flexShrink: 0,
          }}
        >
          <Maximize2 size={10} />
          大图画廊
        </button>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          background: '#060812',
          borderRadius: 6,
          padding: 6,
        }}
      >
        <PresetStagePreview
          layers={preset.layers}
          reviewTime={reviewTime}
          maxStageW={172}
          maxStageH={215}
          sampleMode="example23"
          onSeekTime={onSeekTime}
          canvasRatio={previewSpec.canvasRatio}
          layout={previewSpec.layout}
          splitY={previewSpec.splitY}
          longPosition={previewSpec.longPosition}
          duetSplitX={previewSpec.duetSplitX}
          duetWindowY={previewSpec.duetWindowY}
          duetWindowH={previewSpec.duetWindowH}
          duetSwapVideos={previewSpec.duetSwapVideos}
          duetBgSource={previewSpec.duetBgSource}
          duetBgColor={previewSpec.duetBgColor}
          gridLayout={previewSpec.gridLayout}
          gridWindowY={previewSpec.gridWindowY}
          gridWindowH={previewSpec.gridWindowH}
          pipX={previewSpec.pipX}
          pipY={previewSpec.pipY}
          pipW={previewSpec.pipW}
          pipH={previewSpec.pipH}
          pipBorderWidth={previewSpec.pipBorderWidth}
          pipBorderColor={previewSpec.pipBorderColor}
          pipSwapVideos={previewSpec.pipSwapVideos}
          rowSplitPx={previewSpec.rowSplitPx}
          defaultSplitPx={previewSpec.defaultSplitPx}
          ratioBadge={previewSpec.badgeLabel}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        {renderPresetBindingBadge(preset, allLayoutChoices)}
        {renderPresetStyleTag(preset)}
      </div>
    </div>
  );
};

export interface BatchPresetGalleryOverlayProps {
  open: boolean;
  onClose: () => void;
  presets: Preset[];
  filteredPresets: Preset[];
  orderedFilteredPresets: Preset[];
  selectedPresetIds: string[];
  selectedPresetOrderMap: Map<string, number>;
  orderedSelectedPresetsInView: Preset[];
  previewSpecById: Map<string, PresetPreviewSpec>;
  allLayoutChoices: LayoutChoiceItem[];
  presetKeyword: string;
  setPresetKeyword: (v: string) => void;
  presetCategoryFilter: string;
  setPresetCategoryFilter: (v: string) => void;
  presetCategories: string[];
  presetLayoutFilter: string;
  setPresetLayoutFilter: (v: string) => void;
  selectedLayoutTags: Set<string>;
  reviewTime: number;
  onSeekTime: (t: number) => void;
  onTogglePreset: (id: string) => void;
  onSelectAllFiltered: () => void;
  onInvertSelect: () => void;
  onClearPresets: () => void;
  onSwapVisible: (id: string, delta: -1 | 1, e: React.MouseEvent) => void;
  draggingPresetId: string | null;
  dragOverPresetId: string | null;
  setDraggingPresetId: (id: string | null) => void;
  setDragOverPresetId: (id: string | null) => void;
  onDropReorder: (srcId: string, dstId: string) => void;
}

/**
 * 批量混排专属「大图画廊多选窗」：
 * 与外层筛选和勾选状态实时双向绑定，一眼看清每套模板的真实画面与比例后直观多选。
 */
export const BatchPresetGalleryOverlay: React.FC<BatchPresetGalleryOverlayProps> = ({
  open,
  onClose,
  presets,
  filteredPresets,
  orderedFilteredPresets,
  selectedPresetIds,
  selectedPresetOrderMap,
  orderedSelectedPresetsInView,
  previewSpecById,
  allLayoutChoices,
  presetKeyword,
  setPresetKeyword,
  presetCategoryFilter,
  setPresetCategoryFilter,
  presetCategories,
  presetLayoutFilter,
  setPresetLayoutFilter,
  selectedLayoutTags,
  reviewTime,
  onSeekTime,
  onTogglePreset,
  onSelectAllFiltered,
  onInvertSelect,
  onClearPresets,
  onSwapVisible,
  draggingPresetId,
  dragOverPresetId,
  setDraggingPresetId,
  setDragOverPresetId,
  onDropReorder,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100020,
        background: 'rgba(4, 6, 14, 0.82)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(94vw, 1260px)',
          height: 'min(90vh, 860px)',
          background: '#0f121e',
          border: '1px solid rgba(168, 85, 247, 0.45)',
          borderRadius: 12,
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.85)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#e2e8f0',
        }}
      >
        {/* 顶部标题与预览时间轴 */}
        <div
          style={{
            flexShrink: 0,
            padding: '12px 18px',
            borderBottom: '1px solid #1e2438',
            background: '#141829',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#f3e8ff' }}>
              🖼 覆层预设画廊多选（批量混排）
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 10,
                background: 'rgba(168, 85, 247, 0.22)',
                color: '#e9d5ff',
                border: '1px solid rgba(168, 85, 247, 0.45)',
              }}
            >
              已选 {selectedPresetIds.length} / {presets.length} 套
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Clock size={12} color="#38bdf8" />
              预览时刻:
            </span>
            <button
              type="button"
              onClick={() => onSeekTime(2)}
              style={{
                padding: '3px 8px',
                fontSize: 10.5,
                borderRadius: 4,
                border: reviewTime < 8 ? '1px solid #38bdf8' : '1px solid #2b334f',
                background: reviewTime < 8 ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.03)',
                color: reviewTime < 8 ? '#7dd3fc' : '#cbd5e1',
                cursor: 'pointer',
              }}
            >
              封面 2s
            </button>
            <button
              type="button"
              onClick={() => onSeekTime(15)}
              style={{
                padding: '3px 8px',
                fontSize: 10.5,
                borderRadius: 4,
                border: reviewTime >= 8 ? '1px solid #34d399' : '1px solid #2b334f',
                background: reviewTime >= 8 ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255,255,255,0.03)',
                color: reviewTime >= 8 ? '#6ee7b7' : '#cbd5e1',
                cursor: 'pointer',
              }}
            >
              邀约 15s
            </button>
            <input
              type="range"
              min={0}
              max={PRESET_TIMELINE_MAX}
              step={0.5}
              value={reviewTime}
              onChange={(e) => onSeekTime(Number(e.target.value))}
              style={{ width: 110, accentColor: '#38bdf8', cursor: 'pointer' }}
            />
            <span style={{ fontSize: 11, color: '#7dd3fc', minWidth: 32, fontVariantNumeric: 'tabular-nums' }}>
              {reviewTime.toFixed(1)}s
            </span>
            <button
              type="button"
              onClick={onClose}
              className="ghost"
              style={{ padding: 5, color: '#94a3b8' }}
              title="关闭画廊 (Esc)"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 筛选与快捷操作工具栏 */}
        <div
          style={{
            flexShrink: 0,
            padding: '10px 18px',
            background: '#111524',
            borderBottom: '1px solid #1e2438',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 340 }}>
            <Search size={12} color="#64748b" style={{ position: 'absolute', left: 8, top: 7, pointerEvents: 'none' }} />
            <input
              type="text"
              placeholder="空格多词筛选 (如: 竖屏 琥珀 / 1:1 / 胶囊)..."
              value={presetKeyword}
              onChange={(e) => setPresetKeyword(e.target.value)}
              style={{
                width: '100%',
                height: 26,
                paddingLeft: 26,
                paddingRight: presetKeyword ? 22 : 8,
                fontSize: 11,
                background: '#090b14',
                border: presetKeyword ? '1px solid #c084fc' : '1px solid #262d45',
                borderRadius: 5,
                color: '#fff',
                boxSizing: 'border-box',
              }}
            />
            {presetKeyword && (
              <button
                type="button"
                onClick={() => setPresetKeyword('')}
                className="ghost"
                style={{ position: 'absolute', right: 2, top: 3, width: 20, height: 20, padding: 0, color: '#94a3b8' }}
              >
                <X size={11} />
              </button>
            )}
          </div>

          <select
            value={presetCategoryFilter}
            onChange={(e) => setPresetCategoryFilter(e.target.value)}
            style={{
              height: 26,
              fontSize: 11,
              padding: '0 8px',
              background: '#0f172a',
              border: '1px solid #334155',
              borderRadius: 5,
              color: presetCategoryFilter === 'all' ? '#cbd5e1' : '#e9d5ff',
              cursor: 'pointer',
            }}
          >
            <option value="all">全部模板 ({presets.length})</option>
            <option value="custom">
              ⭐ 全部自定义 ({presets.filter((p) => !isBuiltinPreset(p)).length})
            </option>
            <option value="system">
              🏛️ 官方预设库 ({presets.filter((p) => isBuiltinPreset(p)).length})
            </option>
            <optgroup label="🎨 按官方风格系列筛选">
              {BUILTIN_STYLE_GROUPS.map((grp) => {
                const count = presets.filter(
                  (p) => isBuiltinPreset(p) && getPresetStyleGroup(p) === grp.id
                ).length;
                return (
                  <option key={grp.id} value={`style:${grp.id}`}>
                    {grp.icon} {grp.label} ({count})
                  </option>
                );
              })}
            </optgroup>
            {presetCategories.filter((c) => c !== '官方精选').length > 0 && (
              <optgroup label="🏷️ 按人员 / 分组筛选">
                {presetCategories
                  .filter((c) => c !== '官方精选')
                  .map((cat) => {
                    const count = presets.filter((p) => getPresetCategory(p) === cat).length;
                    return (
                      <option key={cat} value={cat}>
                        🏷️ {cat} ({count})
                      </option>
                    );
                  })}
              </optgroup>
            )}
          </select>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setPresetLayoutFilter('all')}
              style={{
                padding: '3px 7px',
                fontSize: 10,
                borderRadius: 4,
                border: 'none',
                background: presetLayoutFilter === 'all' ? '#0284c7' : 'rgba(255,255,255,0.06)',
                color: presetLayoutFilter === 'all' ? '#fff' : '#94a3b8',
                cursor: 'pointer',
              }}
            >
              全部布局
            </button>
            {selectedLayoutTags.size > 0 && (
              <button
                type="button"
                onClick={() =>
                  setPresetLayoutFilter(presetLayoutFilter === 'auto_match' ? 'all' : 'auto_match')
                }
                style={{
                  padding: '3px 7px',
                  fontSize: 10,
                  borderRadius: 4,
                  border:
                    presetLayoutFilter === 'auto_match'
                      ? '1px solid #10b981'
                      : '1px solid rgba(16,185,129,0.35)',
                  background:
                    presetLayoutFilter === 'auto_match'
                      ? 'rgba(16,185,129,0.25)'
                      : 'rgba(16,185,129,0.08)',
                  color: presetLayoutFilter === 'auto_match' ? '#6ee7b7' : '#34d399',
                  cursor: 'pointer',
                }}
              >
                ⚡ 匹配勾选布局
              </button>
            )}
            {Object.values(PRESET_LAYOUT_TAGS).map((tagMeta) => {
              const isTagActive = presetLayoutFilter === tagMeta.id;
              return (
                <button
                  key={tagMeta.id}
                  type="button"
                  onClick={() => setPresetLayoutFilter(isTagActive ? 'all' : tagMeta.id)}
                  style={{
                    padding: '3px 6px',
                    fontSize: 10,
                    borderRadius: 4,
                    border: isTagActive
                      ? `1px solid ${tagMeta.badgeColor}`
                      : '1px solid rgba(255,255,255,0.06)',
                    background: isTagActive ? tagMeta.badgeBg : 'rgba(255,255,255,0.03)',
                    color: isTagActive ? tagMeta.badgeColor : '#94a3b8',
                    cursor: 'pointer',
                  }}
                >
                  {tagMeta.icon} {tagMeta.short}
                </button>
              );
            })}
          </div>

          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={onSelectAllFiltered}
              className="ghost"
              style={{ padding: '3px 8px', fontSize: 10.5, color: '#38bdf8' }}
            >
              全选当前 ({filteredPresets.length})
            </button>
            <button
              type="button"
              onClick={onInvertSelect}
              className="ghost"
              style={{ padding: '3px 8px', fontSize: 10.5, color: '#a78bfa' }}
            >
              反选
            </button>
            <button
              type="button"
              onClick={onClearPresets}
              className="ghost"
              style={{ padding: '3px 8px', fontSize: 10.5, color: '#94a3b8' }}
            >
              清空
            </button>
          </div>
        </div>

        {/* 画廊网格主体 */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: 16,
            scrollbarWidth: 'thin',
            scrollbarColor: '#a855f7 #0b0e19',
          }}
        >
          <BatchPresetGridCards
            orderedPresets={orderedFilteredPresets}
            selectedPresetOrderMap={selectedPresetOrderMap}
            orderedSelectedPresetsInView={orderedSelectedPresetsInView}
            previewSpecById={previewSpecById}
            allLayoutChoices={allLayoutChoices}
            reviewTime={reviewTime}
            onSeekTime={onSeekTime}
            onTogglePreset={onTogglePreset}
            onSwapVisible={onSwapVisible}
            draggingPresetId={draggingPresetId}
            dragOverPresetId={dragOverPresetId}
            setDraggingPresetId={setDraggingPresetId}
            setDragOverPresetId={setDragOverPresetId}
            onDropReorder={onDropReorder}
            cardSize="large"
          />
        </div>

        {/* 底部确认栏 */}
        <div
          style={{
            flexShrink: 0,
            padding: '10px 18px',
            borderTop: '1px solid #1e2438',
            background: '#131728',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span style={{ fontSize: 11.5, color: '#94a3b8' }}>
            已勾选 <strong style={{ color: '#e9d5ff' }}>{selectedPresetIds.length}</strong> 套参与轮配，点击卡片即可勾选或取消，选中卡片可用「← / →」或拖拽调整顺序
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '6px 18px',
              fontSize: 12,
              fontWeight: 700,
              borderRadius: 6,
              border: 'none',
              background: 'linear-gradient(135deg, #8b5cf6, #38bdf8)',
              color: '#fff',
              cursor: 'pointer',
            }}
          >
            完成选择 ({selectedPresetIds.length} 套)
          </button>
        </div>
      </div>
    </div>
  );
};
