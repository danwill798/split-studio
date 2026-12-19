import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import {
  Preset,
  TextCardLayer,
  Row,
  TabRandomAssignConfig,
  CanvasRatio,
  PhoneGroupPreset,
  MediaGender,
  MediaGenderEntry,
} from '../../../shared/types.js';
import { ensureMediaGenders, summarizeGenderCounts } from '../../ai/genderDetect.js';
import { isBuiltinPreset, BUILTIN_STYLE_GROUPS, getPresetStyleGroupMeta } from '../../../shared/defaults.js';
import * as api from '../../api/index.js';
import {
  X,
  Sparkles,
  Check,
  CheckSquare,
  Square,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  ArrowLeft,
  ArrowRight,
  GripVertical,
  Layers,
  Shuffle,
  RotateCw,
  Boxes,
  HelpCircle,
  Folder,
  FileVideo,
  Plus,
  Trash2,
  Video,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  Film,
  Grid,
  Search,
  Phone,
  Pencil,
  Save,
  LayoutGrid,
  List,
  Maximize2,
  Clock,
} from 'lucide-react';
import {
  parsePhoneLines,
  reversePhoneLines,
  parseInlinePhoneGroups,
  generatePhoneGroupSequence,
  applyPhoneGroupToRow,
  preserveExistingPhonesOnPresetSwitch,
} from '../../../shared/phone-groups.js';
import {
  getPresetTopicFolders,
  isPresetInTopicFolder,
  loadBuiltinPresetFolderMap,
} from '../../../shared/preset-folders.js';
import {
  analyzePresetLayoutCoverage,
  assignPresetsByRowLayout,
  buildLayoutPatchFromPreset,
  detectRowLayoutChoiceId,
  findAutoSelectPresetIdsForLayouts,
  getRowEffectiveRatio,
  PRESET_SPLIT_COUNT_FILTERS,
  getPresetSplitBucket,
  PresetPreviewSpec,
  resolvePresetLayoutBinding,
  resolvePresetPreviewSpec,
  RowLayoutTargetMeta,
} from '../../../shared/preset-layout-binding.js';
import {
  BatchPresetGalleryOverlay,
  BatchPresetGridCards,
  BatchPresetHoverPreview,
} from './BatchPresetGalleryPicker.js';
import { MainVideoRatioPanel } from './MainVideoRatioPanel.js';
import {
  SubVideoSlotKey,
  ALL_SUB_SLOTS,
  SUB_SLOT_LABELS,
  SUB_VIDEO_MEDIA_EXTENSIONS,
  isSubVideoMedia,
  getRequiredSubVideoSlots,
  distributeSubVideosToRows,
  LayoutChoiceItem,
  getAllAvailableLayoutChoices,
  generateLayoutSequence,
  buildLayoutAssignRowPatch,
  ALL_CANVAS_RATIOS,
  generateRatioSequence,
  AssignAlgoMode,
} from '../../../shared/batch-assign.js';
import { shuffleAssign } from '../../../shared/cycle-assign.js';
import { getRowLayers } from '../../../shared/row-layers.js';
import { BUILTIN_GRID_PRESETS, getCanvasDimensions } from '../../../shared/layout.js';
import {
  detectRowMirrorAxesRelativeToTemplate,
  mirrorLayersForAxes,
  mirrorLayersForSwap,
  type LayerMirrorAxis,
} from '../../../shared/layer-mirror.js';
import {
  groupLooseFilesByDir,
  mergeMountedGroups,
  removeSingleFileFromPool,
  aggregateSlotPoolsToUnified,
  distributeUnifiedToEmptySlots,
} from '../../../shared/media-pool.js';
import {
  getPresetCategory,
  getPresetStyleGroup,
  getPresetLayoutTag,
  getPresetLayoutMeta,
  PRESET_LAYOUT_TAGS,
  matchesPresetFilter,
  extractPresetTokens,
} from '../../../shared/templates.js';

