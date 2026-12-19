import {
  Project,
  Preset,
  MediaInfo,
  MediaGenderEntry,
  LayerGroupTemplate,
  GridPreset,
  PhoneGroupPreset,
  WatermarkItem,
} from '../../shared/types.js';
import type {
  ExportNameSource,
  ExportDateFormat,
  FilenameIllegalCharMode,
  ExportSubfolderMode,
  ImportTitleRule,
} from '../../shared/naming.js';
import type { TextStyleTemplate } from '../../shared/templates.js';
import type {
  HistoryReleaseEntry,
  ResolvedReleaseInfo,
  UpdateChannel,
} from '../../shared/version.js';

const API_BASE = '';

export interface AppSettings {
  ffmpegPath: string;
  ffprobePath: string;
  encoder: 'auto' | 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';
  videoQuality?: 'ultra' | 'high' | 'fast';
  concurrency: number;
  performanceMode?: 'silent' | 'full';
  autoDateFolder?: boolean;
  includeIndex?: boolean;
  indexFormat?: 'pad3' | 'pad2' | 'num' | 'dot';
  exportNameSource?: ExportNameSource;
  exportCustomTemplate?: string;
  exportStartIndex?: number;
  exportNamePrefix?: string;
  exportNameSuffix?: string;
  exportIncludeLayoutTag?: boolean;
  exportDateFormat?: ExportDateFormat;
  exportScheduleStartDate?: string;
  exportSchedulePerDay?: number;
  exportMaxTitleLength?: number;
  exportIllegalCharMode?: FilenameIllegalCharMode;
  exportSubfolderMode?: ExportSubfolderMode;
  importTitleRule?: ImportTitleRule;
  /** 服务端自动探测到的本机硬件编码能力（只读：NVIDIA NVENC / Apple VideoToolbox） */
  hardware?: {
    probed: boolean;
    platform?: string;
    nvencAvailable: boolean;
    nvencBRefSupported: boolean;
    videotoolboxAvailable?: boolean;
    videotoolboxQSupported?: boolean;
  };
  /** 贴纸面板「我的素材库」挂载的本地文件夹（全局，跨项目共享） */
  assetLibraryFolders?: string[];
  /** 贴纸面板「我的素材库」单独添加/拖入的本地文件（全局，跨项目共享） */
  assetLibraryFiles?: string[];
  /** 是否开启本地 MCP 外部 AI 控制接口（默认关闭） */
  mcpEnabled?: boolean;
  /** 自定义 MCP 服务注册名（默认 split-studio；多软件或多副本并行时可改名防配置键冲突） */
  mcpServerName?: string;
  /** 更新通道：stable=正式版 | beta=测试版 */
  updateChannel?: UpdateChannel;
  /** 语音字幕识别引擎：gladia | external_whisper */
  asrProvider?: 'gladia' | 'external_whisper';
  /** Gladia API Keys（多 Key 轮询） */
  gladiaApiKeys?: string[];
  /** 外部本地 Whisper 可执行文件路径（不内置） */
  externalWhisperPath?: string;
  /** 外部本地 Whisper 模型文件路径 */
  externalWhisperModelPath?: string;
  /** 是否将右侧水印（含动态溯源规则与识别前缀）全局同步到所有工程/配置文件（默认 true） */
  syncWatermarksGlobally?: boolean;
  /** 全局共享的水印配置列表（跨工程/配置文件实时同步） */
  globalWatermarks?: WatermarkItem[];
  outputDir: string;
  mediaRoots: string[];
}

export interface McpStatusInfo {
  enabled: boolean;
  appId: string;
  instanceId: string;
  serverName: string;
  rootDir: string;
  host: string;
  port: number;
  pid: number;
  startedAt: string | null;
  httpEndpoint: string;
  stdioCommand: string;
  stdioArgs: string[];
  server: { name: string; version: string };
  protocolVersion: string;
  toolsCount: number;
  tools: Array<{ name: string; description: string }>;
}

export interface McpTestResult {
  ok: boolean;
  latencyMs: number;
  toolsCount: number;
  instanceId?: string;
  rootDir?: string;
  port?: number;
  error?: string;
}

