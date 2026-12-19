import React, { useState, useMemo, useEffect, useRef } from 'react';
import { getRowLayers } from '../../shared/row-layers.js';
import { preserveExistingPhonesOnPresetSwitch } from '../../shared/phone-groups.js';
import {
  getTopDownDisplayLayers,
  isVideoMediaPath,
} from '../../shared/media-layer.js';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import { Preset, TextCardLayer, MediaLayer, Layer, WaCardLayer, LayerGroupTemplate } from '../../shared/types.js';
import {
  buildDefaultGroupName,
  cloneLayersForInsert,
  duplicateSingleLayer,
  getGroupMembers,
  groupLayersByIds,
  renameLayerGroup,
  ungroupLayersByGroupId,
} from '../../shared/layer-groups.js';
import {
  buildWaVariantPatch,
  makeWaCardLayer,
} from '../../shared/wa-card.js';
import { isBuiltinPreset, BUILTIN_STYLE_GROUPS } from '../../shared/defaults.js';
import { makeTextLayer } from '../../shared/text-layer.js';
import {
  VIDEOKIT_SUBTITLE_STYLES,
  applyTextStyle,
  buildTemplateFile,
  getPresetCategory,
  getPresetStyleGroup,
  matchesPresetFilter,
} from '../../shared/templates.js';
import {
  computeSplitAnchorOffset,
  DEFAULT_GRID_LAYOUT,
  detectSplitAnchorBias,
  getCanvasDimensions,
  layerAnchor,
  primaryHorizontalSplitPx,
  resolveGridWindow,
  resolveLayerY,
  splitPxFor,
} from '../../shared/layout.js';
import { buildScalePatch } from './layer-editor/quickTransform.js';
import { getAllAvailableLayoutChoices } from '../../shared/batch-assign.js';
import {
  buildLayoutSyncPatchForPreset,
  cleanLayoutChoiceName,
  detectRowLayoutChoiceId,
  getLayoutChoiceDisplayName,
  buildLayoutPatchFromPreset,
  captureRowLayoutSnapshot,
  presetHasCanvas,
  getRowEffectiveRatio,
  mergeCustomGridPresets,
  resolvePresetLayoutBinding,
  scorePresetMatchForLayout,
} from '../../shared/preset-layout-binding.js';
import {
  getSameTemplateRows,
  LayerEditScope,
  propagateAddedLayerToRow,
  propagateLayerPatchToRow,
  propagateLayersListToRow,
  readLayerEditScope,
  writeLayerEditScope,
} from './layer-editor/editScope.js';
import { StickerLibraryDrawer, StickerMediaPayload } from './StickerLibraryDrawer.js';
import { PresetSaveScopeModal } from './layer-editor/PresetSaveScopeModal.js';
import { buildPresetUpdatePlan, buildRestoreToPresetPatch, isRowModifiedFromPreset, PresetSaveMode } from './layer-editor/presetSaveFlow.js';
import { LayerInspector } from './VideoKit/LayerInspector.js';
import {
  IxButton,
  IxEmpty,
  IxMenu,
  IxMenuItem,
  IxSegmented,
  IxTag,
} from './inspector/ix.js';
import * as api from '../api/index.js';
import { nanoid } from 'nanoid';
import {
  Eye,
  EyeOff,
  Save,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  X,
  Film,
  Package,
  Clock,
  Copy,
  Pencil,
  Trash2,
  Ungroup,
  CheckSquare,
  Square,
  Link2,
  ClipboardPaste,
  Search,
  RotateCcw,
} from 'lucide-react';

const COMMON_FONTS = [
  { label: '系统默认无衬线 (Arial)', value: 'Arial, Helvetica, sans-serif', category: 'sans' },
  { label: '微软雅黑 / PingFang', value: "'Microsoft YaHei', 'PingFang SC', sans-serif", category: 'chinese' },
  { label: '思源黑体 (Noto Sans SC)', value: "'Noto Sans SC', sans-serif", category: 'chinese' },
  { label: '思源宋体 (Noto Serif SC)', value: "'Noto Serif SC', serif", category: 'chinese' },
  { label: 'Impact 爆款粗黑', value: "'Impact', sans-serif", category: 'trend' },
  { label: 'Bebas Neue 紧凑潮流', value: "'Bebas Neue', sans-serif", category: 'trend' },
  { label: 'Montserrat 现代质感', value: "'Montserrat', sans-serif", category: 'trend' },
  { label: 'Inter 国际极简', value: "'Inter', sans-serif", category: 'sans' },
  { label: 'Playfair 典雅衬线', value: "'Playfair Display', serif", category: 'serif' },
];

type TopDownLayerItem = ReturnType<typeof getTopDownDisplayLayers>[number];
type VisualLayerBlock =
  | { kind: 'group'; groupId: string; items: TopDownLayerItem[] }
  | { kind: 'single'; items: [TopDownLayerItem] };

function buildVisualLayerBlocks(layers: Layer[]): VisualLayerBlock[] {
  const topDown = getTopDownDisplayLayers(layers);
  const seenGroups = new Set<string>();
  const blocks: VisualLayerBlock[] = [];
  for (const item of topDown) {
    const gid = item.layer.groupId;
    const groupItems = gid ? topDown.filter((x) => x.layer.groupId === gid) : [];
    if (gid && groupItems.length >= 2) {
      if (seenGroups.has(gid)) continue;
      seenGroups.add(gid);
      blocks.push({ kind: 'group', groupId: gid, items: groupItems });
    } else {
      blocks.push({ kind: 'single', items: [item] });
    }
  }
  return blocks;
}

function flattenVisualLayerBlocks(blocks: VisualLayerBlock[]): Layer[] {
  return blocks.flatMap((blk) => blk.items.map((x) => x.layer)).reverse();
}

export interface LayerPanelProps {
  onSwitchToParams?: () => void;
}