export const MultiPresetAssignModal: React.FC = () => {
  const {
    dialogs,
    closeDialog,
    presets,
    customGridPresets,
    phoneGroups,
    savePhoneGroup,
    deletePhoneGroup,
    reorderPhoneGroups,
    reloadPhoneGroups,
    project,
    activeTabId,
    selectedRowIds,
    updateRow,
    setTabRandomAssignConfig,
    clearTabSubVideoPools,
    probePaths,
    saveProjectNow,
  } = useStore(
    useShallow((s) => ({
      dialogs: s.dialogs,
      closeDialog: s.closeDialog,
      presets: s.presets,
      customGridPresets: s.customGridPresets,
      phoneGroups: s.phoneGroups,
      savePhoneGroup: s.savePhoneGroup,
      deletePhoneGroup: s.deletePhoneGroup,
      reorderPhoneGroups: s.reorderPhoneGroups,
      reloadPhoneGroups: s.reloadPhoneGroups,
      project: s.project,
      activeTabId: s.activeTabId,
      selectedRowIds: s.selectedRowIds,
      updateRow: s.updateRow,
      setTabRandomAssignConfig: s.setTabRandomAssignConfig,
      clearTabSubVideoPools: s.clearTabSubVideoPools,
      probePaths: s.probePaths,
      saveProjectNow: s.saveProjectNow,
    }))
  );

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rows = currentTab?.rows || [];
  const savedCfg = currentTab?.randomAssignConfig;
  const tabPools = currentTab?.mediaPools;

  // ==========================
  // 1. 作用范围
  // ==========================
  const [scope, setScope] = useState<'selected' | 'all'>(
    selectedRowIds.length > 0 ? 'selected' : 'all'
  );

  // ==========================
  // 2. 三个独立模块的勾选开关与面板展开状态（彻底解耦：折叠面板不等于关闭模块）
  // ==========================
  const [enableLayout, setEnableLayout] = useState(savedCfg?.enableLayout ?? false);
  const [enableSubVideo, setEnableSubVideo] = useState(() => {
    if (savedCfg?.enableSubVideo !== undefined) return savedCfg.enableSubVideo;
    const hasFiles =
      (savedCfg?.subVideoFiles && savedCfg.subVideoFiles.length > 0) ||
      (tabPools?.shortLoop?.files && tabPools.shortLoop.files.length > 0) ||
      (savedCfg?.mainVideoFiles && savedCfg.mainVideoFiles.length > 0);
    return Boolean(hasFiles);
  });
  const [enablePreset, setEnablePreset] = useState(savedCfg?.enablePreset ?? true);
  const [enablePhone, setEnablePhone] = useState(savedCfg?.enablePhone ?? false);

  // 面板展开/折叠状态（独立于 enable*，方便用户折叠卡片节省空间但保留勾选）
  const [openLayout, setOpenLayout] = useState<boolean>(() => savedCfg?.enableLayout ?? false);
  const [openSubVideo, setOpenSubVideo] = useState<boolean>(() => {
    if (savedCfg?.enableSubVideo !== undefined) return savedCfg.enableSubVideo;
    const hasFiles =
      (savedCfg?.subVideoFiles && savedCfg.subVideoFiles.length > 0) ||
      (tabPools?.shortLoop?.files && tabPools.shortLoop.files.length > 0);
    return Boolean(hasFiles);
  });
  const [openPreset, setOpenPreset] = useState<boolean>(() => savedCfg?.enablePreset ?? true);
  const [openPhone, setOpenPhone] = useState<boolean>(() => savedCfg?.enablePhone ?? false);

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const cardLayoutRef = useRef<HTMLDivElement | null>(null);
  const cardVideoRef = useRef<HTMLDivElement | null>(null);
  const cardPresetRef = useRef<HTMLDivElement | null>(null);
  const cardPhoneRef = useRef<HTMLDivElement | null>(null);

  // ==========================
  // 模块 1：画面布局与画布比例混排状态
  // ==========================
  const mergedCustomGridPresets = useMemo(() => {
    const map = new Map<string, NonNullable<typeof customGridPresets>[number]>();
    for (const gp of customGridPresets || []) {
      if (gp?.id) map.set(gp.id, gp);
    }
    for (const gp of project.customGridPresets || []) {
      if (gp?.id && !map.has(gp.id)) map.set(gp.id, gp);
    }
    return Array.from(map.values());
  }, [customGridPresets, project.customGridPresets]);

  const allLayoutChoices = useMemo(() => {
    return getAllAvailableLayoutChoices(mergedCustomGridPresets);
  }, [mergedCustomGridPresets]);

  const validLayoutIdSet = useMemo(
    () => new Set(allLayoutChoices.map((c) => c.id)),
    [allLayoutChoices]
  );

  const [selectedLayoutIds, setSelectedLayoutIds] = useState<string[]>(() => {
    const raw = savedCfg?.selectedLayoutIds || [
      'basic:split2',
      'basic:split3',
      'basic:duet',
      'basic:pip',
    ];
    return raw.filter((id) => validLayoutIdSet.has(id));
  });

  // 当可选布局列表变化（例如全局自定义布局加载完成或精简内置模板后）自动过滤失效旧 ID
  useEffect(() => {
    setSelectedLayoutIds((prev) => {
      const cleaned = prev.filter((id) => validLayoutIdSet.has(id));
      return cleaned.length === prev.length ? prev : cleaned;
    });
  }, [validLayoutIdSet]);
  const [selectedRatios, setSelectedRatios] = useState<CanvasRatio[]>(
    savedCfg?.selectedRatios || []
  );
  const [followLayoutRatio, setFollowLayoutRatio] = useState<boolean>(
    savedCfg?.followLayoutRatio ?? true
  );
  const [autoSquareForDuet, setAutoSquareForDuet] = useState<boolean>(
    savedCfg?.autoSquareForDuet ?? false
  );
  const [randomSwapMainSub, setRandomSwapMainSub] = useState<boolean>(
    savedCfg?.randomSwapMainSub ?? false
  );
  // 主副互换时图层是否同步对称（默认开启）
  const [mirrorLayersOnSwap, setMirrorLayersOnSwap] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('split-studio.mirrorLayersOnSwap') !== '0';
    } catch {
      return true;
    }
  });
  const [layoutAlgoMode, setLayoutAlgoMode] = useState<AssignAlgoMode>(
    (savedCfg?.layoutAlgoMode as AssignAlgoMode) || 'shuffle'
  );
  const [layoutChunkSize, setLayoutChunkSize] = useState<number>(savedCfg?.layoutChunkSize ?? 3);

  // ==========================
  // 模块 2：主/副视频批量随机填充与混排状态（严格记忆当前表格的挂载池与文件夹）
  // ==========================
  const [includeMainVideo, setIncludeMainVideo] = useState<boolean>(
    savedCfg?.includeMainVideo ?? false
  );
  const [mainVideoMode, setMainVideoMode] = useState<'shared' | 'shuffle_existing' | 'dedicated'>(
    savedCfg?.mainVideoMode || 'shared'
  );
  const [mainVideoRatioMode, setMainVideoRatioMode] = useState<'file' | 'folder'>(
    savedCfg?.mainVideoRatioMode || 'file'
  );
  const [mainVideoRatios, setMainVideoRatios] = useState<Record<string, number>>(
    savedCfg?.mainVideoRatios || {}
  );
  const [mainVideoFiles, setMainVideoFiles] = useState<string[]>(() => {
    if (savedCfg?.mainVideoFiles && savedCfg.mainVideoFiles.length > 0) {
      return savedCfg.mainVideoFiles;
    }
    if (tabPools?.longVideo?.files && tabPools.longVideo.files.length > 0) {
      return tabPools.longVideo.files;
    }
    return [];
  });
  const [mainMountedFolders, setMainMountedFolders] = useState<api.ScannedFolderGroup[]>(() => {
    if (savedCfg?.mainMountedFolders && savedCfg.mainMountedFolders.length > 0) {
      return savedCfg.mainMountedFolders;
    }
    if (tabPools?.longVideo?.folders && tabPools.longVideo.folders.length > 0) {
      return tabPools.longVideo.folders;
    }
    if (tabPools?.longVideo?.files?.length) {
      if (tabPools.longVideo.folderPath) {
        return [
          {
            folderPath: tabPools.longVideo.folderPath,
            folderName: tabPools.longVideo.folderPath.split(/[\\/]/).pop() || '1号主视频文件夹',
            files: tabPools.longVideo.files,
            sourceType: 'folder',
          },
        ];
      }
      return groupLooseFilesByDir(tabPools.longVideo.files);
    }
    return [];
  });
  const [isDraggingMainSlot, setIsDraggingMainSlot] = useState(false);

  const [subPoolMode, setSubPoolMode] = useState<'unified' | 'perSlot'>(
    savedCfg?.subPoolMode || 'unified'
  );
  const [subVideoFiles, setSubVideoFiles] = useState<string[]>(() => {
    if (savedCfg?.subVideoFiles && savedCfg.subVideoFiles.length > 0) {
      return savedCfg.subVideoFiles;
    }
    if (tabPools?.shortLoop?.files && tabPools.shortLoop.files.length > 0) {
      return tabPools.shortLoop.files;
    }
    return [];
  });
  const [mountedFolders, setMountedFolders] = useState<api.ScannedFolderGroup[]>(() => {
    if (savedCfg?.mountedFolders && savedCfg.mountedFolders.length > 0) {
      return savedCfg.mountedFolders;
    }
    if (tabPools?.shortLoop?.folders && tabPools.shortLoop.folders.length > 0) {
      return tabPools.shortLoop.folders;
    }
    if (tabPools?.shortLoop?.files?.length) {
      if (tabPools.shortLoop.folderPath) {
        return [
          {
            folderPath: tabPools.shortLoop.folderPath,
            folderName:
              tabPools.shortLoop.folderPath.split(/[\\/]/).pop() || '副视频文件夹',
            files: tabPools.shortLoop.files,
            sourceType: 'folder',
          },
        ];
      }
      return groupLooseFilesByDir(tabPools.shortLoop.files);
    }
    return [];
  });
  const [slotFiles, setSlotFiles] = useState<Record<SubVideoSlotKey, string[]>>(() => {
    const res: Record<SubVideoSlotKey, string[]> = {
      shortLoop: [],
      shortLoopRight: [],
      shortLoop3: [],
      shortLoop4: [],
      shortLoop5: [],
      shortLoop6: [],
      shortLoop7: [],
      shortLoop8: [],
      shortLoop9: [],
    };
    if (savedCfg?.slotFiles) {
      for (const k of ALL_SUB_SLOTS) {
        if (savedCfg.slotFiles[k]) res[k] = savedCfg.slotFiles[k];
      }
    } else if (tabPools) {
      for (const k of ALL_SUB_SLOTS) {
        if (tabPools[k]?.files) res[k] = tabPools[k].files;
      }
    }
    return res;
  });
  const [slotFolders, setSlotFolders] = useState<Record<SubVideoSlotKey, api.ScannedFolderGroup[]>>(() => {
    const res: Record<SubVideoSlotKey, api.ScannedFolderGroup[]> = {
      shortLoop: [],
      shortLoopRight: [],
      shortLoop3: [],
      shortLoop4: [],
      shortLoop5: [],
      shortLoop6: [],
      shortLoop7: [],
      shortLoop8: [],
      shortLoop9: [],
    };
    if (savedCfg?.slotFolders) {
      for (const k of ALL_SUB_SLOTS) {
        if (savedCfg.slotFolders[k]) res[k] = savedCfg.slotFolders[k];
      }
    } else if (tabPools) {
      for (const k of ALL_SUB_SLOTS) {
        const mp = tabPools[k];
        if (mp?.folderPath && mp.files?.length) {
          res[k] = [
            {
              folderPath: mp.folderPath,
              folderName: mp.folderPath.split(/[\\/]/).pop() || `${k}文件夹`,
              files: mp.files,
            },
          ];
        }
      }
    }
    return res;
  });
  const [isDraggingSubVideo, setIsDraggingSubVideo] = useState(false);
  const [draggingSlotKey, setDraggingSlotKey] = useState<SubVideoSlotKey | null>(null);
  const [isScanningDrop, setIsScanningDrop] = useState(false);
  const [fillMode, setFillMode] = useState<'overwrite' | 'fillEmptyOnly'>(
    savedCfg?.fillMode || 'overwrite'
  );
  const [clearUnusedSlots, setClearUnusedSlots] = useState<boolean>(
    savedCfg?.clearUnusedSlots ?? true
  );
  const [sameGenderPairing, setSameGenderPairing] = useState<boolean>(
    Boolean(savedCfg?.sameGenderPairing)
  );
  const [genderCache, setGenderCache] = useState<Record<string, MediaGenderEntry>>({});
  const [genderScanProgress, setGenderScanProgress] = useState<{ done: number; total: number } | null>(null);
  const [showGenderReview, setShowGenderReview] = useState(false);
  const genderScanAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => genderScanAbortRef.current?.abort(), []);
  const [batchTrimMode, setBatchTrimMode] = useState<'none' | 'skip2' | 'first5' | 'custom'>(
    savedCfg?.batchTrimMode || 'none'
  );
  const [batchTrimStart, setBatchTrimStart] = useState<number>(savedCfg?.batchTrimStart ?? 2);
  const [batchTrimEnd, setBatchTrimEnd] = useState<number | null>(savedCfg?.batchTrimEnd ?? null);

  // 收集当前项目已知目录作为浏览器拖拽反查的高优提示目录
  const hintDirs = useMemo(() => {
    const dirs = new Set<string>();
    for (const r of rows) {
      for (const k of ['longVideo', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'bgm'] as const) {
        const v = (r as any)[k];
        if (v && typeof v === 'string' && v.trim()) {
          dirs.add(v.trim());
        }
      }
    }
    if (currentTab?.mediaPools) {
      Object.values(currentTab.mediaPools).forEach((mp) => {
        if (mp?.folderPath) dirs.add(mp.folderPath);
        if (mp?.files?.[0]) dirs.add(mp.files[0]);
      });
    }
    return Array.from(dirs);
  }, [rows, currentTab?.mediaPools]);

  const totalPerSlotCount = useMemo(() => {
    return ALL_SUB_SLOTS.reduce((acc, k) => acc + (slotFiles[k]?.length || 0), 0);
  }, [slotFiles]);
  const activeSubVideoCount = subPoolMode === 'unified' ? subVideoFiles.length : totalPerSlotCount;
  const existingMainVideoCount = useMemo(
    () => rows.filter((r) => Boolean(r.longVideo && r.longVideo.trim())).length,
    [rows]
  );

  // ==========================
  // 模块 3：覆层预设轮配状态
  // ==========================
  const [presetKeyword, setPresetKeyword] = useState('');
  const [presetCategoryFilter, setPresetCategoryFilter] = useState<string>('all');
  const [presetLayoutFilter, setPresetLayoutFilter] = useState<string>('all');
  const [presetRatioFilter, setPresetRatioFilter] = useState<'all' | '9:16' | '1:1' | '4:5' | '16:9'>('all');
  const [presetViewMode, setPresetViewMode] = useState<'gallery' | 'list'>(() => {
    try {
      const saved = window.localStorage.getItem('split-studio.batchPresetViewMode');
      return saved === 'list' ? 'list' : 'gallery';
    } catch {
      return 'gallery';
    }
  });
  const [presetPreviewTime, setPresetPreviewTime] = useState<number>(2);
  const [hoveredPresetId, setHoveredPresetId] = useState<string | null>(null);
  const [showPresetGalleryOverlay, setShowPresetGalleryOverlay] = useState<boolean>(false);

  const togglePresetViewMode = (mode: 'gallery' | 'list') => {
    setPresetViewMode(mode);
    try {
      window.localStorage.setItem('split-studio.batchPresetViewMode', mode);
    } catch {
      // ignore storage errors
    }
  };

  const presetPreviewSpecById = useMemo(() => {
    const map = new Map<string, PresetPreviewSpec>();
    for (const p of presets) {
      map.set(p.id, resolvePresetPreviewSpec(p, allLayoutChoices));
    }
    return map;
  }, [presets, allLayoutChoices]);

  const selectedLayoutTags = useMemo(() => {
    const tags = new Set<string>();
    for (const choice of allLayoutChoices) {
      if (selectedLayoutIds.includes(choice.id)) {
        if (choice.layout === 'grid') tags.add('grid');
        else if (choice.layout === 'split2') tags.add('split2');
        else if (choice.layout === 'split3') tags.add('split3');
        else if (choice.layout === 'duet') tags.add('duet');
        else if (choice.layout === 'pip') tags.add('pip');
      }
    }
    return tags;
  }, [allLayoutChoices, selectedLayoutIds]);

  const builtinFolderMap = useMemo(
    () => loadBuiltinPresetFolderMap(),
    [presets, dialogs.multiPresetAssign]
  );

  const presetCategories = useMemo(() => {
    const cats = new Set<string>();
    for (const p of presets) {
      const c = getPresetCategory(p);
      if (c && c !== '未分类') cats.add(c);
      for (const f of getPresetTopicFolders(p, builtinFolderMap)) {
        cats.add(f);
      }
    }
    return Array.from(cats).sort();
  }, [presets, builtinFolderMap]);

  const filteredPresets = useMemo(() => {
    const tokens = extractPresetTokens(presetKeyword);

    return presets.filter((p) => {
      if (!matchesPresetFilter(p, presetKeyword)) {
        return false;
      }

      const pCat = getPresetCategory(p);
      const isCustom = !isBuiltinPreset(p);

      if (presetCategoryFilter === 'custom') {
        if (!isCustom) return false;
      } else if (presetCategoryFilter === 'system') {
        if (isCustom) return false;
      } else if (presetCategoryFilter.startsWith('style:')) {
        const targetStyle = presetCategoryFilter.slice('style:'.length);
        if (isCustom || getPresetStyleGroup(p) !== targetStyle) return false;
      } else if (presetCategoryFilter !== 'all') {
        const hasExplicitOtherCat = tokens.some((t) =>
          presetCategories.some((c) => c !== presetCategoryFilter && c.toLowerCase().includes(t))
        );
        const matchesCat =
          pCat === presetCategoryFilter ||
          isPresetInTopicFolder(p, presetCategoryFilter, builtinFolderMap);
        if (!hasExplicitOtherCat && !matchesCat) {
          return false;
        }
      }

      const spec = presetPreviewSpecById.get(p.id);
      if (presetRatioFilter !== 'all') {
        const effRatio = spec?.canvasRatio || '9:16';
        if (effRatio !== presetRatioFilter) return false;
      }

      const pTag = getPresetLayoutTag(p);
      const pBucket = getPresetSplitBucket(p, spec);
      if (presetLayoutFilter === 'auto_match') {
        if (!selectedLayoutTags.has(pTag) && pTag !== 'all') {
          return false;
        }
      } else if (presetLayoutFilter !== 'all') {
        if (pBucket !== presetLayoutFilter) {
          return false;
        }
      }

      return true;
    });
  }, [presets, presetKeyword, presetCategoryFilter, presetLayoutFilter, presetRatioFilter, presetPreviewSpecById, selectedLayoutTags, presetCategories, builtinFolderMap]);

  const [selectedPresetIds, setSelectedPresetIds] = useState<string[]>(
    savedCfg?.selectedPresetIds || []
  );
  const selectedPresetOrderMap = useMemo(
    () => new Map(selectedPresetIds.map((id, i) => [id, i])),
    [selectedPresetIds]
  );
  const [presetAlgoMode, setPresetAlgoMode] = useState<AssignAlgoMode>(
    (savedCfg?.presetAlgoMode as AssignAlgoMode) || 'cycle'
  );
  const [presetChunkSize, setPresetChunkSize] = useState<number>(savedCfg?.presetChunkSize ?? 5);
  const [matchPresetByLayout, setMatchPresetByLayout] = useState<boolean>(
    savedCfg?.matchPresetByLayout ?? true
  );

  // ==========================
  // 模块 4：号码组批量配发与多号轮配状态
  // ==========================
  const [phoneSourceMode, setPhoneSourceMode] = useState<'groups' | 'inline'>(
    savedCfg?.phoneSourceMode || 'groups'
  );
  const [selectedPhoneGroupIds, setSelectedPhoneGroupIds] = useState<string[]>(
    savedCfg?.selectedPhoneGroupIds || []
  );
  const [phoneInlineText, setPhoneInlineText] = useState<string>(savedCfg?.phoneInlineText || '');
  const [phoneAlgoMode, setPhoneAlgoMode] = useState<AssignAlgoMode>(
    (savedCfg?.phoneAlgoMode as AssignAlgoMode) || 'shuffle'
  );
  const [phoneChunkSize, setPhoneChunkSize] = useState<number>(savedCfg?.phoneChunkSize ?? 5);
  const [phoneApplyInviteText, setPhoneApplyInviteText] = useState<boolean>(
    savedCfg?.phoneApplyInviteText ?? false
  );
  const [editingPhoneGroup, setEditingPhoneGroup] = useState<{
    id?: string;
    name: string;
    phones: string;
    inviteText: string;
  } | null>(null);
  const [isSavingPhoneGroup, setIsSavingPhoneGroup] = useState(false);
  const [draggingPhoneGroupId, setDraggingPhoneGroupId] = useState<string | null>(null);
  const [dragOverPhoneGroupId, setDragOverPhoneGroupId] = useState<string | null>(null);
  const [draggingPresetId, setDraggingPresetId] = useState<string | null>(null);
  const [dragOverPresetId, setDragOverPresetId] = useState<string | null>(null);

  const selectedPhoneOrderMap = useMemo(
    () => new Map(selectedPhoneGroupIds.map((id, i) => [id, i])),
    [selectedPhoneGroupIds]
  );

  /** 将已选预设按勾选顺序置顶显示，未勾选保留在下方，使 ↑ / ↓ 与拖拽真正移动视觉行且徽章 1..N 递增 */
  const orderedFilteredPresets = useMemo(() => {
    const selectedRank = new Map(selectedPresetIds.map((id, i) => [id, i]));
    const checked: Preset[] = [];
    const unchecked: Preset[] = [];
    for (const p of filteredPresets) {
      if (selectedRank.has(p.id)) checked.push(p);
      else unchecked.push(p);
    }
    checked.sort((a, b) => (selectedRank.get(a.id) ?? 0) - (selectedRank.get(b.id) ?? 0));
    return [...checked, ...unchecked];
  }, [filteredPresets, selectedPresetIds]);

  const orderedSelectedPresetsInView = useMemo(
    () => orderedFilteredPresets.filter((p) => selectedPresetOrderMap.has(p.id)),
    [orderedFilteredPresets, selectedPresetOrderMap]
  );

  // 打开弹窗时记录初始配置的快照，点击底部「取消」时恢复而不落盘脏修改
  const modalOpenSnapshotRef = useRef<{
    tabId: string;
    cfg: TabRandomAssignConfig | undefined;
  } | null>(null);

  const parsedInlinePhoneGroups = useMemo(
    () => parseInlinePhoneGroups(phoneInlineText),
    [phoneInlineText]
  );

  const selectedPhoneGroups = useMemo(() => {
    const map = new Map(phoneGroups.map((g) => [g.id, g]));
    return selectedPhoneGroupIds
      .map((id) => map.get(id))
      .filter((g): g is PhoneGroupPreset => Boolean(g));
  }, [phoneGroups, selectedPhoneGroupIds]);

  const activePhoneGroups = useMemo(
    () => (phoneSourceMode === 'inline' ? parsedInlinePhoneGroups : selectedPhoneGroups),
    [phoneSourceMode, parsedInlinePhoneGroups, selectedPhoneGroups]
  );

  const syncToTab = useCallback(
    (patch: Partial<TabRandomAssignConfig>) => {
      setTabRandomAssignConfig(patch, activeTabId);
    },
    [setTabRandomAssignConfig, activeTabId]
  );

  const prevTabIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!dialogs.multiPresetAssign) {
      modalOpenSnapshotRef.current = null;
      return;
    }
    if (!modalOpenSnapshotRef.current || modalOpenSnapshotRef.current.tabId !== activeTabId) {
      const snapTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
      modalOpenSnapshotRef.current = {
        tabId: activeTabId,
        cfg: snapTab?.randomAssignConfig ? structuredClone(snapTab.randomAssignConfig) : undefined,
      };
    }
    setScope(selectedRowIds.length > 0 ? 'selected' : 'all');
    void reloadPhoneGroups();

    if (prevTabIdRef.current === activeTabId) return;
    prevTabIdRef.current = activeTabId;

    const cur = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
    const cfg = cur?.randomAssignConfig;
    const mp = cur?.mediaPools;

    if (cfg?.enableLayout !== undefined) {
      setEnableLayout(cfg.enableLayout);
      setOpenLayout(cfg.enableLayout);
    }
    if (cfg?.enablePreset !== undefined) {
      setEnablePreset(cfg.enablePreset);
      setOpenPreset(cfg.enablePreset);
    }
    if (cfg?.enablePhone !== undefined) {
      setEnablePhone(cfg.enablePhone);
      setOpenPhone(cfg.enablePhone);
    }
    if (cfg?.phoneSourceMode) setPhoneSourceMode(cfg.phoneSourceMode);
    if (cfg?.selectedPhoneGroupIds) setSelectedPhoneGroupIds(cfg.selectedPhoneGroupIds);
    if (cfg?.phoneInlineText !== undefined) setPhoneInlineText(cfg.phoneInlineText);
    if (cfg?.phoneAlgoMode) setPhoneAlgoMode(cfg.phoneAlgoMode as AssignAlgoMode);
    if (cfg?.phoneChunkSize) setPhoneChunkSize(cfg.phoneChunkSize);
    if (cfg?.phoneApplyInviteText !== undefined) setPhoneApplyInviteText(cfg.phoneApplyInviteText);
    if (cfg?.selectedLayoutIds) {
      setSelectedLayoutIds(cfg.selectedLayoutIds.filter((id) => validLayoutIdSet.has(id)));
    }
    if (cfg?.selectedRatios) setSelectedRatios(cfg.selectedRatios);
    else setSelectedRatios([]);
    if (cfg?.followLayoutRatio !== undefined) setFollowLayoutRatio(cfg.followLayoutRatio);
    else setFollowLayoutRatio(true);
    if (cfg?.autoSquareForDuet !== undefined) setAutoSquareForDuet(cfg.autoSquareForDuet);
    else setAutoSquareForDuet(false);
    if (cfg?.randomSwapMainSub !== undefined) setRandomSwapMainSub(cfg.randomSwapMainSub);
    else setRandomSwapMainSub(false);
    if (cfg?.layoutAlgoMode) setLayoutAlgoMode(cfg.layoutAlgoMode as AssignAlgoMode);
    if (cfg?.layoutChunkSize) setLayoutChunkSize(cfg.layoutChunkSize);

    if (cfg?.includeMainVideo !== undefined) setIncludeMainVideo(cfg.includeMainVideo);
    else setIncludeMainVideo(false);
    if (cfg?.mainVideoMode) setMainVideoMode(cfg.mainVideoMode);
    else setMainVideoMode('shared');

    let mFiles: string[] = cfg?.mainVideoFiles || [];
    let mFolders: api.ScannedFolderGroup[] = cfg?.mainMountedFolders || [];
    if (mFiles.length === 0 && mp?.longVideo?.files?.length) {
      mFiles = mp.longVideo.files;
      if (mp.longVideo.folders?.length) {
        mFolders = mp.longVideo.folders;
      } else if (mp.longVideo.folderPath) {
        mFolders = [
          {
            folderPath: mp.longVideo.folderPath,
            folderName: mp.longVideo.folderPath.split(/[\\/]/).pop() || '1号主视频文件夹',
            files: mFiles,
            sourceType: 'folder',
          },
        ];
      } else {
        mFolders = groupLooseFilesByDir(mFiles);
      }
    }
    setMainVideoFiles(mFiles);
    setMainMountedFolders(mFolders);
    setMainVideoRatioMode(cfg?.mainVideoRatioMode || 'file');
    setMainVideoRatios(cfg?.mainVideoRatios || {});

    if (cfg?.selectedPresetIds && cfg.selectedPresetIds.length > 0) {
      setSelectedPresetIds(cfg.selectedPresetIds);
    } else if (presets.length > 0) {
      setSelectedPresetIds(presets.map((p) => p.id));
    }
    if (cfg?.presetAlgoMode) setPresetAlgoMode(cfg.presetAlgoMode as AssignAlgoMode);
    if (cfg?.presetChunkSize) setPresetChunkSize(cfg.presetChunkSize);
    if (cfg?.matchPresetByLayout !== undefined) setMatchPresetByLayout(cfg.matchPresetByLayout);
    else setMatchPresetByLayout(true);
    if (cfg?.subPoolMode) setSubPoolMode(cfg.subPoolMode);
    if (cfg?.fillMode) setFillMode(cfg.fillMode);
    if (cfg?.clearUnusedSlots !== undefined) setClearUnusedSlots(cfg.clearUnusedSlots);
    if (cfg?.sameGenderPairing !== undefined) setSameGenderPairing(cfg.sameGenderPairing);
    api.fetchMediaGenderCache().then((entries) => setGenderCache(entries)).catch(() => {});
    if (cfg?.batchTrimMode) setBatchTrimMode(cfg.batchTrimMode);
    if (cfg?.batchTrimStart !== undefined) setBatchTrimStart(cfg.batchTrimStart);
    if (cfg?.batchTrimEnd !== undefined) setBatchTrimEnd(cfg.batchTrimEnd);

    // 恢复副视频素材池
    let uFiles: string[] = cfg?.subVideoFiles || [];
    let uFolders: api.ScannedFolderGroup[] = cfg?.mountedFolders || [];
    if (uFiles.length === 0 && mp?.shortLoop?.files?.length) {
      uFiles = mp.shortLoop.files;
      if (mp.shortLoop.folders?.length) {
        uFolders = mp.shortLoop.folders;
      } else if (mp.shortLoop.folderPath) {
        uFolders = [
          {
            folderPath: mp.shortLoop.folderPath,
            folderName: mp.shortLoop.folderPath.split(/[\\/]/).pop() || '副视频文件夹',
            files: uFiles,
            sourceType: 'folder',
          },
        ];
      } else {
        uFolders = groupLooseFilesByDir(uFiles);
      }
    }

    const sFiles: Record<SubVideoSlotKey, string[]> = {
      shortLoop: [],
      shortLoopRight: [],
      shortLoop3: [],
      shortLoop4: [],
      shortLoop5: [],
      shortLoop6: [],
      shortLoop7: [],
      shortLoop8: [],
      shortLoop9: [],
    };
    const sFolders: Record<SubVideoSlotKey, api.ScannedFolderGroup[]> = {
      shortLoop: [],
      shortLoopRight: [],
      shortLoop3: [],
      shortLoop4: [],
      shortLoop5: [],
      shortLoop6: [],
      shortLoop7: [],
      shortLoop8: [],
      shortLoop9: [],
    };
    for (const k of ALL_SUB_SLOTS) {
      if (cfg?.slotFiles?.[k]?.length) {
        sFiles[k] = cfg.slotFiles[k];
      } else if (mp?.[k]?.files?.length) {
        sFiles[k] = mp[k].files;
      }
      if (cfg?.slotFolders?.[k]?.length) {
        sFolders[k] = cfg.slotFolders[k];
      } else if (mp?.[k]?.folders?.length) {
        sFolders[k] = mp[k].folders!;
      } else if (mp?.[k]?.files?.length) {
        sFolders[k] = mp[k].folderPath
          ? [
              {
                folderPath: mp[k].folderPath!,
                folderName: mp[k].folderPath!.split(/[\\/]/).pop() || `${k}文件夹`,
                files: mp[k].files,
                sourceType: 'folder',
              },
            ]
          : groupLooseFilesByDir(mp[k].files);
      }
    }

    if ((cfg?.subPoolMode ?? 'unified') === 'unified' && uFiles.length === 0) {
      const aggregated = aggregateSlotPoolsToUnified(ALL_SUB_SLOTS, sFolders, sFiles);
      if (aggregated.files.length > 0) {
        uFiles = aggregated.files;
        uFolders = aggregated.folders;
      }
    }

    setSubVideoFiles(uFiles);
    setMountedFolders(uFolders);
    setSlotFiles(sFiles);
    setSlotFolders(sFolders);

    const hasAnyFiles =
      uFiles.length > 0 || mFiles.length > 0 || ALL_SUB_SLOTS.some((k) => sFiles[k]?.length > 0);
    if (cfg?.enableSubVideo !== undefined) {
      setEnableSubVideo(cfg.enableSubVideo);
      setOpenSubVideo(cfg.enableSubVideo);
    } else if (hasAnyFiles) {
      setEnableSubVideo(true);
      setOpenSubVideo(true);
    }
  }, [dialogs.multiPresetAssign, activeTabId, presets]);

  // 目标任务行（自动跳过已手动锁死的任务 row.locked）
  const targetRows = useMemo(() => {
    const base =
      scope === 'selected' && selectedRowIds.length > 0
        ? rows.filter((r) => selectedRowIds.includes(r.id))
        : rows;
    return base.filter((r) => !r.locked);
  }, [scope, rows, selectedRowIds]);

  const selectedPresetObjs = useMemo(() => {
    const map = new Map(presets.map((p) => [p.id, p]));
    return selectedPresetIds
      .map((id) => map.get(id))
      .filter((p): p is Preset => Boolean(p));
  }, [presets, selectedPresetIds]);

  // 保持已选号码组编号 1..N 与列表实际视觉顺序严格一致
  useEffect(() => {
    if (phoneGroups.length === 0 || selectedPhoneGroupIds.length <= 1) return;
    const rank = new Map(phoneGroups.map((g, i) => [g.id, i]));
    const aligned = [...selectedPhoneGroupIds].sort(
      (a, b) => (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER)
    );
    const same =
      aligned.length === selectedPhoneGroupIds.length &&
      aligned.every((id, idx) => id === selectedPhoneGroupIds[idx]);
    if (!same) {
      setSelectedPhoneGroupIds(aligned);
    }
  }, [phoneGroups, selectedPhoneGroupIds]);

  // 实时计算本次混排涉及的所有 (布局, 画幅) 目标组合，供模块 ③ 一键勾选匹配预设与缺口预警使用
  const previewTargetLayoutSpecs = useMemo(() => {
    const specs: Array<{ layoutChoiceId: string | null; canvasRatio: CanvasRatio }> = [];
    const defaultRatio = currentTab?.canvasRatio || project.defaults.canvasRatio || '9:16';

    if (enableLayout && selectedLayoutIds.length > 0) {
      const choiceMap = new Map(allLayoutChoices.map((c) => [c.id, c]));
      const chosen = selectedLayoutIds
        .map((id) => choiceMap.get(id))
        .filter((c): c is LayoutChoiceItem => Boolean(c));
      for (const c of chosen) {
        if (followLayoutRatio && c.boundCanvasRatio) {
          specs.push({ layoutChoiceId: c.id, canvasRatio: c.boundCanvasRatio });
        } else if (autoSquareForDuet && c.layout === 'duet') {
          specs.push({ layoutChoiceId: c.id, canvasRatio: '1:1' });
        } else if (selectedRatios.length > 0) {
          selectedRatios.forEach((r) => specs.push({ layoutChoiceId: c.id, canvasRatio: r }));
        } else {
          specs.push({ layoutChoiceId: c.id, canvasRatio: defaultRatio });
        }
      }
      return specs;
    }

    for (const r of targetRows) {
      const layoutChoiceId = detectRowLayoutChoiceId(r, currentTab, mergedCustomGridPresets);
      if (enableLayout && selectedRatios.length > 0) {
        selectedRatios.forEach((ratio) => specs.push({ layoutChoiceId, canvasRatio: ratio }));
      } else {
        specs.push({
          layoutChoiceId,
          canvasRatio: getRowEffectiveRatio(r, currentTab, project.defaults),
        });
      }
    }
    return specs;
  }, [
    enableLayout,
    selectedLayoutIds,
    allLayoutChoices,
    followLayoutRatio,
    autoSquareForDuet,
    selectedRatios,
    targetRows,
    currentTab,
    mergedCustomGridPresets,
    project.defaults,
  ]);

  const presetCoverageGaps = useMemo(() => {
    if (!enablePreset || !matchPresetByLayout) return [];
    return analyzePresetLayoutCoverage(
      previewTargetLayoutSpecs,
      selectedPresetObjs,
      presets,
      allLayoutChoices
    );
  }, [
    enablePreset,
    matchPresetByLayout,
    previewTargetLayoutSpecs,
    selectedPresetObjs,
    presets,
    allLayoutChoices,
  ]);

  if (!dialogs.multiPresetAssign) return null;

  const handleSwitchSubPoolMode = (nextMode: 'unified' | 'perSlot') => {
    if (nextMode === subPoolMode) return;
    if (nextMode === 'unified') {
      const aggregated = aggregateSlotPoolsToUnified(ALL_SUB_SLOTS, slotFolders, slotFiles);
      if (aggregated.files.length > 0) {
        setMountedFolders(aggregated.folders);
        setSubVideoFiles(aggregated.files);
        setSubPoolMode('unified');
        syncToTab({
          subPoolMode: 'unified',
          mountedFolders: aggregated.folders,
          subVideoFiles: aggregated.files,
        });
        return;
      }
      setSubPoolMode('unified');
      syncToTab({ subPoolMode: 'unified' });
      return;
    }

    // unified -> perSlot：仅当所有槽位都为空时，自动把统一池中的文件组分配到各槽位；已有槽位则保留原配置
    const dist = distributeUnifiedToEmptySlots(
      ALL_SUB_SLOTS,
      slotFolders,
      slotFiles,
      mountedFolders,
      subVideoFiles
    );
    if (dist.changed) {
      setSlotFolders(dist.slotFolders);
      setSlotFiles(dist.slotFiles);
      setSubPoolMode('perSlot');
      syncToTab({
        subPoolMode: 'perSlot',
        slotFolders: dist.slotFolders,
        slotFiles: dist.slotFiles,
      });
      return;
    }
    setSubPoolMode('perSlot');
    syncToTab({ subPoolMode: 'perSlot' });
  };

  // ==========================
  // 布局与画布比例选择交互
  // ==========================
  const handleToggleLayout = (id: string) => {
    const adding = !selectedLayoutIds.includes(id);
    setSelectedLayoutIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    if (adding && !enableLayout) setEnableLayout(true);
  };

  const handleSelectAllLayouts = () => {
    setSelectedLayoutIds(allLayoutChoices.map((c) => c.id));
  };

  const handleSelectBasicLayoutsOnly = () => {
    setSelectedLayoutIds(allLayoutChoices.filter((c) => c.category === 'basic').map((c) => c.id));
  };

  const handleSelectGridOnly = () => {
    setSelectedLayoutIds(allLayoutChoices.filter((c) => c.category !== 'basic').map((c) => c.id));
  };

  const handleSelectCustomLayoutsOnly = () => {
    setSelectedLayoutIds(allLayoutChoices.filter((c) => c.category === 'custom_grid').map((c) => c.id));
  };

  const handleClearLayouts = () => {
    setSelectedLayoutIds([]);
  };

  const handleMoveLayoutOrder = (id: string, delta: -1 | 1, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedLayoutIds((prev) => {
      const idx = prev.indexOf(id);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const tmp = next[idx];
      next[idx] = next[target];
      next[target] = tmp;
      return next;
    });
  };

  const handleToggleRatio = (ratio: CanvasRatio) => {
    const adding = !selectedRatios.includes(ratio);
    setSelectedRatios((prev) =>
      prev.includes(ratio) ? prev.filter((r) => r !== ratio) : [...prev, ratio]
    );
    if (adding && !enableLayout) setEnableLayout(true);
  };

  const handleMoveRatioOrder = (ratio: CanvasRatio, delta: -1 | 1, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedRatios((prev) => {
      const idx = prev.indexOf(ratio);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const tmp = next[idx];
      next[idx] = next[target];
      next[target] = tmp;
      return next;
    });
  };

  // ==========================
  // 素材选择与拖拽交互（支持 1号主视频 + 2~6号副视频）
  // ==========================
  const applyScannedToSubVideoPool = (
    scanned: api.ScannedMediaResult,
    targetSlot?: SubVideoSlotKey | 'longVideo' | null
  ) => {
    const validFolders = scanned.folders
      .map((f) => ({
        ...f,
        files: f.files.filter(isSubVideoMedia),
      }))
      .filter((f) => f.files.length > 0);
    const validAll = scanned.allFiles.filter(isSubVideoMedia);

    if (validAll.length === 0) {
      alert('未在所选/拖入的内容中发现支持的视频或图片素材！\n支持格式: mp4, mov, mkv, webm, jpg, png, webp 等');
      return;
    }

    setEnableSubVideo(true);
    setOpenSubVideo(true);

    // 针对 1号主视频专属池的独立挂载
    if (targetSlot === 'longVideo') {
      const mergedMain = mergeMountedGroups(mainMountedFolders, mainVideoFiles, validFolders, validAll);
      setMainMountedFolders(mergedMain.folders);
      setMainVideoFiles(mergedMain.files);
      setIncludeMainVideo(true);
      setMainVideoMode('dedicated');
      syncToTab({
        includeMainVideo: true,
        mainVideoMode: 'dedicated',
        mainMountedFolders: mergedMain.folders,
        mainVideoFiles: mergedMain.files,
        enableSubVideo: true,
      });
      return;
    }

    if (subPoolMode === 'perSlot') {
      const nextFolders = { ...slotFolders };
      const nextFiles = { ...slotFiles };
      // 若一次拖入/选择了多个文件夹，自动按顺序依次分配（若已开启1号主视频且未指定槽位，则第1个文件夹给1号主视频，其余给 2~6号副视频）
      if (validFolders.length >= 2) {
        if (!targetSlot && includeMainVideo) {
          const firstFolder = validFolders[0];
          const mergedMain = mergeMountedGroups(mainMountedFolders, mainVideoFiles, [firstFolder], firstFolder.files);
          setMainMountedFolders(mergedMain.folders);
          setMainVideoFiles(mergedMain.files);
          setMainVideoMode('dedicated');

          validFolders.slice(1).forEach((folder, i) => {
            const slotKey = ALL_SUB_SLOTS[i % ALL_SUB_SLOTS.length];
            const mergedSlot = mergeMountedGroups(
              nextFolders[slotKey] || [],
              nextFiles[slotKey] || [],
              [folder],
              folder.files
            );
            nextFolders[slotKey] = mergedSlot.folders;
            nextFiles[slotKey] = mergedSlot.files;
          });
          setSlotFolders(nextFolders);
          setSlotFiles(nextFiles);
          syncToTab({
            includeMainVideo: true,
            mainVideoMode: 'dedicated',
            mainMountedFolders: mergedMain.folders,
            mainVideoFiles: mergedMain.files,
            slotFolders: nextFolders,
            slotFiles: nextFiles,
            enableSubVideo: true,
            subPoolMode: 'perSlot',
          });
          return;
        }

        const startIdx = targetSlot ? Math.max(0, ALL_SUB_SLOTS.indexOf(targetSlot)) : 0;
        validFolders.forEach((folder, i) => {
          const slotKey = ALL_SUB_SLOTS[(startIdx + i) % ALL_SUB_SLOTS.length];
          const mergedSlot = mergeMountedGroups(
            nextFolders[slotKey] || [],
            nextFiles[slotKey] || [],
            [folder],
            folder.files
          );
          nextFolders[slotKey] = mergedSlot.folders;
          nextFiles[slotKey] = mergedSlot.files;
        });
      } else {
        const slotKey = targetSlot || 'shortLoop';
        const mergedSlot = mergeMountedGroups(
          nextFolders[slotKey] || [],
          nextFiles[slotKey] || [],
          validFolders,
          validAll
        );
        nextFolders[slotKey] = mergedSlot.folders;
        nextFiles[slotKey] = mergedSlot.files;
      }

      setSlotFolders(nextFolders);
      setSlotFiles(nextFiles);
      setEnableSubVideo(true);

      // 同步记忆到当前表格 store 与 mediaPools（完整保留 sourceType: 'files' | 'folder'）
      syncToTab({
        slotFolders: nextFolders,
        slotFiles: nextFiles,
        enableSubVideo: true,
        subPoolMode: 'perSlot',
      });
      return;
    }

    // 统一混排池模式：智能合并（指定文件绝不冒充整文件夹，拖入指定文件覆盖同目录旧整夹）
    const mergedUnified = mergeMountedGroups(mountedFolders, subVideoFiles, validFolders, validAll);

    setMountedFolders(mergedUnified.folders);
    setSubVideoFiles(mergedUnified.files);
    setEnableSubVideo(true);

    // 立即同步到当前表格 store 与 mediaPools（由 setTabRandomAssignConfig 完整保留 sourceType，绝不伪造整夹路径）
    syncToTab({
      mountedFolders: mergedUnified.folders,
      subVideoFiles: mergedUnified.files,
      enableSubVideo: true,
      subPoolMode: 'unified',
    });
  };

  const handlePickSubVideoFolder = async (targetSlot?: SubVideoSlotKey | 'longVideo' | null) => {
    const dirs = await api.pickFolders();
    if (!dirs || dirs.length === 0) return;
    setIsScanningDrop(true);
    try {
      const scanned = await api.scanPaths(dirs, SUB_VIDEO_MEDIA_EXTENSIONS, true);
      applyScannedToSubVideoPool(scanned, targetSlot);
    } catch (err) {
      alert(`读取文件夹失败: ${(err as Error).message}`);
    } finally {
      setIsScanningDrop(false);
    }
  };

  const handlePickSubVideoFiles = async (targetSlot?: SubVideoSlotKey | 'longVideo' | null) => {
    const files = await api.pickFiles({
      kind: 'media',
      multiple: true,
      title: targetSlot === 'longVideo' ? '选择 1号主视频素材 (支持多选)' : '选择副视频或图片素材 (支持多选)',
    });
    if (files && files.length > 0) {
      const scanned = await api.scanPaths(files, SUB_VIDEO_MEDIA_EXTENSIONS, false, true);
      applyScannedToSubVideoPool(scanned, targetSlot);
    }
  };

  const handlePasteSubVideoPaths = async (targetSlot?: SubVideoSlotKey | 'longVideo' | null) => {
    let rawText = '';
    try {
      rawText = await navigator.clipboard.readText();
    } catch {
      // 忽略剪贴板权限限制，回退到手动输入框
    }
    if (!rawText || !rawText.trim()) {
      const manual = await useStore.getState().showPrompt({
        title: '粘贴路径',
        message: '请粘贴一个或多个文件夹/视频路径（在资源管理器中选中多个文件夹按 Ctrl+Shift+C 复制为路径，支持多行）：',
        placeholder: '粘贴文件或文件夹路径...',
        confirmText: '解析导入',
      });
      if (!manual || !manual.trim()) return;
      rawText = manual;
    }
    const paths = rawText
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
    if (paths.length === 0) return;
    setIsScanningDrop(true);
    try {
      const scanned = await api.scanPaths(paths, SUB_VIDEO_MEDIA_EXTENSIONS, true);
      applyScannedToSubVideoPool(scanned, targetSlot);
    } catch (err) {
      alert(`解析路径失败: ${(err as Error).message}`);
    } finally {
      setIsScanningDrop(false);
    }
  };

  const handleDropSubVideo = async (
    e: React.DragEvent,
    targetSlot?: SubVideoSlotKey | 'longVideo' | null
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingSubVideo(false);
    setIsDraggingMainSlot(false);
    setDraggingSlotKey(null);
    setIsScanningDrop(true);
    try {
      const scanned = await api.extractDroppedMedia(e.dataTransfer, {
        exts: SUB_VIDEO_MEDIA_EXTENSIONS,
        hintDirs,
      });
      if (scanned.allFiles.length === 0 && scanned.folders.length === 0) {
        alert(
          '未能从拖入项中识别到本地视频/文件夹。\n提示：可直接将资源管理器中的文件夹拖入，或选中多个文件夹按 Ctrl+Shift+C 后点击「粘贴路径」！'
        );
        return;
      }
      applyScannedToSubVideoPool(scanned, targetSlot);
    } catch (err) {
      alert(`拖拽读取失败: ${(err as Error).message}`);
    } finally {
      setIsScanningDrop(false);
    }
  };

  const handleRemoveMainMountedFolder = (folderPath: string, sourceType?: 'folder' | 'files') => {
    const removed = mainMountedFolders.find(
      (f) => f.folderPath === folderPath && (!sourceType || (f.sourceType || 'folder') === sourceType)
    );
    const next = mainMountedFolders.filter(
      (f) => !(f.folderPath === folderPath && (!sourceType || (f.sourceType || 'folder') === sourceType))
    );
    let updatedFiles = mainVideoFiles;
    if (removed) {
      const removeSet = new Set(removed.files);
      const stillKept = new Set<string>();
      next.forEach((f) => f.files.forEach((p) => stillKept.add(p)));
      updatedFiles = mainVideoFiles.filter((p) => !removeSet.has(p) || stillKept.has(p));
    }
    setMainMountedFolders(next);
    setMainVideoFiles(updatedFiles);
    syncToTab({
      mainMountedFolders: next,
      mainVideoFiles: updatedFiles,
    });
  };

  const handleClearMainVideoPool = () => {
    setMainVideoFiles([]);
    setMainMountedFolders([]);
    syncToTab({ mainVideoFiles: [], mainMountedFolders: [] });
  };

  const handleRemoveMountedFolder = (folderPath: string, sourceType?: 'folder' | 'files') => {
    const removed = mountedFolders.find(
      (f) => f.folderPath === folderPath && (!sourceType || (f.sourceType || 'folder') === sourceType)
    );
    const next = mountedFolders.filter(
      (f) => !(f.folderPath === folderPath && (!sourceType || (f.sourceType || 'folder') === sourceType))
    );
    let updatedFiles = subVideoFiles;
    if (removed) {
      const removeSet = new Set(removed.files);
      const stillKept = new Set<string>();
      next.forEach((f) => f.files.forEach((p) => stillKept.add(p)));
      updatedFiles = subVideoFiles.filter((p) => !removeSet.has(p) || stillKept.has(p));
    }
    setMountedFolders(next);
    setSubVideoFiles(updatedFiles);
    syncToTab({
      mountedFolders: next,
      subVideoFiles: updatedFiles,
    });
  };

  const handleRemoveSingleSubVideoFile = (targetFile: string) => {
    const res = removeSingleFileFromPool(mountedFolders, subVideoFiles, targetFile);
    setMountedFolders(res.folders);
    setSubVideoFiles(res.files);
    syncToTab({
      mountedFolders: res.folders,
      subVideoFiles: res.files,
    });
  };

  const handleRemoveSlotFolder = (
    slotKey: SubVideoSlotKey,
    folderPath: string,
    sourceType?: 'folder' | 'files'
  ) => {
    const list = slotFolders[slotKey] || [];
    const target = list.find(
      (f) => f.folderPath === folderPath && (!sourceType || (f.sourceType || 'folder') === sourceType)
    );
    if (!target) return;
    const targetFiles = new Set(target.files);
    const remainingSlotList = list.filter(
      (f) => !(f.folderPath === folderPath && (!sourceType || (f.sourceType || 'folder') === sourceType))
    );
    const stillKept = new Set<string>();
    remainingSlotList.forEach((f) => f.files.forEach((p) => stillKept.add(p)));
    const nextFolders = {
      ...slotFolders,
      [slotKey]: remainingSlotList,
    };
    const nextFiles = {
      ...slotFiles,
      [slotKey]: (slotFiles[slotKey] || []).filter((p) => !targetFiles.has(p) || stillKept.has(p)),
    };
    setSlotFolders(nextFolders);
    setSlotFiles(nextFiles);
    syncToTab({
      slotFolders: nextFolders,
      slotFiles: nextFiles,
    });
  };

  const handleClearSlotPool = (slotKey: SubVideoSlotKey) => {
    const nextFiles = { ...slotFiles, [slotKey]: [] };
    const nextFolders = { ...slotFolders, [slotKey]: [] };
    setSlotFiles(nextFiles);
    setSlotFolders(nextFolders);
    syncToTab({ slotFiles: nextFiles, slotFolders: nextFolders });
  };

  const handleClearSubVideoPool = () => {
    setSubVideoFiles([]);
    setMountedFolders([]);
    setMainVideoFiles([]);
    setMainMountedFolders([]);
    setSlotFiles({
      shortLoop: [],
      shortLoopRight: [],
      shortLoop3: [],
      shortLoop4: [],
      shortLoop5: [],
      shortLoop6: [],
      shortLoop7: [],
      shortLoop8: [],
      shortLoop9: [],
    });
    setSlotFolders({
      shortLoop: [],
      shortLoopRight: [],
      shortLoop3: [],
      shortLoop4: [],
      shortLoop5: [],
      shortLoop6: [],
      shortLoop7: [],
      shortLoop8: [],
      shortLoop9: [],
    });
    setEnableSubVideo(false);
    clearTabSubVideoPools(activeTabId);
  };

  // ==========================
  // 覆层预设交互
  // ==========================
  const handleSelectAllPresets = () => {
    setSelectedPresetIds(presets.map((p) => p.id));
  };

  const handleInvertSelectPresets = () => {
    const visibleIds = filteredPresets.map((p) => p.id);
    const visibleSet = new Set(visibleIds);
    setSelectedPresetIds((prev) => {
      const prevSet = new Set(prev);
      const outside = prev.filter((id) => !visibleSet.has(id));
      const flippedInside = visibleIds.filter((id) => !prevSet.has(id));
      return [...outside, ...flippedInside];
    });
  };

  const handleClearPresets = () => {
    setSelectedPresetIds([]);
  };

  const handleTogglePreset = (id: string) => {
    const adding = !selectedPresetIds.includes(id);
    setSelectedPresetIds((prev) =>
      prev.includes(id) ? prev.filter((pId) => pId !== id) : [...prev, id]
    );
    if (adding && !enablePreset) setEnablePreset(true);
  };

  const swapPresetByVisibleId = (presetId: string, delta: -1 | 1, e: React.MouseEvent) => {
    e.stopPropagation();
    const viewIdx = orderedSelectedPresetsInView.findIndex((p) => p.id === presetId);
    const targetViewIdx = viewIdx + delta;
    if (viewIdx < 0 || targetViewIdx < 0 || targetViewIdx >= orderedSelectedPresetsInView.length) return;
    const neighborId = orderedSelectedPresetsInView[targetViewIdx].id;
    setSelectedPresetIds((prev) => {
      const a = prev.indexOf(presetId);
      const b = prev.indexOf(neighborId);
      if (a < 0 || b < 0) return prev;
      const next = [...prev];
      const temp = next[a];
      next[a] = next[b];
      next[b] = temp;
      return next;
    });
  };

  const handleDropPresetReorder = (dragId: string, targetId: string) => {
    if (!dragId || !targetId || dragId === targetId) return;
    setSelectedPresetIds((prev) => {
      const from = prev.indexOf(dragId);
      const to = prev.indexOf(targetId);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  // ==========================
  // 模块 4：号码组管理交互
  // ==========================
  const alignSelectedPhoneIds = (orderedGroupIds: string[], selected: string[]) => {
    const rank = new Map(orderedGroupIds.map((id, i) => [id, i]));
    return [...selected].sort(
      (a, b) => (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER)
    );
  };

  const handleTogglePhoneGroup = (id: string) => {
    const adding = !selectedPhoneGroupIds.includes(id);
    setSelectedPhoneGroupIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      return alignSelectedPhoneIds(
        phoneGroups.map((g) => g.id),
        next
      );
    });
    // 勾选号码组时自动开启「号码组配发」模块，避免选了号码组但忘了勾顶栏开关导致未注入
    if (adding && !enablePhone) setEnablePhone(true);
  };

  const handleMovePhoneGroupVisual = (visualIdx: number, delta: -1 | 1, e: React.MouseEvent) => {
    e.stopPropagation();
    const targetIdx = visualIdx + delta;
    if (visualIdx < 0 || targetIdx < 0 || targetIdx >= phoneGroups.length) return;
    const nextIds = phoneGroups.map((g) => g.id);
    const tmp = nextIds[visualIdx];
    nextIds[visualIdx] = nextIds[targetIdx];
    nextIds[targetIdx] = tmp;
    setSelectedPhoneGroupIds((prev) => alignSelectedPhoneIds(nextIds, prev));
    void reorderPhoneGroups(nextIds);
  };

  const handleDropPhoneGroupReorder = (dragId: string, targetId: string) => {
    if (!dragId || !targetId || dragId === targetId) return;
    const ids = phoneGroups.map((g) => g.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    setSelectedPhoneGroupIds((prev) => alignSelectedPhoneIds(ids, prev));
    void reorderPhoneGroups(ids);
  };

  const handleSwapGroupPhoneLines = async (group: PhoneGroupPreset, e: React.MouseEvent) => {
    e.stopPropagation();
    const swapped = reversePhoneLines(group.phones);
    if (swapped === group.phones) return;
    try {
      await savePhoneGroup({ ...group, phones: swapped });
      if (editingPhoneGroup?.id === group.id) {
        setEditingPhoneGroup((prev) => (prev ? { ...prev, phones: swapped } : prev));
      }
    } catch (err) {
      alert(`对调号码顺序失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveEditingPhoneGroup = async () => {
    if (!editingPhoneGroup) return;
    const cleanLines = parsePhoneLines(editingPhoneGroup.phones);
    if (cleanLines.length === 0) {
      alert('请至少输入 1 个有效手机号！');
      return;
    }
    const cleanName = editingPhoneGroup.name.trim() || `号码组 (${cleanLines[0]})`;
    const id =
      editingPhoneGroup.id ||
      `pg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const group: PhoneGroupPreset = {
      id,
      name: cleanName,
      phones: cleanLines.join('\n'),
      ...(editingPhoneGroup.inviteText.trim()
        ? { inviteText: editingPhoneGroup.inviteText.trim() }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    setIsSavingPhoneGroup(true);
    try {
      await savePhoneGroup(group);
      setSelectedPhoneGroupIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      setEditingPhoneGroup(null);
      if (!enablePhone) setEnablePhone(true);
    } catch (err) {
      alert(`保存号码组失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSavingPhoneGroup(false);
    }
  };

  const handleDeletePhoneGroup = async (group: PhoneGroupPreset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm(`确定删除号码组「${group.name}」吗？\n（不影响已经应用到任务的号码）`)) return;
    try {
      await deletePhoneGroup(group.id);
      setSelectedPhoneGroupIds((prev) => prev.filter((id) => id !== group.id));
      if (editingPhoneGroup?.id === group.id) {
        setEditingPhoneGroup(null);
      }
    } catch (err) {
      alert(`删除号码组失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveInlineToLibrary = async () => {
    if (parsedInlinePhoneGroups.length === 0) return;
    if (parsedInlinePhoneGroups.length === 1) {
      const only = parsedInlinePhoneGroups[0];
      setPhoneSourceMode('groups');
      setEditingPhoneGroup({
        name: only.name,
        phones: only.phones,
        inviteText: '',
      });
      return;
    }
    if (
      !confirm(
        `将当前粘贴识别出的 ${parsedInlinePhoneGroups.length} 个号码组批量保存到全局号码组库，并自动勾选吗？`
      )
    ) {
      return;
    }
    setIsSavingPhoneGroup(true);
    try {
      const newIds: string[] = [];
      for (let i = 0; i < parsedInlinePhoneGroups.length; i++) {
        const g = parsedInlinePhoneGroups[i];
        const id = `pg_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 5)}`;
        await savePhoneGroup({
          id,
          name: g.name,
          phones: g.phones,
          updatedAt: new Date().toISOString(),
        });
        newIds.push(id);
      }
      setSelectedPhoneGroupIds((prev) => Array.from(new Set([...prev, ...newIds])));
      setPhoneSourceMode('groups');
      if (!enablePhone) setEnablePhone(true);
    } catch (err) {
      alert(`批量保存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSavingPhoneGroup(false);
    }
  };

  // ==========================
  // 执行一键混排与配片
  // ==========================
  const handleExecute = async () => {
    if (!enableLayout && !enableSubVideo && !enablePreset && !enablePhone) {
      alert('请至少勾选开启上方一个功能模块（画面布局与比例混排 / 主副视频随机填充 / 覆层预设轮配 / 号码组配发）！');
      return;
    }

    if (targetRows.length === 0) {
      alert('当前没有可操作的任务行！请先添加或导入任务行。');
      return;
    }

    // 校验勾选模块的完整性
    if (
      enableLayout &&
      selectedLayoutIds.length === 0 &&
      selectedRatios.length === 0 &&
      !randomSwapMainSub &&
      !autoSquareForDuet
    ) {
      alert('已开启「画面布局与比例混排」，请至少勾选 1 款布局模板、画布比例或主副位置互换选项！');
      return;
    }

    const effectiveMainMode =
      subPoolMode === 'perSlot' && mainVideoFiles.length > 0 ? 'dedicated' : mainVideoMode;
    const hasMainSource =
      includeMainVideo &&
      ((effectiveMainMode === 'shuffle_existing' && existingMainVideoCount > 0) ||
        (effectiveMainMode === 'dedicated' && mainVideoFiles.length > 0) ||
        (effectiveMainMode === 'shared' && activeSubVideoCount > 0));

    if (enableSubVideo && activeSubVideoCount === 0 && !hasMainSource) {
      alert('已开启「主/副视频批量随机填充」，请先拖入文件夹、选择视频素材，或开启「现有主视频跨行洗牌」！');
      return;
    }

    if (enablePreset && selectedPresetIds.length === 0) {
      alert('已开启「覆层预设轮配」，请至少勾选 1 套参与轮换的覆层预设！');
      return;
    }

    if (enablePhone && activePhoneGroups.length === 0) {
      alert(
        phoneSourceMode === 'inline'
          ? '已开启「号码组配发与轮配」，请在临时粘贴框中输入至少 1 个手机号！'
          : '已开启「号码组配发与轮配」，请至少勾选 1 个号码组，或切换到「临时粘贴」直接输入号码！'
      );
      return;
    }

    // 1. 若开启画面布局与比例混排：按用户勾选顺序生成各行布局序列与画布比例序列
    const choiceMap = new Map(allLayoutChoices.map((c) => [c.id, c]));
    const selectedLayoutItems: LayoutChoiceItem[] = selectedLayoutIds
      .map((id) => choiceMap.get(id))
      .filter((c): c is LayoutChoiceItem => Boolean(c));
    const layoutSequence: LayoutChoiceItem[] =
      enableLayout && selectedLayoutItems.length > 0
        ? generateLayoutSequence(selectedLayoutItems, targetRows.length, layoutAlgoMode, layoutChunkSize)
        : [];
    const ratioSequence: CanvasRatio[] =
      enableLayout && selectedRatios.length > 0
        ? generateRatioSequence(selectedRatios, targetRows.length, layoutAlgoMode, layoutChunkSize)
        : [];

    // 0. 过滤素材池里已被删除 / 移动的失效文件，防止分配到不存在的视频导致黑屏槽位
    let poolSubFiles: string[] = subVideoFiles;
    let poolMainFiles: string[] = mainVideoFiles;
    let poolSlotFiles: Record<SubVideoSlotKey, string[]> = slotFiles;
    let stalePoolCount = 0;
    if (enableSubVideo) {
      const allPoolPaths = Array.from(
        new Set([...subVideoFiles, ...mainVideoFiles, ...ALL_SUB_SLOTS.flatMap((k) => slotFiles[k] || [])])
      );
      try {
        const missing = new Set(await api.checkPathsExist(allPoolPaths));
        if (missing.size > 0) {
          stalePoolCount = missing.size;
          const keep = (arr: string[]) => arr.filter((p) => !missing.has(p));
          poolSubFiles = keep(subVideoFiles);
          poolMainFiles = keep(mainVideoFiles);
          poolSlotFiles = Object.fromEntries(
            ALL_SUB_SLOTS.map((k) => [k, keep(slotFiles[k] || [])])
          ) as Record<SubVideoSlotKey, string[]>;
        }
      } catch {
        // 检测失败时按原池继续，不阻塞执行
      }
      const remaining =
        subPoolMode === 'unified'
          ? poolSubFiles.length
          : ALL_SUB_SLOTS.reduce((n, k) => n + (poolSlotFiles[k]?.length || 0), 0);
      if (stalePoolCount > 0 && remaining === 0 && !(includeMainVideo && effectiveMainMode === 'shuffle_existing')) {
        alert(
          `素材池里的 ${stalePoolCount} 个文件在磁盘上都已不存在（可能被移动或删除）。\n请重新挂载素材文件夹后再执行。`
        );
        return;
      }
    }

    // 1. 先计算各行的最终布局补丁（含主副互换），并记录哪些行发生了互换
    const rowFlips: boolean[] = targetRows.map(() => false);
    const rowLayoutPatches: Partial<Row>[] = targetRows.map((r, idx) => {
      if (!enableLayout) return {};
      const chosenLayout = layoutSequence[idx] || null;
      const shouldFlip = randomSwapMainSub ? Math.random() < 0.5 : undefined;
      rowFlips[idx] = Boolean(shouldFlip);
      return buildLayoutAssignRowPatch(chosenLayout, {
        explicitRatio: ratioSequence[idx],
        followLayoutRatio,
        autoSquareForDuet,
        currentRatio: r.canvasRatio || currentTab?.canvasRatio || project.defaults.canvasRatio || '9:16',
        currentLayout: r.layout || currentTab?.layout || 'split2',
        currentGridLayout: r.gridLayout || currentTab?.gridLayout || null,
        flipMainSub: shouldFlip,
      });
    });

    const rowsMetaForPreset: RowLayoutTargetMeta[] = targetRows.map((r, idx) => {
      const lp = rowLayoutPatches[idx];
      const effectiveRow = { ...r, ...lp };
      const layoutChoiceId =
        enableLayout && layoutSequence[idx]
          ? layoutSequence[idx].id
          : detectRowLayoutChoiceId(effectiveRow, currentTab, mergedCustomGridPresets);
      const canvasRatio = getRowEffectiveRatio(effectiveRow, currentTab, project.defaults);
      return {
        rowId: r.id,
        layoutChoiceId,
        canvasRatio,
      };
    });

    const presetAssignResult = enablePreset
      ? assignPresetsByRowLayout(
          rowsMetaForPreset,
          selectedPresetObjs,
          allLayoutChoices,
          presetAlgoMode,
          presetChunkSize,
          { matchByLayout: enableLayout ? matchPresetByLayout : false }
        )
      : { presetByRowId: {}, unmatchedBuckets: [], assignedRowCount: 0 };

    // 未单独混排画布时，完整预设会把自带画布一起套上——必须在分配副视频之前算好，否则格数对不上会出黑屏槽位
    const presetLayoutPatches: Partial<Row>[] = targetRows.map((r) => {
      if (enableLayout || !enablePreset) return {};
      const pid = presetAssignResult.presetByRowId[r.id];
      const assignedPreset = pid ? presets.find((p) => p.id === pid) : null;
      if (!assignedPreset) return {};
      return (
        buildLayoutPatchFromPreset(assignedPreset, r, currentTab, project.defaults, mergedCustomGridPresets)
          ?.patch || {}
      );
    });

    // 2. 准备每行用于主/副视频分配的临时行结构（带上最终生效的布局，以便精准计算格数）
    const rowsForSubVideo = targetRows.map((r, idx) => {
      const finalPatch = { ...rowLayoutPatches[idx], ...presetLayoutPatches[idx] };
      const effectiveLayout = finalPatch.layout || r.layout || currentTab?.layout || 'split2';
      const effectiveGridLayout =
        effectiveLayout === 'grid'
          ? finalPatch.gridLayout || r.gridLayout || currentTab?.gridLayout || null
          : null;
      return {
        id: r.id,
        layout: effectiveLayout,
        gridLayout: effectiveGridLayout,
        longVideo: r.longVideo,
        shortLoop: r.shortLoop,
        shortLoopRight: r.shortLoopRight,
        shortLoop3: r.shortLoop3,
        shortLoop4: r.shortLoop4,
        shortLoop5: r.shortLoop5,
        shortLoop6: r.shortLoop6,
        shortLoop7: r.shortLoop7,
        shortLoop8: r.shortLoop8,
        shortLoop9: r.shortLoop9,
      };
    });

    // 2.5 若开启「同性别配对」，先对当前副视频池（兼容统一池与按槽位池）尚未缓存的素材跑一遍本地离线性别识别（已缓存的秒过）
    let activeGenderCache = genderCache;
    const genderPoolFiles =
      subPoolMode === 'unified'
        ? poolSubFiles
        : Array.from(
            new Set([
              ...ALL_SUB_SLOTS.flatMap((k) => poolSlotFiles[k] || []),
              ...poolSubFiles,
            ])
          );
    if (enableSubVideo && sameGenderPairing && genderPoolFiles.length > 0) {
      const countsBefore = summarizeGenderCounts(genderPoolFiles, activeGenderCache);
      if (countsBefore.unscanned > 0) {
        const ctrl = new AbortController();
        genderScanAbortRef.current = ctrl;
        setGenderScanProgress({ done: 0, total: countsBefore.unscanned });
        try {
          activeGenderCache = await ensureMediaGenders(genderPoolFiles, activeGenderCache, {
            signal: ctrl.signal,
            onProgress: (done, total, nextCache) => {
              setGenderScanProgress({ done, total });
              setGenderCache(nextCache);
            },
          });
          setGenderCache(activeGenderCache);
        } catch (err: any) {
          console.warn('[GenderDetect] 自动识别失败，将回退普通随机配片:', err?.message || err);
        } finally {
          setGenderScanProgress(null);
          genderScanAbortRef.current = null;
        }
      }
    }

    const mediaGenderMap: Record<string, MediaGender> | undefined =
      enableSubVideo && sameGenderPairing
        ? Object.fromEntries(
            Object.entries(activeGenderCache).map(([k, v]) => [k, v.gender])
          )
        : undefined;

    // 3. 若开启主/副视频填充：计算各行主/副视频槽位更新（同行内主视频与全部副视频绝不重复）
    const subVideoUpdates = enableSubVideo
      ? distributeSubVideosToRows(
          rowsForSubVideo,
          subPoolMode === 'unified' ? poolSubFiles : ALL_SUB_SLOTS.flatMap((k) => poolSlotFiles[k] || []),
          {
            mode: fillMode,
            clearUnusedSlots,
            slotPools: subPoolMode === 'perSlot' ? poolSlotFiles : undefined,
            includeMainVideo,
            mainVideoMode: effectiveMainMode,
            mainVideoPool: poolMainFiles,
            mainVideoRatioMode,
            mainVideoRatios,
            mainMountedFolders,
            sameGenderPairing,
            mediaGenderMap,
          }
        )
      : {};

    // 将挂载的素材池同步保存到当前标签页的 mediaPools（通过 syncToTab 完整保留 sourceType，绝不把指定文件冒充成整夹挂载）
    if (enableSubVideo) {
      const toProbe = new Set<string>();
      if (includeMainVideo && mainVideoFiles.length > 0) {
        mainVideoFiles.forEach((p) => toProbe.add(p));
      }
      if (subPoolMode === 'unified' && subVideoFiles.length > 0) {
        subVideoFiles.forEach((p) => toProbe.add(p));
      } else if (subPoolMode === 'perSlot') {
        for (const k of ALL_SUB_SLOTS) {
          if (slotFiles[k] && slotFiles[k].length > 0) {
            slotFiles[k].forEach((p) => toProbe.add(p));
          }
        }
      }
      syncToTab({
        includeMainVideo,
        mainVideoMode: effectiveMainMode,
        mainMountedFolders,
        mainVideoFiles,
        subPoolMode,
        mountedFolders,
        subVideoFiles,
        slotFolders,
        slotFiles,
        enableSubVideo: true,
      });
      if (toProbe.size > 0) {
        probePaths(Array.from(toProbe), true);
      }
    }

    // 4. 布局补丁与预设分配已在前面算好（见步骤 1）

    // 4.5 若开启号码组配发：生成号码组序列（在覆层预设之后执行，确保新换预设也立刻换号且不污染原预设）
    const phoneSequence: PhoneGroupPreset[] =
      enablePhone && activePhoneGroups.length > 0
        ? generatePhoneGroupSequence(
            activePhoneGroups,
            targetRows.length,
            phoneAlgoMode,
            phoneChunkSize
          )
        : [];
    let phoneAppliedRowCount = 0;

    // 5. 将结果合并更新到 store
    targetRows.forEach((r, idx) => {
      const rowPatch: Partial<Row> = {};

      if (enableLayout) {
        Object.assign(rowPatch, rowLayoutPatches[idx]);
      }

      if (enableSubVideo) {
        const subPatch = subVideoUpdates[r.id];
        if (subPatch) {
          Object.assign(rowPatch, subPatch);
        }
        const trimSlots: Array<{ startKey: keyof Row; endKey: keyof Row; pathKey: keyof Row }> = [
          { pathKey: 'shortLoop', startKey: 'shortLoopStart', endKey: 'shortLoopEnd' },
          { pathKey: 'shortLoopRight', startKey: 'shortLoopRightStart', endKey: 'shortLoopRightEnd' },
          { pathKey: 'shortLoop3', startKey: 'shortLoop3Start', endKey: 'shortLoop3End' },
          { pathKey: 'shortLoop4', startKey: 'shortLoop4Start', endKey: 'shortLoop4End' },
          { pathKey: 'shortLoop5', startKey: 'shortLoop5Start', endKey: 'shortLoop5End' },
          { pathKey: 'shortLoop6', startKey: 'shortLoop6Start', endKey: 'shortLoop6End' },
          { pathKey: 'shortLoop7', startKey: 'shortLoop7Start', endKey: 'shortLoop7End' },
          { pathKey: 'shortLoop8', startKey: 'shortLoop8Start', endKey: 'shortLoop8End' },
          { pathKey: 'shortLoop9', startKey: 'shortLoop9Start', endKey: 'shortLoop9End' },
        ];
        if (batchTrimMode === 'none') {
          for (const s of trimSlots) {
            (rowPatch as any)[s.startKey] = null;
            (rowPatch as any)[s.endKey] = null;
          }
        } else {
          const trimS =
            batchTrimMode === 'skip2' ? 2 : batchTrimMode === 'first5' ? 0 : batchTrimStart;
          const trimE =
            batchTrimMode === 'skip2' ? null : batchTrimMode === 'first5' ? 5 : batchTrimEnd;
          for (const s of trimSlots) {
            const effPath = (rowPatch[s.pathKey] ?? r[s.pathKey]) as string | undefined;
            if (effPath || s.pathKey === 'shortLoop') {
              (rowPatch as any)[s.startKey] = trimS;
              (rowPatch as any)[s.endKey] = trimE;
            }
          }
        }
      }

      if (enablePreset && presetAssignResult.presetByRowId[r.id]) {
        const assignedPid = presetAssignResult.presetByRowId[r.id];
        rowPatch.presetId = assignedPid;
        rowPatch.customLayers = undefined; // 恢复跟随预设
        // 未单独混排画布时，完整预设自带的画布一起套上（已在前面算好）
        Object.assign(rowPatch, presetLayoutPatches[idx]);
      }

      // 主副视频互换后，图层同步对称（左右互换 → 左右镜像；上下互换 → 不跟随分界线的图层上下镜像）
      if (mirrorLayersOnSwap) {
        if (enableLayout && rowFlips[idx]) {
          const eff: Row = { ...r, ...rowPatch };
          const effLayout = eff.layout || currentTab?.layout || 'split2';
          const axis: LayerMirrorAxis | null =
            effLayout === 'duet' || effLayout === 'grid'
              ? 'h'
              : effLayout === 'split2' || effLayout === 'split3'
              ? 'v'
              : null;
          if (axis) {
            const effPid = eff.presetId || project.defaults.presetId;
            const effPreset = presets.find((p) => p.id === effPid) || presets[0];
            const baseLayers = getRowLayers(eff, effPreset?.layers);
            const ratio = getRowEffectiveRatio(eff, currentTab, project.defaults);
            const dims = getCanvasDimensions(ratio, eff.canvasWidth, eff.canvasHeight);
            rowPatch.customLayers = mirrorLayersForSwap(baseLayers, axis, dims.width, dims.height);
          }
        } else if (enablePreset && !enableLayout && presetAssignResult.presetByRowId[r.id]) {
          const eff: Row = { ...r, ...rowPatch };
          const assignedPreset = presets.find((p) => p.id === presetAssignResult.presetByRowId[r.id]);
          if (assignedPreset) {
            const spec = resolvePresetPreviewSpec(assignedPreset, allLayoutChoices);
            const axes = detectRowMirrorAxesRelativeToTemplate({
              row: eff,
              tab: currentTab,
              defaults: project.defaults,
              templateGridLayout: spec.gridLayout,
              allGridPresets: [...mergedCustomGridPresets, ...BUILTIN_GRID_PRESETS],
            });
            if (axes.length > 0) {
              const ratio = getRowEffectiveRatio(eff, currentTab, project.defaults);
              const dims = getCanvasDimensions(ratio, eff.canvasWidth, eff.canvasHeight);
              rowPatch.customLayers = mirrorLayersForAxes(
                structuredClone(assignedPreset.layers || []),
                axes,
                dims.width,
                dims.height
              );
            }
          }
        }
      }

      if (enablePhone && phoneSequence[idx]) {
        const effectiveRow: Row = {
          ...r,
          ...rowPatch,
        };
        const effectivePresetId = effectiveRow.presetId || project.defaults.presetId;
        const effectivePreset =
          presets.find((p) => p.id === effectivePresetId) || presets[0];
        const phonePatch = applyPhoneGroupToRow(
          effectiveRow,
          effectivePreset?.layers,
          phoneSequence[idx],
          { applyInviteText: phoneApplyInviteText }
        );
        if (phonePatch) {
          if (phonePatch.customLayers) {
            rowPatch.customLayers = phonePatch.customLayers;
          }
          if (phonePatch.texts) {
            rowPatch.texts = phonePatch.texts;
          }
          phoneAppliedRowCount++;
        }
      } else if (enablePreset && presetAssignResult.presetByRowId[r.id]) {
        // 未勾选号码组配发时：若新套用的预设号码为空白占位 `+`，自动保留该行原有真实号码不被洗白
        const assignedPreset = presets.find((p) => p.id === presetAssignResult.presetByRowId[r.id]);
        if (assignedPreset) {
          const prevPid = r.presetId || project.defaults.presetId;
          const prevPreset = presets.find((p) => p.id === prevPid) || presets[0];
          const targetLayers = Array.isArray(rowPatch.customLayers)
            ? rowPatch.customLayers
            : assignedPreset.layers || [];
          const kept = preserveExistingPhonesOnPresetSwitch(r, prevPreset?.layers, targetLayers);
          if (kept.preserved) {
            rowPatch.customLayers = kept.layers;
          }
        }
      }

      if (Object.keys(rowPatch).length > 0) {
        updateRow(r.id, rowPatch);
      }
    });

    syncToTab({
      enableLayout,
      enableSubVideo,
      enablePreset,
      enablePhone,
      includeMainVideo,
      mainVideoMode,
      mainMountedFolders,
      mainVideoFiles,
      subPoolMode,
      fillMode,
      clearUnusedSlots,
      sameGenderPairing,
      batchTrimMode,
      batchTrimStart,
      batchTrimEnd,
      selectedLayoutIds,
      selectedRatios,
      followLayoutRatio,
      autoSquareForDuet,
      randomSwapMainSub,
      layoutAlgoMode,
      layoutChunkSize,
      selectedPresetIds,
      presetAlgoMode,
      presetChunkSize,
      matchPresetByLayout,
      phoneSourceMode,
      selectedPhoneGroupIds,
      phoneInlineText,
      phoneAlgoMode,
      phoneChunkSize,
      phoneApplyInviteText,
      mountedFolders,
      subVideoFiles,
      slotFolders,
      slotFiles,
    });

    await saveProjectNow();
    closeDialog('multiPresetAssign');

    const summaryParts: string[] = [];
    if (enableLayout) {
      const layoutDesc: string[] = [];
      if (selectedLayoutIds.length > 0) layoutDesc.push(`布局模板${selectedLayoutIds.length}款`);
      if (followLayoutRatio) layoutDesc.push(`跟随布局绑定画幅与视窗`);
      if (selectedRatios.length > 0) layoutDesc.push(`画布比例(${selectedRatios.join('/')})`);
      if (autoSquareForDuet) layoutDesc.push(`对播自动1:1`);
      if (randomSwapMainSub) layoutDesc.push(`主副位置随机互换`);
      summaryParts.push(`画面与画幅混排：${layoutDesc.join(' + ')}`);
    }
    if (enableSubVideo) {
      const mainLabel = includeMainVideo
        ? effectiveMainMode === 'shuffle_existing'
          ? '1号主视频跨行洗牌 + '
          : effectiveMainMode === 'dedicated'
          ? `1号主视频独立池(${mainVideoFiles.length}个) + `
          : '1号主视频与副视频同池混排 + '
        : '';
      summaryParts.push(
        subPoolMode === 'perSlot'
          ? `${mainLabel}副视频按槽位独立路径填充 (同行无重${sameGenderPairing ? '·同性别配对' : ''})`
          : `${mainLabel}副视频随机填充 (${activeSubVideoCount}个素材·同行无重${sameGenderPairing ? '·同性别配对' : ''})`
      );
    }
    if (enablePreset) {
      const unmatchedNote =
        presetAssignResult.unmatchedBuckets.length > 0
          ? `；未勾选匹配预设而保留原图层：${presetAssignResult.unmatchedBuckets
              .map((b) => `${b.layoutName}(${b.rowCount}行)`)
              .join('、')}`
          : '';
      summaryParts.push(
        `覆层预设轮配 (${selectedPresetIds.length}套${matchPresetByLayout ? ' · 按行布局分桶配对' : ''}${unmatchedNote})`
      );
    }
    if (enablePhone) {
      summaryParts.push(
        phoneAppliedRowCount > 0
          ? `号码组配发 (${activePhoneGroups.length}组 · 已替换 ${phoneAppliedRowCount} 行)`
          : `号码组配发 (${activePhoneGroups.length}组 · 命中 0 行；若号码为图片贴纸请到「图层→媒体」批量替换)`
      );
    }

    alert(
      `✅ 已成功对 ${targetRows.length} 行任务应用：\n· ${summaryParts.join('\n· ')}${
        stalePoolCount > 0
          ? `\n\n⚠️ 素材池中有 ${stalePoolCount} 个文件已不存在（被移动或删除），已自动跳过，没有分配给任何任务。`
          : ''
      }`
    );
  };

  const handleCancelModal = () => {
    const snap = modalOpenSnapshotRef.current;
    if (snap && snap.tabId === activeTabId && snap.cfg) {
      syncToTab({
        enableLayout: snap.cfg.enableLayout ?? false,
        enableSubVideo: snap.cfg.enableSubVideo,
        enablePreset: snap.cfg.enablePreset ?? true,
        enablePhone: snap.cfg.enablePhone ?? false,
        selectedLayoutIds: snap.cfg.selectedLayoutIds ?? [],
        selectedRatios: snap.cfg.selectedRatios ?? [],
        followLayoutRatio: snap.cfg.followLayoutRatio ?? true,
        autoSquareForDuet: snap.cfg.autoSquareForDuet ?? false,
        randomSwapMainSub: snap.cfg.randomSwapMainSub ?? false,
        layoutAlgoMode: snap.cfg.layoutAlgoMode ?? 'shuffle',
        layoutChunkSize: snap.cfg.layoutChunkSize ?? 3,
        selectedPresetIds: snap.cfg.selectedPresetIds ?? [],
        presetAlgoMode: snap.cfg.presetAlgoMode ?? 'cycle',
        presetChunkSize: snap.cfg.presetChunkSize ?? 5,
        matchPresetByLayout: snap.cfg.matchPresetByLayout ?? true,
        phoneSourceMode: snap.cfg.phoneSourceMode ?? 'groups',
        selectedPhoneGroupIds: snap.cfg.selectedPhoneGroupIds ?? [],
        phoneInlineText: snap.cfg.phoneInlineText ?? '',
        phoneAlgoMode: snap.cfg.phoneAlgoMode ?? 'shuffle',
        phoneChunkSize: snap.cfg.phoneChunkSize ?? 5,
        phoneApplyInviteText: snap.cfg.phoneApplyInviteText ?? false,
      });
    }
    prevTabIdRef.current = null;
    closeDialog('multiPresetAssign');
  };

  const handleCloseModal = () => {
    syncToTab({
      enableLayout,
      enableSubVideo,
      enablePreset,
      enablePhone,
      includeMainVideo,
      mainVideoMode,
      mainMountedFolders,
      mainVideoFiles,
      subPoolMode,
      fillMode,
      clearUnusedSlots,
      sameGenderPairing,
      batchTrimMode,
      batchTrimStart,
      batchTrimEnd,
      selectedLayoutIds,
      selectedRatios,
      followLayoutRatio,
      autoSquareForDuet,
      randomSwapMainSub,
      layoutAlgoMode,
      layoutChunkSize,
      selectedPresetIds,
      presetAlgoMode,
      presetChunkSize,
      matchPresetByLayout,
      phoneSourceMode,
      selectedPhoneGroupIds,
      phoneInlineText,
      phoneAlgoMode,
      phoneChunkSize,
      phoneApplyInviteText,
      mountedFolders,
      subVideoFiles,
      slotFolders,
      slotFiles,
    });
    closeDialog('multiPresetAssign');
  };

  const isAnyEnabled = enableLayout || enableSubVideo || enablePreset || enablePhone;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={handleCloseModal}
    >
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(e) => void handleDropSubVideo(e, null)}
        style={{
          width: 860,
          height: 'min(92vh, 900px)',
          maxHeight: '92vh',
          background: '#0f111a',
          border: '1px solid #232738',
          borderRadius: 12,
          boxShadow: '0 25px 60px rgba(0, 0, 0, 0.85)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#e2e8f0',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 弹窗头部 */}
        <div
          style={{
            flexShrink: 0,
            padding: '14px 20px',
            borderBottom: '1px solid #1e2235',
            background: '#141724',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                background: 'linear-gradient(135deg, #f59e0b, #8b5cf6)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                boxShadow: '0 4px 12px rgba(245, 158, 11, 0.25)',
              }}
            >
              <Sparkles size={18} />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>🎲 批量混排与配片中心</span>
                <span
                  style={{
                    fontSize: 10,
                    padding: '1px 7px',
                    background: 'rgba(16, 185, 129, 0.15)',
                    color: '#34d399',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    borderRadius: 10,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 3,
                  }}
                >
                  <ShieldCheck size={11} />
                  一键防雷同降权
                </span>
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                在同一批任务中混排画面布局与画布比例、智能混排主/副视频（同行绝不重复）、轮配覆层风格并按号码组自动配发手机号
              </div>
            </div>
          </div>
          <button
            onClick={handleCloseModal}
            className="ghost"
            style={{ padding: 6, color: '#94a3b8', borderRadius: 4 }}
          >
            <X size={18} />
          </button>
        </div>

        {/* 顶部作用范围 + 快速导航与折叠控制条 */}
        <div
          style={{
            flexShrink: 0,
            padding: '8px 20px',
            background: '#121522',
            borderBottom: '1px solid #1a1e30',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#94a3b8' }}>
            <Boxes size={13} color="#38bdf8" />
            <span style={{ fontWeight: 600, color: '#cbd5e1' }}>作用范围：</span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', marginLeft: 4 }}>
              <input
                type="radio"
                name="modalScope"
                checked={scope === 'all'}
                onChange={() => setScope('all')}
                style={{ accentColor: '#38bdf8' }}
              />
              <span>全部任务行 ({rows.length}行)</span>
            </label>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: selectedRowIds.length > 0 ? 'pointer' : 'not-allowed',
                opacity: selectedRowIds.length > 0 ? 1 : 0.45,
                marginLeft: 8,
              }}
            >
              <input
                type="radio"
                name="modalScope"
                checked={scope === 'selected'}
                disabled={selectedRowIds.length === 0}
                onChange={() => setScope('selected')}
                style={{ accentColor: '#38bdf8' }}
              />
              <span>仅选中行 ({selectedRowIds.length}行)</span>
            </label>
          </div>

          {/* 3模块快速跳转与面板收起/展开（只折叠面板，不取消已勾选状态！） */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() => {
                setOpenLayout(true);
                setTimeout(() => cardLayoutRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 20);
              }}
              style={{
                padding: '2px 8px',
                fontSize: 10.5,
                borderRadius: 4,
                border: enableLayout ? '1px solid rgba(245,158,11,0.5)' : '1px solid #262b40',
                background: enableLayout ? 'rgba(245,158,11,0.15)' : 'rgba(255,255,255,0.03)',
                color: enableLayout ? '#fbbf24' : '#94a3b8',
                cursor: 'pointer',
              }}
              title="点击展开并定位到【画面布局与画布比例】卡片"
            >
              {enableLayout ? '☑' : '☐'} ① 布局与比例
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenSubVideo(true);
                setTimeout(() => cardVideoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 20);
              }}
              style={{
                padding: '2px 8px',
                fontSize: 10.5,
                borderRadius: 4,
                border: enableSubVideo ? '1px solid rgba(16,185,129,0.5)' : '1px solid #262b40',
                background: enableSubVideo ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.03)',
                color: enableSubVideo ? '#34d399' : '#94a3b8',
                cursor: 'pointer',
              }}
              title="点击展开并定位到【主/副视频混排填充】卡片"
            >
              {enableSubVideo ? '☑' : '☐'} ② 主/副视频混排
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenPreset(true);
                setTimeout(() => cardPresetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 20);
              }}
              style={{
                padding: '2px 8px',
                fontSize: 10.5,
                borderRadius: 4,
                border: enablePreset ? '1px solid rgba(168,85,247,0.5)' : '1px solid #262b40',
                background: enablePreset ? 'rgba(168,85,247,0.15)' : 'rgba(255,255,255,0.03)',
                color: enablePreset ? '#c084fc' : '#94a3b8',
                cursor: 'pointer',
              }}
              title="点击展开并定位到【覆层预设轮配】卡片"
            >
              {enablePreset ? '☑' : '☐'} ③ 覆层预设
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenPhone(true);
                setTimeout(() => cardPhoneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 20);
              }}
              style={{
                padding: '2px 8px',
                fontSize: 10.5,
                borderRadius: 4,
                border: enablePhone ? '1px solid rgba(6,182,212,0.55)' : '1px solid #262b40',
                background: enablePhone ? 'rgba(6,182,212,0.15)' : 'rgba(255,255,255,0.03)',
                color: enablePhone ? '#22d3ee' : '#94a3b8',
                cursor: 'pointer',
              }}
              title="点击展开并定位到【号码组配发与轮配】卡片"
            >
              {enablePhone ? '☑' : '☐'} ④ 号码组
            </button>

            <span style={{ color: '#262b40' }}>|</span>
            <button
              type="button"
              onClick={() => {
                setOpenLayout(false);
                setOpenSubVideo(false);
                setOpenPreset(false);
                setOpenPhone(false);
              }}
              className="ghost"
              style={{ padding: '2px 7px', fontSize: 10.5, color: '#94a3b8', borderRadius: 3 }}
              title="仅收起面板详情以节省空间，不会取消已勾选开启的模块！"
            >
              全部折叠
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenLayout(true);
                setOpenSubVideo(true);
                setOpenPreset(true);
                setOpenPhone(true);
              }}
              className="ghost"
              style={{ padding: '2px 7px', fontSize: 10.5, color: '#38bdf8', borderRadius: 3 }}
              title="展开全部面板详情（可上下滚动浏览）"
            >
              全部展开
            </button>
          </div>
        </div>

        {/* 3 个折叠卡片主体区域（标准 block + 独立纵向滚动条，杜绝 Flexbox 挤压与嵌套滚轮卡死） */}
        <div
          ref={scrollBodyRef}
          style={{
            padding: '14px 20px 24px 20px',
            overflowY: 'scroll',
            overflowX: 'hidden',
            display: 'block',
            minHeight: 0,
            flex: '1 1 0%',
            overscrollBehavior: 'contain',
            scrollbarWidth: 'thin',
            scrollbarColor: '#64748b #0f111a',
          }}
        >
          {/* ======================================================== */}
          {/* 卡片 1: 画面布局与画布比例混排 */}
          {/* ======================================================== */}
          <div
            ref={cardLayoutRef}
            style={{
              marginBottom: 14,
              background: '#131625',
              border: enableLayout ? '1px solid #f59e0b' : '1px solid #1f2337',
              borderRadius: 8,
              overflow: ' visible',
              transition: 'border-color 0.2s',
            }}
          >
            {/* 卡片标题栏 (左侧勾选框控制是否启用，点击标题其余区域切换展开/收起面板) */}
            <div
              onClick={() => setOpenLayout((v) => !v)}
              style={{
                padding: '10px 14px',
                background: enableLayout ? 'rgba(245, 158, 11, 0.08)' : '#16192b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !enableLayout;
                    setEnableLayout(next);
                    if (next) setOpenLayout(true);
                  }}
                  style={{ display: 'flex', alignItems: 'center', padding: 2 }}
                  title={enableLayout ? '点击取消启用此模块' : '点击勾选启用此模块'}
                >
                  {enableLayout ? (
                    <CheckSquare size={17} color="#f59e0b" />
                  ) : (
                    <Square size={17} color="#64748b" />
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Film size={15} color={enableLayout ? '#f59e0b' : '#94a3b8'} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: enableLayout ? '#fef3c7' : '#cbd5e1' }}>
                    单独混排画布（可选 · 拆开用）
                  </span>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>
                    （不开启时画布跟随 ③ 预设整套套用；开启后按这里混排分屏/多格/画幅，③ 预设只套图层）
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <span
                  style={{
                    fontSize: 10.5,
                    padding: '2px 8px',
                    borderRadius: 4,
                    background: enableLayout ? 'rgba(245, 158, 11, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    color: enableLayout ? '#fbbf24' : '#64748b',
                    fontWeight: 600,
                  }}
                >
                  {enableLayout
                    ? `已启用 (${selectedLayoutIds.length}款布局${selectedRatios.length > 0 ? ` · ${selectedRatios.join('/')}` : ''})`
                    : '未勾选启用'}
                </span>
                <span style={{ fontSize: 10.5, color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  {openLayout ? '收起' : '展开'}
                  {openLayout ? <ChevronDown size={15} color="#fbbf24" /> : <ChevronRight size={15} color="#64748b" />}
                </span>
              </div>
            </div>

            {/* 卡片展开内容 */}
            {openLayout && (
              <div style={{ padding: '14px', borderTop: '1px solid #1f2337', display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* 新增：📐 画布比例设置与混排 */}
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 7,
                    background: 'rgba(245, 158, 11, 0.05)',
                    border: '1px solid rgba(245, 158, 11, 0.22)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fde68a' }}>
                        📐 画布比例设置 / 多画幅混排：
                      </span>
                      <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                        （选 1 种则全批次统一画幅；勾选多种则按下方规则跨行混排画幅）
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 11,
                          color: followLayoutRatio ? '#38bdf8' : '#cbd5e1',
                          cursor: 'pointer',
                          fontWeight: 600,
                        }}
                        title="开启后，自定义多格预设若绑定了画布比例（如 1:1 / 9:16）与视窗留白，混排时自动按其绑定画幅生效，避免比例错配"
                      >
                        <input
                          type="checkbox"
                          checked={followLayoutRatio}
                          onChange={(e) => {
                            setFollowLayoutRatio(e.target.checked);
                            if (e.target.checked && !enableLayout) setEnableLayout(true);
                          }}
                          style={{ accentColor: '#38bdf8' }}
                        />
                        <span>🎯 优先跟随布局绑定画幅与视窗（推荐）</span>
                      </label>
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 11,
                          color: autoSquareForDuet ? '#34d399' : '#cbd5e1',
                          cursor: 'pointer',
                          fontWeight: 600,
                        }}
                        title="开启后，凡是分配到【左右对播】布局的任务行，自动切换为 1:1 方形画布并全幅铺满 1080×1080"
                      >
                        <input
                          type="checkbox"
                          checked={autoSquareForDuet}
                          onChange={(e) => {
                            setAutoSquareForDuet(e.target.checked);
                            if (e.target.checked && !enableLayout) setEnableLayout(true);
                          }}
                          style={{ accentColor: '#10b981' }}
                        />
                        <span>⚡ 左右对播自动 1:1</span>
                      </label>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setSelectedRatios([])}
                      style={{
                        padding: '4px 10px',
                        fontSize: 11,
                        borderRadius: 5,
                        cursor: 'pointer',
                        fontWeight: selectedRatios.length === 0 ? 700 : 500,
                        border: selectedRatios.length === 0 ? '1px solid #38bdf8' : '1px solid #262b40',
                        background: selectedRatios.length === 0 ? 'rgba(56, 189, 248, 0.16)' : '#0d101b',
                        color: selectedRatios.length === 0 ? '#38bdf8' : '#94a3b8',
                      }}
                    >
                      {followLayoutRatio ? '跟随各布局绑定 / 保持原画幅' : '保持各行原画幅 (不改动)'}
                    </button>
                    {ALL_CANVAS_RATIOS.map((item) => {
                      const ratioOrderIdx = selectedRatios.indexOf(item.ratio);
                      const isRatioChecked = ratioOrderIdx !== -1;
                      return (
                        <div
                          key={item.ratio}
                          onClick={() => {
                            handleToggleRatio(item.ratio);
                            if (!enableLayout) setEnableLayout(true);
                          }}
                          style={{
                            padding: '4px 9px',
                            fontSize: 11,
                            borderRadius: 5,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontWeight: isRatioChecked ? 700 : 500,
                            border: isRatioChecked ? '1px solid #f59e0b' : '1px solid #262b40',
                            background: isRatioChecked ? 'rgba(245, 158, 11, 0.18)' : '#0d101b',
                            color: isRatioChecked ? '#fef3c7' : '#cbd5e1',
                          }}
                        >
                          {isRatioChecked ? <CheckSquare size={12} color="#f59e0b" /> : <Square size={12} color="#64748b" />}
                          {isRatioChecked && selectedRatios.length >= 2 && (
                            <span
                              style={{
                                width: 15,
                                height: 15,
                                borderRadius: '50%',
                                background: '#d97706',
                                color: '#fff',
                                fontSize: 9,
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {ratioOrderIdx + 1}
                            </span>
                          )}
                          <span>{item.icon} {item.label}</span>
                          <span style={{ fontSize: 9.5, color: isRatioChecked ? '#fbbf24' : '#64748b' }}>({item.desc})</span>
                          {isRatioChecked && selectedRatios.length >= 2 && (
                            <span style={{ display: 'inline-flex', gap: 1, marginLeft: 2 }} onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                disabled={ratioOrderIdx === 0}
                                onClick={(e) => handleMoveRatioOrder(item.ratio, -1, e)}
                                className="ghost"
                                style={{ padding: '1px 2px', opacity: ratioOrderIdx === 0 ? 0.3 : 1, color: '#fbbf24' }}
                                title="顺序前移"
                              >
                                <ArrowLeft size={10} />
                              </button>
                              <button
                                type="button"
                                disabled={ratioOrderIdx === selectedRatios.length - 1}
                                onClick={(e) => handleMoveRatioOrder(item.ratio, 1, e)}
                                className="ghost"
                                style={{ padding: '1px 2px', opacity: ratioOrderIdx === selectedRatios.length - 1 ? 0.3 : 1, color: '#fbbf24' }}
                                title="顺序后移"
                              >
                                <ArrowRight size={10} />
                              </button>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 快捷勾选工具栏 */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600 }}>
                    选择参与混排的布局模板 ({selectedLayoutIds.length}/{allLayoutChoices.length}，若清空则保持各行原布局)：
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      onClick={() => {
                        handleSelectAllLayouts();
                        if (!enableLayout) setEnableLayout(true);
                      }}
                      className="ghost"
                      style={{ padding: '2px 7px', fontSize: 10, color: '#38bdf8' }}
                    >
                      全选
                    </button>
                    <button
                      onClick={() => {
                        handleSelectBasicLayoutsOnly();
                        if (!enableLayout) setEnableLayout(true);
                      }}
                      className="ghost"
                      style={{ padding: '2px 7px', fontSize: 10, color: '#34d399' }}
                    >
                      仅基础分屏
                    </button>
                    <button
                      onClick={() => {
                        handleSelectGridOnly();
                        if (!enableLayout) setEnableLayout(true);
                      }}
                      className="ghost"
                      style={{ padding: '2px 7px', fontSize: 10, color: '#a78bfa' }}
                    >
                      仅多宫格
                    </button>
                    {mergedCustomGridPresets.length > 0 && (
                      <button
                        onClick={() => {
                          handleSelectCustomLayoutsOnly();
                          if (!enableLayout) setEnableLayout(true);
                        }}
                        className="ghost"
                        style={{ padding: '2px 7px', fontSize: 10, color: '#fbbf24' }}
                      >
                        仅自定义 ({mergedCustomGridPresets.length})
                      </button>
                    )}
                    <button onClick={handleClearLayouts} className="ghost" style={{ padding: '2px 7px', fontSize: 10, color: '#94a3b8' }}>
                      清空(保持原布局)
                    </button>
                  </div>
                </div>

                {/* 模板选择卡片网格（不设内嵌小滚动条，防止鼠标滚轮被内层拦截导致外层无法下滑） */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(225px, 1fr))',
                    gap: 8,
                    padding: 2,
                  }}
                >
                  {allLayoutChoices.map((choice) => {
                    const layoutOrderIdx = selectedLayoutIds.indexOf(choice.id);
                    const isChecked = layoutOrderIdx !== -1;
                    const isCustomLayout = choice.category === 'custom_grid';
                    return (
                      <div
                        key={choice.id}
                        onClick={() => {
                          handleToggleLayout(choice.id);
                          if (!enableLayout) setEnableLayout(true);
                        }}
                        style={{
                          padding: '7px 10px',
                          background: isChecked
                            ? 'rgba(245, 158, 11, 0.14)'
                            : isCustomLayout
                            ? 'rgba(245, 158, 11, 0.05)'
                            : 'rgba(255, 255, 255, 0.02)',
                          border: isChecked
                            ? '1px solid #f59e0b'
                            : isCustomLayout
                            ? '1px solid rgba(245, 158, 11, 0.35)'
                            : '1px solid #1e2235',
                          borderRadius: 6,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          transition: 'all 0.12s ease',
                        }}
                      >
                        {isChecked ? (
                          <CheckSquare size={14} color="#f59e0b" style={{ flexShrink: 0 }} />
                        ) : (
                          <Square size={14} color={isCustomLayout ? '#f59e0b' : '#64748b'} style={{ flexShrink: 0 }} />
                        )}
                        {isChecked && selectedLayoutIds.length >= 2 && (
                          <span
                            style={{
                              width: 15,
                              height: 15,
                              borderRadius: '50%',
                              background: '#d97706',
                              color: '#fff',
                              fontSize: 9,
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            {layoutOrderIdx + 1}
                          </span>
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{ fontSize: 11, fontWeight: isChecked || isCustomLayout ? 700 : 500, color: isChecked ? '#fff' : isCustomLayout ? '#fde68a' : '#cbd5e1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            title={`${choice.name}${choice.description ? `\n${choice.description}` : ''}`}
                          >
                            {choice.name}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 3, marginTop: 2, flexWrap: 'wrap' }}>
                            {isCustomLayout && (
                              <span
                                style={{
                                  fontSize: 8.5,
                                  lineHeight: '13px',
                                  padding: '0 3px',
                                  borderRadius: 3,
                                  background: 'rgba(245, 158, 11, 0.2)',
                                  color: '#fbbf24',
                                }}
                              >
                                自定义
                              </span>
                            )}
                            {choice.boundCanvasRatio && (
                              <span
                                style={{
                                  fontSize: 8.5,
                                  lineHeight: '13px',
                                  padding: '0 3px',
                                  borderRadius: 3,
                                  background: 'rgba(56, 189, 248, 0.2)',
                                  color: '#7dd3fc',
                                  fontWeight: 700,
                                }}
                                title={`该布局已绑定 ${choice.boundCanvasRatio} 画布比例`}
                              >
                                {choice.boundCanvasRatio}
                              </span>
                            )}
                            {choice.windowEnabled && (
                              <span
                                style={{
                                  fontSize: 8.5,
                                  lineHeight: '13px',
                                  padding: '0 3px',
                                  borderRadius: 3,
                                  background: 'rgba(52, 211, 153, 0.18)',
                                  color: '#6ee7b7',
                                }}
                                title="该布局已绑定视窗留白配置"
                              >
                                视窗
                              </span>
                            )}
                            <span
                              style={{
                                fontSize: 8.5,
                                lineHeight: '13px',
                                padding: '0 3px',
                                borderRadius: 3,
                                background: choice.category === 'basic' ? 'rgba(56, 189, 248, 0.15)' : 'rgba(168, 85, 247, 0.15)',
                                color: choice.category === 'basic' ? '#38bdf8' : '#c084fc',
                              }}
                            >
                              需{choice.subVideoSlotsNeeded}副
                            </span>
                          </div>
                        </div>
                        {isChecked && selectedLayoutIds.length >= 2 && (
                          <div style={{ display: 'flex', gap: 1, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              disabled={layoutOrderIdx === 0}
                              onClick={(e) => handleMoveLayoutOrder(choice.id, -1, e)}
                              className="ghost"
                              style={{ padding: '1px 2px', opacity: layoutOrderIdx === 0 ? 0.3 : 1, color: '#fbbf24' }}
                              title="轮配顺序前移"
                            >
                              <ArrowLeft size={10.5} />
                            </button>
                            <button
                              type="button"
                              disabled={layoutOrderIdx === selectedLayoutIds.length - 1}
                              onClick={(e) => handleMoveLayoutOrder(choice.id, 1, e)}
                              className="ghost"
                              style={{ padding: '1px 2px', opacity: layoutOrderIdx === selectedLayoutIds.length - 1 ? 0.3 : 1, color: '#fbbf24' }}
                              title="轮配顺序后移"
                            >
                              <ArrowRight size={10.5} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* 混排分配规则 + 主副视频画面位置随机互换 */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, borderTop: '1px dashed #1e2235', paddingTop: 10, fontSize: 11 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ color: '#fbbf24', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Shuffle size={12} />
                      混排规则：
                    </span>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="layoutAlgo"
                        checked={layoutAlgoMode === 'shuffle'}
                        onChange={() => setLayoutAlgoMode('shuffle')}
                        style={{ accentColor: '#f59e0b' }}
                      />
                      <span>均摊洗牌 (推荐)</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="layoutAlgo"
                        checked={layoutAlgoMode === 'cycle'}
                        onChange={() => setLayoutAlgoMode('cycle')}
                        style={{ accentColor: '#f59e0b' }}
                      />
                      <span>顺序轮替 (A→B→C)</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="layoutAlgo"
                        checked={layoutAlgoMode === 'random'}
                        onChange={() => setLayoutAlgoMode('random')}
                        style={{ accentColor: '#f59e0b' }}
                      />
                      <span>独立真随机</span>
                    </label>
                  </div>

                  {/* 新增：随机互换主/副视频画面位置 */}
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: 'pointer',
                      padding: '3px 8px',
                      borderRadius: 5,
                      background: randomSwapMainSub ? 'rgba(245, 158, 11, 0.16)' : 'rgba(255, 255, 255, 0.03)',
                      border: randomSwapMainSub ? '1px solid #f59e0b' : '1px solid #262b40',
                      color: randomSwapMainSub ? '#fde68a' : '#cbd5e1',
                      fontWeight: 600,
                    }}
                    title="开启后，各行的主视频与副视频将随机互换上下/左右/大小窗位置（双分屏上下互换、对播左右互换、画中画大小窗互换、多宫格左右镜像）"
                  >
                    <input
                      type="checkbox"
                      checked={randomSwapMainSub}
                      onChange={(e) => {
                        setRandomSwapMainSub(e.target.checked);
                        if (e.target.checked && !enableLayout) setEnableLayout(true);
                      }}
                      style={{ accentColor: '#f59e0b' }}
                    />
                    <span>🔄 随机互换主/副视频画面位置 (上下/左右/大小窗)</span>
                  </label>
                  {randomSwapMainSub && (
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        cursor: 'pointer',
                        padding: '3px 8px',
                        borderRadius: 5,
                        background: mirrorLayersOnSwap ? 'rgba(245, 158, 11, 0.1)' : 'rgba(255, 255, 255, 0.03)',
                        border: '1px solid #262b40',
                        color: mirrorLayersOnSwap ? '#fde68a' : '#94a3b8',
                        fontWeight: 600,
                      }}
                      title="互换后图层自动对称：左右互换（对播 / 多格）→ 图层左右镜像；上下互换（双屏 / 三屏）→ 不跟随分界线的图层上下镜像，跟随分界线的保持不动"
                    >
                      <input
                        type="checkbox"
                        checked={mirrorLayersOnSwap}
                        onChange={(e) => {
                          setMirrorLayersOnSwap(e.target.checked);
                          try {
                            window.localStorage.setItem('split-studio.mirrorLayersOnSwap', e.target.checked ? '1' : '0');
                          } catch {
                            // ignore
                          }
                        }}
                        style={{ accentColor: '#f59e0b' }}
                      />
                      <span>↔ 图层跟着对称</span>
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ======================================================== */}
          {/* 卡片 2: 主/副视频批量随机填充与混排 */}
          {/* ======================================================== */}
          <div
            ref={cardVideoRef}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
              if (!isDraggingSubVideo) setIsDraggingSubVideo(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDraggingSubVideo(false);
              }
            }}
            onDrop={(e) => void handleDropSubVideo(e, null)}
            style={{
              marginBottom: 14,
              background: '#131625',
              border: isDraggingSubVideo
                ? '2px dashed #34d399'
                : enableSubVideo
                ? '1px solid #10b981'
                : '1px solid #1f2337',
              borderRadius: 8,
              overflow: 'visible',
              transition: 'border-color 0.2s, box-shadow 0.2s',
              boxShadow: isDraggingSubVideo ? '0 0 20px rgba(16, 185, 129, 0.25)' : 'none',
            }}
          >
            {/* 卡片标题栏 (左侧勾选框控制是否启用，点击其余区域展开/收起面板) */}
            <div
              onClick={() => setOpenSubVideo((v) => !v)}
              style={{
                padding: '10px 14px',
                background: enableSubVideo ? 'rgba(16, 185, 129, 0.08)' : '#16192b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !enableSubVideo;
                    setEnableSubVideo(next);
                    if (next) setOpenSubVideo(true);
                  }}
                  style={{ display: 'flex', alignItems: 'center', padding: 2 }}
                  title={enableSubVideo ? '点击取消启用此模块' : '点击勾选启用此模块'}
                >
                  {enableSubVideo ? (
                    <CheckSquare size={17} color="#10b981" />
                  ) : (
                    <Square size={17} color="#64748b" />
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Video size={15} color={enableSubVideo ? '#10b981' : '#94a3b8'} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: enableSubVideo ? '#d1fae5' : '#cbd5e1' }}>
                    主/副视频批量随机填充与混排
                  </span>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>
                    （支持设置 1号主视频素材池、主副同池混排、或按 2~6号槽位分路径填充·同行无重）
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <span
                  style={{
                    fontSize: 10.5,
                    padding: '2px 8px',
                    borderRadius: 4,
                    background: enableSubVideo ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    color: enableSubVideo ? '#34d399' : '#64748b',
                    fontWeight: 600,
                  }}
                >
                  {enableSubVideo
                    ? `主视频池 ${mainVideoFiles.length} 个 · 副视频池 ${activeSubVideoCount} 个`
                    : '未勾选启用 (可直接拖入文件夹)'}
                </span>
                <span style={{ fontSize: 10.5, color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  {openSubVideo ? '收起' : '展开'}
                  {openSubVideo ? <ChevronDown size={15} color="#34d399" /> : <ChevronRight size={15} color="#64748b" />}
                </span>
              </div>
            </div>

            {/* 卡片展开内容 */}
            {openSubVideo && (
              <div style={{ padding: '14px', borderTop: '1px solid #1f2337', display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* 常驻可见：⭐ 1号主视频素材池与混排设置区 */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                    if (!isDraggingMainSlot) setIsDraggingMainSlot(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setIsDraggingMainSlot(false);
                    }
                  }}
                  onDrop={(e) => void handleDropSubVideo(e, 'longVideo')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: isDraggingMainSlot
                      ? 'rgba(245, 158, 11, 0.16)'
                      : includeMainVideo
                      ? 'rgba(245, 158, 11, 0.08)'
                      : 'rgba(245, 158, 11, 0.03)',
                    border: isDraggingMainSlot
                      ? '2px dashed #f59e0b'
                      : includeMainVideo
                      ? '1px solid rgba(245, 158, 11, 0.45)'
                      : '1px dashed rgba(245, 158, 11, 0.3)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        cursor: 'pointer',
                        fontWeight: 700,
                        fontSize: 12,
                        color: includeMainVideo ? '#fde68a' : '#f8fafc',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={includeMainVideo}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setIncludeMainVideo(checked);
                          if (checked && !enableSubVideo) setEnableSubVideo(true);
                          syncToTab({ includeMainVideo: checked, enableSubVideo: checked ? true : enableSubVideo });
                        }}
                        style={{ accentColor: '#f59e0b' }}
                      />
                      <span>⭐ 1号主视频素材池与混排设置（勾选或直接拖入主视频文件夹即可让主视频参与混排）</span>
                    </label>

                    <div style={{ display: 'inline-flex', background: '#0b0d17', padding: 2, borderRadius: 5, border: '1px solid #282d46', gap: 4 }}>
                      <button
                        type="button"
                        onClick={() => {
                          setIncludeMainVideo(true);
                          setMainVideoMode('dedicated');
                          if (!enableSubVideo) setEnableSubVideo(true);
                          syncToTab({ includeMainVideo: true, mainVideoMode: 'dedicated', enableSubVideo: true });
                        }}
                        style={{
                          padding: '3px 8px',
                          fontSize: 10.5,
                          borderRadius: 4,
                          border: 'none',
                          cursor: 'pointer',
                          fontWeight: 600,
                          background: includeMainVideo && mainVideoMode === 'dedicated' ? 'rgba(245, 158, 11, 0.25)' : 'transparent',
                          color: includeMainVideo && mainVideoMode === 'dedicated' ? '#fbbf24' : '#94a3b8',
                        }}
                        title="为 1号主视频单独挂载专属文件夹/素材池，与副视频池分开抽取"
                      >
                        📁 独立1号主视频池 ({mainVideoFiles.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIncludeMainVideo(true);
                          setMainVideoMode('shared');
                          if (!enableSubVideo) setEnableSubVideo(true);
                          syncToTab({ includeMainVideo: true, mainVideoMode: 'shared', enableSubVideo: true });
                        }}
                        style={{
                          padding: '3px 8px',
                          fontSize: 10.5,
                          borderRadius: 4,
                          border: 'none',
                          cursor: 'pointer',
                          fontWeight: 600,
                          background: includeMainVideo && mainVideoMode === 'shared' ? 'rgba(16, 185, 129, 0.25)' : 'transparent',
                          color: includeMainVideo && mainVideoMode === 'shared' ? '#34d399' : '#94a3b8',
                        }}
                        title="1号主视频与2~6号副视频从下方同一个素材池中抽取，且严格保证同一行内主视频与所有副视频绝不重复"
                      >
                        🌐 与副视频共用下方同池
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIncludeMainVideo(true);
                          setMainVideoMode('shuffle_existing');
                          if (!enableSubVideo) setEnableSubVideo(true);
                          syncToTab({ includeMainVideo: true, mainVideoMode: 'shuffle_existing', enableSubVideo: true });
                        }}
                        style={{
                          padding: '3px 8px',
                          fontSize: 10.5,
                          borderRadius: 4,
                          border: 'none',
                          cursor: 'pointer',
                          fontWeight: 600,
                          background: includeMainVideo && mainVideoMode === 'shuffle_existing' ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                          color: includeMainVideo && mainVideoMode === 'shuffle_existing' ? '#38bdf8' : '#94a3b8',
                        }}
                        title="无需额外导入文件夹，直接将当前表格各行已有的 1号主视频跨行打乱洗牌重排"
                      >
                        🔀 现有主视频跨行洗牌 ({existingMainVideoCount}行)
                      </button>
                    </div>
                  </div>

                  {/* 常驻展示：1号主视频专属素材池拖拽与选择栏 */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: '#0c0e18',
                      border: '1px solid rgba(245, 158, 11, 0.35)',
                      fontSize: 11,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                      <span style={{ fontWeight: 700, color: '#fbbf24', flexShrink: 0 }}>
                        📂 1号主视频素材池：
                      </span>
                      {mainMountedFolders.length > 0 ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, minWidth: 0 }}>
                          {mainMountedFolders.map((fd) => {
                            const isFilesOnly = fd.sourceType === 'files';
                            return (
                              <span
                                key={`${fd.sourceType || 'folder'}:${fd.folderPath}`}
                                style={{
                                  fontSize: 10,
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  background: isFilesOnly
                                    ? 'rgba(56, 189, 248, 0.16)'
                                    : 'rgba(245, 158, 11, 0.16)',
                                  color: isFilesOnly ? '#bae6fd' : '#fde68a',
                                  border: isFilesOnly
                                    ? '1px solid rgba(56, 189, 248, 0.35)'
                                    : '1px solid rgba(245, 158, 11, 0.35)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                                title={
                                  isFilesOnly
                                    ? `仅选定此目录下的 ${fd.files.length} 个文件（不会自动扫描同目录其他文件）\n${fd.folderPath}`
                                    : `已挂载整个文件夹（${fd.files.length} 个素材）\n${fd.folderPath}`
                                }
                              >
                                <span>{isFilesOnly ? '📄' : '📁'} {fd.folderName} ({fd.files.length})</span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveMainMountedFolder(fd.folderPath)}
                                  className="ghost"
                                  style={{ padding: 0, width: 12, height: 12, color: '#fca5a5', lineHeight: 1, cursor: 'pointer' }}
                                >
                                  ×
                                </button>
                              </span>
                            );
                          })}
                          <span style={{ fontSize: 10, color: '#fbbf24', fontWeight: 600 }}>
                            共 {mainVideoFiles.length} 个主视频
                          </span>
                        </div>
                      ) : mainVideoFiles.length > 0 ? (
                        <span style={{ fontSize: 10.5, color: '#fbbf24', fontWeight: 600 }}>
                          ✅ 已载入 {mainVideoFiles.length} 个主视频素材
                        </span>
                      ) : (
                        <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                          直接将【1号主视频文件夹/视频】拖入此处，或点击右侧按钮选择（也可点上方「与副视频共用下方同池」）
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => void handlePickSubVideoFolder('longVideo')}
                        className="rbt-btn"
                        style={{
                          padding: '4px 9px',
                          fontSize: 10.5,
                          background: 'rgba(245, 158, 11, 0.18)',
                          borderColor: 'rgba(245, 158, 11, 0.45)',
                          color: '#fbbf24',
                          fontWeight: 600,
                        }}
                      >
                        📁 选择主视频文件夹
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePickSubVideoFiles('longVideo')}
                        className="rbt-btn"
                        style={{
                          padding: '4px 9px',
                          fontSize: 10.5,
                          background: 'rgba(56, 189, 248, 0.15)',
                          borderColor: 'rgba(56, 189, 248, 0.4)',
                          color: '#38bdf8',
                          fontWeight: 600,
                        }}
                      >
                        + 多选主视频
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePasteSubVideoPaths('longVideo')}
                        className="rbt-btn"
                        style={{
                          padding: '4px 9px',
                          fontSize: 10.5,
                          background: 'rgba(168, 85, 247, 0.15)',
                          borderColor: 'rgba(168, 85, 247, 0.4)',
                          color: '#c084fc',
                          fontWeight: 600,
                        }}
                      >
                        📋 粘贴主视频路径
                      </button>
                      {mainVideoFiles.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearMainVideoPool}
                          className="ghost"
                          style={{ padding: '4px 6px', fontSize: 10.5, color: '#f87171' }}
                        >
                          清空
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 方案 C：主视频按比例 (%) 精准分配面板（默认折叠，支持单视频 & 文件夹配比） */}
                  <MainVideoRatioPanel
                    files={
                      mainVideoMode === 'shuffle_existing'
                        ? Array.from(
                            new Set(
                              targetRows
                                .map((r) => r.longVideo?.trim() || '')
                                .filter(Boolean)
                            )
                          )
                        : mainVideoFiles.length > 0
                          ? mainVideoFiles
                          : subVideoFiles
                    }
                    folders={
                      mainVideoMode === 'shuffle_existing'
                        ? []
                        : mainVideoFiles.length > 0
                          ? mainMountedFolders
                          : []
                    }
                    totalRows={targetRows.length}
                    ratioMode={mainVideoRatioMode}
                    ratios={mainVideoRatios}
                    onChangeMode={(nextMode) => {
                      setMainVideoRatioMode(nextMode);
                      setMainVideoRatios({});
                      syncToTab({ mainVideoRatioMode: nextMode, mainVideoRatios: {} });
                    }}
                    onChangeRatios={(nextRatios) => {
                      setMainVideoRatios(nextRatios);
                      if (!includeMainVideo && Object.keys(nextRatios).length > 0) {
                        setIncludeMainVideo(true);
                        if (!enableSubVideo) setEnableSubVideo(true);
                        syncToTab({
                          mainVideoRatios: nextRatios,
                          includeMainVideo: true,
                          enableSubVideo: true,
                        });
                      } else {
                        syncToTab({ mainVideoRatios: nextRatios });
                      }
                    }}
                  />
                </div>

                {/* 顶栏：统一混排池 vs 按槽位分路径独立池 切换 */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'inline-flex', background: '#0b0d17', padding: 3, borderRadius: 6, border: '1px solid #1e2438', gap: 4 }}>
                    <button
                      type="button"
                      onClick={() => handleSwitchSubPoolMode('unified')}
                      style={{
                        padding: '4px 10px',
                        fontSize: 11,
                        borderRadius: 4,
                        border: 'none',
                        cursor: 'pointer',
                        fontWeight: 600,
                        background: subPoolMode === 'unified' ? 'rgba(16, 185, 129, 0.22)' : 'transparent',
                        color: subPoolMode === 'unified' ? '#34d399' : '#94a3b8',
                      }}
                    >
                      🌐 统一混排素材池（所有槽位共用·同行无重）
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchSubPoolMode('perSlot')}
                      style={{
                        padding: '4px 10px',
                        fontSize: 11,
                        borderRadius: 4,
                        border: 'none',
                        cursor: 'pointer',
                        fontWeight: 600,
                        background: subPoolMode === 'perSlot' ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                        color: subPoolMode === 'perSlot' ? '#38bdf8' : '#94a3b8',
                      }}
                    >
                      🗂️ 按槽位分路径填充（1号主视频/2~6号副视频独立文件夹）
                    </button>
                  </div>

                  <div style={{ fontSize: 11, color: activeSubVideoCount > 0 || mainVideoFiles.length > 0 ? '#34d399' : '#f59e0b', fontWeight: 600 }}>
                    {isScanningDrop ? (
                      '⏳ 正在扫描读取文件夹与视频素材...'
                    ) : activeSubVideoCount > 0 || mainVideoFiles.length > 0 ? (
                      `✅ 已载入 ${activeSubVideoCount} 个副视频${mainVideoFiles.length > 0 ? ` + ${mainVideoFiles.length} 个主视频` : ''}`
                    ) : (
                      '⚠️ 请直接把文件夹拖入下方区域，或点击按钮选择'
                    )}
                  </div>
                </div>

                {/* 核心文件夹/文件拖拽区 + 快捷按钮栏 */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                    if (!isDraggingSubVideo) setIsDraggingSubVideo(true);
                  }}
                  onDrop={(e) => void handleDropSubVideo(e, null)}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 8,
                    border: isDraggingSubVideo ? '2px dashed #34d399' : '1.5px dashed rgba(16, 185, 129, 0.45)',
                    background: isDraggingSubVideo ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.04)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        background: 'rgba(16, 185, 129, 0.15)',
                        border: '1px solid rgba(16, 185, 129, 0.35)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#34d399',
                        flexShrink: 0,
                      }}
                    >
                      <Folder size={17} />
                    </div>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#d1fae5' }}>
                        {isDraggingSubVideo
                          ? '📂 松开鼠标：立即批量挂载全部拖入的文件夹与视频！'
                          : subPoolMode === 'perSlot'
                          ? '📂 支持一次拖入多个文件夹（自动依次分配给各视频槽位）'
                          : '📂 将一个或多个【文件夹 / 视频文件】直接拖拽到此处'}
                      </div>
                      <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 2 }}>
                        支持一次框选拖入多个文件夹、自动递归扫描子文件夹；或在资源管理器按 Ctrl+Shift+C 复制地址后点「粘贴路径」
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={() => void handlePickSubVideoFolder(null)}
                      className="rbt-btn"
                      style={{
                        padding: '5px 10px',
                        fontSize: 11,
                        background: 'rgba(16, 185, 129, 0.18)',
                        borderColor: 'rgba(16, 185, 129, 0.45)',
                        color: '#34d399',
                        fontWeight: 600,
                      }}
                      title="选择视频文件夹（若选择总目录会自动递归读取所有子文件夹内的视频）"
                    >
                      <Folder size={12} style={{ marginRight: 4 }} />
                      选择文件夹
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePickSubVideoFiles(null)}
                      className="rbt-btn"
                      style={{
                        padding: '5px 10px',
                        fontSize: 11,
                        background: 'rgba(56, 189, 248, 0.15)',
                        borderColor: 'rgba(56, 189, 248, 0.4)',
                        color: '#38bdf8',
                        fontWeight: 600,
                      }}
                    >
                      <Plus size={12} style={{ marginRight: 4 }} />
                      多选文件
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePasteSubVideoPaths(null)}
                      className="rbt-btn"
                      style={{
                        padding: '5px 10px',
                        fontSize: 11,
                        background: 'rgba(168, 85, 247, 0.15)',
                        borderColor: 'rgba(168, 85, 247, 0.4)',
                        color: '#c084fc',
                        fontWeight: 600,
                      }}
                      title="在资源管理器中选中一个或多个文件夹，按 Ctrl+Shift+C 复制为路径，点击此按钮即可一次全部挂载！"
                    >
                      📋 粘贴路径
                    </button>
                    {(activeSubVideoCount > 0 || mainVideoFiles.length > 0) && (
                      <button
                        type="button"
                        onClick={handleClearSubVideoPool}
                        className="ghost"
                        style={{ padding: '5px 8px', fontSize: 11, color: '#f87171' }}
                      >
                        <Trash2 size={12} style={{ marginRight: 3 }} />
                        清空
                      </button>
                    )}
                  </div>
                </div>

                {/* 模式 A：统一混排池的已挂载文件夹标签与文件预览 */}
                {subPoolMode === 'unified' && (
                  <>
                    {mountedFolders.length > 0 && (() => {
                      const allFilesOnly = mountedFolders.every((mf) => mf.sourceType === 'files');
                      const allRealFolders = mountedFolders.every((mf) => mf.sourceType !== 'files');
                      const groupLabel = allFilesOnly
                        ? `已选定文件组 (${mountedFolders.length})：`
                        : allRealFolders
                        ? `已挂载文件夹 (${mountedFolders.length})：`
                        : `已挂载素材源 (${mountedFolders.length})：`;
                      return (
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 600 }}>
                            {groupLabel}
                          </span>
                          {mountedFolders.map((mf) => {
                            const isFilesOnly = mf.sourceType === 'files';
                            return (
                              <span
                                key={`${mf.sourceType || 'folder'}:${mf.folderPath}`}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  padding: '2px 8px',
                                  borderRadius: 5,
                                  fontSize: 10.5,
                                  background: isFilesOnly
                                    ? 'rgba(56, 189, 248, 0.14)'
                                    : 'rgba(16, 185, 129, 0.14)',
                                  border: isFilesOnly
                                    ? '1px solid rgba(56, 189, 248, 0.38)'
                                    : '1px solid rgba(16, 185, 129, 0.35)',
                                  color: isFilesOnly ? '#bae6fd' : '#a7f3d0',
                                }}
                                title={
                                  isFilesOnly
                                    ? `仅挂载选定的 ${mf.files.length} 个文件（绝不会自动扫描同目录其他文件）\n目录：${mf.folderPath}`
                                    : `已挂载整个文件夹（${mf.files.length} 个素材）\n目录：${mf.folderPath}`
                                }
                              >
                                {isFilesOnly ? (
                                  <FileVideo size={11} color="#38bdf8" />
                                ) : (
                                  <Folder size={11} color="#34d399" />
                                )}
                                <span>{mf.folderName}</span>
                                <span style={{ color: isFilesOnly ? '#38bdf8' : '#34d399', fontWeight: 700 }}>
                                  ({mf.files.length})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveMountedFolder(mf.folderPath, mf.sourceType)}
                                  className="ghost"
                                  style={{ padding: 0, width: 14, height: 14, color: '#fca5a5', lineHeight: 1 }}
                                  title={isFilesOnly ? '移除此批选定文件' : '移除此文件夹'}
                                >
                                  ×
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      );
                    })()}

                    {subVideoFiles.length > 0 && (
                      <div
                        style={{
                          background: '#0c0e18',
                          border: '1px solid #1c2033',
                          borderRadius: 6,
                          padding: '8px 10px',
                          maxHeight: 110,
                          overflowY: 'auto',
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 6,
                        }}
                      >
                        {subVideoFiles.map((file) => {
                          const name = file.split(/[\\/]/).pop() || file;
                          return (
                            <span
                              key={file}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                fontSize: 10,
                                padding: '2px 6px',
                                background: '#161928',
                                border: '1px solid #282d46',
                                borderRadius: 4,
                                color: '#94a3b8',
                                maxWidth: 190,
                              }}
                              title={file}
                            >
                              <span
                                style={{
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {name}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveSingleSubVideoFile(file)}
                                className="ghost"
                                style={{
                                  padding: 0,
                                  width: 12,
                                  height: 12,
                                  fontSize: 10,
                                  color: '#64748b',
                                  lineHeight: 1,
                                  flexShrink: 0,
                                  cursor: 'pointer',
                                }}
                                title={`从本批素材池移除「${name}」`}
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                {/* 模式 B：按槽位分路径独立挂载 (含 ⭐ 1号主视频 + 2号~6号副视频) */}
                {subPoolMode === 'perSlot' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {/* 1号主视频独立槽位行 */}
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                        if (!isDraggingMainSlot) setIsDraggingMainSlot(true);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setIsDraggingMainSlot(false);
                        }
                      }}
                      onDrop={(e) => void handleDropSubVideo(e, 'longVideo')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '6px 10px',
                        borderRadius: 6,
                        background: isDraggingMainSlot
                          ? 'rgba(245, 158, 11, 0.18)'
                          : mainVideoFiles.length > 0
                          ? 'rgba(245, 158, 11, 0.08)'
                          : '#0c0e18',
                        border: isDraggingMainSlot
                          ? '1.5px dashed #f59e0b'
                          : mainVideoFiles.length > 0
                          ? '1px solid rgba(245, 158, 11, 0.4)'
                          : '1px solid #1c2033',
                        fontSize: 11,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                        <span
                          style={{
                            fontWeight: 700,
                            color: mainVideoFiles.length > 0 || includeMainVideo ? '#fbbf24' : '#cbd5e1',
                            minWidth: 118,
                            flexShrink: 0,
                          }}
                        >
                          ⭐ 1号主视频 (主讲)
                        </span>
                        {mainMountedFolders.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, minWidth: 0 }}>
                            {mainMountedFolders.map((fd) => {
                              const isFilesOnly = fd.sourceType === 'files';
                              return (
                                <span
                                  key={`${fd.sourceType || 'folder'}:${fd.folderPath}`}
                                  style={{
                                    fontSize: 10,
                                    padding: '1px 6px',
                                    borderRadius: 4,
                                    background: isFilesOnly
                                      ? 'rgba(56, 189, 248, 0.16)'
                                      : 'rgba(245, 158, 11, 0.16)',
                                    color: isFilesOnly ? '#bae6fd' : '#fde68a',
                                    border: isFilesOnly
                                      ? '1px solid rgba(56, 189, 248, 0.35)'
                                      : '1px solid rgba(245, 158, 11, 0.35)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                  }}
                                  title={
                                    isFilesOnly
                                      ? `仅选定此目录下的 ${fd.files.length} 个文件（不会自动扫描同目录其他文件）\n${fd.folderPath}`
                                      : `已挂载整个文件夹（${fd.files.length} 个素材）\n${fd.folderPath}`
                                  }
                                >
                                  <span>{isFilesOnly ? '📄' : '📁'} {fd.folderName} ({fd.files.length})</span>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveMainMountedFolder(fd.folderPath, fd.sourceType)}
                                    className="ghost"
                                    style={{ padding: 0, width: 12, height: 12, color: '#fca5a5', lineHeight: 1, cursor: 'pointer' }}
                                  >
                                    ×
                                  </button>
                                </span>
                              );
                            })}
                            <span style={{ fontSize: 10, color: '#fbbf24', fontWeight: 600 }}>
                              共 {mainVideoFiles.length} 个
                            </span>
                          </div>
                        ) : mainVideoFiles.length > 0 ? (
                          <span style={{ fontSize: 10.5, color: '#fbbf24' }}>
                            已选 {mainVideoFiles.length} 个主视频文件
                          </span>
                        ) : (
                          <span style={{ fontSize: 10.5, color: '#64748b' }}>
                            直接把文件夹拖到此行挂载 1号主视频池（或开启上方「现有主视频跨行洗牌」）
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={() => void handlePickSubVideoFolder('longVideo')}
                          className="rbt-btn"
                          style={{
                            padding: '2px 8px',
                            fontSize: 10.5,
                            background: 'rgba(245, 158, 11, 0.15)',
                            borderColor: 'rgba(245, 158, 11, 0.38)',
                            color: '#fbbf24',
                          }}
                        >
                          📁 选文件夹
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePickSubVideoFiles('longVideo')}
                          className="rbt-btn"
                          style={{
                            padding: '2px 8px',
                            fontSize: 10.5,
                            background: 'rgba(56, 189, 248, 0.12)',
                            borderColor: 'rgba(56, 189, 248, 0.35)',
                            color: '#38bdf8',
                          }}
                        >
                          +选文件
                        </button>
                        {mainVideoFiles.length > 0 && (
                          <button
                            type="button"
                            onClick={handleClearMainVideoPool}
                            className="ghost"
                            style={{ padding: '2px 6px', fontSize: 10.5, color: '#f87171' }}
                          >
                            清空
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 方案 C（按槽位分路径视图同步常驻）：主视频按比例 (%) 精准分配面板 */}
                    <MainVideoRatioPanel
                      files={
                        mainVideoMode === 'shuffle_existing'
                          ? Array.from(
                              new Set(
                                targetRows
                                  .map((r) => r.longVideo?.trim() || '')
                                  .filter(Boolean)
                              )
                            )
                          : mainVideoFiles
                      }
                      folders={mainVideoMode === 'shuffle_existing' ? [] : mainMountedFolders}
                      totalRows={targetRows.length}
                      ratioMode={mainVideoRatioMode}
                      ratios={mainVideoRatios}
                      onChangeMode={(nextMode) => {
                        setMainVideoRatioMode(nextMode);
                        setMainVideoRatios({});
                        syncToTab({ mainVideoRatioMode: nextMode, mainVideoRatios: {} });
                      }}
                      onChangeRatios={(nextRatios) => {
                        setMainVideoRatios(nextRatios);
                        if (!includeMainVideo && Object.keys(nextRatios).length > 0) {
                          setIncludeMainVideo(true);
                          if (!enableSubVideo) setEnableSubVideo(true);
                          syncToTab({
                            mainVideoRatios: nextRatios,
                            includeMainVideo: true,
                            enableSubVideo: true,
                          });
                        } else {
                          syncToTab({ mainVideoRatios: nextRatios });
                        }
                      }}
                    />

                    {ALL_SUB_SLOTS.map((slotKey, idx) => {
                      const filesForSlot = slotFiles[slotKey] || [];
                      const foldersForSlot = slotFolders[slotKey] || [];
                      const isSlotDrag = draggingSlotKey === slotKey;
                      return (
                        <div
                          key={slotKey}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                            if (draggingSlotKey !== slotKey) setDraggingSlotKey(slotKey);
                          }}
                          onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                              setDraggingSlotKey(null);
                            }
                          }}
                          onDrop={(e) => void handleDropSubVideo(e, slotKey)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '6px 10px',
                            borderRadius: 6,
                            background: isSlotDrag
                              ? 'rgba(56, 189, 248, 0.16)'
                              : filesForSlot.length > 0
                              ? 'rgba(16, 185, 129, 0.06)'
                              : '#0c0e18',
                            border: isSlotDrag
                              ? '1.5px dashed #38bdf8'
                              : filesForSlot.length > 0
                              ? '1px solid rgba(16, 185, 129, 0.3)'
                              : '1px solid #1c2033',
                            fontSize: 11,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                            <span
                              style={{
                                fontWeight: 700,
                                color: filesForSlot.length > 0 ? '#34d399' : '#cbd5e1',
                                minWidth: 118,
                                flexShrink: 0,
                              }}
                            >
                              🎬 {SUB_SLOT_LABELS[slotKey]} (副{idx + 1})
                            </span>
                            {foldersForSlot.length > 0 ? (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, minWidth: 0 }}>
                                {foldersForSlot.map((fd) => {
                                  const isFilesOnly = fd.sourceType === 'files';
                                  return (
                                    <span
                                      key={`${fd.sourceType || 'folder'}:${fd.folderPath}`}
                                      style={{
                                        fontSize: 10,
                                        padding: '1px 6px',
                                        borderRadius: 4,
                                        background: isFilesOnly
                                          ? 'rgba(56, 189, 248, 0.15)'
                                          : 'rgba(16, 185, 129, 0.15)',
                                        color: isFilesOnly ? '#bae6fd' : '#a7f3d0',
                                        border: isFilesOnly
                                          ? '1px solid rgba(56, 189, 248, 0.35)'
                                          : '1px solid rgba(16, 185, 129, 0.3)',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                      }}
                                      title={
                                        isFilesOnly
                                          ? `仅选定此目录下的 ${fd.files.length} 个文件（不会自动扫描同目录其他文件）\n${fd.folderPath}`
                                          : `已挂载整个文件夹（${fd.files.length} 个素材）\n${fd.folderPath}`
                                      }
                                    >
                                      <span>{isFilesOnly ? '📄' : '📁'} {fd.folderName} ({fd.files.length})</span>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveSlotFolder(slotKey, fd.folderPath, fd.sourceType)}
                                        className="ghost"
                                        style={{ padding: 0, width: 12, height: 12, color: '#fca5a5', lineHeight: 1, cursor: 'pointer' }}
                                        title={isFilesOnly ? '移除此批选定文件' : '移除此文件夹'}
                                      >
                                        ×
                                      </button>
                                    </span>
                                  );
                                })}
                                <span style={{ fontSize: 10, color: '#34d399', fontWeight: 600 }}>
                                  共 {filesForSlot.length} 个
                                </span>
                              </div>
                            ) : filesForSlot.length > 0 ? (
                              <span style={{ fontSize: 10.5, color: '#34d399' }}>
                                已选 {filesForSlot.length} 个素材文件
                              </span>
                            ) : (
                              <span style={{ fontSize: 10.5, color: '#64748b' }}>
                                直接把文件夹拖到此行，或点右侧按钮挂载（未设则从统一池兜底）
                              </span>
                            )}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                            <button
                              type="button"
                              onClick={() => void handlePickSubVideoFolder(slotKey)}
                              className="rbt-btn"
                              style={{
                                padding: '2px 8px',
                                fontSize: 10.5,
                                background: 'rgba(16, 185, 129, 0.14)',
                                borderColor: 'rgba(16, 185, 129, 0.35)',
                                color: '#34d399',
                              }}
                            >
                              📁 选文件夹
                            </button>
                            <button
                              type="button"
                              onClick={() => void handlePickSubVideoFiles(slotKey)}
                              className="rbt-btn"
                              style={{
                                padding: '2px 8px',
                                fontSize: 10.5,
                                background: 'rgba(56, 189, 248, 0.12)',
                                borderColor: 'rgba(56, 189, 248, 0.35)',
                                color: '#38bdf8',
                              }}
                            >
                              +选文件
                            </button>
                            {filesForSlot.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleClearSlotPool(slotKey)}
                                className="ghost"
                                style={{ padding: '2px 6px', fontSize: 10.5, color: '#f87171' }}
                              >
                                清空
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 填充模式与清空多余槽位设置 */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px dashed #1e2235', paddingTop: 10, fontSize: 11 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <span style={{ color: '#34d399', fontWeight: 600 }}>填充模式：</span>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="subVideoFillMode"
                        checked={fillMode === 'overwrite'}
                        onChange={() => setFillMode('overwrite')}
                        style={{ accentColor: '#10b981' }}
                      />
                      <span>覆盖已有素材 (重排全部分配)</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="subVideoFillMode"
                        checked={fillMode === 'fillEmptyOnly'}
                        onChange={() => setFillMode('fillEmptyOnly')}
                        style={{ accentColor: '#10b981' }}
                      />
                      <span>仅填空白槽位 (保留已有)</span>
                    </label>
                  </div>

                  {/* 清空多余槽位 (默认开启，防止表格列暴增) */}
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                      color: '#cbd5e1',
                    }}
                    title="若某行是双分屏（只需要1个副视频），自动清空它历史残留的 3/4/5 号槽位，使批量表格不会横向多出 9 列，保持轻爽高效"
                  >
                    <input
                      type="checkbox"
                      checked={clearUnusedSlots}
                      onChange={(e) => setClearUnusedSlots(e.target.checked)}
                      style={{ accentColor: '#10b981' }}
                    />
                    <span style={{ color: clearUnusedSlots ? '#34d399' : '#94a3b8', fontWeight: 500 }}>
                      自动清空多余未用槽位 (防止表格列臃肿)
                    </span>
                  </label>
                </div>

                {/* 同性别配对（同时支持统一随机池与按槽位分路径模式，3分屏/多格自动两男或两女，绝不混搭） */}
                {(() => {
                  const activeGenderFiles =
                    subPoolMode === 'unified'
                      ? subVideoFiles
                      : Array.from(
                          new Set([
                            ...ALL_SUB_SLOTS.flatMap((k) => slotFiles[k] || []),
                            ...subVideoFiles,
                          ])
                        );
                  const gStats = summarizeGenderCounts(activeGenderFiles, genderCache);
                  const isScanning = genderScanProgress !== null;
                  const handleRunGenderScan = async (forceRescanAi = false) => {
                    if (isScanning || activeGenderFiles.length === 0) return;
                    const total = forceRescanAi
                      ? activeGenderFiles.filter((p) => genderCache[p]?.source !== 'manual').length
                      : gStats.unscanned;
                    if (total === 0) return;
                    const ctrl = new AbortController();
                    genderScanAbortRef.current = ctrl;
                    setGenderScanProgress({ done: 0, total });
                    try {
                      const next = await ensureMediaGenders(activeGenderFiles, genderCache, {
                        forceRescanAi,
                        signal: ctrl.signal,
                        onProgress: (done, t, c) => {
                          setGenderScanProgress({ done, total: t });
                          setGenderCache(c);
                        },
                      });
                      setGenderCache(next);
                    } catch (err: any) {
                      alert(`本地性别识别失败：${err?.message || err}`);
                    } finally {
                      setGenderScanProgress(null);
                      genderScanAbortRef.current = null;
                    }
                  };
                  const cycleManualGender = async (filePath: string) => {
                    const cur = genderCache[filePath]?.gender || 'unknown';
                    const nextG: MediaGender =
                      cur === 'male' ? 'female' : cur === 'female' ? 'unknown' : 'male';
                    const entry: MediaGenderEntry = {
                      gender: nextG,
                      confidence: 1,
                      source: 'manual',
                      updatedAt: new Date().toISOString(),
                    };
                    setGenderCache((prev) => ({ ...prev, [filePath]: entry }));
                    try {
                      await api.saveMediaGenderEntries({ [filePath]: entry });
                    } catch {}
                  };
                  return (
                    <div
                      style={{
                        borderTop: '1px dashed #1e2235',
                        paddingTop: 8,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        fontSize: 11,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <label
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
                          title="仅对单个画面恰好使用 2 个副视频的版式生效（如三分屏、1:1左2右1/左1右2、三段横切），自动两男或两女；四分屏及更多格数保持自由男女混搭"
                        >
                          <input
                            type="checkbox"
                            checked={sameGenderPairing}
                            onChange={(e) => setSameGenderPairing(e.target.checked)}
                            style={{ accentColor: '#38bdf8' }}
                          />
                          <span style={{ color: sameGenderPairing ? '#38bdf8' : '#cbd5e1', fontWeight: 600 }}>
                            同性别配对（仅限2个副视频：两男/两女，4分屏+自由混搭）
                          </span>
                        </label>

                        {sameGenderPairing && activeGenderFiles.length > 0 && (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            {isScanning ? (
                              <span style={{ color: '#38bdf8', fontWeight: 600 }}>
                                本地识别中 {genderScanProgress.done}/{genderScanProgress.total}…
                              </span>
                            ) : (
                              <>
                                <span
                                  style={{
                                    padding: '1px 7px',
                                    borderRadius: 99,
                                    background: 'rgba(56, 189, 248, 0.12)',
                                    border: '1px solid rgba(56, 189, 248, 0.3)',
                                    color: '#bae6fd',
                                    fontSize: 10.5,
                                  }}
                                >
                                  男 {gStats.male} · 女 {gStats.female}
                                  {gStats.unknown > 0 ? ` · 未知 ${gStats.unknown}` : ''}
                                  {gStats.unscanned > 0 ? ` · 待识 ${gStats.unscanned}` : ''}
                                </span>
                                {gStats.unscanned > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRunGenderScan(false)}
                                    style={{
                                      padding: '2px 8px',
                                      fontSize: 10.5,
                                      fontWeight: 600,
                                      borderRadius: 4,
                                      border: '1px solid rgba(56,189,248,0.45)',
                                      background: 'rgba(56,189,248,0.16)',
                                      color: '#7dd3fc',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    立即识别
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setShowGenderReview((v) => !v)}
                                  style={{
                                    padding: '2px 7px',
                                    fontSize: 10.5,
                                    borderRadius: 4,
                                    border: '1px solid #334155',
                                    background: showGenderReview ? '#1e293b' : 'transparent',
                                    color: '#94a3b8',
                                    cursor: 'pointer',
                                  }}
                                >
                                  {showGenderReview ? '收起核对' : '核对/改标'}
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {sameGenderPairing && showGenderReview && activeGenderFiles.length > 0 && (
                        <div
                          style={{
                            maxHeight: 150,
                            overflowY: 'auto',
                            background: '#0d101b',
                            border: '1px solid #1e263b',
                            borderRadius: 6,
                            padding: '6px 8px',
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                            gap: 5,
                          }}
                        >
                          {activeGenderFiles.map((fp) => {
                            const entry = genderCache[fp];
                            const g = entry?.gender;
                            const baseName = fp.split(/[\\/]/).pop() || fp;
                            const badgeStyle =
                              g === 'male'
                                ? { bg: 'rgba(59,130,246,0.2)', border: '#3b82f6', color: '#93c5fd', label: '男' }
                                : g === 'female'
                                ? { bg: 'rgba(236,72,153,0.2)', border: '#ec4899', color: '#f9a8d4', label: '女' }
                                : g === 'unknown'
                                ? { bg: 'rgba(148,163,184,0.15)', border: '#64748b', color: '#cbd5e1', label: '未知' }
                                : { bg: 'rgba(100,116,139,0.1)', border: '#334155', color: '#64748b', label: '待识' };
                            return (
                              <div
                                key={fp}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 6,
                                  padding: '3px 6px',
                                  borderRadius: 4,
                                  background: '#131726',
                                }}
                                title={`${fp}\n点击右侧标签可手动切换：男 → 女 → 未知（永久记住）`}
                              >
                                <span
                                  style={{
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                    color: '#cbd5e1',
                                    fontSize: 10.5,
                                  }}
                                >
                                  {baseName}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => cycleManualGender(fp)}
                                  style={{
                                    flexShrink: 0,
                                    padding: '1px 7px',
                                    borderRadius: 99,
                                    fontSize: 10,
                                    fontWeight: 700,
                                    background: badgeStyle.bg,
                                    border: `1px solid ${badgeStyle.border}`,
                                    color: badgeStyle.color,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {badgeStyle.label}
                                  {entry?.source === 'manual' ? '·改' : ''}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 统一批量截取选项 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, borderTop: '1px dashed #1e2235', paddingTop: 8, fontSize: 11 }}>
                  <span style={{ color: '#34d399', fontWeight: 600 }}>✂️ 统一截取：</span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="batchTrimMode"
                      checked={batchTrimMode === 'none'}
                      onChange={() => setBatchTrimMode('none')}
                      style={{ accentColor: '#10b981' }}
                    />
                    <span>不截取 (播整段)</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="batchTrimMode"
                      checked={batchTrimMode === 'skip2'}
                      onChange={() => setBatchTrimMode('skip2')}
                      style={{ accentColor: '#10b981' }}
                    />
                    <span>统一跳过前 2 秒 (2s起播)</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="batchTrimMode"
                      checked={batchTrimMode === 'first5'}
                      onChange={() => setBatchTrimMode('first5')}
                      style={{ accentColor: '#10b981' }}
                    />
                    <span>统一前 5 秒 (0~5s)</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="batchTrimMode"
                      checked={batchTrimMode === 'custom'}
                      onChange={() => setBatchTrimMode('custom')}
                      style={{ accentColor: '#10b981' }}
                    />
                    <span>自定义:</span>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      step={0.5}
                      value={batchTrimStart}
                      onChange={(e) => setBatchTrimStart(Math.max(0, parseFloat(e.target.value) || 0))}
                      style={{ width: 40, height: 20, fontSize: 11, background: '#0a0a16', border: '1px solid #10b981', borderRadius: 3, color: '#fff', textAlign: 'center' }}
                    />
                    <span>~</span>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      step={0.5}
                      value={batchTrimEnd ?? ''}
                      placeholder="整段"
                      onChange={(e) => setBatchTrimEnd(e.target.value === '' ? null : Math.max(0, parseFloat(e.target.value) || 0))}
                      style={{ width: 44, height: 20, fontSize: 11, background: '#0a0a16', border: '1px solid #10b981', borderRadius: 3, color: '#fff', textAlign: 'center' }}
                    />
                    <span>秒</span>
                  </label>
                </div>

                <div style={{ fontSize: 10.5, color: '#64748b' }}>
                  🛡️ 防雷同机制：双分屏/左右对播填 1 格副视频；三分屏填 2 格；多宫格按需填 3~4 格。同一行内主视频与全部副视频绝不重复抽取相同素材。
                </div>
              </div>
            )}
          </div>

          {/* ======================================================== */}
          {/* 卡片 3: 覆层预设轮配 */}
          {/* ======================================================== */}
          <div
            ref={cardPresetRef}
            style={{
              flexShrink: 0,
              marginBottom: 14,
              background: '#131625',
              border: enablePreset ? '1px solid #a855f7' : '1px solid #1f2337',
              borderRadius: 8,
              overflow: 'hidden',
              transition: 'border-color 0.2s',
            }}
          >
            {/* 卡片标题栏 (左侧勾选框控制是否启用，点击标题其余区域切换展开/收起面板) */}
            <div
              onClick={() => setOpenPreset((v) => !v)}
              style={{
                padding: '10px 14px',
                background: enablePreset ? 'rgba(168, 85, 247, 0.08)' : '#16192b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !enablePreset;
                    setEnablePreset(next);
                    if (next) setOpenPreset(true);
                  }}
                  style={{ display: 'flex', alignItems: 'center', padding: 2 }}
                  title={enablePreset ? '点击取消启用此模块' : '点击勾选启用此模块'}
                >
                  {enablePreset ? (
                    <CheckSquare size={17} color="#a855f7" />
                  ) : (
                    <Square size={17} color="#64748b" />
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Layers size={15} color={enablePreset ? '#a855f7' : '#94a3b8'} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: enablePreset ? '#f3e8ff' : '#cbd5e1' }}>
                    预设轮配
                  </span>
                  <span style={{ fontSize: 11, color: enableLayout ? '#fbbf24' : '#94a3b8' }}>
                    {enableLayout
                      ? '（已拆开：只套图层，画布由 ① 单独混排）'
                      : '（默认整套：画布 + 图层一起套用）'}
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <span
                  style={{
                    fontSize: 10.5,
                    padding: '2px 8px',
                    borderRadius: 4,
                    background: enablePreset ? 'rgba(168, 85, 247, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    color: enablePreset ? '#c084fc' : '#64748b',
                    fontWeight: 600,
                  }}
                >
                  {enablePreset ? `已启用 (${selectedPresetIds.length}套预设)` : '未勾选启用'}
                </span>
                <span style={{ fontSize: 10.5, color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  {openPreset ? '收起' : '展开'}
                  {openPreset ? <ChevronDown size={15} color="#c084fc" /> : <ChevronRight size={15} color="#64748b" />}
                </span>
              </div>
            </div>

            {/* 卡片展开内容 */}
            {openPreset && (
              <div style={{ padding: '14px', borderTop: '1px solid #1f2337', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {/* 顶部按布局分桶配对开关 + 一键勾选匹配预设 */}
                <div
                  style={{
                    padding: '8px 10px',
                    background: matchPresetByLayout ? 'rgba(168, 85, 247, 0.09)' : 'rgba(255, 255, 255, 0.02)',
                    border: matchPresetByLayout
                      ? '1px solid rgba(168, 85, 247, 0.35)'
                      : '1px solid #22263c',
                    borderRadius: 6,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', flex: 1, minWidth: 260 }}>
                    <input
                      type="checkbox"
                      checked={matchPresetByLayout}
                      onChange={(e) => setMatchPresetByLayout(e.target.checked)}
                      style={{ accentColor: '#a855f7' }}
                    />
                    <div>
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: matchPresetByLayout ? '#e9d5ff' : '#cbd5e1' }}>
                        🎯 按每行布局/画幅自动分桶匹配专属预设（推荐 · 防混排错位）
                      </div>
                      <div style={{ fontSize: 10, color: '#94a3b8' }}>
                        各布局仅在匹配自身布局/画幅的已选预设中独立轮配，绝不把 9:16 与 1:1 模板混发串台
                      </div>
                    </div>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      const matchedIds = findAutoSelectPresetIdsForLayouts(
                        presets,
                        previewTargetLayoutSpecs,
                        allLayoutChoices
                      );
                      if (matchedIds.length === 0) {
                        alert('当前模板库中没有匹配所选布局的自定义预设，请手动勾选或先保存模板。');
                        return;
                      }
                      setSelectedPresetIds(matchedIds);
                      setMatchPresetByLayout(true);
                      if (!enablePreset) setEnablePreset(true);
                    }}
                    style={{
                      padding: '4px 10px',
                      fontSize: 10.5,
                      fontWeight: 600,
                      borderRadius: 5,
                      border: '1px solid rgba(56, 189, 248, 0.45)',
                      background: 'rgba(56, 189, 248, 0.14)',
                      color: '#7dd3fc',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                    title="根据上方勾选的布局（或当前批次各行布局），一键自动勾选对应的专属图层预设"
                  >
                    ⚡ 一键勾选匹配布局的预设
                  </button>
                </div>

                {/* 视图切换 + 预览时刻 + 大图画廊快捷条 */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 6,
                    background: '#0f1221',
                    border: '1px solid #22263c',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <div
                      style={{
                        display: 'inline-flex',
                        background: '#080a14',
                        borderRadius: 5,
                        padding: 2,
                        border: '1px solid #262b40',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => togglePresetViewMode('gallery')}
                        style={{
                          padding: '3px 9px',
                          fontSize: 10.5,
                          fontWeight: 600,
                          borderRadius: 4,
                          border: 'none',
                          background: presetViewMode === 'gallery' ? 'rgba(168, 85, 247, 0.28)' : 'transparent',
                          color: presetViewMode === 'gallery' ? '#f3e8ff' : '#94a3b8',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <LayoutGrid size={11} />
                        缩略图画廊
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePresetViewMode('list')}
                        style={{
                          padding: '3px 9px',
                          fontSize: 10.5,
                          fontWeight: 600,
                          borderRadius: 4,
                          border: 'none',
                          background: presetViewMode === 'list' ? 'rgba(168, 85, 247, 0.28)' : 'transparent',
                          color: presetViewMode === 'list' ? '#f3e8ff' : '#94a3b8',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <List size={11} />
                        紧凑列表
                      </button>
                    </div>

                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
                      <Clock size={11} color="#38bdf8" />
                      <span style={{ fontSize: 10, color: '#94a3b8' }}>预览时刻:</span>
                      <button
                        type="button"
                        onClick={() => setPresetPreviewTime(2)}
                        style={{
                          padding: '2px 7px',
                          fontSize: 10,
                          borderRadius: 4,
                          border: presetPreviewTime < 8 ? '1px solid #38bdf8' : '1px solid #2a314a',
                          background: presetPreviewTime < 8 ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.03)',
                          color: presetPreviewTime < 8 ? '#7dd3fc' : '#cbd5e1',
                          cursor: 'pointer',
                        }}
                        title="切换到 2s 预览开头标题封面"
                      >
                        封面 2s
                      </button>
                      <button
                        type="button"
                        onClick={() => setPresetPreviewTime(15)}
                        style={{
                          padding: '2px 7px',
                          fontSize: 10,
                          borderRadius: 4,
                          border: presetPreviewTime >= 8 ? '1px solid #34d399' : '1px solid #2a314a',
                          background: presetPreviewTime >= 8 ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255,255,255,0.03)',
                          color: presetPreviewTime >= 8 ? '#6ee7b7' : '#cbd5e1',
                          cursor: 'pointer',
                        }}
                        title="切换到 15s 预览 WA 邀约卡片"
                      >
                        邀约 15s
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowPresetGalleryOverlay(true)}
                    style={{
                      padding: '4px 10px',
                      fontSize: 10.5,
                      fontWeight: 600,
                      borderRadius: 5,
                      border: '1px solid rgba(56, 189, 248, 0.45)',
                      background: 'rgba(56, 189, 248, 0.14)',
                      color: '#7dd3fc',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                    title="打开全屏大图画廊直观多选预设"
                  >
                    <Maximize2 size={11} />
                    大图画廊选图
                  </button>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: presetViewMode === 'gallery' ? '1fr' : '1.2fr 1fr',
                    gap: presetViewMode === 'gallery' ? 12 : 16,
                  }}
                >
                {/* 预设列表 / 缩略图画廊 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {/* 关键词快速筛选框 */}
                  <div style={{ position: 'relative', width: '100%' }}>
                    <Search size={11} color="#64748b" style={{ position: 'absolute', left: 7, top: 6, pointerEvents: 'none' }} />
                    <input
                      type="text"
                      placeholder="🔍 空格多词筛选 (如: 竖屏 通用 / 方形 蓝卡 / 胶囊)，按 Enter 快速全选..."
                      value={presetKeyword}
                      onChange={(e) => setPresetKeyword(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                          e.preventDefault();
                          if (filteredPresets.length > 0) {
                            const allSelected = filteredPresets.every((p) => selectedPresetIds.includes(p.id));
                            if (allSelected) {
                              // 全选状态下回车，取消勾选当前这组
                              const setF = new Set(filteredPresets.map((p) => p.id));
                              setSelectedPresetIds((prev) => prev.filter((id) => !setF.has(id)));
                            } else {
                              // 增量勾选当前所有筛选出的预设
                              const idsToAdd = filteredPresets.map((p) => p.id);
                              setSelectedPresetIds((prev) => Array.from(new Set([...prev, ...idsToAdd])));
                            }
                          }
                        }
                      }}
                      style={{
                        width: '100%',
                        height: 23,
                        paddingLeft: 22,
                        paddingRight: presetKeyword ? 20 : 6,
                        fontSize: 10.5,
                        background: '#0a0b14',
                        border: presetKeyword ? '1px solid #c084fc' : '1px solid #232738',
                        borderRadius: 4,
                        color: '#fff',
                        boxSizing: 'border-box',
                      }}
                    />
                    {presetKeyword && (
                      <button
                        type="button"
                        onClick={() => setPresetKeyword('')}
                        className="ghost"
                        style={{ position: 'absolute', right: 2, top: 2, width: 20, height: 20, padding: 0, color: '#94a3b8' }}
                      >
                        <X size={10} />
                      </button>
                    )}
                  </div>

                  {/* 分类筛选下拉选单 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 10, color: '#94a3b8', flexShrink: 0 }}>分组:</span>
                    <select
                      value={presetCategoryFilter}
                      onChange={(e) => setPresetCategoryFilter(e.target.value)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        height: 22,
                        fontSize: 10.5,
                        padding: '0 6px',
                        background: '#0f172a',
                        border: '1px solid #334155',
                        borderRadius: 4,
                        color: presetCategoryFilter === 'all' ? '#cbd5e1' : '#e9d5ff',
                        outline: 'none',
                        cursor: 'pointer',
                      }}
                      title="按团队分组或自定义模板范围筛选"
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
                  </div>

                  {/* 画布比例 + 按分块数简化筛选 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginTop: -2 }}>
                    <span style={{ fontSize: 10, color: '#94a3b8', marginRight: 2 }}>画幅:</span>
                    {(['all', '9:16', '1:1', '4:5', '16:9'] as const).map((r) => {
                      const active = presetRatioFilter === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setPresetRatioFilter(active && r !== 'all' ? 'all' : r)}
                          style={{
                            padding: '1px 6px',
                            fontSize: 9.5,
                            fontWeight: active ? 700 : 500,
                            borderRadius: 3,
                            border: active ? '1px solid rgba(245,158,11,0.6)' : '1px solid rgba(255,255,255,0.06)',
                            background: active ? 'rgba(245,158,11,0.22)' : 'rgba(255,255,255,0.03)',
                            color: active ? '#fde68a' : '#94a3b8',
                            cursor: 'pointer',
                          }}
                        >
                          {r === 'all' ? '全部画幅' : r}
                        </button>
                      );
                    })}
                    <span style={{ fontSize: 10, color: '#475569', margin: '0 2px' }}>|</span>
                    <span style={{ fontSize: 10, color: '#94a3b8', marginRight: 2 }}>分屏:</span>
                    <button
                      type="button"
                      onClick={() => setPresetLayoutFilter('all')}
                      style={{
                        padding: '1px 6px',
                        fontSize: 9.5,
                        borderRadius: 3,
                        border: 'none',
                        background: presetLayoutFilter === 'all' ? '#0284c7' : 'rgba(255,255,255,0.05)',
                        color: presetLayoutFilter === 'all' ? '#fff' : '#94a3b8',
                        cursor: 'pointer',
                      }}
                    >
                      全部
                    </button>
                    {selectedLayoutTags.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setPresetLayoutFilter(presetLayoutFilter === 'auto_match' ? 'all' : 'auto_match')}
                        style={{
                          padding: '1px 6px',
                          fontSize: 9.5,
                          borderRadius: 3,
                          border: presetLayoutFilter === 'auto_match' ? '1px solid #10b981' : '1px solid rgba(16,185,129,0.3)',
                          background: presetLayoutFilter === 'auto_match' ? 'rgba(16,185,129,0.25)' : 'rgba(16,185,129,0.08)',
                          color: presetLayoutFilter === 'auto_match' ? '#6ee7b7' : '#34d399',
                          cursor: 'pointer',
                          fontWeight: 600,
                        }}
                        title="只筛选出与上方已勾选画面布局兼容的预设"
                      >
                        ⚡ 匹配勾选 ({selectedLayoutTags.size})
                      </button>
                    )}
                    {PRESET_SPLIT_COUNT_FILTERS.map((meta) => {
                      const isTagActive = presetLayoutFilter === meta.id;
                      return (
                        <button
                          key={meta.id}
                          type="button"
                          onClick={() => setPresetLayoutFilter(isTagActive ? 'all' : meta.id)}
                          style={{
                            padding: '1px 6px',
                            fontSize: 9.5,
                            fontWeight: isTagActive ? 700 : 500,
                            borderRadius: 3,
                            border: isTagActive ? `1px solid ${meta.color}` : '1px solid rgba(255,255,255,0.06)',
                            background: isTagActive ? meta.bg : 'rgba(255,255,255,0.03)',
                            color: isTagActive ? meta.color : '#94a3b8',
                            cursor: 'pointer',
                          }}
                        >
                          {meta.label}
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#c084fc' }}>
                      {filteredPresets.length < presets.length
                        ? `勾选参与轮配的预设 (当前筛选 ${filteredPresets.length} 套 · 共已选 ${selectedPresetIds.length} 套)：`
                        : `勾选参与轮配的预设 (${selectedPresetIds.length}/${filteredPresets.length}，已勾选自动置顶可调序)：`}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => {
                          const idsToAdd = filteredPresets.map((p) => p.id);
                          setSelectedPresetIds((prev) => Array.from(new Set([...prev, ...idsToAdd])));
                        }}
                        className="ghost"
                        style={{ padding: '2px 6px', fontSize: 10, color: '#38bdf8' }}
                        title={presetKeyword.trim() ? '在上方搜索框直接按 Enter 也可快捷勾选' : undefined}
                      >
                        {presetKeyword.trim() ? `全选当前(${filteredPresets.length}) ⏎` : '全选'}
                      </button>
                      <button type="button" onClick={handleInvertSelectPresets} className="ghost" style={{ padding: '2px 6px', fontSize: 10, color: '#a78bfa' }}>
                        反选
                      </button>
                      <button type="button" onClick={handleClearPresets} className="ghost" style={{ padding: '2px 6px', fontSize: 10, color: '#94a3b8' }}>
                        清空
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      maxHeight: presetViewMode === 'gallery' ? 400 : 250,
                      overflowY: 'auto',
                      scrollbarWidth: 'thin',
                      scrollbarColor: '#a855f7 #0d0d1c',
                      background: '#0d0d1c',
                      border: '1px solid #222244',
                      borderRadius: 6,
                      padding: presetViewMode === 'gallery' ? '8px' : '4px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {presetViewMode === 'gallery' ? (
                      <BatchPresetGridCards
                        orderedPresets={orderedFilteredPresets}
                        selectedPresetOrderMap={selectedPresetOrderMap}
                        orderedSelectedPresetsInView={orderedSelectedPresetsInView}
                        previewSpecById={presetPreviewSpecById}
                        allLayoutChoices={allLayoutChoices}
                        reviewTime={presetPreviewTime}
                        onSeekTime={setPresetPreviewTime}
                        onTogglePreset={handleTogglePreset}
                        onSwapVisible={swapPresetByVisibleId}
                        draggingPresetId={draggingPresetId}
                        dragOverPresetId={dragOverPresetId}
                        setDraggingPresetId={setDraggingPresetId}
                        setDragOverPresetId={setDragOverPresetId}
                        onDropReorder={handleDropPresetReorder}
                        cardSize="compact"
                      />
                    ) : orderedFilteredPresets.length === 0 ? (
                      <div style={{ padding: 16, textAlign: 'center', color: '#64748b', fontSize: 11 }}>
                        未找到匹配的预设
                      </div>
                    ) : (
                      orderedFilteredPresets.map((preset, idx) => {
                        const orderIdx = selectedPresetOrderMap.get(preset.id) ?? -1;
                        const isChecked = orderIdx !== -1;
                        const visibleSelectedIdx = isChecked
                          ? orderedSelectedPresetsInView.findIndex((p) => p.id === preset.id)
                          : -1;
                        const textCard = preset.layers.find((l) => l.type === 'textCard') as TextCardLayer | undefined;
                        const cardColor = textCard?.font?.color || '#ffffff';
                        const cardBg = textCard?.bgColor || '#1e1e38';
                        const lMeta = getPresetLayoutMeta(preset);

                        return (
                          <div
                            key={preset.id}
                            draggable={isChecked}
                            onMouseEnter={() => setHoveredPresetId(preset.id)}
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
                                handleDropPresetReorder(draggingPresetId, preset.id);
                              }
                              setDraggingPresetId(null);
                              setDragOverPresetId(null);
                            }}
                            onDragEnd={() => {
                              setDraggingPresetId(null);
                              setDragOverPresetId(null);
                            }}
                            onClick={() => handleTogglePreset(preset.id)}
                            style={{
                              padding: '5px 8px',
                              background: isChecked ? 'rgba(168, 85, 247, 0.12)' : 'rgba(255, 255, 255, 0.02)',
                              border:
                                dragOverPresetId === preset.id
                                  ? '1px dashed #38bdf8'
                                  : isChecked
                                  ? '1px solid #a855f7'
                                  : '1px solid #1e1e38',
                              borderRadius: 4,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              cursor: 'pointer',
                              opacity: draggingPresetId === preset.id ? 0.55 : 1,
                              ...(idx >= 12
                                ? {
                                    contentVisibility: 'auto' as const,
                                    containIntrinsicSize: 'auto none auto 32px',
                                  }
                                : {}),
                            }}
                          >
                            {isChecked ? (
                              <CheckSquare size={13} color="#c084fc" />
                            ) : (
                              <Square size={13} color="#64748b" />
                            )}

                            {/* 序号徽标 */}
                            {isChecked ? (
                              <span
                                style={{
                                  width: 16,
                                  height: 16,
                                  borderRadius: '50%',
                                  background: '#a855f7',
                                  color: '#fff',
                                  fontSize: 9.5,
                                  fontWeight: 700,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {orderIdx + 1}
                              </span>
                            ) : (
                              <span style={{ width: 16, flexShrink: 0 }} />
                            )}

                            {/* 颜色圆点 */}
                            <div
                              style={{
                                width: 12,
                                height: 12,
                                borderRadius: '50%',
                                background: cardBg,
                                border: `2px solid ${cardColor}`,
                                flexShrink: 0,
                              }}
                            />

                            <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontSize: 11, fontWeight: isChecked ? 600 : 400, color: isChecked ? '#fff' : '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {preset.name}
                              </span>
                              {(() => {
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
                                        flexShrink: 0,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 2,
                                      }}
                                      title={binding.label}
                                    >
                                      <span>🔗</span>
                                      <span>{binding.shortLabel}</span>
                                    </span>
                                  );
                                }
                                return (
                                  <span
                                    style={{
                                      fontSize: 9,
                                      color: lMeta.badgeColor,
                                      background: lMeta.badgeBg,
                                      border: `1px solid ${lMeta.badgeBorder}`,
                                      padding: '0 4px',
                                      borderRadius: 3,
                                      flexShrink: 0,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 2,
                                    }}
                                    title={`适用布局：${lMeta.label}`}
                                  >
                                    <span>{lMeta.icon}</span>
                                    <span>{lMeta.short}</span>
                                  </span>
                                );
                              })()}
                              {(() => {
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
                                      flexShrink: 0,
                                    }}
                                  >
                                    {sg ? `${sg.icon} ${sg.shortLabel}` : getPresetCategory(preset)}
                                  </span>
                                );
                              })()}
                            </div>

                            {/* 排序微调 */}
                            {isChecked && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }} onClick={(e) => e.stopPropagation()}>
                                <span title="按住上下拖动预设行即可调序" style={{ color: '#64748b', cursor: 'grab', display: 'inline-flex', padding: '1px' }}>
                                  <GripVertical size={11} />
                                </span>
                                <button
                                  type="button"
                                  disabled={visibleSelectedIdx <= 0}
                                  onClick={(e) => swapPresetByVisibleId(preset.id, -1, e)}
                                  className="ghost"
                                  style={{ padding: '1px 3px', opacity: visibleSelectedIdx <= 0 ? 0.3 : 1, color: '#38bdf8' }}
                                  title="上移顺序"
                                >
                                  <ArrowUp size={11} />
                                </button>
                                <button
                                  type="button"
                                  disabled={visibleSelectedIdx < 0 || visibleSelectedIdx >= orderedSelectedPresetsInView.length - 1}
                                  onClick={(e) => swapPresetByVisibleId(preset.id, 1, e)}
                                  className="ghost"
                                  style={{
                                    padding: '1px 3px',
                                    opacity:
                                      visibleSelectedIdx < 0 || visibleSelectedIdx >= orderedSelectedPresetsInView.length - 1
                                        ? 0.3
                                        : 1,
                                    color: '#38bdf8',
                                  }}
                                  title="下移顺序"
                                >
                                  <ArrowDown size={11} />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* 列表模式实时悬停预览 + 轮换规则设置 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {presetViewMode === 'list' && (() => {
                    const previewTarget =
                      (hoveredPresetId && orderedFilteredPresets.find((p) => p.id === hoveredPresetId)) ||
                      orderedSelectedPresetsInView[0] ||
                      orderedFilteredPresets[0] ||
                      null;
                    return (
                      <BatchPresetHoverPreview
                        preset={previewTarget}
                        previewSpec={previewTarget ? presetPreviewSpecById.get(previewTarget.id) || null : null}
                        reviewTime={presetPreviewTime}
                        onSeekTime={setPresetPreviewTime}
                        allLayoutChoices={allLayoutChoices}
                        onOpenFullGallery={() => setShowPresetGalleryOverlay(true)}
                      />
                    );
                  })()}

                  <span style={{ fontSize: 11, fontWeight: 600, color: '#a78bfa', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <RotateCw size={12} />
                    预设轮替规则：
                  </span>

                  <div
                    style={
                      presetViewMode === 'gallery'
                        ? { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }
                        : { display: 'flex', flexDirection: 'column', gap: 8 }
                    }
                  >

                  <label
                    style={{
                      padding: '6px 8px',
                      background: presetAlgoMode === 'cycle' ? 'rgba(168, 85, 247, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                      border: presetAlgoMode === 'cycle' ? '1px solid #a855f7' : '1px solid #222244',
                      borderRadius: 4,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="presetAlgo"
                      checked={presetAlgoMode === 'cycle'}
                      onChange={() => setPresetAlgoMode('cycle')}
                      style={{ accentColor: '#a855f7' }}
                    />
                    <div>
                      <div style={{ fontWeight: 600, color: presetAlgoMode === 'cycle' ? '#f3e8ff' : '#cbd5e1' }}>
                        规律循环轮替 (A→B→C)
                      </div>
                      <div style={{ fontSize: 9.5, color: '#94a3b8' }}>按顺序循环交替，相邻两行不重样</div>
                    </div>
                  </label>

                  <label
                    style={{
                      padding: '6px 8px',
                      background: presetAlgoMode === 'shuffle' ? 'rgba(168, 85, 247, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                      border: presetAlgoMode === 'shuffle' ? '1px solid #a855f7' : '1px solid #222244',
                      borderRadius: 4,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="presetAlgo"
                      checked={presetAlgoMode === 'shuffle'}
                      onChange={() => setPresetAlgoMode('shuffle')}
                      style={{ accentColor: '#a855f7' }}
                    />
                    <div>
                      <div style={{ fontWeight: 600, color: presetAlgoMode === 'shuffle' ? '#f3e8ff' : '#cbd5e1' }}>
                        均摊洗牌发牌 (Shuffle)
                      </div>
                      <div style={{ fontSize: 9.5, color: '#94a3b8' }}>每套预设频次均等且顺序打乱</div>
                    </div>
                  </label>

                  <label
                    style={{
                      padding: '6px 8px',
                      background: presetAlgoMode === 'random' ? 'rgba(168, 85, 247, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                      border: presetAlgoMode === 'random' ? '1px solid #a855f7' : '1px solid #222244',
                      borderRadius: 4,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="presetAlgo"
                      checked={presetAlgoMode === 'random'}
                      onChange={() => setPresetAlgoMode('random')}
                      style={{ accentColor: '#a855f7' }}
                    />
                    <div>
                      <div style={{ fontWeight: 600, color: presetAlgoMode === 'random' ? '#f3e8ff' : '#cbd5e1' }}>
                        独立真随机 (Pure Random)
                      </div>
                      <div style={{ fontSize: 9.5, color: '#94a3b8' }}>每行独立随机，无固定模式</div>
                    </div>
                  </label>
                  </div>
                </div>
                </div>
              </div>
            )}
          </div>

          {/* ======================================================== */}
          {/* 卡片 4: 号码组批量配发与多号轮配 */}
          {/* ======================================================== */}
          <div
            ref={cardPhoneRef}
            style={{
              flexShrink: 0,
              background: '#131625',
              border: enablePhone ? '1px solid #06b6d4' : '1px solid #1f2337',
              borderRadius: 8,
              overflow: 'hidden',
              transition: 'border-color 0.2s',
            }}
          >
            {/* 卡片标题栏 */}
            <div
              onClick={() => setOpenPhone((v) => !v)}
              style={{
                padding: '10px 14px',
                background: enablePhone ? 'rgba(6, 182, 212, 0.09)' : '#16192b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !enablePhone;
                    setEnablePhone(next);
                    if (next) setOpenPhone(true);
                  }}
                  style={{ display: 'flex', alignItems: 'center', padding: 2 }}
                  title={enablePhone ? '点击取消启用此模块' : '点击勾选启用此模块'}
                >
                  {enablePhone ? (
                    <CheckSquare size={17} color="#06b6d4" />
                  ) : (
                    <Square size={17} color="#64748b" />
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Phone size={15} color={enablePhone ? '#22d3ee' : '#94a3b8'} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: enablePhone ? '#cffafe' : '#cbd5e1' }}>
                    号码组配发与多号轮配
                  </span>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>
                    （覆层预设与手机号彻底解耦：支持号码组库跨项目复用或临时粘贴，一键按组配发到 WA 卡与含号码文本层）
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <span
                  style={{
                    fontSize: 10.5,
                    padding: '2px 8px',
                    borderRadius: 4,
                    background: enablePhone ? 'rgba(6, 182, 212, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    color: enablePhone ? '#22d3ee' : '#64748b',
                    fontWeight: 600,
                  }}
                >
                  {enablePhone ? `已启用 (${activePhoneGroups.length}组)` : '未勾选启用'}
                </span>
                <span style={{ fontSize: 10.5, color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  {openPhone ? '收起' : '展开'}
                  {openPhone ? <ChevronDown size={15} color="#22d3ee" /> : <ChevronRight size={15} color="#64748b" />}
                </span>
              </div>
            </div>

            {/* 卡片展开内容 */}
            {openPhone && (
              <div style={{ padding: '14px', borderTop: '1px solid #1f2337', display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* 顶部模式切换栏 */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      padding: 2,
                      background: '#0a0c16',
                      border: '1px solid #222842',
                      borderRadius: 6,
                      gap: 2,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setPhoneSourceMode('groups')}
                      style={{
                        padding: '4px 10px',
                        fontSize: 11,
                        fontWeight: phoneSourceMode === 'groups' ? 600 : 400,
                        borderRadius: 4,
                        border: 'none',
                        cursor: 'pointer',
                        background: phoneSourceMode === 'groups' ? 'rgba(6, 182, 212, 0.22)' : 'transparent',
                        color: phoneSourceMode === 'groups' ? '#67e8f9' : '#94a3b8',
                      }}
                    >
                      📇 号码组库 ({phoneGroups.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhoneSourceMode('inline')}
                      style={{
                        padding: '4px 10px',
                        fontSize: 11,
                        fontWeight: phoneSourceMode === 'inline' ? 600 : 400,
                        borderRadius: 4,
                        border: 'none',
                        cursor: 'pointer',
                        background: phoneSourceMode === 'inline' ? 'rgba(6, 182, 212, 0.22)' : 'transparent',
                        color: phoneSourceMode === 'inline' ? '#67e8f9' : '#94a3b8',
                      }}
                    >
                      ⚡ 临时粘贴快速分流 ({parsedInlinePhoneGroups.length})
                    </button>
                  </div>

                  {phoneSourceMode === 'groups' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingPhoneGroup({
                            name: '',
                            phones: '',
                            inviteText: '',
                          })
                        }
                        style={{
                          padding: '3px 9px',
                          fontSize: 10.5,
                          fontWeight: 600,
                          borderRadius: 4,
                          border: '1px solid rgba(6, 182, 212, 0.5)',
                          background: 'rgba(6, 182, 212, 0.14)',
                          color: '#67e8f9',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Plus size={12} />
                        新建号码组
                      </button>
                      {phoneGroups.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPhoneGroupIds(phoneGroups.map((g) => g.id));
                              if (phoneGroups.length > 0 && !enablePhone) setEnablePhone(true);
                            }}
                            className="ghost"
                            style={{ padding: '2px 6px', fontSize: 10, color: '#38bdf8' }}
                          >
                            全选
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedPhoneGroupIds([])}
                            className="ghost"
                            style={{ padding: '2px 6px', fontSize: 10, color: '#94a3b8' }}
                          >
                            清空
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* 主体双栏 */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16 }}>
                  {/* 左栏：号码组库 OR 临时粘贴 */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {phoneSourceMode === 'groups' ? (
                      <>
                        {/* 内联新建/编辑号码组表单 */}
                        {editingPhoneGroup && (
                          <div
                            style={{
                              padding: 10,
                              background: '#0b1220',
                              border: '1px solid rgba(6, 182, 212, 0.5)',
                              borderRadius: 6,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 7,
                            }}
                          >
                            <div style={{ fontSize: 11, fontWeight: 600, color: '#67e8f9' }}>
                              {editingPhoneGroup.id ? '✏️ 编辑号码组' : '➕ 新建常用号码组（全局持久化，跨项目复用）'}
                            </div>
                            <input
                              type="text"
                              placeholder="组名，如：欧洲客服A组 / 意语双号主推..."
                              value={editingPhoneGroup.name}
                              onChange={(e) =>
                                setEditingPhoneGroup((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                              }
                              style={{
                                width: '100%',
                                height: 26,
                                padding: '0 8px',
                                fontSize: 11,
                                background: '#070a14',
                                border: '1px solid #26314a',
                                borderRadius: 4,
                                color: '#f8fafc',
                                boxSizing: 'border-box',
                              }}
                            />
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                              <span style={{ fontSize: 10, color: '#94a3b8' }}>手机号（每行 1 个；填 2 行即双号卡）</span>
                              {parsePhoneLines(editingPhoneGroup.phones).length >= 2 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingPhoneGroup((prev) =>
                                      prev ? { ...prev, phones: reversePhoneLines(prev.phones) } : prev
                                    )
                                  }
                                  style={{
                                    padding: '2px 7px',
                                    fontSize: 10,
                                    fontWeight: 600,
                                    borderRadius: 4,
                                    border: '1px solid rgba(56, 189, 248, 0.45)',
                                    background: 'rgba(56, 189, 248, 0.12)',
                                    color: '#7dd3fc',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                  }}
                                  title="把第 1 个与第 2 个号码上下换行对调显示顺序"
                                >
                                  <ArrowUpDown size={10.5} />
                                  <span>上下对调号码位置</span>
                                </button>
                              )}
                            </div>
                            <textarea
                              rows={3}
                              placeholder={'手机号（每行 1 个；填 2 行即双号卡）\n例如：\n+1 555 010 0101\n+1 555 010 0102'}
                              value={editingPhoneGroup.phones}
                              onChange={(e) =>
                                setEditingPhoneGroup((prev) => (prev ? { ...prev, phones: e.target.value } : prev))
                              }
                              style={{
                                width: '100%',
                                padding: '6px 8px',
                                fontSize: 11,
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                                background: '#070a14',
                                border: '1px solid #26314a',
                                borderRadius: 4,
                                color: '#f8fafc',
                                resize: 'vertical',
                                boxSizing: 'border-box',
                              }}
                            />
                            <textarea
                              rows={2}
                              placeholder="可选引导文案（支持换行；留空则仅换号码，保留原模板卡片文案）"
                              value={editingPhoneGroup.inviteText}
                              onChange={(e) =>
                                setEditingPhoneGroup((prev) =>
                                  prev ? { ...prev, inviteText: e.target.value } : prev
                                )
                              }
                              style={{
                                width: '100%',
                                padding: '5px 8px',
                                fontSize: 10.5,
                                lineHeight: 1.4,
                                background: '#070a14',
                                border: '1px solid #26314a',
                                borderRadius: 4,
                                color: '#cbd5e1',
                                resize: 'vertical',
                                boxSizing: 'border-box',
                              }}
                            />
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                              <button
                                type="button"
                                onClick={() => setEditingPhoneGroup(null)}
                                className="ghost"
                                style={{ padding: '3px 10px', fontSize: 10.5, color: '#94a3b8' }}
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                disabled={isSavingPhoneGroup}
                                onClick={() => void handleSaveEditingPhoneGroup()}
                                style={{
                                  padding: '3px 10px',
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  borderRadius: 4,
                                  border: 'none',
                                  background: '#0891b2',
                                  color: '#fff',
                                  cursor: isSavingPhoneGroup ? 'wait' : 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <Save size={11} />
                                {isSavingPhoneGroup ? '保存中...' : '保存号码组'}
                              </button>
                            </div>
                          </div>
                        )}

                        <div
                          style={{
                            maxHeight: 220,
                            overflowY: 'auto',
                            scrollbarWidth: 'thin',
                            scrollbarColor: '#06b6d4 #0d0d1c',
                            background: '#0d0d1c',
                            border: '1px solid #1e293b',
                            borderRadius: 6,
                            padding: 5,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 5,
                          }}
                        >
                          {phoneGroups.length === 0 ? (
                            <div
                              style={{
                                padding: '18px 12px',
                                textAlign: 'center',
                                color: '#94a3b8',
                                fontSize: 11,
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 8,
                              }}
                            >
                              <div>还没有保存的号码组（支持单号/双号组，跨项目长期复用）</div>
                              <div style={{ display: 'flex', gap: 8 }}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingPhoneGroup({ name: '', phones: '', inviteText: '' })
                                  }
                                  style={{
                                    padding: '4px 10px',
                                    fontSize: 11,
                                    borderRadius: 4,
                                    border: '1px solid rgba(6, 182, 212, 0.5)',
                                    background: 'rgba(6, 182, 212, 0.14)',
                                    color: '#67e8f9',
                                    cursor: 'pointer',
                                  }}
                                >
                                  + 创建第一个号码组
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPhoneSourceMode('inline')}
                                  className="ghost"
                                  style={{ padding: '4px 10px', fontSize: 11, color: '#94a3b8' }}
                                >
                                  或直接临时粘贴 →
                                </button>
                              </div>
                            </div>
                          ) : (
                            phoneGroups.map((group, visualIdx) => {
                              const orderIdx = selectedPhoneOrderMap.get(group.id) ?? -1;
                              const isChecked = orderIdx !== -1;
                              const phoneLines = parsePhoneLines(group.phones);
                              const countLabel =
                                phoneLines.length <= 1
                                  ? '单号'
                                  : phoneLines.length === 2
                                  ? '双号'
                                  : `${phoneLines.length}号`;

                              return (
                                <div
                                  key={group.id}
                                  draggable
                                  onDragStart={(e) => {
                                    setDraggingPhoneGroupId(group.id);
                                    e.dataTransfer.effectAllowed = 'move';
                                  }}
                                  onDragOver={(e) => {
                                    if (!draggingPhoneGroupId || draggingPhoneGroupId === group.id) return;
                                    e.preventDefault();
                                    setDragOverPhoneGroupId(group.id);
                                  }}
                                  onDragLeave={() => {
                                    if (dragOverPhoneGroupId === group.id) setDragOverPhoneGroupId(null);
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (draggingPhoneGroupId) {
                                      handleDropPhoneGroupReorder(draggingPhoneGroupId, group.id);
                                    }
                                    setDraggingPhoneGroupId(null);
                                    setDragOverPhoneGroupId(null);
                                  }}
                                  onDragEnd={() => {
                                    setDraggingPhoneGroupId(null);
                                    setDragOverPhoneGroupId(null);
                                  }}
                                  onClick={() => handleTogglePhoneGroup(group.id)}
                                  style={{
                                    padding: '6px 8px',
                                    background: isChecked
                                      ? 'rgba(6, 182, 212, 0.13)'
                                      : 'rgba(255, 255, 255, 0.02)',
                                    border:
                                      dragOverPhoneGroupId === group.id
                                        ? '1px dashed #38bdf8'
                                        : isChecked
                                        ? '1px solid #06b6d4'
                                        : '1px solid #1e2438',
                                    borderRadius: 5,
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 7,
                                    cursor: 'pointer',
                                    opacity: draggingPhoneGroupId === group.id ? 0.55 : 1,
                                  }}
                                >
                                  <span
                                    title="按住拖动上下调整号码组行顺序"
                                    style={{ color: '#64748b', cursor: 'grab', display: 'inline-flex', flexShrink: 0 }}
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <GripVertical size={12} />
                                  </span>
                                  {isChecked ? (
                                    <CheckSquare size={13} color="#22d3ee" style={{ flexShrink: 0 }} />
                                  ) : (
                                    <Square size={13} color="#64748b" style={{ flexShrink: 0 }} />
                                  )}

                                  {isChecked ? (
                                    <span
                                      style={{
                                        width: 16,
                                        height: 16,
                                        borderRadius: '50%',
                                        background: '#0891b2',
                                        color: '#fff',
                                        fontSize: 9.5,
                                        fontWeight: 700,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        flexShrink: 0,
                                      }}
                                    >
                                      {orderIdx + 1}
                                    </span>
                                  ) : (
                                    <span style={{ width: 16, flexShrink: 0 }} />
                                  )}

                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                      <span
                                        style={{
                                          fontSize: 11.5,
                                          fontWeight: isChecked ? 600 : 500,
                                          color: isChecked ? '#ecfeff' : '#cbd5e1',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          whiteSpace: 'nowrap',
                                        }}
                                      >
                                        {group.name}
                                      </span>
                                      <span
                                        style={{
                                          fontSize: 9,
                                          padding: '0 4px',
                                          borderRadius: 3,
                                          background:
                                            phoneLines.length >= 2
                                              ? 'rgba(245, 158, 11, 0.15)'
                                              : 'rgba(6, 182, 212, 0.15)',
                                          color: phoneLines.length >= 2 ? '#fbbf24' : '#67e8f9',
                                          border:
                                            phoneLines.length >= 2
                                              ? '1px solid rgba(245, 158, 11, 0.3)'
                                              : '1px solid rgba(6, 182, 212, 0.3)',
                                          flexShrink: 0,
                                        }}
                                      >
                                        {countLabel}
                                      </span>
                                      {group.inviteText && (
                                        <span
                                          style={{
                                            fontSize: 9,
                                            padding: '0 4px',
                                            borderRadius: 3,
                                            background: 'rgba(16, 185, 129, 0.15)',
                                            color: '#34d399',
                                            flexShrink: 0,
                                          }}
                                          title={group.inviteText}
                                        >
                                          含文案
                                        </span>
                                      )}
                                    </div>
                                    <div
                                      style={{
                                        fontSize: 10,
                                        color: '#94a3b8',
                                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                                        marginTop: 2,
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {phoneLines.join('  /  ')}
                                    </div>
                                  </div>

                                  <div
                                    style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      disabled={visualIdx === 0}
                                      onClick={(e) => handleMovePhoneGroupVisual(visualIdx, -1, e)}
                                      className="ghost"
                                      style={{ padding: '2px 3px', opacity: visualIdx === 0 ? 0.3 : 1, color: '#38bdf8' }}
                                      title="上移一行"
                                    >
                                      <ArrowUp size={11} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={visualIdx >= phoneGroups.length - 1}
                                      onClick={(e) => handleMovePhoneGroupVisual(visualIdx, 1, e)}
                                      className="ghost"
                                      style={{
                                        padding: '2px 3px',
                                        opacity: visualIdx >= phoneGroups.length - 1 ? 0.3 : 1,
                                        color: '#38bdf8',
                                      }}
                                      title="下移一行"
                                    >
                                      <ArrowDown size={11} />
                                    </button>
                                    {phoneLines.length >= 2 && (
                                      <button
                                        type="button"
                                        onClick={(e) => void handleSwapGroupPhoneLines(group, e)}
                                        className="ghost"
                                        style={{ padding: '2px 3px', color: '#fbbf24' }}
                                        title="上下对调组内号码位置（第1行 ↔ 第2行）"
                                      >
                                        <ArrowUpDown size={11} />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingPhoneGroup({
                                          id: group.id,
                                          name: group.name,
                                          phones: group.phones,
                                          inviteText: group.inviteText || '',
                                        })
                                      }
                                      className="ghost"
                                      style={{ padding: '2px 4px', color: '#94a3b8' }}
                                      title="编辑号码组"
                                    >
                                      <Pencil size={11} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => void handleDeletePhoneGroup(group, e)}
                                      className="ghost"
                                      style={{ padding: '2px 4px', color: '#f87171' }}
                                      title="删除号码组"
                                    >
                                      <Trash2 size={11} />
                                    </button>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </>
                    ) : (
                      /* 临时粘贴模式 */
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ fontSize: 10.5, color: '#94a3b8', lineHeight: 1.45 }}>
                          每行 1 个号码作为 1 组；双号卡可用 <code style={{ color: '#67e8f9' }}>|</code> 分隔（如 <code style={{ color: '#cbd5e1' }}>+1 555 010... | +1 555 011...</code>）或用空行分段：
                        </div>
                        <textarea
                          rows={7}
                          value={phoneInlineText}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPhoneInlineText(val);
                            if (val.trim() && !enablePhone) setEnablePhone(true);
                          }}
                          placeholder={'+1 555 010 0101\n+1 555 010 0102\n+1 555 010 0123 | +1 555 010 0456'}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            fontSize: 11.5,
                            lineHeight: 1.5,
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                            background: '#0a0c16',
                            border: '1px solid #22304a',
                            borderRadius: 6,
                            color: '#f8fafc',
                            resize: 'vertical',
                            boxSizing: 'border-box',
                          }}
                        />
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontSize: 10.5, color: parsedInlinePhoneGroups.length > 0 ? '#22d3ee' : '#64748b' }}>
                            已识别 <strong>{parsedInlinePhoneGroups.length}</strong> 个号码组
                            {parsedInlinePhoneGroups.length > 0 &&
                              `（含 ${parsedInlinePhoneGroups.filter((g) => parsePhoneLines(g.phones).length >= 2).length} 个双/多号组）`}
                          </span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {phoneInlineText.trim() && (
                              <button
                                type="button"
                                onClick={() => setPhoneInlineText('')}
                                className="ghost"
                                style={{ padding: '2px 7px', fontSize: 10.5, color: '#94a3b8' }}
                              >
                                清空
                              </button>
                            )}
                            {parsedInlinePhoneGroups.length > 0 && (
                              <button
                                type="button"
                                disabled={isSavingPhoneGroup}
                                onClick={() => void handleSaveInlineToLibrary()}
                                style={{
                                  padding: '2px 8px',
                                  fontSize: 10.5,
                                  borderRadius: 4,
                                  border: '1px solid rgba(6, 182, 212, 0.45)',
                                  background: 'rgba(6, 182, 212, 0.14)',
                                  color: '#67e8f9',
                                  cursor: 'pointer',
                                }}
                              >
                                📥 存入号码组库
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 右栏：分配规则 + 文案开关 */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#67e8f9', display: 'flex', alignItems: 'center', gap: 4 }}>
                      <RotateCw size={12} />
                      号码分配规则：
                    </span>

                    <label
                      style={{
                        padding: '6px 8px',
                        background: phoneAlgoMode === 'shuffle' ? 'rgba(6, 182, 212, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                        border: phoneAlgoMode === 'shuffle' ? '1px solid #06b6d4' : '1px solid #1e293b',
                        borderRadius: 4,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="radio"
                        name="phoneAlgo"
                        checked={phoneAlgoMode === 'shuffle'}
                        onChange={() => setPhoneAlgoMode('shuffle')}
                        style={{ accentColor: '#06b6d4' }}
                      />
                      <div>
                        <div style={{ fontWeight: 600, color: phoneAlgoMode === 'shuffle' ? '#cffafe' : '#cbd5e1' }}>
                          均摊洗牌发牌（推荐）
                        </div>
                        <div style={{ fontSize: 9.5, color: '#94a3b8' }}>每组号码频次均等且顺序打乱，适合多号防封分流</div>
                      </div>
                    </label>

                    <label
                      style={{
                        padding: '6px 8px',
                        background: phoneAlgoMode === 'cycle' ? 'rgba(6, 182, 212, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                        border: phoneAlgoMode === 'cycle' ? '1px solid #06b6d4' : '1px solid #1e293b',
                        borderRadius: 4,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="radio"
                        name="phoneAlgo"
                        checked={phoneAlgoMode === 'cycle'}
                        onChange={() => setPhoneAlgoMode('cycle')}
                        style={{ accentColor: '#06b6d4' }}
                      />
                      <div>
                        <div style={{ fontWeight: 600, color: phoneAlgoMode === 'cycle' ? '#cffafe' : '#cbd5e1' }}>
                          规律循环轮替 (A→B→C)
                        </div>
                        <div style={{ fontSize: 9.5, color: '#94a3b8' }}>按勾选顺序交替分配，相邻两行号码不重复</div>
                      </div>
                    </label>

                    <label
                      style={{
                        padding: '6px 8px',
                        background: phoneAlgoMode === 'random' ? 'rgba(6, 182, 212, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                        border: phoneAlgoMode === 'random' ? '1px solid #06b6d4' : '1px solid #1e293b',
                        borderRadius: 4,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="radio"
                        name="phoneAlgo"
                        checked={phoneAlgoMode === 'random'}
                        onChange={() => setPhoneAlgoMode('random')}
                        style={{ accentColor: '#06b6d4' }}
                      />
                      <div>
                        <div style={{ fontWeight: 600, color: phoneAlgoMode === 'random' ? '#cffafe' : '#cbd5e1' }}>
                          独立真随机 (Pure Random)
                        </div>
                        <div style={{ fontSize: 9.5, color: '#94a3b8' }}>每行独立随机抽取号码组，无固定周期</div>
                      </div>
                    </label>

                    {/* 引导文案覆盖开关 */}
                    <label
                      style={{
                        marginTop: 2,
                        padding: '6px 8px',
                        background: 'rgba(15, 23, 42, 0.65)',
                        border: '1px solid #1e293b',
                        borderRadius: 4,
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 6,
                        fontSize: 10.5,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={phoneApplyInviteText}
                        onChange={(e) => setPhoneApplyInviteText(e.target.checked)}
                        style={{ accentColor: '#06b6d4', marginTop: 2 }}
                      />
                      <div>
                        <div style={{ fontWeight: 600, color: '#e2e8f0' }}>同步覆盖卡片引导文案</div>
                        <div style={{ fontSize: 9.5, color: '#94a3b8', marginTop: 1 }}>
                          默认关闭：仅替换手机号数字，严格保留原预设的字色、加粗、富文本标签与外围文案
                        </div>
                      </div>
                    </label>

                    {/* 说明提示 */}
                    <div
                      style={{
                        padding: '6px 8px',
                        background: 'rgba(6, 182, 212, 0.06)',
                        border: '1px dashed rgba(6, 182, 212, 0.28)',
                        borderRadius: 4,
                        fontSize: 9.5,
                        color: '#94a3b8',
                        lineHeight: 1.45,
                      }}
                    >
                      💡 自动穿透 WA 邀约卡、含号码文本图层及模板关联行（自动独立落盘，绝不污染原预设）。若号码是图片贴纸，请用右侧「图层 → 媒体 → 批量替换媒体」。
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 弹窗底部操作栏 */}
        <div
          style={{
            flexShrink: 0,
            padding: '12px 20px',
            borderTop: '1px solid #1e2235',
            background: '#121522',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          {/* 左侧执行计划摘要 */}
          <div style={{ fontSize: 11, color: '#94a3b8' }}>
            {isAnyEnabled ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span>🎯 本次执行：</span>
                {enableLayout && (
                  <span style={{ color: '#fbbf24', background: 'rgba(245, 158, 11, 0.15)', padding: '1px 6px', borderRadius: 3 }}>
                    布局与比例 ({selectedLayoutIds.length}款模板
                    {selectedRatios.length > 0 ? ` · ${selectedRatios.join('/')}` : ''}
                    {randomSwapMainSub ? ' · 互换位置' : ''})
                  </span>
                )}
                {enableSubVideo && (
                  <span style={{ color: '#34d399', background: 'rgba(16, 185, 129, 0.15)', padding: '1px 6px', borderRadius: 3 }}>
                    {includeMainVideo ? '1号主视频 + ' : ''}
                    {subPoolMode === 'perSlot'
                      ? `副视频分路径填充 (${activeSubVideoCount}个·同行无重)`
                      : `副视频填充 (${activeSubVideoCount}个·同行无重)`}
                  </span>
                )}
                {enablePreset && (
                  <span style={{ color: '#c084fc', background: 'rgba(168, 85, 247, 0.15)', padding: '1px 6px', borderRadius: 3 }}>
                    覆层预设轮配 ({selectedPresetIds.length}套)
                  </span>
                )}
                {enablePhone && (
                  <span style={{ color: '#22d3ee', background: 'rgba(6, 182, 212, 0.15)', padding: '1px 6px', borderRadius: 3 }}>
                    号码组配发 ({activePhoneGroups.length}组)
                  </span>
                )}
              </span>
            ) : (
              <span style={{ color: '#64748b' }}>请至少勾选开启上方一项功能模块</span>
            )}
          </div>

          {/* 右侧操作按钮 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              onClick={handleCancelModal}
              className="ghost"
              style={{ padding: '6px 14px', fontSize: 12, color: '#94a3b8' }}
            >
              取消
            </button>
            <button
              onClick={handleExecute}
              disabled={!isAnyEnabled || genderScanProgress !== null}
              style={{
                padding: '7px 18px',
                fontSize: 12,
                fontWeight: 700,
                borderRadius: 6,
                border: 'none',
                cursor: isAnyEnabled && genderScanProgress === null ? 'pointer' : 'not-allowed',
                background:
                  isAnyEnabled && genderScanProgress === null
                    ? 'linear-gradient(135deg, #f59e0b, #a855f7)'
                    : '#232738',
                color: isAnyEnabled && genderScanProgress === null ? '#fff' : '#64748b',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow:
                  isAnyEnabled && genderScanProgress === null
                    ? '0 4px 12px rgba(168, 85, 247, 0.3)'
                    : 'none',
              }}
            >
              <Sparkles size={14} />
              <span>
                {genderScanProgress !== null
                  ? `正在识别性别 ${genderScanProgress.done}/${genderScanProgress.total}…`
                  : !isAnyEnabled
                  ? '请勾选上方功能'
                  : `一键应用到当前 ${targetRows.length} 行`}
              </span>
            </button>
          </div>
        </div>
      </div>

      <BatchPresetGalleryOverlay
        open={showPresetGalleryOverlay}
        onClose={() => setShowPresetGalleryOverlay(false)}
        presets={presets}
        filteredPresets={filteredPresets}
        orderedFilteredPresets={orderedFilteredPresets}
        selectedPresetIds={selectedPresetIds}
        selectedPresetOrderMap={selectedPresetOrderMap}
        orderedSelectedPresetsInView={orderedSelectedPresetsInView}
        previewSpecById={presetPreviewSpecById}
        allLayoutChoices={allLayoutChoices}
        presetKeyword={presetKeyword}
        setPresetKeyword={setPresetKeyword}
        presetCategoryFilter={presetCategoryFilter}
        setPresetCategoryFilter={setPresetCategoryFilter}
        presetCategories={presetCategories}
        presetLayoutFilter={presetLayoutFilter}
        setPresetLayoutFilter={setPresetLayoutFilter}
        presetRatioFilter={presetRatioFilter}
        setPresetRatioFilter={setPresetRatioFilter}
        selectedLayoutTags={selectedLayoutTags}
        reviewTime={presetPreviewTime}
        onSeekTime={setPresetPreviewTime}
        onTogglePreset={handleTogglePreset}
        onSetSelectedPresetIds={setSelectedPresetIds}
        onSelectAllFiltered={() => {
          const idsToAdd = filteredPresets.map((p) => p.id);
          setSelectedPresetIds((prev) => Array.from(new Set([...prev, ...idsToAdd])));
        }}
        onInvertSelect={handleInvertSelectPresets}
        onClearPresets={handleClearPresets}
        onSwapVisible={swapPresetByVisibleId}
        draggingPresetId={draggingPresetId}
        dragOverPresetId={dragOverPresetId}
        setDraggingPresetId={setDraggingPresetId}
        setDragOverPresetId={setDragOverPresetId}
        onDropReorder={handleDropPresetReorder}
      />
    </div>
  );
};