export interface CheckSettingsResult {
  ok: boolean;
  ffmpegExists: boolean;
  ffprobeExists: boolean;
  ffmpegVersion: string;
  platform?: string;
  nvencAvailable: boolean;
  nvencBRefSupported?: boolean;
  videotoolboxAvailable?: boolean;
  videotoolboxQSupported?: boolean;
  encoders: {
    h264_nvenc: boolean;
    h264_videotoolbox?: boolean;
    libx264: boolean;
  };
  settings: AppSettings;
}

export async function fetchSettings(): Promise<AppSettings> {
  const res = await fetch(`${API_BASE}/api/settings`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function saveSettings(settings: Partial<AppSettings>): Promise<AppSettings> {
  const res = await fetch(`${API_BASE}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error || err?.message || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function checkSettings(): Promise<CheckSettingsResult> {
  const res = await fetch(`${API_BASE}/api/settings/check`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchMcpStatus(): Promise<McpStatusInfo> {
  const res = await fetch(`${API_BASE}/mcp/status`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function testMcpConnection(): Promise<McpTestResult> {
  const t0 = performance.now();
  try {
    const status = await fetchMcpStatus();
    if (!status.enabled) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - t0),
        toolsCount: status.toolsCount || 0,
        instanceId: status.instanceId,
        rootDir: status.rootDir,
        port: status.port,
        error: 'MCP 开关在后端尚未启用（请先开启并保存设置）',
      };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (status.instanceId) {
      headers['X-Split-Studio-Instance'] = status.instanceId;
    }

    const initRes = await fetch(`${API_BASE}/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: status.protocolVersion || '2025-03-26' },
      }),
    });
    const initJson = await initRes.json().catch(() => null);
    if (!initRes.ok || initJson?.error) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - t0),
        toolsCount: 0,
        instanceId: status.instanceId,
        rootDir: status.rootDir,
        port: status.port,
        error: initJson?.error?.message || `initialize 失败 (HTTP ${initRes.status})`,
      };
    }

    const listRes = await fetch(`${API_BASE}/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      }),
    });
    const listJson = await listRes.json().catch(() => null);
    if (!listRes.ok || listJson?.error) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - t0),
        toolsCount: 0,
        instanceId: status.instanceId,
        rootDir: status.rootDir,
        port: status.port,
        error: listJson?.error?.message || `tools/list 失败 (HTTP ${listRes.status})`,
      };
    }

    const tools = Array.isArray(listJson?.result?.tools) ? listJson.result.tools : [];
    return {
      ok: true,
      latencyMs: Math.max(1, Math.round(performance.now() - t0)),
      toolsCount: tools.length,
      instanceId: status.instanceId,
      rootDir: status.rootDir,
      port: status.port,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - t0),
      toolsCount: 0,
      error: (err as Error).message || '连接失败',
    };
  }
}

export async function fetchProjects(): Promise<Array<{ id: string; name: string; tabCount: number; rowCount: number; updatedAt: string }>> {
  const res = await fetch(`${API_BASE}/api/projects`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.projects || [];
}

export async function fetchProject(name: string): Promise<Project> {
  const res = await fetch(`${API_BASE}/api/projects/${encodeURIComponent(name)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function saveProject(name: string, project: Project, preSerializedBody?: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/projects/${encodeURIComponent(name)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: preSerializedBody ?? JSON.stringify(project),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || err?.error || `HTTP ${res.status}`);
  }
}

export async function saveProjectActiveTab(
  name: string,
  payload: {
    tabId: string;
    tab: Project['tabs'][number];
    activeTabId?: string;
    defaults?: Project['defaults'];
    watermarks?: Project['watermarks'];
    outputDir?: string;
    naming?: Project['naming'];
  }
): Promise<{ ok: boolean; fallbackFull?: boolean }> {
  const res = await fetch(`${API_BASE}/api/projects/${encodeURIComponent(name)}/tab`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (res.status === 404 || res.status === 409) {
    return { ok: false, fallbackFull: true };
  }
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || err?.error || `HTTP ${res.status}`);
  }
  return { ok: true };
}

export async function archiveProjectTabs(
  name: string,
  tabIds: string[],
  archiveName?: string
): Promise<{
  ok: boolean;
  archivedCount: number;
  archivedRows: number;
  archiveProjectName: string;
  remainingTabCount: number;
  project: Project;
}> {
  const res = await fetch(`${API_BASE}/api/projects/${encodeURIComponent(name)}/archive-tabs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tabIds, archiveName }),
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `HTTP ${res.status}`);
  }
  return json;
}

export async function fetchPresets(): Promise<Preset[]> {
  const res = await fetch(`${API_BASE}/api/presets`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.presets || [];
}

export async function savePreset(id: string, preset: Preset): Promise<Preset> {
  const res = await fetch(`${API_BASE}/api/presets/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preset),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error || `HTTP ${res.status}`);
  }
  const json = await res.json();
  return json.preset;
}

