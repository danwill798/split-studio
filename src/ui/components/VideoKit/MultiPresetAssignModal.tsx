import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useStore } from '../../store/index.js';
import { Preset, TextCardLayer, Row, TabRandomAssignConfig, CanvasRatio } from '../../../shared/types.js';
import { isBuiltinPreset, BUILTIN_STYLE_GROUPS, getPresetStyleGroupMeta } from '../../../shared/defaults.js';
import { flipGridTreeH } from '../../../shared/layout.js';
import * as api from '../../api/index.js';
import {
  X,
  Sparkles,
  Check,
  CheckSquare,
  Square,
  ArrowUp,
  ArrowDown,
  Layers,
  Shuffle,
  RotateCw,
  Boxes,
  HelpCircle,
  Folder,
  Plus,
  Trash2,
  Video,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  Film,
  Grid,
  Search,
} from 'lucide-react';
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
  ALL_CANVAS_RATIOS,
  generateRatioSequence,
  AssignAlgoMode,
} from '../../../shared/batch-assign.js';
import { shuffleAssign } from '../../../shared/cycle-assign.js';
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
    project,
    activeTabId,
    selectedRowIds,
    updateRow,
    setColumnMediaPool,
    setTabRandomAssignConfig,
    clearTabSubVideoPools,
    probePaths,
    saveProjectNow,
  } = useStore();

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

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const cardLayoutRef = useRef<HTMLDivElement | null>(null);
  const cardVideoRef = useRef<HTMLDivElement | null>(null);
  const cardPresetRef = useRef<HTMLDivElement | null>(null);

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
  const [autoSquareForDuet, setAutoSquareForDuet] = useState<boolean>(
    savedCfg?.autoSquareForDuet ?? false
  );
  const [randomSwapMainSub, setRandomSwapMainSub] = useState<boolean>(
    savedCfg?.randomSwapMainSub ?? false
  );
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
    if (tabPools?.longVideo?.folderPath && tabPools.longVideo.files?.length) {
      return [
        {
          folderPath: tabPools.longVideo.folderPath,
          folderName: tabPools.longVideo.folderPath.split(/[\\/]/).pop() || '1号主视频文件夹',
          files: tabPools.longVideo.files,
        },
      ];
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
    if (tabPools?.shortLoop?.folderPath && tabPools.shortLoop.files?.length) {
      return [
        {
          folderPath: tabPools.shortLoop.folderPath,
          folderName:
            tabPools.shortLoop.folderPath.split(/[\\/]/).pop() || '副视频文件夹',
          files: tabPools.shortLoop.files,
        },
      ];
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
  const [batchTrimMode, setBatchTrimMode] = useState<'none' | 'skip2' | 'first5' | 'custom'>(
    savedCfg?.batchTrimMode || 'none'
  );
  const [batchTrimStart, setBatchTrimStart] = useState<number>(savedCfg?.batchTrimStart ?? 2);
  const [batchTrimEnd, setBatchTrimEnd] = useState<number | null>(savedCfg?.batchTrimEnd ?? null);

  // 收集当前项目已知目录作为浏览器拖拽反查的高优提示目录
  const hintDirs = useMemo(() => {
    const dirs = new Set<string>();
    for (const r of rows) {
      for (const k of ['longVideo', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'bgm'] as const) {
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

  const presetCategories = useMemo(() => {
    const cats = new Set<string>();
    for (const p of presets) {
      const c = getPresetCategory(p);
      if (c && c !== '未分类') cats.add(c);
    }
    return Array.from(cats).sort();
  }, [presets]);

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
        if (!hasExplicitOtherCat && pCat !== presetCategoryFilter) {
          return false;
        }
      }

      const pTag = getPresetLayoutTag(p);
      if (presetLayoutFilter === 'auto_match') {
        if (!selectedLayoutTags.has(pTag) && pTag !== 'all') {
          return false;
        }
      } else if (presetLayoutFilter !== 'all') {
        const hasExplicitOtherLayout = tokens.some((t) =>
          Object.values(PRESET_LAYOUT_TAGS).some(
            (meta) => meta.id !== presetLayoutFilter && (meta.short.includes(t) || meta.label.toLowerCase().includes(t))
          )
        );
        if (!hasExplicitOtherLayout && pTag !== presetLayoutFilter) {
          return false;
        }
      }

      return true;
    });
  }, [presets, presetKeyword, presetCategoryFilter, presetLayoutFilter, selectedLayoutTags, presetCategories]);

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

  const syncToTab = useCallback(
    (patch: Partial<TabRandomAssignConfig>) => {
      setTabRandomAssignConfig(patch, activeTabId);
    },
    [setTabRandomAssignConfig, activeTabId]
  );

  const prevTabIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!dialogs.multiPresetAssign) return;
    setScope(selectedRowIds.length > 0 ? 'selected' : 'all');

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
    if (cfg?.selectedLayoutIds) {
      setSelectedLayoutIds(cfg.selectedLayoutIds.filter((id) => validLayoutIdSet.has(id)));
    }
    if (cfg?.selectedRatios) setSelectedRatios(cfg.selectedRatios);
    else setSelectedRatios([]);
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
      if (mp.longVideo.folderPath) {
        mFolders = [
          {
            folderPath: mp.longVideo.folderPath,
            folderName: mp.longVideo.folderPath.split(/[\\/]/).pop() || '1号主视频文件夹',
            files: mFiles,
          },
        ];
      }
    }
    setMainVideoFiles(mFiles);
    setMainMountedFolders(mFolders);

    if (cfg?.selectedPresetIds && cfg.selectedPresetIds.length > 0) {
      setSelectedPresetIds(cfg.selectedPresetIds);
    } else if (presets.length > 0) {
      setSelectedPresetIds(presets.map((p) => p.id));
    }
    if (cfg?.presetAlgoMode) setPresetAlgoMode(cfg.presetAlgoMode as AssignAlgoMode);
    if (cfg?.presetChunkSize) setPresetChunkSize(cfg.presetChunkSize);
    if (cfg?.subPoolMode) setSubPoolMode(cfg.subPoolMode);
    if (cfg?.fillMode) setFillMode(cfg.fillMode);
    if (cfg?.clearUnusedSlots !== undefined) setClearUnusedSlots(cfg.clearUnusedSlots);
    if (cfg?.batchTrimMode) setBatchTrimMode(cfg.batchTrimMode);
    if (cfg?.batchTrimStart !== undefined) setBatchTrimStart(cfg.batchTrimStart);
    if (cfg?.batchTrimEnd !== undefined) setBatchTrimEnd(cfg.batchTrimEnd);

    // 恢复副视频素材池
    let uFiles: string[] = cfg?.subVideoFiles || [];
    let uFolders: api.ScannedFolderGroup[] = cfg?.mountedFolders || [];
    if (uFiles.length === 0 && mp?.shortLoop?.files?.length) {
      uFiles = mp.shortLoop.files;
      if (mp.shortLoop.folderPath) {
        uFolders = [
          {
            folderPath: mp.shortLoop.folderPath,
            folderName: mp.shortLoop.folderPath.split(/[\\/]/).pop() || '副视频文件夹',
            files: uFiles,
          },
        ];
      }
    }

    const sFiles: Record<SubVideoSlotKey, string[]> = {
      shortLoop: [],
      shortLoopRight: [],
      shortLoop3: [],
      shortLoop4: [],
      shortLoop5: [],
    };
    const sFolders: Record<SubVideoSlotKey, api.ScannedFolderGroup[]> = {
      shortLoop: [],
      shortLoopRight: [],
      shortLoop3: [],
      shortLoop4: [],
      shortLoop5: [],
    };
    for (const k of ALL_SUB_SLOTS) {
      if (cfg?.slotFiles?.[k]?.length) {
        sFiles[k] = cfg.slotFiles[k];
      } else if (mp?.[k]?.files?.length) {
        sFiles[k] = mp[k].files;
      }
      if (cfg?.slotFolders?.[k]?.length) {
        sFolders[k] = cfg.slotFolders[k];
      } else if (mp?.[k]?.folderPath && mp[k].files?.length) {
        sFolders[k] = [
          {
            folderPath: mp[k].folderPath!,
            folderName: mp[k].folderPath!.split(/[\\/]/).pop() || `${k}文件夹`,
            files: mp[k].files,
          },
        ];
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

  // 目标任务行
  const targetRows = useMemo(() => {
    if (scope === 'selected' && selectedRowIds.length > 0) {
      return rows.filter((r) => selectedRowIds.includes(r.id));
    }
    return rows;
  }, [scope, rows, selectedRowIds]);

  if (!dialogs.multiPresetAssign) return null;

  // ==========================
  // 布局与画布比例选择交互
  // ==========================
  const handleToggleLayout = (id: string) => {
    setSelectedLayoutIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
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

  const handleToggleRatio = (ratio: CanvasRatio) => {
    setSelectedRatios((prev) =>
      prev.includes(ratio) ? prev.filter((r) => r !== ratio) : [...prev, ratio]
    );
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
      let nextMainFolders = [...mainMountedFolders];
      if (validFolders.length > 0) {
        const incomingPaths = new Set(validFolders.map((f) => f.folderPath));
        nextMainFolders = [
          ...nextMainFolders.filter((x) => !incomingPaths.has(x.folderPath)),
          ...validFolders,
        ];
      }
      const nextMainFiles = Array.from(new Set([...mainVideoFiles, ...validAll]));
      setMainMountedFolders(nextMainFolders);
      setMainVideoFiles(nextMainFiles);
      setIncludeMainVideo(true);
      setMainVideoMode('dedicated');
      syncToTab({
        includeMainVideo: true,
        mainVideoMode: 'dedicated',
        mainMountedFolders: nextMainFolders,
        mainVideoFiles: nextMainFiles,
        enableSubVideo: true,
      });
      setColumnMediaPool('longVideo', nextMainFiles, nextMainFolders[0]?.folderPath);
      return;
    }

    if (subPoolMode === 'perSlot') {
      let nextFolders = { ...slotFolders };
      let nextFiles = { ...slotFiles };
      // 若一次拖入/选择了多个文件夹，自动按顺序依次分配（若已开启1号主视频且未指定槽位，则第1个文件夹给1号主视频，其余给 2~6号副视频）
      if (validFolders.length >= 2) {
        if (!targetSlot && includeMainVideo) {
          const firstFolder = validFolders[0];
          const nextMainFolders = [
            ...mainMountedFolders.filter((x) => x.folderPath !== firstFolder.folderPath),
            firstFolder,
          ];
          const nextMainFiles = Array.from(new Set([...mainVideoFiles, ...firstFolder.files]));
          setMainMountedFolders(nextMainFolders);
          setMainVideoFiles(nextMainFiles);
          setMainVideoMode('dedicated');
          setColumnMediaPool('longVideo', nextMainFiles, nextMainFolders[0]?.folderPath);

          validFolders.slice(1).forEach((folder, i) => {
            const slotKey = ALL_SUB_SLOTS[i % ALL_SUB_SLOTS.length];
            const existing = nextFolders[slotKey] || [];
            const filtered = existing.filter((x) => x.folderPath !== folder.folderPath);
            nextFolders[slotKey] = [...filtered, folder];
            nextFiles[slotKey] = Array.from(new Set([...(nextFiles[slotKey] || []), ...folder.files]));
          });
          setSlotFolders(nextFolders);
          setSlotFiles(nextFiles);
          syncToTab({
            includeMainVideo: true,
            mainVideoMode: 'dedicated',
            mainMountedFolders: nextMainFolders,
            mainVideoFiles: nextMainFiles,
            slotFolders: nextFolders,
            slotFiles: nextFiles,
            enableSubVideo: true,
            subPoolMode: 'perSlot',
          });
          for (const k of ALL_SUB_SLOTS) {
            if (nextFiles[k]?.length) {
              setColumnMediaPool(k, nextFiles[k], nextFolders[k]?.[0]?.folderPath);
            }
          }
          return;
        }

        const startIdx = targetSlot ? Math.max(0, ALL_SUB_SLOTS.indexOf(targetSlot)) : 0;
        validFolders.forEach((folder, i) => {
          const slotKey = ALL_SUB_SLOTS[(startIdx + i) % ALL_SUB_SLOTS.length];
          const existing = nextFolders[slotKey] || [];
          const filtered = existing.filter((x) => x.folderPath !== folder.folderPath);
          nextFolders[slotKey] = [...filtered, folder];
          nextFiles[slotKey] = Array.from(new Set([...(nextFiles[slotKey] || []), ...folder.files]));
        });
      } else {
        const slotKey = targetSlot || 'shortLoop';
        if (validFolders.length > 0) {
          const existing = nextFolders[slotKey] || [];
          const incomingPaths = new Set(validFolders.map((f) => f.folderPath));
          nextFolders[slotKey] = [...existing.filter((x) => !incomingPaths.has(x.folderPath)), ...validFolders];
        }
        nextFiles[slotKey] = Array.from(new Set([...(nextFiles[slotKey] || []), ...validAll]));
      }

      setSlotFolders(nextFolders);
      setSlotFiles(nextFiles);
      setEnableSubVideo(true);

      // 同步记忆到当前表格 store 与 mediaPools
      syncToTab({
        slotFolders: nextFolders,
        slotFiles: nextFiles,
        enableSubVideo: true,
        subPoolMode: 'perSlot',
      });
      for (const k of ALL_SUB_SLOTS) {
        if (nextFiles[k]?.length) {
          setColumnMediaPool(k, nextFiles[k], nextFolders[k]?.[0]?.folderPath);
        }
      }
      return;
    }

    // 统一混排池模式
    let nextMountedFolders = [...mountedFolders];
    if (validFolders.length > 0) {
      const incomingPaths = new Set(validFolders.map((f) => f.folderPath));
      nextMountedFolders = [...nextMountedFolders.filter((x) => !incomingPaths.has(x.folderPath)), ...validFolders];
    }
    const nextSubFiles = Array.from(new Set([...subVideoFiles, ...validAll]));

    setMountedFolders(nextMountedFolders);
    setSubVideoFiles(nextSubFiles);
    setEnableSubVideo(true);

    // 立即同步到当前表格 store 与 mediaPools，使整个表格和顶部栏立刻记住！
    syncToTab({
      mountedFolders: nextMountedFolders,
      subVideoFiles: nextSubFiles,
      enableSubVideo: true,
      subPoolMode: 'unified',
    });
    setColumnMediaPool('shortLoop', nextSubFiles, nextMountedFolders[0]?.folderPath);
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
      const scanned = await api.scanPaths(files, SUB_VIDEO_MEDIA_EXTENSIONS, false);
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
      const manual = window.prompt(
        '请粘贴一个或多个文件夹/视频路径（在资源管理器中选中多个文件夹按 Ctrl+Shift+C 复制为路径，支持多行）：'
      );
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

  const handleRemoveMainMountedFolder = (folderPath: string) => {
    setMainMountedFolders((prev) => {
      const removed = prev.find((f) => f.folderPath === folderPath);
      const next = prev.filter((f) => f.folderPath !== folderPath);
      let updatedFiles = mainVideoFiles;
      if (removed) {
        const removeSet = new Set(removed.files);
        const stillKept = new Set<string>();
        next.forEach((f) => f.files.forEach((p) => stillKept.add(p)));
        updatedFiles = mainVideoFiles.filter((p) => !removeSet.has(p) || stillKept.has(p));
        setMainVideoFiles(updatedFiles);
      }
      syncToTab({
        mainMountedFolders: next,
        mainVideoFiles: updatedFiles,
      });
      setColumnMediaPool('longVideo', updatedFiles, next[0]?.folderPath);
      return next;
    });
  };

  const handleClearMainVideoPool = () => {
    setMainVideoFiles([]);
    setMainMountedFolders([]);
    syncToTab({ mainVideoFiles: [], mainMountedFolders: [] });
    setColumnMediaPool('longVideo', [], '');
  };

  const handleRemoveMountedFolder = (folderPath: string) => {
    setMountedFolders((prev) => {
      const removed = prev.find((f) => f.folderPath === folderPath);
      const next = prev.filter((f) => f.folderPath !== folderPath);
      let updatedFiles = subVideoFiles;
      if (removed) {
        const removeSet = new Set(removed.files);
        const stillKept = new Set<string>();
        next.forEach((f) => f.files.forEach((p) => stillKept.add(p)));
        updatedFiles = subVideoFiles.filter((p) => !removeSet.has(p) || stillKept.has(p));
        setSubVideoFiles(updatedFiles);
      }
      syncToTab({
        mountedFolders: next,
        subVideoFiles: updatedFiles,
      });
      setColumnMediaPool('shortLoop', updatedFiles, next[0]?.folderPath);
      return next;
    });
  };

  const handleRemoveSlotFolder = (slotKey: SubVideoSlotKey, folderPath: string) => {
    const list = slotFolders[slotKey] || [];
    const target = list.find((f) => f.folderPath === folderPath);
    if (!target) return;
    const targetFiles = new Set(target.files);
    const nextFolders = {
      ...slotFolders,
      [slotKey]: list.filter((f) => f.folderPath !== folderPath),
    };
    const nextFiles = {
      ...slotFiles,
      [slotKey]: (slotFiles[slotKey] || []).filter((p) => !targetFiles.has(p)),
    };
    setSlotFolders(nextFolders);
    setSlotFiles(nextFiles);
    syncToTab({
      slotFolders: nextFolders,
      slotFiles: nextFiles,
    });
    setColumnMediaPool(slotKey, nextFiles[slotKey], nextFolders[slotKey]?.[0]?.folderPath);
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
    });
    setSlotFolders({
      shortLoop: [],
      shortLoopRight: [],
      shortLoop3: [],
      shortLoop4: [],
      shortLoop5: [],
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
    const set = new Set(selectedPresetIds);
    setSelectedPresetIds(presets.filter((p) => !set.has(p.id)).map((p) => p.id));
  };

  const handleClearPresets = () => {
    setSelectedPresetIds([]);
  };

  const handleTogglePreset = (id: string) => {
    setSelectedPresetIds((prev) =>
      prev.includes(id) ? prev.filter((pId) => pId !== id) : [...prev, id]
    );
  };

  const handleMovePresetUp = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (idx <= 0) return;
    setSelectedPresetIds((prev) => {
      const next = [...prev];
      const temp = next[idx - 1];
      next[idx - 1] = next[idx];
      next[idx] = temp;
      return next;
    });
  };

  const handleMovePresetDown = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (idx >= selectedPresetIds.length - 1) return;
    setSelectedPresetIds((prev) => {
      const next = [...prev];
      const temp = next[idx + 1];
      next[idx + 1] = next[idx];
      next[idx] = temp;
      return next;
    });
  };

  // ==========================
  // 执行一键混排与配片
  // ==========================
  const handleExecute = async () => {
    if (!enableLayout && !enableSubVideo && !enablePreset) {
      alert('请至少勾选开启上方一个功能模块（画面布局与比例混排 / 主副视频随机填充 / 覆层预设轮配）！');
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

    // 1. 若开启画面布局与比例混排：生成各行布局序列与画布比例序列
    const selectedLayoutItems = allLayoutChoices.filter((c) => selectedLayoutIds.includes(c.id));
    const layoutSequence: LayoutChoiceItem[] =
      enableLayout && selectedLayoutItems.length > 0
        ? generateLayoutSequence(selectedLayoutItems, targetRows.length, layoutAlgoMode, layoutChunkSize)
        : [];
    const ratioSequence: CanvasRatio[] =
      enableLayout && selectedRatios.length > 0
        ? generateRatioSequence(selectedRatios, targetRows.length, layoutAlgoMode, layoutChunkSize)
        : [];

    // 2. 准备每行用于主/副视频分配的临时行结构（带上新分配的布局，以便精准计算格数）
    const rowsForSubVideo = targetRows.map((r, idx) => {
      const effectiveLayout =
        enableLayout && layoutSequence[idx]
          ? layoutSequence[idx].layout
          : r.layout || currentTab?.layout || 'split2';
      const effectiveGridLayout =
        enableLayout && layoutSequence[idx]
          ? layoutSequence[idx].gridLayout
          : r.gridLayout || currentTab?.gridLayout || null;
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
      };
    });

    // 3. 若开启主/副视频填充：计算各行主/副视频槽位更新（同行内主视频与全部副视频绝不重复）
    const subVideoUpdates = enableSubVideo
      ? distributeSubVideosToRows(
          rowsForSubVideo,
          subPoolMode === 'unified' ? subVideoFiles : ALL_SUB_SLOTS.flatMap((k) => slotFiles[k] || []),
          {
            mode: fillMode,
            clearUnusedSlots,
            slotPools: subPoolMode === 'perSlot' ? slotFiles : undefined,
            includeMainVideo,
            mainVideoMode: effectiveMainMode,
            mainVideoPool: mainVideoFiles,
          }
        )
      : {};

    // 将挂载的素材池同步保存到当前标签页的 mediaPools，供后续 🎲 随机换片按钮随时复用
    if (enableSubVideo) {
      const toProbe = new Set<string>();
      if (includeMainVideo && mainVideoFiles.length > 0) {
        setColumnMediaPool('longVideo', mainVideoFiles, mainMountedFolders[0]?.folderPath);
        mainVideoFiles.forEach((p) => toProbe.add(p));
      }
      if (subPoolMode === 'unified' && subVideoFiles.length > 0) {
        setColumnMediaPool('shortLoop', subVideoFiles, mountedFolders[0]?.folderPath);
        subVideoFiles.forEach((p) => toProbe.add(p));
      } else if (subPoolMode === 'perSlot') {
        for (const k of ALL_SUB_SLOTS) {
          if (slotFiles[k] && slotFiles[k].length > 0) {
            setColumnMediaPool(k, slotFiles[k], slotFolders[k]?.[0]?.folderPath);
            slotFiles[k].forEach((p) => toProbe.add(p));
          }
        }
      }
      if (toProbe.size > 0) {
        probePaths(Array.from(toProbe), true);
      }
    }

    // 4. 若开启覆层预设轮配：生成预设序列
    const presetSequence: string[] = enablePreset
      ? presetAlgoMode === 'cycle'
        ? Array.from({ length: targetRows.length }, (_, i) => selectedPresetIds[i % selectedPresetIds.length])
        : presetAlgoMode === 'shuffle'
        ? shuffleAssign(selectedPresetIds, targetRows.length)
        : presetAlgoMode === 'random'
        ? Array.from({ length: targetRows.length }, () => selectedPresetIds[Math.floor(Math.random() * selectedPresetIds.length)])
        : Array.from({ length: targetRows.length }, (_, i) => {
            const grp = Math.floor(i / Math.max(1, presetChunkSize));
            return selectedPresetIds[grp % selectedPresetIds.length];
          })
      : [];

    // 5. 将结果合并更新到 store
    targetRows.forEach((r, idx) => {
      const rowPatch: Partial<Row> = {};

      const effectiveLayout =
        enableLayout && layoutSequence[idx]
          ? layoutSequence[idx].layout
          : r.layout || currentTab?.layout || 'split2';
      let effectiveGridLayout =
        enableLayout && layoutSequence[idx]
          ? layoutSequence[idx].gridLayout || null
          : r.gridLayout || currentTab?.gridLayout || null;

      if (enableLayout) {
        if (layoutSequence[idx]) {
          rowPatch.layout = layoutSequence[idx].layout;
          rowPatch.gridLayout = layoutSequence[idx].gridLayout || null;
        }

        // 画布比例混排或单选设置
        let targetRatio: CanvasRatio | undefined = ratioSequence[idx];
        if (autoSquareForDuet && effectiveLayout === 'duet') {
          targetRatio = '1:1';
        }
        if (targetRatio) {
          rowPatch.canvasRatio = targetRatio;
          if (targetRatio === '1:1' && effectiveLayout === 'duet') {
            rowPatch.duetWindowY = 0;
            rowPatch.duetWindowH = 1080;
          }
        }

        // 主/副视频位置随机互换 (上下/左右/大小窗/多宫格镜像)
        if (randomSwapMainSub) {
          const shouldFlip = idx % 2 === 1 || Math.random() < 0.5;
          if (effectiveLayout === 'split2' || effectiveLayout === 'split3') {
            rowPatch.longPosition = shouldFlip ? 'bottom' : 'top';
          } else if (effectiveLayout === 'duet') {
            rowPatch.duetSwapVideos = shouldFlip;
          } else if (effectiveLayout === 'pip') {
            rowPatch.pipSwapVideos = shouldFlip;
          } else if (effectiveLayout === 'grid' && effectiveGridLayout) {
            if (shouldFlip) {
              effectiveGridLayout = flipGridTreeH(effectiveGridLayout);
              rowPatch.gridLayout = effectiveGridLayout;
            }
          }
        }
      }

      if (enableSubVideo) {
        const subPatch = subVideoUpdates[r.id];
        if (subPatch) {
          Object.assign(rowPatch, subPatch);
        }
        if (batchTrimMode === 'skip2') {
          rowPatch.shortLoopStart = 2;
          rowPatch.shortLoopEnd = null;
          if (r.shortLoopRight || rowPatch.shortLoopRight) {
            rowPatch.shortLoopRightStart = 2;
            rowPatch.shortLoopRightEnd = null;
          }
        } else if (batchTrimMode === 'first5') {
          rowPatch.shortLoopStart = 0;
          rowPatch.shortLoopEnd = 5;
          if (r.shortLoopRight || rowPatch.shortLoopRight) {
            rowPatch.shortLoopRightStart = 0;
            rowPatch.shortLoopRightEnd = 5;
          }
        } else if (batchTrimMode === 'custom') {
          rowPatch.shortLoopStart = batchTrimStart;
          rowPatch.shortLoopEnd = batchTrimEnd;
          if (r.shortLoopRight || rowPatch.shortLoopRight) {
            rowPatch.shortLoopRightStart = batchTrimStart;
            rowPatch.shortLoopRightEnd = batchTrimEnd;
          }
        }
      }

      if (enablePreset && presetSequence[idx]) {
        rowPatch.presetId = presetSequence[idx];
        rowPatch.customLayers = undefined; // 恢复跟随预设
      }

      if (Object.keys(rowPatch).length > 0) {
        updateRow(r.id, rowPatch);
      }
    });

    syncToTab({
      enableLayout,
      enableSubVideo,
      enablePreset,
      includeMainVideo,
      mainVideoMode,
      mainMountedFolders,
      mainVideoFiles,
      subPoolMode,
      fillMode,
      clearUnusedSlots,
      batchTrimMode,
      batchTrimStart,
      batchTrimEnd,
      selectedLayoutIds,
      selectedRatios,
      autoSquareForDuet,
      randomSwapMainSub,
      layoutAlgoMode,
      layoutChunkSize,
      selectedPresetIds,
      presetAlgoMode,
      presetChunkSize,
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
          ? `${mainLabel}副视频按槽位独立路径填充 (同行无重)`
          : `${mainLabel}副视频随机填充 (${activeSubVideoCount}个素材·同行无重)`
      );
    }
    if (enablePreset) summaryParts.push(`覆层预设轮配 (${selectedPresetIds.length}套)`);

    alert(`✅ 已成功对 ${targetRows.length} 行任务应用：\n· ${summaryParts.join('\n· ')}`);
  };

  const handleCloseModal = () => {
    syncToTab({
      enableLayout,
      enableSubVideo,
      enablePreset,
      includeMainVideo,
      mainVideoMode,
      mainMountedFolders,
      mainVideoFiles,
      subPoolMode,
      fillMode,
      clearUnusedSlots,
      batchTrimMode,
      batchTrimStart,
      batchTrimEnd,
      selectedLayoutIds,
      selectedRatios,
      autoSquareForDuet,
      randomSwapMainSub,
      layoutAlgoMode,
      layoutChunkSize,
      selectedPresetIds,
      presetAlgoMode,
      presetChunkSize,
      mountedFolders,
      subVideoFiles,
      slotFolders,
      slotFiles,
    });
    closeDialog('multiPresetAssign');
  };

  const isAnyEnabled = enableLayout || enableSubVideo || enablePreset;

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
                在同一批任务中混排画面布局与画布比例、智能混排主/副视频（同行绝不重复）、轮配文字与覆层风格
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

            <span style={{ color: '#262b40' }}>|</span>
            <button
              type="button"
              onClick={() => {
                setOpenLayout(false);
                setOpenSubVideo(false);
                setOpenPreset(false);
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
                    画面布局与画布比例混排
                  </span>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>
                    （混排分屏/多宫格模板、统一或混排 9:16 / 1:1 / 4:5 / 16:9 画布比例、随机互换主副位置）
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
                      <span>⚡ 左右对播布局自动设为 1:1 方形</span>
                    </label>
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
                      保持各行原画幅 (不改动)
                    </button>
                    {ALL_CANVAS_RATIOS.map((item) => {
                      const isRatioChecked = selectedRatios.includes(item.ratio);
                      return (
                        <button
                          key={item.ratio}
                          type="button"
                          onClick={() => {
                            handleToggleRatio(item.ratio);
                            if (!enableLayout) setEnableLayout(true);
                          }}
                          style={{
                            padding: '4px 10px',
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
                          <span>{item.icon} {item.label}</span>
                          <span style={{ fontSize: 9.5, color: isRatioChecked ? '#fbbf24' : '#64748b' }}>({item.desc})</span>
                        </button>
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
                    const isChecked = selectedLayoutIds.includes(choice.id);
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
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 11, fontWeight: isChecked || isCustomLayout ? 700 : 500, color: isChecked ? '#fff' : isCustomLayout ? '#fde68a' : '#cbd5e1', display: 'flex', alignItems: 'center', gap: 4 }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {choice.name}
                            </span>
                            {isCustomLayout && (
                              <span
                                style={{
                                  fontSize: 9,
                                  padding: '0 4px',
                                  borderRadius: 3,
                                  background: 'rgba(245, 158, 11, 0.2)',
                                  color: '#fbbf24',
                                  flexShrink: 0,
                                }}
                              >
                                自定义
                              </span>
                            )}
                            <span
                              style={{
                                fontSize: 9,
                                padding: '0 4px',
                                borderRadius: 3,
                                background: choice.category === 'basic' ? 'rgba(56, 189, 248, 0.15)' : 'rgba(168, 85, 247, 0.15)',
                                color: choice.category === 'basic' ? '#38bdf8' : '#c084fc',
                                flexShrink: 0,
                              }}
                            >
                              需{choice.subVideoSlotsNeeded}副
                            </span>
                          </div>
                          <div style={{ fontSize: 9.5, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
                            {choice.description}
                          </div>
                        </div>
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
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="layoutAlgo"
                        checked={layoutAlgoMode === 'chunk'}
                        onChange={() => setLayoutAlgoMode('chunk')}
                        style={{ accentColor: '#f59e0b' }}
                      />
                      <span>每</span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={layoutChunkSize}
                        onChange={(e) => setLayoutChunkSize(Math.max(1, Number(e.target.value) || 1))}
                        style={{
                          width: 36,
                          height: 20,
                          fontSize: 10.5,
                          background: '#0a0a16',
                          border: '1px solid #f59e0b',
                          borderRadius: 3,
                          color: '#fff',
                          textAlign: 'center',
                        }}
                      />
                      <span>行换一种</span>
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
                          {mainMountedFolders.map((fd) => (
                            <span
                              key={fd.folderPath}
                              style={{
                                fontSize: 10,
                                padding: '1px 6px',
                                borderRadius: 4,
                                background: 'rgba(245, 158, 11, 0.16)',
                                color: '#fde68a',
                                border: '1px solid rgba(245, 158, 11, 0.35)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                              title={fd.folderPath}
                            >
                              <span>📁 {fd.folderName} ({fd.files.length})</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveMainMountedFolder(fd.folderPath)}
                                className="ghost"
                                style={{ padding: 0, width: 12, height: 12, color: '#fca5a5', lineHeight: 1, cursor: 'pointer' }}
                              >
                                ×
                              </button>
                            </span>
                          ))}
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
                </div>

                {/* 顶栏：统一混排池 vs 按槽位分路径独立池 切换 */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'inline-flex', background: '#0b0d17', padding: 3, borderRadius: 6, border: '1px solid #1e2438', gap: 4 }}>
                    <button
                      type="button"
                      onClick={() => setSubPoolMode('unified')}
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
                      onClick={() => setSubPoolMode('perSlot')}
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
                    {mountedFolders.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 600 }}>
                          已挂载文件夹 ({mountedFolders.length})：
                        </span>
                        {mountedFolders.map((mf) => (
                          <span
                            key={mf.folderPath}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '2px 8px',
                              borderRadius: 5,
                              fontSize: 10.5,
                              background: 'rgba(16, 185, 129, 0.14)',
                              border: '1px solid rgba(16, 185, 129, 0.35)',
                              color: '#a7f3d0',
                            }}
                            title={mf.folderPath}
                          >
                            <Folder size={11} color="#34d399" />
                            <span>{mf.folderName}</span>
                            <span style={{ color: '#34d399', fontWeight: 700 }}>({mf.files.length})</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveMountedFolder(mf.folderPath)}
                              className="ghost"
                              style={{ padding: 0, width: 14, height: 14, color: '#fca5a5', lineHeight: 1 }}
                              title="移除此文件夹"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    {subVideoFiles.length > 0 && (
                      <div
                        style={{
                          background: '#0c0e18',
                          border: '1px solid #1c2033',
                          borderRadius: 6,
                          padding: '8px 10px',
                          maxHeight: 82,
                          overflowY: 'auto',
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 6,
                        }}
                      >
                        {subVideoFiles.slice(0, 30).map((file, idx) => {
                          const name = file.split(/[\\/]/).pop() || file;
                          return (
                            <span
                              key={idx}
                              style={{
                                fontSize: 10,
                                padding: '2px 6px',
                                background: '#161928',
                                border: '1px solid #282d46',
                                borderRadius: 4,
                                color: '#94a3b8',
                                maxWidth: 160,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={file}
                            >
                              {name}
                            </span>
                          );
                        })}
                        {subVideoFiles.length > 30 && (
                          <span style={{ fontSize: 10, padding: '2px 6px', color: '#64748b' }}>
                            ... 等共 {subVideoFiles.length} 个
                          </span>
                        )}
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
                            {mainMountedFolders.map((fd) => (
                              <span
                                key={fd.folderPath}
                                style={{
                                  fontSize: 10,
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  background: 'rgba(245, 158, 11, 0.16)',
                                  color: '#fde68a',
                                  border: '1px solid rgba(245, 158, 11, 0.35)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                                title={fd.folderPath}
                              >
                                <span>📁 {fd.folderName} ({fd.files.length})</span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveMainMountedFolder(fd.folderPath)}
                                  className="ghost"
                                  style={{ padding: 0, width: 12, height: 12, color: '#fca5a5', lineHeight: 1, cursor: 'pointer' }}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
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
                                {foldersForSlot.map((fd) => (
                                  <span
                                    key={fd.folderPath}
                                    style={{
                                      fontSize: 10,
                                      padding: '1px 6px',
                                      borderRadius: 4,
                                      background: 'rgba(16, 185, 129, 0.15)',
                                      color: '#a7f3d0',
                                      border: '1px solid rgba(16, 185, 129, 0.3)',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                    }}
                                    title={fd.folderPath}
                                  >
                                    <span>📁 {fd.folderName} ({fd.files.length})</span>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveSlotFolder(slotKey, fd.folderPath)}
                                      className="ghost"
                                      style={{ padding: 0, width: 12, height: 12, color: '#fca5a5', lineHeight: 1, cursor: 'pointer' }}
                                      title="移除此文件夹"
                                    >
                                      ×
                                    </button>
                                  </span>
                                ))}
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
                    覆层预设轮配
                  </span>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>
                    （循环/随机分配标题卡片与文字贴纸预设，排版统一但主题各异）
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
              <div style={{ padding: '14px', borderTop: '1px solid #1f2337', display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 16 }}>
                {/* 预设列表 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {/* 关键词快速筛选框 */}
                  <div style={{ position: 'relative', width: '100%' }}>
                    <Search size={11} color="#64748b" style={{ position: 'absolute', left: 7, top: 6, pointerEvents: 'none' }} />
                    <input
                      type="text"
                      placeholder="🔍 空格多词筛选 (如: 小夏 通用 / 李阳 五格 / 43)，按 Enter 快速全选..."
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

                  {/* 适用布局联动与标签筛选 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginTop: -2 }}>
                    <span style={{ fontSize: 10, color: '#94a3b8', marginRight: 2 }}>布局:</span>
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
                      全部布局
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
                        title="只筛选出与上方已勾选画面布局（如五格/双分屏等）兼容的预设"
                      >
                        ⚡ 仅匹配上方勾选布局 ({selectedLayoutTags.size})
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
                            padding: '1px 6px',
                            fontSize: 9.5,
                            borderRadius: 3,
                            border: isTagActive ? `1px solid ${tagMeta.badgeColor}` : '1px solid rgba(255,255,255,0.06)',
                            background: isTagActive ? tagMeta.badgeBg : 'rgba(255,255,255,0.03)',
                            color: isTagActive ? tagMeta.badgeColor : '#94a3b8',
                            cursor: 'pointer',
                          }}
                        >
                          <span>{tagMeta.icon}</span> <span>{tagMeta.short}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#c084fc' }}>
                      勾选参与轮配的预设 ({selectedPresetIds.length}/{filteredPresets.length})：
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
                      maxHeight: 220,
                      overflowY: 'auto',
                      scrollbarWidth: 'thin',
                      scrollbarColor: '#a855f7 #0d0d1c',
                      background: '#0d0d1c',
                      border: '1px solid #222244',
                      borderRadius: 6,
                      padding: '4px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {filteredPresets.length === 0 ? (
                      <div style={{ padding: 16, textAlign: 'center', color: '#64748b', fontSize: 11 }}>
                        未找到匹配的预设
                      </div>
                    ) : (
                      filteredPresets.map((preset, idx) => {
                        const orderIdx = selectedPresetOrderMap.get(preset.id) ?? -1;
                        const isChecked = orderIdx !== -1;
                        const textCard = preset.layers.find((l) => l.type === 'textCard') as TextCardLayer | undefined;
                        const cardColor = textCard?.font?.color || '#ffffff';
                        const cardBg = textCard?.bgColor || '#1e1e38';
                        const lMeta = getPresetLayoutMeta(preset);

                        return (
                          <div
                            key={preset.id}
                            onClick={() => handleTogglePreset(preset.id)}
                            style={{
                              padding: '5px 8px',
                              background: isChecked ? 'rgba(168, 85, 247, 0.12)' : 'rgba(255, 255, 255, 0.02)',
                              border: isChecked ? '1px solid #a855f7' : '1px solid #1e1e38',
                              borderRadius: 4,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              cursor: 'pointer',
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
                              <div style={{ display: 'flex', gap: 2 }} onClick={(e) => e.stopPropagation()}>
                                <button
                                  disabled={orderIdx === 0}
                                  onClick={(e) => handleMovePresetUp(orderIdx, e)}
                                  className="ghost"
                                  style={{ padding: '1px 3px', opacity: orderIdx === 0 ? 0.3 : 1, color: '#38bdf8' }}
                                >
                                  <ArrowUp size={11} />
                                </button>
                                <button
                                  disabled={orderIdx === selectedPresetIds.length - 1}
                                  onClick={(e) => handleMovePresetDown(orderIdx, e)}
                                  className="ghost"
                                  style={{ padding: '1px 3px', opacity: orderIdx === selectedPresetIds.length - 1 ? 0.3 : 1, color: '#38bdf8' }}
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

                {/* 轮换规则设置 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: '#a78bfa', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <RotateCw size={12} />
                    预设轮替规则：
                  </span>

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

                  <label
                    style={{
                      padding: '6px 8px',
                      background: presetAlgoMode === 'chunk' ? 'rgba(168, 85, 247, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                      border: presetAlgoMode === 'chunk' ? '1px solid #a855f7' : '1px solid #222244',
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
                      checked={presetAlgoMode === 'chunk'}
                      onChange={() => setPresetAlgoMode('chunk')}
                      style={{ accentColor: '#a855f7' }}
                    />
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontWeight: 600, color: presetAlgoMode === 'chunk' ? '#f3e8ff' : '#cbd5e1' }}>
                        每
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={presetChunkSize}
                        onChange={(e) => setPresetChunkSize(Math.max(1, Number(e.target.value) || 1))}
                        style={{
                          width: 36,
                          height: 20,
                          fontSize: 10.5,
                          background: '#0a0a16',
                          border: '1px solid #a855f7',
                          borderRadius: 3,
                          color: '#fff',
                          textAlign: 'center',
                        }}
                      />
                      <span style={{ fontWeight: 600, color: presetAlgoMode === 'chunk' ? '#f3e8ff' : '#cbd5e1' }}>
                        行切换一套
                      </span>
                    </div>
                  </label>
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
              </span>
            ) : (
              <span style={{ color: '#64748b' }}>请至少勾选开启上方一项功能模块</span>
            )}
          </div>

          {/* 右侧操作按钮 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              onClick={handleCloseModal}
              className="ghost"
              style={{ padding: '6px 14px', fontSize: 12, color: '#94a3b8' }}
            >
              取消
            </button>
            <button
              onClick={handleExecute}
              disabled={!isAnyEnabled}
              style={{
                padding: '7px 18px',
                fontSize: 12,
                fontWeight: 700,
                borderRadius: 6,
                border: 'none',
                cursor: isAnyEnabled ? 'pointer' : 'not-allowed',
                background: isAnyEnabled
                  ? 'linear-gradient(135deg, #f59e0b, #a855f7)'
                  : '#232738',
                color: isAnyEnabled ? '#fff' : '#64748b',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: isAnyEnabled ? '0 4px 12px rgba(168, 85, 247, 0.3)' : 'none',
              }}
            >
              <Sparkles size={14} />
              <span>
                {!isAnyEnabled
                  ? '请勾选上方功能'
                  : `一键应用到当前 ${targetRows.length} 行`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
