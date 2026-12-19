import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { current, isDraft } from 'immer';
import { nanoid } from 'nanoid';

function cloneSafe<T>(value: T): T {
  return structuredClone(isDraft(value) ? current(value) : value);
}
import { Project, Preset, Row, MediaInfo, MediaLayer, Layer, ProjectDefaults, WatermarkItem, TabLayout, CanvasRatio, GridNode, GridPreset, PhoneGroupPreset, TabRandomAssignConfig, TabMountedFolder, LayerGroupTemplate } from '../../shared/types.js';
import { batchReplaceOverlayMediaInRows, cloneBatchTab, getRowLayers } from '../../shared/row-layers.js';
import { cloneLayersForInsert } from '../../shared/layer-groups.js';
import { BUILTIN_PRESETS, createDefaultProject, createEmptyRow, DEFAULT_WATERMARKS, isBuiltinPreset } from '../../shared/defaults.js';
import { normalizeLegacyLayer, sanitizeAndMigrateProject } from '../../shared/migrate.js';
import * as api from '../api/index.js';
import { AssignMode, planColumnAssign, shuffleArray } from '../../shared/assign.js';
import { getRequiredSubVideoSlots, SubVideoSlotKey, ALL_SUB_SLOTS } from '../../shared/batch-assign.js';
import { parseTemplateFile, TextStyleTemplate } from '../../shared/templates.js';
import { parseRangeString } from '../../shared/range.js';
import { findRowIdsByMainVideo } from '../../shared/main-video-selection.js';
import {
  applySmartTitleEmoji,
  stripTitleEmojis,
  type TitleEmojiDensity,
  type TitleEmojiPosition,
} from '../../shared/title-emoji.js';
import {
  cleanTitleFromFilename,
  ensureQuestionPunctuation,
  hasRawFilenameArtifacts,
  sanitizeFilename,
  shouldApplyImportTitle,
  type ImportTitleRule,
} from '../../shared/naming.js';
import {
  computeExportPreviewBaseNames,
  loadExportNamingConfig,
  loadImportTitleRule,
  syncUiActiveTracePrefixes,
} from '../utils/namingPrefs.js';
import {
  collectActiveTracePrefixes,
  stripTraceTagsFromTitleEdges,
} from '../../shared/watermark-trace.js';
import { executeFindReplace, FindReplaceOptions } from '../../shared/find-replace.js';
import { EditHistory, isMeaningfulChange } from './history.js';
import { groupLooseFilesByDir, resolvePrimaryFolderPath } from '../../shared/media-pool.js';

export const MEDIA_COLUMNS = ['longVideo', 'shortIntro', 'shortOutro', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'bgm'];

const PHONE_GROUP_ORDER_KEY = 'split-studio:phone-group-order';

function writeLocalPhoneGroupOrder(ids: string[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PHONE_GROUP_ORDER_KEY, JSON.stringify(ids));
    }
  } catch {
    // ignore storage quota errors
  }
}

