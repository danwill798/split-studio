import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getRowLayers } from '../../../shared/row-layers.js';
import { preserveExistingPhonesOnPresetSwitch } from '../../../shared/phone-groups.js';
import {
  GENERIC_CUSTOM_TOPIC_CATS,
  addPresetToTopicFolder,
  getPresetTopicFolders,
  isCustomTopicFolderName,
  isPresetInTopicFolder,
  loadBuiltinPresetFolderMap,
  removePresetFromTopicFolder,
  renameTopicFolderOnPreset,
  saveBuiltinPresetFolderMap,
} from '../../../shared/preset-folders.js';
import { applyTemplateGeometry } from '../../../shared/layer-geometry.js';
import {
  detectRowMirrorAxesRelativeToTemplate,
  isMirrorLayersOnSwapEnabled,
  mirrorLayersForAxes,
} from '../../../shared/layer-mirror.js';
import { BUILTIN_GRID_PRESETS, getCanvasDimensions } from '../../../shared/layout.js';
import { useStore } from '../../store/index.js';
import {
  CanvasRatio,
  Preset,
  PresetStyleGroupId,
  Row,
} from '../../../shared/types.js';
import {
  isBuiltinPreset,
  BUILTIN_STYLE_GROUPS,
  getPresetStyleGroupMeta,
} from '../../../shared/defaults.js';
import {
  BUILTIN_TEXT_STYLES,
  TextStyleTemplate,
  applyTextStyle,
  extractTextStyle,
  getPresetCategory,
  getPresetStyleGroup,
  buildTemplateFile,
  matchesPresetFilter,
} from '../../../shared/templates.js';
import { getAllAvailableLayoutChoices } from '../../../shared/batch-assign.js';
import {
  PresetPreviewSpec,
  buildLayoutPatchFromPreset,
  captureRowLayoutSnapshot,
  cleanLayoutChoiceName,
  detectRowLayoutChoiceId,
  getLayoutChoiceDisplayName,
  getRowEffectiveRatio,
  mergeCustomGridPresets,
  resolvePresetPreviewSpec,
  scorePresetMatchForLayout,
  presetHasCanvas,
} from '../../../shared/preset-layout-binding.js';
import { savePreset, deletePreset } from '../../api/index.js';
import { nanoid } from 'nanoid';
import {
  PresetStagePreview,
  StyleTemplateStagePreview,
  PRESET_TIMELINE_MAX,
  STANDARD_2_3_LINE_SAMPLE,
} from './PresetStagePreview.js';
import {
  PresetLayoutBindingModal,
  type PresetBindingSavePayload,
} from '../layer-editor/PresetLayoutBindingModal.js';
import { PresetQuickEditorModal } from './PresetQuickEditorModal.js';
import { PresetSaveScopeModal } from '../layer-editor/PresetSaveScopeModal.js';
import {
  buildPresetUpdatePlan,
  buildRestoreToPresetPatch,
  findRowsUsingPreset,
  isRowModifiedFromPreset,
  type PresetSaveMode,
} from '../layer-editor/presetSaveFlow.js';
import {
  X,
  Save,
  Sparkles,
  Check,
  Star,
  Copy,
  CheckCircle2,
  Trash2,
  Edit2,
  Plus,
  Download,
  Upload,
  Tag,
  SlidersHorizontal,
  Link2,
  Clock,
  Palette,
  Layers,
  Heart,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  BookmarkPlus,
} from 'lucide-react';

const FAVORITES_STORAGE_KEY = 'split-studio:favorite-preset-ids';
const SAVED_TOPIC_FOLDERS_KEY = 'split-studio:custom-topic-folders';

function loadSavedTopicFolders(): string[] {
  try {
    const raw = localStorage.getItem(SAVED_TOPIC_FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean)))
      : [];
  } catch {
    return [];
  }
}

function persistSavedTopicFolders(folders: string[]): void {
  try {
    localStorage.setItem(SAVED_TOPIC_FOLDERS_KEY, JSON.stringify(Array.from(new Set(folders))));
  } catch {}
}