export const LayerPanel: React.FC<LayerPanelProps> = ({ onSwitchToParams }) => {
  const {
    project,
    activeTabId,
    activeRowId,
    selectedLayerId,
    setSelectedLayerId,
    selectedLayerIds,
    setSelectedLayerIds,
    toggleLayerMultiSelect,
    clearSelectedLayerIds,
    presets,
    customGridPresets,
    saveCurrentPreset,
    updateRow,
    batchApplyToSelected,
    batchReplaceOverlayMedia,
    selectedRowIds,
    openDialog,
    showPrompt,
    textStyles,
    importTemplates,
    setPreviewTime,
    layerGroups,
    saveLayerGroup,
    deleteLayerGroup,
    appendLayerGroupToRows,
    layerClipboard,
    copyLayersToClipboard,
    pasteClipboardLayersToRows,
    clearLayerClipboard,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      selectedLayerId: s.selectedLayerId,
      setSelectedLayerId: s.setSelectedLayerId,
      selectedLayerIds: s.selectedLayerIds,
      setSelectedLayerIds: s.setSelectedLayerIds,
      toggleLayerMultiSelect: s.toggleLayerMultiSelect,
      clearSelectedLayerIds: s.clearSelectedLayerIds,
      presets: s.presets,
      customGridPresets: s.customGridPresets,
      saveCurrentPreset: s.saveCurrentPreset,
      updateRow: s.updateRow,
      batchApplyToSelected: s.batchApplyToSelected,
      batchReplaceOverlayMedia: s.batchReplaceOverlayMedia,
      selectedRowIds: s.selectedRowIds,
      openDialog: s.openDialog,
      showPrompt: s.showPrompt,
      textStyles: s.textStyles,
      importTemplates: s.importTemplates,
      setPreviewTime: s.setPreviewTime,
      layerGroups: s.layerGroups,
      saveLayerGroup: s.saveLayerGroup,
      deleteLayerGroup: s.deleteLayerGroup,
      appendLayerGroupToRows: s.appendLayerGroupToRows,
      layerClipboard: s.layerClipboard,
      copyLayersToClipboard: s.copyLayersToClipboard,
      pasteClipboardLayersToRows: s.pasteClipboardLayersToRows,
      clearLayerClipboard: s.clearLayerClipboard,
    }))
  );

  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const [batchMediaReplaceTip, setBatchMediaReplaceTip] = useState<string>('');

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow = currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];
  const { width: activeCanvasW, height: activeCanvasH } = getCanvasDimensions(
    activeRow?.canvasRatio || currentTab?.canvasRatio || project.defaults?.canvasRatio || '9:16',
    activeRow?.canvasWidth ?? currentTab?.width ?? null,
    activeRow?.canvasHeight ?? currentTab?.height ?? null
  );
  const halfCanvasW = activeCanvasW / 2;
  const halfCanvasH = activeCanvasH / 2;

  const activePresetId =
    activeRow?.presetId || project.defaults.presetId || presets[0]?.id || 'orange-default';
  const activePreset = presets.find((p) => p.id === activePresetId) || presets[0];

  const [presetQuery, setPresetQuery] = useState('');
  const [showPresetSearch, setShowPresetSearch] = useState(false);

  const mergedCustomGridPresets = useMemo(
    () => mergeCustomGridPresets(customGridPresets, project.customGridPresets),
    [customGridPresets, project.customGridPresets]
  );

  const allLayoutChoices = useMemo(
    () => getAllAvailableLayoutChoices(mergedCustomGridPresets),
    [mergedCustomGridPresets]
  );

  const currentLayoutChoiceId = useMemo(
    () =>
      activeRow
        ? detectRowLayoutChoiceId(activeRow, currentTab, mergedCustomGridPresets)
        : null,
    [activeRow, currentTab, mergedCustomGridPresets]
  );

  const currentRatio = useMemo(
    () =>
      activeRow
        ? getRowEffectiveRatio(activeRow, currentTab, project.defaults)
        : project.defaults?.canvasRatio || '9:16',
    [activeRow, currentTab, project.defaults]
  );

  const activeBinding = useMemo(
    () => (activePreset ? resolvePresetLayoutBinding(activePreset, allLayoutChoices) : null),
    [activePreset, allLayoutChoices]
  );

  // 图层页只列「图层模板」（不带画布）；带画布的完整预设在预设画廊里管理
  const customPresets = useMemo(() => {
    const list = presets.filter((p) => !isBuiltinPreset(p) && !presetHasCanvas(p));
    if (!presetQuery.trim()) return list;
    return list.filter((p) => matchesPresetFilter(p, presetQuery));
  }, [presets, presetQuery]);
  const systemPresets = useMemo(() => {
    const list = presets.filter((p) => isBuiltinPreset(p));
    if (!presetQuery.trim()) return list;
    return list.filter((p) => matchesPresetFilter(p, presetQuery));
  }, [presets, presetQuery]);
  const isCurrentCustom = Boolean(activePreset && !isBuiltinPreset(activePreset));

  const { matchedCustomPresets, otherCustomPresetsByCategory } = useMemo(() => {
    const matched: Preset[] = [];
    const others: Preset[] = [];
    for (const p of customPresets) {
      const score = scorePresetMatchForLayout(
        p,
        currentLayoutChoiceId,
        currentRatio,
        allLayoutChoices
      );
      if (score >= 2) {
        matched.push(p);
      } else {
        others.push(p);
      }
    }
    // 精确布局匹配 (tier 3) 排在同画幅通用 (tier 2) 前面
    matched.sort(
      (a, b) =>
        scorePresetMatchForLayout(b, currentLayoutChoiceId, currentRatio, allLayoutChoices) -
        scorePresetMatchForLayout(a, currentLayoutChoiceId, currentRatio, allLayoutChoices)
    );
    const grouped =
      (Object.groupBy(others, (p) => getPresetCategory(p)) as Record<string, Preset[]>) || {};
    return { matchedCustomPresets: matched, otherCustomPresetsByCategory: grouped };
  }, [customPresets, currentLayoutChoiceId, currentRatio, allLayoutChoices]);

  const systemPresetsByStyleGroup = useMemo(() => {
    const grouped: Array<{ id: string; label: string; list: Preset[] }> = [];
    const seen = new Set<string>();
    for (const grp of BUILTIN_STYLE_GROUPS) {
      const list = systemPresets.filter((p) => getPresetStyleGroup(p) === grp.id);
      if (list.length > 0) {
        grouped.push({ id: grp.id, label: `${grp.icon} 官方 · ${grp.label} (${list.length})`, list });
        list.forEach((p) => seen.add(p.id));
      }
    }
    const rest = systemPresets.filter((p) => !seen.has(p.id));
    if (rest.length > 0) {
      grouped.push({ id: 'other', label: `官方内置模板 (${rest.length})`, list: rest });
    }
    return grouped;
  }, [systemPresets]);

  const isCurrentInList = useMemo(() => {
    if (!activePreset) return true;
    return (
      customPresets.some((p) => p.id === activePreset.id) ||
      systemPresets.some((p) => p.id === activePreset.id)
    );
  }, [customPresets, systemPresets, activePreset]);

  const currentLayers: Layer[] = useMemo(() => {
    return getRowLayers(activeRow, activePreset?.layers);
  }, [activeRow?.customLayers, activePreset?.layers]);

  const [saveTip, setSaveTip] = useState(false);
  const [applyTip, setApplyTip] = useState('');
  const [showSaveScopeModal, setShowSaveScopeModal] = useState(false);
  const [showSubtitleMenu, setShowSubtitleMenu] = useState(false);
  const [showStickerLibrary, setShowStickerLibrary] = useState(false);
  const [showGroupLibrary, setShowGroupLibrary] = useState(false);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [addedStickerTip, setAddedStickerTip] = useState('');
  const [groupTip, setGroupTip] = useState('');
  const [editScope, setEditScopeState] = useState<LayerEditScope>(readLayerEditScope);

  const setEditScope = (next: LayerEditScope) => {
    setEditScopeState(next);
    writeLayerEditScope(next);
  };

  // 切换工程或标签页时自动重置回「仅本条」，防止在其他批次误触发「同模板全部」同步串行
  useEffect(() => {
    setEditScopeState('row');
  }, [project.name, currentTab?.id]);

  const defaultPresetId = project.defaults.presetId || presets[0]?.id || 'orange-default';
  const sameTemplateRows = useMemo(
    () => getSameTemplateRows(currentTab?.rows || [], activeRow, defaultPresetId),
    [currentTab?.rows, activeRow, defaultPresetId]
  );
  const hasCustomLayers = Boolean(Array.isArray(activeRow?.customLayers));
  // 统一「已修改」状态：图层或画布任一偏离来源预设即算
  const rowModified = Boolean(
    activeRow && activePreset && isRowModifiedFromPreset(activeRow, activePreset, currentTab, project.defaults)
  );

  useEffect(() => {
    const valid = new Set(currentLayers.map((l) => l.id));
    const filtered = selectedLayerIds.filter((id) => valid.has(id));
    if (filtered.length !== selectedLayerIds.length) {
      setSelectedLayerIds(filtered);
    }
  }, [currentLayers, selectedLayerIds, setSelectedLayerIds]);

  useEffect(() => {
    // 仅当之前选中的图层已不存在（如被删除或切换任务）时清空选中；
    // 绝不把用户主动取消选中（selectedLayerId === null，如点浮窗 ✕ 或画布空白处）强行重选回第一层
    if (selectedLayerId && !currentLayers.some((l) => l.id === selectedLayerId)) {
      setSelectedLayerId(null);
    }
  }, [currentLayers, selectedLayerId, setSelectedLayerId]);

  const selectedLayer = useMemo(() => {
    return currentLayers.find((l) => l.id === selectedLayerId) || null;
  }, [currentLayers, selectedLayerId]);

  const updateTaskLayers = (newLayers: Layer[]) => {
    if (!activeRow) return;
    if (editScope === 'template' && sameTemplateRows.length > 1) {
      updateRow(activeRow.id, { customLayers: newLayers });
      for (const sibling of sameTemplateRows) {
        if (sibling.id === activeRow.id) continue;
        const synced = propagateLayersListToRow(sibling, activePreset?.layers, newLayers);
        updateRow(sibling.id, { customLayers: synced });
      }
      return;
    }
    updateRow(activeRow.id, { customLayers: newLayers });
  };

  const appendTaskLayer = (newLayer: Layer) => {
    if (!activeRow) return;
    updateRow(activeRow.id, { customLayers: [...currentLayers, newLayer] });
    if (editScope === 'template' && sameTemplateRows.length > 1) {
      for (const sibling of sameTemplateRows) {
        if (sibling.id === activeRow.id) continue;
        const synced = propagateAddedLayerToRow(sibling, activePreset?.layers, newLayer);
        updateRow(sibling.id, { customLayers: synced });
      }
    }
  };

  const handleUpdateSelected = (
    patch: Partial<TextCardLayer> | Partial<MediaLayer> | Partial<WaCardLayer>
  ) => {
    if (!selectedLayer || !activeRow) return;
    const updated = currentLayers.map((l) => {
      if (l.id === selectedLayer.id) {
        return { ...l, ...patch } as Layer;
      }
      return l;
    });
    updateRow(activeRow.id, { customLayers: updated });

    if (editScope === 'template' && sameTemplateRows.length > 1) {
      for (const sibling of sameTemplateRows) {
        if (sibling.id === activeRow.id) continue;
        const synced = propagateLayerPatchToRow(sibling, activePreset?.layers, selectedLayer, patch);
        if (synced) {
          updateRow(sibling.id, { customLayers: synced });
        }
      }
    }
  };

  const handleBatchReplaceMedia = async (
    targetMediaLayer: MediaLayer,
    scope: 'all' | 'selected' = 'all'
  ) => {
    try {
      const files = await api.pickFiles({
        kind: 'media',
        multiple: true,
        title:
          scope === 'selected'
            ? `选择新媒体替换勾选的 ${selectedRowIds.length} 行（单选统换 / 多选轮换，保持尺寸位置）`
            : `选择新媒体批量替换当前表格全部 ${currentTab?.rows.length || 0} 行（单选统换 / 多选轮换，保持尺寸位置）`,
      });
      if (!files || files.length === 0) return;
      const count = await batchReplaceOverlayMedia({
        templateLayer: targetMediaLayer,
        newFiles: files,
        scope,
      });
      if (count > 0) {
        const tipText = files.length > 1 ? `已轮换替换 ${count} 行` : `已替换 ${count} 行`;
        setBatchMediaReplaceTip(tipText);
        setTimeout(() => setBatchMediaReplaceTip(''), 2400);
      }
    } catch (err) {
      console.error('Batch replace overlay media failed:', err);
    }
  };

  const handleExportTemplates = () => {
    const list: Preset[] = presets
      .filter((p) => !isBuiltinPreset(p))
      .map((p) => {
        const { isBuiltin: _omitBuiltin, ...rest } = p as Preset & { isBuiltin?: boolean };
        return rest;
      });
    if (list.length === 0 && textStyles.length === 0) {
      alert('当前没有可导出的自定义模板');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const blob = new Blob([JSON.stringify(buildTemplateFile(list, textStyles), null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `split-studio-模板-${stamp}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportTemplateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const r = await importTemplates(json);
      alert(
        `导入完成：${r.presets} 个图层组模板，${r.textStyles} 个文字样式` +
          (r.skipped ? `（跳过 ${r.skipped} 个无效项）` : '') +
          '\n已全部加入「我的模板」。'
      );
    } catch (err) {
      alert(`导入失败：${(err as Error).message}`);
    }
  };

  const addTextLayer = (layer: TextCardLayer) => {
    appendTaskLayer(layer);
    setSelectedLayerId(layer.id);
  };

  const handleAddEngagementPill = (
    label = 'Type "AMEN" if you trust God 🙏',
    name = '结尾互动引导胶囊'
  ) => {
    const w = Math.min(760, Math.round(activeCanvasW * 0.72));
    const x = Math.round((activeCanvasW - w) / 2);
    const y = Math.round(activeCanvasH * 0.065);
    addTextLayer(
      makeTextLayer(`layer-cta-${nanoid(5)}`, {
        name,
        slot: `cta_${nanoid(4)}`,
        fixedText: true,
        defaultText: label,
        x,
        y,
        w,
        h: 96,
        start: 0,
        end: null,
        tailSec: 10,
        fadeIn: 0.35,
        fadeOut: 0,
        anchor: 'canvas',
        sizing: 'autoHeight',
        growFrom: 'center',
        boxEnabled: true,
        bgColor: '#0F172A',
        bgOpacity: 0.72,
        radius: 999,
        paddingX: 34,
        paddingY: 16,
        stroke: { color: '#F5D57E', width: 2 },
        borderOpacity: 0.65,
        font: {
          family: "'Montserrat', 'Roboto', 'Noto Sans SC', sans-serif",
          size: 32,
          minSize: 20,
          weight: 700,
          color: '#FFFFFF',
          lineHeight: 1.25,
          letterSpacing: 0.2,
          align: 'center',
        },
      })
    );
  };

  const handleAddText = () => {
    const w = Math.max(200, Math.round(activeCanvasW * 0.84));
    const x = Math.round(activeCanvasW * 0.08);
    const y = Math.round(activeCanvasH * 0.45);
    addTextLayer(
      makeTextLayer(`layer-${nanoid(6)}`, {
        name: `文本图层 ${currentLayers.length + 1}`,
        slot: `text_${nanoid(4)}`,
        fixedText: true,
        defaultText: '在此输入文字内容',
        x,
        y,
        w,
        h: 160,
        boxEnabled: false,
        bgOpacity: 0,
      })
    );
  };

  const handleAddWhatsAppCard = (overrides: Partial<WaCardLayer> = {}) => {
    const count = currentLayers.filter((l) => l.type === 'waCard').length;
    const layer = makeWaCardLayer(`layer-${nanoid(6)}`, {
      name: count > 0 ? `WhatsApp 邀约卡 ${count + 1}` : 'WhatsApp 邀约卡',
      ...overrides,
    });
    appendTaskLayer(layer);
    setSelectedLayerId(layer.id);
  };

  const handleAddSubtitle = (styleTpl: any) => {
    if (selectedLayer && selectedLayer.type === 'textCard') {
      const nextLayer = applyTextStyle(selectedLayer, styleTpl.style || {});
      updateTaskLayers(currentLayers.map((l) => (l.id === selectedLayer.id ? nextLayer : l)));
      return;
    }
    const newId = `layer-${nanoid(6)}`;
    const newLayer = makeTextLayer(newId, {
      name: `${styleTpl.name?.split(' ')[0] || '字幕'} ${currentLayers.length + 1}`,
      slot: `sub_${nanoid(4)}`,
      fixedText: true,
      defaultText: '在此输入字幕文案',
      x: Math.round(activeCanvasW * 0.055),
      y: Math.max(40, Math.round(activeCanvasH * 0.84)),
      w: Math.max(220, Math.round(activeCanvasW * 0.89)),
      h: 140,
      ...(styleTpl.style || {}),
    });
    addTextLayer(newLayer);
  };

  const handleAddMedia = async () => {
    try {
      const files = await api.pickFiles({
        kind: 'media',
        multiple: false,
        title: '选择本地图片 / GIF / 透明视频',
      });
      if (!files || files.length === 0) return;
      const filePath = files[0];
      const isVideo = isVideoMediaPath(filePath);
      const newId = `layer-${nanoid(6)}`;
      const baseName = filePath.split(/[\\/]/).pop() || `媒体素材 ${currentLayers.length + 1}`;

      const commitWithSize = (nw: number, nh: number) => {
        const aspect = nw > 0 && nh > 0 ? nw / nh : 1;
        const initialW = Math.min(Math.round(activeCanvasW * 0.5), Math.max(120, nw || 540));
        const initialH = Math.max(60, Math.round(initialW / aspect));
        const initialX = Math.max(0, Math.round((activeCanvasW - initialW) / 2));
        const initialY = Math.max(0, Math.round((activeCanvasH - initialH) / 2));

        const newLayer: MediaLayer = {
          id: newId,
          name: baseName,
          type: 'media',
          src: filePath,
          enabled: true,
          x: initialX,
          y: initialY,
          w: initialW,
          h: initialH,
          naturalWidth: nw || undefined,
          naturalHeight: nh || undefined,
          lockRatio: true,
          opacity: 1,
          start: 0,
          end: null,
          fadeIn: 0,
          fadeOut: 0,
          loop: true,
          fit: 'contain',
          blendMode: 'source-over',
        };
        appendTaskLayer(newLayer);
        setSelectedLayerId(newId);
      };

      if (isVideo) {
        try {
          const map = await api.probeMediaPaths([filePath]);
          const info = map[filePath];
          commitWithSize(info?.width || 540, info?.height || 540);
        } catch {
          commitWithSize(540, 540);
        }
        return;
      }

      const img = new Image();
      img.onload = () => commitWithSize(img.naturalWidth || 540, img.naturalHeight || 540);
      img.onerror = () => commitWithSize(540, 540);
      img.src =
        filePath.startsWith('http') || filePath.startsWith('data:')
          ? filePath
          : `/media?path=${encodeURIComponent(filePath)}`;
    } catch (err) {
      console.error('Pick media failed:', err);
    }
  };

  const handleAddStickerMedia = (sticker: StickerMediaPayload) => {
    const newId = `layer-${nanoid(6)}`;
    const mediaCount = currentLayers.filter((l) => l.type === 'media').length;
    const offset = (mediaCount % 5) * 16;
    const initialW = sticker.defaultW;
    const initialH = sticker.defaultH;
    let initialX = Math.max(
      0,
      Math.min(activeCanvasW - initialW, Math.round((activeCanvasW - initialW) / 2) + offset)
    );
    let initialY = Math.max(
      0,
      Math.min(activeCanvasH - initialH, Math.round((activeCanvasH - initialH) / 2) + offset)
    );

    if (typeof sticker.defaultX === 'number') {
      initialX = Math.max(0, Math.min(activeCanvasW - initialW, sticker.defaultX));
    }
    if (typeof sticker.defaultY === 'number') {
      const scaledY =
        activeCanvasH === 1920
          ? sticker.defaultY
          : Math.round((sticker.defaultY / 1920) * activeCanvasH);
      initialY = Math.max(0, Math.min(activeCanvasH - initialH, scaledY));
    }

    const newLayer: MediaLayer = {
      id: newId,
      name: sticker.name,
      type: 'media',
      src: sticker.src,
      enabled: true,
      x: initialX,
      y: initialY,
      w: initialW,
      h: initialH,
      naturalWidth: sticker.naturalWidth,
      naturalHeight: sticker.naturalHeight,
      lockRatio: true,
      opacity: 1,
      start: 0,
      end: typeof sticker.defaultEnd === 'number' ? sticker.defaultEnd : null,
      fadeIn: 0,
      fadeOut: typeof sticker.defaultFadeOut === 'number' ? sticker.defaultFadeOut : 0,
      loop: sticker.isAnimated ? true : false,
      fit: 'contain',
      blendMode: 'source-over',
    };
    appendTaskLayer(newLayer);
    setSelectedLayerId(newId);
    if (typeof sticker.defaultEnd === 'number' && useStore.getState().previewTime >= sticker.defaultEnd) {
      setPreviewTime(0);
    }
    const syncedCount = editScope === 'template' && sameTemplateRows.length > 1 ? sameTemplateRows.length : 1;
    setAddedStickerTip(
      syncedCount > 1
        ? `已同步添加「${sticker.name}」到同模板 ${syncedCount} 条任务`
        : `已添加「${sticker.name}」`
    );
    setTimeout(() => setAddedStickerTip(''), 2600);
  };

  const showGroupToast = (msg: string) => {
    setGroupTip(msg);
    setTimeout(() => setGroupTip(''), 2400);
  };

  const handleMergeCheckedToGroup = async () => {
    if (selectedLayerIds.length < 2) return;
    const matched = currentLayers.filter((l) => selectedLayerIds.includes(l.id));
    if (matched.length < 2) return;
    const defaultName = buildDefaultGroupName(matched);
    const name = await showPrompt({
      title: '合并打组图层',
      message: `将已选中的 ${matched.length} 个图层绑定为联动组合（画布上可一起拖动、等比缩放，按 Alt 可单独微调单层）：`,
      defaultValue: defaultName,
      placeholder: '输入组合名称，例如：倾听引导手势...',
      confirmText: '合并打组',
    });
    if (name === null) return;
    const { layers: nextLayers, groupId } = groupLayersByIds(
      currentLayers,
      selectedLayerIds,
      name.trim() || defaultName
    );
    if (!groupId) return;
    updateTaskLayers(nextLayers);
    clearSelectedLayerIds();
    setMultiSelectMode(false);
    setSelectedLayerId(matched[0].id);
    showGroupToast('已打组 ✔');
  };

  const handleSaveLayersAsGroup = async (sourceLayers: Layer[], defaultName?: string) => {
    if (!sourceLayers.length) return;
    const fallbackName =
      defaultName?.trim() ||
      sourceLayers.find((l) => l.groupName)?.groupName ||
      buildDefaultGroupName(sourceLayers);
    const name = await showPrompt({
      title: '存为常用图层组合',
      message: `把这 ${sourceLayers.length} 个图层的相对位置、尺寸与时长保存下来，以后可在任意任务一键插入复用：`,
      defaultValue: fallbackName,
      placeholder: '例如：指右+耳朵提醒、顶部警告卡+贴纸...',
      confirmText: '保存组合',
    });
    if (!name || !name.trim()) return;
    const trimmed = name.trim();
    const prepared = cloneLayersForInsert(sourceLayers, trimmed);
    try {
      await saveLayerGroup({
        id: `grp-tpl-${nanoid(6)}`,
        name: trimmed,
        layers: prepared,
        updatedAt: new Date().toISOString(),
      });
      setShowGroupLibrary(true);
      setShowStickerLibrary(false);
      setShowSubtitleMenu(false);
      clearSelectedLayerIds();
      setMultiSelectMode(false);
      showGroupToast(`已保存「${trimmed}」✔`);
    } catch (err: any) {
      alert(`保存图层组合失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleUngroup = (groupId: string) => {
    updateTaskLayers(ungroupLayersByGroupId(currentLayers, groupId));
    showGroupToast('已解组');
  };

  const handleRenameGroup = async (groupId: string, curName: string) => {
    const nextName = await showPrompt({
      title: '重命名图层分组',
      defaultValue: curName,
      placeholder: '请输入分组名称...',
      confirmText: '保存名称',
    });
    if (!nextName || !nextName.trim() || nextName.trim() === curName) return;
    updateTaskLayers(renameLayerGroup(currentLayers, groupId, nextName.trim()));
  };

  const handleSyncGroupTime = (groupId: string) => {
    const members = getGroupMembers(currentLayers, groupId);
    if (members.length < 2) return;
    const ref = members.find((m) => m.id === selectedLayerId) || members[0];
    const updated = currentLayers.map((l) =>
      l.groupId === groupId
        ? ({
            ...l,
            start: ref.start ?? 0,
            end: ref.end ?? null,
            fadeIn: ref.fadeIn ?? 0,
            fadeOut: ref.fadeOut ?? 0,
          } as Layer)
        : l
    );
    updateTaskLayers(updated);
    showGroupToast('已同步整组时间 ✔');
  };

  const handleDuplicateGroup = (groupId: string) => {
    const members = getGroupMembers(currentLayers, groupId);
    if (members.length === 0) return;
    const cloned = cloneLayersForInsert(members, `${members[0]?.groupName || '组合'} (副本)`, {
      dx: 30,
      dy: 30,
      existingLayers: currentLayers,
      sourceTexts: activeRow?.texts,
      alwaysDetachSlots: true,
    });
    updateTaskLayers([...currentLayers, ...cloned]);
    if (cloned[0]) setSelectedLayerId(cloned[0].id);
    showGroupToast('已复制整组 ✔');
  };

  const handleToggleGroupVisible = (groupId: string) => {
    const members = getGroupMembers(currentLayers, groupId);
    const anyVisible = members.some((m) => m.enabled !== false);
    updateTaskLayers(
      currentLayers.map((l) => (l.groupId === groupId ? { ...l, enabled: !anyVisible } : l))
    );
  };

  const handleDeleteGroupMembers = (groupId: string, groupName: string) => {
    const members = getGroupMembers(currentLayers, groupId);
    if (!confirm(`确定删除分组「${groupName}」内的全部 ${members.length} 个图层吗？`)) return;
    const updated = currentLayers.filter((l) => l.groupId !== groupId);
    updateTaskLayers(updated);
    if (selectedLayerId && members.some((m) => m.id === selectedLayerId)) {
      setSelectedLayerId(updated[updated.length - 1]?.id || null);
    }
  };

  const handleInsertGroupTemplate = (tpl: LayerGroupTemplate, targetRowIds: string[]) => {
    if (!targetRowIds.length) return;
    if (targetRowIds.length > 1) {
      if (
        !confirm(
          `确定将组合「${tpl.name}」(${tpl.layers.length}层) 追加插入到已勾选的 ${targetRowIds.length} 行任务中吗？（不会覆盖原有图层）`
        )
      ) {
        return;
      }
    }
    const count = appendLayerGroupToRows(targetRowIds, tpl);
    if (count > 0 && activeRow && targetRowIds.includes(activeRow.id)) {
      const updatedState = useStore.getState();
      const tab =
        updatedState.project.tabs.find((t) => t.id === updatedState.activeTabId) ||
        updatedState.project.tabs[0];
      const freshRow = tab?.rows.find((r) => r.id === activeRow.id);
      const lastLayer = freshRow?.customLayers?.[freshRow.customLayers.length - 1];
      if (lastLayer) setSelectedLayerId(lastLayer.id);
    }
    showGroupToast(
      targetRowIds.length > 1 ? `已批量插入 ${count} 行 ✔` : `已插入「${tpl.name}」✔`
    );
  };

  const handleDeleteLayer = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = currentLayers.filter((l) => l.id !== id);
    updateTaskLayers(updated);
    if (selectedLayerId === id) {
      setSelectedLayerId(updated[updated.length - 1]?.id || null);
    }
  };

  const handleDuplicateLayer = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const target = currentLayers.find((l) => l.id === id);
    if (!target) return;
    const cloned = duplicateSingleLayer(target, currentLayers, {
      canvasH: activeCanvasH,
      sourceTexts: activeRow?.texts,
    });
    updateTaskLayers([...currentLayers, cloned]);
    setSelectedLayerId(cloned.id);
  };

  const handleMoveLayer = (id: string, direction: 'up' | 'down', e?: React.MouseEvent) => {
    e?.stopPropagation();
    const blocks = buildVisualLayerBlocks(currentLayers);
    const bIdx = blocks.findIndex((blk) => blk.items.some((x) => x.layer.id === id));
    if (bIdx === -1) return;
    const blk = blocks[bIdx];
    if (blk.kind === 'group') {
      const mIdx = blk.items.findIndex((x) => x.layer.id === id);
      const swapIdx = direction === 'up' ? mIdx - 1 : mIdx + 1;
      if (mIdx === -1 || swapIdx < 0 || swapIdx >= blk.items.length) return;
      const nextItems = [...blk.items];
      [nextItems[mIdx], nextItems[swapIdx]] = [nextItems[swapIdx], nextItems[mIdx]];
      const nextBlocks = [...blocks];
      nextBlocks[bIdx] = { ...blk, items: nextItems };
      updateTaskLayers(flattenVisualLayerBlocks(nextBlocks));
      return;
    }
    const targetBIdx = direction === 'up' ? bIdx - 1 : bIdx + 1;
    if (targetBIdx < 0 || targetBIdx >= blocks.length) return;
    const nextBlocks = [...blocks];
    [nextBlocks[bIdx], nextBlocks[targetBIdx]] = [nextBlocks[targetBIdx], nextBlocks[bIdx]];
    updateTaskLayers(flattenVisualLayerBlocks(nextBlocks));
  };

  const handleMoveGroup = (groupId: string, direction: 'up' | 'down', e?: React.MouseEvent) => {
    e?.stopPropagation();
    const blocks = buildVisualLayerBlocks(currentLayers);
    const bIdx = blocks.findIndex((blk) => blk.kind === 'group' && blk.groupId === groupId);
    if (bIdx === -1) return;
    const targetBIdx = direction === 'up' ? bIdx - 1 : bIdx + 1;
    if (targetBIdx < 0 || targetBIdx >= blocks.length) return;
    const nextBlocks = [...blocks];
    [nextBlocks[bIdx], nextBlocks[targetBIdx]] = [nextBlocks[targetBIdx], nextBlocks[bIdx]];
    updateTaskLayers(flattenVisualLayerBlocks(nextBlocks));
  };

  const handleToggleVisible = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = currentLayers.map((l) => {
      if (l.id === id) {
        const currentlyVisible = l.enabled !== false;
        return { ...l, enabled: !currentlyVisible } as Layer;
      }
      return l;
    });
    updateTaskLayers(updated);
  };

  const otherRowsUsingActivePreset = useMemo(() => {
    if (!activePreset || !currentTab?.rows) return [];
    const defaultPid = project.defaults.presetId || presets[0]?.id || 'orange-default';
    return currentTab.rows.filter((r) => {
      if (r.id === activeRow?.id) return false;
      const rowPid = r.presetId || defaultPid;
      return rowPid === activePreset.id;
    });
  }, [activePreset, currentTab?.rows, activeRow?.id, project.defaults.presetId, presets]);

  const executeSaveCustomPreset = async (mode: PresetSaveMode) => {
    if (!activePreset || !activeRow || !currentTab) return;
    try {
      const plan = buildPresetUpdatePlan({
        preset: activePreset,
        activeRow,
        tab: currentTab,
        defaults: project.defaults,
        currentLayers,
        mode,
        defaultPresetId,
        customGridPresets: mergedCustomGridPresets,
        scope: 'layersOnly',
      });
      await saveCurrentPreset(plan.updatedPreset);
      for (const { rowId, patch } of plan.rowPatches) {
        updateRow(rowId, patch);
      }
      setShowSaveScopeModal(false);
      setSaveTip(true);
      setApplyTip(
        mode === 'syncAll' && plan.otherCount > 0
          ? `已更新并同步 ${plan.otherCount + 1} 条`
          : '已更新图层模板'
      );
      setTimeout(() => {
        setSaveTip(false);
        setApplyTip('');
      }, 2200);
    } catch (err: any) {
      alert(`保存预设失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleSavePreset = async () => {
    if (!activePreset) return;
    if (isCurrentCustom) {
      if (otherRowsUsingActivePreset.length > 0) {
        setShowSaveScopeModal(true);
      } else {
        await executeSaveCustomPreset('syncAll');
      }
    } else {
      await handleSaveAsNew();
    }
  };

  const handleSaveAsNew = async () => {
    if (!activeRow) return;
    const defaultName = activePreset ? `${activePreset.name} 副本` : '新图层模板';
    const name = await showPrompt({
      title: '另存为新图层模板',
      message: '把当前这套图层（文字 / 贴纸 / 邀约卡）保存为新的图层模板：',
      defaultValue: defaultName,
      placeholder: '请输入模板名称...',
      confirmText: '保存模板',
    });
    if (!name || !name.trim()) return;
    try {
      const newId = `preset-${nanoid(6)}`;
      const newPreset: Preset = {
        id: newId,
        name: name.trim(),
        category: activePreset?.category || '自定义',
        layers: structuredClone(currentLayers),
        updatedAt: new Date().toISOString(),
      };
      await saveCurrentPreset(newPreset);
      updateRow(activeRow.id, { presetId: newId, customLayers: undefined });
      setSaveTip(true);
      setTimeout(() => setSaveTip(false), 2000);
    } catch (err: any) {
      alert(`另存新模板失败: ${err?.message || '未知错误'}`);
    }
  };

  const applySelectedPresetOnRow = (newPid: string, mode: 'full' | 'layersOnly' | 'layoutOnly' = 'full') => {
    if (!newPid || !activeRow) return;
    if (
      mode !== 'layoutOnly' &&
      Array.isArray(activeRow.customLayers) &&
      newPid !== activePreset?.id &&
      !confirm('本条图层有未保存到模板的修改，切换模板会丢弃这些修改（可 Ctrl+Z 撤销）。\n\n确定切换吗？')
    ) {
      return;
    }
    const nextPreset = presets.find((p) => p.id === newPid);
    const patch: Partial<typeof activeRow> =
      mode === 'layoutOnly'
        ? {}
        : {
            presetId: newPid,
            customLayers: undefined,
          };
    let tip = mode === 'layersOnly' ? '已仅套图层' : mode === 'layoutOnly' ? '已仅套布局' : '已切换';
    if (mode !== 'layersOnly' && nextPreset) {
      const synced = buildLayoutPatchFromPreset(
        nextPreset,
        activeRow,
        currentTab,
        project.defaults,
        mergedCustomGridPresets
      );
      if (synced) {
        Object.assign(patch, synced.patch);
        tip = mode === 'layoutOnly' ? `仅布局 · ${synced.targetLabel}` : `已套 · ${synced.targetLabel}`;
      } else if (mode === 'layoutOnly') {
        setApplyTip('该模板未含布局');
        setTimeout(() => setApplyTip(''), 2000);
        return;
      }
    }
    if (mode !== 'layoutOnly' && nextPreset) {
      const kept = preserveExistingPhonesOnPresetSwitch(
        activeRow,
        activePreset?.layers,
        nextPreset.layers || []
      );
      if (kept.preserved) {
        patch.customLayers = kept.layers;
      }
    }
    updateRow(activeRow.id, patch);
    setApplyTip(tip);
    setTimeout(() => setApplyTip(''), 2200);
  };

  const handleDeletePreset = async () => {
    if (!isCurrentCustom) {
      alert('官方系统预设不可删除');
      return;
    }
    if (!confirm(`确定删除自定义预设【${activePreset.name}】吗？`)) return;
    try {
      await api.deletePreset(activePreset.id);
      updateRow(activeRow.id, { presetId: 'orange-default' });
      alert('预设已删除');
    } catch (err) {
      alert(`删除失败: ${(err as Error).message}`);
    }
  };

  const handleApplyPresetToCurrent = (targetPreset?: Preset, mode: 'full' | 'layersOnly' | 'layoutOnly' = 'full') => {
    const p = targetPreset || activePreset;
    if (!p || !activeRow) return;
    applySelectedPresetOnRow(p.id, mode);
  };

  // 图层模板批量套用：只换图层，不动各行画布（若目标模板号码为空白 `+`，自动保留各行已有真实号码）
  const applyLayerTemplateToRows = (rows: typeof currentTab.rows) => {
    if (!activePreset) return;
    rows.forEach((r) => {
      const prevPid = r.presetId || project.defaults.presetId || presets[0]?.id;
      const prevPreset = presets.find((p) => p.id === prevPid) || presets[0];
      const kept = preserveExistingPhonesOnPresetSwitch(
        r,
        prevPreset?.layers,
        activePreset.layers || []
      );
      updateRow(r.id, {
        presetId: activePreset.id,
        customLayers: kept.preserved ? kept.layers : undefined,
      });
    });
  };

  const handleApplyPresetToSelected = () => {
    if (!activePreset || !activeRow || !currentTab) return;
    const selectedSet = new Set(selectedRowIds);
    const rows = currentTab.rows.filter((r) => selectedSet.has(r.id));
    if (rows.length === 0) return;
    applyLayerTemplateToRows(rows);
    setApplyTip(`已套用 ${rows.length} 条`);
    setTimeout(() => setApplyTip(''), 2000);
  };

  const handleSyncCustomLayersToSelected = () => {
    if (selectedRowIds.length === 0) return;
    batchApplyToSelected({
      presetId: activePreset.id,
      customLayers: structuredClone(currentLayers),
    });
    setApplyTip('已同步');
    setTimeout(() => setApplyTip(''), 2000);
  };

  const textLayer = selectedLayer?.type === 'textCard' ? (selectedLayer as TextCardLayer) : null;
  const mediaLayer = selectedLayer?.type === 'media' ? (selectedLayer as MediaLayer) : null;

  const naturalRatio = useMemo(() => {
    if (!selectedLayer) return 1;
    if (mediaLayer?.naturalWidth && mediaLayer?.naturalHeight && mediaLayer.naturalHeight > 0) {
      return mediaLayer.naturalWidth / mediaLayer.naturalHeight;
    }
    return selectedLayer.w > 0 && selectedLayer.h > 0 ? selectedLayer.w / selectedLayer.h : 1;
  }, [selectedLayer?.w, selectedLayer?.h, mediaLayer?.naturalWidth, mediaLayer?.naturalHeight]);

  const isLockedMedia = Boolean(mediaLayer && mediaLayer.lockRatio !== false);

  const activeSplitRatio = activeRow?.splitY ?? (project.defaults as any)?.splitY ?? 0.5;
  const defaultSplitRatio = (project.defaults as any)?.splitY ?? 0.5;
  const activeLayout = activeRow?.layout || currentTab?.layout || 'split2';
  const activeGridLayout = activeRow?.gridLayout || currentTab?.gridLayout || DEFAULT_GRID_LAYOUT;
  const activeGridWin =
    activeLayout === 'grid'
      ? resolveGridWindow(activeRow?.gridWindowY, activeRow?.gridWindowH, activeCanvasH)
      : null;
  const activeSplitPx =
    activeLayout === 'grid' && !activeGridWin
      ? primaryHorizontalSplitPx(activeGridLayout, activeCanvasH)
      : splitPxFor(activeSplitRatio, activeCanvasH);
  const defaultSplitPx = splitPxFor(defaultSplitRatio, activeCanvasH);

  const handleCenterScale = (targetW: number) => {
    if (!selectedLayer) return;
    if (!mediaLayer) {
      const factor = targetW / Math.max(1, selectedLayer.w || 1);
      handleUpdateSelected(buildScalePatch(selectedLayer as any, factor, activeSplitPx) as any);
      return;
    }
    const cx = selectedLayer.x + selectedLayer.w / 2;
    const cy = selectedLayer.y + selectedLayer.h / 2;
    const newW = Math.max(10, Math.round(targetW));
    const newH = Math.max(10, Math.round(newW / naturalRatio));
    const newX = Math.round(cx - newW / 2);
    const newY = Math.round(cy - newH / 2);
    const patch: Record<string, any> = {
      w: newW,
      h: newH,
      x: newX,
      y: newY,
      lockRatio: true,
    };
    if (layerAnchor(selectedLayer as any) === 'split') {
      const bias = selectedLayer.anchorBias;
      const oldOffset =
        typeof selectedLayer.anchorOffsetY === 'number'
          ? selectedLayer.anchorOffsetY
          : Math.round(cy - activeSplitPx);
      const nextOffset =
        bias === 'above' || bias === 'below'
          ? computeSplitAnchorOffset(
              bias,
              newH,
              oldOffset - computeSplitAnchorOffset(bias, selectedLayer.h)
            )
          : oldOffset;
      patch.anchor = 'split';
      patch.anchorBias = bias || detectSplitAnchorBias(nextOffset);
      patch.anchorOffsetY = nextOffset;
    }
    handleUpdateSelected(patch as any);
  };

  const handleUpdateWidth = (newW: number) => {
    if (!selectedLayer) return;
    if (isLockedMedia) {
      handleCenterScale(newW);
      return;
    }
    const targetW = Math.max(10, Math.round(newW));
    const cx = selectedLayer.x + selectedLayer.w / 2;
    const newX = Math.round(cx - targetW / 2);
    handleUpdateSelected({ w: targetW, x: newX } as any);
  };

  const handleUpdateHeight = (newH: number) => {
    if (!selectedLayer) return;
    if (isLockedMedia) {
      handleCenterScale(newH * naturalRatio);
      return;
    }
    const targetH = Math.max(10, Math.round(newH));
    const cy = selectedLayer.y + selectedLayer.h / 2;
    const newY = Math.round(cy - targetH / 2);
    const patch: Record<string, any> = {
      h: targetH,
      y: newY,
      ...(textLayer ? { heightMode: 'fixed', sizing: 'fixed' } : {}),
    };
    if (layerAnchor(selectedLayer as any) === 'split') {
      const bias = selectedLayer.anchorBias;
      const oldOffset =
        typeof selectedLayer.anchorOffsetY === 'number'
          ? selectedLayer.anchorOffsetY
          : Math.round(cy - activeSplitPx);
      const nextOffset =
        bias === 'above' || bias === 'below'
          ? computeSplitAnchorOffset(
              bias,
              targetH,
              oldOffset - computeSplitAnchorOffset(bias, selectedLayer.h)
            )
          : oldOffset;
      patch.anchor = 'split';
      patch.anchorBias = bias || detectSplitAnchorBias(nextOffset);
      patch.anchorOffsetY = nextOffset;
    } else {
      patch.anchor = 'canvas';
      patch.anchorOffsetY = undefined;
    }
    handleUpdateSelected(patch as any);
  };

  const currentBoxW = Math.round(selectedLayer?.w || 100);
  const currentBoxH = Math.round(selectedLayer?.h || 100);
  const posCenterX = Math.round((selectedLayer?.x ?? 0) + currentBoxW / 2 - halfCanvasW);
  const effectiveLayerY = selectedLayer
    ? resolveLayerY(selectedLayer as any, activeSplitPx, defaultSplitPx, activeCanvasH)
    : 0;
  const posCenterY = Math.round(effectiveLayerY + currentBoxH / 2 - halfCanvasH);

  const handleUpdatePosCenterX = (newPosCenterX: number) => {
    if (!selectedLayer) return;
    const newX = Math.round(halfCanvasW + newPosCenterX - currentBoxW / 2);
    handleUpdateSelected({ x: newX });
  };

  const handleUpdatePosCenterY = (newPosCenterY: number) => {
    if (!selectedLayer) return;
    const newY = Math.round(halfCanvasH + newPosCenterY - currentBoxH / 2);
    if (layerAnchor(selectedLayer as any) === 'split') {
      const newOffset = Math.round(newY + currentBoxH / 2 - activeSplitPx);
      handleUpdateSelected({
        y: newY,
        anchor: 'split',
        anchorBias: detectSplitAnchorBias(newOffset),
        anchorOffsetY: newOffset,
      } as any);
    } else {
      handleUpdateSelected({ y: newY, anchor: 'canvas', anchorOffsetY: undefined } as any);
    }
  };

  const handleResetTransform = () => {
    if (!selectedLayer) return;
    if (mediaLayer) {
      const nw = mediaLayer.naturalWidth || 600;
      const nh = mediaLayer.naturalHeight || 600;
      const aspect = nw / nh;
      const defaultW = Math.min(600, nw);
      const defaultH = Math.round(defaultW / aspect);
      const x = Math.round((activeCanvasW - defaultW) / 2);
      const y = Math.round((activeCanvasH - defaultH) / 2);
      handleUpdateSelected({
        x,
        y,
        w: defaultW,
        h: defaultH,
        rotation: 0,
        opacity: 1,
      } as any);
    } else {
      const w = selectedLayer.w || 900;
      const h = selectedLayer.h || 240;
      const x = Math.round((activeCanvasW - w) / 2);
      const y = Math.round((activeCanvasH - h) / 2);
      handleUpdateSelected({
        x,
        y,
        rotation: 0,
        opacity: 1,
        textOffsetX: 0,
        textOffsetY: 0,
        anchor: 'canvas',
        anchorOffsetY: undefined,
      } as any);
    }
  };

  const handleFullScreenFill = () => {
    if (!selectedLayer) return;
    handleUpdateSelected({
      x: 0,
      y: 0,
      w: activeCanvasW,
      h: activeCanvasH,
      radius: 0,
      rotation: 0,
      opacity: 1,
      ...(textLayer ? { heightMode: 'fixed', sizing: 'fixed' } : {}),
      anchor: 'canvas',
      anchorOffsetY: undefined,
    } as any);
  };

  useEffect(() => {
    if (!mediaLayer || !mediaLayer.src) return;
    const mediaSrc =
      mediaLayer.src.startsWith('http') || mediaLayer.src.startsWith('data:')
        ? mediaLayer.src
        : `/media?path=${encodeURIComponent(mediaLayer.src)}`;

    let active = true;

    const applyProbed = (nw: number, nh: number) => {
      if (!active || nw <= 0 || nh <= 0) return;
      const trueRatio = nw / nh;
      const curRatio = mediaLayer.w / mediaLayer.h;
      const isRatioMismatched = Math.abs(curRatio - trueRatio) > 0.02;
      const isSizeUnset = !mediaLayer.naturalWidth || !mediaLayer.naturalHeight;

      if (mediaLayer.lockRatio === false) {
        if (isSizeUnset) {
          handleUpdateSelected({ naturalWidth: nw, naturalHeight: nh });
        }
        return;
      }

      if (isRatioMismatched || isSizeUnset) {
        const cx = mediaLayer.x + mediaLayer.w / 2;
        const cy = mediaLayer.y + mediaLayer.h / 2;
        const newW = mediaLayer.w;
        const newH = Math.max(10, Math.round(newW / trueRatio));
        const newX = Math.round(cx - newW / 2);
        const newY = Math.round(cy - newH / 2);

        handleUpdateSelected({
          naturalWidth: nw,
          naturalHeight: nh,
          w: newW,
          h: newH,
          x: newX,
          y: newY,
          lockRatio: true,
        });
      }
    };

    const img = new Image();
    img.onload = () => applyProbed(img.naturalWidth, img.naturalHeight);
    img.onerror = async () => {
      try {
        const map = await api.probeMediaPaths([mediaLayer.src]);
        const info = map[mediaLayer.src];
        if (info && info.width && info.height) {
          applyProbed(info.width, info.height);
        }
      } catch (err) {
        console.warn('Probe fallback failed:', err);
      }
    };
    img.src = mediaSrc;

    if (img.complete && img.naturalWidth > 0) {
      applyProbed(img.naturalWidth, img.naturalHeight);
    }

    return () => {
      active = false;
    };
  }, [mediaLayer?.id, mediaLayer?.src]);

  const applyMenuItems: IxMenuItem[] = [
    {
      key: 'applySelected',
      label: `套用到勾选任务 (${selectedRowIds.length})`,
      disabled: selectedRowIds.length === 0,
      onClick: handleApplyPresetToSelected,
    },
    {
      key: 'applyAll',
      label: `套用到全部任务 (${currentTab?.rows.length || 0})`,
      onClick: () => {
        if (!activePreset || !currentTab?.rows) return;
        if (
          !confirm(
            `确认把图层模板「${activePreset.name}」套用到当前工作表全部 ${currentTab.rows.length} 条任务？（只换图层，不动画布）`
          )
        ) {
          return;
        }
        applyLayerTemplateToRows(currentTab.rows);
        setApplyTip('已套用全部');
        setTimeout(() => setApplyTip(''), 2000);
      },
    },
    {
      key: 'syncCustomToSelected',
      label: `把当前图层复制到勾选任务 (${selectedRowIds.length})`,
      separatorBefore: true,
      disabled: selectedRowIds.length === 0,
      onClick: handleSyncCustomLayersToSelected,
    },
  ];

  const handleRenameActivePreset = async () => {
    if (!activePreset || !isCurrentCustom) return;
    const newName = await showPrompt({
      title: '重命名图层模板',
      defaultValue: activePreset.name,
      placeholder: '请输入模板新名称...',
      confirmText: '保存名称',
    });
    if (!newName || !newName.trim() || newName.trim() === activePreset.name) return;
    await saveCurrentPreset({
      ...activePreset,
      name: newName.trim(),
      updatedAt: new Date().toISOString(),
    });
  };

  const moreTemplateMenuItems: IxMenuItem[] = [
    {
      key: 'saveAsNew',
      label: '另存为新模板…',
      onClick: handleSaveAsNew,
    },
    {
      key: 'import',
      label: '批量导入模板',
      separatorBefore: true,
      onClick: () => importFileInputRef.current?.click(),
    },
    {
      key: 'export',
      label: '批量导出全部模板',
      onClick: handleExportTemplates,
    },
    ...(hasCustomLayers
      ? [
          {
            key: 'reset',
            label: '重置本条图层',
            separatorBefore: true,
            onClick: () => {
              if (activeRow && confirm('确定把本条图层重置为模板原样？（可 Ctrl+Z 撤销）')) {
                updateRow(activeRow.id, { customLayers: undefined });
              }
            },
          },
        ]
      : []),
    ...(isCurrentCustom
      ? [
          {
            key: 'delete',
            label: '删除当前模板',
            danger: true,
            separatorBefore: true,
            onClick: handleDeletePreset,
          },
        ]
      : []),
  ];

  const moreLayerMenuItems: IxMenuItem[] = [
    {
      key: 'wa',
      label: '＋ 邀约卡',
      onClick: () => handleAddWhatsAppCard(),
    },
    {
      key: 'wa-xmas',
      label: '＋ 🎄 圣诞邀约卡',
      onClick: () => {
        const base = makeWaCardLayer('tmp');
        handleAddWhatsAppCard({
          name: '🎄 圣诞 WhatsApp 邀约卡',
          ...buildWaVariantPatch(base, 'festive-banner', activeCanvasW),
          w: 920,
          h: 272,
          x: Math.round((activeCanvasW - 920) / 2),
        });
      },
    },
    {
      key: 'subtitles',
      label: '＋ 动态字幕',
      onClick: () => {
        setShowSubtitleMenu((v) => !v);
        setShowStickerLibrary(false);
      },
    },
  ];

  const effLayout = activeRow?.layout || currentTab?.layout || 'split2';
  const layoutText =
    effLayout === 'single'
      ? '单屏全画幅'
      : effLayout === 'split3'
      ? 'T型三分屏'
      : effLayout === 'grid'
      ? '自由多格'
      : effLayout === 'duet'
      ? '左右对播'
      : effLayout === 'pip'
      ? '画中画'
      : '上下双分屏';

  return (
    <div className="lp-shell">
      <input
        ref={importFileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleImportTemplateFile}
      />

      {/* 顶部：图层模板（只管图层，不动画布）+ 修改范围 */}
      <div className="lp-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <select
            value={activePreset?.id || ''}
            onChange={(e) => applySelectedPresetOnRow(e.target.value, 'layersOnly')}
            className="ix-select"
            style={{ flex: 1, minWidth: 0, fontWeight: 600 }}
            title="切换当前任务的图层模板（只换图层，不动画布）"
          >
            {!isCurrentInList && activePreset && (
              <option key={activePreset.id} value={activePreset.id}>
                当前：{activePreset.name}
              </option>
            )}
            {matchedCustomPresets.length > 0 && (
              <optgroup label={`我的模板 · 适配当前画幅 (${matchedCustomPresets.length})`}>
                {matchedCustomPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
            {Object.entries(otherCustomPresetsByCategory).map(([cat, list]) => (
              <optgroup key={cat} label={`${cat} (${list.length})`}>
                {list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
            {systemPresetsByStyleGroup.map((grp) => (
              <optgroup key={grp.id} label={grp.label}>
                {grp.list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <IxButton
            variant={saveTip ? 'active' : 'icon'}
            className="is-icon"
            onClick={handleSavePreset}
            title={
              saveTip
                ? '已保存'
                : isCurrentCustom
                ? '更新当前图层模板（写回图层）'
                : '另存为我的图层模板'
            }
          >
            <Save size={12} />
          </IxButton>

          {isCurrentCustom && (
            <IxButton
              variant="icon"
              className="is-icon"
              onClick={handleRenameActivePreset}
              title={`重命名「${activePreset?.name}」`}
            >
              <Pencil size={12} />
            </IxButton>
          )}

          {presets.length > 6 && (
            <IxButton
              variant={showPresetSearch || presetQuery ? 'active' : 'icon'}
              className="is-icon"
              onClick={() => {
                setShowPresetSearch((v) => {
                  if (v) setPresetQuery('');
                  return !v;
                });
              }}
              title={showPresetSearch ? '收起模板搜索' : '按关键词搜索模板'}
            >
              <Search size={12} />
            </IxButton>
          )}

          <IxMenu label={applyTip || '批量 ▾'} title="把图层模板批量套用到勾选 / 全部任务" items={applyMenuItems} />
          <IxMenu title="另存 / 批量导入导出 / 删除" items={moreTemplateMenuItems} />
        </div>

        {showPresetSearch && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input
              type="text"
              className="ix-input"
              autoFocus
              placeholder="输入模板关键词（回车套用首项）..."
              value={presetQuery}
              onChange={(e) => setPresetQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  const firstMatch = matchedCustomPresets[0] || customPresets[0] || systemPresets[0];
                  if (firstMatch && activeRow) applySelectedPresetOnRow(firstMatch.id, 'layersOnly');
                } else if (e.key === 'Escape') {
                  setShowPresetSearch(false);
                  setPresetQuery('');
                }
              }}
            />
            {presetQuery && (
              <IxButton variant="icon" onClick={() => setPresetQuery('')} title="清空搜索">
                <X size={12} />
              </IxButton>
            )}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 10.5, color: 'var(--ix-tx3)', flexShrink: 0 }}>修改范围</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <IxSegmented<LayerEditScope>
              value={editScope}
              options={[
                { value: 'row', label: '仅本条' },
                { value: 'template', label: `同模板全部 (${sameTemplateRows.length})` },
              ]}
              onChange={setEditScope}
            />
          </div>
        </div>
        {editScope === 'template' && sameTemplateRows.length > 1 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              padding: '5px 8px',
              borderRadius: 6,
              background: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              fontSize: 10.5,
              color: '#fcd34d',
              lineHeight: 1.35,
            }}
          >
            <span>
              ⚠️ 联动模式：增删改图层（含贴纸/emoji）将同步到同模板 {sameTemplateRows.length} 条任务
            </span>
            <button
              type="button"
              onClick={() => setEditScope('row')}
              style={{
                flexShrink: 0,
                padding: '2px 6px',
                borderRadius: 4,
                border: '1px solid rgba(252, 211, 77, 0.45)',
                background: 'rgba(245, 158, 11, 0.2)',
                color: '#fef3c7',
                fontSize: 10,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              切回仅本条
            </button>
          </div>
        )}
      </div>

      {/* 上半固定区：PS 风格凹陷图层堆栈卡片（滚属性时不滚丢） */}
      <div className="lp-dock">
        <div className="lp-stack-card">
          <div className="lp-stack-head">
            <span style={{ fontSize: 11.5, fontWeight: 700, color: '#e2e8f0', flexShrink: 0 }}>
              图层
            </span>
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '0 5px',
                height: 16,
                lineHeight: '16px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.08)',
                color: 'var(--ix-tx2)',
                flexShrink: 0,
              }}
            >
              {currentLayers.length}
            </span>
            {groupTip && (
              <span
                style={{
                  fontSize: 10,
                  color: '#34d399',
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {groupTip}
              </span>
            )}
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
              <IxButton
                onClick={handleAddText}
                style={{ height: 22, padding: '0 6px', fontSize: 10.5 }}
                title="添加文字图层"
              >
                +文字
              </IxButton>
              <IxButton
                onClick={() => handleAddEngagementPill()}
                style={{ height: 22, padding: '0 6px', fontSize: 10.5 }}
                title="一键添加结尾 10s 轻互动引导胶囊（默认在视频最后 10 秒出现，可自由改文案/位置/起止秒）"
              >
                +互动
              </IxButton>
              <IxButton
                onClick={handleAddMedia}
                style={{ height: 22, padding: '0 6px', fontSize: 10.5 }}
                title="添加本地图片 / GIF / 透明视频"
              >
                +图片
              </IxButton>
              <IxButton
                variant={showStickerLibrary ? 'active' : undefined}
                onClick={() => {
                  setShowStickerLibrary((v) => !v);
                  setShowSubtitleMenu(false);
                  setShowGroupLibrary(false);
                }}
                style={{ height: 22, padding: '0 6px', fontSize: 10.5 }}
                title="打开贴纸与表情库"
              >
                +贴纸
              </IxButton>
              <IxButton
                variant={showGroupLibrary ? 'active' : 'icon'}
                className="is-icon"
                onClick={() => {
                  setShowGroupLibrary((v) => !v);
                  setShowStickerLibrary(false);
                  setShowSubtitleMenu(false);
                }}
                style={{ width: 22, height: 22, position: 'relative' }}
                title={`常用图层组合库 (${layerGroups.length})：一键保存或跨任务插入打组图层`}
              >
                <Package size={12} />
                {layerGroups.length > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -2,
                      right: -2,
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      background: '#fbbf24',
                    }}
                  />
                )}
              </IxButton>
              {currentLayers.length >= 2 && (
                <IxButton
                  variant={multiSelectMode || selectedLayerIds.length >= 2 ? 'active' : 'icon'}
                  className="is-icon"
                  onClick={() => {
                    if (multiSelectMode) {
                      setMultiSelectMode(false);
                      clearSelectedLayerIds();
                    } else {
                      setMultiSelectMode(true);
                      if (selectedLayerIds.length === 0 && selectedLayerId) {
                        setSelectedLayerIds([selectedLayerId]);
                      }
                    }
                  }}
                  style={{ width: 22, height: 22 }}
                  title="多选打组模式（平时悬停图层左侧勾选或 Ctrl/Shift+点击也可多选）"
                >
                  <CheckSquare size={12} />
                </IxButton>
              )}
              <IxMenu title="更多图层类型" items={moreLayerMenuItems} />
            </div>
          </div>

          {(multiSelectMode || selectedLayerIds.length > 0) && (
            <div style={{ padding: '6px 6px 0' }}>
              <div
                style={{
                  padding: '5px 7px',
                  background: 'rgba(245, 158, 11, 0.1)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  borderRadius: 6,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: 11, color: '#fde68a', fontWeight: 600 }}>
                  {selectedLayerIds.length === 0
                    ? '请勾选 2 个及以上图层'
                    : `已选 ${selectedLayerIds.length} 层`}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <IxButton
                    variant="primary"
                    disabled={selectedLayerIds.length < 2}
                    onClick={handleMergeCheckedToGroup}
                    style={{ height: 22, padding: '0 7px', gap: 3 }}
                    title="把勾选的图层绑定为联动组合"
                  >
                    <Link2 size={11} />
                    <span>打组</span>
                  </IxButton>
                  <IxButton
                    disabled={selectedLayerIds.length < 1}
                    onClick={() => {
                      const picked = currentLayers.filter((l) => selectedLayerIds.includes(l.id));
                      if (!picked.length) return;
                      copyLayersToClipboard(picked, undefined, activeRow?.id);
                      setMultiSelectMode(false);
                      clearSelectedLayerIds();
                      showGroupToast(`已复制 ${picked.length} 层 · 切任务可粘贴 ✔`);
                    }}
                    style={{ height: 22, padding: '0 7px', gap: 3 }}
                    title="复制勾选的图层到剪贴板，切换到其他任务可直接粘贴"
                  >
                    <Copy size={11} />
                    <span>复制</span>
                  </IxButton>
                  <IxButton
                    disabled={selectedLayerIds.length < 1}
                    onClick={() => {
                      const picked = currentLayers.filter((l) => selectedLayerIds.includes(l.id));
                      handleSaveLayersAsGroup(picked);
                    }}
                    style={{ height: 22, padding: '0 7px', gap: 3 }}
                    title="将勾选的图层存为常用组合模板，其他任务直接复用"
                  >
                    <Package size={11} />
                    <span>存组合</span>
                  </IxButton>
                  <IxButton
                    onClick={() => {
                      setMultiSelectMode(false);
                      clearSelectedLayerIds();
                    }}
                    style={{ height: 22, padding: '0 6px' }}
                  >
                    取消
                  </IxButton>
                </div>
              </div>
            </div>
          )}

          {layerClipboard && (
            <div style={{ padding: '6px 6px 0' }}>
              <div
                style={{
                  padding: '5px 7px',
                  background: 'rgba(56, 189, 248, 0.1)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  borderRadius: 6,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  flexWrap: 'wrap',
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    color: '#7dd3fc',
                    fontWeight: 600,
                    minWidth: 0,
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={`已复制「${layerClipboard.label}」(${layerClipboard.layers.length}层) — 切换到其他任务可直接原位粘贴`}
                >
                  已复制：{layerClipboard.label} ({layerClipboard.layers.length}层)
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <IxButton
                    variant="primary"
                    disabled={!activeRow}
                    onClick={() => {
                      if (!activeRow) return;
                      const res = pasteClipboardLayersToRows([activeRow.id]);
                      if (res.lastInsertedLayerId) setSelectedLayerId(res.lastInsertedLayerId);
                      showGroupToast(`已粘贴「${layerClipboard.label}」✔`);
                    }}
                    style={{ height: 22, padding: '0 7px', gap: 3 }}
                    title="原位粘贴到当前任务画布 (Ctrl+V)"
                  >
                    <ClipboardPaste size={11} />
                    <span>粘贴</span>
                  </IxButton>
                  {selectedRowIds.length > 0 && (
                    <IxButton
                      onClick={() => {
                        if (
                          selectedRowIds.length > 1 &&
                          !confirm(
                            `确定将已复制的「${layerClipboard.label}」(${layerClipboard.layers.length}层) 原位粘贴到勾选的 ${selectedRowIds.length} 行任务中吗？`
                          )
                        ) {
                          return;
                        }
                        const res = pasteClipboardLayersToRows(selectedRowIds);
                        if (res.lastInsertedLayerId && activeRow && selectedRowIds.includes(activeRow.id)) {
                          setSelectedLayerId(res.lastInsertedLayerId);
                        }
                        showGroupToast(`已粘贴到 ${res.count} 行 ✔`);
                      }}
                      style={{ height: 22, padding: '0 7px' }}
                      title={`批量粘贴到左侧已勾选的 ${selectedRowIds.length} 行任务`}
                    >
                      ⚡ 勾选({selectedRowIds.length})
                    </IxButton>
                  )}
                  <button
                    type="button"
                    onClick={() => clearLayerClipboard()}
                    title="清空剪贴板"
                    style={{
                      width: 18,
                      height: 18,
                      padding: 0,
                      border: 'none',
                      background: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={11} />
                  </button>
                </div>
              </div>
            </div>
          )}

        {showSubtitleMenu && (
          <div
            style={{
              padding: 8,
              background: 'var(--ix-bg2)',
              border: '1px solid var(--ix-line2)',
              borderRadius: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>动态字幕样式</span>
              <IxButton
                variant="icon"
                onClick={() => setShowSubtitleMenu(false)}
                style={{ width: 20, height: 20 }}
                title="关闭"
              >
                <X size={11} />
              </IxButton>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              {VIDEOKIT_SUBTITLE_STYLES.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => {
                    handleAddSubtitle(sub);
                    setShowSubtitleMenu(false);
                  }}
                  style={{
                    padding: '5px 7px',
                    textAlign: 'left',
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid var(--ix-line)',
                    borderRadius: 4,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                  }}
                >
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--ix-tx)' }}>
                    {sub.name}
                  </span>
                  <span style={{ fontSize: 10, color: 'var(--ix-tx3)' }}>
                    {sub.style.font?.family?.split(',')[0].replace(/['"]/g, '')}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {showStickerLibrary && (
          <StickerLibraryDrawer
            addedStickerTip={addedStickerTip}
            onAddSticker={handleAddStickerMedia}
            onClose={() => setShowStickerLibrary(false)}
          />
        )}

        {showGroupLibrary && (
          <div
            style={{
              padding: 8,
              background: 'var(--ix-bg2)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              borderRadius: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Package size={12} />
                <span>常用图层组合 ({layerGroups.length})</span>
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                {selectedLayer && (
                  <IxButton
                    onClick={() => {
                      const selMembers = selectedLayer.groupId
                        ? getGroupMembers(currentLayers, selectedLayer.groupId)
                        : [];
                      const toSave =
                        selMembers.length >= 2
                          ? selMembers
                          : selectedLayerIds.length >= 2
                          ? currentLayers.filter((l) => selectedLayerIds.includes(l.id))
                          : [selectedLayer];
                      handleSaveLayersAsGroup(
                        toSave,
                        selMembers.length >= 2 ? selectedLayer.groupName : selectedLayer.name
                      );
                    }}
                    style={{ height: 20, padding: '0 6px', fontSize: 10 }}
                    title="把当前选中的分组（或单个图层）存为常用组合"
                  >
                    ＋ 存当前
                  </IxButton>
                )}
                <IxButton
                  variant="icon"
                  onClick={() => setShowGroupLibrary(false)}
                  style={{ width: 20, height: 20 }}
                  title="关闭"
                >
                  <X size={11} />
                </IxButton>
              </div>
            </div>

            {layerGroups.length === 0 ? (
              <div className="ix-note" style={{ padding: '6px 4px', lineHeight: 1.5 }}>
                点上方「打组」或按住 Ctrl 多选贴纸/卡片合并打组后，点「存为组合」，即可在其他任务中一键插入整套位置与尺寸。
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 200, overflowY: 'auto' }}>
                {layerGroups.map((grp) => {
                  const previewNames = grp.layers
                    .slice(0, 3)
                    .map((l) => l.name || '图层')
                    .join(' · ');
                  return (
                    <div
                      key={grp.id}
                      style={{
                        padding: '6px 7px',
                        borderRadius: 5,
                        background: 'rgba(255, 255, 255, 0.03)',
                        border: '1px solid var(--ix-line)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: 'var(--ix-tx)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {grp.name}
                          </div>
                          <div
                            style={{
                              fontSize: 10,
                              color: 'var(--ix-tx3)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {grp.layers.length}层：{previewNames}
                            {grp.layers.length > 3 ? '…' : ''}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextName = await showPrompt({
                                title: '重命名常用组合',
                                defaultValue: grp.name,
                                confirmText: '保存',
                              });
                              if (!nextName || !nextName.trim() || nextName.trim() === grp.name) return;
                              await saveLayerGroup({ ...grp, name: nextName.trim() });
                            }}
                            title="重命名组合"
                            style={{
                              width: 20,
                              height: 20,
                              padding: 0,
                              border: 'none',
                              background: 'none',
                              color: 'var(--ix-tx3)',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Pencil size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!confirm(`确定删除常用组合「${grp.name}」吗？`)) return;
                              await deleteLayerGroup(grp.id);
                            }}
                            title="删除组合"
                            style={{
                              width: 20,
                              height: 20,
                              padding: 0,
                              border: 'none',
                              background: 'none',
                              color: '#f87171',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <IxButton
                          variant="primary"
                          disabled={!activeRow}
                          onClick={() => activeRow && handleInsertGroupTemplate(grp, [activeRow.id])}
                          style={{ height: 21, flex: 1, fontSize: 10.5 }}
                          title="将这组图层直接插入当前任务画布中（自动保持相对位置并绑定联动）"
                        >
                          ＋ 插入当前任务
                        </IxButton>
                        {selectedRowIds.length > 0 && (
                          <IxButton
                            onClick={() => handleInsertGroupTemplate(grp, selectedRowIds)}
                            style={{ height: 21, padding: '0 7px', fontSize: 10.5 }}
                            title={`批量追加到已勾选的 ${selectedRowIds.length} 行任务中`}
                          >
                            ⚡ 勾选({selectedRowIds.length})
                          </IxButton>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="lp-stack-list">
          {currentLayers.length === 0 ? (
            <div className="ix-note" style={{ textAlign: 'center', padding: '10px 0' }}>
              暂无图层，点击上方「+文字」或「+图片」添加
            </div>
          ) : (() => {
            const topDown = getTopDownDisplayLayers(currentLayers);
            const topDownBlocks = buildVisualLayerBlocks(currentLayers);
            const renderLayerRow = (
              item: TopDownLayerItem,
              insideGroup: boolean,
              canMoveUp: boolean,
              canMoveDown: boolean
            ) => {
              const { layer, arrayIndex, stackLabel } = item;
              const isSelected = layer.id === selectedLayerId;
              const isChecked = selectedLayerIds.includes(layer.id);
              const isMedia = layer.type === 'media';
              const isWa = layer.type === 'waCard';
              const typeIcon = isWa ? '💬' : isMedia ? '🖼' : 'T';
              const typeChipStyle: React.CSSProperties = isWa
                ? { background: 'rgba(245, 158, 11, 0.16)', color: '#fbbf24' }
                : isMedia
                ? { background: 'rgba(16, 185, 129, 0.16)', color: '#34d399' }
                : { background: 'rgba(56, 189, 248, 0.16)', color: '#38bdf8' };
              const timeStr =
                layer.end != null
                  ? `${layer.start ?? 0}–${layer.end}s`
                  : `${layer.start ?? 0}s→结尾`;

              const baseName = layer.name || `图层 #${arrayIndex + 1}`;
              const sameBefore = currentLayers
                .slice(0, arrayIndex)
                .filter((l) => (l.name || '') === (layer.name || '')).length;
              const sameTotal = currentLayers.filter(
                (l) => (l.name || '') === (layer.name || '')
              ).length;
              const displayName = sameTotal > 1 ? `${baseName} ${sameBefore + 1}` : baseName;

              const rowClasses = [
                'lp-layer-row',
                isChecked ? 'is-checked' : isSelected ? 'is-selected' : '',
                multiSelectMode ? 'is-multi' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <div
                  key={layer.id}
                  className={rowClasses}
                  onClick={(e) => {
                    if (e.shiftKey && selectedLayerId) {
                      const a = topDown.findIndex((x) => x.layer.id === selectedLayerId);
                      const b = topDown.findIndex((x) => x.layer.id === layer.id);
                      if (a >= 0 && b >= 0) {
                        const [lo, hi] = a <= b ? [a, b] : [b, a];
                        const rangeIds = topDown.slice(lo, hi + 1).map((x) => x.layer.id);
                        setSelectedLayerIds(Array.from(new Set([...selectedLayerIds, ...rangeIds])));
                        setSelectedLayerId(layer.id);
                        return;
                      }
                    }
                    if (e.ctrlKey || e.metaKey) {
                      toggleLayerMultiSelect(layer.id, true);
                      return;
                    }
                    if (multiSelectMode) {
                      toggleLayerMultiSelect(layer.id, false);
                      return;
                    }
                    if (selectedLayerIds.length > 0) {
                      clearSelectedLayerIds();
                    }
                    setSelectedLayerId(layer.id);
                  }}
                  title={`${displayName}（${stackLabel}）· 悬停可勾选/调序，Ctrl/Shift 可多选打组`}
                  style={{
                    marginLeft: insideGroup ? 10 : 0,
                    borderLeft: insideGroup ? '2px solid rgba(245, 158, 11, 0.55)' : undefined,
                    opacity: layer.enabled !== false ? 1 : 0.45,
                  }}
                >
                  {currentLayers.length >= 2 && (multiSelectMode || selectedLayerIds.length > 0 || isChecked) && (
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleLayerMultiSelect(layer.id, false);
                      }}
                      title={isChecked ? '取消勾选此图层' : '勾选此图层以合并打组'}
                      style={{
                        color: isChecked ? '#fbbf24' : 'var(--ix-tx3)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {isChecked ? <CheckSquare size={13} /> : <Square size={13} />}
                    </span>
                  )}

                  <span
                    style={{
                      width: 19,
                      height: 19,
                      borderRadius: 5,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: isWa || isMedia ? 10.5 : 11,
                      fontWeight: 800,
                      flexShrink: 0,
                      ...typeChipStyle,
                    }}
                  >
                    {typeIcon}
                  </span>

                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 12,
                      fontWeight: isSelected ? 600 : 400,
                      color: isSelected ? '#f8fafc' : 'var(--ix-tx2)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {displayName}
                  </span>

                  <IxTag>{timeStr}</IxTag>

                  <button
                    type="button"
                    className="lp-hover-ctrl"
                    onClick={(e) => {
                      e.stopPropagation();
                      const grpMembers = layer.groupId
                        ? getGroupMembers(currentLayers, layer.groupId)
                        : [];
                      const payload = grpMembers.length >= 2 ? grpMembers : [layer];
                      const label =
                        grpMembers.length >= 2
                          ? layer.groupName || buildDefaultGroupName(payload)
                          : displayName;
                      copyLayersToClipboard(payload, label, activeRow?.id);
                      showGroupToast(`已复制「${label}」· 切任务可粘贴 ✔`);
                    }}
                    title="复制到跨任务剪贴板 (Ctrl+C)，切换到其他任务可原位粘贴"
                    style={{
                      width: 19,
                      height: 19,
                      padding: 0,
                      border: 'none',
                      background: 'none',
                      color: '#38bdf8',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Copy size={11} />
                  </button>

                  {currentLayers.length > 1 && (
                    <div className="lp-hover-ctrl" style={{ display: 'inline-flex', gap: 0, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={(e) => handleMoveLayer(layer.id, 'up', e)}
                        disabled={!canMoveUp}
                        title="上移一层"
                        style={{
                          width: 17,
                          height: 17,
                          padding: 0,
                          border: 'none',
                          background: 'none',
                          color: 'var(--ix-tx3)',
                          cursor: !canMoveUp ? 'default' : 'pointer',
                          opacity: !canMoveUp ? 0.25 : 0.9,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <ChevronUp size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleMoveLayer(layer.id, 'down', e)}
                        disabled={!canMoveDown}
                        title="下移一层"
                        style={{
                          width: 17,
                          height: 17,
                          padding: 0,
                          border: 'none',
                          background: 'none',
                          color: 'var(--ix-tx3)',
                          cursor: !canMoveDown ? 'default' : 'pointer',
                          opacity: !canMoveDown ? 0.25 : 0.9,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <ChevronDown size={12} />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={(e) => handleToggleVisible(layer.id, e)}
                    title={layer.enabled !== false ? '点击隐藏图层' : '点击显示图层'}
                    style={{
                      width: 22,
                      height: 22,
                      padding: 0,
                      border: 'none',
                      background: 'none',
                      color: layer.enabled !== false ? 'var(--ix-ac)' : 'var(--ix-tx3)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {layer.enabled !== false ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                </div>
              );
            };

            return topDownBlocks.map((blk, bIdx) => {
              if (blk.kind === 'group') {
                const gid = blk.groupId;
                const groupItems = blk.items;
                const rawMembers = getGroupMembers(currentLayers, gid);
                const gName =
                  rawMembers.find((m) => m.groupName)?.groupName || buildDefaultGroupName(rawMembers);
                const isCollapsed = Boolean(collapsedGroups[gid]);
                const anyVisible = rawMembers.some((m) => m.enabled !== false);
                const hasSelectedChild = rawMembers.some((m) => m.id === selectedLayerId);
                const canGroupUp = bIdx > 0;
                const canGroupDown = bIdx < topDownBlocks.length - 1;

                return (
                  <div
                    key={`grp-${gid}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                      margin: '2px 0',
                    }}
                  >
                    <div
                      onClick={() =>
                        setCollapsedGroups((prev) => ({ ...prev, [gid]: !prev[gid] }))
                      }
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        minHeight: 26,
                        padding: '0 6px',
                        borderRadius: 5,
                        cursor: 'pointer',
                        background: hasSelectedChild
                          ? 'rgba(245, 158, 11, 0.16)'
                          : 'rgba(245, 158, 11, 0.08)',
                        border: '1px solid rgba(245, 158, 11, 0.28)',
                      }}
                      title={`分组「${gName}」(${rawMembers.length}层) — 画布拖动任意成员即整组同步移动/缩放`}
                    >
                      {isCollapsed ? (
                        <ChevronRight size={12} color="#fbbf24" style={{ flexShrink: 0 }} />
                      ) : (
                        <ChevronDown size={12} color="#fbbf24" style={{ flexShrink: 0 }} />
                      )}
                      <Package size={12} color="#fbbf24" style={{ flexShrink: 0 }} />
                      <span
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: '#fde68a',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {gName}
                      </span>
                      <span style={{ fontSize: 10, color: '#fbbf24', opacity: 0.85, flexShrink: 0 }}>
                        {rawMembers.length}层
                      </span>

                      <div
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 1, flexShrink: 0 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {topDownBlocks.length > 1 && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => handleMoveGroup(gid, 'up', e)}
                              disabled={!canGroupUp}
                              title="整组上移一层"
                              style={{
                                width: 17,
                                height: 20,
                                padding: 0,
                                border: 'none',
                                background: 'none',
                                color: 'var(--ix-tx2)',
                                cursor: !canGroupUp ? 'default' : 'pointer',
                                opacity: !canGroupUp ? 0.25 : 0.9,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <ChevronUp size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleMoveGroup(gid, 'down', e)}
                              disabled={!canGroupDown}
                              title="整组下移一层"
                              style={{
                                width: 17,
                                height: 20,
                                padding: 0,
                                border: 'none',
                                background: 'none',
                                color: 'var(--ix-tx2)',
                                cursor: !canGroupDown ? 'default' : 'pointer',
                                opacity: !canGroupDown ? 0.25 : 0.9,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <ChevronDown size={12} />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSaveLayersAsGroup(rawMembers, gName)}
                          title="存为常用组合（其他任务可一键插入）"
                          style={{
                            width: 20,
                            height: 20,
                            padding: 0,
                            border: 'none',
                            background: 'none',
                            color: '#34d399',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Save size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSyncGroupTime(gid)}
                          title="将首层/当前选中成员的起止时间同步到整组"
                          style={{
                            width: 20,
                            height: 20,
                            padding: 0,
                            border: 'none',
                            background: 'none',
                            color: '#38bdf8',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Clock size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateGroup(gid)}
                          title="复制整组图层"
                          style={{
                            width: 20,
                            height: 20,
                            padding: 0,
                            border: 'none',
                            background: 'none',
                            color: 'var(--ix-tx2)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Copy size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRenameGroup(gid, gName)}
                          title="重命名分组"
                          style={{
                            width: 20,
                            height: 20,
                            padding: 0,
                            border: 'none',
                            background: 'none',
                            color: 'var(--ix-tx3)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Pencil size={10} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUngroup(gid)}
                          title="解除分组（保留所有图层）"
                          style={{
                            width: 20,
                            height: 20,
                            padding: 0,
                            border: 'none',
                            background: 'none',
                            color: '#fbbf24',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Ungroup size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleGroupVisible(gid)}
                          title={anyVisible ? '隐藏整组' : '显示整组'}
                          style={{
                            width: 20,
                            height: 20,
                            padding: 0,
                            border: 'none',
                            background: 'none',
                            color: anyVisible ? 'var(--ix-ac)' : 'var(--ix-tx3)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {anyVisible ? <Eye size={11} /> : <EyeOff size={11} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGroupMembers(gid, gName)}
                          title="删除整组图层"
                          style={{
                            width: 20,
                            height: 20,
                            padding: 0,
                            border: 'none',
                            background: 'none',
                            color: '#f87171',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Trash2 size={10} />
                        </button>
                      </div>
                    </div>

                    {!isCollapsed &&
                      groupItems.map((child, cIdx) =>
                        renderLayerRow(child, true, cIdx > 0, cIdx < groupItems.length - 1)
                      )}
                  </div>
                );
              }
              return renderLayerRow(
                blk.items[0],
                false,
                bIdx > 0,
                bIdx < topDownBlocks.length - 1
              );
            });
          })()}
        </div>

          {/* 固定底层基准行：类似 PS 的锁定背景层 */}
          <div
            className="lp-stack-base"
            onClick={() => {
              if (onSwitchToParams) onSwitchToParams();
            }}
            style={{
              cursor: onSwitchToParams ? 'pointer' : 'default',
            }}
            title="底层视频画面：点击跳转至「布局」页调节分屏"
          >
            <Film size={12} color="var(--ix-ac)" style={{ flexShrink: 0 }} />
            <span
              style={{
                flex: 1,
                fontSize: 11,
                color: 'var(--ix-tx2)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              底层视频 · {layoutText}
            </span>
            {onSwitchToParams && (
              <span style={{ fontSize: 10, color: 'var(--ix-tx3)', flexShrink: 0 }}>
                调分屏 ›
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 明确视觉分隔沟槽 */}
      <div className="lp-groove">
        <span className="lp-groove-label">属性检查器</span>
        <span className="lp-groove-line" />
      </div>

      {/* 下半独立滚动区：选中图层的卡片式属性检查器 */}
      <div className="lp-props-scroll">
        {!selectedLayer ? (
          <IxEmpty>请在上方选择或添加一个图层进行属性编辑</IxEmpty>
        ) : (
          <LayerInspector
            selectedLayer={selectedLayer}
            activeRow={activeRow}
            textLayer={textLayer}
            mediaLayer={mediaLayer}
            isLockedMedia={isLockedMedia}
            naturalRatio={naturalRatio}
            posCenterX={posCenterX}
            posCenterY={posCenterY}
            currentBoxW={currentBoxW}
            currentBoxH={currentBoxH}
            canvasW={activeCanvasW}
            canvasH={activeCanvasH}
            commonFonts={COMMON_FONTS.map((f) => ({ label: f.label, value: f.value }))}
            handleUpdateSelected={handleUpdateSelected}
            handleUpdatePosCenterX={handleUpdatePosCenterX}
            handleUpdatePosCenterY={handleUpdatePosCenterY}
            handleUpdateWidth={handleUpdateWidth}
            handleUpdateHeight={handleUpdateHeight}
            handleResetTransform={handleResetTransform}
            handleFullScreenFill={handleFullScreenFill}
            handleCenterScale={handleCenterScale}
            updateRow={updateRow}
            tabRowCount={currentTab?.rows.length || 0}
            selectedRowCount={selectedRowIds.length}
            batchMediaReplaceTip={batchMediaReplaceTip}
            onBatchReplaceMedia={
              mediaLayer ? (scope) => handleBatchReplaceMedia(mediaLayer, scope) : undefined
            }
            onDeleteLayer={handleDeleteLayer}
            onDuplicateLayer={handleDuplicateLayer}
          />
        )}
      </div>

      {/* 更新模板范围选择（与预设画廊共用） */}
      {showSaveScopeModal && activePreset && (
        <PresetSaveScopeModal
          presetName={activePreset.name}
          otherCount={otherRowsUsingActivePreset.length}
          onIsolate={() => executeSaveCustomPreset('isolateOthers')}
          onSyncAll={() => executeSaveCustomPreset('syncAll')}
          onSaveAsNew={() => {
            setShowSaveScopeModal(false);
            handleSaveAsNew();
          }}
          onClose={() => setShowSaveScopeModal(false)}
        />
      )}
    </div>
  );
};
