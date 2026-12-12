import React, { useEffect, useMemo, useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import {
  ArrowUpDown,
  Check,
  CheckSquare,
  ExternalLink,
  Layers,
  Link2,
  Phone,
  Sparkles,
  Square,
  Type,
  Wand2,
  X,
} from 'lucide-react';
import type {
  CanvasRatio,
  Layer,
  Preset,
  TextCardLayer,
  WaCardLayer,
  WaCardVariant,
} from '../../../shared/types.js';
import type { LayoutChoiceItem } from '../../../shared/batch-assign.js';
import {
  cleanLayoutChoiceName,
  resolvePresetLayoutBinding,
  resolvePresetPreviewSpec,
} from '../../../shared/preset-layout-binding.js';
import { resolveLayerY, slotsFor } from '../../../shared/layout.js';
import { makeTextLayer } from '../../../shared/text-layer.js';
import {
  WA_CARD_THEMES,
  WA_PILL_THEMES,
  WA_VARIANT_LABELS,
  buildWaCardThemePatch,
  buildWaFullWidthPatch,
  buildWaPillThemePatch,
  buildWaVariantPatch,
  makeWaCardLayer,
} from '../../../shared/wa-card.js';
import { reversePhoneLines } from '../../../shared/phone-groups.js';
import { isBuiltinPreset } from '../../../shared/defaults.js';
import { PresetStagePreview } from './PresetStagePreview.js';
import { RichTextEditor } from './RichTextEditor.js';

export interface PresetQuickEditorModalProps {
  mode: 'create' | 'edit' | 'clone';
  sourcePreset?: Preset;
  layoutChoices: LayoutChoiceItem[];
  currentLayoutChoiceId: string | null;
  currentRatio: CanvasRatio;
  userCategories: string[];
  sampleMode: 'example23' | 'currentRow';
  currentRowTitle?: string;
  onSave: (preset: Preset, opts?: { openInMainCanvas?: boolean }) => Promise<void> | void;
  onClose: () => void;
}

const RATIO_OPTIONS: Array<{ value: CanvasRatio; label: string }> = [
  { value: '9:16', label: '9:16 竖屏' },
  { value: '1:1', label: '1:1 方形' },
  { value: '4:5', label: '4:5 信息流' },
  { value: '16:9', label: '16:9 横屏' },
];

const TITLE_SWATCHES: Array<{
  id: string;
  label: string;
  boxEnabled: boolean;
  bgColor: string;
  bgOpacity: number;
  color: string;
  strokeColor?: string;
  strokeWidth?: number;
  borderColor?: string;
  borderWidth?: number;
  radius: number;
}> = [
  {
    id: 'amber',
    label: '琥珀暖棕',
    boxEnabled: true,
    bgColor: '#B45309',
    bgOpacity: 1,
    color: '#FFFFFF',
    radius: 14,
  },
  {
    id: 'navy',
    label: '深海宝蓝',
    boxEnabled: true,
    bgColor: '#1E3A8A',
    bgOpacity: 1,
    color: '#FFFFFF',
    radius: 14,
  },
  {
    id: 'crimson',
    label: '暖红醒目',
    boxEnabled: true,
    bgColor: '#B91C1C',
    bgOpacity: 1,
    color: '#FFFFFF',
    radius: 14,
  },
  {
    id: 'obsidian',
    label: '黑金质感',
    boxEnabled: true,
    bgColor: '#111827',
    bgOpacity: 0.96,
    color: '#FDE68A',
    borderColor: '#D97706',
    borderWidth: 2,
    radius: 14,
  },
  {
    id: 'ivory',
    label: '清透白卡',
    boxEnabled: true,
    bgColor: '#FFFFFF',
    bgOpacity: 0.96,
    color: '#0F172A',
    borderColor: '#CBD5E1',
    borderWidth: 2,
    radius: 14,
  },
  {
    id: 'plain',
    label: '无框白字',
    boxEnabled: false,
    bgColor: '#000000',
    bgOpacity: 0,
    color: '#FFFFFF',
    strokeColor: '#000000',
    strokeWidth: 4,
    radius: 0,
  },
];

const QUICK_PILL_THEMES = WA_PILL_THEMES.filter((t) =>
  ['amber-gold', 'royal-blue', 'emerald-green', 'vivid-coral', 'slate-dark', 'minimal-white', 'white-gold'].includes(
    t.id
  )
);

const QUICK_WA_VARIANTS: Array<{ value: WaCardVariant; label: string }> = [
  { value: 'dual-pill', label: '立体胶囊' },
  { value: 'sandwich', label: '三明治通栏' },
  { value: 'text-first', label: '单卡·上文' },
  { value: 'phones-first', label: '单卡·上号' },
  { value: 'free', label: '自由定制' },
];

function findPrimaryTitleIndex(layers: Layer[]): number {
  const exact = layers.findIndex(
    (l) =>
      l.type === 'textCard' &&
      (l.slot === 'title' || l.id === 'layer-title' || /标题|封面|title/i.test(l.name || ''))
  );
  if (exact >= 0) return exact;
  return layers.findIndex((l) => l.type === 'textCard');
}

function findPrimaryWaIndex(layers: Layer[]): number {
  return layers.findIndex((l) => l.type === 'waCard');
}

function buildStarterLayers(canvasW: number, canvasH: number): Layer[] {
  const isCompactH = canvasH <= 1100;
  const titleW = Math.min(920, Math.round(canvasW * 0.84));
  const titleH = isCompactH ? 190 : 230;
  const titleX = Math.round((canvasW - titleW) / 2);
  const titleY = Math.round((canvasH - titleH) / 2);

  const waW = Math.min(880, Math.round(canvasW * 0.82));
  const waH = 224;
  const waX = Math.round((canvasW - waW) / 2);
  const waY = Math.round((canvasH - waH) / 2);

  const titleLayer = makeTextLayer('layer-title', {
    name: '开头封面标题',
    slot: 'title',
    fixedText: false,
    defaultText: '',
    x: titleX,
    y: titleY,
    w: titleW,
    h: titleH,
    start: 0,
    end: 8,
    fadeIn: 0.25,
    fadeOut: 0.3,
    anchor: 'canvas',
    boxEnabled: true,
    bgColor: '#B45309',
    bgOpacity: 1,
    font: {
      color: '#FFFFFF',
      size: isCompactH ? 48 : 56,
    },
    radius: 14,
    paddingX: 34,
    paddingY: 22,
    sizing: 'autoHeight',
    growFrom: 'center',
  });

  const waLayer = makeWaCardLayer('layer-wa', {
    name: 'WhatsApp 邀约卡',
    x: waX,
    y: waY,
    w: waW,
    h: waH,
    start: 15,
    end: null,
    anchor: 'canvas',
    variant: 'dual-pill',
    ...buildWaPillThemePatch(makeWaCardLayer('tmp'), 'amber-gold'),
  });

  return [titleLayer, waLayer];
}

export const PresetQuickEditorModal: React.FC<PresetQuickEditorModalProps> = ({
  mode,
  sourcePreset,
  layoutChoices,
  currentLayoutChoiceId,
  currentRatio,
  userCategories,
  sampleMode,
  currentRowTitle,
  onSave,
  onClose,
}) => {
  const initialBinding = useMemo(() => {
    if (sourcePreset && (mode === 'edit' || mode === 'clone')) {
      const resolved = resolvePresetLayoutBinding(sourcePreset, layoutChoices);
      if (mode === 'clone' && isBuiltinPreset(sourcePreset) && resolved.mode === 'any') {
        if (currentLayoutChoiceId && layoutChoices.some((c) => c.id === currentLayoutChoiceId)) {
          return {
            mode: 'layouts' as const,
            layoutIds: [currentLayoutChoiceId],
            ratios: [] as CanvasRatio[],
          };
        }
        return {
          mode: 'ratios' as const,
          layoutIds: [] as string[],
          ratios: [currentRatio],
        };
      }
      return {
        mode: resolved.mode,
        layoutIds: resolved.layoutIds,
        ratios: resolved.ratios,
      };
    }
    if (currentLayoutChoiceId && layoutChoices.some((c) => c.id === currentLayoutChoiceId)) {
      return {
        mode: 'layouts' as const,
        layoutIds: [currentLayoutChoiceId],
        ratios: [] as CanvasRatio[],
      };
    }
    return {
      mode: 'ratios' as const,
      layoutIds: [] as string[],
      ratios: [currentRatio],
    };
  }, [mode, sourcePreset, layoutChoices, currentLayoutChoiceId, currentRatio]);

  const [name, setName] = useState<string>(() => {
    if (mode === 'edit' && sourcePreset) return sourcePreset.name;
    if (mode === 'clone' && sourcePreset) return `${sourcePreset.name} (专属)`;
    return '新简洁模板';
  });

  const [category, setCategory] = useState<string>(() => {
    if (sourcePreset && sourcePreset.category && sourcePreset.category !== '官方精选') {
      return sourcePreset.category;
    }
    if (initialBinding.mode === 'layouts' && initialBinding.layoutIds[0]) {
      const c = layoutChoices.find((x) => x.id === initialBinding.layoutIds[0]);
      if (c) return cleanLayoutChoiceName(c.name);
    }
    if (initialBinding.mode === 'ratios' && initialBinding.ratios[0]) {
      return initialBinding.ratios[0];
    }
    return '未分类';
  });

  const [categoryTouched, setCategoryTouched] = useState<boolean>(
    () => mode === 'edit' && Boolean(sourcePreset?.category && sourcePreset.category !== '官方精选')
  );
  const [bindMode, setBindMode] = useState<'layouts' | 'ratios' | 'any'>(initialBinding.mode);
  const [selectedLayoutIds, setSelectedLayoutIds] = useState<string[]>(initialBinding.layoutIds);
  const [selectedRatios, setSelectedRatios] = useState<CanvasRatio[]>(
    initialBinding.ratios.length > 0 ? initialBinding.ratios : [currentRatio]
  );
  const [bindingTouched, setBindingTouched] = useState<boolean>(false);

  const computeAutoCategory = (
    nextMode: 'layouts' | 'ratios' | 'any',
    nextLayoutIds: string[],
    nextRatios: CanvasRatio[]
  ): string => {
    if (nextMode === 'layouts' && nextLayoutIds[0]) {
      const c = layoutChoices.find((x) => x.id === nextLayoutIds[0]);
      if (c) return cleanLayoutChoiceName(c.name);
    }
    if (nextMode === 'ratios' && nextRatios[0]) {
      return nextRatios[0];
    }
    if (nextMode === 'any') {
      return '通用模板';
    }
    return '未分类';
  };

  const [layers, setLayers] = useState<Layer[]>(() => {
    if (sourcePreset && (mode === 'edit' || mode === 'clone')) {
      return structuredClone(sourcePreset.layers);
    }
    const initSpec = resolvePresetPreviewSpec(
      {
        id: '__draft__',
        name: 'draft',
        category: '',
        layers: [],
        updatedAt: '',
        ...(initialBinding.mode === 'layouts'
          ? { boundLayoutIds: initialBinding.layoutIds }
          : initialBinding.mode === 'ratios'
          ? { boundRatios: initialBinding.ratios }
          : { layoutBindingMode: 'any' as const }),
      },
      layoutChoices
    );
    return buildStarterLayers(initSpec.width, initSpec.height);
  });

  const [reviewTime, setReviewTime] = useState<number>(2);
  const [busy, setBusy] = useState(false);

  const draftPreset: Preset = useMemo(() => {
    const base: Preset = {
      id: mode === 'edit' && sourcePreset ? sourcePreset.id : `preset-${nanoid(6)}`,
      name: name.trim() || '未命名模板',
      category: category.trim() || '未分类',
      layers,
      updatedAt: new Date().toISOString(),
      ...(sourcePreset && (mode === 'edit' || mode === 'clone')
        ? {
            isBuiltin: false,
            ...(sourcePreset.styleGroup ? { styleGroup: sourcePreset.styleGroup } : {}),
            ...(sourcePreset.tags ? { tags: [...sourcePreset.tags] } : {}),
            ...(sourcePreset.layoutTag ? { layoutTag: sourcePreset.layoutTag } : {}),
            ...(typeof sourcePreset.order === 'number' ? { order: sourcePreset.order } : {}),
          }
        : {}),
    };
    if (bindMode === 'any') {
      base.layoutBindingMode = 'any';
    } else if (bindMode === 'layouts' && selectedLayoutIds.length > 0) {
      base.boundLayoutIds = selectedLayoutIds;
    } else if (bindMode === 'ratios' && selectedRatios.length > 0) {
      base.boundRatios = selectedRatios;
    }

    // 完整保留或同步 layoutSnapshot：确保编辑弹窗里的预览与画廊外卡、主画布 1:1 一致，保存时绝不丢失画布快照
    if (sourcePreset?.layoutSnapshot && (mode === 'edit' || mode === 'clone')) {
      if (!bindingTouched) {
        base.layoutSnapshot = structuredClone(sourcePreset.layoutSnapshot);
      } else if (bindMode === 'layouts' && selectedLayoutIds.length > 0) {
        const chosen = layoutChoices.find((c) => c.id === selectedLayoutIds[0]);
        if (chosen) {
          const prevSnap = sourcePreset.layoutSnapshot;
          const nextRatio: CanvasRatio = chosen.boundCanvasRatio || prevSnap.canvasRatio || '9:16';
          base.layoutSnapshot = {
            ...(prevSnap.layout === chosen.layout ? structuredClone(prevSnap) : {}),
            canvasRatio: nextRatio,
            layout: chosen.layout,
            ...(chosen.layout === 'grid'
              ? {
                  gridPresetId: chosen.gridPresetId ?? null,
                  gridLayout: chosen.gridLayout ? structuredClone(chosen.gridLayout) : prevSnap.gridLayout ?? null,
                  gridWindowY: chosen.windowEnabled ? chosen.windowY ?? null : null,
                  gridWindowH: chosen.windowEnabled ? chosen.windowH ?? null : null,
                }
              : {}),
          };
        } else {
          base.layoutSnapshot = structuredClone(sourcePreset.layoutSnapshot);
        }
      } else if (bindMode === 'ratios' && selectedRatios.length > 0) {
        base.layoutSnapshot = {
          ...structuredClone(sourcePreset.layoutSnapshot),
          canvasRatio: selectedRatios[0],
        };
      }
      // 若用户主动切到「不限排版」(bindMode === 'any')，不再强制绑定旧画布快照
    }
    return base;
  }, [
    mode,
    sourcePreset,
    name,
    category,
    layers,
    bindMode,
    selectedLayoutIds,
    selectedRatios,
    bindingTouched,
    layoutChoices,
  ]);

  const previewSpec = useMemo(
    () => resolvePresetPreviewSpec(draftPreset, layoutChoices),
    [draftPreset, layoutChoices]
  );

  // 新建模板切换目标画幅比例（如 9:16 -> 1:1）时，自动按比例重算默认 Y/X，避免新建卡片贴底
  const prevCanvasRef = useRef<{ w: number; h: number }>({
    w: previewSpec.width,
    h: previewSpec.height,
  });
  useEffect(() => {
    const prev = prevCanvasRef.current;
    if (prev.w === previewSpec.width && prev.h === previewSpec.height) return;
    prevCanvasRef.current = { w: previewSpec.width, h: previewSpec.height };
    if (mode !== 'create') return;
    setLayers((cur) =>
      cur.map((l) => {
        const nextW = Math.min(l.w || 880, Math.round(previewSpec.width * 0.86));
        const nextX = Math.max(0, Math.min(previewSpec.width - nextW, Math.round((previewSpec.width - nextW) / 2)));
        const nextY = Math.max(
          0,
          Math.min(previewSpec.height - (l.h || 200), Math.round((previewSpec.height - (l.h || 200)) / 2))
        );
        return { ...l, w: nextW, x: nextX, y: nextY, anchor: 'canvas', anchorOffsetY: undefined };
      })
    );
  }, [mode, previewSpec.width, previewSpec.height]);

  const mainCellSlot = useMemo(() => {
    const slots = slotsFor(
      typeof previewSpec.splitY === 'number' ? previewSpec.splitY : 0.5,
      previewSpec.longPosition === 'bottom' ? 'bottom' : 'top',
      previewSpec.height,
      previewSpec.layout,
      {
        windowY: previewSpec.layout === 'duet' ? previewSpec.duetWindowY : null,
        windowH: previewSpec.layout === 'duet' ? previewSpec.duetWindowH : null,
        splitX: previewSpec.layout === 'duet' ? previewSpec.duetSplitX : null,
        duetSwapVideos: previewSpec.layout === 'duet' ? previewSpec.duetSwapVideos : null,
        pipX: previewSpec.layout === 'pip' ? previewSpec.pipX : null,
        pipY: previewSpec.layout === 'pip' ? previewSpec.pipY : null,
        pipW: previewSpec.layout === 'pip' ? previewSpec.pipW : null,
        pipH: previewSpec.layout === 'pip' ? previewSpec.pipH : null,
        pipSwapVideos: previewSpec.layout === 'pip' ? previewSpec.pipSwapVideos : null,
        gridLayout: previewSpec.gridLayout,
        gridWindowY: previewSpec.gridWindowY,
        gridWindowH: previewSpec.gridWindowH,
      },
      previewSpec.width
    );
    const cell = slots.long;
    const cellW = cell?.w ?? previewSpec.width;
    const cellH = cell?.h ?? 0;
    const cellX = cell?.x ?? 0;
    const cellY = cell?.y ?? 0;
    if (!cell || cellW <= 0 || cellH <= 0) return null;
    // 只有当主格明显小于整张画布宽度（例如 1:1左2右1 的右侧主格）或明显小于整高时提供「对齐主格」
    const isSubRegion = cellW < previewSpec.width * 0.92 || cellH < previewSpec.height * 0.92;
    return isSubRegion ? { x: cellX, y: cellY, w: cellW, h: cellH } : null;
  }, [previewSpec]);

  const titleIdx = useMemo(() => findPrimaryTitleIndex(layers), [layers]);
  const waIdx = useMemo(() => findPrimaryWaIndex(layers), [layers]);
  const titleLayer = titleIdx >= 0 ? (layers[titleIdx] as TextCardLayer) : null;
  const waLayer = waIdx >= 0 ? (layers[waIdx] as WaCardLayer) : null;
  const extraLayerCount = useMemo(
    () => layers.filter((_, i) => i !== titleIdx && i !== waIdx).length,
    [layers, titleIdx, waIdx]
  );

  const customChoices = useMemo(
    () => layoutChoices.filter((c) => c.category === 'custom_grid'),
    [layoutChoices]
  );
  const basicChoices = useMemo(
    () => layoutChoices.filter((c) => c.category === 'basic'),
    [layoutChoices]
  );
  const builtinChoices = useMemo(
    () => layoutChoices.filter((c) => c.category === 'builtin_grid'),
    [layoutChoices]
  );

  const updateTitleLayer = (patch: Partial<TextCardLayer>) => {
    setLayers((prev) => {
      const idx = findPrimaryTitleIndex(prev);
      if (idx < 0) return prev;
      return prev.map((l, i) => (i === idx ? ({ ...l, ...patch } as Layer) : l));
    });
  };

  const updateWaLayer = (patch: Partial<WaCardLayer>) => {
    setLayers((prev) => {
      const idx = findPrimaryWaIndex(prev);
      if (idx < 0) return prev;
      return prev.map((l, i) => (i === idx ? ({ ...l, ...patch } as Layer) : l));
    });
  };

  const getWaPreviewTime = (layer?: Pick<WaCardLayer, 'start' | 'fadeIn'> | null): number => {
    const start = layer?.start ?? 15;
    const fadeIn = layer?.fadeIn ?? 0;
    return Math.min(35, Math.max(16, Math.ceil(start + fadeIn + 1)));
  };

  const toggleTitleEnabled = () => {
    if (titleLayer) {
      updateTitleLayer({ enabled: titleLayer.enabled === false });
      if (titleLayer.enabled === false) setReviewTime(2);
    } else {
      const starter = buildStarterLayers(previewSpec.width, previewSpec.height)[0];
      setLayers((prev) => [starter, ...prev]);
      setReviewTime(2);
    }
  };

  const toggleWaEnabled = () => {
    if (waLayer) {
      updateWaLayer({ enabled: waLayer.enabled === false });
      if (waLayer.enabled === false) setReviewTime(getWaPreviewTime(waLayer));
    } else {
      const starter = buildStarterLayers(previewSpec.width, previewSpec.height)[1];
      setLayers((prev) => [...prev, starter]);
      setReviewTime(getWaPreviewTime(waLayer));
    }
  };

  const placeLayerInBox = (
    target: 'title' | 'wa',
    box: { x: number; y: number; w: number; h: number },
    vertical: 'top' | 'center' | 'bottom'
  ) => {
    const layer = target === 'title' ? titleLayer : waLayer;
    if (!layer) return;
    const padX = Math.round(Math.min(44, box.w * 0.06));
    const maxW = Math.max(240, box.w - padX * 2);
    const nextW = Math.min(layer.w || maxW, maxW);
    const nextX = Math.round(box.x + (box.w - nextW) / 2);
    const estH = layer.h || 200;
    let nextY = Math.round(box.y + (box.h - estH) / 2);
    if (vertical === 'top') nextY = Math.round(box.y + Math.max(24, box.h * 0.12));
    if (vertical === 'bottom') nextY = Math.round(box.y + box.h - estH - Math.max(28, box.h * 0.12));
    nextY = Math.max(0, Math.min(previewSpec.height - estH, nextY));

    if (target === 'title' && titleLayer) {
      const scaleRatio = nextW < (titleLayer.w || nextW) ? nextW / Math.max(1, titleLayer.w || nextW) : 1;
      const curSize = titleLayer.font?.size || 54;
      const nextFontSize =
        scaleRatio < 0.88
          ? Math.max(30, Math.round(curSize * Math.max(0.68, scaleRatio)))
          : curSize;
      updateTitleLayer({
        x: nextX,
        y: nextY,
        w: nextW,
        font: {
          ...titleLayer.font,
          size: nextFontSize,
        },
        anchor: 'canvas',
        anchorOffsetY: undefined,
      });
      setReviewTime(2);
    } else {
      updateWaLayer({
        x: nextX,
        y: nextY,
        w: nextW,
        anchor: 'canvas',
        anchorOffsetY: undefined,
      });
      setReviewTime(getWaPreviewTime(waLayer));
    }
  };

  const handleAutoFitAllToPreview = () => {
    const box = mainCellSlot || { x: 0, y: 0, w: previewSpec.width, h: previewSpec.height };
    if (titleLayer && titleLayer.enabled !== false) {
      placeLayerInBox('title', box, 'center');
    }
    if (waLayer && waLayer.enabled !== false) {
      placeLayerInBox('wa', box, 'center');
    }
  };

  const toggleLayoutId = (id: string) => {
    const next = selectedLayoutIds.includes(id)
      ? selectedLayoutIds.filter((x) => x !== id)
      : [...selectedLayoutIds, id];
    setBindingTouched(true);
    setBindMode('layouts');
    setSelectedLayoutIds(next);
    if (!categoryTouched && next.length > 0) {
      setCategory(computeAutoCategory('layouts', next, selectedRatios));
    }
  };

  const toggleRatio = (r: CanvasRatio) => {
    const next = selectedRatios.includes(r)
      ? selectedRatios.filter((x) => x !== r)
      : [...selectedRatios, r];
    setBindingTouched(true);
    setBindMode('ratios');
    setSelectedRatios(next);
    if (!categoryTouched && next.length > 0) {
      setCategory(computeAutoCategory('ratios', selectedLayoutIds, next));
    }
  };

  const handleSubmit = async (openInMainCanvas = false) => {
    if (!name.trim()) {
      alert('请输入模板名称！');
      return;
    }
    if (bindMode === 'layouts' && selectedLayoutIds.length === 0) {
      alert('请至少勾选 1 个适用排版，或切换到「按画幅通用」/「不限排版」！');
      return;
    }
    if (bindMode === 'ratios' && selectedRatios.length === 0) {
      alert('请至少勾选 1 个适用画幅比例！');
      return;
    }
    setBusy(true);
    try {
      await onSave(draftPreset, { openInMainCanvas });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const resolvedTitleY = titleLayer
    ? resolveLayerY(titleLayer, previewSpec.rowSplitPx, previewSpec.defaultSplitPx, previewSpec.height)
    : 0;
  const resolvedWaY = waLayer
    ? resolveLayerY(waLayer, previewSpec.rowSplitPx, previewSpec.defaultSplitPx, previewSpec.height)
    : 0;

  const fullCanvasBox = { x: 0, y: 0, w: previewSpec.width, h: previewSpec.height };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100001,
        background: 'rgba(4, 6, 16, 0.82)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 980,
          maxWidth: '95vw',
          height: '88vh',
          maxHeight: 820,
          background: '#101425',
          border: '1px solid #2a3454',
          borderRadius: 12,
          boxShadow: '0 28px 70px rgba(0, 0, 0, 0.82)',
          color: '#e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* 顶栏 */}
        <div
          style={{
            padding: '11px 16px',
            background: '#161b31',
            borderBottom: '1px solid #232b4a',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 7,
                background:
                  mode === 'create'
                    ? 'linear-gradient(135deg, #10b981, #0ea5e9)'
                    : mode === 'clone'
                    ? 'linear-gradient(135deg, #a855f7, #38bdf8)'
                    : 'linear-gradient(135deg, #2563eb, #38bdf8)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              <Sparkles size={15} />
            </div>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc' }}>
                {mode === 'create'
                  ? '新建简洁预设模板'
                  : mode === 'clone'
                  ? `复制并定制模板：${sourcePreset?.name || ''}`
                  : `编辑模板：${sourcePreset?.name || ''}`}
              </div>
              <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
                左侧按真实比例实时预览，右侧直接配置适用排版、封面标题与邀约号码卡
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: 4,
            }}
          >
            <X size={17} />
          </button>
        </div>

        {/* 主体：左实时舞台 + 右精简表单 */}
        <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
          {/* 左侧：实时真比例预览 */}
          <div
            style={{
              width: 360,
              flexShrink: 0,
              background: '#0a0e1b',
              borderRight: '1px solid #1e2542',
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
              overflowY: 'auto',
            }}
          >
            {/* 预览阶段快捷切换 */}
            <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <div
                style={{
                  display: 'inline-flex',
                  background: '#12172b',
                  border: '1px solid #252d4f',
                  borderRadius: 6,
                  padding: 2,
                  gap: 2,
                }}
              >
                <button
                  type="button"
                  onClick={() => setReviewTime(2)}
                  style={{
                    height: 22,
                    padding: '0 8px',
                    borderRadius: 4,
                    border: 'none',
                    background: reviewTime <= 8 ? '#2563eb' : 'transparent',
                    color: reviewTime <= 8 ? '#fff' : '#94a3b8',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  02s 封面标题
                </button>
                <button
                  type="button"
                  onClick={() => setReviewTime(getWaPreviewTime(waLayer))}
                  style={{
                    height: 22,
                    padding: '0 8px',
                    borderRadius: 4,
                    border: 'none',
                    background: reviewTime >= 10 ? '#059669' : 'transparent',
                    color: reviewTime >= 10 ? '#fff' : '#94a3b8',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  15s 邀约卡
                </button>
              </div>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: '#7dd3fc',
                  background: 'rgba(56, 189, 248, 0.12)',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  padding: '2px 7px',
                  borderRadius: 5,
                  whiteSpace: 'nowrap',
                }}
              >
                {previewSpec.canvasRatio} · {previewSpec.width}×{previewSpec.height}
              </span>
            </div>

            {/* 舞台容器 */}
            <div
              style={{
                width: '100%',
                flex: 1,
                minHeight: 280,
                background: '#060912',
                border: '1px solid #1b223e',
                borderRadius: 10,
                padding: 10,
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <PresetStagePreview
                layers={layers}
                reviewTime={reviewTime}
                maxStageW={306}
                maxStageH={450}
                sampleMode={sampleMode}
                currentRowTitle={currentRowTitle}
                onSeekTime={setReviewTime}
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

            <button
              type="button"
              onClick={handleAutoFitAllToPreview}
              style={{
                width: '100%',
                height: 30,
                borderRadius: 6,
                border: '1px solid rgba(56, 189, 248, 0.38)',
                background: 'rgba(56, 189, 248, 0.12)',
                color: '#bae6fd',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
              }}
              title="按当前所选排版与画幅尺寸，一键将标题卡与邀约卡居中归位"
            >
              <Wand2 size={13} />
              <span>
                {mainCellSlot ? '一键对齐主画面格居中' : `一键适配 ${previewSpec.canvasRatio} 居中位置`}
              </span>
            </button>
          </div>

          {/* 右侧：4 个简洁清晰的配置模块 */}
          <div
            style={{
              flex: 1,
              minWidth: 0,
              overflowY: 'auto',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            {/* ① 基础信息 + 适用排版绑定 */}
            <section
              style={{
                background: '#14192e',
                border: '1px solid #222a48',
                borderRadius: 8,
                padding: '11px 13px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1', display: 'block', marginBottom: 4 }}>
                    模板名称
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：琥珀暖金-方形"
                    style={{
                      width: '100%',
                      height: 30,
                      padding: '0 9px',
                      fontSize: 12,
                      background: '#090d18',
                      border: '1px solid #2a3556',
                      borderRadius: 5,
                      color: '#fff',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1', display: 'block', marginBottom: 4 }}>
                    归类分组
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => {
                      setCategoryTouched(true);
                      setCategory(e.target.value);
                    }}
                    placeholder="如：1:1左2右1 / 9:16"
                    style={{
                      width: '100%',
                      height: 30,
                      padding: '0 9px',
                      fontSize: 12,
                      background: '#090d18',
                      border: '1px solid #2a3556',
                      borderRadius: 5,
                      color: '#d8b4fe',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />
                </div>
              </div>

              {userCategories.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 10.5, color: '#64748b' }}>已有分组：</span>
                  {userCategories.slice(0, 8).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setCategoryTouched(true);
                        setCategory(cat);
                      }}
                      style={{
                        padding: '1px 7px',
                        fontSize: 10.5,
                        borderRadius: 4,
                        border: category === cat ? '1px solid #c084fc' : '1px solid #252e4e',
                        background:
                          category === cat ? 'rgba(168, 85, 247, 0.22)' : 'rgba(255,255,255,0.03)',
                        color: category === cat ? '#f3e8ff' : '#94a3b8',
                        cursor: 'pointer',
                      }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}

              {/* 适用排版选择（实时联动左侧预览画幅与分屏参考线） */}
              <div style={{ borderTop: '1px solid #1f2744', paddingTop: 9, display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: '#e0f2fe' }}>
                    <Link2 size={13} color="#38bdf8" />
                    <span>适用排版模板（点击切换预览比例）</span>
                  </span>
                  <div style={{ display: 'inline-flex', gap: 4 }}>
                    {(
                      [
                        { id: 'layouts', label: '指定排版' },
                        { id: 'ratios', label: '按画幅通用' },
                        { id: 'any', label: '不限排版' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setBindingTouched(true);
                          setBindMode(m.id);
                          if (!categoryTouched) {
                            setCategory(computeAutoCategory(m.id, selectedLayoutIds, selectedRatios));
                          }
                        }}
                        style={{
                          height: 22,
                          padding: '0 8px',
                          borderRadius: 4,
                          fontSize: 10.5,
                          fontWeight: bindMode === m.id ? 700 : 500,
                          border: bindMode === m.id ? '1px solid #38bdf8' : '1px solid #252f4f',
                          background: bindMode === m.id ? 'rgba(56, 189, 248, 0.18)' : 'transparent',
                          color: bindMode === m.id ? '#e0f2fe' : '#94a3b8',
                          cursor: 'pointer',
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {bindMode === 'layouts' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {customChoices.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {customChoices.map((c) => {
                          const checked = selectedLayoutIds.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => toggleLayoutId(c.id)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '3px 8px',
                                borderRadius: 5,
                                fontSize: 11,
                                cursor: 'pointer',
                                border: checked ? '1px solid #38bdf8' : '1px solid #26314a',
                                background: checked ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.03)',
                                color: checked ? '#e0f2fe' : '#cbd5e1',
                              }}
                            >
                              {checked ? <CheckSquare size={11.5} color="#38bdf8" /> : <Square size={11.5} color="#64748b" />}
                              <span>{cleanLayoutChoiceName(c.name)}</span>
                              {c.boundCanvasRatio && (
                                <span style={{ fontSize: 9.5, color: '#94a3b8' }}>{c.boundCanvasRatio}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {[...basicChoices, ...builtinChoices].map((c) => {
                        const checked = selectedLayoutIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleLayoutId(c.id)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '3px 7px',
                              borderRadius: 5,
                              fontSize: 10.5,
                              cursor: 'pointer',
                              border: checked ? '1px solid #38bdf8' : '1px solid #222b44',
                              background: checked ? 'rgba(56, 189, 248, 0.16)' : 'rgba(255,255,255,0.02)',
                              color: checked ? '#e0f2fe' : '#94a3b8',
                            }}
                          >
                            {checked ? <CheckSquare size={11} color="#38bdf8" /> : <Square size={11} color="#64748b" />}
                            <span>{cleanLayoutChoiceName(c.name)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {bindMode === 'ratios' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {RATIO_OPTIONS.map((opt) => {
                      const checked = selectedRatios.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => toggleRatio(opt.value)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '4px 10px',
                            borderRadius: 5,
                            fontSize: 11,
                            fontWeight: checked ? 700 : 500,
                            cursor: 'pointer',
                            border: checked ? '1px solid #38bdf8' : '1px solid #26314a',
                            background: checked ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255,255,255,0.03)',
                            color: checked ? '#e0f2fe' : '#cbd5e1',
                          }}
                        >
                          {checked ? <CheckSquare size={12} color="#38bdf8" /> : <Square size={12} color="#64748b" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {bindMode === 'any' && (
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>
                    此模板将标记为通用模板，不限制适用排版（预览默认按 9:16 展示）。
                  </div>
                )}
              </div>
            </section>

            {/* ② 开头封面标题卡 */}
            <section
              style={{
                background: '#14192e',
                border: '1px solid #222a48',
                borderRadius: 8,
                padding: '11px 13px',
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
              }}
              onMouseDown={() => reviewTime > 8 && titleLayer?.enabled !== false && setReviewTime(2)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#f1f5f9' }}>
                  <Type size={13.5} color="#38bdf8" />
                  <span>开头封面标题</span>
                </div>
                <button
                  type="button"
                  onClick={toggleTitleEnabled}
                  style={{
                    height: 22,
                    padding: '0 9px',
                    borderRadius: 999,
                    border:
                      titleLayer && titleLayer.enabled !== false
                        ? '1px solid rgba(56, 189, 248, 0.45)'
                        : '1px solid #2a3454',
                    background:
                      titleLayer && titleLayer.enabled !== false
                        ? 'rgba(56, 189, 248, 0.18)'
                        : 'transparent',
                    color: titleLayer && titleLayer.enabled !== false ? '#7dd3fc' : '#64748b',
                    fontSize: 10.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {titleLayer && titleLayer.enabled !== false ? '已启用' : '+ 添加封面标题'}
                </button>
              </div>

              {titleLayer && titleLayer.enabled !== false && (
                <>
                  {/* 快捷配色 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 10.5, color: '#94a3b8' }}>配色：</span>
                    {TITLE_SWATCHES.map((sw) => (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => {
                          updateTitleLayer({
                            boxEnabled: sw.boxEnabled,
                            bgColor: sw.bgColor,
                            bgOpacity: sw.bgOpacity,
                            bgGradient: null,
                            font: {
                              ...titleLayer.font,
                              color: sw.color,
                              stroke: sw.strokeWidth
                                ? { color: sw.strokeColor || '#000000', width: sw.strokeWidth }
                                : undefined,
                            },
                            stroke: sw.borderWidth
                              ? { color: sw.borderColor || '#FFFFFF', width: sw.borderWidth }
                              : undefined,
                            radius: sw.radius,
                          });
                          setReviewTime(2);
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '2px 7px',
                          borderRadius: 5,
                          border: '1px solid #293354',
                          background: '#0c1020',
                          color: '#cbd5e1',
                          fontSize: 10.5,
                          cursor: 'pointer',
                        }}
                      >
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: 3,
                            background: sw.boxEnabled ? sw.bgColor : 'transparent',
                            border: sw.boxEnabled ? '1px solid rgba(255,255,255,0.35)' : '1px dashed #cbd5e1',
                            display: 'inline-block',
                          }}
                        />
                        <span>{sw.label}</span>
                      </button>
                    ))}
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: '#94a3b8', marginLeft: 4 }}>
                      <span>底色</span>
                      <input
                        type="color"
                        value={titleLayer.bgColor || '#B45309'}
                        onChange={(e) => {
                          updateTitleLayer({
                            boxEnabled: true,
                            bgOpacity: Math.max(0.85, titleLayer.bgOpacity ?? 1),
                            bgColor: e.target.value,
                            bgGradient: undefined,
                          });
                          setReviewTime(2);
                        }}
                        style={{ width: 22, height: 20, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                      />
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: '#94a3b8' }}>
                      <span>字色</span>
                      <input
                        type="color"
                        value={titleLayer.font?.color || '#FFFFFF'}
                        onChange={(e) => {
                          updateTitleLayer({
                            font: {
                              ...titleLayer.font,
                              color: e.target.value,
                            },
                          });
                          setReviewTime(2);
                        }}
                        style={{ width: 22, height: 20, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                      />
                    </label>
                  </div>

                  {/* 快捷摆位 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 10.5, color: '#94a3b8' }}>快捷摆位：</span>
                    <button
                      type="button"
                      onClick={() => placeLayerInBox('title', fullCanvasBox, 'top')}
                      style={{ padding: '2px 7px', borderRadius: 4, border: '1px solid #26314a', background: '#0c1020', color: '#cbd5e1', fontSize: 10.5, cursor: 'pointer' }}
                    >
                      偏上
                    </button>
                    <button
                      type="button"
                      onClick={() => placeLayerInBox('title', fullCanvasBox, 'center')}
                      style={{ padding: '2px 7px', borderRadius: 4, border: '1px solid #26314a', background: '#0c1020', color: '#cbd5e1', fontSize: 10.5, cursor: 'pointer' }}
                    >
                      整幅居中
                    </button>
                    <button
                      type="button"
                      onClick={() => placeLayerInBox('title', fullCanvasBox, 'bottom')}
                      style={{ padding: '2px 7px', borderRadius: 4, border: '1px solid #26314a', background: '#0c1020', color: '#cbd5e1', fontSize: 10.5, cursor: 'pointer' }}
                    >
                      偏下
                    </button>
                    {mainCellSlot && (
                      <button
                        type="button"
                        onClick={() => placeLayerInBox('title', mainCellSlot, 'center')}
                        style={{
                          padding: '2px 8px',
                          borderRadius: 4,
                          border: '1px solid rgba(56, 189, 248, 0.45)',
                          background: 'rgba(56, 189, 248, 0.14)',
                          color: '#7dd3fc',
                          fontSize: 10.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        对齐主画面格居中
                      </button>
                    )}
                  </div>

                  {/* 精简尺寸/位置滑块 */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px 14px', fontSize: 10.5, color: '#94a3b8' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 42, flexShrink: 0 }}>字号</span>
                      <input
                        type="range"
                        min={26}
                        max={92}
                        value={Math.round(titleLayer.font?.size || 52)}
                        onChange={(e) => {
                          updateTitleLayer({
                            font: {
                              ...titleLayer.font,
                              size: Number(e.target.value),
                            },
                          });
                          setReviewTime(2);
                        }}
                        style={{ flex: 1 }}
                      />
                      <span style={{ width: 32, textAlign: 'right', color: '#e2e8f0' }}>
                        {Math.round(titleLayer.font?.size || 52)}
                      </span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 42, flexShrink: 0 }}>宽度</span>
                      <input
                        type="range"
                        min={260}
                        max={previewSpec.width}
                        value={Math.min(previewSpec.width, Math.round(titleLayer.w || 900))}
                        onChange={(e) => {
                          const w = Number(e.target.value);
                          const cx = (titleLayer.x ?? 0) + (titleLayer.w ?? w) / 2;
                          const nextX = Math.max(0, Math.min(previewSpec.width - w, Math.round(cx - w / 2)));
                          updateTitleLayer({ w, x: nextX });
                          setReviewTime(2);
                        }}
                        style={{ flex: 1 }}
                      />
                      <span style={{ width: 32, textAlign: 'right', color: '#e2e8f0' }}>
                        {Math.round(titleLayer.w || 900)}
                      </span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 42, flexShrink: 0 }}>水平 X</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, previewSpec.width - (titleLayer.w || 300))}
                        value={Math.max(0, Math.round(titleLayer.x ?? 0))}
                        onChange={(e) => {
                          updateTitleLayer({ x: Number(e.target.value) });
                          setReviewTime(2);
                        }}
                        style={{ flex: 1 }}
                      />
                      <span style={{ width: 32, textAlign: 'right', color: '#e2e8f0' }}>
                        {Math.round(titleLayer.x ?? 0)}
                      </span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 42, flexShrink: 0 }}>纵向 Y</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, previewSpec.height - (titleLayer.h || 160))}
                        value={Math.max(0, Math.round(resolvedTitleY))}
                        onChange={(e) => {
                          updateTitleLayer({
                            y: Number(e.target.value),
                            anchor: 'canvas',
                            anchorOffsetY: undefined,
                          });
                          setReviewTime(2);
                        }}
                        style={{ flex: 1 }}
                      />
                      <span style={{ width: 32, textAlign: 'right', color: '#e2e8f0' }}>
                        {Math.round(resolvedTitleY)}
                      </span>
                    </label>
                  </div>
                </>
              )}
            </section>

            {/* ③ WhatsApp 邀约号码卡 */}
            <section
              style={{
                background: '#14192e',
                border: '1px solid #222a48',
                borderRadius: 8,
                padding: '11px 13px',
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
              }}
              onMouseDown={() =>
                waLayer?.enabled !== false &&
                reviewTime < (waLayer?.start ?? 15) + (waLayer?.fadeIn ?? 0) + 0.1 &&
                setReviewTime(getWaPreviewTime(waLayer))
              }
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#f1f5f9' }}>
                  <Phone size={13.5} color="#34d399" />
                  <span>邀约号码卡</span>
                </div>
                <button
                  type="button"
                  onClick={toggleWaEnabled}
                  style={{
                    height: 22,
                    padding: '0 9px',
                    borderRadius: 999,
                    border:
                      waLayer && waLayer.enabled !== false
                        ? '1px solid rgba(52, 211, 153, 0.45)'
                        : '1px solid #2a3454',
                    background:
                      waLayer && waLayer.enabled !== false
                        ? 'rgba(52, 211, 153, 0.16)'
                        : 'transparent',
                    color: waLayer && waLayer.enabled !== false ? '#6ee7b7' : '#64748b',
                    fontSize: 10.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {waLayer && waLayer.enabled !== false ? '已启用' : '+ 添加邀约卡'}
                </button>
              </div>

              {waLayer && waLayer.enabled !== false && (
                <>
                  {/* 版式切换 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 10.5, color: '#94a3b8' }}>版式：</span>
                    {QUICK_WA_VARIANTS.map((v) => {
                      const active = (waLayer.variant || 'dual-pill') === v.value;
                      return (
                        <button
                          key={v.value}
                          type="button"
                          onClick={() => {
                            updateWaLayer(buildWaVariantPatch(waLayer, v.value, previewSpec.width));
                            setReviewTime(getWaPreviewTime(waLayer));
                          }}
                          style={{
                            padding: '3px 8px',
                            borderRadius: 5,
                            fontSize: 10.5,
                            fontWeight: active ? 700 : 500,
                            border: active ? '1px solid #34d399' : '1px solid #26314a',
                            background: active ? 'rgba(52, 211, 153, 0.18)' : '#0c1020',
                            color: active ? '#a7f3d0' : '#cbd5e1',
                            cursor: 'pointer',
                          }}
                          title={WA_VARIANT_LABELS[v.value]}
                        >
                          {v.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* 色系快捷选择 */}
                  {(waLayer.variant || 'dual-pill') === 'dual-pill' ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 10.5, color: '#94a3b8' }}>胶囊色：</span>
                      {QUICK_PILL_THEMES.map((t) => {
                        const active = (waLayer.pillTheme || 'amber-gold') === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              updateWaLayer(buildWaPillThemePatch(waLayer, t.id));
                              setReviewTime(getWaPreviewTime(waLayer));
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '2px 7px',
                              borderRadius: 5,
                              border: active ? '1px solid #34d399' : '1px solid #293354',
                              background: active ? 'rgba(52, 211, 153, 0.14)' : '#0c1020',
                              color: active ? '#a7f3d0' : '#cbd5e1',
                              fontSize: 10.5,
                              cursor: 'pointer',
                            }}
                          >
                            <span
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: 999,
                                background: t.color,
                                border: '1px solid rgba(255,255,255,0.45)',
                              }}
                            />
                            <span>{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 10.5, color: '#94a3b8' }}>卡片色：</span>
                      {WA_CARD_THEMES.slice(0, 7).map((t) => (
                        <button
                          key={t.label}
                          type="button"
                          onClick={() => {
                            updateWaLayer(buildWaCardThemePatch(waLayer, t));
                            setReviewTime(getWaPreviewTime(waLayer));
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '2px 7px',
                            borderRadius: 5,
                            border: '1px solid #293354',
                            background: '#0c1020',
                            color: '#cbd5e1',
                            fontSize: 10.5,
                            cursor: 'pointer',
                          }}
                        >
                          <span
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: 3,
                              background: t.bg,
                              border: '1px solid rgba(255,255,255,0.35)',
                            }}
                          />
                          <span>{t.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* 排列方向 + 宽度模式 */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontSize: 10.5, color: '#94a3b8' }}>号码排列：</span>
                      {(['vertical', 'horizontal'] as const).map((dir) => {
                        const effDir =
                          waLayer.phoneLayout ||
                          ((waLayer.variant || 'dual-pill') === 'sandwich' ? 'horizontal' : 'vertical');
                        const active = effDir === dir;
                        return (
                          <button
                            key={dir}
                            type="button"
                            onClick={() => {
                              updateWaLayer({ phoneLayout: dir });
                              setReviewTime(getWaPreviewTime(waLayer));
                            }}
                            style={{
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontSize: 10.5,
                              fontWeight: active ? 700 : 500,
                              border: active ? '1px solid #38bdf8' : '1px solid #26314a',
                              background: active ? 'rgba(56, 189, 248, 0.16)' : '#0c1020',
                              color: active ? '#e0f2fe' : '#cbd5e1',
                              cursor: 'pointer',
                            }}
                          >
                            {dir === 'vertical' ? '竖排' : '横排'}
                          </button>
                        );
                      })}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontSize: 10.5, color: '#94a3b8' }}>宽度模式：</span>
                      {(
                        [
                          { id: 'auto', label: '自适应' },
                          { id: 'fixed', label: '定宽' },
                          { id: 'fullWidth', label: '通栏' },
                        ] as const
                      ).map((modeOpt) => {
                        const active = (waLayer.sizing || 'auto') === modeOpt.id;
                        return (
                          <button
                            key={modeOpt.id}
                            type="button"
                            onClick={() => {
                              if (modeOpt.id === 'fullWidth') {
                                updateWaLayer(buildWaFullWidthPatch(waLayer, previewSpec.width));
                              } else {
                                updateWaLayer({ sizing: modeOpt.id });
                              }
                              setReviewTime(getWaPreviewTime(waLayer));
                            }}
                            style={{
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontSize: 10.5,
                              fontWeight: active ? 700 : 500,
                              border: active ? '1px solid #34d399' : '1px solid #26314a',
                              background: active ? 'rgba(52, 211, 153, 0.16)' : '#0c1020',
                              color: active ? '#a7f3d0' : '#cbd5e1',
                              cursor: 'pointer',
                            }}
                          >
                            {modeOpt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 号码 + 邀约正文 */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 10 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                        <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                          联系号码（一行一个）
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const nextPhones = reversePhoneLines(waLayer.phones || '');
                            if (nextPhones !== (waLayer.phones || '')) {
                              updateWaLayer({ phones: nextPhones });
                              setReviewTime(getWaPreviewTime(waLayer));
                            }
                          }}
                          disabled={reversePhoneLines(waLayer.phones || '') === (waLayer.phones || '')}
                          title="对调第 1 行与第 2 行号码顺序"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            padding: '1px 6px',
                            borderRadius: 4,
                            fontSize: 10,
                            border: '1px solid #2a3656',
                            background: '#0c1020',
                            color: reversePhoneLines(waLayer.phones || '') === (waLayer.phones || '') ? '#475569' : '#7dd3fc',
                            cursor: reversePhoneLines(waLayer.phones || '') === (waLayer.phones || '') ? 'not-allowed' : 'pointer',
                          }}
                        >
                          <ArrowUpDown size={10} />
                          <span>对调号码</span>
                        </button>
                      </div>
                      <RichTextEditor
                        value={waLayer.phones || ''}
                        onChange={(val) => {
                          updateWaLayer({ phones: val });
                          setReviewTime(getWaPreviewTime(waLayer));
                        }}
                        placeholder="+44 7xxx xxxxxx"
                        minRows={2}
                      />
                    </div>
                    <div>
                      <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 4 }}>
                        邀约文案（可留空仅显号码）
                      </div>
                      <RichTextEditor
                        value={waLayer.defaultText || ''}
                        onChange={(val) => {
                          updateWaLayer({ defaultText: val });
                          setReviewTime(getWaPreviewTime(waLayer));
                        }}
                        placeholder="Want to Grow Closer to God?..."
                        minRows={2}
                      />
                    </div>
                  </div>

                  {/* 摆位与滑块 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 10.5, color: '#94a3b8' }}>快捷摆位：</span>
                    <button
                      type="button"
                      onClick={() => placeLayerInBox('wa', fullCanvasBox, 'top')}
                      style={{ padding: '2px 7px', borderRadius: 4, border: '1px solid #26314a', background: '#0c1020', color: '#cbd5e1', fontSize: 10.5, cursor: 'pointer' }}
                    >
                      偏上
                    </button>
                    <button
                      type="button"
                      onClick={() => placeLayerInBox('wa', fullCanvasBox, 'center')}
                      style={{ padding: '2px 7px', borderRadius: 4, border: '1px solid #26314a', background: '#0c1020', color: '#cbd5e1', fontSize: 10.5, cursor: 'pointer' }}
                    >
                      整幅居中
                    </button>
                    <button
                      type="button"
                      onClick={() => placeLayerInBox('wa', fullCanvasBox, 'bottom')}
                      style={{ padding: '2px 7px', borderRadius: 4, border: '1px solid #26314a', background: '#0c1020', color: '#cbd5e1', fontSize: 10.5, cursor: 'pointer' }}
                    >
                      偏下
                    </button>
                    {mainCellSlot && (
                      <button
                        type="button"
                        onClick={() => placeLayerInBox('wa', mainCellSlot, 'center')}
                        style={{
                          padding: '2px 8px',
                          borderRadius: 4,
                          border: '1px solid rgba(52, 211, 153, 0.45)',
                          background: 'rgba(52, 211, 153, 0.14)',
                          color: '#6ee7b7',
                          fontSize: 10.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        对齐主画面格居中
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px 14px', fontSize: 10.5, color: '#94a3b8' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 42, flexShrink: 0 }}>宽度</span>
                      <input
                        type="range"
                        min={320}
                        max={previewSpec.width}
                        value={Math.min(previewSpec.width, Math.round(waLayer.w || 880))}
                        onChange={(e) => {
                          const w = Number(e.target.value);
                          const cx = (waLayer.x ?? 0) + (waLayer.w ?? w) / 2;
                          const nextX = Math.max(0, Math.min(previewSpec.width - w, Math.round(cx - w / 2)));
                          updateWaLayer({ w, x: nextX, sizing: 'fixed' });
                          setReviewTime(getWaPreviewTime(waLayer));
                        }}
                        style={{ flex: 1 }}
                      />
                      <span style={{ width: 32, textAlign: 'right', color: '#e2e8f0' }}>
                        {Math.round(waLayer.w || 880)}
                      </span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 42, flexShrink: 0 }}>出现秒</span>
                      <input
                        type="range"
                        min={0}
                        max={25}
                        value={Math.round(waLayer.start ?? 10)}
                        onChange={(e) => {
                          const s = Number(e.target.value);
                          updateWaLayer({ start: s });
                          setReviewTime(getWaPreviewTime({ start: s, fadeIn: waLayer.fadeIn }));
                        }}
                        style={{ flex: 1 }}
                      />
                      <span style={{ width: 32, textAlign: 'right', color: '#e2e8f0' }}>
                        {Math.round(waLayer.start ?? 10)}s
                      </span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 42, flexShrink: 0 }}>水平 X</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, previewSpec.width - (waLayer.w || 320))}
                        value={Math.max(0, Math.round(waLayer.x ?? 0))}
                        onChange={(e) => {
                          updateWaLayer({ x: Number(e.target.value) });
                          setReviewTime(getWaPreviewTime(waLayer));
                        }}
                        style={{ flex: 1 }}
                      />
                      <span style={{ width: 32, textAlign: 'right', color: '#e2e8f0' }}>
                        {Math.round(waLayer.x ?? 0)}
                      </span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 42, flexShrink: 0 }}>纵向 Y</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, previewSpec.height - (waLayer.h || 180))}
                        value={Math.max(0, Math.round(resolvedWaY))}
                        onChange={(e) => {
                          updateWaLayer({
                            y: Number(e.target.value),
                            anchor: 'canvas',
                            anchorOffsetY: undefined,
                          });
                          setReviewTime(getWaPreviewTime(waLayer));
                        }}
                        style={{ flex: 1 }}
                      />
                      <span style={{ width: 32, textAlign: 'right', color: '#e2e8f0' }}>
                        {Math.round(resolvedWaY)}
                      </span>
                    </label>
                  </div>
                </>
              )}
            </section>

            {/* ④ 保留的高级图层提示 */}
            {extraLayerCount > 0 && (
              <div
                style={{
                  padding: '8px 11px',
                  borderRadius: 7,
                  background: 'rgba(139, 92, 246, 0.1)',
                  border: '1px solid rgba(139, 92, 246, 0.28)',
                  fontSize: 11,
                  color: '#ddd6fe',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Layers size={13} color="#c084fc" style={{ flexShrink: 0 }} />
                <span>
                  此模板还包含 {extraLayerCount} 个贴纸/附加图层，保存时会完整保留；如需自由拖拽精修可点击左下角「保存并去主画布精修」。
                </span>
              </div>
            )}
          </div>
        </div>

        {/* 底部操作栏 */}
        <div
          style={{
            padding: '10px 16px',
            background: '#161b31',
            borderTop: '1px solid #232b4a',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit(true)}
            style={{
              height: 30,
              padding: '0 12px',
              borderRadius: 6,
              border: '1px solid rgba(56, 189, 248, 0.35)',
              background: 'rgba(56, 189, 248, 0.12)',
              color: '#7dd3fc',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
            title="保存并直接套用到当前任务，同时关闭画廊进入主画布自由拖拽精修"
          >
            <ExternalLink size={12.5} />
            <span>保存并去主画布精修</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              style={{
                height: 30,
                padding: '0 14px',
                borderRadius: 6,
                border: '1px solid #2a3454',
                background: 'transparent',
                color: '#94a3b8',
                fontSize: 11.5,
                cursor: 'pointer',
              }}
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSubmit(false)}
              style={{
                height: 30,
                padding: '0 16px',
                borderRadius: 6,
                border: 'none',
                background:
                  mode === 'create'
                    ? 'linear-gradient(135deg, #10b981, #0284c7)'
                    : '#2563eb',
                color: '#fff',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Check size={13.5} />
              <span>{busy ? '保存中…' : mode === 'create' ? '创建新模板' : mode === 'clone' ? '生成副本模板' : '保存修改'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