function loadFavoritePresetIds(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveFavoritePresetIds(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

interface PresetGalleryModalProps {
  onClose?: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

const FEATURED_IDS = [
  'orange-default',
  'amber-sandwich-clean',
  'navy-gold-text-first',
  'ice-blue-navy-clean',
  'obsidian-gold-vip',
  'inline-white-black-editorial',
];

export const PresetGalleryModal: React.FC<PresetGalleryModalProps> = ({ onClose }) => {
  const {
    dialogs,
    closeDialog,
    presets,
    customGridPresets,
    reloadPresets,
    saveCurrentPreset,
    project,
    activeTabId,
    activeRowId,
    selectedLayerId,
    updateRow,
    updateProjectDefaults,
    selectedRowIds,
    showPrompt,
    importTemplates,
    textStyles,
    saveTextStyle,
    deleteTextStyle,
  } = useStore(
    useShallow((s) => ({
      dialogs: s.dialogs,
      closeDialog: s.closeDialog,
      presets: s.presets,
      customGridPresets: s.customGridPresets,
      reloadPresets: s.reloadPresets,
      saveCurrentPreset: s.saveCurrentPreset,
      project: s.project,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      selectedLayerId: s.selectedLayerId,
      updateRow: s.updateRow,
      updateProjectDefaults: s.updateProjectDefaults,
      selectedRowIds: s.selectedRowIds,
      showPrompt: s.showPrompt,
      importTemplates: s.importTemplates,
      textStyles: s.textStyles,
      saveTextStyle: s.saveTextStyle,
      deleteTextStyle: s.deleteTextStyle,
    }))
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const [galleryTab, setGalleryTab] = useState<'presets' | 'styles'>('presets');
  const [filterQuery, setFilterQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [styleGroupFilter, setStyleGroupFilter] = useState<string>('all');
  const [layoutFilter, setLayoutFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'category' | 'layout' | 'name'>('updated');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoritePresetIds());
  const [savedTopicFolders, setSavedTopicFolders] = useState<string[]>(() => loadSavedTopicFolders());
  const [builtinFolderMap, setBuiltinFolderMap] = useState<Record<string, string[]>>(() =>
    loadBuiltinPresetFolderMap()
  );
  const [organizeMode, setOrganizeMode] = useState<boolean>(false);
  const [organizeSelectedIds, setOrganizeSelectedIds] = useState<string[]>([]);
  const [lastSelectedPresetId, setLastSelectedPresetId] = useState<string | null>(null);
  const [organizeBusy, setOrganizeBusy] = useState<boolean>(false);
  const [organizeTip, setOrganizeTip] = useState<string>('');
  const [draggingPresetIds, setDraggingPresetIds] = useState<string[]>([]);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const [folderPickerPresetId, setFolderPickerPresetId] = useState<string | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const marqueeStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    baseSelected: string[];
    additive: boolean;
  } | null>(null);
  const [treeOpen, setTreeOpen] = useState<{ system: boolean; custom: boolean; styleGroups: boolean }>({
    system: true,
    custom: true,
    styleGroups: true,
  });

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const toggleFavoritePreset = (presetId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavoriteIds((prev) => {
      const next = prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [presetId, ...prev];
      saveFavoritePresetIds(next);
      return next;
    });
  };

  // 与多卡审核一致的统一时间线进度条状态（默认 2s 显示 0~8s 开头封面，拖到 10s+ 实时预览邀约卡片）
  const [reviewTime, setReviewTime] = useState<number>(2);
  const [sampleMode, setSampleMode] = useState<'example23' | 'currentRow'>('example23');
  const [gridCols, setGridCols] = useState<3 | 4 | 5>(4);
  type GalleryShapeFilter = 'all' | 'duet' | 'split2' | 'split3' | 'grid' | 'layers';
  const [shapeFilter, setShapeFilter] = useState<GalleryShapeFilter>('all');
  type GalleryApplyMode = 'full' | 'layersOnly' | 'layoutOnly' | 'geometryOnly';
  const [applyMode, setApplyMode] = useState<GalleryApplyMode>('full');
  // 更新模板范围选择弹窗目标（需在提前 return 之前声明，遵守 Hooks 规则）
  const [updateScopeTarget, setUpdateScopeTarget] = useState<Preset | null>(null);

  const [bindingModalState, setBindingModalState] = useState<{
    mode: 'saveNew' | 'editBinding';
    preset?: Preset;
  } | null>(null);

  const [quickEditorState, setQuickEditorState] = useState<{
    mode: 'create' | 'edit' | 'clone';
    preset?: Preset;
  } | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [styleToast, setStyleToast] = useState<string>('');

  const flashToast = (msg: string) => {
    setStyleToast(msg);
    setTimeout(() => setStyleToast(''), 2600);
  };

  // 应用方式默认「整套」；拆开应用只是临时选项，每次打开画廊都回到整套，避免误用
  const changeApplyMode = (next: GalleryApplyMode) => {
    setApplyMode(next);
  };

  useEffect(() => {
    if (dialogs.presetGallery) setApplyMode('full');
  }, [dialogs.presetGallery]);

  // 切换页签或目录节点时自动回到顶部，避免保留上一分类的滚动位置
  useEffect(() => {
    if (gridScrollRef.current) {
      gridScrollRef.current.scrollTop = 0;
    }
  }, [galleryTab, categoryFilter, styleGroupFilter]);

  // 允许右侧「文字样式模板」一键直达本画廊的「文字样式」页签
  useEffect(() => {
    const onOpenStyles = () => setGalleryTab('styles');
    window.addEventListener('split-studio-open-style-gallery', onOpenStyles);
    return () => window.removeEventListener('split-studio-open-style-gallery', onOpenStyles);
  }, []);

  const customPresets = useMemo(() => presets.filter((p) => !isBuiltinPreset(p)), [presets]);
  const systemPresets = useMemo(() => presets.filter((p) => isBuiltinPreset(p)), [presets]);
  const favoritePresets = useMemo(
    () => presets.filter((p) => favoriteSet.has(p.id)),
    [presets, favoriteSet]
  );

  const systemCountsByGroup = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of systemPresets) {
      const g = getPresetStyleGroup(p);
      if (g) counts[g] = (counts[g] || 0) + 1;
    }
    return counts;
  }, [systemPresets]);

  const userCategories = useMemo(() => {
    const cats = new Set<string>();
    for (const p of presets) {
      if (!isBuiltinPreset(p)) {
        const c = getPresetCategory(p);
        if (c && c !== '未分类' && c !== '官方精选') cats.add(c);
      }
    }
    return Array.from(cats).sort();
  }, [presets]);

  const uncategorizedCustomCount = useMemo(
    () => presets.filter((p) => !isBuiltinPreset(p) && getPresetCategory(p) === '未分类').length,
    [presets]
  );

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow = currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];
  const activeRowIdx = currentTab?.rows.findIndex((r) => r.id === activeRow?.id) ?? 0;
  const currentDefaultPresetId = project.defaults.presetId;
  const currentRowTitle = activeRow?.texts?.title?.trim() || '';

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
      activeRow ? detectRowLayoutChoiceId(activeRow, currentTab, mergedCustomGridPresets) : null,
    [activeRow, currentTab, mergedCustomGridPresets]
  );

  const currentRatio: CanvasRatio = useMemo(
    () =>
      activeRow
        ? getRowEffectiveRatio(activeRow, currentTab, project.defaults)
        : project.defaults?.canvasRatio || '9:16',
    [activeRow, currentTab, project.defaults]
  );

  const currentLayoutName = getLayoutChoiceDisplayName(currentLayoutChoiceId, allLayoutChoices);

  const previewSpecById = useMemo(() => {
    const map = new Map<string, PresetPreviewSpec>();
    for (const p of presets) {
      map.set(p.id, resolvePresetPreviewSpec(p, allLayoutChoices));
    }
    return map;
  }, [presets, allLayoutChoices]);

  type CustomRatioBucketKey = CanvasRatio | 'any';
  const CUSTOM_RATIO_BUCKETS: Array<{ key: CustomRatioBucketKey; label: string; shortLabel: string }> = [
    { key: '9:16', label: '9:16 竖屏', shortLabel: '9:16' },
    { key: '1:1', label: '1:1 方形', shortLabel: '1:1' },
    { key: '4:5', label: '4:5 信息流', shortLabel: '4:5' },
    { key: '16:9', label: '16:9 横屏', shortLabel: '16:9' },
    { key: 'any', label: '通用 / 未设画幅', shortLabel: '通用' },
  ];

  const getCustomPresetRatioBucket = (preset: Preset): CustomRatioBucketKey => {
    if (preset.layoutSnapshot?.canvasRatio) return preset.layoutSnapshot.canvasRatio;
    const spec = previewSpecById.get(preset.id);
    if (spec && spec.binding.mode !== 'any') return spec.canvasRatio;
    return 'any';
  };

  const aiCustomPresetsCount = useMemo(
    () => customPresets.filter((p) => getPresetCategory(p) === 'AI预设').length,
    [customPresets]
  );

  // 自动识别用户/专题创建的独立自定义分组文件夹（支持同一套预设同时归属多个文件夹，官方预设也可加入）
  const GENERIC_CUSTOM_CATS = GENERIC_CUSTOM_TOPIC_CATS;
  const customTopicFolders = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of savedTopicFolders) {
      const name = f.trim();
      if (isCustomTopicFolderName(name)) {
        map.set(name, 0);
      }
    }
    for (const p of presets) {
      const folders = getPresetTopicFolders(p, builtinFolderMap);
      for (const f of folders) {
        map.set(f, (map.get(f) || 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => {
      // 节日/带 emoji 的专题组优先置顶，其次按条数降序
      const aHot = a[0].includes('圣诞') ? 1 : 0;
      const bHot = b[0].includes('圣诞') ? 1 : 0;
      if (aHot !== bHot) return bHot - aHot;
      return b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN');
    });
  }, [presets, savedTopicFolders, builtinFolderMap]);

  const customTopicSet = useMemo(() => new Set(customTopicFolders.map(([k]) => k)), [customTopicFolders]);

  const customRatioCounts = useMemo(() => {
    const counts = new Map<CustomRatioBucketKey, number>();
    for (const p of customPresets) {
      const cat = getPresetCategory(p).trim();
      if (cat === 'AI预设' || customTopicSet.has(cat)) continue;
      const k = getCustomPresetRatioBucket(p);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return counts;
  }, [customPresets, previewSpecById, customTopicSet]);

  const filteredPresets = useMemo(() => {
    return presets.filter((p) => {
      const isCustom = !isBuiltinPreset(p);
      const isFeatured = FEATURED_IDS.includes(p.id);
      const pCat = getPresetCategory(p);
      const pGroup = getPresetStyleGroup(p);
      const spec = previewSpecById.get(p.id);

      if (categoryFilter === 'favorites' && !favoriteSet.has(p.id)) return false;
      if (categoryFilter === 'kind:full' && !presetHasCanvas(p)) return false;
      if (categoryFilter === 'kind:layers' && presetHasCanvas(p)) return false;
      if (categoryFilter === 'featured' && !isFeatured) return false;
      if (categoryFilter === 'custom' && !isCustom) return false;
      if (categoryFilter === 'system' && isCustom) return false;
      if (categoryFilter.startsWith('customRatio:')) {
        const targetBucket = categoryFilter.slice('customRatio:'.length) as CustomRatioBucketKey;
        if (
          !isCustom ||
          pCat === 'AI预设' ||
          customTopicSet.has(pCat.trim()) ||
          getCustomPresetRatioBucket(p) !== targetBucket
        ) {
          return false;
        }
      } else if (categoryFilter.startsWith('style:')) {
        const targetGroup = categoryFilter.slice('style:'.length);
        if (isCustom || pGroup !== targetGroup) return false;
      } else if (categoryFilter.startsWith('preset:')) {
        if (p.id !== categoryFilter.slice('preset:'.length)) return false;
      } else if (
        categoryFilter !== 'all' &&
        categoryFilter !== 'favorites' &&
        categoryFilter !== 'featured' &&
        categoryFilter !== 'custom' &&
        categoryFilter !== 'system'
      ) {
        if (customTopicSet.has(categoryFilter)) {
          if (!isPresetInTopicFolder(p, categoryFilter, builtinFolderMap)) return false;
        } else if (!isCustom || pCat !== categoryFilter) {
          return false;
        }
      }

      if (layoutFilter !== 'all') {
        if (layoutFilter === 'current') {
          if (!spec || spec.canvasRatio !== currentRatio) return false;
        } else if (layoutFilter.startsWith('ratio:')) {
          const targetRatio = layoutFilter.slice('ratio:'.length) as CanvasRatio;
          if (!spec || spec.canvasRatio !== targetRatio) return false;
        }
      }

      if (shapeFilter !== 'all') {
        if (shapeFilter === 'layers') {
          if (presetHasCanvas(p)) return false;
        } else {
          if (!presetHasCanvas(p)) return false;
          const lay = p.layoutSnapshot?.layout || spec?.layout;
          if (lay !== shapeFilter) return false;
        }
      }

      if (filterQuery && !matchesPresetFilter(p, filterQuery)) {
        return false;
      }

      return true;
    });
  }, [
    presets,
    categoryFilter,
    layoutFilter,
    shapeFilter,
    filterQuery,
    customTopicSet,
    favoriteSet,
    builtinFolderMap,
    previewSpecById,
    currentRatio,
  ]);

  const sortedPresets = useMemo(() => {
    const list = [...filteredPresets];
    if (sortBy === 'category') {
      list.sort((a, b) => getPresetCategory(a).localeCompare(getPresetCategory(b), 'zh-CN'));
    } else if (sortBy === 'layout') {
      list.sort((a, b) =>
        (previewSpecById.get(a.id)?.binding.shortLabel || '').localeCompare(
          previewSpecById.get(b.id)?.binding.shortLabel || '',
          'zh-CN'
        )
      );
    } else if (sortBy === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    } else {
      list.sort((a, b) => {
        const aCustom = !isBuiltinPreset(a);
        const bCustom = !isBuiltinPreset(b);
        if (aCustom && !bCustom) return -1;
        if (!aCustom && bCustom) return 1;
        if (!aCustom && !bCustom) return 0; // 官方预设保持策划顺序
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
    }
    return list;
  }, [filteredPresets, sortBy, previewSpecById]);

  const combinedTextStyles = useMemo<TextStyleTemplate[]>(
    () => [...textStyles, ...BUILTIN_TEXT_STYLES],
    [textStyles]
  );

  const styleCountsByGroup = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of BUILTIN_TEXT_STYLES) {
      if (s.styleGroup) counts[s.styleGroup] = (counts[s.styleGroup] || 0) + 1;
    }
    return counts;
  }, []);

  const allTextStyles = useMemo<TextStyleTemplate[]>(() => {
    const q = filterQuery.trim().toLowerCase();
    return combinedTextStyles.filter((s) => {
      if (styleGroupFilter === 'custom' && s.isBuiltin) return false;
      if (styleGroupFilter.startsWith('style:')) {
        const target = styleGroupFilter.slice('style:'.length);
        if (!s.isBuiltin || s.styleGroup !== target) return false;
      }
      if (q) {
        const sgMeta = getPresetStyleGroupMeta(s.styleGroup);
        const hay = `${s.name} ${s.tags?.join(' ') || ''} ${sgMeta?.label || ''} ${sgMeta?.shortLabel || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [combinedTextStyles, styleGroupFilter, filterQuery]);

  if (!dialogs.presetGallery) return null;

  const handleClose = () => {
    closeDialog('presetGallery');
    if (onClose) onClose();
  };

  const handleOpenCloneModal = (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    setQuickEditorState({ mode: 'clone', preset });
  };

  const handleOpenEditModal = (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    setQuickEditorState({ mode: 'edit', preset });
  };

  const handleOpenBindingModal = (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBuiltinPreset(preset)) {
      setQuickEditorState({ mode: 'clone', preset });
      return;
    }
    setBindingModalState({ mode: 'editBinding', preset });
  };

  const handleConfirmBindingModal = async (payload: PresetBindingSavePayload) => {
    if (!bindingModalState) return;
    if (bindingModalState.mode === 'saveNew') {
      const activePresetId = activeRow?.presetId || currentDefaultPresetId || presets[0]?.id;
      const basePreset = presets.find((p) => p.id === activePresetId) || presets[0];
      const currentLayers = getRowLayers(activeRow, basePreset?.layers);
      try {
        const newId = `preset-${nanoid(6)}`;
        const savedCategory = (payload.category || '').trim() || '未分类';
        const newPreset: Preset = {
          id: newId,
          name: (payload.name || '').trim() || '新模板',
          category: savedCategory,
          layers: structuredClone(currentLayers),
          ...(activeRow
            ? { layoutSnapshot: captureRowLayoutSnapshot(activeRow, currentTab, project.defaults) }
            : {}),
          updatedAt: new Date().toISOString(),
          ...(payload.boundLayoutIds ? { boundLayoutIds: payload.boundLayoutIds } : {}),
          ...(payload.boundRatios ? { boundRatios: payload.boundRatios } : {}),
          ...(payload.layoutBindingMode ? { layoutBindingMode: payload.layoutBindingMode } : {}),
        };
        await saveCurrentPreset(newPreset);
        await reloadPresets();
        if (activeRow) {
          updateRow(activeRow.id, { presetId: newId, customLayers: undefined });
        }
        setCategoryFilter(savedCategory !== '未分类' ? savedCategory : 'custom');
        flashToast(`已保存并绑定新模板「${newPreset.name}」`);
      } catch (err: any) {
        alert(`另存为新模板失败: ${err?.message || '未知错误'}`);
      }
      return;
    }

    if (bindingModalState.mode === 'editBinding' && bindingModalState.preset) {
      const target = bindingModalState.preset;
      try {
        const updated: Preset = {
          ...target,
          boundLayoutIds: payload.boundLayoutIds,
          boundRatios: payload.boundRatios,
          layoutBindingMode: payload.layoutBindingMode,
          updatedAt: new Date().toISOString(),
        };
        await savePreset(target.id, updated);
        await reloadPresets();
        flashToast(`已更新「${target.name}」的适用排版绑定`);
      } catch (err: any) {
        alert(`保存适用排版失败: ${err?.message || '未知错误'}`);
      }
    }
  };

  const handleSaveQuickEditor = async (
    savedPreset: Preset,
    opts?: { openInMainCanvas?: boolean }
  ) => {
    try {
      if (quickEditorState?.mode === 'edit' && quickEditorState.preset && !isBuiltinPreset(quickEditorState.preset)) {
        await savePreset(savedPreset.id, savedPreset);
        await reloadPresets();
        flashToast(`已更新模板「${savedPreset.name}」`);
      } else {
        await saveCurrentPreset(savedPreset);
        await reloadPresets();
        const cat = getPresetCategory(savedPreset);
        setCategoryFilter(cat !== '未分类' ? cat : 'custom');
        flashToast(`已创建模板「${savedPreset.name}」`);
      }

      if (opts?.openInMainCanvas && activeRow) {
        const patch: Partial<typeof activeRow> = {
          presetId: savedPreset.id,
          customLayers: undefined,
        };
        const synced = buildLayoutPatchFromPreset(
          savedPreset,
          activeRow,
          currentTab,
          project.defaults,
          mergedCustomGridPresets
        );
        if (synced) Object.assign(patch, synced.patch);
        updateRow(activeRow.id, patch);
        handleClose();
      }
    } catch (err: any) {
      alert(`保存模板失败: ${err?.message || '未知错误'}`);
      throw err;
    }
  };

  const handleExportAllPresets = () => {
    const customList = presets.filter((p) => !isBuiltinPreset(p));
    const targetList = customList.length > 0 ? customList : presets;
    const stamp = new Date().toISOString().slice(0, 10);
    const fileData = buildTemplateFile(targetList, textStyles);
    const blob = new Blob([JSON.stringify(fileData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `split-studio-全部模板备份-${stamp}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportSinglePreset = (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    const fileData = buildTemplateFile([preset], []);
    const blob = new Blob([JSON.stringify(fileData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${preset.name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const r = await importTemplates(json);
      await reloadPresets();
      alert(`成功导入 ${r.presets} 套预设、${r.textStyles} 个文字样式！${r.skipped ? `（跳过 ${r.skipped} 个无效项）` : ''}`);
    } catch (err: any) {
      alert(`导入模板失败: ${err?.message || '文件格式不正确'}`);
    }
  };

  const handleChangePresetCategory = async (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBuiltinPreset(preset)) return;
    const currentCat = getPresetCategory(preset);
    const newCat = await showPrompt({
      title: '修改模板分组/作者归类',
      message: `为模板「${preset.name}」指定归类分组（现有分类：${userCategories.join(', ') || '暂无'}）：`,
      defaultValue: currentCat === '未分类' ? '' : currentCat,
      placeholder: '请输入归类名称（留空则归入未分类）...',
      confirmText: '保存归类',
      allowEmpty: true,
    });
    if (newCat === null) return;
    try {
      await savePreset(preset.id, { ...preset, category: newCat.trim() || '未分类' });
      await reloadPresets();
    } catch (err: any) {
      alert(`修改分类失败: ${err?.message || '未知错误'}`);
    }
  };

  const showOrganizeFeedback = (msg: string) => {
    setOrganizeTip(msg);
    setTimeout(() => setOrganizeTip(''), 3200);
  };

  const handleCreateTopicFolder = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const name = await showPrompt({
      title: '新建自定义专题分组文件夹',
      message: '输入专题文件夹名称（例如：🔥 爆款主力、🖤 纯黑对播、🎄 圣诞精选、小夏专用）：',
      defaultValue: '',
      placeholder: '请输入专题文件夹名称...',
      confirmText: '创建文件夹',
    });
    const trimmed = (name || '').trim();
    if (!trimmed) return;
    if (GENERIC_CUSTOM_CATS.has(trimmed)) {
      alert(`「${trimmed}」为系统保留分类名，请换一个专题名称。`);
      return;
    }
    const next = Array.from(new Set([...savedTopicFolders, trimmed]));
    setSavedTopicFolders(next);
    persistSavedTopicFolders(next);
    setTreeOpen((prev) => ({ ...prev, custom: true }));
    setCategoryFilter(trimmed);
    showOrganizeFeedback(`已新建文件夹「${trimmed}」：可直接拖拽右侧预设卡片到这里，或空白处拉框框选后批量加入`);
  };

  const handleRenameTopicFolder = async (oldName: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextNameRaw = await showPrompt({
      title: '重命名专题分组文件夹',
      message: `将专题文件夹「${oldName}」重命名为（该文件夹下所有预设会自动同步归类）：`,
      defaultValue: oldName,
      placeholder: '请输入新的专题名称...',
      confirmText: '确认重命名',
    });
    const nextName = (nextNameRaw || '').trim();
    if (!nextName || nextName === oldName) return;
    if (GENERIC_CUSTOM_CATS.has(nextName)) {
      alert(`「${nextName}」为系统保留分类名，请换一个专题名称。`);
      return;
    }
    setOrganizeBusy(true);
    try {
      const updatedCustom: Preset[] = [];
      for (const p of customPresets) {
        const res = renameTopicFolderOnPreset(p, oldName, nextName);
        if (res.changed) updatedCustom.push(res.preset);
      }
      if (updatedCustom.length > 0) {
        await Promise.all(updatedCustom.map((p) => savePreset(p.id, p)));
      }
      let builtinRenamed = 0;
      const nextBuiltinMap: Record<string, string[]> = {};
      for (const [pid, list] of Object.entries(builtinFolderMap)) {
        if (list.includes(oldName)) {
          builtinRenamed++;
          nextBuiltinMap[pid] = Array.from(new Set(list.map((f) => (f === oldName ? nextName : f))));
        } else {
          nextBuiltinMap[pid] = list;
        }
      }
      if (builtinRenamed > 0) {
        setBuiltinFolderMap(nextBuiltinMap);
        saveBuiltinPresetFolderMap(nextBuiltinMap);
      }
      const nextSaved = Array.from(
        new Set([...savedTopicFolders.filter((f) => f !== oldName), nextName])
      );
      setSavedTopicFolders(nextSaved);
      persistSavedTopicFolders(nextSaved);
      if (categoryFilter === oldName) setCategoryFilter(nextName);
      if (updatedCustom.length > 0) await reloadPresets();
      showOrganizeFeedback(
        `已将「${oldName}」重命名为「${nextName}」（同步 ${updatedCustom.length + builtinRenamed} 套预设）`
      );
    } catch (err: any) {
      alert(`重命名失败: ${err?.message || err}`);
    } finally {
      setOrganizeBusy(false);
    }
  };

  const handleDeleteTopicFolder = async (folderName: string, cnt: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const msg =
      cnt > 0
        ? `确定解散专题文件夹「${folderName}」吗？\n里面的 ${cnt} 套预设不会被删除，也不影响它们在其它文件夹中的归属。`
        : `确定删除空专题文件夹「${folderName}」吗？`;
    if (!confirm(msg)) return;
    setOrganizeBusy(true);
    try {
      const toUpdate: Preset[] = [];
      for (const p of customPresets) {
        const res = removePresetFromTopicFolder(p, folderName);
        if (res.changed) toUpdate.push(res.preset);
      }
      if (toUpdate.length > 0) {
        await Promise.all(toUpdate.map((p) => savePreset(p.id, p)));
        await reloadPresets();
      }
      let builtinChanged = false;
      const nextBuiltinMap: Record<string, string[]> = {};
      for (const [pid, list] of Object.entries(builtinFolderMap)) {
        const filtered = list.filter((f) => f !== folderName);
        if (filtered.length !== list.length) builtinChanged = true;
        if (filtered.length > 0) nextBuiltinMap[pid] = filtered;
      }
      if (builtinChanged) {
        setBuiltinFolderMap(nextBuiltinMap);
        saveBuiltinPresetFolderMap(nextBuiltinMap);
      }
      const nextSaved = savedTopicFolders.filter((f) => f !== folderName);
      setSavedTopicFolders(nextSaved);
      persistSavedTopicFolders(nextSaved);
      if (categoryFilter === folderName) setCategoryFilter('custom');
      showOrganizeFeedback(`已解散专题文件夹「${folderName}」`);
    } catch (err: any) {
      alert(`解散失败: ${err?.message || err}`);
    } finally {
      setOrganizeBusy(false);
    }
  };

  const toggleOrganizeSelect = (presetId: string, e?: React.MouseEvent) => {
    if (e?.shiftKey && lastSelectedPresetId) {
      const visibleIds = sortedPresets.map((p) => p.id);
      const a = visibleIds.indexOf(lastSelectedPresetId);
      const b = visibleIds.indexOf(presetId);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        const range = visibleIds.slice(lo, hi + 1);
        setOrganizeSelectedIds((prev) => Array.from(new Set([...prev, ...range])));
        setLastSelectedPresetId(presetId);
        return;
      }
    }
    setOrganizeSelectedIds((prev) =>
      prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [...prev, presetId]
    );
    setLastSelectedPresetId(presetId);
  };

  /** 将一批预设（含自定义与官方预设）「加入」目标专题文件夹：允许同一预设重复归属多个文件夹，同一文件夹内自动去重 */
  const handleAddPresetsToFolder = async (
    ids: string[],
    targetFolder: string,
    opts?: { clearSelection?: boolean }
  ) => {
    const cleanIds = Array.from(new Set(ids)).filter(Boolean);
    const trimmedFolder = targetFolder.trim();
    if (cleanIds.length === 0 || !isCustomTopicFolderName(trimmedFolder)) return;
    setOrganizeBusy(true);
    try {
      const presetMap = new Map(presets.map((p) => [p.id, p]));
      const customToSave: Preset[] = [];
      let addedCount = 0;
      let duplicateCount = 0;
      let builtinMutated = false;
      const nextBuiltinMap: Record<string, string[]> = { ...builtinFolderMap };

      for (const id of cleanIds) {
        const p = presetMap.get(id);
        if (!p) continue;
        if (isBuiltinPreset(p)) {
          const cur = nextBuiltinMap[id] || [];
          if (cur.includes(trimmedFolder)) {
            duplicateCount++;
          } else {
            nextBuiltinMap[id] = [...cur, trimmedFolder];
            builtinMutated = true;
            addedCount++;
          }
        } else {
          const res = addPresetToTopicFolder(p, trimmedFolder);
          if (res.changed) {
            customToSave.push(res.preset);
            addedCount++;
          } else {
            duplicateCount++;
          }
        }
      }

      if (customToSave.length > 0) {
        await Promise.all(customToSave.map((p) => savePreset(p.id, p)));
      }
      if (builtinMutated) {
        setBuiltinFolderMap(nextBuiltinMap);
        saveBuiltinPresetFolderMap(nextBuiltinMap);
      }
      const nextSaved = Array.from(new Set([...savedTopicFolders, trimmedFolder]));
      if (nextSaved.length !== savedTopicFolders.length) {
        setSavedTopicFolders(nextSaved);
        persistSavedTopicFolders(nextSaved);
      }
      if (customToSave.length > 0) {
        await reloadPresets();
      }
      if (opts?.clearSelection !== false) {
        setOrganizeSelectedIds([]);
      }
      if (addedCount > 0) {
        const dupTip = duplicateCount > 0 ? `（另有 ${duplicateCount} 套已在该文件夹，自动去重）` : '';
        showOrganizeFeedback(`已将 ${addedCount} 套预设加入「${trimmedFolder}」${dupTip}`);
      } else if (duplicateCount > 0) {
        showOrganizeFeedback(`所选 ${duplicateCount} 套预设已在「${trimmedFolder}」中（同一文件夹不重复）`);
      }
    } catch (err: any) {
      alert(`加入文件夹失败: ${err?.message || err}`);
    } finally {
      setOrganizeBusy(false);
    }
  };

  /** 将一批预设仅从指定专题文件夹移出（保留预设本体及在其它文件夹里的归属） */
  const handleRemovePresetsFromFolder = async (
    ids: string[],
    folderName: string,
    opts?: { clearSelection?: boolean }
  ) => {
    const cleanIds = Array.from(new Set(ids)).filter(Boolean);
    const trimmedFolder = folderName.trim();
    if (cleanIds.length === 0 || !trimmedFolder) return;
    setOrganizeBusy(true);
    try {
      const presetMap = new Map(presets.map((p) => [p.id, p]));
      const customToSave: Preset[] = [];
      let removedCount = 0;
      let builtinMutated = false;
      const nextBuiltinMap: Record<string, string[]> = { ...builtinFolderMap };

      for (const id of cleanIds) {
        const p = presetMap.get(id);
        if (!p) continue;
        if (isBuiltinPreset(p)) {
          const cur = nextBuiltinMap[id] || [];
          if (cur.includes(trimmedFolder)) {
            const next = cur.filter((f) => f !== trimmedFolder);
            if (next.length > 0) nextBuiltinMap[id] = next;
            else delete nextBuiltinMap[id];
            builtinMutated = true;
            removedCount++;
          }
        } else {
          const res = removePresetFromTopicFolder(p, trimmedFolder);
          if (res.changed) {
            customToSave.push(res.preset);
            removedCount++;
          }
        }
      }

      if (customToSave.length > 0) {
        await Promise.all(customToSave.map((p) => savePreset(p.id, p)));
      }
      if (builtinMutated) {
        setBuiltinFolderMap(nextBuiltinMap);
        saveBuiltinPresetFolderMap(nextBuiltinMap);
      }
      if (customToSave.length > 0) {
        await reloadPresets();
      }
      if (opts?.clearSelection !== false) {
        setOrganizeSelectedIds([]);
      }
      if (removedCount > 0) {
        showOrganizeFeedback(`已将 ${removedCount} 套预设从「${trimmedFolder}」移出（预设本体与其它分组保留）`);
      }
    } catch (err: any) {
      alert(`移出文件夹失败: ${err?.message || err}`);
    } finally {
      setOrganizeBusy(false);
    }
  };

  const handleTogglePresetInFolder = async (preset: Preset, folderName: string) => {
    if (isPresetInTopicFolder(preset, folderName, builtinFolderMap)) {
      await handleRemovePresetsFromFolder([preset.id], folderName, { clearSelection: false });
    } else {
      await handleAddPresetsToFolder([preset.id], folderName, { clearSelection: false });
    }
  };

  const handleBatchMoveToFolder = async (targetFolder: string) => {
    if (organizeSelectedIds.length === 0) return;
    if (targetFolder === '未分类') {
      if (customTopicSet.has(categoryFilter)) {
        await handleRemovePresetsFromFolder(organizeSelectedIds, categoryFilter);
      } else {
        // 清空所选预设的全部自定义专题文件夹归属
        setOrganizeBusy(true);
        try {
          const targets = presets.filter((p) => organizeSelectedIds.includes(p.id));
          const customUpdates: Preset[] = [];
          const nextBuiltinMap: Record<string, string[]> = { ...builtinFolderMap };
          let builtinMutated = false;
          for (const p of targets) {
            if (isBuiltinPreset(p)) {
              if (nextBuiltinMap[p.id]) {
                delete nextBuiltinMap[p.id];
                builtinMutated = true;
              }
            } else {
              const curCat = getPresetCategory(p).trim();
              customUpdates.push({
                ...p,
                category: customTopicSet.has(curCat) ? '未分类' : p.category,
                folders: undefined,
              });
            }
          }
          if (customUpdates.length > 0) {
            await Promise.all(customUpdates.map((p) => savePreset(p.id, p)));
            await reloadPresets();
          }
          if (builtinMutated) {
            setBuiltinFolderMap(nextBuiltinMap);
            saveBuiltinPresetFolderMap(nextBuiltinMap);
          }
          setOrganizeSelectedIds([]);
          showOrganizeFeedback(`已将 ${targets.length} 套预设移出全部自定义专题文件夹`);
        } catch (err: any) {
          alert(`移出失败: ${err?.message || err}`);
        } finally {
          setOrganizeBusy(false);
        }
      }
      return;
    }
    await handleAddPresetsToFolder(organizeSelectedIds, targetFolder);
  };

  const handleBatchCreateAndMove = async (explicitIds?: string[]) => {
    const ids = explicitIds && explicitIds.length > 0 ? explicitIds : organizeSelectedIds;
    if (ids.length === 0) return;
    const name = await showPrompt({
      title: '新建专题文件夹并加入',
      message: `为已选的 ${ids.length} 套预设创建新专题文件夹（不会移出它们原所在的其它文件夹）：`,
      defaultValue: '',
      placeholder: '例如：🔥 爆款主力、🖤 纯黑对播、自定义布局...',
      confirmText: '新建并加入',
    });
    const trimmed = (name || '').trim();
    if (!trimmed) return;
    if (GENERIC_CUSTOM_CATS.has(trimmed)) {
      alert(`「${trimmed}」为系统保留分类名，请换一个专题名称。`);
      return;
    }
    await handleAddPresetsToFolder(ids, trimmed);
    setTreeOpen((prev) => ({ ...prev, custom: true }));
    setCategoryFilter(trimmed);
  };

  /** 从拖拽事件中解析被拖动的预设 ID 列表（支持单卡拖拽与框选多卡批量拖拽） */
  const readDraggedPresetIds = (e: React.DragEvent): string[] => {
    if (draggingPresetIds.length > 0) return draggingPresetIds;
    try {
      const raw = e.dataTransfer.getData('application/x-split-studio-presets') || e.dataTransfer.getData('text/plain');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string');
      }
    } catch {}
    return [];
  };

  const handleDropToFolder = async (folderName: string, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const ids = readDraggedPresetIds(e);
    setDragOverTarget(null);
    setDraggingPresetIds([]);
    if (ids.length === 0) return;
    await handleAddPresetsToFolder(ids, folderName, { clearSelection: false });
  };

  const handleDropToFavorites = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const ids = readDraggedPresetIds(e);
    setDragOverTarget(null);
    setDraggingPresetIds([]);
    if (ids.length === 0) return;
    setFavoriteIds((prev) => {
      const added = ids.filter((id) => !prev.includes(id));
      const next = [...added, ...prev];
      saveFavoritePresetIds(next);
      showOrganizeFeedback(
        added.length > 0
          ? `已将 ${added.length} 套预设加入「常用收藏」`
          : `所选预设已在「常用收藏」中`
      );
      return next;
    });
  };

  const handleDropToNewFolder = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const ids = readDraggedPresetIds(e);
    setDragOverTarget(null);
    setDraggingPresetIds([]);
    if (ids.length === 0) return;
    await handleBatchCreateAndMove(ids);
  };

  // 鼠标空白处（或按住 Alt 任意处）拖拽框选多张预设卡片
  const handleGridMarqueeMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || galleryTab !== 'presets') return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('button, input, select, textarea, a, [data-folder-popover]')) return;
    // 未按 Alt 时，点击卡片本体留给点击/HTML5拖拽进文件夹；点击空白间隙或按住 Alt 则启动蓝框框选
    const insideCard = Boolean(target.closest('[data-gallery-preset-id]'));
    if (insideCard && !e.altKey) return;
    e.preventDefault();
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    setFolderPickerPresetId(null);
    marqueeStateRef.current = {
      active: false,
      startX: e.clientX,
      startY: e.clientY,
      baseSelected: additive ? [...organizeSelectedIds] : [],
      additive,
    };
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const st = marqueeStateRef.current;
      if (!st) return;
      const dx = Math.abs(e.clientX - st.startX);
      const dy = Math.abs(e.clientY - st.startY);
      if (!st.active && dx < 6 && dy < 6) return;
      st.active = true;
      const box = {
        startX: st.startX,
        startY: st.startY,
        curX: e.clientX,
        curY: e.clientY,
      };
      setMarqueeBox(box);
      const container = gridScrollRef.current;
      if (!container) return;
      const minX = Math.min(box.startX, box.curX);
      const maxX = Math.max(box.startX, box.curX);
      const minY = Math.min(box.startY, box.curY);
      const maxY = Math.max(box.startY, box.curY);
      const hitIds: string[] = [];
      const cards = container.querySelectorAll<HTMLElement>('[data-gallery-preset-id]');
      cards.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.right >= minX && rect.left <= maxX && rect.bottom >= minY && rect.top <= maxY) {
          const pid = el.getAttribute('data-gallery-preset-id');
          if (pid) hitIds.push(pid);
        }
      });
      setOrganizeSelectedIds(Array.from(new Set([...st.baseSelected, ...hitIds])));
    };
    const onUp = () => {
      if (!marqueeStateRef.current) return;
      marqueeStateRef.current = null;
      setMarqueeBox(null);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  useEffect(() => {
    if (!folderPickerPresetId) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('[data-folder-popover]')) return;
      setFolderPickerPresetId(null);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [folderPickerPresetId]);

  const handleSaveCurrentCanvasAsPreset = async () => {
    const activePresetId = activeRow?.presetId || currentDefaultPresetId || presets[0]?.id;
    const basePreset = presets.find((p) => p.id === activePresetId) || presets[0];
    const currentLayers = getRowLayers(activeRow, basePreset?.layers);
    const defaultName = `${basePreset?.name || '新模板'} (我的)`;
    const name = await showPrompt({
      title: '另存当前画布为新模板',
      message: '自动将当前行的「画幅 + 排版布局 + 全部图层」整套保存为新模板：',
      defaultValue: defaultName,
      placeholder: '请输入模板名称...',
      confirmText: '保存模板',
    });
    if (!name || !name.trim()) return;
    try {
      const newId = `preset-${nanoid(6)}`;
      const snap = activeRow ? captureRowLayoutSnapshot(activeRow, currentTab, project.defaults) : undefined;
      const newPreset: Preset = {
        id: newId,
        name: name.trim(),
        category: snap?.canvasRatio || '自定义',
        layers: structuredClone(currentLayers),
        ...(snap ? { layoutSnapshot: snap } : {}),
        updatedAt: new Date().toISOString(),
      };
      await saveCurrentPreset(newPreset);
      await reloadPresets();
      if (activeRow) {
        updateRow(activeRow.id, { presetId: newId, customLayers: undefined });
      }
      setCategoryFilter(snap ? `customRatio:${snap.canvasRatio}` : 'custom');
      flashToast(`已保存整套模板「${newPreset.name}」`);
    } catch (err: any) {
      alert(`另存为新模板失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleRenamePreset = async (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    const newName = await showPrompt({
      title: '重命名自定义预设',
      defaultValue: preset.name,
      placeholder: '请输入预设新名称...',
      confirmText: '保存名称',
    });
    if (!newName || !newName.trim() || newName.trim() === preset.name) return;
    try {
      await savePreset(preset.id, { ...preset, name: newName.trim() });
      await reloadPresets();
    } catch (err: any) {
      alert(`重命名失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleDeletePreset = async (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBuiltinPreset(preset)) return;
    if (!confirm(`确认永久删除个人自定义预设「${preset.name}」？此操作无法撤销。`)) return;
    try {
      await deletePreset(preset.id);
      await reloadPresets();
    } catch (err: any) {
      alert(`删除预设失败: ${err?.message || '未知错误'}`);
    }
  };

  // 用当前任务画布（布局+图层）更新自定义模板，可选同步全部同模板任务
  const galleryDefaultPresetId = currentDefaultPresetId || presets[0]?.id || 'orange-default';
  const rowSourcePreset =
    presets.find((p) => p.id === (activeRow?.presetId || galleryDefaultPresetId)) || null;
  const rowModified = Boolean(
    activeRow && rowSourcePreset && isRowModifiedFromPreset(activeRow, rowSourcePreset, currentTab, project.defaults)
  );

  const executeUpdatePresetFromCanvas = async (preset: Preset, mode: PresetSaveMode) => {
    if (!activeRow || !currentTab) return;
    try {
      const plan = buildPresetUpdatePlan({
        preset,
        activeRow,
        tab: currentTab,
        defaults: project.defaults,
        currentLayers: getRowLayers(activeRow, preset.layers),
        mode,
        defaultPresetId: galleryDefaultPresetId,
        customGridPresets: mergedCustomGridPresets,
      });
      await saveCurrentPreset(plan.updatedPreset);
      for (const { rowId, patch } of plan.rowPatches) {
        updateRow(rowId, patch);
      }
      await reloadPresets();
      setUpdateScopeTarget(null);
      flashToast(
        mode === 'syncAll' && plan.otherCount > 0
          ? `已更新「${preset.name}」并同步 ${plan.otherCount + 1} 条任务`
          : `已更新模板「${preset.name}」`
      );
    } catch (err: any) {
      alert(`更新模板失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleUpdatePresetFromCanvas = (preset: Preset) => {
    if (!activeRow || !currentTab) return;
    if (isBuiltinPreset(preset)) {
      handleSaveCurrentCanvasAsPreset();
      return;
    }
    const others = findRowsUsingPreset(currentTab.rows, preset.id, galleryDefaultPresetId, activeRow.id);
    if (others.length > 0) {
      setUpdateScopeTarget(preset);
    } else {
      void executeUpdatePresetFromCanvas(preset, 'syncAll');
    }
  };

  // 若某任务行相对目标预设处于「主副视频互换」状态（如多格左右翻转 / 对播互换 / 上下分屏主在下方），自动把非分界线图层对称过去
  const maybeMirrorLayersForRow = (
    layers: Preset['layers'],
    effectiveRow: Row,
    preset: Preset
  ): { layers: Preset['layers']; mirrored: boolean } => {
    if (!isMirrorLayersOnSwapEnabled() || layers.length === 0) {
      return { layers, mirrored: false };
    }
    const spec = resolvePresetPreviewSpec(preset, allLayoutChoices);
    const axes = detectRowMirrorAxesRelativeToTemplate({
      row: effectiveRow,
      tab: currentTab,
      defaults: project.defaults,
      templateGridLayout: spec.gridLayout,
      allGridPresets: [...mergedCustomGridPresets, ...BUILTIN_GRID_PRESETS],
    });
    if (axes.length === 0) return { layers, mirrored: false };
    const ratio = getRowEffectiveRatio(effectiveRow, currentTab, project.defaults);
    const dims = getCanvasDimensions(ratio, effectiveRow.canvasWidth, effectiveRow.canvasHeight);
    return {
      layers: mirrorLayersForAxes(layers, axes, dims.width, dims.height),
      mirrored: true,
    };
  };

  // 只套位置尺寸：把模板的坐标 / 尺寸 / 排版设置套到任务现有图层上，颜色字体等风格保持不变（若任务主副互换则自动镜像）
  const buildGeometryPatch = (row: Row, preset: Preset): { patch: Partial<Row>; mirrored: boolean } | null => {
    const srcPreset =
      presets.find((p) => p.id === (row.presetId || currentDefaultPresetId)) || presets[0];
    const current = getRowLayers(row, srcPreset?.layers);
    const { layers, matched } = applyTemplateGeometry(current, preset.layers || []);
    if (matched === 0) return null;
    const adapted = maybeMirrorLayersForRow(layers, row, preset);
    return { patch: { customLayers: adapted.layers }, mirrored: adapted.mirrored };
  };

  const applyGeometryToRows = (rows: Row[], preset: Preset): { count: number; mirroredCount: number } => {
    let count = 0;
    let mirroredCount = 0;
    rows.forEach((r) => {
      const res = buildGeometryPatch(r, preset);
      if (res) {
        updateRow(r.id, res.patch);
        count += 1;
        if (res.mirrored) mirroredCount += 1;
      }
    });
    return { count, mirroredCount };
  };

  const handleApplyToCurrent = (preset: Preset) => {
    if (!activeRow) return;
    if (applyMode === 'geometryOnly') {
      const { count, mirroredCount } = applyGeometryToRows([activeRow], preset);
      flashToast(
        count > 0
          ? `已套用「${preset.name}」的位置尺寸（风格保持不变${mirroredCount > 0 ? ' · 已按主副互换自动对称' : ''}）`
          : '没有可对应的图层'
      );
      return;
    }
    if (
      applyMode !== 'layoutOnly' &&
      rowModified &&
      (activeRow.presetId || currentDefaultPresetId) !== preset.id &&
      !confirm('当前任务相对预设有未保存的修改，应用新预设会丢弃这些修改（可 Ctrl+Z 撤销）。\n\n确定应用吗？')
    ) {
      return;
    }
    const patch: Partial<typeof activeRow> =
      applyMode === 'layoutOnly'
        ? {}
        : {
            presetId: preset.id,
            customLayers: undefined,
          };
    let syncedLabel = '';
    if (applyMode !== 'layersOnly') {
      const synced = buildLayoutPatchFromPreset(
        preset,
        activeRow,
        currentTab,
        project.defaults,
        mergedCustomGridPresets
      );
      if (synced) {
        Object.assign(patch, synced.patch);
        syncedLabel = synced.targetLabel;
      } else if (applyMode === 'layoutOnly') {
        flashToast(`「${preset.name}」未包含布局信息（仅含图层）`);
        return;
      }
    }
    let mirrored = false;
    if (applyMode !== 'layoutOnly') {
      const effRow: Row = { ...activeRow, ...patch };
      const adapted = maybeMirrorLayersForRow(structuredClone(preset.layers || []), effRow, preset);
      if (adapted.mirrored) {
        patch.customLayers = adapted.layers;
        mirrored = true;
      }
      const prevPid = activeRow.presetId || currentDefaultPresetId || presets[0]?.id;
      const prevPreset = presets.find((p) => p.id === prevPid) || presets[0];
      const baseNextLayers = Array.isArray(patch.customLayers)
        ? patch.customLayers
        : preset.layers || [];
      const kept = preserveExistingPhonesOnPresetSwitch(activeRow, prevPreset?.layers, baseNextLayers);
      if (kept.preserved) {
        patch.customLayers = kept.layers;
      }
    }
    updateRow(activeRow.id, patch);
    setCopiedId(preset.id);
    const mirrorSuffix = mirrored ? ' · 已按主副互换自动对称' : '';
    if (applyMode === 'layoutOnly') {
      flashToast(`已仅套用「${preset.name}」布局（${syncedLabel}）`);
    } else if (applyMode === 'layersOnly') {
      flashToast(`已仅套用「${preset.name}」图层（保留当前布局${mirrorSuffix}）`);
    } else if (syncedLabel) {
      flashToast(`已整套应用「${preset.name}」（${syncedLabel}${mirrorSuffix}）`);
    } else if (mirrored) {
      flashToast(`已应用「${preset.name}」（已按主副互换自动对称）`);
    }
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleApplyToSelection = (preset: Preset) => {
    if (selectedRowIds.length === 0) {
      alert('请先勾选要批量应用的行！');
      return;
    }
    if (applyMode === 'geometryOnly') {
      const selectedSetG = new Set(selectedRowIds);
      const { count, mirroredCount } = applyGeometryToRows(
        currentTab.rows.filter((r) => selectedSetG.has(r.id)),
        preset
      );
      const mirrorTip = mirroredCount > 0 ? `，其中 ${mirroredCount} 条已按主副互换自动对称` : '';
      alert(`已把「${preset.name}」的位置尺寸套到 ${count} 条任务（各自风格保持不变${mirrorTip}）`);
      return;
    }
    let syncedCount = 0;
    let mirroredCount = 0;
    const selectedSet = new Set(selectedRowIds);
    currentTab.rows.forEach((r) => {
      if (!selectedSet.has(r.id)) return;
      const patch: Partial<typeof r> =
        applyMode === 'layoutOnly'
          ? {}
          : {
              presetId: preset.id,
              customLayers: undefined,
            };
      if (applyMode !== 'layersOnly') {
        const synced = buildLayoutPatchFromPreset(
          preset,
          r,
          currentTab,
          project.defaults,
          mergedCustomGridPresets
        );
        if (synced) {
          Object.assign(patch, synced.patch);
          syncedCount += 1;
        }
      }
      if (applyMode !== 'layoutOnly') {
        const effRow: Row = { ...r, ...patch };
        const adapted = maybeMirrorLayersForRow(structuredClone(preset.layers || []), effRow, preset);
        if (adapted.mirrored) {
          patch.customLayers = adapted.layers;
          mirroredCount += 1;
        }
        const prevPid = r.presetId || currentDefaultPresetId || presets[0]?.id;
        const prevPreset = presets.find((p) => p.id === prevPid) || presets[0];
        const baseNextLayers = Array.isArray(patch.customLayers)
          ? patch.customLayers
          : preset.layers || [];
        const kept = preserveExistingPhonesOnPresetSwitch(r, prevPreset?.layers, baseNextLayers);
        if (kept.preserved) {
          patch.customLayers = kept.layers;
        }
      }
      if (Object.keys(patch).length > 0) {
        updateRow(r.id, patch);
      }
    });
    if (applyMode === 'layoutOnly' && syncedCount === 0) {
      alert(`「${preset.name}」未包含布局信息，无法仅套用布局。`);
      return;
    }
    const modeLabel =
      applyMode === 'layersOnly'
        ? '（仅图层）'
        : applyMode === 'layoutOnly'
        ? `（仅布局 · ${syncedCount} 行）`
        : syncedCount > 0
        ? `（整套 · 含 ${syncedCount} 行布局）`
        : '';
    const mirrorNote = mirroredCount > 0 ? `（其中 ${mirroredCount} 行已按主副互换自动对称）` : '';
    alert(`已将「${preset.name}」应用到选中的 ${selectedRowIds.length} 行任务！${modeLabel}${mirrorNote}`);
  };

  const handleApplyToAll = (preset: Preset) => {
    if (applyMode === 'geometryOnly') {
      if (!confirm(`确认把「${preset.name}」的位置尺寸套到全部 ${currentTab.rows.length} 条任务？（各自风格保持不变）`)) return;
      const { count, mirroredCount } = applyGeometryToRows(currentTab.rows, preset);
      const mirrorTip = mirroredCount > 0 ? `（其中 ${mirroredCount} 条已按主副互换自动对称）` : '';
      alert(`已把「${preset.name}」的位置尺寸套到 ${count} 条任务${mirrorTip}`);
      return;
    }
    const modeText =
      applyMode === 'layersOnly' ? '（仅图层）' : applyMode === 'layoutOnly' ? '（仅布局）' : '（整套：布局+图层）';
    if (!confirm(`确认将预设「${preset.name}」${modeText}应用到当前批次的全部 ${currentTab.rows.length} 行任务？`)) return;
    let syncedCount = 0;
    let mirroredCount = 0;
    currentTab.rows.forEach((r) => {
      const patch: Partial<typeof r> =
        applyMode === 'layoutOnly'
          ? {}
          : {
              presetId: preset.id,
              customLayers: undefined,
            };
      if (applyMode !== 'layersOnly') {
        const synced = buildLayoutPatchFromPreset(
          preset,
          r,
          currentTab,
          project.defaults,
          mergedCustomGridPresets
        );
        if (synced) {
          Object.assign(patch, synced.patch);
          syncedCount += 1;
        }
      }
      if (applyMode !== 'layoutOnly') {
        const effRow: Row = { ...r, ...patch };
        const adapted = maybeMirrorLayersForRow(structuredClone(preset.layers || []), effRow, preset);
        if (adapted.mirrored) {
          patch.customLayers = adapted.layers;
          mirroredCount += 1;
        }
        const prevPid = r.presetId || currentDefaultPresetId || presets[0]?.id;
        const prevPreset = presets.find((p) => p.id === prevPid) || presets[0];
        const baseNextLayers = Array.isArray(patch.customLayers)
          ? patch.customLayers
          : preset.layers || [];
        const kept = preserveExistingPhonesOnPresetSwitch(r, prevPreset?.layers, baseNextLayers);
        if (kept.preserved) {
          patch.customLayers = kept.layers;
        }
      }
      if (Object.keys(patch).length > 0) {
        updateRow(r.id, patch);
      }
    });
    if (applyMode === 'layoutOnly' && syncedCount === 0) {
      alert(`「${preset.name}」未包含布局信息，无法仅套用布局。`);
      return;
    }
    const suffix = syncedCount > 0 ? `（含 ${syncedCount} 行布局）` : '';
    const mirrorNote = mirroredCount > 0 ? `（其中 ${mirroredCount} 行已按主副互换自动对称）` : '';
    alert(`已将「${preset.name}」${modeText}应用到全部 ${currentTab.rows.length} 行任务！${suffix}${mirrorNote}`);
  };

  const handleSetDefault = (preset: Preset) => {
    updateProjectDefaults({ presetId: preset.id });
    setStyleToast(`已将「${preset.name}」设为工程默认预设`);
    setTimeout(() => setStyleToast(''), 2000);
  };

  // 套用单层文字样式模板到当前任务的选中文字图层（或首个标题图层）
  const handleApplyTextStyleTemplate = (tpl: TextStyleTemplate) => {
    if (!activeRow) return;
    const basePresetId = activeRow.presetId || currentDefaultPresetId || presets[0]?.id;
    const basePreset = presets.find((p) => p.id === basePresetId) || presets[0];
    const currentLayers = getRowLayers(activeRow, basePreset?.layers);
    const targetIdx = (() => {
      if (selectedLayerId) {
        const idx = currentLayers.findIndex((l) => l.id === selectedLayerId && l.type === 'textCard');
        if (idx >= 0) return idx;
      }
      return currentLayers.findIndex((l) => l.type === 'textCard');
    })();

    if (targetIdx < 0) {
      alert('当前任务没有文字图层，请先在画布添加一个文字图层再套用外观样式。');
      return;
    }

    const updated = currentLayers.map((l, i) =>
      i === targetIdx && l.type === 'textCard' ? applyTextStyle(l, tpl.style) : l
    );
    updateRow(activeRow.id, { customLayers: updated });
    setCopiedId(tpl.id);
    setStyleToast(`已将样式「${tpl.name}」套用到当前任务 #${activeRowIdx + 1}`);
    setTimeout(() => {
      setCopiedId(null);
      setStyleToast('');
    }, 2000);
  };

  const handleSaveCurrentTextStyle = async () => {
    if (!activeRow) return;
    const basePresetId = activeRow.presetId || currentDefaultPresetId || presets[0]?.id;
    const basePreset = presets.find((p) => p.id === basePresetId) || presets[0];
    const currentLayers = getRowLayers(activeRow, basePreset?.layers);
    const target =
      currentLayers.find((l) => l.id === selectedLayerId && l.type === 'textCard') ||
      currentLayers.find((l) => l.type === 'textCard');
    if (!target || target.type !== 'textCard') {
      alert('当前任务没有可保存的文字图层。');
      return;
    }
    const name = await showPrompt({
      title: '保存当前文字图层为样式模板',
      message: '仅保存渐变、边框、阴影、字体等外观参数，不含文案、位置与时间。',
      defaultValue: target.name || '我的文字样式',
      placeholder: '请输入样式名称...',
      confirmText: '保存样式',
    });
    if (!name || !name.trim()) return;
    await saveTextStyle({
      id: `style-${nanoid(6)}`,
      name: name.trim(),
      style: extractTextStyle(target),
      updatedAt: new Date().toISOString(),
    });
    setStyleToast(`已保存文字样式「${name.trim()}」`);
    setTimeout(() => setStyleToast(''), 2000);
  };

  const maxStageW = gridCols === 3 ? 256 : gridCols === 5 ? 175 : 210;
  const phaseLabel =
    reviewTime <= 8 ? '开头封面期' : reviewTime < 10 ? '过渡留白' : '邀约卡片期';
  const phaseColor =
    reviewTime <= 8 ? '#38bdf8' : reviewTime < 10 ? '#94a3b8' : '#34d399';
  const effectiveStyleSample =
    sampleMode === 'currentRow' && currentRowTitle ? currentRowTitle : STANDARD_2_3_LINE_SAMPLE;

  const activeCategoryMeta = (() => {
    if (galleryTab === 'styles') {
      if (styleGroupFilter === 'all') {
        return { title: `全部文字样式 (${allTextStyles.length})`, desc: '点击卡片一键替换当前文字图层外观，不改位置与文案' };
      }
      if (styleGroupFilter === 'custom') {
        return { title: `我的自定义样式 (${allTextStyles.length})`, desc: '个人保存的外观样式模板' };
      }
      if (styleGroupFilter.startsWith('style:')) {
        const g = getPresetStyleGroupMeta(styleGroupFilter.slice('style:'.length) as PresetStyleGroupId);
        if (g) return { title: `${g.icon} ${g.label} (${allTextStyles.length})`, desc: g.description };
      }
      return { title: `文字样式 (${allTextStyles.length})`, desc: '' };
    }
    if (categoryFilter === 'all') {
      return { title: `全部 (${sortedPresets.length})`, desc: '上方是带画布的完整预设，下方是只含图层的图层模板' };
    }
    if (categoryFilter === 'kind:full') {
      return { title: `🧩 完整预设 (${sortedPresets.length})`, desc: '画布（画幅 + 排版）+ 图层整套打包，默认整套应用' };
    }
    if (categoryFilter === 'kind:layers') {
      return { title: `🎨 图层模板 (${sortedPresets.length})`, desc: '只含图层，应用时不会改变任务的画布' };
    }
    if (categoryFilter === 'favorites') {
      return { title: `❤️ 我的常用收藏 (${sortedPresets.length})`, desc: '点击卡片右上角爱心即可收藏或取消常用预设' };
    }
    if (categoryFilter === 'system') {
      return { title: `📦 官方预设库 (${sortedPresets.length})`, desc: '涵盖经典纯色与三明治、无框大字羽化、书卷衬线黑金、清透白卡轻磨砂与连体条 5 大实用系列' };
    }
    if (categoryFilter === 'custom') {
      return { title: `👤 我的自定义 (${sortedPresets.length})`, desc: '按画布尺寸自动分组集中展示' };
    }
    if (categoryFilter.startsWith('customRatio:')) {
      const rk = categoryFilter.slice('customRatio:'.length) as CustomRatioBucketKey;
      const b = CUSTOM_RATIO_BUCKETS.find((x) => x.key === rk);
      return {
        title: `📐 ${b?.label || rk} · 自定义 (${sortedPresets.length})`,
        desc: '按画布尺寸自动归类的个人专属模板',
      };
    }
    if (categoryFilter.startsWith('style:')) {
      const g = getPresetStyleGroupMeta(categoryFilter.slice('style:'.length) as PresetStyleGroupId);
      if (g) return { title: `${g.icon} ${g.label} (${sortedPresets.length})`, desc: g.description };
    }
    return { title: `🏷️ ${categoryFilter} (${sortedPresets.length})`, desc: '按人员/项目分组筛选的自定义预设' };
  })();

  const treeItemStyle = (active: boolean, indent = 0): React.CSSProperties => ({
    width: '100%',
    minHeight: 28,
    padding: `4px 8px 4px ${10 + indent}px`,
    borderRadius: 6,
    border: active ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid transparent',
    background: active ? 'rgba(56, 189, 248, 0.16)' : 'transparent',
    color: active ? '#e0f2fe' : '#cbd5e1',
    fontSize: indent > 0 ? 11.5 : 12,
    fontWeight: active ? 700 : indent > 0 ? 500 : 600,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    textAlign: 'left',
    boxSizing: 'border-box',
    transition: 'background 0.12s ease',
  });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(4, 6, 16, 0.84)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        style={{
          width: 1360,
          maxWidth: '96vw',
          height: '92vh',
          background: '#0f1224',
          border: '1px solid #262c50',
          borderRadius: 14,
          boxShadow: '0 26px 70px rgba(0, 0, 0, 0.88)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#e2e8f0',
        }}
      >
        {/* ══════════ 1. 顶部栏：画廊模式切换 + 搜索 + 导入导出（自适应换行，绝不重叠） ══════════ */}
        <div
          style={{
            minHeight: 52,
            background: '#151932',
            borderBottom: '1px solid #23294a',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            padding: '8px 18px',
            flexShrink: 0,
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <Sparkles size={16} color="#fbbf24" />
              <span style={{ fontSize: 14, fontWeight: 800, color: '#f8fafc' }}>
                预设与模板画廊
              </span>
            </div>

            {/* 整套预设 vs 文字样式模板 切换 */}
            <div
              style={{
                display: 'inline-flex',
                background: '#0b0e1e',
                border: '1px solid #252c4e',
                borderRadius: 7,
                padding: 2,
                gap: 2,
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setGalleryTab('presets')}
                style={{
                  height: 26,
                  padding: '0 10px',
                  borderRadius: 5,
                  border: 'none',
                  background: galleryTab === 'presets' ? '#2563eb' : 'transparent',
                  color: galleryTab === 'presets' ? '#ffffff' : '#94a3b8',
                  fontSize: 11.5,
                  fontWeight: galleryTab === 'presets' ? 700 : 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Layers size={12.5} />
                <span>整套预设 ({presets.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setGalleryTab('styles')}
                style={{
                  height: 26,
                  padding: '0 10px',
                  borderRadius: 5,
                  border: 'none',
                  background: galleryTab === 'styles' ? '#2563eb' : 'transparent',
                  color: galleryTab === 'styles' ? '#ffffff' : '#94a3b8',
                  fontSize: 11.5,
                  fontWeight: galleryTab === 'styles' ? 700 : 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Palette size={12.5} />
                <span>文字样式 ({textStyles.length + BUILTIN_TEXT_STYLES.length})</span>
              </button>
            </div>

            {styleToast && (
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: '#34d399',
                  background: 'rgba(16, 185, 129, 0.14)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  padding: '2px 8px',
                  borderRadius: 999,
                  whiteSpace: 'nowrap',
                }}
              >
                ✔ {styleToast}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, marginLeft: 'auto' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={handleImportFile}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{
                height: 27,
                padding: '0 8px',
                borderRadius: 6,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: '#cbd5e1',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="导入 .json 预设或文字样式备份"
            >
              <Upload size={12} />
              <span>导入</span>
            </button>

            <button
              type="button"
              onClick={handleExportAllPresets}
              style={{
                height: 27,
                padding: '0 8px',
                borderRadius: 6,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: '#cbd5e1',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="导出全部自定义模板为 .json 文件"
            >
              <Download size={12} />
              <span>导出</span>
            </button>

            {galleryTab === 'presets' && (
              <button
                type="button"
                onClick={() => setQuickEditorState({ mode: 'create' })}
                style={{
                  height: 27,
                  padding: '0 10px',
                  borderRadius: 6,
                  background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.28), rgba(14, 165, 233, 0.28))',
                  border: '1px solid rgba(52, 211, 153, 0.5)',
                  color: '#d1fae5',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
                title="直接在画廊里快速新建一套简洁布局模板（支持绑定适用排版与实时预览）"
              >
                <Plus size={12.5} />
                <span>新建模板</span>
              </button>
            )}

            <button
              type="button"
              onClick={galleryTab === 'presets' ? handleSaveCurrentCanvasAsPreset : handleSaveCurrentTextStyle}
              style={{
                height: 27,
                padding: '0 9px',
                borderRadius: 6,
                background: 'rgba(139, 92, 246, 0.22)',
                border: '1px solid rgba(167, 139, 250, 0.45)',
                color: '#e9d5ff',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title={
                galleryTab === 'presets'
                  ? '将当前画布图层另存为新模板，并自动绑定当前排版'
                  : '保存当前文字图层为样式模板'
              }
            >
              <BookmarkPlus size={12.5} />
              <span>{galleryTab === 'presets' ? '另存当前画布' : '存当前样式'}</span>
            </button>

            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="搜名称/纯色/毛玻璃/号码…"
              style={{
                width: 158,
                height: 27,
                fontSize: 11,
                padding: '0 8px',
                background: '#0b0e1e',
                border: '1px solid #2b3358',
                borderRadius: 6,
                color: '#fff',
                outline: 'none',
              }}
            />

            <button
              type="button"
              onClick={handleClose}
              className="ghost"
              style={{ padding: 5, color: '#94a3b8', cursor: 'pointer' }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* ══════════ 2. 主体双栏区：左侧二级树形目录 + 右侧筛选/时间线/卡片网格 ══════════ */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            overflow: 'hidden',
          }}
        >
          {/* ─── 左侧二级层级导航树 ─── */}
          <aside
            style={{
              width: 214,
              flexShrink: 0,
              background: '#0c1022',
              borderRight: '1px solid #1e2544',
              overflowY: 'auto',
              padding: '10px 8px',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              boxSizing: 'border-box',
            }}
          >
            {galleryTab === 'presets' ? (
              <>
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  style={treeItemStyle(categoryFilter === 'all')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Layers size={13} color="#38bdf8" style={{ flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      全部
                    </span>
                  </span>
                  <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>{presets.length}</span>
                </button>

                {(
                  [
                    {
                      key: 'kind:full',
                      label: '完整预设',
                      icon: '🧩',
                      count: presets.filter((p) => presetHasCanvas(p)).length,
                      tip: '带画布（画幅 + 排版）+ 图层的整套预设',
                    },
                    {
                      key: 'kind:layers',
                      label: '图层模板',
                      icon: '🎨',
                      count: presets.filter((p) => !presetHasCanvas(p)).length,
                      tip: '只含图层，应用时不改变画布',
                    },
                  ] as const
                ).map((k) => (
                  <button
                    key={k.key}
                    type="button"
                    onClick={() => setCategoryFilter(k.key)}
                    style={treeItemStyle(categoryFilter === k.key)}
                    title={k.tip}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span style={{ fontSize: 12, width: 13, textAlign: 'center', flexShrink: 0 }}>{k.icon}</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {k.label}
                      </span>
                    </span>
                    <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>{k.count}</span>
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setCategoryFilter('favorites')}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    if (dragOverTarget !== '__favorites__') setDragOverTarget('__favorites__');
                  }}
                  onDragLeave={() => {
                    if (dragOverTarget === '__favorites__') setDragOverTarget(null);
                  }}
                  onDrop={handleDropToFavorites}
                  title="常用收藏（支持直接拖入预设卡片）"
                  style={{
                    ...treeItemStyle(categoryFilter === 'favorites'),
                    ...(dragOverTarget === '__favorites__'
                      ? {
                          background: 'rgba(244, 63, 94, 0.22)',
                          border: '1px dashed rgba(251, 113, 133, 0.85)',
                          color: '#ffe4e6',
                        }
                      : {}),
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Heart
                      size={13}
                      color="#f43f5e"
                      fill={favoritePresets.length > 0 ? '#f43f5e' : 'none'}
                      style={{ flexShrink: 0 }}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      常用收藏
                    </span>
                  </span>
                  <span
                    style={{
                      fontSize: 10.5,
                      color:
                        dragOverTarget === '__favorites__'
                          ? '#fda4af'
                          : favoritePresets.length > 0
                          ? '#fda4af'
                          : '#64748b',
                      fontWeight: dragOverTarget === '__favorites__' ? 700 : 400,
                      flexShrink: 0,
                    }}
                  >
                    {dragOverTarget === '__favorites__' && draggingPresetIds.length > 0
                      ? `+${draggingPresetIds.length}`
                      : favoritePresets.length}
                  </span>
                </button>

                <div style={{ height: 1, background: '#1a2040', margin: '6px 4px' }} />

                {/* 一级目录：官方预设库（含 5 大克制风格二级子节点） */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    onClick={() => setTreeOpen((prev) => ({ ...prev, system: !prev.system }))}
                    style={{
                      width: 20,
                      height: 26,
                      border: 'none',
                      background: 'transparent',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      flexShrink: 0,
                    }}
                    title={treeOpen.system ? '收起官方风格分类' : '展开官方风格分类'}
                  >
                    {treeOpen.system ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('system')}
                    style={{ ...treeItemStyle(categoryFilter === 'system'), flex: 1, paddingLeft: 6 }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                      <Sparkles size={12.5} color="#fbbf24" style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        官方预设库
                      </span>
                    </span>
                    <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>
                      {systemPresets.length}
                    </span>
                  </button>
                </div>

                {treeOpen.system && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 1 }}>
                    {BUILTIN_STYLE_GROUPS.map((grp) => {
                      const key = `style:${grp.id}`;
                      const active = categoryFilter === key;
                      const cnt = systemCountsByGroup[grp.id] || 0;
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() => setCategoryFilter(key)}
                          style={treeItemStyle(active, 16)}
                          title={grp.description}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <span style={{ fontSize: 11.5, flexShrink: 0 }}>{grp.icon}</span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {grp.label}
                            </span>
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              color: active ? '#7dd3fc' : '#64748b',
                              flexShrink: 0,
                            }}
                          >
                            {cnt}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div style={{ height: 1, background: '#1a2040', margin: '6px 4px' }} />

                {/* 一级目录：我的自定义（按人员/项目二级分类） */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    onClick={() => setTreeOpen((prev) => ({ ...prev, custom: !prev.custom }))}
                    style={{
                      width: 20,
                      height: 26,
                      border: 'none',
                      background: 'transparent',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      flexShrink: 0,
                    }}
                    title={treeOpen.custom ? '收起我的分组' : '展开我的分组'}
                  >
                    {treeOpen.custom ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('custom')}
                    style={{ ...treeItemStyle(categoryFilter === 'custom'), flex: 1, paddingLeft: 6 }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                      <FolderOpen size={12.5} color="#c084fc" style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        我的自定义
                      </span>
                    </span>
                    <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>
                      {customPresets.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => void handleCreateTopicFolder(e)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                      if (dragOverTarget !== '__new_folder__') setDragOverTarget('__new_folder__');
                    }}
                    onDragLeave={() => {
                      if (dragOverTarget === '__new_folder__') setDragOverTarget(null);
                    }}
                    onDrop={(e) => void handleDropToNewFolder(e)}
                    title="新建自定义专题分组文件夹（也可直接拖卡片到这里新建并加入）"
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 5,
                      border:
                        dragOverTarget === '__new_folder__'
                          ? '1px dashed #fde047'
                          : '1px solid rgba(56, 189, 248, 0.35)',
                      background:
                        dragOverTarget === '__new_folder__'
                          ? 'rgba(245, 158, 11, 0.3)'
                          : 'rgba(56, 189, 248, 0.12)',
                      color: dragOverTarget === '__new_folder__' ? '#fef08a' : '#38bdf8',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                      marginLeft: 2,
                    }}
                  >
                    <Plus size={12} />
                  </button>
                </div>

                {treeOpen.custom && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 1 }}>
                    {CUSTOM_RATIO_BUCKETS.filter((b) => (customRatioCounts.get(b.key) || 0) > 0).map((b) => {
                      const filterKey = `customRatio:${b.key}`;
                      const active = categoryFilter === filterKey;
                      const cnt = customRatioCounts.get(b.key) || 0;
                      return (
                        <button
                          key={b.key}
                          type="button"
                          onClick={() => setCategoryFilter(filterKey)}
                          style={treeItemStyle(active, 16)}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                            <Tag size={10.5} color={b.key === 'any' ? '#64748b' : '#c084fc'} style={{ flexShrink: 0 }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {b.label}
                            </span>
                          </span>
                          <span style={{ fontSize: 10, color: active ? '#e9d5ff' : '#64748b', flexShrink: 0 }}>
                            {cnt}
                          </span>
                        </button>
                      );
                    })}
                    {customTopicFolders.map(([folderName, cnt]) => {
                      const active = categoryFilter === folderName;
                      const isXmas = folderName.includes('圣诞');
                      const isDropHere = dragOverTarget === folderName;
                      return (
                        <div
                          key={folderName}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'copy';
                            if (dragOverTarget !== folderName) setDragOverTarget(folderName);
                          }}
                          onDragLeave={(e) => {
                            const nextTarget = e.relatedTarget as Node | null;
                            if (!e.currentTarget.contains(nextTarget) && dragOverTarget === folderName) {
                              setDragOverTarget(null);
                            }
                          }}
                          onDrop={(e) => void handleDropToFolder(folderName, e)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 2,
                            borderRadius: 6,
                            outline: isDropHere ? '1.5px dashed #38bdf8' : 'none',
                            background: isDropHere ? 'rgba(14, 165, 233, 0.24)' : 'transparent',
                            transition: 'background 0.12s ease',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setCategoryFilter(folderName)}
                            style={{
                              ...treeItemStyle(active, 16),
                              flex: 1,
                              minWidth: 0,
                              ...(isDropHere ? { background: 'transparent', color: '#e0f2fe' } : {}),
                            }}
                            title={`自定义专题分组：${folderName}（${cnt} 套）· 支持直接拖拽右侧卡片加入（可与其它文件夹重复共存）`}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                              <FolderOpen size={10.5} color={isDropHere ? '#7dd3fc' : isXmas ? '#f87171' : '#38bdf8'} style={{ flexShrink: 0 }} />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {folderName}
                              </span>
                            </span>
                            <span
                              style={{
                                fontSize: 10,
                                color: isDropHere
                                  ? '#7dd3fc'
                                  : active
                                  ? isXmas
                                    ? '#fecaca'
                                    : '#bae6fd'
                                  : '#64748b',
                                fontWeight: isDropHere ? 700 : 400,
                                flexShrink: 0,
                              }}
                            >
                              {isDropHere && draggingPresetIds.length > 0
                                ? `+${draggingPresetIds.length}`
                                : cnt}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={organizeBusy}
                            onClick={(e) => void handleRenameTopicFolder(folderName, e)}
                            title={`重命名专题「${folderName}」`}
                            style={{
                              width: 18,
                              height: 22,
                              padding: 0,
                              borderRadius: 4,
                              border: 'none',
                              background: 'transparent',
                              color: '#64748b',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            <Edit2 size={10} />
                          </button>
                          <button
                            type="button"
                            disabled={organizeBusy}
                            onClick={(e) => void handleDeleteTopicFolder(folderName, cnt, e)}
                            title={`解散专题「${folderName}」（预设不删除，自动移回默认分组）`}
                            style={{
                              width: 18,
                              height: 22,
                              padding: 0,
                              borderRadius: 4,
                              border: 'none',
                              background: 'transparent',
                              color: '#64748b',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            <X size={10.5} />
                          </button>
                        </div>
                      );
                    })}
                    {aiCustomPresetsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('AI预设')}
                        style={treeItemStyle(categoryFilter === 'AI预设', 16)}
                        title="AI 基于你的自定义模板翻版生成的多种风格预设，可按画幅筛选、收藏、改类或删除"
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                          <Sparkles size={10.5} color="#fbbf24" style={{ flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            AI预设
                          </span>
                        </span>
                        <span
                          style={{
                            fontSize: 10,
                            color: categoryFilter === 'AI预设' ? '#fde68a' : '#64748b',
                            flexShrink: 0,
                          }}
                        >
                          {aiCustomPresetsCount}
                        </span>
                      </button>
                    )}
                    {customPresets.length === 0 && (
                      <div style={{ padding: '4px 10px 4px 26px', fontSize: 10.5, color: '#475569' }}>
                        暂无自定义预设
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* 文字样式页签的左侧树 */
              <>
                <button
                  type="button"
                  onClick={() => setStyleGroupFilter('all')}
                  style={treeItemStyle(styleGroupFilter === 'all')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Palette size={13} color="#38bdf8" style={{ flexShrink: 0 }} />
                    <span>全部文字样式</span>
                  </span>
                  <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>
                    {combinedTextStyles.length}
                  </span>
                </button>

                <div style={{ height: 1, background: '#1a2040', margin: '6px 4px' }} />

                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    onClick={() => setTreeOpen((prev) => ({ ...prev, styleGroups: !prev.styleGroups }))}
                    style={{
                      width: 20,
                      height: 26,
                      border: 'none',
                      background: 'transparent',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      flexShrink: 0,
                    }}
                  >
                    {treeOpen.styleGroups ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', paddingLeft: 4 }}>
                    官方风格系列
                  </span>
                </div>

                {treeOpen.styleGroups && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 1 }}>
                    {BUILTIN_STYLE_GROUPS.map((grp) => {
                      const key = `style:${grp.id}`;
                      const active = styleGroupFilter === key;
                      const cnt = styleCountsByGroup[grp.id] || 0;
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() => setStyleGroupFilter(key)}
                          style={treeItemStyle(active, 16)}
                          title={grp.description}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <span style={{ fontSize: 11.5, flexShrink: 0 }}>{grp.icon}</span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {grp.label}
                            </span>
                          </span>
                          <span style={{ fontSize: 10, color: active ? '#7dd3fc' : '#64748b', flexShrink: 0 }}>
                            {cnt}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div style={{ height: 1, background: '#1a2040', margin: '6px 4px' }} />

                <button
                  type="button"
                  onClick={() => setStyleGroupFilter('custom')}
                  style={treeItemStyle(styleGroupFilter === 'custom')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <FolderOpen size={12.5} color="#c084fc" style={{ flexShrink: 0 }} />
                    <span>我的自定义样式</span>
                  </span>
                  <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>{textStyles.length}</span>
                </button>
              </>
            )}
          </aside>

          {/* ─── 右侧主工作区（当前目录信息 + 辅助筛选 + 统一时间线 + 卡片网格） ─── */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* 子工具栏：当前层级标题 + 布局/排序 + 示例切换 + 列数 */}
            <div
              style={{
                minHeight: 42,
                background: '#12162b',
                borderBottom: '1px solid #1f2544',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '6px 16px',
                flexShrink: 0,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#f1f5f9', whiteSpace: 'nowrap' }}>
                  {activeCategoryMeta.title}
                </span>
                {activeCategoryMeta.desc && (
                  <span
                    style={{
                      fontSize: 11,
                      color: '#64748b',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: 340,
                    }}
                    title={activeCategoryMeta.desc}
                  >
                    {activeCategoryMeta.desc}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {galleryTab === 'presets' && (
                  <>
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 2,
                        padding: 2,
                        borderRadius: 6,
                        background: '#0b0e1e',
                        border: '1px solid #1f2544',
                      }}
                      title="按排版形态快速筛选当前列表"
                    >
                      {([
                        { id: 'all', label: '全部版式' },
                        { id: 'duet', label: '对播' },
                        { id: 'split2', label: '双屏' },
                        { id: 'split3', label: '三屏' },
                        { id: 'grid', label: '多格' },
                        { id: 'layers', label: '仅图层' },
                      ] as const).map((it) => {
                        const active = shapeFilter === it.id;
                        return (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => setShapeFilter(it.id)}
                            style={{
                              height: 20,
                              padding: '0 7px',
                              borderRadius: 4,
                              border: 'none',
                              background: active ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                              color: active ? '#7dd3fc' : '#94a3b8',
                              fontSize: 10.5,
                              fontWeight: active ? 700 : 500,
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {it.label}
                          </button>
                        );
                      })}
                    </div>

                    <select
                      value={applyMode}
                      onChange={(e) => changeApplyMode(e.target.value as GalleryApplyMode)}
                      style={{
                        height: 24,
                        fontSize: 11,
                        padding: '0 6px',
                        borderRadius: 5,
                        border: applyMode === 'full' ? '1px solid #262e52' : '1px solid rgba(245, 158, 11, 0.6)',
                        background: applyMode === 'full' ? '#0b0e1e' : 'rgba(245, 158, 11, 0.14)',
                        color: applyMode === 'full' ? '#cbd5e1' : '#fbbf24',
                        cursor: 'pointer',
                      }}
                      title="应用方式：默认整套（画布 + 图层）；有特殊需要时可临时拆开，只套图层或只套画布（下次打开画廊自动回到整套）"
                    >
                      <option value="full">应用：整套（默认）</option>
                      <option value="layersOnly">应用：只套图层</option>
                      <option value="layoutOnly">应用：只套画布</option>
                      <option value="geometryOnly">应用：只套位置尺寸（保留当前风格）</option>
                    </select>

                    <select
                      value=""
                      onChange={(e) => {
                        const action = e.target.value;
                        if (action === 'update' && rowSourcePreset) {
                          handleUpdatePresetFromCanvas(rowSourcePreset);
                        } else if (action === 'saveNew') {
                          handleSaveCurrentCanvasAsPreset();
                        }
                      }}
                      disabled={!activeRow}
                      style={{
                        height: 24,
                        fontSize: 11,
                        padding: '0 6px',
                        borderRadius: 5,
                        border: '1px solid rgba(56, 189, 248, 0.45)',
                        background: 'rgba(56, 189, 248, 0.12)',
                        color: '#7dd3fc',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                      title={`用当前任务 #${activeRowIdx + 1} 的画布 + 图层更新预设，或另存为新预设`}
                    >
                      <option value="">💾 保存预设 ▾</option>
                      <option value="update" disabled={!rowSourcePreset || isBuiltinPreset(rowSourcePreset)}>
                        {rowSourcePreset && !isBuiltinPreset(rowSourcePreset)
                          ? `更新预设「${rowSourcePreset.name}」`
                          : '更新预设（官方预设不可覆盖）'}
                      </option>
                      <option value="saveNew">另存为新预设…</option>
                    </select>

                    <select
                      value={layoutFilter}
                      onChange={(e) => setLayoutFilter(e.target.value)}
                      style={{
                        height: 24,
                        fontSize: 11,
                        padding: '0 6px',
                        borderRadius: 5,
                        border: '1px solid #262e52',
                        background: '#0b0e1e',
                        color: '#cbd5e1',
                        cursor: 'pointer',
                        maxWidth: 140,
                      }}
                      title="按画幅尺寸筛选预设"
                    >
                      <option value="all">全部画幅</option>
                      <option value="current">当前画幅 ({currentRatio})</option>
                      <option value="ratio:9:16">9:16 竖屏</option>
                      <option value="ratio:1:1">1:1 方形</option>
                      <option value="ratio:4:5">4:5 信息流</option>
                      <option value="ratio:16:9">16:9 横屏</option>
                    </select>

                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as any)}
                      style={{
                        height: 24,
                        fontSize: 11,
                        padding: '0 6px',
                        borderRadius: 5,
                        border: '1px solid #262e52',
                        background: '#0b0e1e',
                        color: '#94a3b8',
                        cursor: 'pointer',
                      }}
                      title="排序方式"
                    >
                      <option value="updated">推荐排序</option>
                      <option value="category">按分组</option>
                      <option value="layout">按适用排版</option>
                      <option value="name">按名称</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        setOrganizeMode((v) => {
                          if (v) setOrganizeSelectedIds([]);
                          return !v;
                        });
                      }}
                      style={{
                        height: 24,
                        padding: '0 8px',
                        borderRadius: 5,
                        border: organizeMode
                          ? '1px solid rgba(56, 189, 248, 0.7)'
                          : '1px solid rgba(56, 189, 248, 0.35)',
                        background: organizeMode
                          ? 'rgba(56, 189, 248, 0.24)'
                          : 'rgba(56, 189, 248, 0.1)',
                        color: organizeMode ? '#e0f2fe' : '#38bdf8',
                        fontSize: 11,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                      title="开启多选整理模式，一口气勾选多套自定义预设并批量移入专题文件夹"
                    >
                      <FolderOpen size={11.5} />
                      <span>{organizeMode ? '退出批量归组' : '批量归组'}</span>
                    </button>
                  </>
                )}

                <div
                  style={{
                    display: 'inline-flex',
                    background: '#0b0e1e',
                    border: '1px solid #252c4e',
                    borderRadius: 6,
                    padding: 2,
                    gap: 2,
                  }}
                  title="切换预览卡片中标题文字的示例来源"
                >
                  <button
                    type="button"
                    onClick={() => setSampleMode('example23')}
                    style={{
                      height: 20,
                      padding: '0 7px',
                      borderRadius: 4,
                      border: 'none',
                      background: sampleMode === 'example23' ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                      color: sampleMode === 'example23' ? '#7dd3fc' : '#94a3b8',
                      fontSize: 10.5,
                      fontWeight: sampleMode === 'example23' ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    2~3行示例
                  </button>
                  <button
                    type="button"
                    disabled={!currentRowTitle}
                    onClick={() => setSampleMode('currentRow')}
                    style={{
                      height: 20,
                      padding: '0 7px',
                      borderRadius: 4,
                      border: 'none',
                      background: sampleMode === 'currentRow' ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                      color: !currentRowTitle ? '#475569' : sampleMode === 'currentRow' ? '#7dd3fc' : '#94a3b8',
                      fontSize: 10.5,
                      fontWeight: sampleMode === 'currentRow' ? 700 : 500,
                      cursor: currentRowTitle ? 'pointer' : 'not-allowed',
                    }}
                    title={currentRowTitle ? `使用当前任务标题：${currentRowTitle}` : '当前任务暂无标题文案'}
                  >
                    当前任务标题
                  </button>
                </div>

                {galleryTab === 'presets' && (
                  <div
                    style={{
                      display: 'inline-flex',
                      background: '#0b0e1e',
                      border: '1px solid #252c4e',
                      borderRadius: 6,
                      padding: 2,
                      gap: 2,
                    }}
                  >
                    {([3, 4, 5] as const).map((cols) => (
                      <button
                        key={cols}
                        type="button"
                        onClick={() => setGridCols(cols)}
                        style={{
                          height: 20,
                          padding: '0 6px',
                          borderRadius: 4,
                          border: 'none',
                          background: gridCols === cols ? 'rgba(245, 158, 11, 0.24)' : 'transparent',
                          color: gridCols === cols ? '#fcd34d' : '#94a3b8',
                          fontSize: 10.5,
                          fontWeight: gridCols === cols ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {cols}列
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 统一时间线进度条（仅整套预设页签显示） */}
            {galleryTab === 'presets' && (
              <div
                style={{
                  height: 38,
                  background: '#0c1021',
                  borderBottom: '1px solid #1e2544',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '0 16px',
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <Clock size={13} color={phaseColor} />
                  <span
                    style={{
                      fontSize: 11,
                      fontFamily: 'ui-monospace, Consolas, monospace',
                      fontWeight: 700,
                      color: phaseColor,
                      background: 'rgba(56, 189, 248, 0.1)',
                      border: '1px solid rgba(56, 189, 248, 0.28)',
                      borderRadius: 4,
                      padding: '1px 7px',
                      minWidth: 46,
                      textAlign: 'center',
                    }}
                  >
                    {formatClock(reviewTime)}
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: phaseColor, minWidth: 64 }}>
                    {phaseLabel}
                  </span>
                </div>

                <input
                  type="range"
                  min={0}
                  max={PRESET_TIMELINE_MAX}
                  step={0.2}
                  value={reviewTime}
                  onChange={(e) => setReviewTime(Number(e.target.value))}
                  style={{ flex: 1, minWidth: 120, accentColor: phaseColor, cursor: 'pointer' }}
                  title="左右拖拽统一时间线，所有预设卡片同步预览 0~8s 开头封面与 10s+ 邀约卡片"
                />

                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  {[
                    { label: '0s 开头', val: 0 },
                    { label: '2s 封面', val: 2 },
                    { label: '4s', val: 4 },
                    { label: '10s 邀约', val: 10 },
                    { label: '15s 邀约', val: 15 },
                    { label: '30s 后段', val: 30 },
                  ].map((chip) => {
                    const active = Math.abs(reviewTime - chip.val) < 0.15;
                    const isInviteChip = chip.val >= 10;
                    return (
                      <button
                        key={chip.val}
                        type="button"
                        onClick={() => setReviewTime(chip.val)}
                        style={{
                          height: 22,
                          padding: '0 7px',
                          borderRadius: 4,
                          fontSize: 10.5,
                          fontWeight: active ? 700 : 500,
                          color: active
                            ? isInviteChip
                              ? '#d1fae5'
                              : '#e0f2fe'
                            : '#94a3b8',
                          background: active
                            ? isInviteChip
                              ? 'rgba(16, 185, 129, 0.24)'
                              : 'rgba(56, 189, 248, 0.24)'
                            : 'rgba(255, 255, 255, 0.04)',
                          border: active
                            ? isInviteChip
                              ? '1px solid rgba(52, 211, 153, 0.55)'
                              : '1px solid rgba(56, 189, 248, 0.5)'
                            : '1px solid rgba(255, 255, 255, 0.08)',
                          cursor: 'pointer',
                        }}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 批量归组操作条 / 框选多选工具条 / 操作反馈 */}
            {galleryTab === 'presets' && (organizeMode || organizeSelectedIds.length > 0 || organizeTip) && (
              <div
                style={{
                  padding: '8px 16px',
                  borderBottom: '1px solid #1f2a48',
                  background:
                    organizeMode || organizeSelectedIds.length > 0
                      ? 'rgba(14, 165, 233, 0.11)'
                      : 'rgba(16, 185, 129, 0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                  fontSize: 11.5,
                }}
              >
                {organizeMode || organizeSelectedIds.length > 0 ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, color: '#38bdf8' }}>
                        📁 已选 {organizeSelectedIds.length} 套
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setOrganizeSelectedIds(sortedPresets.map((p) => p.id));
                        }}
                        style={{
                          height: 22,
                          padding: '0 7px',
                          borderRadius: 4,
                          border: '1px solid #2b3860',
                          background: '#11182d',
                          color: '#cbd5e1',
                          fontSize: 10.5,
                          cursor: 'pointer',
                        }}
                      >
                        全选当前 ({sortedPresets.length})
                      </button>
                      {organizeSelectedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setOrganizeSelectedIds([])}
                          style={{
                            height: 22,
                            padding: '0 7px',
                            borderRadius: 4,
                            border: '1px solid #2b3860',
                            background: '#11182d',
                            color: '#94a3b8',
                            fontSize: 10.5,
                            cursor: 'pointer',
                          }}
                        >
                          取消选中
                        </button>
                      )}
                      <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                        拖卡片进左侧文件夹 · 空白处/Alt拉框框选 · Ctrl/Shift多选（同一预设可加入多个文件夹）
                      </span>
                      {organizeTip && (
                        <span style={{ fontSize: 11, color: '#34d399', fontWeight: 600 }}>{organizeTip}</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 10.5, color: '#94a3b8' }}>加入文件夹：</span>
                      {customTopicFolders.map(([folderName]) => (
                        <button
                          key={folderName}
                          type="button"
                          disabled={organizeBusy || organizeSelectedIds.length === 0}
                          onClick={() => void handleBatchMoveToFolder(folderName)}
                          title={`将已选预设加入「${folderName}」（不影响它们原所在的其它文件夹，同文件夹自动去重）`}
                          style={{
                            height: 24,
                            padding: '0 8px',
                            borderRadius: 5,
                            border: '1px solid rgba(56, 189, 248, 0.4)',
                            background: 'rgba(56, 189, 248, 0.14)',
                            color: '#bae6fd',
                            fontSize: 10.5,
                            fontWeight: 600,
                            cursor: organizeSelectedIds.length > 0 ? 'pointer' : 'not-allowed',
                            opacity: organizeSelectedIds.length > 0 ? 1 : 0.45,
                          }}
                        >
                          + {folderName}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={organizeBusy || organizeSelectedIds.length === 0}
                        onClick={() => void handleBatchCreateAndMove()}
                        style={{
                          height: 24,
                          padding: '0 8px',
                          borderRadius: 5,
                          border: '1px solid rgba(251, 191, 36, 0.5)',
                          background: 'rgba(245, 158, 11, 0.18)',
                          color: '#fde68a',
                          fontSize: 10.5,
                          fontWeight: 700,
                          cursor: organizeSelectedIds.length > 0 ? 'pointer' : 'not-allowed',
                          opacity: organizeSelectedIds.length > 0 ? 1 : 0.45,
                        }}
                      >
                        + 新建并加入
                      </button>
                      <button
                        type="button"
                        disabled={organizeBusy || organizeSelectedIds.length === 0}
                        onClick={() => void handleBatchMoveToFolder('未分类')}
                        title={
                          customTopicSet.has(categoryFilter)
                            ? `仅从「${categoryFilter}」移出，不删除预设也不影响其它文件夹`
                            : '移出全部自定义专题文件夹（预设本体保留）'
                        }
                        style={{
                          height: 24,
                          padding: '0 8px',
                          borderRadius: 5,
                          border: '1px solid #334155',
                          background: '#0f172a',
                          color: '#94a3b8',
                          fontSize: 10.5,
                          cursor: organizeSelectedIds.length > 0 ? 'pointer' : 'not-allowed',
                          opacity: organizeSelectedIds.length > 0 ? 1 : 0.45,
                        }}
                      >
                        {customTopicSet.has(categoryFilter) ? `从「${categoryFilter}」移出` : '移出全部专题'}
                      </button>
                    </div>
                  </>
                ) : (
                  <span style={{ color: '#34d399', fontWeight: 600 }}>✅ {organizeTip}</span>
                )}
              </div>
            )}

            {/* 卡片网格主体（独立滚动容器 + 内层 Grid，支持空白处或 Alt 框选多卡） */}
            {galleryTab === 'presets' ? (
              <div
                ref={gridScrollRef}
                onMouseDown={handleGridMarqueeMouseDown}
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  padding: '14px 16px',
                  userSelect: marqueeBox ? 'none' : undefined,
                  position: 'relative',
                }}
              >
                {marqueeBox && (
                  <div
                    style={{
                      position: 'fixed',
                      left: Math.min(marqueeBox.startX, marqueeBox.curX),
                      top: Math.min(marqueeBox.startY, marqueeBox.curY),
                      width: Math.abs(marqueeBox.curX - marqueeBox.startX),
                      height: Math.abs(marqueeBox.curY - marqueeBox.startY),
                      background: 'rgba(56, 189, 248, 0.16)',
                      border: '1.5px solid #38bdf8',
                      borderRadius: 4,
                      pointerEvents: 'none',
                      zIndex: 9999,
                      boxShadow: '0 0 0 1px rgba(14, 165, 233, 0.35)',
                    }}
                  />
                )}
                {sortedPresets.length === 0 ? (
                  <div
                    style={{
                      padding: '64px 20px',
                      textAlign: 'center',
                      color: '#64748b',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div style={{ fontSize: 13, color: '#94a3b8', maxWidth: 480, lineHeight: 1.6 }}>
                      {categoryFilter === 'favorites'
                        ? '还没有收藏常用预设，点击任意预设卡片上的爱心图标，或直接拖拽预设卡片到左侧「常用收藏」即可加入。'
                        : customTopicSet.has(categoryFilter)
                        ? `文件夹「${categoryFilter}」还是空的。点击「查看全部预设」后，直接把预设卡片拖进左侧「${categoryFilter}」，或在空白处拉框框选 / 点卡片上的「📁+」批量加入（同一套预设可同时放进多个文件夹）。`
                        : '当前筛选条件下暂无匹配的预设。'}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryFilter('all');
                        setLayoutFilter('all');
                        setFilterQuery('');
                      }}
                      style={{
                        height: 28,
                        padding: '0 14px',
                        borderRadius: 6,
                        border: '1px solid rgba(56, 189, 248, 0.4)',
                        background: 'rgba(56, 189, 248, 0.14)',
                        color: '#7dd3fc',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      查看全部预设
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {(categoryFilter === 'custom' || categoryFilter === 'AI预设'
                      ? CUSTOM_RATIO_BUCKETS.map((b) => ({
                          key: b.key,
                          label: b.label,
                          items: sortedPresets.filter((p) => getCustomPresetRatioBucket(p) === b.key),
                        })).filter((g) => g.items.length > 0)
                      : categoryFilter === 'all'
                      ? [
                          {
                            key: 'kind-full',
                            label: '🧩 完整预设（画布 + 图层）',
                            items: sortedPresets.filter((p) => presetHasCanvas(p)),
                          },
                          {
                            key: 'kind-layers',
                            label: '🎨 图层模板（只含图层）',
                            items: sortedPresets.filter((p) => !presetHasCanvas(p)),
                          },
                        ].filter((g) => g.items.length > 0)
                      : [{ key: 'flat', label: '', items: sortedPresets }]
                    ).map((section) => (
                      <div key={section.key} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {section.label && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              paddingBottom: 4,
                              borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
                            }}
                          >
                            <span style={{ fontSize: 12, fontWeight: 700, color: '#e2e8f0' }}>
                              {section.label}
                            </span>
                            <span
                              style={{
                                fontSize: 10.5,
                                color: '#94a3b8',
                                background: 'rgba(148, 163, 184, 0.12)',
                                padding: '0 6px',
                                borderRadius: 999,
                              }}
                            >
                              {section.items.length} 套
                            </span>
                          </div>
                        )}
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                            gap: 12,
                            alignItems: 'stretch',
                          }}
                        >
                          {section.items.map((preset) => {
                      const spec =
                        previewSpecById.get(preset.id) ||
                        resolvePresetPreviewSpec(preset, allLayoutChoices);
                      const sgMeta = getPresetStyleGroupMeta(getPresetStyleGroup(preset));
                      const isCurrentRowPreset =
                        activeRow?.presetId === preset.id ||
                        (!activeRow?.presetId && currentDefaultPresetId === preset.id);
                      const isDefault = currentDefaultPresetId === preset.id;
                      const isCustom = !isBuiltinPreset(preset);
                      const isFav = favoriteSet.has(preset.id);
                      const pCat = getPresetCategory(preset);
                      const presetFolders = getPresetTopicFolders(preset, builtinFolderMap);
                      const isOrgSelected = organizeSelectedIds.includes(preset.id);
                      const isDraggingThis = draggingPresetIds.includes(preset.id);
                      const isFolderPickerOpen = folderPickerPresetId === preset.id;

                      return (
                        <div
                          key={preset.id}
                          data-gallery-preset-id={preset.id}
                          draggable={true}
                          onDragStart={(e) => {
                            const idsToDrag =
                              isOrgSelected && organizeSelectedIds.length > 1
                                ? organizeSelectedIds
                                : [preset.id];
                            setDraggingPresetIds(idsToDrag);
                            e.dataTransfer.effectAllowed = 'copy';
                            const serialized = JSON.stringify(idsToDrag);
                            try {
                              e.dataTransfer.setData('application/x-split-studio-presets', serialized);
                              e.dataTransfer.setData('text/plain', serialized);
                            } catch {}
                          }}
                          onDragEnd={() => {
                            setDraggingPresetIds([]);
                            setDragOverTarget(null);
                          }}
                          onClick={(e) => {
                            const target = e.target as HTMLElement | null;
                            if (target?.closest('button, input, select, textarea, [data-folder-popover]')) {
                              return;
                            }
                            if (organizeMode || e.ctrlKey || e.metaKey || e.shiftKey) {
                              e.preventDefault();
                              toggleOrganizeSelect(preset.id, e);
                            }
                          }}
                          style={{
                            position: 'relative',
                            background: isOrgSelected
                              ? '#162847'
                              : isCurrentRowPreset
                              ? '#141d38'
                              : '#13172b',
                            border: isOrgSelected
                              ? '2px solid #38bdf8'
                              : isCurrentRowPreset
                              ? '1.5px solid #38bdf8'
                              : isCustom
                              ? '1px solid rgba(168, 85, 247, 0.35)'
                              : '1px solid #232a4c',
                            borderRadius: 11,
                            padding: 9,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 7,
                            cursor: organizeMode ? 'pointer' : 'grab',
                            opacity: isDraggingThis ? 0.55 : 1,
                            boxShadow: isOrgSelected
                              ? '0 0 0 2px rgba(56, 189, 248, 0.35), 0 10px 26px rgba(2, 132, 199, 0.28)'
                              : isCurrentRowPreset
                              ? '0 0 0 1px rgba(56, 189, 248, 0.25), 0 10px 26px rgba(2, 132, 199, 0.18)'
                              : '0 6px 18px rgba(0, 0, 0, 0.28)',
                            minWidth: 0,
                          }}
                        >
                          {(organizeMode || isOrgSelected) && (
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleOrganizeSelect(preset.id, e);
                              }}
                              style={{
                                position: 'absolute',
                                top: 14,
                                left: 14,
                                zIndex: 5,
                                padding: '2px 7px',
                                borderRadius: 6,
                                background: isOrgSelected ? '#0284c7' : 'rgba(9, 13, 28, 0.85)',
                                border: isOrgSelected
                                  ? '1px solid #7dd3fc'
                                  : '1px solid rgba(148, 163, 184, 0.45)',
                                color: isOrgSelected ? '#ffffff' : '#cbd5e1',
                                fontSize: 10.5,
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                cursor: 'pointer',
                              }}
                              title="点击切换选中；选中后可直接拖进左侧任意文件夹"
                            >
                              {isOrgSelected ? <Check size={11} /> : null}
                              <span>
                                {isOrgSelected
                                  ? organizeSelectedIds.length > 1
                                    ? `已选 (${organizeSelectedIds.length}套可拖)`
                                    : '已选中'
                                  : '点击勾选'}
                              </span>
                            </div>
                          )}
                          {/* 真实多画幅自适应舞台预览（1:1 显 1:1，9:16 显 9:16，附带真实分屏参考线） */}
                          <div
                            style={{
                              width: '100%',
                              flex: 1,
                              padding: 5,
                              boxSizing: 'border-box',
                              background: '#090c18',
                              borderRadius: 9,
                              border: '1px solid #1b2240',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <PresetStagePreview
                              layers={preset.layers}
                              reviewTime={reviewTime}
                              maxStageW={maxStageW}
                              sampleMode={sampleMode}
                              currentRowTitle={currentRowTitle}
                              onSeekTime={setReviewTime}
                              canvasRatio={spec.canvasRatio}
                              layout={spec.layout}
                              splitY={spec.splitY}
                              longPosition={spec.longPosition}
                              duetSplitX={spec.duetSplitX}
                              duetWindowY={spec.duetWindowY}
                              duetWindowH={spec.duetWindowH}
                              duetSwapVideos={spec.duetSwapVideos}
                              duetBgSource={spec.duetBgSource}
                              duetBgColor={spec.duetBgColor}
                              gridLayout={spec.gridLayout}
                              gridWindowY={spec.gridWindowY}
                              gridWindowH={spec.gridWindowH}
                              pipX={spec.pipX}
                              pipY={spec.pipY}
                              pipW={spec.pipW}
                              pipH={spec.pipH}
                              pipBorderWidth={spec.pipBorderWidth}
                              pipBorderColor={spec.pipBorderColor}
                              pipSwapVideos={spec.pipSwapVideos}
                              rowSplitPx={spec.rowSplitPx}
                              defaultSplitPx={spec.defaultSplitPx}
                              ratioBadge={spec.badgeLabel}
                            />
                          </div>

                          {/* 第 1 行：完整标题 */}
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              color: isCurrentRowPreset ? '#7dd3fc' : '#f1f5f9',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              minWidth: 0,
                            }}
                            title={preset.name}
                          >
                            {preset.name}
                          </div>

                          {/* 第 2 行：风格/分类 + 适用排版绑定（点击直配）+ 收藏/克隆/编辑操作 */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, minHeight: 20 }}>
                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4, minWidth: 0 }}>
                              {!isCustom && sgMeta ? (
                                <span
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCategoryFilter(`style:${sgMeta.id}`);
                                  }}
                                  style={{
                                    fontSize: 10,
                                    color: sgMeta.accent,
                                    background: 'rgba(255,255,255,0.05)',
                                    border: '1px solid rgba(255,255,255,0.1)',
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                  }}
                                  title={`筛选「${sgMeta.label}」系列`}
                                >
                                  <span>{sgMeta.icon}</span>
                                  <span>{sgMeta.shortLabel}</span>
                                </span>
                                ) : (
                                  <span
                                    onClick={(e) => (isCustom ? handleChangePresetCategory(preset, e) : null)}
                                    style={{
                                      fontSize: 10,
                                      color: isCustom ? '#d8b4fe' : '#94a3b8',
                                      background: isCustom ? 'rgba(168, 85, 247, 0.14)' : 'rgba(255,255,255,0.05)',
                                      border: isCustom
                                        ? '1px solid rgba(168, 85, 247, 0.32)'
                                        : '1px solid rgba(255,255,255,0.08)',
                                      padding: '1px 5px',
                                      borderRadius: 4,
                                      cursor: isCustom ? 'pointer' : 'default',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 3,
                                    }}
                                  >
                                    <Tag size={8.5} />
                                    <span>{pCat}</span>
                                  </span>
                                )}

                                {/* 多文件夹归属标签（超出主分类的其它自定义文件夹） */}
                                {presetFolders
                                  .filter((f) => f !== pCat)
                                  .slice(0, 2)
                                  .map((folderTag) => (
                                    <span
                                      key={folderTag}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCategoryFilter(folderTag);
                                      }}
                                      style={{
                                        fontSize: 10,
                                        color: '#7dd3fc',
                                        background: 'rgba(14, 165, 233, 0.14)',
                                        border: '1px solid rgba(56, 189, 248, 0.32)',
                                        padding: '1px 5px',
                                        borderRadius: 4,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 2,
                                        maxWidth: 96,
                                      }}
                                      title={`所属专题文件夹「${folderTag}」，点击进入该文件夹`}
                                    >
                                      <FolderOpen size={8.5} style={{ flexShrink: 0 }} />
                                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {folderTag}
                                      </span>
                                    </span>
                                  ))}
                                {presetFolders.filter((f) => f !== pCat).length > 2 && (
                                  <span
                                    style={{
                                      fontSize: 9.5,
                                      color: '#7dd3fc',
                                      background: 'rgba(14, 165, 233, 0.12)',
                                      padding: '1px 4px',
                                      borderRadius: 4,
                                    }}
                                    title={`共属于 ${presetFolders.length} 个自定义文件夹：${presetFolders.join('、')}`}
                                  >
                                    +{presetFolders.filter((f) => f !== pCat).length - 2}
                                  </span>
                                )}

                              {/* 类型徽标：带画布 = 完整预设；不带画布 = 图层模板 */}
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 600,
                                  color: preset.layoutSnapshot ? '#7dd3fc' : '#c4b5fd',
                                  background: preset.layoutSnapshot
                                    ? 'rgba(56, 189, 248, 0.14)'
                                    : 'rgba(167, 139, 250, 0.12)',
                                  border: preset.layoutSnapshot
                                    ? '1px solid rgba(56, 189, 248, 0.36)'
                                    : '1px solid rgba(167, 139, 250, 0.32)',
                                  padding: '1px 5px',
                                  borderRadius: 4,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  maxWidth: 130,
                                }}
                                title={
                                  preset.layoutSnapshot
                                    ? `完整预设：画布（${spec.badgeLabel}）+ 图层，默认整套应用`
                                    : '图层模板：只含图层，应用时不会改变任务的画布'
                                }
                              >
                                <span
                                  style={{
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {preset.layoutSnapshot ? `预设 · ${spec.badgeLabel}` : '图层模板'}
                                </span>
                              </span>

                              {isDefault && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 600,
                                    color: '#fbbf24',
                                    background: 'rgba(251, 191, 36, 0.14)',
                                    border: '1px solid rgba(251, 191, 36, 0.3)',
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                  }}
                                >
                                  默认
                                </span>
                              )}
                              {isCurrentRowPreset && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 600,
                                    color: '#34d399',
                                    background: 'rgba(52, 211, 153, 0.14)',
                                    border: '1px solid rgba(52, 211, 153, 0.3)',
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                  }}
                                >
                                  当前
                                </span>
                              )}
                            </div>

                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 1, flexShrink: 0, position: 'relative' }}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFolderPickerPresetId(isFolderPickerOpen ? null : preset.id);
                                }}
                                className="ghost"
                                style={{
                                  padding: '2px 4px',
                                  color: presetFolders.length > 0 ? '#38bdf8' : '#64748b',
                                  borderRadius: 4,
                                  cursor: 'pointer',
                                  background: isFolderPickerOpen ? 'rgba(56, 189, 248, 0.18)' : undefined,
                                }}
                                title={
                                  presetFolders.length > 0
                                    ? `管理所属文件夹（已加入：${presetFolders.join('、')}，支持多选共存）`
                                    : '加入自定义文件夹（可同时加入多个文件夹）'
                                }
                              >
                                <FolderPlus size={11.5} />
                              </button>
                              {isFolderPickerOpen && (
                                <div
                                  data-folder-popover="true"
                                  onClick={(e) => e.stopPropagation()}
                                  style={{
                                    position: 'absolute',
                                    right: 0,
                                    bottom: '100%',
                                    marginBottom: 6,
                                    width: 196,
                                    maxHeight: 240,
                                    overflowY: 'auto',
                                    background: '#0f172a',
                                    border: '1px solid #334155',
                                    borderRadius: 8,
                                    padding: 6,
                                    zIndex: 60,
                                    boxShadow: '0 12px 28px rgba(0,0,0,0.65)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 3,
                                  }}
                                >
                                  <div
                                    style={{
                                      fontSize: 10.5,
                                      fontWeight: 700,
                                      color: '#94a3b8',
                                      padding: '2px 4px 4px',
                                      borderBottom: '1px solid #1e293b',
                                    }}
                                  >
                                    加入文件夹（可多选共存）
                                  </div>
                                  {customTopicFolders.length === 0 ? (
                                    <div style={{ fontSize: 10.5, color: '#64748b', padding: '4px 6px' }}>
                                      暂无自定义文件夹
                                    </div>
                                  ) : (
                                    customTopicFolders.map(([folderName]) => {
                                      const checked = presetFolders.includes(folderName);
                                      return (
                                        <button
                                          key={folderName}
                                          type="button"
                                          disabled={organizeBusy}
                                          onClick={() => void handleTogglePresetInFolder(preset, folderName)}
                                          style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 6,
                                            padding: '4px 6px',
                                            borderRadius: 5,
                                            border: checked
                                              ? '1px solid rgba(56, 189, 248, 0.45)'
                                              : '1px solid transparent',
                                            background: checked
                                              ? 'rgba(14, 165, 233, 0.16)'
                                              : 'transparent',
                                            color: checked ? '#e0f2fe' : '#cbd5e1',
                                            fontSize: 11,
                                            cursor: 'pointer',
                                            textAlign: 'left',
                                          }}
                                        >
                                          <span
                                            style={{
                                              overflow: 'hidden',
                                              textOverflow: 'ellipsis',
                                              whiteSpace: 'nowrap',
                                            }}
                                          >
                                            {folderName}
                                          </span>
                                          <span style={{ color: checked ? '#38bdf8' : '#475569', flexShrink: 0 }}>
                                            {checked ? '✓' : '+'}
                                          </span>
                                        </button>
                                      );
                                    })
                                  )}
                                  <button
                                    type="button"
                                    disabled={organizeBusy}
                                    onClick={() => {
                                      setFolderPickerPresetId(null);
                                      void handleBatchCreateAndMove([preset.id]);
                                    }}
                                    style={{
                                      marginTop: 2,
                                      padding: '4px 6px',
                                      borderRadius: 5,
                                      border: '1px dashed rgba(251, 191, 36, 0.45)',
                                      background: 'rgba(245, 158, 11, 0.12)',
                                      color: '#fde68a',
                                      fontSize: 10.5,
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                      textAlign: 'center',
                                    }}
                                  >
                                    + 新建文件夹并加入
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={(e) => toggleFavoritePreset(preset.id, e)}
                                className="ghost"
                                style={{
                                  padding: '2px 4px',
                                  color: isFav ? '#f43f5e' : '#64748b',
                                  borderRadius: 4,
                                  cursor: 'pointer',
                                }}
                                title={isFav ? '取消常用收藏' : '加入常用收藏'}
                              >
                                <Heart size={11.5} fill={isFav ? '#f43f5e' : 'none'} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleOpenCloneModal(preset, e)}
                                className="ghost"
                                style={{ padding: '2px 4px', color: '#c084fc', borderRadius: 4, cursor: 'pointer' }}
                                title="复制并可视化编辑为新模板（可改配色/排版绑定/号码）"
                              >
                                <Copy size={11.5} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleExportSinglePreset(preset, e)}
                                className="ghost"
                                style={{ padding: '2px 4px', color: '#38bdf8', borderRadius: 4, cursor: 'pointer' }}
                                title="导出单套模板 (.json)"
                              >
                                <Download size={11.5} />
                              </button>
                              {isCustom && (
                                <>
                                  <button
                                    type="button"
                                    onClick={(e) => handleOpenEditModal(preset, e)}
                                    className="ghost"
                                    style={{ padding: '2px 4px', color: '#7dd3fc', borderRadius: 4, cursor: 'pointer' }}
                                    title="在画廊中直接编辑模板（适用排版、封面标题与邀约卡）"
                                  >
                                    <SlidersHorizontal size={11.5} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => handleRenamePreset(preset, e)}
                                    className="ghost"
                                    style={{ padding: '2px 4px', color: '#94a3b8', borderRadius: 4, cursor: 'pointer' }}
                                    title="重命名"
                                  >
                                    <Edit2 size={11.5} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => handleDeletePreset(preset, e)}
                                    className="ghost"
                                    style={{ padding: '2px 4px', color: '#f87171', borderRadius: 4, cursor: 'pointer' }}
                                    title="删除此预设"
                                  >
                                    <Trash2 size={11.5} />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {/* 底部操作行 */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 'auto' }}>
                            <button
                              type="button"
                              onClick={() => handleApplyToCurrent(preset)}
                              style={{
                                flex: 1,
                                height: 27,
                                borderRadius: 6,
                                background: isCurrentRowPreset ? '#0284c7' : '#2563eb',
                                border: 'none',
                                color: '#ffffff',
                                fontSize: 11,
                                fontWeight: 600,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 4,
                              }}
                              title={`应用到当前任务 #${activeRowIdx + 1}`}
                            >
                              {copiedId === preset.id ? <Check size={12} /> : <CheckCircle2 size={12} />}
                              <span>
                                {copiedId === preset.id
                                  ? '已应用'
                                  : applyMode === 'geometryOnly'
                                  ? '套位置尺寸'
                                  : '应用到当前'}
                              </span>
                            </button>

                            {selectedRowIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleApplyToSelection(preset)}
                                style={{
                                  height: 27,
                                  padding: '0 7px',
                                  borderRadius: 6,
                                  background: 'rgba(56, 189, 248, 0.12)',
                                  border: '1px solid rgba(56, 189, 248, 0.32)',
                                  color: '#7dd3fc',
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                                title={`批量应用到已勾选的 ${selectedRowIds.length} 条任务`}
                              >
                                勾选({selectedRowIds.length})
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleApplyToAll(preset)}
                              style={{
                                height: 27,
                                padding: '0 7px',
                                borderRadius: 6,
                                background: 'rgba(255,255,255,0.04)',
                                border: '1px solid rgba(255,255,255,0.12)',
                                color: '#cbd5e1',
                                fontSize: 10.5,
                                cursor: 'pointer',
                              }}
                              title={`覆盖应用到本批次全部 ${currentTab.rows.length} 条任务`}
                            >
                              全部
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSetDefault(preset)}
                              style={{
                                width: 27,
                                height: 27,
                                padding: 0,
                                borderRadius: 6,
                                background: isDefault ? 'rgba(251, 191, 36, 0.18)' : 'rgba(255,255,255,0.04)',
                                border: isDefault
                                  ? '1px solid rgba(251, 191, 36, 0.45)'
                                  : '1px solid rgba(255,255,255,0.12)',
                                color: isDefault ? '#fbbf24' : '#94a3b8',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                              title="设为本工程默认预设"
                            >
                              <Star size={12} fill={isDefault ? '#fbbf24' : 'none'} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* 文字样式模板网格（按左侧风格系列筛选） */
              <div
                ref={gridScrollRef}
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  padding: '14px 16px',
                }}
              >
                {allTextStyles.length === 0 ? (
                  <div
                    style={{
                      padding: '64px 20px',
                      textAlign: 'center',
                      color: '#64748b',
                      fontSize: 13,
                    }}
                  >
                    当前分类下暂无匹配的文字样式模板。
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                      gap: 12,
                      alignItems: 'start',
                    }}
                  >
                    {allTextStyles.map((tpl) => {
                      const isCustomStyle = !tpl.isBuiltin;
                      const isJustApplied = copiedId === tpl.id;
                      const sgMeta = getPresetStyleGroupMeta(tpl.styleGroup);
                      return (
                        <div
                          key={tpl.id}
                          onClick={() => handleApplyTextStyleTemplate(tpl)}
                          style={{
                            background: '#13172b',
                            border: isJustApplied
                              ? '1.5px solid #34d399'
                              : isCustomStyle
                              ? '1px solid rgba(168, 85, 247, 0.38)'
                              : '1px solid #232a4c',
                            borderRadius: 11,
                            padding: 10,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                            cursor: 'pointer',
                            minWidth: 0,
                            transition: 'border-color 0.14s ease',
                          }}
                        >
                          <StyleTemplateStagePreview
                            template={tpl}
                            sampleText={effectiveStyleSample}
                          />
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div
                                style={{
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: '#f1f5f9',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={tpl.name}
                              >
                                {tpl.name}
                              </div>
                              {sgMeta && (
                                <div style={{ fontSize: 10, color: sgMeta.accent, marginTop: 2 }}>
                                  {sgMeta.icon} {sgMeta.label}
                                </div>
                              )}
                            </div>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                              {isCustomStyle && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (confirm(`确认删除自定义文字样式「${tpl.name}」？`)) {
                                      deleteTextStyle(tpl.id);
                                    }
                                  }}
                                  className="ghost"
                                  style={{ padding: '3px 5px', color: '#f87171', borderRadius: 4 }}
                                  title="删除自定义样式"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleApplyTextStyleTemplate(tpl);
                                }}
                                style={{
                                  height: 25,
                                  padding: '0 10px',
                                  borderRadius: 5,
                                  border: 'none',
                                  background: isJustApplied ? '#059669' : '#2563eb',
                                  color: '#fff',
                                  fontSize: 11,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                {isJustApplied ? '✔ 已套用' : '套用外观'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ══════════ 底部状态栏 ══════════ */}
        <div
          style={{
            height: 40,
            background: '#13172b',
            borderTop: '1px solid #212748',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 18px',
            fontSize: 11.5,
            color: '#94a3b8',
            flexShrink: 0,
          }}
        >
          <span>
            {galleryTab === 'presets'
              ? '💡 拖动上方时间线可同步查看所有预设在 0~8s 的开头封面与 10s+ 的邀约卡片；也可直接点击卡片底部的迷你进度条跳转。'
              : '💡 点击任意文字样式卡片即可一键替换当前文字图层外观（渐变、磨砂、羽化、边框等），所有卡片均以 2~3 行真实自动适配高度渲染。'}
          </span>
          <button
            type="button"
            onClick={handleClose}
            style={{
              height: 26,
              padding: '0 14px',
              borderRadius: 6,
              background: '#2a3358',
              border: 'none',
              color: '#f8fafc',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            关闭
          </button>
        </div>
      </div>

      {/* 更新模板范围选择（与图层面板共用） */}
      {updateScopeTarget && activeRow && currentTab && (
        <PresetSaveScopeModal
          presetName={updateScopeTarget.name}
          otherCount={
            findRowsUsingPreset(
              currentTab.rows,
              updateScopeTarget.id,
              galleryDefaultPresetId,
              activeRow.id
            ).length
          }
          onIsolate={() => executeUpdatePresetFromCanvas(updateScopeTarget, 'isolateOthers')}
          onSyncAll={() => executeUpdatePresetFromCanvas(updateScopeTarget, 'syncAll')}
          onSaveAsNew={() => {
            setUpdateScopeTarget(null);
            handleSaveCurrentCanvasAsPreset();
          }}
          onClose={() => setUpdateScopeTarget(null)}
        />
      )}

      {/* 画廊内置：简洁模板新建 / 快速可视化编辑 / 复制定制弹窗 */}
      {quickEditorState && (
        <PresetQuickEditorModal
          mode={quickEditorState.mode}
          sourcePreset={quickEditorState.preset}
          layoutChoices={allLayoutChoices}
          currentLayoutChoiceId={currentLayoutChoiceId}
          currentRatio={currentRatio}
          userCategories={userCategories}
          sampleMode={sampleMode}
          currentRowTitle={currentRowTitle}
          onSave={handleSaveQuickEditor}
          onClose={() => setQuickEditorState(null)}
        />
      )}
    </div>
  );
};