function readLocalPhoneGroupOrder(): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(PHONE_GROUP_ORDER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function sortPhoneGroupsWithLocalFallback(list: PhoneGroupPreset[]): PhoneGroupPreset[] {
  const hasExplicitServerOrder = list.some((g) => typeof g.sortOrder === 'number' && Number.isFinite(g.sortOrder));
  if (hasExplicitServerOrder) {
    return [...list].sort((a, b) => {
      const oa = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder) ? a.sortOrder : Number.MAX_SAFE_INTEGER;
      const ob = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder) ? b.sortOrder : Number.MAX_SAFE_INTEGER;
      if (oa !== ob) return oa - ob;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  }
  const savedOrder = readLocalPhoneGroupOrder();
  if (savedOrder.length === 0) return list;
  const rank = new Map(savedOrder.map((id, idx) => [id, idx]));
  return [...list].sort((a, b) => {
    const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

export interface AssignOptions {
  mode?: AssignMode;
  /** 从该行开始往下填 */
  startRowId?: string | null;
  /** 忽略当前选中行（单元格级操作时使用） */
  ignoreSelection?: boolean;
  /** 🎲 是否随机打乱分配顺序（默认 false，按素材顺序） */
  randomOrder?: boolean;
}

export interface PromptOptions {
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmText?: string;
  allowEmpty?: boolean;
}

export interface PromptModalState {
  title: string;
  message?: string;
  defaultValue: string;
  placeholder?: string;
  confirmText?: string;
  allowEmpty?: boolean;
  onConfirm: (val: string) => void;
  onCancel?: () => void;
}

export interface AssignResult {
  filled: number;
  added: number;
  ignored: number;
}

export interface TextEditorData {
  title: string;
  initialText: string;
  onSave: (newText: string) => void;
  hint?: string;
}

import { NamingSettings } from '../../shared/types.js';
import { DEFAULT_NAMING } from '../../shared/naming.js';

interface DialogState {
  settings: boolean;
  render: boolean;
  import: boolean;
  assign: boolean;
  presetEditor: boolean;
  columnSettings: boolean;
  cycleAssign: boolean;
  multiPaste: boolean;
  projectManager: boolean;
  batchTable: boolean;
  batchDrop: boolean;
  bulkCreate: boolean;
  autoMatch: boolean;
  presetGallery: boolean;
  mountChoice: boolean;
  multiPresetAssign: boolean;
  findReplace: boolean;
  relinkMedia: boolean;
}

interface AppStore {
  // 状态
  project: Project;
  presets: Preset[];
  probeMap: Record<string, MediaInfo>;
  probingPaths: Record<string, boolean>;
  activeTabId: string;
  selectedRowIds: string[];
  activeRowId: string | null;
  previewTime: number;
  queueState: any;
  settings: api.AppSettings | null;
  isSaving: boolean;
  lastSavedTime: Date | null;
  dialogs: DialogState;
  assignColumnKey: string | null;
  assignInitialFiles: string[];
  isPreviewCollapsed: boolean;
  togglePreview: () => void;
  workspaceViewMode: 'single' | 'grid';
  setWorkspaceViewMode: (mode: 'single' | 'grid') => void;
  toggleWorkspaceViewMode: () => void;
  isLeftSidebarCollapsed: boolean;
  toggleLeftSidebar: () => void;
  isActionPanelCollapsed: boolean;
  toggleActionPanel: () => void;
  multiPasteData: { rows: string[][] } | null;
  openMultiPaste: (rows: string[][]) => void;
  dropFilesData: { files: string[]; kind: 'video' | 'audio' | 'subtitle' | 'all' } | null;
  openDropDialog: (files: string[], kind?: 'video' | 'audio' | 'subtitle' | 'all') => void;
  closeDropDialog: () => void;
  executeDropRoute: (mode: 'fill' | 'overwrite' | 'append' | 'applyall' | 'loop_pool' | 'as_long' | 'as_audio') => void;
  mountChoiceData: {
    colKey: string;
    files: string[];
    targetRowId?: string | null;
    targetRowIndex?: number;
  } | null;
  openMountChoice: (data: { colKey: string; files: string[]; targetRowId?: string | null; targetRowIndex?: number }) => void;
  closeMountChoice: () => void;

  // 大屏幕文案放大编辑
  textEditorData: TextEditorData | null;
  openTextEditor: (data: TextEditorData) => void;
  closeTextEditor: () => void;

  // 初始化
  init: () => Promise<void>;
  saveProjectNow: () => Promise<void>;
  syncProjectFromServer: (projectName: string) => Promise<void>;

  // 对话框控制
  openDialog: (name: keyof DialogState, assignCol?: string, initialFiles?: string[]) => void;
  closeDialog: (name: keyof DialogState) => void;

  // 全局查找与替换
  findReplaceSnapshot: Row[] | null;
  applyFindReplaceToProject: (options: FindReplaceOptions) => { count: number; affectedRows: number };
  undoFindReplace: () => boolean;

  // 工程与标签页
  setProject: (project: Project) => void;
  setOutputDir: (outputDir: string) => void;
  updateProjectDefaults: (defaults: Partial<ProjectDefaults>) => void;
  updateNamingSettings: (patch: Partial<NamingSettings>) => void;
  setActiveTab: (tabId: string) => void;
  addTab: (name?: string, layout?: TabLayout, canvasRatio?: CanvasRatio) => void;
  duplicateTab: (tabId?: string, customName?: string) => string | null;
  setTabLayout: (id: string, layout: TabLayout) => void;
  setTabGridLayout: (id: string, gridLayout: GridNode) => void;
  setTabCanvasRatio: (id: string, canvasRatio: CanvasRatio) => void;
  applyLayoutToAllRows: (layout: TabLayout, gridLayout?: GridNode | null, syncFramingFromRow?: Row | null) => void;
  applyCanvasRatioToAllRows: (canvasRatio: CanvasRatio) => void;
  saveCustomGridPreset: (
    name: string,
    tree: GridNode,
    meta?: {
      canvasRatio?: CanvasRatio | null;
      windowEnabled?: boolean;
      windowY?: number | null;
      windowH?: number | null;
      bgSource?: 'main' | 'color' | null;
      bgColor?: string | null;
    }
  ) => GridPreset;
  deleteCustomGridPreset: (id: string) => void;
  renameCustomGridPreset: (id: string, name: string) => void;
  overwriteCustomGridPreset: (
    id: string,
    tree: GridNode,
    meta?: {
      canvasRatio?: CanvasRatio | null;
      windowEnabled?: boolean;
      windowY?: number | null;
      windowH?: number | null;
      bgSource?: 'main' | 'color' | null;
      bgColor?: string | null;
    }
  ) => void;
  updateCustomGridPresetMeta: (
    id: string,
    meta: {
      canvasRatio?: CanvasRatio | null;
      windowEnabled?: boolean;
      windowY?: number | null;
      windowH?: number | null;
      bgSource?: 'main' | 'color' | null;
      bgColor?: string | null;
    }
  ) => void;
  distributeFolderToMultiShorts: (files: string[], randomOrder?: boolean) => void;
  renameTab: (id: string, name: string) => void;
  deleteTab: (id: string) => void;
  clearTabs: () => void;
  setColumnVisibility: (colKey: string, visible: boolean) => void;
  batchSetColumnVisibility: (vis: Record<string, boolean>) => void;

  // 行操作
  addRow: (inheritCurrent?: boolean) => void;
  addRows: (
    count: number,
    options?: { inheritCurrent?: boolean; position?: 'end' | 'after' }
  ) => string[];
  deleteRows: (ids: string[]) => void;
  duplicateRow: (id: string) => void;
  reorderRow: (sourceIndex: number, targetIndex: number) => void;
  updateRow: (id: string, patch: Partial<Row>) => void;
  batchApplyToSelected: (patch: Partial<Row>) => void;
  /** 把同一组参数应用到当前表格的所有行 */
  applyPatchToTabRows: (patch: Partial<Row>) => void;
  applyColumnValues: (colKey: string, values: string[], opts?: AssignOptions) => AssignResult;
  /** 记录/更新某列的挂载素材池（文件夹或批量文件列表），供后续一键随机刷新使用 */
  setColumnMediaPool: (colKey: string, files: string[], folderPath?: string) => void;
  /** 保存/更新指定标签页（缺省当前）的批量混排配片中心配置（素材池、分槽位素材、画面布局轮配、预设轮配等），全按表格记忆隔离 */
  setTabRandomAssignConfig: (patch: Partial<TabRandomAssignConfig>, tabId?: string) => void;
  /** 清空指定标签页（缺省当前）已挂载/记忆的副视频素材池 */
  clearTabSubVideoPools: (tabId?: string) => void;
  /** 从挂载素材池或当前列重新随机洗牌刷新指定列（targetRowIds 缺省时：有勾选则仅刷新勾选行，无勾选则刷新全表） */
  reshuffleColumnMedia: (colKey: string, targetRowIds?: string[] | null, explicitPool?: string[]) => number;
  /** 极速随机更换视频：支持只换当前任务某一格 (含主视频 longVideo / 副视频 shortLoop..5)、换当前任务全部副视频、或批量换勾选/全表所有副视频 */
  quickShuffleSubVideos: (options?: {
    rowId?: string | null;
    slotKey?: SubVideoSlotKey | 'longVideo' | null;
    allRows?: boolean;
  }) => Promise<number>;
  /** 排除指定主/副视频：物理移入当前目录下的「已排除」文件夹，永久从素材池中剔除，并自动为当前行换入新素材 */
  excludeSubVideo: (options: {
    rowId?: string | null;
    slotKey: SubVideoSlotKey | 'longVideo' | string;
    filePath?: string | null;
    confirmPrompt?: boolean;
  }) => Promise<{ ok: boolean; fileName?: string; replacedWith?: string; error?: string }>;
  /** 全表批量替换特定素材：将全表中（或指定列中）所有使用 oldPath 的地方一键批量替换为 newPath */
  replaceMediaAcrossProject: (oldPath: string, newPath: string, targetColKey?: string) => number;
  /** 在当前批量表格内批量替换指定覆层媒体（如号码图），严格保持配置好的尺寸、位置、出入点参数（支持1个文件统一替换或多个文件按行轮换分配） */
  batchReplaceOverlayMedia: (options: {
    templateLayer: MediaLayer;
    newFiles: string[];
    scope?: 'all' | 'selected';
  }) => Promise<number>;
  /** 清空本列（有选中行时只清选中行） */
  clearColumn: (colKey: string) => void;
  /** 从1号视频重新提取标题文案（支持针对指定行/选中行/全部行） */
  reextractTitlesFromLongVideo: (rowIds?: string[] | null) => number;
  /** 按当前导出命名规则一键将预览文件名填入「导出命名」列，便于逐行手工微调 */
  fillExportNamesFromRule: (rowIds?: string[] | null) => number;
  /** 批量为标题文案智能补全问号与子句标点（支持指定行/选中行/全部行） */
  batchSmartPunctuateTitles: (rowIds?: string[] | null) => number;
  // 选择与聚焦 (VideoKit 极速选中机制)
  lastSelectedRowId: string | null;
  toggleRowSelection: (id: string, isShift?: boolean, isCtrl?: boolean, isCheckbox?: boolean) => void;
  selectAllRows: (select: boolean) => void;
  setSelectedRows: (ids: string[]) => void;
  selectRowsByLayout: (layout: TabLayout, mode?: 'replace' | 'add' | 'toggle') => number;
  selectRowsByRatio: (ratio: CanvasRatio, mode?: 'replace' | 'add' | 'toggle') => number;
  selectRowsByRange: (rangeStr: string, mode?: 'replace' | 'add') => number;
  /** 仅在当前批次表内批量勾选使用同一主视频的任务行（绝不跨表） */
  selectRowsByMainVideo: (longVideoPath: string, mode?: 'replace' | 'add' | 'toggle') => number;
  invertSelection: () => void;
  fillDownSelected: () => void;
  setActiveRow: (id: string | null) => void;
  setPreviewTime: (t: number) => void;
  selectedLayerId: string | null;
  setSelectedLayerId: (id: string | null) => void;
  selectedLayerIds: string[];
  setSelectedLayerIds: (ids: string[]) => void;
  toggleLayerMultiSelect: (id: string, includeCurrentSelected?: boolean) => void;
  clearSelectedLayerIds: () => void;

  // 预设（图层组模板）
  reloadPresets: () => Promise<void>;
  /** 保存图层组模板；内置模板会自动另存为「我的模板」，返回实际保存的模板 */
  saveCurrentPreset: (preset: Preset) => Promise<Preset>;
  updatePresetInMemory: (preset: Preset) => void;

  // 文字样式模板（仅用户模板；内置样式见 BUILTIN_TEXT_STYLES）
  textStyles: TextStyleTemplate[];
  reloadTextStyles: () => Promise<void>;
  saveTextStyle: (tpl: TextStyleTemplate) => Promise<TextStyleTemplate>;
  deleteTextStyle: (id: string) => Promise<void>;
  /** 常用覆层组合模板（可跨任务一键插入复用） */
  layerGroups: LayerGroupTemplate[];
  reloadLayerGroups: () => Promise<void>;
  saveLayerGroup: (tpl: LayerGroupTemplate) => Promise<LayerGroupTemplate>;
  deleteLayerGroup: (id: string) => Promise<void>;
  /** 全局自定义画面布局模板（跨所有工程共享） */
  customGridPresets: GridPreset[];
  reloadGridPresets: () => Promise<void>;
  /** 全局常用号码组库（跨所有工程共享，支持批量配发与多号轮配） */
  phoneGroups: PhoneGroupPreset[];
  reloadPhoneGroups: () => Promise<void>;
  savePhoneGroup: (group: PhoneGroupPreset) => Promise<PhoneGroupPreset>;
  deletePhoneGroup: (id: string) => Promise<void>;
  reorderPhoneGroups: (orderedIds: string[]) => Promise<void>;
  appendLayerGroupToRows: (rowIds: string[], tpl: LayerGroupTemplate) => number;
  /** 跨任务图层剪贴板（支持单个覆层或整组覆层在任意任务间原位复制粘贴） */
  layerClipboard: {
    layers: Layer[];
    label: string;
    sourceRowId: string | null;
  } | null;
  copyLayersToClipboard: (layers: Layer[], label?: string, sourceRowId?: string | null) => void;
  pasteClipboardLayersToRows: (rowIds: string[]) => { count: number; lastInsertedLayerId: string | null };
  clearLayerClipboard: () => void;
  /** 批量统一修改当前批次（或勾选行）中所有邀约卡（waCard）的出现/结束时间（自动跳过已锁定任务） */
  batchUpdateWaCardTiming: (options: {
    start: number;
    end: number | null;
    rowIds?: string[];
  }) => { updatedRows: number; updatedLayers: number; skippedLocked: number };
  /** 批量按标题语义智能配 Emoji（支持位置/密度/圣诞模式，自动跳过已锁定任务，支持撤销） */
  batchApplyTitleEmojis: (options: {
    position: TitleEmojiPosition;
    density: TitleEmojiDensity;
    christmasMode: boolean;
    rowIds?: string[];
  }) => { updatedRows: number; skippedLocked: number };
  /** 批量清除标题首尾已添加的 Emoji（自动跳过已锁定任务，支持撤销） */
  batchStripTitleEmojis: (rowIds?: string[]) => { updatedRows: number; skippedLocked: number };
  /** 导入模板文件（图层组模板 + 文字样式），全部作为新的「我的模板」 */
  importTemplates: (json: unknown) => Promise<{ presets: number; textStyles: number; skipped: number }>;

  // 素材探测
  probePaths: (paths: string[], force?: boolean) => Promise<void>;
  updateProbeInfo: (path: string, info: Partial<MediaInfo>) => void;

  // 水印 (VideoKit 架构移植)
  watermarks: WatermarkItem[];
  setWatermarks: (wms: WatermarkItem[]) => void;
  updateWatermark: (index: number, patch: Partial<WatermarkItem>) => void;
  addWatermark: (item?: Partial<WatermarkItem>) => void;
  removeWatermark: (index: number) => void;
  /** 切换是否将右侧水印（含动态溯源规则与识别前缀）全局同步到所有工程/配置文件 */
  setSyncWatermarksGlobally: (enabled: boolean) => Promise<void>;
  /** 按当前已启用的动态溯源识别前缀，精准清洗当前批次（或当前工程全部批次）已有封面标题首尾残留的溯源编号 */
  cleanCurrentTabTitlesByTracePrefixes: (options?: { allTabs?: boolean }) => number;

  // 模态输入弹窗 (替代 Electron 下失效的 window.prompt)
  promptModal: PromptModalState | null;
  showPrompt: (options: PromptOptions) => Promise<string | null>;
  closePrompt: () => void;

  // 画布锁定 (防误触拖拽图层)
  previewLocked: boolean;
  togglePreviewLock: () => void;

  // 历史撤销与重做
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/** 合并后端拉取的自定义预设与最新前端 BUILTIN_PRESETS，并对自定义预设图层执行旧版样式迁移 */
function mergeLoadedPresets(fetched: Preset[] | undefined | null): Preset[] {
  const customPresets = (fetched || [])
    .filter((p) => p && !isBuiltinPreset(p.id))
    .map((p) => ({
      ...p,
      layers: Array.isArray(p.layers) ? p.layers.map((l) => normalizeLegacyLayer(l)) : p.layers,
    }));
  return [...customPresets, ...BUILTIN_PRESETS];
}

/** 同步更新任务行内未锁定自定义标题覆层的默认文案，避免与 1 号主视频新提取的标题脱节 */
function syncCustomTitleLayersFromTitle(row: Row, nextTitle: string): void {
  if (!Array.isArray(row.customLayers)) return;
  for (const l of row.customLayers) {
    if (
      l &&
      l.type === 'textCard' &&
      !l.fixedText &&
      (l.slot === 'title' || l.id === 'layer-title' || /^layer-title/i.test(String(l.id || '')))
    ) {
      l.defaultText = nextTitle;
    }
  }
}

/** 更换主视频 (longVideo) 时按导入规则同步：重置时长 + 按开关/覆盖策略提取封面标题 + 仅同步非手工锁定的旧自动导出名 */
export function applyLongVideoReplacement(
  row: Row,
  nextLongVideo: string,
  importRule?: Partial<ImportTitleRule> | null
): void {
  const prevLong = row.longVideo || '';
  const prevTitle = (row.texts?.title || '').trim();
  const prevExport = (row.exportName || '').trim();
  const prevFromVideo = prevLong ? cleanTitleFromFilename(prevLong, importRule) : '';
  const exportWasAutoCopied = Boolean(
    prevExport &&
      (prevExport === prevTitle ||
        prevExport === sanitizeFilename(prevTitle) ||
        (prevFromVideo &&
          (prevExport === prevFromVideo || prevExport === sanitizeFilename(prevFromVideo))))
  );

  row.longVideo = nextLongVideo;
  row.duration = null;
  if (!nextLongVideo) return;
  if (!shouldApplyImportTitle(importRule, prevTitle)) return;

  const base = nextLongVideo.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '';
  const clean = cleanTitleFromFilename(nextLongVideo, importRule) || base;
  if (!clean) return;
  if (exportWasAutoCopied) {
    row.exportName = sanitizeFilename(clean);
  }
  row.texts = { ...row.texts, title: clean };
  syncCustomTitleLayersFromTitle(row, clean);
}

// 工程编辑历史：由文件末尾的 useStore.subscribe 自动记录所有 project 变化（见 history.ts / T002）
const editHistory = new EditHistory<Project>();
// >0 时不记录历史（撤销/重做/加载工程本身产生的变化）
let suppressHistory = 0;
// 加载工程时置为 true：订阅器据此清空历史而不是记录一步
let pendingHistoryReset = false;

let autoSaveTimer: any = null;
// 标记当前内存中的工程是否有尚未成功落盘到后端服务器的改动（断连/异常时防丢保护）
let hasUnsavedServerChanges = false;
let activeQueueUnsub: (() => void) | null = null;
let initInFlight: Promise<void> | null = null;

export const useStore = create<AppStore>()(
  immer((set, get) => ({
    project: createDefaultProject(),
    watermarks: structuredClone(DEFAULT_WATERMARKS),
    presets: BUILTIN_PRESETS,
    textStyles: [],
    layerGroups: [],
    customGridPresets: [],
    phoneGroups: [],
    layerClipboard: null,
    probeMap: {},
    probingPaths: {},
    activeTabId: 'tab-default',
    selectedRowIds: [],
    lastSelectedRowId: null,
    activeRowId: null,
    selectedLayerId: null,
    selectedLayerIds: [],
    previewTime: 0,
    queueState: null,
    settings: null,
    isSaving: false,
    lastSavedTime: null,
    dialogs: {
      settings: false,
      render: false,
      import: false,
      assign: false,
      presetEditor: false,
      columnSettings: false,
      cycleAssign: false,
      multiPaste: false,
      projectManager: false,
      batchTable: false,
      batchDrop: false,
      bulkCreate: false,
      autoMatch: false,
      presetGallery: false,
      mountChoice: false,
      multiPresetAssign: false,
      findReplace: false,
      relinkMedia: false,
    },
    findReplaceSnapshot: null,
    assignColumnKey: null,
    assignInitialFiles: [],
    isPreviewCollapsed: false,
    togglePreview: () => {
      set((state) => {
        state.isPreviewCollapsed = !state.isPreviewCollapsed;
      });
    },
    workspaceViewMode: 'single',
    setWorkspaceViewMode: (mode) => {
      set((state) => {
        state.workspaceViewMode = mode;
      });
    },
    toggleWorkspaceViewMode: () => {
      set((state) => {
        state.workspaceViewMode = state.workspaceViewMode === 'grid' ? 'single' : 'grid';
      });
    },
    isLeftSidebarCollapsed: false,
    toggleLeftSidebar: () => {
      set((state) => {
        state.isLeftSidebarCollapsed = !state.isLeftSidebarCollapsed;
      });
    },
    isActionPanelCollapsed: false,
    toggleActionPanel: () => {
      set((state) => {
        state.isActionPanelCollapsed = !state.isActionPanelCollapsed;
      });
    },
    multiPasteData: null,
    openMultiPaste: (rows: string[][]) => {
      set((state) => {
        state.multiPasteData = { rows };
        state.dialogs.multiPaste = true;
      });
    },
    dropFilesData: null,
    openDropDialog: (files: string[], kind = 'video') => {
      set((state) => {
        state.dropFilesData = { files, kind };
        state.dialogs.batchDrop = true;
      });
    },
    closeDropDialog: () => {
      set((state) => {
        state.dialogs.batchDrop = false;
        state.dropFilesData = null;
      });
    },
    mountChoiceData: null,
    openMountChoice: (data) => {
      set((state) => {
        state.mountChoiceData = data;
        state.dialogs.mountChoice = true;
      });
    },
    closeMountChoice: () => {
      set((state) => {
        state.dialogs.mountChoice = false;
        state.mountChoiceData = null;
      });
    },
    textEditorData: null,
    openTextEditor: (data) => {
      set((state) => {
        state.textEditorData = data;
      });
    },
    closeTextEditor: () => {
      set((state) => {
        state.textEditorData = null;
      });
    },

    // 模态输入弹窗
    promptModal: null,
    showPrompt: (options) => {
      return new Promise<string | null>((resolve) => {
        set((state) => {
          state.promptModal = {
            title: options.title,
            message: options.message,
            defaultValue: options.defaultValue || '',
            placeholder: options.placeholder || '',
            confirmText: options.confirmText,
            allowEmpty: options.allowEmpty,
            onConfirm: (val) => {
              resolve(val);
            },
            onCancel: () => {
              resolve(null);
            },
          };
        });
      });
    },
    closePrompt: () => {
      set((state) => {
        state.promptModal = null;
      });
    },

    // 任务硬锁定（持久化在当前任务行 row.locked 上：锁死后画布编辑、批量混排、图层批量、同类应用均不可改，直到手动解锁）
    previewLocked: false,
    togglePreviewLock: () => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId) || state.project.tabs[0];
        const row = tab?.rows.find((r) => r.id === state.activeRowId) || tab?.rows[0];
        if (row) {
          row.locked = !row.locked;
          state.previewLocked = Boolean(row.locked);
        } else {
          state.previewLocked = !state.previewLocked;
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    // 撤销 / 重做（历史由文件末尾的 subscribe 自动记录）
    canUndo: false,
    canRedo: false,
    undo: () => {
      const prev = editHistory.undo(get().project);
      if (!prev) return;
      restoreProjectFromHistory(prev);
    },
    redo: () => {
      const next = editHistory.redo(get().project);
      if (!next) return;
      restoreProjectFromHistory(next);
    },
    executeDropRoute: (mode) => {
      const { dropFilesData, activeTabId } = get();
      if (!dropFilesData || !dropFilesData.files.length) return;
      const files = [...dropFilesData.files];
      const isAudio = dropFilesData.kind === 'audio';

      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === activeTabId) || state.project.tabs[0];
        if (!tab) return;
        const importRule = loadImportTitleRule(state.settings);

        if (mode === 'applyall') {
          const file = files[0];
          tab.rows.forEach((r) => {
            if (isAudio) r.bgm = file;
            else applyLongVideoReplacement(r, file, importRule);
          });
        } else if (mode === 'append') {
          files.forEach((file) => {
            const baseName = file.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '任务';
            const autoTitle = importRule.enabled
              ? cleanTitleFromFilename(file, importRule) || baseName
              : '';
            const newRow = createEmptyRow(
              isAudio
                ? { bgm: file }
                : { longVideo: file, exportName: '', texts: autoTitle ? { title: autoTitle } : {} }
            );
            tab.rows.push(newRow);
          });
        } else if (mode === 'overwrite') {
          files.forEach((file, idx) => {
            const baseName = file.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '任务';
            const autoTitle = importRule.enabled
              ? cleanTitleFromFilename(file, importRule) || baseName
              : '';
            if (idx < tab.rows.length) {
              const r = tab.rows[idx];
              if (isAudio) {
                r.bgm = file;
              } else {
                applyLongVideoReplacement(r, file, importRule);
              }
            } else {
              const newRow = createEmptyRow(
                isAudio
                  ? { bgm: file }
                  : { longVideo: file, exportName: '', texts: autoTitle ? { title: autoTitle } : {} }
              );
              tab.rows.push(newRow);
            }
          });
        } else if (mode === 'fill') {
          let targetIdx = 0;
          files.forEach((file) => {
            const baseName = file.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '任务';
            const autoTitle = importRule.enabled
              ? cleanTitleFromFilename(file, importRule) || baseName
              : '';
            while (targetIdx < tab.rows.length) {
              const r = tab.rows[targetIdx];
              const isOccupied = isAudio ? !!r.bgm : !!r.longVideo;
              if (!isOccupied) break;
              targetIdx++;
            }
            if (targetIdx < tab.rows.length) {
              const r = tab.rows[targetIdx];
              if (isAudio) {
                r.bgm = file;
              } else {
                applyLongVideoReplacement(r, file, importRule);
              }
              targetIdx++;
            } else {
              const newRow = createEmptyRow(
                isAudio
                  ? { bgm: file }
                  : { longVideo: file, exportName: '', texts: autoTitle ? { title: autoTitle } : {} }
              );
              tab.rows.push(newRow);
              targetIdx++;
            }
          });
        } else if (mode === 'loop_pool') {
          tab.rows.forEach((r, idx) => {
            const file = files[idx % files.length];
            r.shortLoop = file;
          });
        } else if (mode === 'as_long') {
          tab.rows.forEach((r, idx) => {
            if (idx < files.length) {
              applyLongVideoReplacement(r, files[idx], importRule);
            }
          });
        } else if (mode === 'as_audio') {
          tab.rows.forEach((r, idx) => {
            if (idx < files.length) {
              r.bgm = files[idx];
            }
          });
        }

        if (tab.rows.length > 0 && !state.activeRowId) {
          state.activeRowId = tab.rows[0].id;
        }
        state.dialogs.batchDrop = false;
        state.dropFilesData = null;
      });

      get().probePaths(files);
      scheduleAutoSave(get().saveProjectNow);
    },

    init: async () => {
      if (initInFlight) return initInFlight;
      initInFlight = (async () => {
      try {
        const [settings, presetList, projectList, styleList, groupList, gridPresetList, phoneGroupList] = await Promise.all([
          api.fetchSettings(),
          api.fetchPresets(),
          api.fetchProjects(),
          api.fetchTextStyles().catch(() => [] as TextStyleTemplate[]),
          api.fetchLayerGroups().catch(() => [] as LayerGroupTemplate[]),
          api.fetchGridPresets().catch(() => [] as GridPreset[]),
          api.fetchPhoneGroups().catch(() => [] as PhoneGroupPreset[]),
        ]);

        set((state) => {
          state.settings = settings;
          if (presetList && presetList.length > 0) {
            state.presets = mergeLoadedPresets(presetList);
          }
          state.textStyles = styleList;
          state.layerGroups = groupList;
          state.customGridPresets = gridPresetList;
          state.phoneGroups = sortPhoneGroupsWithLocalFallback(phoneGroupList);
        });

        // 优先载入上次处于活跃状态的项目，或最新修改的项目
        const syncGlobalWm = settings?.syncWatermarksGlobally !== false;
        const globalWms =
          syncGlobalWm && Array.isArray(settings?.globalWatermarks)
            ? structuredClone(settings.globalWatermarks)
            : null;
        const globalTracePrefixes = globalWms ? collectActiveTracePrefixes(globalWms) : [];

        if (projectList && projectList.length > 0) {
          const lastActiveId = localStorage.getItem('split_studio_active_project_id');
          const targetMeta =
            (lastActiveId && projectList.find((p) => p.id === lastActiveId || p.name === lastActiveId)) ||
            projectList[0];
          const raw = await api.fetchProject(targetMeta.id);
          let fullProj = sanitizeAndMigrateProject(raw, {
            extraTracePrefixes: globalTracePrefixes,
          });
          // 若上次因后端重启或网络异常存在未成功落盘的本地编辑备份，仅当本地备份时间严格晚于服务端文件修改时间时才恢复，
          // 防止旧标签页缓存反向覆盖 MCP 或其他窗口更新后的新工程文件
          try {
            const unsavedFor = localStorage.getItem('split_studio_unsaved_backup_for');
            const unsavedTs = Number(localStorage.getItem('split_studio_unsaved_backup_ts') || '0');
            const serverMtime = targetMeta.updatedAt ? Date.parse(targetMeta.updatedAt) : 0;
            const localIsNewer = Number.isFinite(unsavedTs) && unsavedTs > 0 && (!Number.isFinite(serverMtime) || unsavedTs > serverMtime);
            if (unsavedFor && (unsavedFor === targetMeta.id || unsavedFor === fullProj.name)) {
              if (localIsNewer) {
                const cached = localStorage.getItem('split_studio_project_backup');
                if (cached) {
                  const recovered = sanitizeAndMigrateProject(JSON.parse(cached), {
                    extraTracePrefixes: globalTracePrefixes,
                  });
                  if (recovered && Array.isArray(recovered.tabs) && recovered.tabs.length > 0) {
                    fullProj = recovered;
                    await api.saveProject(fullProj.name || targetMeta.id, fullProj);
                  }
                }
              }
              localStorage.removeItem('split_studio_unsaved_backup_for');
              localStorage.removeItem('split_studio_unsaved_backup_ts');
            }
          } catch {}
          const wms = globalWms || fullProj.watermarks || structuredClone(DEFAULT_WATERMARKS);
          if (globalWms) {
            fullProj = { ...fullProj, watermarks: wms };
          } else if (syncGlobalWm && settings && settings.globalWatermarks === undefined) {
            // 首次升级全局水印同步时，以当前活跃工程水印作为全局初始值落盘
            api.saveSettings({ globalWatermarks: wms, syncWatermarksGlobally: true }).catch(() => {});
            set((state) => {
              if (state.settings) state.settings.globalWatermarks = cloneSafe(wms);
            });
          }
          localStorage.setItem('split_studio_active_project_id', fullProj.name || targetMeta.id);
          try {
            localStorage.setItem('split_studio_project_backup', JSON.stringify(fullProj));
            localStorage.setItem('reels_watermarks', JSON.stringify(wms));
          } catch {}
          set((state) => {
            const initTab =
              fullProj.tabs.find((t) => t.id === fullProj.activeTabId) || fullProj.tabs[0];
            state.project = fullProj;
            pendingHistoryReset = true; // 加载工程：清空撤销历史
            state.watermarks = wms;
            state.activeTabId = initTab?.id || 'tab-default';
            state.activeRowId = initTab?.rows[0]?.id || null;
          });
        } else {
          // 检查是否有本地缓存备份
          let defProj: Project | null = null;
          try {
            const cached = localStorage.getItem('split_studio_project_backup');
            if (cached) {
              defProj = sanitizeAndMigrateProject(JSON.parse(cached), {
                extraTracePrefixes: globalTracePrefixes,
              });
            }
          } catch {}
          if (!defProj) {
            defProj = createDefaultProject('默认工程', settings.outputDir);
          }
          const wms = globalWms || defProj.watermarks || structuredClone(DEFAULT_WATERMARKS);
          defProj = { ...defProj, watermarks: wms };
          await api.saveProject(defProj.name || 'default', defProj);
          localStorage.setItem('split_studio_active_project_id', defProj.name || 'default');
          try {
            localStorage.setItem('reels_watermarks', JSON.stringify(wms));
          } catch {}
          set((state) => {
            const initTab =
              defProj!.tabs.find((t) => t.id === defProj!.activeTabId) || defProj!.tabs[0];
            state.project = defProj!;
            pendingHistoryReset = true; // 加载工程：清空撤销历史
            state.watermarks = wms;
            state.activeTabId = initTab?.id || 'tab-default';
            state.activeRowId = initTab?.rows[0]?.id || null;
          });
        }

        // 订阅渲染队列 SSE（防止 React StrictMode / HMR 重复挂载产生多个连接）
        if (activeQueueUnsub) {
          activeQueueUnsub();
          activeQueueUnsub = null;
        }
        activeQueueUnsub = api.subscribeQueueEvents((queueState) => {
          set((state) => {
            state.queueState = queueState;
          });
        });

        // 对现有行媒体素材执行一次探查
        const currentTab = get().project.tabs.find((t) => t.id === get().activeTabId);
        if (currentTab) {
          const paths: string[] = [];
          for (const r of currentTab.rows) {
            if (r.longVideo) paths.push(r.longVideo);
            if (r.shortIntro) paths.push(r.shortIntro);
            if (r.shortOutro) paths.push(r.shortOutro);
            if (r.shortLoop) paths.push(r.shortLoop);
            if (Array.isArray(r.shortExtraClips)) {
              for (const c of r.shortExtraClips) {
                if (c?.path) paths.push(c.path);
              }
            }
            if (r.shortLoopRight) paths.push(r.shortLoopRight);
            if (r.shortLoop3) paths.push(r.shortLoop3);
            if (r.shortLoop4) paths.push(r.shortLoop4);
            if (r.shortLoop5) paths.push(r.shortLoop5);
            if (r.shortLoop6) paths.push(r.shortLoop6);
            if (r.shortLoop7) paths.push(r.shortLoop7);
            if (r.shortLoop8) paths.push(r.shortLoop8);
            if (r.shortLoop9) paths.push(r.shortLoop9);
            if (r.bgm) paths.push(r.bgm);
          }
          if (paths.length > 0) {
            get().probePaths(paths);
          }
        }
      } catch (err) {
        console.error('Store init failed:', err);
      } finally {
        initInFlight = null;
      }
      })();
      return initInFlight;
    },

    saveProjectNow: async () => {
      const { project } = get();
      const projName = project.name || 'default';
      set((state) => {
        state.isSaving = true;
      });
      try {
        // 大型多批次工程增量保存优化：若仅单个标签页发生变化（占日常编辑 99%），仅序列化并上传该单个标签页（~500KB vs 15MB+，提速 25 倍+）
        const curTabIdsKey = project.tabs.map((t) => t.id).join('|');
        let didIncremental = false;
        if (
          lastSavedProjSnapshot &&
          lastSavedProjSnapshot.name === projName &&
          lastSavedProjSnapshot.tabIdsKey === curTabIdsKey &&
          project.tabs.length > 3
        ) {
          const changedIndices: number[] = [];
          for (let i = 0; i < project.tabs.length; i++) {
            if (project.tabs[i] !== lastSavedProjSnapshot.tabRefs[i]) {
              changedIndices.push(i);
            }
          }
          if (changedIndices.length <= 1) {
            const targetIdx = changedIndices.length === 1 ? changedIndices[0] : Math.max(0, project.tabs.findIndex((t) => t.id === project.activeTabId));
            const targetTab = project.tabs[targetIdx];
            if (targetTab) {
              const incRes = await api.saveProjectActiveTab(projName, {
                tabId: targetTab.id,
                tab: targetTab,
                activeTabId: project.activeTabId,
                defaults: project.defaults,
                watermarks: project.watermarks,
                outputDir: project.outputDir,
                naming: project.naming,
              });
              if (incRes.ok) {
                didIncremental = true;
              }
            }
          }
        }

        if (!didIncremental) {
          // 单次序列化复用于本地缓存与网络请求，避免大型工程双倍 JSON.stringify 阻塞主线程
          const serialized = JSON.stringify(project);
          try {
            localStorage.setItem('split_studio_active_project_id', projName);
            // 超过 2MB 的大型工程跳过写入 localStorage（避免每次都在主线程白白触发 5MB QuotaExceeded 异常导致卡顿）
            if (serialized.length <= 2_000_000) {
              localStorage.setItem('split_studio_project_backup', serialized);
            }
          } catch {}
          await api.saveProject(projName, project, serialized);
        } else {
          try {
            localStorage.setItem('split_studio_active_project_id', projName);
          } catch {}
        }

        lastSavedProjSnapshot = {
          name: projName,
          tabIdsKey: curTabIdsKey,
          tabRefs: [...project.tabs],
        };
        hasUnsavedServerChanges = false;
        try {
          localStorage.removeItem('split_studio_unsaved_backup_for');
          localStorage.removeItem('split_studio_unsaved_backup_ts');
        } catch {}
        set((state) => {
          state.isSaving = false;
          state.lastSavedTime = new Date();
        });
      } catch (err) {
        hasUnsavedServerChanges = true;
        try {
          localStorage.setItem('split_studio_unsaved_backup_for', projName);
          localStorage.setItem('split_studio_unsaved_backup_ts', String(Date.now()));
        } catch {}
        console.error('Auto-save failed:', err);
        set((state) => {
          state.isSaving = false;
        });
      }
    },

    syncProjectFromServer: async (projectName: string) => {
      const currentName = get().project.name || 'default';
      if (currentName !== projectName) return;
      // 取消尚未执行的防抖保存，避免旧内存状态反写覆盖 MCP 刚落盘的改动
      if (autoSaveTimer) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
      }
      deferredSaveFn = null;
      try {
        const fresh = await api.fetchProject(projectName);
        if ((get().project.name || 'default') !== projectName) return;
        hasUnsavedServerChanges = false;
        lastSavedProjSnapshot = {
          name: fresh.name || projectName,
          tabIdsKey: (fresh.tabs || []).map((t) => t.id).join('|'),
          tabRefs: [...(fresh.tabs || [])],
        };
        set((state) => {
          state.project = fresh;
          const tabs = fresh.tabs || [];
          if (!tabs.some((t) => t.id === state.activeTabId)) {
            state.activeTabId = tabs[0]?.id || 'tab-default';
          }
          const activeTab = tabs.find((t) => t.id === state.activeTabId);
          const rowIds = new Set((activeTab?.rows || []).map((r) => r.id));
          if (!state.activeRowId || !rowIds.has(state.activeRowId)) {
            state.activeRowId = activeTab?.rows[0]?.id || null;
          }
          state.selectedRowIds = state.selectedRowIds.filter((id) => rowIds.has(id));
          if (fresh.watermarks) {
            state.watermarks = fresh.watermarks;
          }
          state.lastSavedTime = new Date();
        });
        try {
          localStorage.setItem('split_studio_active_project_id', projectName);
          localStorage.setItem('split_studio_project_backup', JSON.stringify(fresh));
          localStorage.removeItem('split_studio_unsaved_backup_for');
          localStorage.removeItem('split_studio_unsaved_backup_ts');
        } catch {}

        // 对新增的未探测视频路径补触发一次 ffprobe
        const probeMap = get().probeMap;
        const missingPaths = new Set<string>();
        for (const tab of fresh.tabs || []) {
          for (const row of tab.rows || []) {
            const videoFields = [
              row.longVideo,
              row.shortIntro,
              row.shortOutro,
              row.shortLoop,
              row.shortLoopRight,
              row.shortLoop3,
              row.shortLoop4,
              row.shortLoop5,
              row.shortLoop6,
              row.shortLoop7,
              row.shortLoop8,
              row.shortLoop9,
            ];
            for (const vp of videoFields) {
              if (vp && !probeMap[vp]) missingPaths.add(vp);
            }
          }
        }
        if (missingPaths.size > 0) {
          get().probePaths(Array.from(missingPaths));
        }
      } catch (err) {
        console.warn('[MCP sync] 拉取外部变更失败:', err);
      }
    },

    openDialog: (name, assignCol, initialFiles) => {
      set((state) => {
        state.dialogs[name] = true;
        if (assignCol) state.assignColumnKey = assignCol;
        if (initialFiles) state.assignInitialFiles = initialFiles;
      });
    },

    closeDialog: (name) => {
      set((state) => {
        state.dialogs[name] = false;
        if (name === 'assign') {
          state.assignColumnKey = null;
          state.assignInitialFiles = [];
        }
      });
    },

    applyFindReplaceToProject: (options) => {
      const state = get();
      const currentTab = state.project.tabs.find((t) => t.id === state.activeTabId) || state.project.tabs[0];
      if (!currentTab || currentTab.rows.length === 0) return { count: 0, affectedRows: 0 };

      // 保存快照用于一键秒撤销
      const snapshot = JSON.parse(JSON.stringify(currentTab.rows));

      const { updatedRows, count, affectedRows } = executeFindReplace(
        currentTab.rows,
        options,
        state.selectedRowIds,
        state.presets,
        state.project.defaults.presetId
      );

      if (count > 0) {
        set((draft) => {
          draft.findReplaceSnapshot = snapshot;
          const tab = draft.project.tabs.find((t) => t.id === draft.activeTabId) || draft.project.tabs[0];
          if (tab) {
            tab.rows = updatedRows;
          }
        });
        state.saveProjectNow();
      }

      return { count, affectedRows };
    },

    undoFindReplace: () => {
      const state = get();
      if (!state.findReplaceSnapshot) return false;
      const snapshot = state.findReplaceSnapshot;

      set((draft) => {
        const tab = draft.project.tabs.find((t) => t.id === draft.activeTabId) || draft.project.tabs[0];
        if (tab) {
          tab.rows = snapshot;
        }
        draft.findReplaceSnapshot = null;
      });

      state.saveProjectNow();
      return true;
    },

    setProject: (project) => {
      const curSettings = get().settings;
      const syncGlobal = curSettings?.syncWatermarksGlobally !== false;
      const globalWms =
        syncGlobal && Array.isArray(curSettings?.globalWatermarks)
          ? structuredClone(curSettings.globalWatermarks)
          : syncGlobal && Array.isArray(get().watermarks) && get().watermarks.length > 0
          ? structuredClone(get().watermarks)
          : null;
      const extraTracePrefixes = globalWms ? collectActiveTracePrefixes(globalWms) : [];
      const migrated = sanitizeAndMigrateProject(project, { extraTracePrefixes });
      const wms = globalWms || migrated.watermarks || structuredClone(DEFAULT_WATERMARKS);
      const clean = globalWms ? { ...migrated, watermarks: wms } : migrated;
      try {
        localStorage.setItem('split_studio_active_project_id', clean.name || 'default');
        localStorage.setItem('split_studio_project_backup', JSON.stringify(clean));
        localStorage.setItem('reels_watermarks', JSON.stringify(wms));
      } catch {}
      const activeTab = clean.tabs.find((t) => t.id === clean.activeTabId) || clean.tabs[0];
      set((state) => {
        state.project = clean;
        pendingHistoryReset = true; // 加载工程：清空撤销历史
        state.watermarks = wms;
        state.activeTabId = activeTab?.id || 'tab-default';
        state.activeRowId = activeTab?.rows[0]?.id || null;
      });
      if (globalWms) {
        scheduleAutoSave(get().saveProjectNow);
      }
      // 加载工程时，探测当前标签页的所有媒体
      if (activeTab) {
        const paths: string[] = [];
        for (const r of activeTab.rows) {
          if (r.longVideo) paths.push(r.longVideo);
          if (r.shortLoop) paths.push(r.shortLoop);
          if (r.shortLoopRight) paths.push(r.shortLoopRight);
          if (r.shortLoop3) paths.push(r.shortLoop3);
          if (r.shortLoop4) paths.push(r.shortLoop4);
          if (r.shortLoop5) paths.push(r.shortLoop5);
          if (r.shortLoop6) paths.push(r.shortLoop6);
          if (r.shortLoop7) paths.push(r.shortLoop7);
          if (r.shortLoop8) paths.push(r.shortLoop8);
          if (r.shortLoop9) paths.push(r.shortLoop9);
          if (r.shortIntro) paths.push(r.shortIntro);
          if (r.shortOutro) paths.push(r.shortOutro);
          if (r.bgm) paths.push(r.bgm);
        }
        if (paths.length > 0) {
          get().probePaths(paths);
        }
      }
      scheduleAutoSave(get().saveProjectNow);
    },

    setOutputDir: (outputDir: string) => {
      set((state) => {
        state.project.outputDir = outputDir;
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    updateProjectDefaults: (defaultsPatch) => {
      set((state) => {
        state.project.defaults = { ...state.project.defaults, ...defaultsPatch };
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    setActiveTab: (tabId) => {
      set((state) => {
        state.activeTabId = tabId;
        state.project.activeTabId = tabId;
        const tab = state.project.tabs.find((t) => t.id === tabId);
        state.activeRowId = tab?.rows[0]?.id || null;
        state.selectedRowIds = [];
        state.selectedLayerIds = [];
      });
      // 切换标签页时，自动探测新标签页中的所有媒体文件时长，避免时长回退至 10s
      const tab = get().project.tabs.find((t) => t.id === tabId);
      if (tab) {
        const paths: string[] = [];
        for (const r of tab.rows) {
          if (r.longVideo) paths.push(r.longVideo);
          if (r.shortLoop) paths.push(r.shortLoop);
          if (r.shortLoopRight) paths.push(r.shortLoopRight);
          if (r.shortLoop3) paths.push(r.shortLoop3);
          if (r.shortLoop4) paths.push(r.shortLoop4);
          if (r.shortLoop5) paths.push(r.shortLoop5);
          if (r.shortLoop6) paths.push(r.shortLoop6);
          if (r.shortLoop7) paths.push(r.shortLoop7);
          if (r.shortLoop8) paths.push(r.shortLoop8);
          if (r.shortLoop9) paths.push(r.shortLoop9);
          if (r.shortIntro) paths.push(r.shortIntro);
          if (r.shortOutro) paths.push(r.shortOutro);
          if (r.bgm) paths.push(r.bgm);
        }
        if (paths.length > 0) {
          get().probePaths(paths);
        }
      }
      scheduleAutoSave(get().saveProjectNow);
    },

    addTab: (name?: string, layout?: TabLayout, canvasRatio?: CanvasRatio) => {
      const newTabId = `tab-${nanoid(6)}`;
      const newTabName = name || `批次${get().project.tabs.length + 1}`;
      const activeTab = get().project.tabs.find((t) => t.id === get().activeTabId);
      const targetLayout = layout || activeTab?.layout || 'split2';
      const targetRatio = canvasRatio || activeTab?.canvasRatio || '9:16';
      set((state) => {
        state.project.tabs.push({
          id: newTabId,
          name: newTabName,
          layout: targetLayout,
          canvasRatio: targetRatio,
          rows: [createEmptyRow()],
        });
        state.activeTabId = newTabId;
        state.project.activeTabId = newTabId;
        state.activeRowId = state.project.tabs[state.project.tabs.length - 1].rows[0].id;
        state.selectedRowIds = [];
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    duplicateTab: (tabId?: string, customName?: string) => {
      const curState = get();
      const sourceIdx = curState.project.tabs.findIndex(
        (t) => t.id === (tabId || curState.activeTabId)
      );
      const effectiveIdx = sourceIdx >= 0 ? sourceIdx : 0;
      const sourceTab = curState.project.tabs[effectiveIdx];
      if (!sourceTab) return null;

      const cloned = cloneBatchTab(
        sourceTab,
        curState.project.tabs.map((t) => t.name),
        customName
      );

      set((state) => {
        state.project.tabs.splice(effectiveIdx + 1, 0, cloned);
        state.activeTabId = cloned.id;
        state.project.activeTabId = cloned.id;
        state.activeRowId = cloned.rows[0]?.id || null;
        state.selectedRowIds = [];
      });
      scheduleAutoSave(get().saveProjectNow);
      return cloned.id;
    },

    setTabLayout: (id, layout) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === id);
        if (tab) {
          tab.layout = layout;
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    setTabCanvasRatio: (id, canvasRatio) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === id);
        if (tab) {
          tab.canvasRatio = canvasRatio;
          if (canvasRatio === '1:1') {
            for (const r of tab.rows) {
              if (r.layout === 'duet' || tab.layout === 'duet') {
                r.duetWindowY = 0;
                r.duetWindowH = 1080;
              }
            }
          }
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    applyCanvasRatioToAllRows: (canvasRatio) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        tab.canvasRatio = canvasRatio;
        for (const r of tab.rows) {
          r.canvasRatio = null;
          r.canvasWidth = null;
          r.canvasHeight = null;
          if (canvasRatio === '1:1' && (r.layout === 'duet' || tab.layout === 'duet')) {
            r.duetWindowY = 0;
            r.duetWindowH = 1080;
          }
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    setTabGridLayout: (id, gridLayout) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === id);
        if (tab) {
          tab.layout = 'grid';
          tab.gridLayout = JSON.parse(JSON.stringify(gridLayout));
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    applyLayoutToAllRows: (layout, gridLayout, syncFramingFromRow) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        tab.layout = layout;
        if (gridLayout) {
          tab.gridLayout = JSON.parse(JSON.stringify(gridLayout));
        }
        for (const r of tab.rows) {
          r.layout = null; // 恢复跟随整表统一版式
          r.gridLayout = null; // 恢复跟随整表统一网格树
          if (syncFramingFromRow) {
            r.splitY = syncFramingFromRow.splitY;
            r.longPosition = syncFramingFromRow.longPosition;
            r.longFraming = { ...syncFramingFromRow.longFraming };
            r.shortFraming = { ...syncFramingFromRow.shortFraming };
            if (syncFramingFromRow.shortRightFraming) {
              r.shortRightFraming = { ...syncFramingFromRow.shortRightFraming };
            }
            if (syncFramingFromRow.short3Framing) {
              r.short3Framing = { ...syncFramingFromRow.short3Framing };
            }
            if (syncFramingFromRow.short4Framing) {
              r.short4Framing = { ...syncFramingFromRow.short4Framing };
            }
            if (syncFramingFromRow.short5Framing) {
              r.short5Framing = { ...syncFramingFromRow.short5Framing };
            }
            if (syncFramingFromRow.short6Framing) {
              r.short6Framing = { ...syncFramingFromRow.short6Framing };
            }
            if (syncFramingFromRow.short7Framing) {
              r.short7Framing = { ...syncFramingFromRow.short7Framing };
            }
            if (syncFramingFromRow.short8Framing) {
              r.short8Framing = { ...syncFramingFromRow.short8Framing };
            }
            if (syncFramingFromRow.short9Framing) {
              r.short9Framing = { ...syncFramingFromRow.short9Framing };
            }
          }
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    reloadGridPresets: async () => {
      try {
        const list = await api.fetchGridPresets();
        set((state) => {
          state.customGridPresets = list;
        });
      } catch (err) {
        console.error('Reload grid presets failed:', err);
      }
    },

    reloadPhoneGroups: async () => {
      try {
        const list = await api.fetchPhoneGroups();
        set((state) => {
          state.phoneGroups = sortPhoneGroupsWithLocalFallback(list);
        });
      } catch (err) {
        console.error('Reload phone groups failed:', err);
      }
    },

    savePhoneGroup: async (group) => {
      const saved = await api.savePhoneGroup(group.id, group);
      let nextOrderIds: string[] = [];
      set((state) => {
        const idx = state.phoneGroups.findIndex((g) => g.id === saved.id);
        if (idx >= 0) {
          const existing = state.phoneGroups[idx];
          state.phoneGroups[idx] = {
            ...saved,
            ...(saved.sortOrder === undefined && existing.sortOrder !== undefined
              ? { sortOrder: existing.sortOrder }
              : {}),
          };
        } else {
          state.phoneGroups = [saved, ...state.phoneGroups];
        }
        nextOrderIds = state.phoneGroups.map((g) => g.id);
      });
      writeLocalPhoneGroupOrder(nextOrderIds);
      return saved;
    },

    deletePhoneGroup: async (id) => {
      await api.deletePhoneGroup(id);
      let nextOrderIds: string[] = [];
      set((state) => {
        state.phoneGroups = state.phoneGroups.filter((g) => g.id !== id);
        nextOrderIds = state.phoneGroups.map((g) => g.id);
      });
      writeLocalPhoneGroupOrder(nextOrderIds);
    },

    reorderPhoneGroups: async (orderedIds) => {
      let finalIds: string[] = [];
      set((state) => {
        const map = new Map(state.phoneGroups.map((g) => [g.id, g]));
        const nextList: PhoneGroupPreset[] = [];
        orderedIds.forEach((id) => {
          const item = map.get(id);
          if (item) {
            nextList.push({ ...item, sortOrder: nextList.length });
            map.delete(id);
          }
        });
        for (const rest of map.values()) {
          nextList.push({ ...rest, sortOrder: nextList.length });
        }
        state.phoneGroups = nextList;
        finalIds = nextList.map((g) => g.id);
      });
      writeLocalPhoneGroupOrder(finalIds);
      try {
        await api.reorderPhoneGroups(finalIds);
      } catch {
        // 兼容旧版未重启后端的 404 情况：本地已持久化顺序
      }
    },

    saveCustomGridPreset: (name, tree, meta) => {
      const preset: GridPreset = {
        id: `grid-custom-${nanoid(6)}`,
        name: name.trim() || '自定义切割版式',
        tree: JSON.parse(JSON.stringify(tree)),
        isBuiltin: false,
        canvasRatio: meta?.canvasRatio ?? null,
        ...(meta?.windowEnabled !== undefined ? { windowEnabled: meta.windowEnabled } : {}),
        ...(meta?.windowEnabled
          ? {
              windowY: meta.windowY ?? null,
              windowH: meta.windowH ?? null,
              bgSource: meta.bgSource ?? 'main',
              ...(meta.bgSource === 'color' ? { bgColor: meta.bgColor || '#000000' } : {}),
            }
          : { windowY: null, windowH: null }),
      };
      set((state) => {
        state.customGridPresets = [
          ...state.customGridPresets.filter((p) => p.id !== preset.id),
          preset,
        ];
        if (!state.project.customGridPresets) {
          state.project.customGridPresets = [];
        }
        state.project.customGridPresets = [
          ...state.project.customGridPresets.filter((p) => p.id !== preset.id),
          preset,
        ];
      });
      void api.saveGridPreset(preset.id, preset).catch((err) => {
        console.error('Save global grid preset failed:', err);
      });
      scheduleAutoSave(get().saveProjectNow);
      return preset;
    },

    deleteCustomGridPreset: (id) => {
      set((state) => {
        state.customGridPresets = state.customGridPresets.filter((p) => p.id !== id);
        if (state.project.customGridPresets) {
          state.project.customGridPresets = state.project.customGridPresets.filter((p) => p.id !== id);
        }
      });
      void api.deleteGridPreset(id).catch((err) => {
        console.error('Delete global grid preset failed:', err);
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    renameCustomGridPreset: (id, name) => {
      const nextName = name.trim();
      if (!nextName) return;
      let updatedPreset: GridPreset | null = null;
      set((state) => {
        const gTarget = state.customGridPresets.find((p) => p.id === id);
        if (gTarget) {
          gTarget.name = nextName;
          updatedPreset = JSON.parse(JSON.stringify(gTarget));
        }
        const pTarget = state.project.customGridPresets?.find((p) => p.id === id);
        if (pTarget) {
          pTarget.name = nextName;
          if (!updatedPreset) updatedPreset = JSON.parse(JSON.stringify(pTarget));
        }
      });
      if (updatedPreset) {
        void api.saveGridPreset(id, updatedPreset).catch((err) => {
          console.error('Rename global grid preset failed:', err);
        });
      }
      scheduleAutoSave(get().saveProjectNow);
    },

    overwriteCustomGridPreset: (id, tree, meta) => {
      const clonedTree = JSON.parse(JSON.stringify(tree));
      let updatedPreset: GridPreset | null = null;
      const applyMeta = (target: GridPreset) => {
        target.tree = JSON.parse(JSON.stringify(clonedTree));
        if (meta) {
          if ('canvasRatio' in meta) target.canvasRatio = meta.canvasRatio ?? null;
          if (meta.windowEnabled !== undefined) {
            target.windowEnabled = meta.windowEnabled;
            if (meta.windowEnabled) {
              target.windowY = meta.windowY ?? null;
              target.windowH = meta.windowH ?? null;
              target.bgSource = meta.bgSource ?? 'main';
              target.bgColor = meta.bgSource === 'color' ? meta.bgColor || '#000000' : null;
            } else {
              target.windowY = null;
              target.windowH = null;
            }
          }
        }
      };
      set((state) => {
        const gTarget = state.customGridPresets.find((p) => p.id === id);
        if (gTarget) {
          applyMeta(gTarget);
          updatedPreset = JSON.parse(JSON.stringify(gTarget));
        }
        const pTarget = state.project.customGridPresets?.find((p) => p.id === id);
        if (pTarget) {
          applyMeta(pTarget);
          if (!updatedPreset) updatedPreset = JSON.parse(JSON.stringify(pTarget));
        }
      });
      if (updatedPreset) {
        void api.saveGridPreset(id, updatedPreset).catch((err) => {
          console.error('Overwrite global grid preset failed:', err);
        });
      }
      scheduleAutoSave(get().saveProjectNow);
    },

    updateCustomGridPresetMeta: (id, meta) => {
      let updatedPreset: GridPreset | null = null;
      const applyMeta = (target: GridPreset) => {
        if ('canvasRatio' in meta) target.canvasRatio = meta.canvasRatio ?? null;
        if (meta.windowEnabled !== undefined) {
          target.windowEnabled = meta.windowEnabled;
          if (meta.windowEnabled) {
            target.windowY = meta.windowY ?? null;
            target.windowH = meta.windowH ?? null;
            if ('bgSource' in meta) target.bgSource = meta.bgSource ?? 'main';
            if ('bgColor' in meta) target.bgColor = meta.bgColor ?? null;
          } else {
            target.windowY = null;
            target.windowH = null;
          }
        }
      };
      set((state) => {
        const gTarget = state.customGridPresets.find((p) => p.id === id);
        if (gTarget) {
          applyMeta(gTarget);
          updatedPreset = JSON.parse(JSON.stringify(gTarget));
        }
        const pTarget = state.project.customGridPresets?.find((p) => p.id === id);
        if (pTarget) {
          applyMeta(pTarget);
          if (!updatedPreset) updatedPreset = JSON.parse(JSON.stringify(pTarget));
        }
      });
      if (updatedPreset) {
        void api.saveGridPreset(id, updatedPreset).catch((err) => {
          console.error('Update global grid preset meta failed:', err);
        });
      }
      scheduleAutoSave(get().saveProjectNow);
    },

    distributeFolderToMultiShorts: (files, randomOrder = true) => {
      const cleanFiles = files.map((f) => f.trim()).filter(Boolean);
      if (cleanFiles.length === 0) return;

      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const firstDir = cleanFiles[0]?.replace(/[\\/][^\\/]+$/, '');
        tab.mediaPools = {
          ...(tab.mediaPools || {}),
          shortLoop: {
            folderPath: firstDir,
            files: Array.from(new Set(cleanFiles)),
          },
        };
        const targetIds = state.selectedRowIds.length > 1 ? new Set(state.selectedRowIds) : null;
        let cursor = 0;

        for (let rIdx = 0; rIdx < tab.rows.length; rIdx++) {
          const row = tab.rows[rIdx];
          if (targetIds && !targetIds.has(row.id)) continue;

          // 确保同一行的 5 个副视频格子拿到不同的反应人物素材
          const pool = randomOrder && cleanFiles.length >= 5 ? shuffleArray(cleanFiles) : cleanFiles;
          if (randomOrder && cleanFiles.length >= 5) {
            row.shortLoop = pool[0];
            row.shortLoopRight = pool[1];
            row.shortLoop3 = pool[2];
            row.shortLoop4 = pool[3];
            row.shortLoop5 = pool[4];
          } else {
            row.shortLoop = cleanFiles[cursor % cleanFiles.length];
            row.shortLoopRight = cleanFiles[(cursor + 1) % cleanFiles.length];
            row.shortLoop3 = cleanFiles[(cursor + 2) % cleanFiles.length];
            row.shortLoop4 = cleanFiles[(cursor + 3) % cleanFiles.length];
            row.shortLoop5 = cleanFiles[(cursor + 4) % cleanFiles.length];
            cursor += 5;
          }
        }
      });

      get().probePaths(cleanFiles);
      scheduleAutoSave(get().saveProjectNow);
    },

    renameTab: (id, name) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === id);
        if (tab) tab.name = name;
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    deleteTab: (id) => {
      editHistory.breakCoalescing();
      set((state) => {
        if (state.project.tabs.length <= 1) return;
        state.project.tabs = state.project.tabs.filter((t) => t.id !== id);
        if (state.activeTabId === id) {
          state.activeTabId = state.project.tabs[0].id;
          state.project.activeTabId = state.project.tabs[0].id;
          state.activeRowId = state.project.tabs[0].rows[0]?.id || null;
        }
      });
      editHistory.breakCoalescing();
      scheduleAutoSave(get().saveProjectNow);
    },

    clearTabs: () => {
      set((state) => {
        const defaultTab = {
          id: 'tab-default',
          name: '批次1',
          rows: [createEmptyRow()],
        };
        state.project.tabs = [defaultTab];
        state.activeTabId = defaultTab.id;
        state.project.activeTabId = defaultTab.id;
        state.activeRowId = defaultTab.rows[0].id;
        state.selectedRowIds = [];
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    updateNamingSettings: (patch) => {
      set((state) => {
        state.project.naming = {
          ...DEFAULT_NAMING,
          ...(state.project.naming || {}),
          ...patch,
        };
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    setColumnVisibility: (colKey, visible) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (tab) {
          tab.columnVisibility = {
            ...(tab.columnVisibility || {}),
            [colKey]: visible,
          };
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    batchSetColumnVisibility: (vis) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (tab) {
          tab.columnVisibility = {
            ...(tab.columnVisibility || {}),
            ...vis,
          };
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    reorderRow: (sourceIndex, targetIndex) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        if (
          sourceIndex < 0 ||
          sourceIndex >= tab.rows.length ||
          targetIndex < 0 ||
          targetIndex >= tab.rows.length ||
          sourceIndex === targetIndex
        ) {
          return;
        }
        const [moved] = tab.rows.splice(sourceIndex, 1);
        tab.rows.splice(targetIndex, 0, moved);
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    addRow: (inheritCurrent = true) => {
      get().addRows(1, { inheritCurrent, position: 'end' });
    },

    addRows: (count, options) => {
      const safeCount = Math.max(1, Math.min(500, Math.floor(Number(count) || 1)));
      const inheritCurrent = options?.inheritCurrent !== false;
      const position = options?.position === 'after' ? 'after' : 'end';
      const { activeRowId, activeTabId, project } = get();
      const currentTab = project.tabs.find((t) => t.id === activeTabId);
      const activeRow = currentTab?.rows.find((r) => r.id === activeRowId);

      const buildOverrides = (): Partial<Row> => {
        if (!inheritCurrent || !activeRow) return {};
        return {
          presetId: activeRow.presetId,
          longPosition: activeRow.longPosition,
          splitY: activeRow.splitY,
          splitFeather: activeRow.splitFeather,
          longFraming: { ...activeRow.longFraming },
          shortFraming: { ...activeRow.shortFraming },
          ...(activeRow.shortRightFraming ? { shortRightFraming: { ...activeRow.shortRightFraming } } : {}),
          ...(activeRow.short3Framing ? { short3Framing: { ...activeRow.short3Framing } } : {}),
          ...(activeRow.short4Framing ? { short4Framing: { ...activeRow.short4Framing } } : {}),
          ...(activeRow.short5Framing ? { short5Framing: { ...activeRow.short5Framing } } : {}),
          ...(activeRow.short6Framing ? { short6Framing: { ...activeRow.short6Framing } } : {}),
          ...(activeRow.short7Framing ? { short7Framing: { ...activeRow.short7Framing } } : {}),
          ...(activeRow.short8Framing ? { short8Framing: { ...activeRow.short8Framing } } : {}),
          ...(activeRow.short9Framing ? { short9Framing: { ...activeRow.short9Framing } } : {}),
          longVolume: activeRow.longVolume,
          shortVolume: activeRow.shortVolume,
          bgmVolume: activeRow.bgmVolume,
          layout: activeRow.layout,
          canvasRatio: activeRow.canvasRatio,
          gridLayout: activeRow.gridLayout ? JSON.parse(JSON.stringify(activeRow.gridLayout)) : null,
          ...(activeRow.gridPresetId !== undefined ? { gridPresetId: activeRow.gridPresetId } : {}),
          ...(activeRow.gridWindowY !== undefined ? { gridWindowY: activeRow.gridWindowY } : {}),
          ...(activeRow.gridWindowH !== undefined ? { gridWindowH: activeRow.gridWindowH } : {}),
          pipX: activeRow.pipX,
          pipY: activeRow.pipY,
          pipW: activeRow.pipW,
          pipH: activeRow.pipH,
          pipBorderWidth: activeRow.pipBorderWidth,
          pipBorderColor: activeRow.pipBorderColor,
          pipSwapVideos: activeRow.pipSwapVideos,
          introStage: activeRow.introStage,
          outroStage: activeRow.outroStage,
          stageFramingSync: activeRow.stageFramingSync,
          stageTransition: activeRow.stageTransition,
          stageTransDuration: activeRow.stageTransDuration,
        };
      };

      const newRows: Row[] = Array.from({ length: safeCount }, () => createEmptyRow(buildOverrides()));
      const newIds = newRows.map((r) => r.id);

      editHistory.breakCoalescing();
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        if (position === 'after' && state.activeRowId) {
          const activeIdx = tab.rows.findIndex((r) => r.id === state.activeRowId);
          if (activeIdx >= 0) {
            tab.rows.splice(activeIdx + 1, 0, ...newRows);
          } else {
            tab.rows.push(...newRows);
          }
        } else {
          tab.rows.push(...newRows);
        }
        state.activeRowId = newRows[0].id;
      });
      editHistory.breakCoalescing();
      scheduleAutoSave(get().saveProjectNow);
      return newIds;
    },

    deleteRows: (ids) => {
      if (!ids || ids.length === 0) return;
      const idSet = new Set(ids);
      editHistory.breakCoalescing();
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (tab) {
          const firstDeletedIdx = tab.rows.findIndex((r) => idSet.has(r.id));
          tab.rows = tab.rows.filter((r) => !idSet.has(r.id));
          if (tab.rows.length === 0) {
            tab.rows.push(createEmptyRow());
          }
          state.selectedRowIds = state.selectedRowIds.filter((id) => !idSet.has(id));
          if (state.activeRowId && idSet.has(state.activeRowId)) {
            const fallbackIdx =
              firstDeletedIdx >= 0 ? Math.min(firstDeletedIdx, tab.rows.length - 1) : 0;
            state.activeRowId = tab.rows[fallbackIdx].id;
          }
        }
      });
      editHistory.breakCoalescing();
      scheduleAutoSave(get().saveProjectNow);
    },

    duplicateRow: (id) => {
      editHistory.breakCoalescing();
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const idx = tab.rows.findIndex((r) => r.id === id);
        if (idx === -1) return;
        const cloned: Row = {
          ...JSON.parse(JSON.stringify(tab.rows[idx])),
          id: nanoid(),
        };
        tab.rows.splice(idx + 1, 0, cloned);
        state.activeRowId = cloned.id;
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    updateRow: (id, patch) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const row = tab.rows.find((r) => r.id === id);
        if (row) {
          // 硬锁定保护：已锁死任务拒绝一切修改（包括批量混排、图层批量、同类应用），仅允许显式传 locked: false 解锁
          if (row.locked && patch.locked !== false) return;
          const importRule = loadImportTitleRule(state.settings);
          // 当更换1号长视频母本素材且未显式指定 duration 时，自动重置 duration 为 null，并按导入识别规则决定是否刷新标题
          if (patch.longVideo !== undefined && patch.longVideo !== row.longVideo && patch.duration === undefined) {
            row.duration = null;
            if (patch.longVideo && (!patch.texts || patch.texts.title === undefined)) {
              if (shouldApplyImportTitle(importRule, row.texts?.title)) {
                const base = patch.longVideo.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '';
                const clean = cleanTitleFromFilename(patch.longVideo, importRule) || base;
                if (clean) {
                  const prevTitle = (row.texts?.title || '').trim();
                  const prevExport = (row.exportName || '').trim();
                  const prevFromVideo = row.longVideo ? cleanTitleFromFilename(row.longVideo, importRule) : '';
                  const exportWasAutoCopied = Boolean(
                    prevExport &&
                      (prevExport === prevTitle ||
                        prevExport === sanitizeFilename(prevTitle) ||
                        (prevFromVideo &&
                          (prevExport === prevFromVideo || prevExport === sanitizeFilename(prevFromVideo))))
                  );
                  if (patch.exportName === undefined && exportWasAutoCopied) {
                    row.exportName = sanitizeFilename(clean);
                  }
                  row.texts = { ...row.texts, title: clean };
                  if (patch.customLayers === undefined) {
                    syncCustomTitleLayersFromTitle(row, clean);
                  }
                }
              }
            }
          }
          // 当填入前置开场或后置收尾视频且未显式关闭开关时，自动开启对应单段开关；
          // 若旧行曾设 enableIntroOutro=false，则在单独开启某一段时解开总开关并保持另一段关闭
          const wantEnableIntro =
            patch.enableIntro === true || Boolean(patch.shortIntro && patch.enableIntro === undefined);
          const wantEnableOutro =
            patch.enableOutro === true || Boolean(patch.shortOutro && patch.enableOutro === undefined);
          if ((wantEnableIntro || wantEnableOutro) && row.enableIntroOutro === false && patch.enableIntroOutro !== false) {
            row.enableIntroOutro = null;
            row.enableIntro = false;
            row.enableOutro = false;
          }
          if (patch.shortIntro && patch.enableIntro === undefined) {
            row.enableIntro = true;
          }
          if (patch.shortOutro && patch.enableOutro === undefined) {
            row.enableOutro = true;
          }
          Object.assign(row, patch);
          if (patch.canvasRatio !== undefined) {
            row.canvasRatio = patch.canvasRatio;
            row.canvasWidth = null;
            row.canvasHeight = null;
          }
          const effectiveRatio = row.canvasRatio || tab.canvasRatio || '9:16';
          const effectiveLayout = row.layout || tab.layout || 'split2';
          if (effectiveRatio === '1:1' && effectiveLayout === 'duet') {
            if (patch.canvasRatio === '1:1' || patch.layout === 'duet') {
              row.duetWindowY = 0;
              row.duetWindowH = 1080;
            }
          }
          if ('customLayers' in patch && (patch.customLayers === undefined || patch.customLayers === null)) {
            delete (row as any).customLayers;
            if (!row.texts?.title?.trim() && row.longVideo && importRule.enabled) {
              row.texts = {
                ...row.texts,
                invite: row.texts?.invite ?? '',
                title: cleanTitleFromFilename(row.longVideo, importRule) || '',
              };
            }
          }
        }
      });

      // 如果更新了媒体路径，触发异步探测
      const extraClipPaths = Array.isArray(patch.shortExtraClips)
        ? patch.shortExtraClips.map((c) => c.path).filter(Boolean)
        : [];
      const mediaPaths = [
        patch.longVideo,
        patch.shortIntro,
        patch.shortOutro,
        patch.shortLoop,
        ...extraClipPaths,
        patch.shortLoopRight,
        patch.shortLoop3,
        patch.shortLoop4,
        patch.shortLoop5,
        patch.shortLoop6,
        patch.shortLoop7,
        patch.shortLoop8,
        patch.shortLoop9,
        patch.bgm,
      ].filter(Boolean) as string[];

      if (mediaPaths.length > 0) {
        get().probePaths(mediaPaths);
      }

      scheduleAutoSave(get().saveProjectNow);
    },

    applyPatchToTabRows: (patch) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        for (const row of tab.rows) {
          if (row.locked) continue;
          for (const [key, val] of Object.entries(patch)) {
            if (val === undefined) continue;
            (row as any)[key] = val !== null && typeof val === 'object' ? JSON.parse(JSON.stringify(val)) : val;
          }
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    batchApplyToSelected: (patch) => {
      const { selectedRowIds } = get();
      if (selectedRowIds.length === 0) return;

      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const importRule = loadImportTitleRule(state.settings);
        for (const row of tab.rows) {
          if (row.locked) continue;
          if (selectedRowIds.includes(row.id)) {
            for (const [key, val] of Object.entries(patch)) {
              if (key === 'customLayers') {
                if (val === undefined || val === null) {
                  delete (row as any).customLayers;
                  if (!row.texts?.title?.trim() && row.longVideo && importRule.enabled) {
                    row.texts = {
                      ...row.texts,
                      invite: row.texts?.invite ?? '',
                      title: cleanTitleFromFilename(row.longVideo, importRule) || '',
                    };
                  }
                } else {
                  row.customLayers = JSON.parse(JSON.stringify(val));
                }
              } else if (val === null) {
                (row as any)[key] = null;
                if (key === 'canvasRatio') {
                  row.canvasWidth = null;
                  row.canvasHeight = null;
                }
              } else if (val !== undefined) {
                if (
                  key === 'longFraming' ||
                  key === 'shortFraming' ||
                  key === 'introFraming' ||
                  key === 'outroFraming' ||
                  key === 'shortRightFraming' ||
                  key === 'short3Framing' ||
                  key === 'short4Framing' ||
                  key === 'short5Framing' ||
                  key === 'short6Framing' ||
                  key === 'short7Framing' ||
                  key === 'short8Framing' ||
                  key === 'short9Framing'
                ) {
                  (row as any)[key] = { ...(row as any)[key], ...(val as object) };
                } else {
                  if (key === 'longVideo') {
                    if (val) {
                      if (!patch.texts?.title) {
                        applyLongVideoReplacement(row, val as string, importRule);
                      } else {
                        row.longVideo = val as string;
                        row.duration = null;
                      }
                    } else {
                      row.longVideo = '';
                      row.duration = null;
                    }
                  } else {
                    (row as any)[key] =
                      val !== null && typeof val === 'object' ? JSON.parse(JSON.stringify(val)) : val;
                    if (key === 'canvasRatio') {
                      row.canvasWidth = null;
                      row.canvasHeight = null;
                    }
                  }
                  if (key === 'shortIntro' && val) {
                    if (patch.enableIntro === undefined) row.enableIntro = true;
                    row.enableIntroOutro = true;
                  }
                  if (key === 'shortOutro' && val) {
                    if (patch.enableOutro === undefined) row.enableOutro = true;
                    row.enableIntroOutro = true;
                  }
                }
              }
            }

            // 对播模式自动适配 1:1 方形满幅
            const effectiveRatio = row.canvasRatio || tab.canvasRatio || '9:16';
            const effectiveLayout = row.layout || tab.layout || 'split2';
            if (effectiveRatio === '1:1' && effectiveLayout === 'duet') {
              if (patch.canvasRatio === '1:1' || patch.layout === 'duet') {
                row.duetWindowY = 0;
                row.duetWindowH = 1080;
              }
            }
          }
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    replaceMediaAcrossProject: (oldPath: string, newPath: string, targetColKey?: string) => {
      const { probePaths } = get();
      const normOld = oldPath.trim();
      const normNew = newPath.trim();
      if (!normOld || !normNew || normOld === normNew) return 0;

      let count = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const targetCols = targetColKey ? [targetColKey] : MEDIA_COLUMNS;

        for (const row of tab.rows) {
          let rowUpdated = false;
          for (const col of targetCols) {
            if (String((row as any)[col] || '').trim() === normOld) {
              (row as any)[col] = normNew;
              rowUpdated = true;
              if (col === 'longVideo') {
                applyLongVideoReplacement(row, normNew, loadImportTitleRule(state.settings));
              }
              if (col === 'shortIntro' && normNew) {
                row.enableIntro = true;
                row.enableIntroOutro = true;
              } else if (col === 'shortOutro' && normNew) {
                row.enableOutro = true;
                row.enableIntroOutro = true;
              }
            }
          }
          if (rowUpdated) count++;
        }
      });

      if (count > 0) {
        probePaths([normNew], true);
        scheduleAutoSave(get().saveProjectNow);
      }
      return count;
    },

    applyColumnValues: (rawColKey, values, opts = {}) => {
      const colKey = rawColKey.startsWith('texts.') ? `text:${rawColKey.slice(6)}` : rawColKey;
      const result: AssignResult = { filled: 0, added: 0, ignored: 0 };
      const readCell = (row: Row): string =>
        colKey.startsWith('text:') ? row.texts[colKey.slice(5)] ?? '' : String((row as any)[colKey] ?? '');
      const writeCell = (row: Row, val: string) => {
        if (colKey.startsWith('text:')) {
          const slot = colKey.slice(5);
          row.texts[slot] = val;
        } else {
          (row as any)[colKey] = val;
          if (colKey === 'shortIntro' && val) {
            row.enableIntro = true;
            row.enableIntroOutro = true;
          } else if (colKey === 'shortOutro' && val) {
            row.enableOutro = true;
            row.enableIntroOutro = true;
          }
        }
      };

      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const importRule = loadImportTitleRule(state.settings);

        const plan = planColumnAssign({
          rows: tab.rows.map((r) => ({ id: r.id, current: readCell(r as Row) })),
          values,
          mode: opts.mode ?? 'overwrite',
          selectedIds: opts.ignoreSelection ? [] : state.selectedRowIds,
          startRowId: opts.startRowId ?? null,
          randomOrder: opts.randomOrder,
        });

        for (const u of plan.updates) {
          if (tab.rows[u.rowIndex]?.locked) continue;
          if (colKey === 'longVideo') {
            applyLongVideoReplacement(tab.rows[u.rowIndex] as Row, u.value, importRule);
          } else {
            writeCell(tab.rows[u.rowIndex] as Row, u.value);
          }
        }

        // 新行继承最后一行的模板/位置/取景/音量设置
        const last = tab.rows[tab.rows.length - 1] as Row | undefined;
        for (const v of plan.newRows) {
          const row = createEmptyRow(
            last
              ? {
                  presetId: last.presetId,
                  longPosition: last.longPosition,
                  longFraming: { ...last.longFraming },
                  shortFraming: { ...last.shortFraming },
                  longVolume: last.longVolume,
                  shortVolume: last.shortVolume,
                  bgmVolume: last.bgmVolume,
                }
              : undefined,
          );
          if (colKey === 'longVideo') {
            applyLongVideoReplacement(row, v, importRule);
          } else {
            writeCell(row, v);
          }
          tab.rows.push(row);
        }

        result.filled = plan.updates.length;
        result.added = plan.newRows.length;
        result.ignored = plan.ignored;

        // 当向媒体列批量导入多个素材文件时，自动记录到该标签页的素材池，便于后续「🎲 一键重新随机刷新/换一批」
        if (MEDIA_COLUMNS.includes(colKey)) {
          const uniqueIncoming = Array.from(new Set(values.map((v) => v?.trim()).filter(Boolean)));
          if (uniqueIncoming.length >= 2) {
            const existingPool = tab.mediaPools?.[colKey];
            const firstDir = uniqueIncoming[0].replace(/[\\/][^\\/]+$/, '');
            const allSameDir = uniqueIncoming.every((p) => p.replace(/[\\/][^\\/]+$/, '') === firstDir);
            tab.mediaPools = {
              ...(tab.mediaPools || {}),
              [colKey]: {
                folderPath: allSameDir ? firstDir : existingPool?.folderPath,
                files: uniqueIncoming,
              },
            };
          }
        }
      });

      // 自动探查可能的媒体列
      if (MEDIA_COLUMNS.includes(colKey)) {
        get().probePaths(values.filter(Boolean));
      }

      scheduleAutoSave(get().saveProjectNow);
      return result;
    },

    setColumnMediaPool: (colKey, files, folderPath) => {
      const uniqueFiles = Array.from(new Set(files.map((f) => f?.trim()).filter(Boolean)));
      if (uniqueFiles.length === 0) return;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        // 仅当调用方显式挂载了整个文件夹时才记录 folderPath；多选/拖拽独立文件绝不伪造整夹路径，防止后续刷新把同目录未选文件全部扫进来
        const explicitFolder = folderPath?.trim() || undefined;
        const folderName = explicitFolder
          ? explicitFolder.split(/[\\/]/).pop() || '副视频文件夹'
          : '选定文件';
        const folders: TabMountedFolder[] = explicitFolder
          ? [{ folderPath: explicitFolder, folderName, files: uniqueFiles, sourceType: 'folder' }]
          : groupLooseFilesByDir(uniqueFiles);
        tab.mediaPools = {
          ...(tab.mediaPools || {}),
          [colKey]: {
            folderPath: explicitFolder,
            files: uniqueFiles,
            folders,
          },
        };
        // 若设置的是副视频槽位，同时同步到当前标签页的 randomAssignConfig，确保在批量配片弹窗中立即可用
        if (colKey === 'shortLoop') {
          tab.randomAssignConfig = {
            ...(tab.randomAssignConfig || {}),
            subVideoFiles: uniqueFiles,
            enableSubVideo: true,
            mountedFolders: folders,
          };
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    setTabRandomAssignConfig: (patch, tabId) => {
      set((state) => {
        const targetId = tabId || state.activeTabId;
        const tab = state.project.tabs.find((t) => t.id === targetId);
        if (!tab) return;
        tab.randomAssignConfig = {
          ...(tab.randomAssignConfig || {}),
          ...patch,
        };
        if (!tab.mediaPools) tab.mediaPools = {};

        // 若更新了 mainVideoFiles 或 mainMountedFolders，同步写入 mediaPools.longVideo
        if (patch.mainVideoFiles !== undefined) {
          const mFiles = patch.mainVideoFiles;
          const mFolders = patch.mainMountedFolders ?? tab.randomAssignConfig?.mainMountedFolders;
          const mFolder = resolvePrimaryFolderPath(mFolders);
          if (mFiles.length > 0) {
            tab.mediaPools.longVideo = {
              folderPath: mFolder,
              files: mFiles,
              folders: mFolders,
            };
          } else {
            delete tab.mediaPools.longVideo;
          }
        }

        const effectiveSubPoolMode =
          patch.subPoolMode ?? tab.randomAssignConfig?.subPoolMode ?? 'unified';

        // 若更新了 subVideoFiles 或 mountedFolders，在统一模式下同步写入 mediaPools.shortLoop
        if (patch.subVideoFiles !== undefined && effectiveSubPoolMode === 'unified') {
          const files = patch.subVideoFiles;
          const uFolders = patch.mountedFolders ?? tab.randomAssignConfig?.mountedFolders;
          const firstFolder = resolvePrimaryFolderPath(uFolders);
          if (files.length > 0) {
            tab.mediaPools.shortLoop = {
              folderPath: firstFolder,
              files,
              folders: uFolders,
            };
          } else {
            delete tab.mediaPools.shortLoop;
          }
        }

        // 若更新了 slotFiles，同步写入 mediaPools 各副视频槽位（统一模式下绝不用旧 shortLoop 槽位反覆盖统一池）
        if (patch.slotFiles) {
          for (const k of ALL_SUB_SLOTS) {
            if (effectiveSubPoolMode === 'unified' && k === 'shortLoop' && patch.subVideoFiles !== undefined) {
              continue;
            }
            const sFiles = patch.slotFiles[k];
            const sFolders = patch.slotFolders?.[k] ?? tab.randomAssignConfig?.slotFolders?.[k];
            if (sFiles && sFiles.length > 0) {
              tab.mediaPools[k] = {
                folderPath: resolvePrimaryFolderPath(sFolders),
                files: sFiles,
                folders: sFolders,
              };
            } else if (sFiles && sFiles.length === 0) {
              delete tab.mediaPools[k];
            }
          }
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    clearTabSubVideoPools: (tabId) => {
      set((state) => {
        const targetId = tabId || state.activeTabId;
        const tab = state.project.tabs.find((t) => t.id === targetId);
        if (!tab) return;
        if (tab.mediaPools) {
          for (const k of ALL_SUB_SLOTS) {
            delete tab.mediaPools[k];
          }
        }
        if (tab.randomAssignConfig) {
          tab.randomAssignConfig.subVideoFiles = [];
          tab.randomAssignConfig.mountedFolders = [];
          tab.randomAssignConfig.mainVideoFiles = [];
          tab.randomAssignConfig.mainMountedFolders = [];
          tab.randomAssignConfig.slotFiles = undefined;
          tab.randomAssignConfig.slotFolders = undefined;
          tab.randomAssignConfig.enableSubVideo = false;
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    reshuffleColumnMedia: (colKey, targetRowIds, explicitPool) => {
      let updatedCount = 0;
      const touchedPaths: string[] = [];

      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab || tab.rows.length === 0) return;

        // 1. 构建候选素材池：优先使用传入的 explicitPool -> 标签页已记忆的 mediaPools -> 当前列已有的不重复文件
        const savedPool = tab.mediaPools?.[colKey]?.files || [];
        const currentColumnFiles = tab.rows
          .map((r) => String((r as any)[colKey] || '').trim())
          .filter(Boolean);
        const mergedPool = Array.from(
          new Set(
            explicitPool && explicitPool.length > 0
              ? explicitPool
              : savedPool.length > 0
              ? [...savedPool, ...currentColumnFiles]
              : currentColumnFiles
          )
        ).filter(Boolean);

        if (mergedPool.length === 0) return;

        // 同步写回最新的素材池
        const firstDir = mergedPool[0].replace(/[\\/][^\\/]+$/, '');
        tab.mediaPools = {
          ...(tab.mediaPools || {}),
          [colKey]: {
            folderPath: tab.mediaPools?.[colKey]?.folderPath || firstDir,
            files: mergedPool,
          },
        };

        // 2. 确定要刷新的目标行：显式传入 targetRowIds > 已勾选行 > 全表所有行
        const effectiveIds =
          targetRowIds && targetRowIds.length > 0
            ? targetRowIds
            : state.selectedRowIds.length > 0
            ? state.selectedRowIds
            : null;

        const targetRows = (effectiveIds
          ? tab.rows.filter((r) => effectiveIds.includes(r.id))
          : tab.rows
        ).filter((r) => !r.locked);

        if (targetRows.length === 0) return;

        // 3. 洗牌分配算法：打乱候选池，且当池内素材 >= 2 个时，强制避开每行原有的同一个视频，保证每次点击都一定换新！
        let deck = shuffleArray([...mergedPool]);
        let deckCursor = 0;

        for (const row of targetRows) {
          const prevVal = String((row as any)[colKey] || '').trim();
          if (mergedPool.length === 1) {
            (row as any)[colKey] = mergedPool[0];
            touchedPaths.push(mergedPool[0]);
            updatedCount++;
            continue;
          }

          if (deckCursor >= deck.length) {
            deck = shuffleArray([...mergedPool]);
            deckCursor = 0;
          }

          let chosen = deck[deckCursor++];
          // 如果抽到的刚好和当前行原来的视频一样，与牌堆下一张交换或从池中另选一张不同的
          if (chosen === prevVal) {
            const altIdx = deck.findIndex((p, idx) => idx >= deckCursor && p !== prevVal);
            if (altIdx !== -1) {
              const tmp = deck[altIdx];
              deck[altIdx] = chosen;
              chosen = tmp;
            } else {
              const diffPool = mergedPool.filter((p) => p !== prevVal);
              if (diffPool.length > 0) {
                chosen = diffPool[Math.floor(Math.random() * diffPool.length)];
              }
            }
          }

          (row as any)[colKey] = chosen;
          if (colKey === 'shortIntro' && chosen) {
            row.enableIntro = true;
            row.enableIntroOutro = true;
          } else if (colKey === 'shortOutro' && chosen) {
            row.enableOutro = true;
            row.enableIntroOutro = true;
          }
          touchedPaths.push(chosen);
          updatedCount++;
        }
      });

      if (touchedPaths.length > 0) {
        get().probePaths(Array.from(new Set(touchedPaths)));
        scheduleAutoSave(get().saveProjectNow);
      }

      return updatedCount;
    },

    quickShuffleSubVideos: async (options = {}) => {
      const { rowId, slotKey = null, allRows = false } = options;
      const exts = ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'];
      const curState = get();
      const curTab = curState.project.tabs.find((t) => t.id === curState.activeTabId) || curState.project.tabs[0];
      if (!curTab || curTab.rows.length === 0) return 0;

      const isMainSlot = slotKey === 'longVideo';
      const isExcludedPath = (p: string) => p.includes('/已排除/') || p.includes('\\已排除\\');

      // 1. 构建候选视频池（主视频与副视频分池处理，绝不混用）
      const collectPoolForSlot = (targetSlot?: SubVideoSlotKey | 'longVideo' | null): string[] => {
        if (targetSlot === 'longVideo') {
          const combined = new Set<string>();
          for (const f of curTab.mediaPools?.['longVideo']?.files || []) {
            if (f?.trim() && !isExcludedPath(f)) combined.add(f.trim());
          }
          for (const r of curTab.rows) {
            const v = String(r.longVideo || '').trim();
            if (v && !isExcludedPath(v)) combined.add(v);
          }
          const mainFiles = (curTab.randomAssignConfig as any)?.mainVideoFiles;
          if (Array.isArray(mainFiles)) {
            for (const f of mainFiles) {
              if (typeof f === 'string' && f.trim() && !isExcludedPath(f)) combined.add(f.trim());
            }
          }
          return Array.from(combined);
        }

        if (targetSlot && (curTab.mediaPools?.[targetSlot]?.files?.length || 0) >= 2) {
          return curTab.mediaPools![targetSlot].files.filter((f) => f && !isExcludedPath(f));
        }
        const combined = new Set<string>();
        for (const k of ALL_SUB_SLOTS) {
          for (const f of curTab.mediaPools?.[k]?.files || []) {
            if (f?.trim() && !isExcludedPath(f)) combined.add(f.trim());
          }
          for (const r of curTab.rows) {
            const v = String((r as any)[k] || '').trim();
            if (v && !isExcludedPath(v)) combined.add(v);
          }
        }
        if (curTab.randomAssignConfig?.subVideoFiles) {
          for (const f of curTab.randomAssignConfig.subVideoFiles) {
            if (f?.trim() && !isExcludedPath(f)) combined.add(f.trim());
          }
        }
        if (curTab.randomAssignConfig?.slotFiles) {
          for (const k of ALL_SUB_SLOTS) {
            for (const f of curTab.randomAssignConfig.slotFiles[k] || []) {
              if (f?.trim() && !isExcludedPath(f)) combined.add(f.trim());
            }
          }
        }
        return Array.from(combined);
      };

      let sharedPool = collectPoolForSlot(slotKey);

      // 若候选池不足 2 个，自动扫描对应视频所在的同级目录获取完整文件夹素材
      if (sharedPool.length < 2) {
        const targetRow = curTab.rows.find((r) => r.id === (rowId || curState.activeRowId));
        const samplePath = isMainSlot
          ? String(targetRow?.longVideo || '').trim() ||
            sharedPool[0] ||
            curTab.rows.map((r) => String(r.longVideo || '').trim()).find(Boolean) ||
            ''
          : sharedPool[0] ||
            curTab.rows
              .flatMap((r) => ALL_SUB_SLOTS.map((k) => String((r as any)[k] || '').trim()))
              .find(Boolean) ||
            '';
        if (samplePath) {
          const parentDir = samplePath.replace(/[\\/][^\\/]+$/, '');
          if (parentDir && parentDir !== samplePath) {
            try {
              const items = await api.listDirectory(parentDir, exts);
              const diskFiles = items.filter((i) => !i.isDir).map((i) => i.path);
              if (diskFiles.length >= 2) {
                sharedPool = diskFiles;
                get().setColumnMediaPool(slotKey || 'shortLoop', diskFiles, parentDir);
              }
            } catch {}
          }
        }
      }

      // 若整个批次还没有任何可用视频，弹出一次文件夹选择框挂载素材池
      if (sharedPool.length === 0) {
        const dir = await api.pickFolder();
        if (!dir) return 0;
        try {
          const items = await api.listDirectory(dir, exts);
          const diskFiles = items.filter((i) => !i.isDir).map((i) => i.path);
          if (diskFiles.length === 0) {
            alert('所选文件夹内未找到视频文件！');
            return 0;
          }
          sharedPool = diskFiles;
          get().setColumnMediaPool(slotKey || 'shortLoop', diskFiles, dir);
        } catch {
          return 0;
        }
      }

      const touchedPaths: string[] = [];
      let updatedCount = 0;

      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId) || state.project.tabs[0];
        if (!tab) return;

        // 确定目标行
        const targetRowId = rowId || state.activeRowId || tab.rows[0]?.id;
        const targetRows = (allRows
          ? state.selectedRowIds.length > 0
            ? tab.rows.filter((r) => state.selectedRowIds.includes(r.id))
            : tab.rows
          : tab.rows.filter((r) => r.id === targetRowId)
        ).filter((r) => !r.locked);

        for (const row of targetRows) {
          if (isMainSlot) {
            const prevVal = String(row.longVideo || '').trim();
            const mainPool =
              (tab.mediaPools?.['longVideo']?.files?.length || 0) >= 2
                ? tab.mediaPools!['longVideo'].files.filter((p) => p && !isExcludedPath(p))
                : sharedPool;
            let candidates = mainPool.filter((p) => p !== prevVal);
            if (candidates.length === 0) {
              candidates = mainPool;
            }
            if (candidates.length > 0) {
              const chosen = candidates[Math.floor(Math.random() * candidates.length)];
              applyLongVideoReplacement(row, chosen, loadImportTitleRule(state.settings));
              touchedPaths.push(chosen);
              updatedCount++;
            }
          } else if (slotKey) {
            // 仅更换指定单个副视频槽位（如只换副1）：同时避开原视频 + 本行其他格子正在使用的视频
            const prevVal = String((row as any)[slotKey] || '').trim();
            const otherUsed = new Set<string>(
              ALL_SUB_SLOTS.filter((k) => k !== slotKey)
                .map((k) => String((row as any)[k] || '').trim())
                .filter(Boolean)
            );
            const slotPool =
              (tab.mediaPools?.[slotKey]?.files?.length || 0) >= 2
                ? tab.mediaPools![slotKey].files
                : sharedPool;

            let candidates = slotPool.filter((p) => p !== prevVal && !otherUsed.has(p));
            if (candidates.length === 0) {
              candidates = slotPool.filter((p) => p !== prevVal);
            }
            if (candidates.length === 0) {
              candidates = slotPool;
            }
            if (candidates.length > 0) {
              const chosen = candidates[Math.floor(Math.random() * candidates.length)];
              (row as any)[slotKey] = chosen;
              touchedPaths.push(chosen);
              updatedCount++;
            }
          } else {
            // 更换该行所有需要的副视频槽位（保证同行各格互不重复，且尽量全部换新不与原先相同）
            const effLayout = row.layout || tab.layout || 'split2';
            const effGrid = row.gridLayout || tab.gridLayout || null;
            const neededSlots = getRequiredSubVideoSlots(effLayout, effGrid);
            const usedInThisRow = new Set<string>();

            for (const sKey of neededSlots) {
              const prevVal = String((row as any)[sKey] || '').trim();
              const slotPool =
                (tab.mediaPools?.[sKey]?.files?.length || 0) >= 2
                  ? tab.mediaPools![sKey].files
                  : sharedPool;

              let candidates = slotPool.filter((p) => p !== prevVal && !usedInThisRow.has(p));
              if (candidates.length === 0) {
                candidates = slotPool.filter((p) => !usedInThisRow.has(p));
              }
              if (candidates.length === 0) {
                candidates = slotPool.filter((p) => p !== prevVal);
              }
              if (candidates.length === 0) {
                candidates = slotPool;
              }
              if (candidates.length > 0) {
                const chosen = candidates[Math.floor(Math.random() * candidates.length)];
                (row as any)[sKey] = chosen;
                usedInThisRow.add(chosen);
                touchedPaths.push(chosen);
              }
            }
            updatedCount++;
          }
        }
      });

      if (touchedPaths.length > 0) {
        get().probePaths(Array.from(new Set(touchedPaths)));
        scheduleAutoSave(get().saveProjectNow);
      }
      return updatedCount;
    },

    excludeSubVideo: async (options) => {
      const curState = get();
      const curTab = curState.project.tabs.find((t) => t.id === curState.activeTabId) || curState.project.tabs[0];
      if (!curTab) return { ok: false, error: '未找到当前标签页' };

      const isMainSlot = options.slotKey === 'longVideo';
      const roleLabel = isMainSlot ? '主视频' : '副视频';
      const targetRowId = options.rowId || curState.activeRowId || curTab.rows[0]?.id;
      const targetRow = curTab.rows.find((r) => r.id === targetRowId);
      const targetPath = (
        options.filePath ||
        (targetRow ? String((targetRow as any)[options.slotKey] || '') : '')
      ).trim();

      if (!targetPath) {
        alert('当前格子未填充视频素材，无需排除');
        return { ok: false, error: '未指定要排除的文件' };
      }

      const fileName = targetPath.split(/[\\/]/).pop() || targetPath;

      if (options.confirmPrompt !== false) {
        const ok = window.confirm(
          `确定要排除${roleLabel}【${fileName}】吗？\n\n` +
          `• 物理移动：该文件将移动到所在文件夹下的【已排除】子目录\n` +
          `• 永久剔除：从当前素材库中移除，后续自动补充/随机分配绝不再抽中\n` +
          `• 自动换新：当前格子将立刻换入下一个可用${roleLabel}`
        );
        if (!ok) return { ok: false, error: '用户取消' };
      }

      // 主视频往往直接拖自文件夹而未提前挂载池，提前扫描同目录以便自动替补
      let scannedMainCandidates: string[] = [];
      if (isMainSlot) {
        const existingPool = (curTab.mediaPools?.['longVideo']?.files || []).filter(
          (p) => p && p.trim() !== targetPath && !p.includes('/已排除/') && !p.includes('\\已排除\\')
        );
        if (existingPool.length < 2) {
          const parentDir = targetPath.replace(/[\\/][^\\/]+$/, '');
          if (parentDir && parentDir !== targetPath) {
            try {
              const items = await api.listDirectory(parentDir, ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']);
              scannedMainCandidates = items
                .filter((i) => !i.isDir)
                .map((i) => i.path)
                .filter((p) => p && p.trim() !== targetPath && !p.includes('/已排除/') && !p.includes('\\已排除\\'));
            } catch {}
          }
        }
      }

      let res: api.ExcludeFileResult;
      try {
        res = await api.excludeFile(targetPath, '已排除');
      } catch (err) {
        const msg = (err as Error).message;
        alert(`排除失败：${msg}`);
        return { ok: false, error: msg };
      }

      let replacedWith = '';
      const touchedPaths: string[] = [];

      set((state) => {
        // 1. 清理所有标签页 mediaPools 与 randomAssignConfig 中的 targetPath
        for (const t of state.project.tabs) {
          if (t.mediaPools) {
            for (const poolKey of Object.keys(t.mediaPools)) {
              if (t.mediaPools[poolKey]?.files) {
                t.mediaPools[poolKey].files = t.mediaPools[poolKey].files.filter(
                  (f) => f && f.trim() !== targetPath
                );
              }
            }
          }
          if (t.randomAssignConfig?.subVideoFiles) {
            t.randomAssignConfig.subVideoFiles = t.randomAssignConfig.subVideoFiles.filter(
              (f) => f && f.trim() !== targetPath
            );
          }
          const mainFiles = (t.randomAssignConfig as any)?.mainVideoFiles;
          if (Array.isArray(mainFiles)) {
            (t.randomAssignConfig as any).mainVideoFiles = mainFiles.filter(
              (f: string) => f && f.trim() !== targetPath
            );
          }
          if (t.randomAssignConfig?.mountedFolders) {
            for (const mf of t.randomAssignConfig.mountedFolders) {
              if (mf.files) {
                mf.files = mf.files.filter((f) => f && f.trim() !== targetPath);
              }
            }
          }
          if (t.randomAssignConfig?.slotFiles) {
            for (const k of Object.keys(t.randomAssignConfig.slotFiles)) {
              if (t.randomAssignConfig.slotFiles[k]) {
                t.randomAssignConfig.slotFiles[k] = t.randomAssignConfig.slotFiles[k].filter(
                  (f) => f && f.trim() !== targetPath
                );
              }
            }
          }
        }

        const activeTab = state.project.tabs.find((t) => t.id === state.activeTabId) || state.project.tabs[0];
        if (!activeTab) return;

        // 2. 为目标行挑选替补素材
        const row = activeTab.rows.find((r) => r.id === targetRowId);
        if (row) {
          if (isMainSlot) {
            const poolFromTab = activeTab.mediaPools?.['longVideo']?.files || [];
            const otherRowLongs = activeTab.rows.map((r) => r.longVideo).filter(Boolean);
            const candidatePool = Array.from(
              new Set([...poolFromTab, ...scannedMainCandidates, ...otherRowLongs])
            ).filter(
              (p) => p && p.trim() !== targetPath && !p.includes('/已排除/') && !p.includes('\\已排除\\')
            );
            const usedSubs = new Set<string>(
              ALL_SUB_SLOTS.map((k) => String((row as any)[k] || '').trim()).filter(Boolean)
            );
            let candidates = candidatePool.filter((p) => !usedSubs.has(p));
            if (candidates.length === 0) candidates = candidatePool;

            if (candidates.length > 0) {
              const chosen = candidates[Math.floor(Math.random() * candidates.length)];
              applyLongVideoReplacement(row, chosen, loadImportTitleRule(state.settings));
              replacedWith = chosen;
              touchedPaths.push(chosen);
            } else {
              applyLongVideoReplacement(row, '', loadImportTitleRule(state.settings));
            }
          } else {
            const slotPool = (activeTab.mediaPools?.[options.slotKey]?.files || []).filter(
              (p) => p && p.trim() !== targetPath
            );
            const otherPools: string[] = [];
            for (const k of ALL_SUB_SLOTS) {
              for (const f of activeTab.mediaPools?.[k]?.files || []) {
                if (f && f.trim() !== targetPath) otherPools.push(f.trim());
              }
            }
            if (activeTab.randomAssignConfig?.subVideoFiles) {
              for (const f of activeTab.randomAssignConfig.subVideoFiles) {
                if (f && f.trim() !== targetPath) otherPools.push(f.trim());
              }
            }
            const candidatePool = Array.from(new Set(slotPool.length > 0 ? slotPool : otherPools)).filter(
              (p) => p !== targetPath && !p.includes('/已排除/') && !p.includes('\\已排除\\')
            );

            const usedInRow = new Set<string>(
              ALL_SUB_SLOTS.filter((k) => k !== options.slotKey)
                .map((k) => String((row as any)[k] || '').trim())
                .filter(Boolean)
            );

            let candidates = candidatePool.filter((p) => !usedInRow.has(p));
            if (candidates.length === 0) candidates = candidatePool;

            if (candidates.length > 0) {
              const chosen = candidates[Math.floor(Math.random() * candidates.length)];
              (row as any)[options.slotKey] = chosen;
              replacedWith = chosen;
              touchedPaths.push(chosen);
            } else {
              (row as any)[options.slotKey] = '';
            }
          }
        }

        // 3. 检查当前 tab 其他行中是否也刚好引用了刚被移走的 targetPath
        for (const r of activeTab.rows) {
          if (r.id === targetRowId) continue;
          if (isMainSlot) {
            if (String(r.longVideo || '').trim() === targetPath) {
              r.longVideo = '';
            }
          } else {
            for (const k of ALL_SUB_SLOTS) {
              if (String((r as any)[k] || '').trim() === targetPath) {
                (r as any)[k] = '';
              }
            }
          }
        }
      });

      if (touchedPaths.length > 0) {
        get().probePaths(Array.from(new Set(touchedPaths)));
      }
      scheduleAutoSave(get().saveProjectNow);

      return {
        ok: true,
        fileName: res.fileName,
        replacedWith,
      };
    },

    batchReplaceOverlayMedia: async ({ templateLayer, newFiles, scope = 'all' }) => {
      const cleanFiles = newFiles.map((f) => f.trim()).filter(Boolean);
      if (cleanFiles.length === 0) return 0;

      const probedDims: Record<string, { width?: number; height?: number }> = {};
      const curProbe = get().probeMap;
      for (const f of cleanFiles) {
        if (curProbe[f]?.width && curProbe[f]?.height) {
          probedDims[f] = { width: curProbe[f].width, height: curProbe[f].height };
        }
      }

      const missingProbe = cleanFiles.filter((f) => !probedDims[f]);
      let freshProbed: Record<string, MediaInfo> = {};
      if (missingProbe.length > 0) {
        try {
          freshProbed = await api.probeMediaPaths(missingProbe);
          for (const [p, info] of Object.entries(freshProbed)) {
            if (info && info.width > 0 && info.height > 0) {
              probedDims[p] = { width: info.width, height: info.height };
            }
          }
        } catch {
          // 离线或测试环境下回退为保持原框尺寸
        }
      }

      let updatedCount = 0;
      set((state) => {
        if (Object.keys(freshProbed).length > 0) {
          Object.assign(state.probeMap, freshProbed);
        }
        const tab =
          state.project.tabs.find((t) => t.id === state.activeTabId) || state.project.tabs[0];
        if (!tab) return;
        const unlockedIdSet = new Set(tab.rows.filter((r) => !r.locked).map((r) => r.id));
        const targetRowIds =
          scope === 'selected' && state.selectedRowIds.length > 0
            ? new Set(state.selectedRowIds.filter((id) => unlockedIdSet.has(id)))
            : unlockedIdSet;

        const res = batchReplaceOverlayMediaInRows({
          rows: tab.rows,
          presets: state.presets,
          defaultPresetId: state.project.defaults.presetId,
          templateLayer,
          newFiles: cleanFiles,
          targetRowIds,
          probedDims,
        });
        updatedCount = res.updatedCount;
      });

      if (updatedCount > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return updatedCount;
    },

    clearColumn: (colKey) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const onlySelected = state.selectedRowIds.length > 0;
        for (const row of tab.rows) {
          if (row.locked) continue;
          if (onlySelected && !state.selectedRowIds.includes(row.id)) continue;
          if (colKey.startsWith('text:')) row.texts[colKey.slice(5)] = '';
          else (row as any)[colKey] = '';
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    reextractTitlesFromLongVideo: (rowIds) => {
      let count = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const importRule = loadImportTitleRule(state.settings);
        const targetIds =
          rowIds && rowIds.length > 0
            ? rowIds
            : state.selectedRowIds.length > 0
            ? state.selectedRowIds
            : null;

        for (const row of tab.rows) {
          if (targetIds && !targetIds.includes(row.id)) continue;
          if (row.longVideo) {
            const base = row.longVideo.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '';
            const clean = cleanTitleFromFilename(row.longVideo, importRule) || base;
            if (clean) {
              const prevTitle = (row.texts?.title || '').trim();
              const prevExport = (row.exportName || '').trim();
              const exportWasAutoCopied = Boolean(
                prevExport && (prevExport === prevTitle || prevExport === sanitizeFilename(prevTitle))
              );
              row.texts = { ...row.texts, title: clean };
              if (exportWasAutoCopied) {
                row.exportName = sanitizeFilename(clean);
              }
              syncCustomTitleLayersFromTitle(row, clean);
              count++;
            }
          }
        }
      });
      if (count > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return count;
    },

    fillExportNamesFromRule: (rowIds) => {
      let count = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const config = loadExportNamingConfig(state.settings);
        const importRule = loadImportTitleRule(state.settings);
        const previewBases = computeExportPreviewBaseNames(
          tab.rows as Row[],
          state.project,
          state.presets,
          tab,
          config,
          importRule
        );
        const targetIds =
          rowIds && rowIds.length > 0
            ? rowIds
            : state.selectedRowIds.length > 0
            ? state.selectedRowIds
            : null;
        tab.rows.forEach((row, idx) => {
          if (targetIds && !targetIds.includes(row.id)) return;
          const nextName = previewBases[idx] || '';
          if (nextName) {
            row.exportName = nextName;
            count++;
          }
        });
      });
      if (count > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return count;
    },

    batchSmartPunctuateTitles: (rowIds) => {
      let count = 0;
      const tracePrefixes = collectActiveTracePrefixes(get().watermarks);
      const traceRule = tracePrefixes.length > 0 ? { tracePrefixes } : undefined;
      const formatTitle = (raw: string) =>
        hasRawFilenameArtifacts(raw, tracePrefixes)
          ? cleanTitleFromFilename(raw, traceRule) || raw
          : ensureQuestionPunctuation(raw);

      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const targetIds =
          rowIds && rowIds.length > 0
            ? rowIds
            : state.selectedRowIds.length > 0
            ? state.selectedRowIds
            : null;

        for (const row of tab.rows) {
          if (targetIds && !targetIds.includes(row.id)) continue;
          const rawTitle = (row.texts?.title || '').trim();
          const fromVideo = row.longVideo ? cleanTitleFromFilename(row.longVideo, traceRule) : '';
          const baseTitle = rawTitle || fromVideo;
          const nextTitle = baseTitle ? formatTitle(baseTitle) : '';

          let rowChanged = false;
          if (nextTitle && nextTitle !== (row.texts?.title ?? '')) {
            const prevExport = (row.exportName || '').trim();
            const isDerivedExport =
              !prevExport ||
              prevExport === rawTitle ||
              prevExport === sanitizeFilename(rawTitle) ||
              (fromVideo &&
                (prevExport === fromVideo || prevExport === sanitizeFilename(fromVideo)));
            row.texts = { ...row.texts, title: nextTitle };
            if (isDerivedExport) {
              row.exportName = sanitizeFilename(nextTitle);
            }
            rowChanged = true;
          }

          if (Array.isArray(row.customLayers)) {
            for (const l of row.customLayers) {
              if (
                l &&
                l.type === 'textCard' &&
                !l.fixedText &&
                (l.slot === 'title' ||
                  l.id === 'layer-title' ||
                  /^layer-title/i.test(String(l.id || ''))) &&
                typeof l.defaultText === 'string' &&
                l.defaultText.trim()
              ) {
                const nextLayerText = formatTitle(l.defaultText);
                if (nextLayerText && nextLayerText !== l.defaultText) {
                  l.defaultText = nextLayerText;
                  rowChanged = true;
                }
              }
            }
          }

          if (rowChanged) count++;
        }
      });
      if (count > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return count;
    },

    toggleRowSelection: (id, isShift = false, isCtrl = false, isCheckbox = false) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;

        const curIdx = tab.rows.findIndex((r) => r.id === id);
        if (curIdx === -1) return;

        // Shift 连续范围选中（支持复选框与行点击，保留已有勾选）
        const anchorId = state.lastSelectedRowId || state.activeRowId;
        if (isShift && anchorId) {
          const fromIdx = tab.rows.findIndex((r) => r.id === anchorId);
          if (fromIdx !== -1) {
            const start = Math.min(fromIdx, curIdx);
            const end = Math.max(fromIdx, curIdx);
            const idsInRange = tab.rows.slice(start, end + 1).map((r) => r.id);
            state.selectedRowIds = Array.from(new Set([...state.selectedRowIds, ...idsInRange]));
            if (!isCheckbox || !state.activeRowId) {
              state.activeRowId = id;
            }
            state.lastSelectedRowId = id;
            return;
          }
        }

        if (isCheckbox) {
          // 点击复选框本身：仅切换该行勾选状态，不影响其他行已有勾选，也不强制跳走当前预览任务
          if (state.selectedRowIds.includes(id)) {
            state.selectedRowIds = state.selectedRowIds.filter((x) => x !== id);
          } else {
            state.selectedRowIds.push(id);
          }
          if (!state.activeRowId) {
            state.activeRowId = id;
          }
          state.lastSelectedRowId = id;
          return;
        }

        if (isCtrl) {
          // Ctrl/Cmd + 点击行：快捷切换该行勾选状态，不影响其他行已有勾选
          if (state.selectedRowIds.includes(id)) {
            state.selectedRowIds = state.selectedRowIds.filter((x) => x !== id);
          } else {
            state.selectedRowIds.push(id);
          }
          state.activeRowId = id;
          state.lastSelectedRowId = id;
          return;
        }

        // 普通单击行主体：仅切换当前预览/编辑焦点，不清空或覆盖复选框已勾选状态
        state.activeRowId = id;
        state.lastSelectedRowId = id;
      });
    },

    selectAllRows: (select) => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (tab && select) {
          state.selectedRowIds = tab.rows.map((r) => r.id);
          if (tab.rows[0]) state.lastSelectedRowId = tab.rows[0].id;
        } else {
          state.selectedRowIds = [];
        }
      });
    },

    setSelectedRows: (ids) => {
      set((state) => {
        state.selectedRowIds = ids;
        if (ids.length > 0) {
          if (!state.activeRowId) {
            state.activeRowId = ids[0];
          }
          state.lastSelectedRowId = ids[0];
        }
      });
    },

    selectRowsByLayout: (layout, mode = 'replace') => {
      let matchedCount = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab || !tab.rows.length) return;
        const matchedIds = tab.rows
          .filter((r) => (r.layout || tab.layout || 'split2') === layout)
          .map((r) => r.id);

        matchedCount = matchedIds.length;
        if (matchedIds.length === 0) return;

        if (mode === 'add') {
          state.selectedRowIds = Array.from(new Set([...state.selectedRowIds, ...matchedIds]));
        } else if (mode === 'toggle') {
          const currentSet = new Set(state.selectedRowIds);
          const allSelected = matchedIds.every((id) => currentSet.has(id));
          if (allSelected) {
            state.selectedRowIds = state.selectedRowIds.filter((id) => !matchedIds.includes(id));
          } else {
            state.selectedRowIds = Array.from(new Set([...state.selectedRowIds, ...matchedIds]));
          }
        } else {
          // replace
          state.selectedRowIds = matchedIds;
        }

        if (state.selectedRowIds.length > 0 && !state.selectedRowIds.includes(state.activeRowId || '')) {
          state.activeRowId = state.selectedRowIds[0];
          state.lastSelectedRowId = state.selectedRowIds[0];
        }
      });
      return matchedCount;
    },

    selectRowsByRatio: (ratio, mode = 'replace') => {
      let matchedCount = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab || !tab.rows.length) return;
        const matchedIds = tab.rows
          .filter((r) => (r.canvasRatio || tab.canvasRatio || '9:16') === ratio)
          .map((r) => r.id);

        matchedCount = matchedIds.length;
        if (matchedIds.length === 0) return;

        if (mode === 'add') {
          state.selectedRowIds = Array.from(new Set([...state.selectedRowIds, ...matchedIds]));
        } else if (mode === 'toggle') {
          const currentSet = new Set(state.selectedRowIds);
          const allSelected = matchedIds.every((id) => currentSet.has(id));
          if (allSelected) {
            state.selectedRowIds = state.selectedRowIds.filter((id) => !matchedIds.includes(id));
          } else {
            state.selectedRowIds = Array.from(new Set([...state.selectedRowIds, ...matchedIds]));
          }
        } else {
          // replace
          state.selectedRowIds = matchedIds;
        }

        if (state.selectedRowIds.length > 0 && !state.selectedRowIds.includes(state.activeRowId || '')) {
          state.activeRowId = state.selectedRowIds[0];
          state.lastSelectedRowId = state.selectedRowIds[0];
        }
      });
      return matchedCount;
    },

    selectRowsByMainVideo: (longVideoPath, mode = 'replace') => {
      let matchedCount = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab || !tab.rows.length) return;
        const matchedIds = findRowIdsByMainVideo(tab.rows, longVideoPath);
        matchedCount = matchedIds.length;
        if (matchedIds.length === 0) return;

        if (mode === 'add') {
          state.selectedRowIds = Array.from(new Set([...state.selectedRowIds, ...matchedIds]));
        } else if (mode === 'toggle') {
          const currentSet = new Set(state.selectedRowIds);
          const allSelected = matchedIds.every((id) => currentSet.has(id));
          if (allSelected) {
            state.selectedRowIds = state.selectedRowIds.filter((id) => !matchedIds.includes(id));
          } else {
            state.selectedRowIds = Array.from(new Set([...state.selectedRowIds, ...matchedIds]));
          }
        } else {
          state.selectedRowIds = matchedIds;
        }

        if (state.selectedRowIds.length > 0 && !state.selectedRowIds.includes(state.activeRowId || '')) {
          state.activeRowId = state.selectedRowIds[0];
          state.lastSelectedRowId = state.selectedRowIds[0];
        }
      });
      return matchedCount;
    },

    selectRowsByRange: (rangeStr, mode = 'replace') => {
      let matchedCount = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab || !tab.rows.length || !rangeStr.trim()) return;
        const indices = parseRangeString(rangeStr, tab.rows.length);
        if (indices.length === 0) return;
        const matchedIds = indices
          .map((idx) => tab.rows[idx - 1]?.id)
          .filter(Boolean) as string[];

        matchedCount = matchedIds.length;
        if (mode === 'add') {
          state.selectedRowIds = Array.from(new Set([...state.selectedRowIds, ...matchedIds]));
        } else {
          state.selectedRowIds = matchedIds;
        }
        if (matchedIds[0]) {
          state.activeRowId = matchedIds[0];
          state.lastSelectedRowId = matchedIds[0];
        }
      });
      return matchedCount;
    },

    invertSelection: () => {
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const currentSet = new Set(state.selectedRowIds);
        state.selectedRowIds = tab.rows.filter((r) => !currentSet.has(r.id)).map((r) => r.id);
      });
    },

    fillDownSelected: () => {
      const { selectedRowIds } = get();
      if (selectedRowIds.length < 2) {
        alert('请至少勾选 2 行以执行向下填充（以选中的首行为母本向下复制设置）');
        return;
      }
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;

        // 找到所选中在表格中出现的最上方第一行作为母本
        const selectedIndices = tab.rows
          .map((r, i) => (selectedRowIds.includes(r.id) ? i : -1))
          .filter((i) => i !== -1)
          .sort((a, b) => a - b);

        if (selectedIndices.length < 2) return;
        const masterRow = tab.rows[selectedIndices[0]];
        if (!masterRow) return;

        for (let k = 1; k < selectedIndices.length; k++) {
          const targetRow = tab.rows[selectedIndices[k]];
          targetRow.presetId = masterRow.presetId;
          targetRow.layout = masterRow.layout;
          targetRow.canvasRatio = masterRow.canvasRatio;
          targetRow.gridLayout = masterRow.gridLayout ? JSON.parse(JSON.stringify(masterRow.gridLayout)) : null;
          targetRow.duration = masterRow.duration;
          targetRow.longPosition = masterRow.longPosition;
          targetRow.splitY = masterRow.splitY;
          targetRow.splitFeather = masterRow.splitFeather;
          targetRow.longFraming = { ...masterRow.longFraming };
          targetRow.shortFraming = { ...masterRow.shortFraming };
          targetRow.introFraming = masterRow.introFraming ? { ...masterRow.introFraming } : undefined;
          targetRow.outroFraming = masterRow.outroFraming ? { ...masterRow.outroFraming } : undefined;
          targetRow.longVolume = masterRow.longVolume;
          targetRow.shortVolume = masterRow.shortVolume;
          targetRow.shortIntroOutroVolume = masterRow.shortIntroOutroVolume;
          targetRow.bgmVolume = masterRow.bgmVolume;
          targetRow.shortLoopMode = masterRow.shortLoopMode;
          targetRow.shortMultiMode = masterRow.shortMultiMode;
          targetRow.longEnhance = masterRow.longEnhance ? { ...masterRow.longEnhance } : masterRow.longEnhance;
          targetRow.shortEnhance = masterRow.shortEnhance ? { ...masterRow.shortEnhance } : masterRow.shortEnhance;
          targetRow.pipX = masterRow.pipX;
          targetRow.pipY = masterRow.pipY;
          targetRow.pipW = masterRow.pipW;
          targetRow.pipH = masterRow.pipH;
          targetRow.pipBorderWidth = masterRow.pipBorderWidth;
          targetRow.pipBorderColor = masterRow.pipBorderColor;
          targetRow.pipSwapVideos = masterRow.pipSwapVideos;
          targetRow.duetBgSource = masterRow.duetBgSource;
          targetRow.duetBgColor = masterRow.duetBgColor;
          targetRow.duetWindowY = masterRow.duetWindowY;
          targetRow.duetWindowH = masterRow.duetWindowH;
          targetRow.gridWindowY = masterRow.gridWindowY;
          targetRow.gridWindowH = masterRow.gridWindowH;
          targetRow.duetSplitX = masterRow.duetSplitX;
          targetRow.duetSwapVideos = masterRow.duetSwapVideos;
          targetRow.enableIntro = masterRow.enableIntro;
          targetRow.enableOutro = masterRow.enableOutro;
          targetRow.enableIntroOutro = masterRow.enableIntroOutro;
          targetRow.introStage = masterRow.introStage;
          targetRow.outroStage = masterRow.outroStage;
          targetRow.stageFramingSync = masterRow.stageFramingSync;
          targetRow.stageTransition = masterRow.stageTransition;
          targetRow.stageTransDuration = masterRow.stageTransDuration;
          targetRow.shortTransitionType = masterRow.shortTransitionType;
          targetRow.shortTransitionDuration = masterRow.shortTransitionDuration;
          if (masterRow.shortExtraClips && masterRow.shortExtraClips.length > 0) {
            targetRow.shortExtraClips = JSON.parse(JSON.stringify(masterRow.shortExtraClips));
            targetRow.shortLoopStart = masterRow.shortLoopStart;
            targetRow.shortLoopEnd = masterRow.shortLoopEnd;
          }
          if (masterRow.bgm) {
            targetRow.bgm = masterRow.bgm;
          }
        }
      });
      scheduleAutoSave(get().saveProjectNow);
    },

    setActiveRow: (id) => {
      set((state) => {
        state.activeRowId = id;
        state.selectedLayerIds = [];
      });
      if (id) {
        const currentTab = get().project.tabs.find((t) => t.id === get().activeTabId);
        const row = currentTab?.rows.find((r) => r.id === id);
        if (row) {
          const extraPaths = Array.isArray(row.shortExtraClips)
            ? row.shortExtraClips.map((c) => c.path).filter(Boolean)
            : [];
          const needed = [
            row.longVideo,
            row.shortLoop,
            ...extraPaths,
            row.shortLoopRight,
            row.shortLoop3,
            row.shortLoop4,
            row.shortLoop5,
            row.shortLoop6,
            row.shortLoop7,
            row.shortLoop8,
            row.shortLoop9,
            row.shortIntro,
            row.shortOutro,
            row.bgm,
          ].filter((p) => Boolean(p) && !get().probeMap[p!]) as string[];
          if (needed.length > 0) {
            get().probePaths(needed);
          }
        }
      }
    },

    setPreviewTime: (t) => {
      set((state) => {
        state.previewTime = Math.max(0, t);
      });
    },

    setSelectedLayerId: (id) => {
      set((state) => {
        state.selectedLayerId = id;
      });
    },
    setSelectedLayerIds: (ids) => {
      set((state) => {
        state.selectedLayerIds = Array.from(new Set(ids));
      });
    },
    toggleLayerMultiSelect: (id, includeCurrentSelected = true) => {
      set((state) => {
        const nextSet = new Set(state.selectedLayerIds);
        if (
          nextSet.size === 0 &&
          includeCurrentSelected &&
          state.selectedLayerId &&
          state.selectedLayerId !== id
        ) {
          nextSet.add(state.selectedLayerId);
        }
        if (nextSet.has(id)) nextSet.delete(id);
        else nextSet.add(id);
        state.selectedLayerIds = Array.from(nextSet);
        state.selectedLayerId = id;
      });
    },
    clearSelectedLayerIds: () => {
      set((state) => {
        state.selectedLayerIds = [];
      });
    },

    reloadPresets: async () => {
      const presets = await api.fetchPresets();
      set((state) => {
        state.presets = mergeLoadedPresets(presets);
      });
    },

    saveCurrentPreset: async (preset) => {
      // 内置模板只读：第一次修改时自动另存为「我的模板」
      const toSave: Preset = isBuiltinPreset(preset.id)
        ? {
            ...preset,
            id: `preset-${nanoid(6)}`,
            name: `${preset.name}（我的）`,
            isBuiltin: false,
            category: 'custom',
          }
        : preset;
      const saved = await api.savePreset(toSave.id, toSave);
      set((state) => {
        const idx = state.presets.findIndex((p) => p.id === saved.id);
        if (idx !== -1) state.presets[idx] = saved;
        else state.presets.unshift(saved);
      });
      return saved;
    },

    updatePresetInMemory: (preset) => {
      set((state) => {
        const idx = state.presets.findIndex((p) => p.id === preset.id);
        if (idx !== -1) state.presets[idx] = preset;
        else state.presets.push(preset);
      });
    },

    reloadTextStyles: async () => {
      const styles = await api.fetchTextStyles();
      set((state) => {
        state.textStyles = styles;
      });
    },

    saveTextStyle: async (tpl) => {
      const saved = await api.saveTextStyle(tpl.id, tpl);
      set((state) => {
        const idx = state.textStyles.findIndex((s) => s.id === saved.id);
        if (idx !== -1) state.textStyles[idx] = saved;
        else state.textStyles.unshift(saved);
      });
      return saved;
    },

    deleteTextStyle: async (id) => {
      await api.deleteTextStyle(id);
      set((state) => {
        state.textStyles = state.textStyles.filter((s) => s.id !== id);
      });
    },

    reloadLayerGroups: async () => {
      const groups = await api.fetchLayerGroups();
      set((state) => {
        state.layerGroups = groups;
      });
    },

    saveLayerGroup: async (tpl) => {
      const saved = await api.saveLayerGroup(tpl.id, tpl);
      set((state) => {
        const idx = state.layerGroups.findIndex((g) => g.id === saved.id);
        if (idx !== -1) state.layerGroups[idx] = saved;
        else state.layerGroups.unshift(saved);
      });
      return saved;
    },

    deleteLayerGroup: async (id) => {
      await api.deleteLayerGroup(id);
      set((state) => {
        state.layerGroups = state.layerGroups.filter((g) => g.id !== id);
      });
    },

    appendLayerGroupToRows: (rowIds, tpl) => {
      if (!rowIds.length || !tpl.layers?.length) return 0;
      const targetSet = new Set(rowIds);
      let updatedCount = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        for (const row of tab.rows) {
          if (!targetSet.has(row.id) || row.locked) continue;
          const preset =
            state.presets.find((p) => p.id === (row.presetId || state.project.defaults.presetId)) ||
            state.presets[0];
          const existing = JSON.parse(
            JSON.stringify(getRowLayers(row as any, preset?.layers))
          ) as Layer[];
          const cloned = cloneLayersForInsert(tpl.layers, tpl.name, {
            existingLayers: existing,
          });
          row.customLayers = [...existing, ...cloned] as any;
          updatedCount++;
        }
      });
      if (updatedCount > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return updatedCount;
    },

    copyLayersToClipboard: (layers, label, sourceRowId = null) => {
      if (!Array.isArray(layers) || layers.length === 0) return;
      const cloned = structuredClone(layers);
      // 复制时快照来源行当前的实际文案（避免后续解绑或粘贴时丢失当前文案）
      const st = get();
      const tab = st.project.tabs.find((t) => t.id === st.activeTabId);
      const sourceRow = sourceRowId ? tab?.rows.find((r) => r.id === sourceRowId) : undefined;
      if (sourceRow?.texts) {
        for (const l of cloned as any[]) {
          if ((l.type === 'textCard' || l.type === 'waCard') && !l.fixedText) {
            const slotKey = l.slot || (l.type === 'waCard' ? 'invite' : 'title');
            const val = sourceRow.texts[slotKey];
            if (typeof val === 'string' && val.trim() !== '') {
              l.defaultText = val;
            }
          }
        }
      }
      const cleanLabel =
        (label || '').trim() ||
        (cloned.length >= 2
          ? cloned.find((l) => l.groupName)?.groupName ||
            `${cloned[0]?.name || '图层'} 等${cloned.length}层`
          : cloned[0]?.name || '覆层');
      set((state) => {
        state.layerClipboard = {
          layers: cloned as any,
          label: cleanLabel,
          sourceRowId,
        };
      });
    },

    pasteClipboardLayersToRows: (rowIds) => {
      const clip = get().layerClipboard;
      if (!clip || !clip.layers.length || !rowIds.length) {
        return { count: 0, lastInsertedLayerId: null };
      }
      const targetSet = new Set(rowIds);
      let count = 0;
      let lastInsertedLayerId: string | null = null;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId);
        if (!tab) return;
        const sourceRow = clip.sourceRowId
          ? tab.rows.find((r) => r.id === clip.sourceRowId)
          : undefined;
        for (const row of tab.rows) {
          if (!targetSet.has(row.id) || row.locked) continue;
          const preset =
            state.presets.find((p) => p.id === (row.presetId || state.project.defaults.presetId)) ||
            state.presets[0];
          const existing = JSON.parse(
            JSON.stringify(getRowLayers(row as any, preset?.layers))
          ) as Layer[];
          const sameSource = clip.sourceRowId !== null && row.id === clip.sourceRowId;
          const cloned = cloneLayersForInsert(
            clip.layers as any,
            clip.layers.length >= 2 ? clip.label : undefined,
            {
              dx: sameSource ? 30 : 0,
              dy: sameSource ? 30 : 0,
              existingLayers: existing,
              sourceTexts: sourceRow?.texts,
              alwaysDetachSlots: sameSource,
            }
          );
          row.customLayers = [...existing, ...cloned] as any;
          count++;
          if (cloned[0]?.id && (row.id === state.activeRowId || !lastInsertedLayerId)) {
            lastInsertedLayerId = cloned[0].id;
          }
        }
      });
      if (count > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return { count, lastInsertedLayerId };
    },

    clearLayerClipboard: () => {
      set((state) => {
        state.layerClipboard = null;
      });
    },

    batchUpdateWaCardTiming: ({ start, end, rowIds }) => {
      const safeStart = Number.isFinite(start) ? Math.max(0, Math.round(start * 10) / 10) : 0;
      const safeEnd =
        end === null || end === undefined || !Number.isFinite(end)
          ? null
          : Math.max(safeStart + 0.1, Math.round(end * 10) / 10);
      let updatedRows = 0;
      let updatedLayers = 0;
      let skippedLocked = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId) || state.project.tabs[0];
        if (!tab) return;
        const targetSet =
          rowIds && rowIds.length > 0
            ? new Set(rowIds)
            : state.selectedRowIds.length > 0
              ? new Set(state.selectedRowIds)
              : null;
        for (const row of tab.rows) {
          if (targetSet && !targetSet.has(row.id)) continue;
          if (row.locked) {
            skippedLocked++;
            continue;
          }
          const preset =
            state.presets.find((p) => p.id === (row.presetId || state.project.defaults.presetId)) ||
            state.presets[0];
          const existing = JSON.parse(
            JSON.stringify(getRowLayers(row as any, preset?.layers))
          ) as Layer[];
          let rowChanged = false;
          for (const layer of existing) {
            if (layer.type !== 'waCard') continue;
            layer.start = safeStart;
            layer.end = safeEnd;
            if ((layer as any).tailSec != null) {
              (layer as any).tailSec = null;
            }
            updatedLayers++;
            rowChanged = true;
          }
          if (rowChanged) {
            row.customLayers = existing as any;
            updatedRows++;
          }
        }
      });
      if (updatedRows > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return { updatedRows, updatedLayers, skippedLocked };
    },

    batchApplyTitleEmojis: ({ position, density, christmasMode, rowIds }) => {
      let updatedRows = 0;
      let skippedLocked = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId) || state.project.tabs[0];
        if (!tab) return;
        const targetSet =
          rowIds && rowIds.length > 0
            ? new Set(rowIds)
            : state.selectedRowIds.length > 0
              ? new Set(state.selectedRowIds)
              : null;
        let idx = 0;
        for (const row of tab.rows) {
          if (targetSet && !targetSet.has(row.id)) continue;
          if (row.locked) {
            skippedLocked++;
            continue;
          }
          const rawTitle = (row.texts?.title || '').trim();
          if (!rawTitle) continue;
          const nextTitle = applySmartTitleEmoji(rawTitle, {
            position,
            density,
            christmasMode,
            rowIndex: idx++,
          });
          if (nextTitle !== row.texts.title) {
            row.texts = { ...(row.texts || {}), title: nextTitle };
            updatedRows++;
          }
        }
      });
      if (updatedRows > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return { updatedRows, skippedLocked };
    },

    batchStripTitleEmojis: (rowIds) => {
      let updatedRows = 0;
      let skippedLocked = 0;
      set((state) => {
        const tab = state.project.tabs.find((t) => t.id === state.activeTabId) || state.project.tabs[0];
        if (!tab) return;
        const targetSet =
          rowIds && rowIds.length > 0
            ? new Set(rowIds)
            : state.selectedRowIds.length > 0
              ? new Set(state.selectedRowIds)
              : null;
        for (const row of tab.rows) {
          if (targetSet && !targetSet.has(row.id)) continue;
          if (row.locked) {
            skippedLocked++;
            continue;
          }
          const rawTitle = row.texts?.title || '';
          if (!rawTitle.trim()) continue;
          const cleaned = stripTitleEmojis(rawTitle);
          if (cleaned !== rawTitle) {
            row.texts = { ...(row.texts || {}), title: cleaned };
            updatedRows++;
          }
        }
      });
      if (updatedRows > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return { updatedRows, skippedLocked };
    },

    importTemplates: async (json) => {
      const { presets, textStyles, skipped } = parseTemplateFile(json, (kind) =>
        kind === 'preset' ? `preset-${nanoid(6)}` : `style-${nanoid(6)}`
      );
      for (const p of presets) await get().saveCurrentPreset(p);
      for (const s of textStyles) await get().saveTextStyle(s);
      return { presets: presets.length, textStyles: textStyles.length, skipped };
    },

    probePaths: async (paths, force = false) => {
      const unique = Array.from(new Set(paths.map((p) => (p || '').trim()).filter(Boolean)));
      if (unique.length === 0) return;

      // 优先探测尚未缓存的素材
      const currentProbeMap = get().probeMap;
      const currentProbing = get().probingPaths;
      const toProbe = force
        ? unique
        : unique.filter((p) => {
            const has = currentProbeMap[p] || currentProbeMap[p.replace(/\\/g, '/')] || currentProbeMap[p.replace(/\//g, '\\')];
            const isProb = currentProbing[p] || currentProbing[p.replace(/\\/g, '/')] || currentProbing[p.replace(/\//g, '\\')];
            return !has && !isProb;
          });
      const targets = toProbe.length > 0 ? toProbe : (force ? unique : unique.filter((p) => {
        return !currentProbing[p] && !currentProbing[p.replace(/\\/g, '/')] && !currentProbing[p.replace(/\//g, '\\')];
      }));
      if (targets.length === 0) return;

      set((state) => {
        for (const p of targets) {
          state.probingPaths[p] = true;
          state.probingPaths[p.replace(/\\/g, '/')] = true;
          state.probingPaths[p.replace(/\//g, '\\')] = true;
        }
      });

      const CHUNK_SIZE = 8;
      for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
        const chunk = targets.slice(i, i + CHUNK_SIZE);
        try {
          const res = await api.probeMediaPaths(chunk);
          set((state) => {
            const newMap = { ...state.probeMap };
            for (const [k, v] of Object.entries(res)) {
              newMap[k] = v;
              newMap[k.replace(/\\/g, '/')] = v;
              newMap[k.replace(/\//g, '\\')] = v;
            }
            state.probeMap = newMap;
            for (const p of chunk) {
              delete state.probingPaths[p];
              delete state.probingPaths[p.replace(/\\/g, '/')];
              delete state.probingPaths[p.replace(/\//g, '\\')];
            }
          });
        } catch (err) {
          console.error('Probe chunk failed:', err);
          set((state) => {
            for (const p of chunk) {
              delete state.probingPaths[p];
              delete state.probingPaths[p.replace(/\\/g, '/')];
              delete state.probingPaths[p.replace(/\//g, '\\')];
            }
          });
        }
      }
    },

    updateProbeInfo: (path, partial) => {
      if (!path) return;
      set((state) => {
        const existing = state.probeMap[path] || {
          path,
          durationSec: 0,
          width: 1080,
          height: 1920,
          fps: 30,
          hasAudio: true,
        };
        state.probeMap = {
          ...state.probeMap,
          [path]: { ...existing, ...partial },
        };
      });
    },

    setWatermarks: (wms) => {
      const snapshot = cloneSafe(wms);
      set((state) => {
        state.watermarks = cloneSafe(snapshot);
        state.project.watermarks = cloneSafe(snapshot);
        if (state.settings && state.settings.syncWatermarksGlobally !== false) {
          state.settings.globalWatermarks = cloneSafe(snapshot);
        }
      });
      try {
        localStorage.setItem('reels_watermarks', JSON.stringify(wms));
      } catch {
        // ignore
      }
      if (get().settings?.syncWatermarksGlobally !== false) {
        scheduleGlobalWatermarksSave(wms);
      }
      scheduleAutoSave(get().saveProjectNow);
    },

    updateWatermark: (index, patch) => {
      set((state) => {
        if (state.watermarks[index]) {
          state.watermarks[index] = { ...state.watermarks[index], ...patch };
          const snapshot = cloneSafe(state.watermarks);
          state.project.watermarks = snapshot;
          if (state.settings && state.settings.syncWatermarksGlobally !== false) {
            state.settings.globalWatermarks = cloneSafe(snapshot);
          }
        }
      });
      const latest = get().watermarks;
      try {
        localStorage.setItem('reels_watermarks', JSON.stringify(latest));
      } catch {
        // ignore
      }
      if (get().settings?.syncWatermarksGlobally !== false) {
        scheduleGlobalWatermarksSave(latest);
      }
      scheduleAutoSave(get().saveProjectNow);
    },

    addWatermark: (item) => {
      const newItem: WatermarkItem = {
        id: `wm-${nanoid(6)}`,
        enabled: true,
        type: item?.type || 'text',
        text: item?.text ?? 'AI Generated',
        fontSize: item?.fontSize ?? 20,
        color: item?.color ?? '#FFFFFF',
        textOpacity: item?.textOpacity ?? 0.8,
        bgColor: item?.bgColor ?? '#000000',
        bgOpacity: item?.bgOpacity ?? 0.5,
        position: item?.position ?? 'top-right',
        x: item?.x ?? 0,
        y: item?.y ?? 0,
        imagePath: item?.imagePath ?? '',
        imageScale: item?.imageScale ?? 100,
        imageAnchor: item?.imageAnchor ?? 'center',
        opacity: item?.opacity ?? 1.0,
        flipH: item?.flipH ?? false,
        flipV: item?.flipV ?? false,
        ...item,
      };
      set((state) => {
        state.watermarks.push(newItem);
        const snapshot = cloneSafe(state.watermarks);
        state.project.watermarks = snapshot;
        if (state.settings && state.settings.syncWatermarksGlobally !== false) {
          state.settings.globalWatermarks = cloneSafe(snapshot);
        }
      });
      const latest = get().watermarks;
      try {
        localStorage.setItem('reels_watermarks', JSON.stringify(latest));
      } catch {
        // ignore
      }
      if (get().settings?.syncWatermarksGlobally !== false) {
        scheduleGlobalWatermarksSave(latest);
      }
      scheduleAutoSave(get().saveProjectNow);
    },

    removeWatermark: (index) => {
      set((state) => {
        state.watermarks.splice(index, 1);
        const snapshot = cloneSafe(state.watermarks);
        state.project.watermarks = snapshot;
        if (state.settings && state.settings.syncWatermarksGlobally !== false) {
          state.settings.globalWatermarks = cloneSafe(snapshot);
        }
      });
      const latest = get().watermarks;
      try {
        localStorage.setItem('reels_watermarks', JSON.stringify(latest));
      } catch {
        // ignore
      }
      if (get().settings?.syncWatermarksGlobally !== false) {
        scheduleGlobalWatermarksSave(latest);
      }
      scheduleAutoSave(get().saveProjectNow);
    },

    setSyncWatermarksGlobally: async (enabled) => {
      const latest = structuredClone(get().watermarks);
      set((state) => {
        if (state.settings) {
          state.settings.syncWatermarksGlobally = enabled;
          if (enabled) {
            state.settings.globalWatermarks = latest;
          }
        }
      });
      try {
        await api.saveSettings({
          syncWatermarksGlobally: enabled,
          ...(enabled ? { globalWatermarks: latest } : {}),
        });
      } catch {
        // ignore
      }
    },

    cleanCurrentTabTitlesByTracePrefixes: (options) => {
      const tracePrefixes = collectActiveTracePrefixes(get().watermarks);
      if (tracePrefixes.length === 0) return 0;
      let count = 0;
      const stripEdges = (s: string) =>
        stripTraceTagsFromTitleEdges(s, tracePrefixes)
          .replace(/^[\s\-_.:]+|[\s\-_.:]+$/g, '')
          .trim();

      set((state) => {
        const targetTabs = options?.allTabs
          ? state.project.tabs
          : state.project.tabs.filter((t) => t.id === state.activeTabId);
        for (const tab of targetTabs) {
          for (const row of tab.rows) {
            let changed = false;
            const curTitle = row.texts?.title || '';
            if (curTitle.trim()) {
              const nextTitle = stripEdges(curTitle);
              if (nextTitle && nextTitle !== curTitle) {
                const prevExport = (row.exportName || '').trim();
                const isDerivedExport =
                  !prevExport ||
                  prevExport === curTitle.trim() ||
                  prevExport === sanitizeFilename(curTitle);
                row.texts = { ...row.texts, title: nextTitle };
                if (isDerivedExport) {
                  row.exportName = sanitizeFilename(nextTitle);
                }
                changed = true;
              }
            }
            if (Array.isArray(row.customLayers)) {
              for (const layer of row.customLayers) {
                if (
                  layer &&
                  layer.type === 'textCard' &&
                  (layer.slot === 'title' ||
                    layer.id === 'title' ||
                    layer.id === 'layer-title' ||
                    /^layer-title/i.test(String(layer.id || ''))) &&
                  typeof layer.defaultText === 'string' &&
                  layer.defaultText.trim()
                ) {
                  const nextLayerText = stripEdges(layer.defaultText);
                  if (nextLayerText && nextLayerText !== layer.defaultText) {
                    layer.defaultText = nextLayerText;
                    changed = true;
                  }
                }
              }
            }
            if (changed) count++;
          }
        }
      });
      if (count > 0) {
        scheduleAutoSave(get().saveProjectNow);
      }
      return count;
    },
  }))
);

let globalWatermarksSaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleGlobalWatermarksSave(wms: WatermarkItem[]) {
  const snapshot = cloneSafe(wms);
  if (globalWatermarksSaveTimer) clearTimeout(globalWatermarksSaveTimer);
  globalWatermarksSaveTimer = setTimeout(() => {
    globalWatermarksSaveTimer = null;
    api.saveSettings({ globalWatermarks: snapshot, syncWatermarksGlobally: true }).catch(() => {});
  }, 350);
}

// 将项目动态溯源水印的识别前缀实时同步到前端封面清洗规则（支持增删/改前缀/切工程/撤销重做）
let _prevSyncedWatermarks: WatermarkItem[] | null = null;
useStore.subscribe((state) => {
  if (state.watermarks !== _prevSyncedWatermarks) {
    _prevSyncedWatermarks = state.watermarks;
    syncUiActiveTracePrefixes(state.watermarks);
  }
});
syncUiActiveTracePrefixes(useStore.getState().watermarks);

let gestureActive = false;
let deferredSaveFn: (() => Promise<void>) | null = null;
let lastSavedProjSnapshot: {
  name: string;
  tabIdsKey: string;
  tabRefs: Project['tabs'];
} | null = null;

function scheduleAutoSave(saveFn: () => Promise<void>) {
  hasUnsavedServerChanges = true;
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  // 鼠标按住拖拽中（如拖分界线、拖图层、拖取景框）时，暂缓执行序列化与落盘，待松开鼠标后再调度
  if (gestureActive) {
    deferredSaveFn = saveFn;
    return;
  }
  deferredSaveFn = null;
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = null;
    saveFn();
  }, 1200);
}

// 页面即将关闭或刷新时，若仍有未落盘到后端的编辑改动，执行最后一次实时状态持久化保护
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    if (!hasUnsavedServerChanges) return;
    try {
      const proj = useStore.getState().project;
      if (proj) {
        const projName = proj.name || 'default';
        localStorage.setItem('split_studio_active_project_id', projName);
        localStorage.setItem('split_studio_project_backup', JSON.stringify(proj));
        localStorage.setItem('split_studio_unsaved_backup_for', projName);
        localStorage.setItem('split_studio_unsaved_backup_ts', String(Date.now()));
      }
    } catch {}
  });
}

// ─── 撤销 / 重做：集中式历史记录（T002） ───────────────────────────────────

/** 把历史中的某个工程状态恢复到 store，并修正界面上的当前标签页/行/选择 */
function restoreProjectFromHistory(target: Project) {
  suppressHistory++;
  try {
    useStore.setState((state) => {
      state.project = target as any;
      const tabs = target.tabs || [];
      if (!tabs.some((t) => t.id === state.activeTabId)) {
        state.activeTabId = tabs[0]?.id || 'tab-default';
      }
      const tab = tabs.find((t) => t.id === state.activeTabId);
      const rowIds = new Set((tab?.rows || []).map((r) => r.id));
      if (!state.activeRowId || !rowIds.has(state.activeRowId)) {
        state.activeRowId = tab?.rows[0]?.id || null;
      }
      state.selectedRowIds = state.selectedRowIds.filter((id) => rowIds.has(id));
      if (target.watermarks) {
        state.watermarks = target.watermarks as any;
      }
      state.canUndo = editHistory.canUndo;
      state.canRedo = editHistory.canRedo;
    });
  } finally {
    suppressHistory--;
  }
  scheduleAutoSave(useStore.getState().saveProjectNow);
}

// 每次 store 变化后检查 project 是否被编辑；被编辑则自动记入历史。
// 新增的任何功能只要改动 project，都会自动获得撤销能力，无需手动调用。
useStore.subscribe((state, prev) => {
  if (state.project === prev.project) return;
  if (pendingHistoryReset) {
    pendingHistoryReset = false;
    editHistory.clear();
  } else if (suppressHistory === 0 && isMeaningfulChange(prev.project, state.project)) {
    editHistory.record(prev.project);
  }
  if (state.canUndo !== editHistory.canUndo || state.canRedo !== editHistory.canRedo) {
    useStore.setState((s) => {
      s.canUndo = editHistory.canUndo;
      s.canRedo = editHistory.canRedo;
    });
  }
});

// 手势合并：鼠标/触控从按下到抬起期间的所有改动算一步（拖分界线、拖取景、拖滑块…）。
// 采用捕获阶段全局监听，任何组件的拖拽都自动生效；按下时若上一次手势未正常结束（例如在窗口外松开），先自动结束。
if (typeof window !== 'undefined') {
  const endGesture = () => {
    if (!gestureActive) return;
    gestureActive = false;
    editHistory.endGesture();
    if (deferredSaveFn) {
      const fn = deferredSaveFn;
      deferredSaveFn = null;
      scheduleAutoSave(fn);
    }
  };
  window.addEventListener(
    'pointerdown',
    () => {
      endGesture();
      gestureActive = true;
      editHistory.beginGesture();
    },
    true
  );
  window.addEventListener('pointerup', endGesture, true);
  window.addEventListener('pointercancel', endGesture, true);
  window.addEventListener('blur', endGesture);
}