export async function deletePreset(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/presets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export async function fetchTextStyles(): Promise<TextStyleTemplate[]> {
  const res = await fetch(`${API_BASE}/api/text-styles`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.styles || [];
}

export async function saveTextStyle(id: string, tpl: TextStyleTemplate): Promise<TextStyleTemplate> {
  const res = await fetch(`${API_BASE}/api/text-styles/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tpl),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error || `HTTP ${res.status}`);
  }
  const json = await res.json();
  return json.style;
}

export async function deleteTextStyle(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/text-styles/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export async function fetchLayerGroups(): Promise<LayerGroupTemplate[]> {
  const res = await fetch(`${API_BASE}/api/layer-groups`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.groups || [];
}

export async function saveLayerGroup(id: string, tpl: LayerGroupTemplate): Promise<LayerGroupTemplate> {
  const res = await fetch(`${API_BASE}/api/layer-groups/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tpl),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error || `HTTP ${res.status}`);
  }
  const json = await res.json();
  return json.group || tpl;
}

export async function deleteLayerGroup(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/layer-groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export async function fetchGridPresets(): Promise<GridPreset[]> {
  const res = await fetch(`${API_BASE}/api/grid-presets`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.gridPresets || [];
}

export async function saveGridPreset(id: string, preset: GridPreset): Promise<GridPreset> {
  const res = await fetch(`${API_BASE}/api/grid-presets/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preset),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error || `HTTP ${res.status}`);
  }
  const json = await res.json();
  return json.gridPreset || preset;
}

export async function deleteGridPreset(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/grid-presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export async function fetchPhoneGroups(): Promise<PhoneGroupPreset[]> {
  const res = await fetch(`${API_BASE}/api/phone-groups`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.phoneGroups || [];
}

export async function savePhoneGroup(id: string, group: PhoneGroupPreset): Promise<PhoneGroupPreset> {
  const res = await fetch(`${API_BASE}/api/phone-groups/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(group),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error || `HTTP ${res.status}`);
  }
  const json = await res.json();
  return json.phoneGroup || group;
}

export async function deletePhoneGroup(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/phone-groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export async function reorderPhoneGroups(orderedIds: string[]): Promise<void> {
  const res = await fetch(`${API_BASE}/api/phone-groups/reorder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderedIds }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export async function probeMediaPaths(paths: string[]): Promise<Record<string, MediaInfo>> {
  if (paths.length === 0 || typeof window === 'undefined') return {};
  const res = await fetch(`${API_BASE}/api/probe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.probeMap || {};
}

export async function pickFolder(): Promise<string | null> {
  if (typeof window !== 'undefined' && (window as any).electronAPI?.pickDirectory) {
    try {
      const res = await (window as any).electronAPI.pickDirectory();
      if (res) return res;
    } catch {
      // fallback
    }
  }
  const res = await fetch(`${API_BASE}/api/fs/pick-folder`, { method: 'POST' });
  if (!res.ok) return null;
  const json = await res.json();
  return json.path || null;
}

export async function pickFolders(): Promise<string[]> {
  if (typeof window !== 'undefined' && (window as any).electronAPI?.pickDirectories) {
    try {
      const res = await (window as any).electronAPI.pickDirectories();
      if (Array.isArray(res) && res.length > 0) return res;
    } catch {
      // fallback
    }
  }
  const single = await pickFolder();
  return single ? [single] : [];
}

export async function openFolderInExplorer(folderPath: string): Promise<boolean> {
  const cleanPath = (folderPath || '').trim();
  if (!cleanPath) return false;
  const electronAPI = typeof window !== 'undefined' ? (window as any).electronAPI : undefined;
  if (electronAPI?.openPath) {
    try {
      // Electron shell.openPath 失败时会 resolve 非空错误信息字符串而不是抛异常
      const errMsg = await electronAPI.openPath(cleanPath);
      if (!errMsg) return true;
    } catch {
      // fallback to local server
    }
  }
  try {
    const res = await fetch(`${API_BASE}/api/fs/open-folder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: cleanPath }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export type FileKind = 'video' | 'audio' | 'image' | 'media' | 'table';

export interface PickFilesOptions {
  kind?: FileKind;
  /** 默认 true；单元格里选单个文件时传 false */
  multiple?: boolean;
  title?: string;
}

/** 素材列 → 对话框里默认显示的文件类型 */
export function fileKindForColumn(colKey: string): FileKind {
  if (colKey === 'bgm') return 'audio';
  if (
    colKey === 'longVideo' ||
    colKey === 'shortIntro' ||
    colKey === 'shortOutro' ||
    colKey === 'shortLoop' ||
    colKey === 'shortLoopRight' ||
    colKey === 'shortLoop3' ||
    colKey === 'shortLoop4' ||
    colKey === 'shortLoop5' ||
    colKey === 'shortLoop6' ||
    colKey === 'shortLoop7' ||
    colKey === 'shortLoop8' ||
    colKey === 'shortLoop9'
  ) {
    return 'video';
  }
  return 'media';
}

/**
 * 弹出原生"选择文件"对话框，返回绝对路径（按文件名自然排序）。
 * Electron 下走 IPC；浏览器下走本地服务的 Windows 原生对话框。
 */
export async function pickFiles(options: PickFilesOptions = {}): Promise<string[]> {
  const electronAPI = typeof window !== 'undefined' ? (window as any).electronAPI : undefined;
  if (electronAPI?.pickFiles) {
    try {
      return (await electronAPI.pickFiles(options)) || [];
    } catch {
      // fallback to server dialog
    }
  }
  const res = await fetch(`${API_BASE}/api/fs/pick-files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  if (!res.ok) return [];
  const json = await res.json();
  return json.paths || [];
}

/** 从拖进来的 File 对象拿绝对路径；Electron 下直接返回本地路径，浏览器下返回空 */
export function pathsFromDroppedFiles(filesOrItems: any): string[] {
  if (!filesOrItems) return [];
  const electronAPI = typeof window !== 'undefined' ? (window as any).electronAPI : undefined;
  const out: string[] = [];

  const rawList: File[] = [];
  if (filesOrItems instanceof FileList || Array.isArray(filesOrItems)) {
    rawList.push(...Array.from(filesOrItems));
  } else if (filesOrItems && typeof filesOrItems.length === 'number') {
    for (let i = 0; i < filesOrItems.length; i++) {
      const item = filesOrItems[i];
      if (item instanceof File) {
        rawList.push(item);
      } else if (item && typeof item.getAsFile === 'function') {
        const f = item.getAsFile();
        if (f) rawList.push(f);
      }
    }
  }

  for (const f of rawList) {
    let p = '';
    try {
      if (electronAPI?.getPathForFile) {
        p = electronAPI.getPathForFile(f);
      }
    } catch {
      // ignore
    }
    if (!p) {
      p = (f as any).path || '';
    }
    if (p) out.push(p);
  }
  return out;
}

export const isElectron = (): boolean =>
  typeof window !== 'undefined' && !!(window as any).electronAPI?.isElectron;

export async function listDirectory(
  dir: string,
  exts?: string[],
  recursive = false
): Promise<Array<{ name: string; path: string; isDir: boolean; size: number }>> {
  const res = await fetch(`${API_BASE}/api/fs/list`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dir, exts, recursive }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.items || [];
}

export interface ScannedFolderGroup {
  folderPath: string;
  folderName: string;
  files: string[];
  sourceType?: 'folder' | 'files';
}

export interface ScannedMediaResult {
  folders: ScannedFolderGroup[];
  allFiles: string[];
  /** 拖入/扫描路径中原本就是文件夹的真实路径列表 */
  mountedDirs?: string[];
  /** 拖入/扫描路径中原本就是独立文件的真实路径列表 */
  looseFiles?: string[];
}

/** 批量扫描一组绝对路径（支持多个文件夹、含子文件夹的父目录、或文件列表） */
export async function scanPaths(
  paths: string[],
  exts?: string[],
  recursive = true,
  filesOnly = false
): Promise<ScannedMediaResult> {
  if (!paths || paths.length === 0) return { folders: [], allFiles: [], mountedDirs: [], looseFiles: [] };
  const res = await fetch(`${API_BASE}/api/fs/scan-paths`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths, exts, recursive, filesOnly }),
  });
  if (!res.ok) return { folders: [], allFiles: [], mountedDirs: [], looseFiles: [] };
  const json = await res.json();
  return {
    folders: json.folders || [],
    allFiles: json.allFiles || [],
    mountedDirs: Array.isArray(json.mountedDirs) ? json.mountedDirs : [],
    looseFiles: Array.isArray(json.looseFiles) ? json.looseFiles : [],
  };
}

/** 自动检测并展开文件夹路径，将其平铺展开为其中包含的媒体文件路径列表 */
export async function expandPaths(paths: string[], exts?: string[], recursive = true): Promise<string[]> {
  if (!paths || paths.length === 0) return [];
  try {
    const scanned = await scanPaths(paths, exts, recursive);
    if (scanned.allFiles.length > 0) {
      return scanned.allFiles;
    }
  } catch {
    // fallback below
  }
  const result: string[] = [];
  for (const p of paths) {
    if (!p) continue;
    try {
      const items = await listDirectory(p, exts, recursive);
      if (items && items.length > 0) {
        const subFiles = items.filter((i) => !i.isDir).map((i) => i.path);
        if (subFiles.length > 0) {
          result.push(...subFiles);
          continue;
        }
      }
    } catch {
      // 不是目录或读取出错，保持原路径
    }
    result.push(p);
  }
  return result;
}

/**
 * 从浏览器或 Electron 的 DragEvent.dataTransfer 中智能提取拖入的文件夹与媒体文件真实路径：
 * 1. Electron 下直接通过 webUtils.getPathForFile 拿到绝对路径并递归扫描；
 * 2. 若拖入的是纯文本路径（如从地址栏或 Everything 拖入），自动解析路径并扫描；
 * 3. 网页版浏览器 (Chrome/Edge) 下通过 webkitGetAsEntry 同步捕获目录树样本，交由后端 /api/fs/resolve-dropped 本地极速反查真实路径。
 */
export async function extractDroppedMedia(
  dataTransfer: DataTransfer | null | undefined,
  options: { exts?: string[]; hintDirs?: string[] } = {}
): Promise<ScannedMediaResult> {
  if (!dataTransfer) return { folders: [], allFiles: [] };

  // 必须在同步阶段（任何 await 之前）提取所有 File 路径与 webkitGetAsEntry 句柄
  const directPaths = pathsFromDroppedFiles(dataTransfer.files);
  const droppedText = (() => {
    try {
      return dataTransfer.getData('text/plain') || '';
    } catch {
      return '';
    }
  })();

  const entries: any[] = [];
  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i];
      if (item && typeof (item as any).webkitGetAsEntry === 'function') {
        try {
          const entry = (item as any).webkitGetAsEntry();
          if (entry) entries.push(entry);
        } catch {}
      }
    }
  }
  const fallbackRawFiles = Array.from(dataTransfer.files || []).map((f) => ({
    name: f.name,
    size: f.size,
  }));

  const entriesStrictlyFiles =
    entries.length > 0 && entries.every((entry) => Boolean(entry.isFile) && !entry.isDirectory);

  // 1. Electron 环境已直接拿到真实本地路径（若拖入项全部为文件，强制 filesOnly=true，绝不意外展开目录）
  if (directPaths.length > 0) {
    return scanPaths(directPaths, options.exts, !entriesStrictlyFiles, entriesStrictlyFiles);
  }

  // 2. 检查是否拖入了文本形式的路径（如 D:\素材\文件夹1）
  //    注意：若浏览器已识别到拖拽的是纯文件列表，绝不让第三方文件管理器附带的父目录 text/plain 误触发整夹扫描！
  if (droppedText.trim()) {
    const candidateLines = droppedText
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^["']|["']$/g, ''))
      .filter((l) => /^[a-zA-Z]:[\\/]/.test(l) || l.startsWith('\\\\'));
    const canTrustDroppedText =
      candidateLines.length > 0 &&
      (!entriesStrictlyFiles || candidateLines.length === entries.length);
    if (canTrustDroppedText) {
      const res = await scanPaths(candidateLines, options.exts, !entriesStrictlyFiles, entriesStrictlyFiles);
      if (res.allFiles.length > 0 || res.folders.length > 0) {
        return res;
      }
    }
  }

  // 3. 浏览器环境：递归读取 webkitGetAsEntry 提取每个拖入文件夹的样本文件信息
  const readEntrySamples = async (
    dirEntry: any,
    relPrefix = '',
    outSamples: Array<{ subPath: string; name: string; size: number }> = [],
    depth = 0
  ): Promise<void> => {
    if (depth > 4 || outSamples.length >= 3) return;
    const reader = dirEntry.createReader();
    const readBatch = (): Promise<any[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (batch: any[]) => resolve(batch || []),
          () => resolve([])
        );
      });

    const childDirs: any[] = [];
    while (outSamples.length < 3) {
      const batch = await readBatch();
      if (!batch || batch.length === 0) break;
      for (const child of batch) {
        if (outSamples.length >= 3) break;
        if (child.isFile) {
          const fileObj: File | null = await new Promise((resolve) => {
            child.file((f: File) => resolve(f), () => resolve(null));
          });
          if (fileObj && fileObj.size > 0) {
            const subPath = relPrefix ? `${relPrefix}/${fileObj.name}` : fileObj.name;
            outSamples.push({
              subPath,
              name: fileObj.name,
              size: fileObj.size,
            });
          }
        } else if (child.isDirectory && !String(child.name || '').startsWith('.')) {
          childDirs.push(child);
        }
      }
    }

    for (const subDir of childDirs) {
      if (outSamples.length >= 3) break;
      const nextPrefix = relPrefix ? `${relPrefix}/${subDir.name}` : subDir.name;
      await readEntrySamples(subDir, nextPrefix, outSamples, depth + 1);
    }
  };

  const folderSpecs: Array<{
    name: string;
    samples: Array<{ subPath: string; name: string; size: number }>;
  }> = [];
  const fileSpecs: Array<{ name: string; size: number }> = [];

  if (entries.length > 0) {
    for (const entry of entries) {
      if (entry.isDirectory) {
        const samples: Array<{ subPath: string; name: string; size: number }> = [];
        await readEntrySamples(entry, '', samples, 0);
        folderSpecs.push({
          name: entry.name,
          samples,
        });
      } else if (entry.isFile) {
        const fileObj: File | null = await new Promise((resolve) => {
          entry.file((f: File) => resolve(f), () => resolve(null));
        });
        if (fileObj) {
          fileSpecs.push({ name: fileObj.name, size: fileObj.size });
        }
      }
    }
  } else if (fallbackRawFiles.length > 0) {
    fileSpecs.push(...fallbackRawFiles.filter((f) => f.size > 0));
  }

  if (folderSpecs.length === 0 && fileSpecs.length === 0) {
    return { folders: [], allFiles: [] };
  }

  const res = await fetch(`${API_BASE}/api/fs/resolve-dropped`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      folders: folderSpecs,
      files: fileSpecs,
      hintDirs: options.hintDirs || [],
      exts: options.exts,
    }),
  });
  if (!res.ok) return { folders: [], allFiles: [], mountedDirs: [], looseFiles: [] };
  const json = await res.json();
  return {
    folders: json.folders || [],
    allFiles: json.allFiles || [],
    mountedDirs: Array.isArray(json.mountedDirs) ? json.mountedDirs : [],
    looseFiles: Array.isArray(json.looseFiles) ? json.looseFiles : [],
  };
}

export async function startRenderQueue(params: {
  projectName: string;
  tabId: string;
  project?: Project;
  rowIds?: string[];
  overwrite?: boolean;
  concurrency?: number;
  outputDir?: string;
  includeIndex?: boolean;
  indexFormat?: 'pad3' | 'pad2' | 'num' | 'dot' | 'none';
  startIndex?: number;
  nameSource?: ExportNameSource;
  customTemplate?: string;
  customPrefix?: string;
  customSuffix?: string;
  includeLayoutTag?: boolean;
  dateFormat?: ExportDateFormat;
  scheduleStartDate?: string;
  schedulePerDay?: number;
  maxTitleLength?: number;
  illegalCharMode?: FilenameIllegalCharMode;
  subfolderMode?: ExportSubfolderMode;
  performanceMode?: 'silent' | 'full';
  videoQuality?: 'ultra' | 'high' | 'fast';
  maxFileSizeMB?: number | null;
  autoDateFolder?: boolean;
}): Promise<void> {
  const res = await fetch(`${API_BASE}/api/render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new Error(errData?.message || errData?.error || `HTTP ${res.status}`);
  }
}

export async function getNextDateFolder(baseDir?: string): Promise<{ dirPath: string; folderName: string } | null> {
  try {
    const qs = baseDir ? `?baseDir=${encodeURIComponent(baseDir)}` : '';
    const res = await fetch(`${API_BASE}/api/render/next-folder${qs}`);
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function cancelRenderQueue(jobId?: string): Promise<void> {
  await fetch(`${API_BASE}/api/render/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId, rowId: jobId }),
  });
}

export async function removeQueueItem(jobId: string): Promise<void> {
  await fetch(`${API_BASE}/api/render/remove`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId }),
  });
}

export async function prioritizeQueueItem(jobId: string): Promise<void> {
  await fetch(`${API_BASE}/api/render/prioritize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId }),
  });
}

export async function clearFinishedQueue(): Promise<void> {
  await fetch(`${API_BASE}/api/render/clear-finished`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export async function retryFailedQueue(jobId?: string): Promise<void> {
  await fetch(`${API_BASE}/api/render/retry-failed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId }),
  });
}

export async function getRenderQueueState(): Promise<any> {
  const res = await fetch(`${API_BASE}/api/render/state`);
  if (!res.ok) return null;
  return res.json();
}

export function subscribeQueueEvents(onUpdate: (data: any) => void): () => void {
  const es = new EventSource(`${API_BASE}/api/events`);
  es.addEventListener('queue_update', (e) => {
    try {
      const data = JSON.parse(e.data);
      onUpdate(data);
    } catch {
      // ignore
    }
  });

  return () => {
    es.close();
  };
}

export interface ExcludeFileResult {
  ok: boolean;
  originalPath: string;
  newPath: string;
  fileName: string;
  excludeDir: string;
}

export async function excludeFile(
  filePath: string,
  excludeDirName = '已排除'
): Promise<ExcludeFileResult> {
  const res = await fetch(`${API_BASE}/api/fs/exclude-file`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filePath, excludeDirName }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export interface FluentEmojiSearchItem {
  name: string;
  svgUrl: string;
}

export async function searchFluentEmojis(
  q = '',
  limit = 60
): Promise<{ total: number; items: FluentEmojiSearchItem[] }> {
  const res = await fetch(
    `${API_BASE}/api/stickers/fluent/search?q=${encodeURIComponent(q)}&limit=${limit}`
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function materializeFluentEmoji(
  name: string
): Promise<{ src: string; width: number; height: number }> {
  const res = await fetch(`${API_BASE}/api/stickers/fluent/materialize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export interface FluentAnimatedSearchItem {
  id: string;
  fluentIcon: string;
  emoji: string;
  name: string;
  zhName: string;
  keywords: string[];
  category: 'emotion' | 'faith' | 'gesture' | 'alert';
  staticPreviewUrl: string;
  animPreviewUrl: string;
  cached: boolean;
}

export async function listFluentAnimatedEmojis(
  q = '',
  category = 'all'
): Promise<{ items: FluentAnimatedSearchItem[] }> {
  const res = await fetch(
    `${API_BASE}/api/stickers/fluent-anim/list?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}`
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function materializeFluentAnimatedEmoji(
  id: string
): Promise<{ src: string; width: number; height: number; isAnimated: boolean }> {
  const res = await fetch(`${API_BASE}/api/stickers/fluent-anim/materialize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export interface IconifySearchItem {
  id: string;
  prefix: string;
  name: string;
  previewUrl: string;
}

export async function searchIconifyIcons(
  q = '',
  prefix = 'all',
  limit = 48
): Promise<{ items: IconifySearchItem[]; offlineFallback: boolean }> {
  const res = await fetch(
    `${API_BASE}/api/stickers/iconify/search?q=${encodeURIComponent(q)}&prefix=${encodeURIComponent(prefix)}&limit=${limit}`
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function materializeIconifyIcon(
  id: string
): Promise<{ src: string; width: number; height: number }> {
  const res = await fetch(`${API_BASE}/api/stickers/iconify/materialize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return res.json();
}

/* ---------- 素材重新关联 ---------- */

/** 批量检查路径是否存在，返回失效（不存在）的路径 */
export async function checkPathsExist(paths: string[]): Promise<string[]> {
  if (paths.length === 0 || typeof window === 'undefined') return [];
  const res = await fetch(`${API_BASE}/api/fs/exists`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return Array.isArray(json.missing) ? json.missing : [];
}

export interface RelinkSearchResult {
  files: Record<string, string[]>;
  dirs: Record<string, string[]>;
  scannedDirs: number;
  truncated: boolean;
}

/** 在新挂载的文件夹中按文件名 / 文件夹名查找候选位置 */
export async function relinkSearch(
  roots: string[],
  names: string[],
  dirNames: string[]
): Promise<RelinkSearchResult> {
  const res = await fetch(`${API_BASE}/api/fs/relink-search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roots, names, dirNames }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return {
    files: json.files || {},
    dirs: json.dirs || {},
    scannedDirs: json.scannedDirs || 0,
    truncated: Boolean(json.truncated),
  };
}

/* ---------- 软件版本与更新通道 ---------- */

export interface AppUpdateStatus {
  state: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'extracting' | 'ready' | 'error';
  message: string;
  percent: number;
  downloadedBytes?: number;
  totalBytes?: number;
  targetVersion?: string;
  isBeta?: boolean;
  isDowngrade?: boolean;
  releaseNotes?: string;
  checkedAt?: string;
}

export interface AppUpdateInfo {
  version: string;
  isBeta: boolean;
  channel: UpdateChannel;
  repo: string;
  status: AppUpdateStatus;
  pendingUpdate: ResolvedReleaseInfo | null;
  history: HistoryReleaseEntry[];
}

export interface CheckUpdateResult {
  ok: boolean;
  error?: string;
  currentVersion: string;
  channel: UpdateChannel;
  hasUpdate: boolean;
  update: ResolvedReleaseInfo | null;
  history: HistoryReleaseEntry[];
  status: AppUpdateStatus;
}

export async function fetchUpdateInfo(): Promise<AppUpdateInfo> {
  const res = await fetch(`${API_BASE}/api/update/info`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function saveUpdateChannel(channel: UpdateChannel): Promise<{ ok: boolean; channel: UpdateChannel }> {
  const res = await fetch(`${API_BASE}/api/update/channel`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function checkAppUpdates(channel?: UpdateChannel): Promise<CheckUpdateResult> {
  const res = await fetch(`${API_BASE}/api/update/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(channel ? { channel } : {}),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchAppUpdateStatus(): Promise<AppUpdateStatus> {
  const res = await fetch(`${API_BASE}/api/update/status`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function applyAppUpdate(): Promise<{
  ok: boolean;
  version?: string;
  copiedCount?: number;
  error?: string;
  htmlUrl?: string;
  status?: AppUpdateStatus;
}> {
  const res = await fetch(`${API_BASE}/api/update/apply`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchHistoryReleases(
  refresh = false
): Promise<{ ok: boolean; error?: string; releases: HistoryReleaseEntry[] }> {
  const qs = refresh ? '?refresh=1' : '';
  const res = await fetch(`${API_BASE}/api/update/releases${qs}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchMediaGenderCache(): Promise<Record<string, MediaGenderEntry>> {
  const res = await fetch(`${API_BASE}/api/media-gender`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.entries || {};
}

export async function saveMediaGenderEntries(
  entries: Record<string, Partial<MediaGenderEntry>>
): Promise<Record<string, MediaGenderEntry>> {
  const res = await fetch(`${API_BASE}/api/media-gender`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entries }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.entries || {};
}

export interface SubtitleTranscriptResponse {
  ok: boolean;
  cached?: boolean;
  provider?: string;
  words: Array<{ word: string; start: number; end: number }>;
  error?: string;
}

export async function fetchCachedSubtitles(
  videoPath: string
): Promise<SubtitleTranscriptResponse> {
  const res = await fetch(
    `${API_BASE}/api/subtitles/cache?path=${encodeURIComponent(videoPath)}`
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function transcribeVideoSubtitles(
  videoPath: string,
  opts?: { force?: boolean }
): Promise<SubtitleTranscriptResponse> {
  const res = await fetch(`${API_BASE}/api/subtitles/transcribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: videoPath, force: Boolean(opts?.force) }),
  });
  const json = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `HTTP ${res.status}`);
  }
  return json;
}

export async function testGladiaApiKey(apiKey: string): Promise<{
  ok: boolean;
  latencyMs?: number;
  error?: string;
}> {
  const res = await fetch(`${API_BASE}/api/subtitles/test-gladia`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey }),
  });
  return res.json();
}
