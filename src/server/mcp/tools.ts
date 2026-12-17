import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { nanoid } from 'nanoid';
import {
  BUILTIN_PRESETS,
  createDefaultProject,
  createEmptyRow,
} from '../../shared/defaults.js';
import { buildFfmpegArgs } from '../../shared/ffmpeg-args.js';
import { BUILTIN_GRID_PRESETS } from '../../shared/layout.js';
import { sanitizeAndMigrateProject } from '../../shared/migrate.js';
import {
  cleanTitleFromFilename,
  ensureQuestionPunctuation,
  sanitizeFilename,
} from '../../shared/naming.js';
import { collectActiveTracePrefixes } from '../../shared/watermark-trace.js';
import { resolveRow } from '../../shared/resolve.js';
import { getRowLayers } from '../../shared/row-layers.js';
import type {
  CanvasRatio,
  Framing,
  Layer,
  MediaLayer,
  Preset,
  Project,
  Row,
  TabLayout,
} from '../../shared/types.js';

type TaskTab = Project['tabs'][number];
import { resolveMediaDiskPath } from '../routes/media.js';
import { validateBinaryPath } from '../routes/settings.js';
import { materializeFluentEmoji, searchFluentNames } from '../routes/stickers.js';
import { isUnsafePathInput, safeJsonPath } from '../security.js';
import { probeFiles } from '../services/probe.js';
import { emitProjectUpdated } from '../services/projectEvents.js';
import { cacheDir, dataDir, getSettings, rootDir } from '../services/storage.js';

export interface McpTextContent {
  type: 'text';
  text: string;
}

export interface McpImageContent {
  type: 'image';
  data: string;
  mimeType: string;
}

export type McpToolContent = McpTextContent | McpImageContent;

export interface McpToolResult {
  content: McpToolContent[];
  isError?: boolean;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpRuntimeContext {
  projectsDir?: string;
  presetsDir?: string;
  gridPresetsDir?: string;
  previewCacheDir?: string;
}

function getDirs(ctx?: McpRuntimeContext) {
  return {
    projectsDir: ctx?.projectsDir || path.join(dataDir, 'projects'),
    presetsDir: ctx?.presetsDir || path.join(dataDir, 'presets'),
    gridPresetsDir: ctx?.gridPresetsDir || path.join(dataDir, 'grid-presets'),
    previewCacheDir: ctx?.previewCacheDir || path.join(cacheDir, 'mcp-previews'),
  };
}

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripDangerousKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) continue;
    clean[key] = obj[key];
  }
  return clean;
}

const ALLOWED_MCP_MEDIA_EXTS = new Set([
  '.png',
  '.apng',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.svg',
  '.avif',
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
]);

function validateMcpMediaSrc(rawSrc: string): string | null {
  const trimmed = rawSrc.trim().replace(/^"+|"+$/g, '').trim();
  if (!trimmed || /[\x00-\x1F]/.test(trimmed)) return null;
  if (/^(\\\\|\/\/)/.test(trimmed)) return null;
  const ext = path.extname(trimmed).toLowerCase();
  if (!ALLOWED_MCP_MEDIA_EXTS.has(ext)) return null;
  return trimmed;
}

function validateMcpOutputDir(rawDir: string): string | null {
  const trimmed = rawDir.trim().replace(/^"+|"+$/g, '').trim();
  if (!trimmed || /[\x00-\x1F]/.test(trimmed)) return null;
  if (/^(\\\\|\/\/)/.test(trimmed)) return null;
  return path.resolve(trimmed);
}

const MAX_MCP_BATCH_LAYERS = 500;
const MAX_MCP_CONTACT_SHEET_GROUPS = 60;

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function loadAllPresets(presetsDir: string): Preset[] {
  const presets: Preset[] = [...BUILTIN_PRESETS];
  if (fs.existsSync(presetsDir)) {
    for (const f of fs.readdirSync(presetsDir).filter((x) => x.endsWith('.json'))) {
      try {
        const p = JSON.parse(fs.readFileSync(path.join(presetsDir, f), 'utf8')) as Preset;
        if (p?.id && !presets.some((b) => b.id === p.id)) presets.push(p);
      } catch {
        // ignore broken preset file
      }
    }
  }
  return presets;
}

function listProjectFiles(projectsDir: string) {
  ensureDir(projectsDir);
  return fs
    .readdirSync(projectsDir)
    .filter((f) => f.endsWith('.json'))
    .map((file) => {
      const full = path.join(projectsDir, file);
      const stat = fs.statSync(full);
      let name = path.basename(file, '.json');
      let tabCount = 0;
      let rowCount = 0;
      try {
        const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as Project;
        name = parsed.name || name;
        tabCount = parsed.tabs?.length || 0;
        rowCount = parsed.tabs?.reduce((acc, t) => acc + (t.rows?.length || 0), 0) || 0;
      } catch {
        // ignore
      }
      return {
        id: path.basename(file, '.json'),
        name,
        filePath: full,
        tabCount,
        rowCount,
        updatedAt: stat.mtime.toISOString(),
        mtimeMs: stat.mtimeMs,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function resolveProjectFile(
  projectsDir: string,
  projectName?: string
): { projectId: string; filePath: string; project: Project } {
  ensureDir(projectsDir);
  if (projectName && projectName.trim()) {
    const clean = projectName.trim();
    const direct = safeJsonPath(projectsDir, clean);
    if (!direct) {
      throw new Error(`非法的工程名称: ${clean}`);
    }
    if (fs.existsSync(direct)) {
      const raw = JSON.parse(fs.readFileSync(direct, 'utf8'));
      return {
        projectId: path.basename(direct, '.json'),
        filePath: direct,
        project: sanitizeAndMigrateProject(raw),
      };
    }
    // 允许按工程内部 display name 匹配
    const all = listProjectFiles(projectsDir);
    const byName = all.find((p) => p.name === clean);
    if (byName) {
      const raw = JSON.parse(fs.readFileSync(byName.filePath, 'utf8'));
      return {
        projectId: byName.id,
        filePath: byName.filePath,
        project: sanitizeAndMigrateProject(raw),
      };
    }
    throw new Error(`未找到工程: ${clean}`);
  }

  // 未指定工程名：自动选取最近修改的工程
  const all = listProjectFiles(projectsDir);
  if (all.length === 0) {
    const def = createDefaultProject('默认工程');
    const filePath = path.join(projectsDir, 'default.json');
    fs.writeFileSync(filePath, JSON.stringify(def, null, 2), 'utf8');
    return { projectId: 'default', filePath, project: def };
  }
  const latest = all[0];
  const raw = JSON.parse(fs.readFileSync(latest.filePath, 'utf8'));
  return {
    projectId: latest.id,
    filePath: latest.filePath,
    project: sanitizeAndMigrateProject(raw),
  };
}

function saveProjectAndNotify(
  filePath: string,
  projectId: string,
  project: Project,
  summary: string
): void {
  const sanitized = sanitizeAndMigrateProject(project);
  fs.writeFileSync(filePath, JSON.stringify(sanitized, null, 2), 'utf8');
  emitProjectUpdated(sanitized.name || projectId, 'mcp', summary);
}

function findTab(project: Project, tabId?: string): TaskTab {
  if (!project.tabs || project.tabs.length === 0) {
    throw new Error('工程内没有任何任务标签页');
  }
  if (tabId) {
    const found = project.tabs.find((t) => t.id === tabId || t.name === tabId);
    if (!found) throw new Error(`未找到标签页: ${tabId}`);
    return found;
  }
  return project.tabs[0];
}

function findRow(tab: TaskTab, rowId?: string, rowIndex?: number): { row: Row; index: number } {
  if (rowId) {
    const idx = tab.rows.findIndex((r) => r.id === rowId);
    if (idx >= 0) return { row: tab.rows[idx], index: idx };
    throw new Error(`在标签页「${tab.name}」中未找到任务 rowId=${rowId}`);
  }
  if (typeof rowIndex === 'number' && Number.isFinite(rowIndex)) {
    const idx = Math.round(rowIndex) - 1; // 1-based 序号
    if (idx >= 0 && idx < tab.rows.length) return { row: tab.rows[idx], index: idx };
    throw new Error(`任务序号 #${rowIndex} 超出范围（共 ${tab.rows.length} 条）`);
  }
  if (tab.rows.length === 0) throw new Error(`标签页「${tab.name}」为空`);
  return { row: tab.rows[0], index: 0 };
}

function syncCustomTitleLayers(row: Row, nextTitle: string): void {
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

function baseNameOf(p?: string | null): string {
  if (!p) return '';
  return p.split(/[\\/]/).pop() || p;
}

const VALID_LAYOUTS = new Set<TabLayout>(['single', 'split2', 'split3', 'duet', 'pip', 'grid']);
const VALID_RATIOS = new Set<CanvasRatio>(['9:16', '4:5', '1:1', '16:9']);

function mergeFraming(base: Framing | undefined, patch: unknown): Framing | undefined {
  if (!patch || typeof patch !== 'object') return base;
  const p = patch as Record<string, unknown>;
  const next: Framing = {
    focusX: base?.focusX ?? null,
    focusY: base?.focusY ?? null,
    zoom: base?.zoom ?? null,
  };
  if (typeof p.focusX === 'number' && Number.isFinite(p.focusX)) {
    next.focusX = Math.max(0, Math.min(100, Math.round(p.focusX)));
  }
  if (typeof p.focusY === 'number' && Number.isFinite(p.focusY)) {
    next.focusY = Math.max(0, Math.min(100, Math.round(p.focusY)));
  }
  if (typeof p.zoom === 'number' && Number.isFinite(p.zoom)) {
    next.zoom = Math.max(1, Math.min(3, Math.round(p.zoom * 100) / 100));
  }
  return next;
}

function sanitizeRowMediaSlotPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (isUnsafePathInput(trimmed)) {
    throw new Error('素材路径不允许使用网络共享路径 (UNC) 或控制字符');
  }
  return trimmed;
}

function applyRowPatch(row: Row, patch: Record<string, unknown>, tracePrefixes?: string[]): void {
  const nextLong = sanitizeRowMediaSlotPath(patch.longVideo);
  if (nextLong !== null && nextLong !== row.longVideo) {
    row.longVideo = nextLong;
    row.duration = null;
    if (nextLong) {
      const clean =
        cleanTitleFromFilename(
          nextLong,
          tracePrefixes && tracePrefixes.length > 0 ? { tracePrefixes } : undefined
        ) || baseNameOf(nextLong).replace(/\.[^.]+$/, '');
      if (clean) {
        if (patch.exportName === undefined) row.exportName = sanitizeFilename(clean);
        if (patch.title === undefined) {
          row.texts = { ...row.texts, title: clean };
          syncCustomTitleLayers(row, clean);
        }
      }
    }
  }
  const nextShortLoop = sanitizeRowMediaSlotPath(patch.shortLoop);
  if (nextShortLoop !== null) row.shortLoop = nextShortLoop;
  const nextShortRight = sanitizeRowMediaSlotPath(patch.shortLoopRight);
  if (nextShortRight !== null) row.shortLoopRight = nextShortRight;
  const nextShort3 = sanitizeRowMediaSlotPath(patch.shortLoop3);
  if (nextShort3 !== null) row.shortLoop3 = nextShort3;
  const nextShort4 = sanitizeRowMediaSlotPath(patch.shortLoop4);
  if (nextShort4 !== null) row.shortLoop4 = nextShort4;
  const nextShort5 = sanitizeRowMediaSlotPath(patch.shortLoop5);
  if (nextShort5 !== null) row.shortLoop5 = nextShort5;
  const nextShort6 = sanitizeRowMediaSlotPath(patch.shortLoop6);
  if (nextShort6 !== null) row.shortLoop6 = nextShort6;
  const nextShort7 = sanitizeRowMediaSlotPath(patch.shortLoop7);
  if (nextShort7 !== null) row.shortLoop7 = nextShort7;
  const nextShort8 = sanitizeRowMediaSlotPath(patch.shortLoop8);
  if (nextShort8 !== null) row.shortLoop8 = nextShort8;
  const nextShort9 = sanitizeRowMediaSlotPath(patch.shortLoop9);
  if (nextShort9 !== null) row.shortLoop9 = nextShort9;
  const nextBgm = sanitizeRowMediaSlotPath(patch.bgm);
  if (nextBgm !== null) row.bgm = nextBgm;

  if (typeof patch.title === 'string') {
    row.texts = { ...row.texts, title: patch.title };
    syncCustomTitleLayers(row, patch.title);
  }
  if (typeof patch.exportName === 'string') {
    row.exportName = sanitizeFilename(patch.exportName);
  }
  if (typeof patch.presetId === 'string') {
    row.presetId = patch.presetId;
  }
  if (typeof patch.layout === 'string' && VALID_LAYOUTS.has(patch.layout as TabLayout)) {
    row.layout = patch.layout as TabLayout;
  } else if (patch.layout === null) {
    row.layout = null;
  }
  if (typeof patch.canvasRatio === 'string' && VALID_RATIOS.has(patch.canvasRatio as CanvasRatio)) {
    row.canvasRatio = patch.canvasRatio as CanvasRatio;
    row.canvasWidth = null;
    row.canvasHeight = null;
  } else if (patch.canvasRatio === null) {
    row.canvasRatio = null;
  }
  if (typeof patch.splitY === 'number' && Number.isFinite(patch.splitY)) {
    row.splitY = Math.max(0.15, Math.min(0.85, patch.splitY));
  }
  if (patch.longPosition === 'top' || patch.longPosition === 'bottom') {
    row.longPosition = patch.longPosition;
  }
  if (typeof patch.duetWindowY === 'number' && Number.isFinite(patch.duetWindowY)) {
    row.duetWindowY = Math.max(0, Math.round(patch.duetWindowY));
  }
  if (typeof patch.duetWindowH === 'number' && Number.isFinite(patch.duetWindowH)) {
    row.duetWindowH = Math.max(200, Math.round(patch.duetWindowH));
  }
  if (typeof patch.duetSplitX === 'number' && Number.isFinite(patch.duetSplitX)) {
    row.duetSplitX = Math.max(0.1, Math.min(0.9, patch.duetSplitX));
  }
  if (typeof patch.duetSwapVideos === 'boolean') row.duetSwapVideos = patch.duetSwapVideos;
  if (
    patch.duetBgSource === 'main' ||
    patch.duetBgSource === 'sub' ||
    patch.duetBgSource === 'color' ||
    patch.duetBgSource === 'left' ||
    patch.duetBgSource === 'right'
  ) {
    row.duetBgSource = patch.duetBgSource;
  }
  if (typeof patch.duetBgColor === 'string') row.duetBgColor = patch.duetBgColor;

  if (patch.gridWindowY === null) row.gridWindowY = null;
  else if (typeof patch.gridWindowY === 'number' && Number.isFinite(patch.gridWindowY)) {
    row.gridWindowY = Math.max(0, Math.round(patch.gridWindowY));
  }
  if (patch.gridWindowH === null) row.gridWindowH = null;
  else if (typeof patch.gridWindowH === 'number' && Number.isFinite(patch.gridWindowH)) {
    row.gridWindowH = Math.max(200, Math.round(patch.gridWindowH));
  }

  if (patch.longFraming) row.longFraming = mergeFraming(row.longFraming, patch.longFraming)!;
  if (patch.shortFraming) row.shortFraming = mergeFraming(row.shortFraming, patch.shortFraming)!;
  if (patch.shortRightFraming) row.shortRightFraming = mergeFraming(row.shortRightFraming, patch.shortRightFraming);
  if (patch.short3Framing) row.short3Framing = mergeFraming(row.short3Framing, patch.short3Framing);
  if (patch.short4Framing) row.short4Framing = mergeFraming(row.short4Framing, patch.short4Framing);
  if (patch.short5Framing) row.short5Framing = mergeFraming(row.short5Framing, patch.short5Framing);
  if (patch.short6Framing) row.short6Framing = mergeFraming(row.short6Framing, patch.short6Framing);
  if (patch.short7Framing) row.short7Framing = mergeFraming(row.short7Framing, patch.short7Framing);
  if (patch.short8Framing) row.short8Framing = mergeFraming(row.short8Framing, patch.short8Framing);
  if (patch.short9Framing) row.short9Framing = mergeFraming(row.short9Framing, patch.short9Framing);

  if (typeof patch.longVolume === 'number' && Number.isFinite(patch.longVolume)) {
    row.longVolume = Math.max(0, Math.min(2, patch.longVolume));
  }
  if (typeof patch.shortVolume === 'number' && Number.isFinite(patch.shortVolume)) {
    row.shortVolume = Math.max(0, Math.min(2, patch.shortVolume));
  }
}

function jsonText(data: unknown): McpToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

function errorResult(message: string): McpToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** 渲染单帧预览 JPEG（复用与正式导出 100% 相同的 resolveRow + buildFfmpegArgs 管线） */
async function renderPreviewFrameJpeg(
  row: Row,
  rowIndex: number,
  project: Project,
  tab: TaskTab,
  presets: Preset[],
  previewCacheDir: string,
  timeSec: number,
  includeOverlays: boolean,
  previewWidth: number
): Promise<{ jpegPath: string; width: number; height: number; specSummary: Record<string, unknown> }> {
  ensureDir(previewCacheDir);

  const mediaPaths = [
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
  ].filter((p): p is string => Boolean(p && p.trim()));

  const probeMap = await probeFiles(mediaPaths);
  const spec = resolveRow(row, rowIndex + 1, project, presets, probeMap, undefined, tab.layout, tab.gridLayout);

  const safeTime = Math.max(0, Math.min(Math.max(0, spec.duration - 0.1), timeSec));
  // 截取极短片段用于快速出单帧
  spec.duration = Math.max(0.5, Number((safeTime + 0.25).toFixed(2)));

  const stillPaths: Record<string, string> = {};
  const stillCrops: Record<string, { x: number; y: number; w: number; h: number }> = {};
  if (includeOverlays) {
    const { rasterizeSvgToPng, renderCardStill } = await import('../services/stills.js');
    for (const layer of spec.layers) {
      if (layer.type === 'media' && layer.src) {
        const resolvedDisk = resolveMediaDiskPath(layer.src);
        const relDisk = path.resolve(rootDir, layer.src);
        if (fs.existsSync(resolvedDisk)) layer.src = resolvedDisk;
        else if (fs.existsSync(relDisk)) layer.src = relDisk;
        if (/\.svg$/i.test(layer.src) && fs.existsSync(layer.src)) {
          const rw = Math.max(256, Math.round((layer.w || 256) * 2));
          const rh = Math.max(256, Math.round((layer.h || 256) * 2));
          layer.src = await rasterizeSvgToPng(layer.src, rw, rh);
        }
      }
    }
    const visibleTextLayers = spec.layers.filter(
      (l) =>
        (l.type === 'textCard' || l.type === 'waCard') &&
        l.enabled !== false &&
        safeTime >= l.start &&
        safeTime <= l.end
    );
    const rendered = await Promise.all(
      visibleTextLayers.map(async (layer) => {
        const res = await renderCardStill(layer as any, layer.text, spec.width, spec.height);
        return { id: layer.id, filePath: res.filePath, crop: res.crop };
      })
    );
    for (const r of rendered) {
      stillPaths[r.id] = r.filePath;
      if (r.crop) {
        stillCrops[r.id] = r.crop;
      }
    }
  } else {
    spec.layers = [];
  }

  const fullArgs = buildFfmpegArgs(spec, {
    encoder: 'libx264',
    stillPaths,
    stillCrops,
  });

  const fcIdx = fullArgs.indexOf('-filter_complex');
  if (fcIdx < 0 || fcIdx + 1 >= fullArgs.length) {
    throw new Error('未能构建预览滤镜图');
  }

  // 仅保留所有 -i 输入及 -filter_complex，在 [vout] 后接单帧裁切与缩放，并把 [aout] 接到 anullsink 避免未连接音频 pad 报错
  const rawInputArgs = fullArgs.slice(0, fcIdx);
  const cleanedInputArgs: string[] = [];
  for (let i = 0; i < rawInputArgs.length; i++) {
    if (rawInputArgs[i] === '-y') continue;
    if (rawInputArgs[i] === '-progress') {
      i++; // skip 'pipe:1'
      continue;
    }
    cleanedInputArgs.push(rawInputArgs[i]);
  }
  const rawFilter = fullArgs[fcIdx + 1];
  const scaleW = Math.max(240, Math.min(1080, Math.round(previewWidth / 2) * 2));
  const audioSinkSuffix = rawFilter.includes('[aout]') ? ';[aout]anullsink' : '';
  const frameFilter = `${rawFilter};[vout]trim=start=${safeTime.toFixed(3)}:duration=0.1,setpts=PTS-STARTPTS,scale=${scaleW}:-2[vprev]${audioSinkSuffix}`;
  const jpegPath = path.join(previewCacheDir, `prev_${row.id}_${Date.now()}_${nanoid(4)}.jpg`);

  const previewArgs = [
    '-y',
    ...cleanedInputArgs,
    '-filter_complex',
    frameFilter,
    '-map',
    '[vprev]',
    '-an',
    '-frames:v',
    '1',
    '-q:v',
    '3',
    jpegPath,
  ];

  const settings = getSettings();
  const ffCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg');
  if (!ffCheck.ok) {
    throw new Error(ffCheck.error);
  }
  const ffmpegBin = ffCheck.resolved;
  await new Promise<void>((resolve, reject) => {
    const proc = spawn(ffmpegBin, previewArgs, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {}
      reject(new Error('预览帧渲染超时 (30s)'));
    }, 30000);
    proc.stderr?.on('data', (d) => {
      stderr += d.toString();
      if (stderr.length > 4096) stderr = stderr.slice(-4096);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(jpegPath) && fs.statSync(jpegPath).size > 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg 预览帧渲染失败 (code ${code}): ${stderr.slice(-600)}`));
      }
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  return {
    jpegPath,
    width: spec.width,
    height: spec.height,
    specSummary: {
      rowId: row.id,
      rowIndex: rowIndex + 1,
      timeSec: safeTime,
      layout: spec.layout,
      canvas: `${spec.width}x${spec.height}`,
      gridWindow: spec.gridWindow || null,
      duet: spec.duet || null,
      layers: spec.layers.map((l) => ({
        id: l.id,
        name: l.name,
        type: l.type,
        x: l.x,
        y: l.y,
        w: l.w,
        h: l.h,
        start: l.start,
        end: l.end,
        visibleAtTime: l.enabled !== false && safeTime >= l.start && safeTime <= l.end,
      })),
    },
  };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'list_projects',
    description: '列出 Split Studio 本地所有工程（名称、标签页数量、任务数、最近更新时间）。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_project_summary',
    description: '获取指定工程（省略时自动取最近编辑的工程）的所有标签页及任务摘要列表。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string', description: '工程名或文件名（不含 .json）；省略则读取最新工程' },
        tabId: { type: 'string', description: '可选，只返回指定标签页 ID 或名称的任务' },
      },
    },
  },
  {
    name: 'get_task_detail',
    description: '查看单个任务的完整配置与解析后的画布尺寸、视窗区域和所有覆层图层坐标/文案/号码。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string', description: '工程名，省略则取最新工程' },
        tabId: { type: 'string', description: '标签页 ID 或名称，省略则取首个标签页' },
        rowId: { type: 'string', description: '任务行 ID' },
        rowIndex: { type: 'number', description: '任务序号（从 1 开始），与 rowId 二选一' },
      },
    },
  },
  {
    name: 'create_task',
    description: '在指定标签页新增一条视频任务；填入主视频路径时会自动提取标题与安全导出名。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        longVideo: { type: 'string', description: '主视频本地绝对路径' },
        shortLoop: { type: 'string', description: '副视频 1 本地绝对路径' },
        title: { type: 'string', description: '自定义标题文字（省略则自动从主视频名提取）' },
        layout: { type: 'string', enum: ['single', 'split2', 'split3', 'duet', 'pip', 'grid'] },
        canvasRatio: { type: 'string', enum: ['9:16', '4:5', '1:1', '16:9'] },
        presetId: { type: 'string', description: '覆层预设 ID' },
      },
    },
  },
  {
    name: 'update_task',
    description:
      '精准修改单个任务的排版、比例、主/副视频路径、标题、导出名、视窗位置高度、各槽位取景焦点/缩放或音量。修改后若界面已打开会自动热刷新。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        rowId: { type: 'string' },
        rowIndex: { type: 'number', description: '1-based 任务序号' },
        patch: {
          type: 'object',
          description: '要更新的字段集合（如 title, exportName, longVideo, shortLoop, layout, canvasRatio, splitY, duetWindowY, duetWindowH, gridWindowY, gridWindowH, duetBgSource, duetBgColor, longFraming, shortFraming 等）',
        },
      },
      required: ['patch'],
    },
  },
  {
    name: 'batch_update_tasks',
    description:
      '批量修改多行任务：支持统一改排版/画幅/预设、批量替换邀约卡号码（waPhones）或一键智能补全英文标题问号与标点（punctuateTitles）。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        rowIds: { type: 'array', items: { type: 'string' }, description: '目标任务 ID 列表；省略或为空表示该标签页全部任务' },
        patch: { type: 'object', description: '批量应用到每行的任务字段补丁（同 update_task.patch）' },
        waPhones: { type: 'string', description: '批量替换所有邀约卡（waCard）的联系号码（多号码用 \\n 分隔）' },
        punctuateTitles: { type: 'boolean', description: '为 true 时自动为每行英文标题智能补全问号与标点' },
      },
    },
  },
  {
    name: 'update_task_layer',
    description:
      '精准修改某个任务的单个覆层（标题卡 textCard / 邀约卡 waCard / 贴纸 media）的位置、尺寸、字号、文案、号码、显隐或时间段；自动转为该行独立覆层，不污染全局预设。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        rowId: { type: 'string' },
        rowIndex: { type: 'number' },
        layerId: { type: 'string', description: '目标图层 ID（可通过 get_task_detail 获取）' },
        layerType: { type: 'string', enum: ['textCard', 'waCard', 'media'], description: '未提供 layerId 时按类型匹配首个图层' },
        patch: {
          type: 'object',
          description: '图层属性补丁（如 x, y, w, h, enabled, start, end, opacity, anchor, anchorOffsetY, defaultText, phones, fixedText, font: { size } 等）',
        },
      },
      required: ['patch'],
    },
  },
  {
    name: 'search_stickers',
    description:
      '搜索内置离线免版权 Fluent Emoji 表情库（MIT 协议，100% 离线可用，支持中英文关键词，如 "cry"、"哭"、"shock"、"pray"、"fire"、"heart"、"cross"）。返回的 name 可直接传给 add_task_layer 的 fluentEmoji 参数。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索关键词（可为空，空则返回精选常用表情）' },
        limit: { type: 'number', description: '最大返回条数（1~100，默认 30）' },
      },
    },
  },
  {
    name: 'add_task_layer',
    description:
      '为指定任务新增一个独立贴纸 / Emoji 媒体覆层（自动将当前预设图层克隆为该行专属 customLayers，不污染全局预设）。支持通过 fluentEmoji 直接从离线 Fluent Emoji 库落盘插入，或传入本地图片/GIF/透明视频路径 src。坐标 x/y 为 1080×1920 画布坐标系左上角像素。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        rowId: { type: 'string' },
        rowIndex: { type: 'number' },
        fluentEmoji: {
          type: 'string',
          description: '离线 Fluent Emoji 图标名（如 loudly-crying-face、face-screaming-in-fear、folded-hands、fire、broken-heart），自动缓存为本地 SVG 并挂载',
        },
        src: { type: 'string', description: '本地图片/SVG/GIF/视频贴纸路径（与 fluentEmoji 二选一）' },
        name: { type: 'string', description: '图层名称（可选）' },
        x: { type: 'number', description: '左上角 X 坐标（1080 宽画布坐标系，默认水平居中）' },
        y: { type: 'number', description: '左上角 Y 坐标（1920 高画布坐标系，默认垂直居中）' },
        w: { type: 'number', description: '宽度像素（默认 200）' },
        h: { type: 'number', description: '高度像素（默认同 w）' },
        opacity: { type: 'number', description: '不透明度 0~1（默认 1）' },
        rotation: { type: 'number', description: '旋转角度（默认 0）' },
        start: { type: 'number', description: '出现起始秒（默认 0；若 syncTitleTiming=true 且未指定，自动跟随标题卡起始时间）' },
        end: { type: ['number', 'null'], description: '消失结束秒（null 表示到结尾；若 syncTitleTiming=true 且未指定，自动跟随标题卡消失时间如 8s）' },
        syncTitleTiming: { type: 'boolean', description: '为 true 时自动跟随当前任务标题卡的出现/消失时间（如 0~8s），避免后续与邀约卡冲突' },
        fadeIn: { type: 'number', description: '淡入秒数（默认 0，首帧即清晰可见）' },
        fadeOut: { type: 'number', description: '淡出秒数（默认 0）' },
        flipH: { type: 'boolean', description: '是否水平翻转（默认 false）' },
        flipV: { type: 'boolean', description: '是否垂直翻转（默认 false）' },
        insertIndex: { type: 'number', description: '可选，插入到图层栈中的索引位置（默认追加到最顶层）' },
      },
    },
  },
  {
    name: 'batch_add_task_layers',
    description:
      '一次调用批量为多条任务（如整页 50 条）添加贴纸 / Emoji 覆层，只做 1 次落盘和 1 次界面 SSE 刷新；支持 syncTitleTiming=true 自动与每条任务的标题卡同步消失时间（如 0~8s），以及 replaceByNamePrefix 幂等替换旧贴纸。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        syncTitleTiming: { type: 'boolean', description: '默认 true：未单独指定 start/end 时，自动继承该行标题卡（textCard）的起止时间（如 0~8s）' },
        replaceByNamePrefix: { type: 'string', description: '可选，先删除该行名称以此开头的旧 media 图层，便于反复微调不叠加重复贴纸' },
        items: {
          type: 'array',
          description: '每条任务的贴纸规格列表',
          items: {
            type: 'object',
            properties: {
              rowId: { type: 'string' },
              rowIndex: { type: 'number' },
              fluentEmoji: { type: 'string' },
              src: { type: 'string' },
              name: { type: 'string' },
              x: { type: 'number' },
              y: { type: 'number' },
              w: { type: 'number' },
              h: { type: 'number' },
              rotation: { type: 'number' },
              opacity: { type: 'number' },
              start: { type: 'number' },
              end: { type: ['number', 'null'] },
              fadeIn: { type: 'number' },
              fadeOut: { type: 'number' },
            },
          },
        },
      },
      required: ['items'],
    },
  },
  {
    name: 'delete_task_layer',
    description: '删除指定任务中的某个覆层（按 layerId 或 name 匹配），自动保存并同步到界面。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        rowId: { type: 'string' },
        rowIndex: { type: 'number' },
        layerId: { type: 'string', description: '要删除的图层 ID' },
        name: { type: 'string', description: '未提供 layerId 时按名称精确匹配删除' },
      },
    },
  },
  {
    name: 'list_presets',
    description: '列出所有可用的覆层模板预设（内置 + 自定义）及多格排版预设（内置 + 自定义）。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string', description: '可选，附带返回该工程保存的自定义多格排版预设' },
      },
    },
  },
  {
    name: 'render_preview_frame',
    description:
      '渲染指定任务在某秒（timeSec）的真实画面 JPEG 并直接以图片返回，用于视觉审核排版、标题是否压脸、邀约卡是否出框等。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        rowId: { type: 'string' },
        rowIndex: { type: 'number' },
        timeSec: { type: 'number', description: '截取时间点（秒），默认 1.0' },
        includeOverlays: { type: 'boolean', description: '是否叠加标题卡/邀约卡/贴纸（默认 true；false 可毫秒级仅预览底层分屏画面）' },
        width: { type: 'number', description: '返回图片宽度（像素 240~1080，默认 540）' },
      },
    },
  },
  {
    name: 'render_contact_sheet',
    description:
      '【高省算力视觉审图】将多条任务（默认全页）按「主视频 + 布局 + 画幅 + 标题框」自动去重，把所有唯一构图用 FFmpeg 拼成 1 张低带宽拼图 JPEG 一次返回，并附带每个格子对应的全部行号、标题与标题卡起止时间/坐标，大幅减少重复看图消耗。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        rowIndices: { type: 'array', items: { type: 'number' }, description: '1-based 行号列表；省略则覆盖该标签页全部任务' },
        dedupeByComposition: { type: 'boolean', description: '默认 true：相同主视频+布局+画幅只渲染 1 帧代表图' },
        timeSec: { type: 'number', description: '截帧时间点（秒），默认 1.0' },
        columns: { type: 'number', description: '拼图每行列数（2~6，默认 5）' },
        cellWidth: { type: 'number', description: '单格宽度像素（160~360，默认 240）' },
      },
    },
  },
  {
    name: 'start_render',
    description: '将指定任务（或整个标签页）加入 Split Studio 本地渲染队列并开始导出 MP4 成片。',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        tabId: { type: 'string' },
        rowIds: { type: 'array', items: { type: 'string' }, description: '要导出的任务 ID 列表；省略则导出该标签页全部任务' },
        overwrite: { type: 'boolean', description: '是否覆盖同名已导出文件，默认 true' },
        outputDir: { type: 'string', description: '可选，覆盖输出目录' },
      },
    },
  },
  {
    name: 'get_render_status',
    description: '查询当前本地渲染队列的状态、正在渲染的任务及完成进度。',
    inputSchema: { type: 'object', properties: {} },
  },
];

export async function callMcpTool(
  name: string,
  rawArgs: Record<string, unknown> = {},
  ctx?: McpRuntimeContext
): Promise<McpToolResult> {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  const { projectsDir, presetsDir, gridPresetsDir, previewCacheDir } = getDirs(ctx);

  try {
    switch (name) {
      case 'list_projects': {
        const list = listProjectFiles(projectsDir).map(({ filePath: _fp, mtimeMs: _m, ...rest }) => rest);
        return jsonText({ count: list.length, projects: list });
      }

      case 'get_project_summary': {
        const { projectId, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tabs = args.tabId
          ? [findTab(project, String(args.tabId))]
          : project.tabs;
        return jsonText({
          projectId,
          projectName: project.name,
          outputDir: project.outputDir,
          defaults: {
            presetId: project.defaults?.presetId,
            canvasRatio: project.defaults?.canvasRatio || '9:16',
          },
          tabs: tabs.map((t) => ({
            id: t.id,
            name: t.name,
            layout: t.layout || 'split2',
            canvasRatio: t.canvasRatio || project.defaults?.canvasRatio || '9:16',
            rowCount: t.rows.length,
            rows: t.rows.map((r, idx) => ({
              rowIndex: idx + 1,
              id: r.id,
              title: r.texts?.title || '',
              exportName: r.exportName || '',
              layout: r.layout || t.layout || 'split2',
              canvasRatio: r.canvasRatio || t.canvasRatio || project.defaults?.canvasRatio || '9:16',
              presetId: r.presetId || project.defaults?.presetId || '',
              longVideo: baseNameOf(r.longVideo),
              shortLoop: baseNameOf(r.shortLoop),
              hasCustomLayers: Array.isArray(r.customLayers),
              gridWindow: r.gridWindowH ? { y: r.gridWindowY ?? 0, h: r.gridWindowH } : null,
            })),
          })),
        });
      }

      case 'get_task_detail': {
        const { projectId, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const { row, index } = findRow(
          tab,
          typeof args.rowId === 'string' ? args.rowId : undefined,
          typeof args.rowIndex === 'number' ? args.rowIndex : undefined
        );
        const presets = loadAllPresets(presetsDir);
        const spec = resolveRow(row, index + 1, project, presets, {}, undefined, tab.layout, tab.gridLayout);
        return jsonText({
          projectId,
          tabId: tab.id,
          tabName: tab.name,
          rowIndex: index + 1,
          row,
          resolved: {
            layout: spec.layout,
            width: spec.width,
            height: spec.height,
            longSlot: spec.long.slot,
            shortSlot: spec.short.slot,
            duet: spec.duet || null,
            gridWindow: spec.gridWindow || null,
            gridCells: spec.gridCells || null,
            layers: spec.layers.map((l) => ({
              id: l.id,
              name: l.name,
              type: l.type,
              enabled: l.enabled !== false,
              x: l.x,
              y: l.y,
              w: l.w,
              h: l.h,
              start: l.start,
              end: l.end,
              text: (l as any).text,
              phones: (l as any).phones,
              src: (l as any).src,
            })),
          },
        });
      }

      case 'create_task': {
        const { projectId, filePath, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const newRow = createEmptyRow();
        applyRowPatch(newRow, args, collectActiveTracePrefixes(project.watermarks));
        tab.rows.push(newRow);
        saveProjectAndNotify(filePath, projectId, project, `MCP 新增任务 #${tab.rows.length}`);
        return jsonText({
          ok: true,
          projectId,
          tabId: tab.id,
          rowIndex: tab.rows.length,
          rowId: newRow.id,
          title: newRow.texts?.title || '',
          exportName: newRow.exportName || '',
        });
      }

      case 'update_task': {
        const patch = args.patch as Record<string, unknown> | undefined;
        if (!patch || typeof patch !== 'object') {
          return errorResult('缺少 patch 对象参数');
        }
        const { projectId, filePath, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const { row, index } = findRow(
          tab,
          typeof args.rowId === 'string' ? args.rowId : undefined,
          typeof args.rowIndex === 'number' ? args.rowIndex : undefined
        );
        applyRowPatch(row, patch, collectActiveTracePrefixes(project.watermarks));
        saveProjectAndNotify(filePath, projectId, project, `MCP 更新任务 #${index + 1}`);
        return jsonText({
          ok: true,
          projectId,
          tabId: tab.id,
          rowIndex: index + 1,
          rowId: row.id,
          title: row.texts?.title || '',
          layout: row.layout || tab.layout || 'split2',
          canvasRatio: row.canvasRatio || tab.canvasRatio || project.defaults?.canvasRatio || '9:16',
        });
      }

      case 'batch_update_tasks': {
        const { projectId, filePath, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const presets = loadAllPresets(presetsDir);
        const rowIdFilter =
          Array.isArray(args.rowIds) && args.rowIds.length > 0
            ? new Set(args.rowIds.map(String))
            : null;
        const targetRows = rowIdFilter ? tab.rows.filter((r) => rowIdFilter.has(r.id)) : tab.rows;

        const patch = args.patch && typeof args.patch === 'object' ? (args.patch as Record<string, unknown>) : null;
        const waPhones = typeof args.waPhones === 'string' ? args.waPhones : null;
        const punctuateTitles = args.punctuateTitles === true;

        let updatedRows = 0;
        let updatedWaCards = 0;
        let punctuatedCount = 0;

        const tracePrefixes = collectActiveTracePrefixes(project.watermarks);
        for (const row of targetRows) {
          let touched = false;
          if (patch) {
            applyRowPatch(row, patch, tracePrefixes);
            touched = true;
          }
          if (punctuateTitles && row.texts?.title) {
            const nextTitle = ensureQuestionPunctuation(row.texts.title);
            if (nextTitle !== row.texts.title) {
              row.texts = { ...row.texts, title: nextTitle };
              syncCustomTitleLayers(row, nextTitle);
              punctuatedCount++;
              touched = true;
            }
          }
          if (waPhones !== null) {
            const preset =
              presets.find((p) => p.id === (row.presetId || project.defaults?.presetId)) || presets[0];
            const layers = structuredClone(getRowLayers(row, preset?.layers));
            let rowWaHit = false;
            for (const l of layers) {
              if (l.type === 'waCard') {
                (l as any).phones = waPhones;
                rowWaHit = true;
                updatedWaCards++;
              }
            }
            if (rowWaHit) {
              row.customLayers = layers;
              touched = true;
            }
          }
          if (touched) updatedRows++;
        }

        saveProjectAndNotify(filePath, projectId, project, `MCP 批量更新 ${updatedRows} 条任务`);
        return jsonText({
          ok: true,
          projectId,
          tabId: tab.id,
          totalTargetRows: targetRows.length,
          updatedRows,
          updatedWaCards,
          punctuatedCount,
        });
      }

      case 'update_task_layer': {
        const patch = args.patch as Record<string, unknown> | undefined;
        if (!patch || typeof patch !== 'object') {
          return errorResult('缺少 patch 对象参数');
        }
        const { projectId, filePath, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const { row, index } = findRow(
          tab,
          typeof args.rowId === 'string' ? args.rowId : undefined,
          typeof args.rowIndex === 'number' ? args.rowIndex : undefined
        );
        const presets = loadAllPresets(presetsDir);
        const preset =
          presets.find((p) => p.id === (row.presetId || project.defaults?.presetId)) || presets[0];
        const layers: Layer[] = structuredClone(getRowLayers(row, preset?.layers));

        const targetLayer =
          typeof args.layerId === 'string' && args.layerId
            ? layers.find((l) => l.id === args.layerId)
            : typeof args.layerType === 'string'
            ? layers.find((l) => l.type === args.layerType)
            : layers[0];

        if (!targetLayer) {
          return errorResult(
            `未找到匹配图层（可用图层 ID：${layers.map((l) => `${l.id}(${l.type})`).join(', ')}）`
          );
        }

        const safeLayerPatch = stripDangerousKeys(patch);
        delete safeLayerPatch.id;
        delete safeLayerPatch.type;

        if (
          safeLayerPatch.font &&
          typeof safeLayerPatch.font === 'object' &&
          !Array.isArray(safeLayerPatch.font) &&
          (targetLayer as any).font &&
          typeof (targetLayer as any).font === 'object'
        ) {
          safeLayerPatch.font = {
            ...(targetLayer as any).font,
            ...stripDangerousKeys(safeLayerPatch.font as Record<string, unknown>),
          };
        }

        Object.assign(targetLayer, safeLayerPatch);
        row.customLayers = layers;
        if (
          targetLayer.type === 'textCard' &&
          typeof safeLayerPatch.defaultText === 'string' &&
          !(targetLayer as any).fixedText &&
          ((targetLayer as any).slot === 'title' || targetLayer.id === 'layer-title')
        ) {
          row.texts = { ...row.texts, title: safeLayerPatch.defaultText };
        }

        saveProjectAndNotify(filePath, projectId, project, `MCP 调整任务 #${index + 1} 图层 ${targetLayer.name}`);
        return jsonText({
          ok: true,
          projectId,
          rowId: row.id,
          layer: {
            id: targetLayer.id,
            name: targetLayer.name,
            type: targetLayer.type,
            x: targetLayer.x,
            y: targetLayer.y,
            w: targetLayer.w,
            h: targetLayer.h,
            enabled: targetLayer.enabled !== false,
          },
        });
      }

      case 'search_stickers': {
        const query = typeof args.query === 'string' ? args.query : '';
        const limit = Math.max(1, Math.min(100, Number(args.limit) || 30));
        const { total, names } = searchFluentNames(query, limit);
        return jsonText({
          total,
          count: names.length,
          stickers: names.map((name) => ({
            name,
            svgUrl: `/api/stickers/fluent/svg/${encodeURIComponent(name)}`,
          })),
        });
      }

      case 'add_task_layer': {
        const fluentName = typeof args.fluentEmoji === 'string' ? args.fluentEmoji.trim() : '';
        const rawSrc = typeof args.src === 'string' ? args.src.trim() : '';
        if (!fluentName && !rawSrc) {
          return errorResult('必须提供 fluentEmoji（离线表情名）或 src（本地贴纸路径）之一');
        }
        let validatedSrc = '';
        if (!fluentName) {
          const checkedSrc = validateMcpMediaSrc(rawSrc);
          if (!checkedSrc) {
            return errorResult('非法的贴纸路径或不支持的文件扩展名（禁止 UNC 网络路径与控制字符）');
          }
          validatedSrc = checkedSrc;
        }

        const { projectId, filePath, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const { row, index } = findRow(
          tab,
          typeof args.rowId === 'string' ? args.rowId : undefined,
          typeof args.rowIndex === 'number' ? args.rowIndex : undefined
        );
        const presets = loadAllPresets(presetsDir);
        const preset =
          presets.find((p) => p.id === (row.presetId || project.defaults?.presetId)) || presets[0];
        const layers: Layer[] = structuredClone(getRowLayers(row, preset?.layers));

        let resolvedSrc = validatedSrc;
        let natW = 512;
        let natH = 512;
        let defaultName = '贴纸图层';

        if (fluentName) {
          const mat = materializeFluentEmoji(fluentName);
          resolvedSrc = mat.src;
          natW = mat.width;
          natH = mat.height;
          defaultName = `Emoji · ${mat.name}`;
        } else {
          defaultName = baseNameOf(validatedSrc) || '贴纸图层';
        }

        const w = Math.max(32, Math.min(1080, Math.round(typeof args.w === 'number' && Number.isFinite(args.w) ? args.w : 200)));
        const h = Math.max(32, Math.min(1920, Math.round(typeof args.h === 'number' && Number.isFinite(args.h) ? args.h : w)));
        const x =
          typeof args.x === 'number' && Number.isFinite(args.x)
            ? Math.round(args.x)
            : Math.round((1080 - w) / 2);
        const y =
          typeof args.y === 'number' && Number.isFinite(args.y)
            ? Math.round(args.y)
            : Math.round((1920 - h) / 2);
        const opacity =
          typeof args.opacity === 'number' && Number.isFinite(args.opacity)
            ? Math.max(0, Math.min(1, args.opacity))
            : 1;
        const rotation =
          typeof args.rotation === 'number' && Number.isFinite(args.rotation) ? Math.round(args.rotation) : 0;
        const titleLayer = layers.find(
          (l) => l.type === 'textCard' && l.enabled !== false && ((l as any).slot === 'title' || l.id === 'layer-title')
        ) || layers.find((l) => l.type === 'textCard' && l.enabled !== false);
        const syncTitleTiming = args.syncTitleTiming === true;

        const start =
          typeof args.start === 'number' && Number.isFinite(args.start)
            ? Math.max(0, args.start)
            : syncTitleTiming && titleLayer
            ? Math.max(0, titleLayer.start ?? 0)
            : 0;
        const end =
          args.end === undefined
            ? syncTitleTiming && titleLayer
              ? (titleLayer.end ?? null)
              : null
            : args.end === null
            ? null
            : typeof args.end === 'number' && Number.isFinite(args.end)
            ? Math.max(start, args.end)
            : null;
        const fadeIn =
          typeof args.fadeIn === 'number' && Number.isFinite(args.fadeIn) ? Math.max(0, args.fadeIn) : 0;
        const fadeOut =
          typeof args.fadeOut === 'number' && Number.isFinite(args.fadeOut) ? Math.max(0, args.fadeOut) : 0;

        const newLayer: MediaLayer = {
          id: `layer-${nanoid(6)}`,
          name: typeof args.name === 'string' && args.name.trim() ? args.name.trim() : defaultName,
          type: 'media',
          src: resolvedSrc,
          enabled: true,
          x,
          y,
          w,
          h,
          naturalWidth: natW,
          naturalHeight: natH,
          lockRatio: true,
          opacity,
          start,
          end,
          fadeIn,
          fadeOut,
          anchor: 'canvas',
          loop: true,
          fit: 'contain',
          rotation,
          flipH: Boolean(args.flipH),
          flipV: Boolean(args.flipV),
          blendMode: 'source-over',
        };

        if (typeof args.insertIndex === 'number' && Number.isInteger(args.insertIndex)) {
          const idx = Math.max(0, Math.min(layers.length, args.insertIndex));
          layers.splice(idx, 0, newLayer);
        } else {
          layers.push(newLayer);
        }

        row.customLayers = layers;
        saveProjectAndNotify(filePath, projectId, project, `MCP 为任务 #${index + 1} 添加图层 ${newLayer.name}`);
        return jsonText({
          ok: true,
          projectId,
          tabId: tab.id,
          rowIndex: index + 1,
          rowId: row.id,
          layer: {
            id: newLayer.id,
            name: newLayer.name,
            type: newLayer.type,
            src: newLayer.src,
            x: newLayer.x,
            y: newLayer.y,
            w: newLayer.w,
            h: newLayer.h,
            rotation: newLayer.rotation,
            start: newLayer.start,
            end: newLayer.end,
          },
          totalLayers: layers.length,
        });
      }

      case 'batch_add_task_layers': {
        const items = Array.isArray(args.items) ? (args.items as Array<Record<string, unknown>>) : [];
        if (items.length === 0) {
          return errorResult('items 不能为空数组');
        }
        if (items.length > MAX_MCP_BATCH_LAYERS) {
          return errorResult(`单次批量添加贴纸最多支持 ${MAX_MCP_BATCH_LAYERS} 条，请分批提交`);
        }
        const { projectId, filePath, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const presets = loadAllPresets(presetsDir);
        const defaultSyncTitle = args.syncTitleTiming !== false;
        const replacePrefix =
          typeof args.replaceByNamePrefix === 'string' ? args.replaceByNamePrefix.trim() : '';

        const applied: Array<{
          rowIndex: number;
          rowId: string;
          layerId: string;
          name: string;
          x: number;
          y: number;
          w: number;
          h: number;
          start: number;
          end: number | null;
        }> = [];
        const skipped: Array<{ index: number; reason: string }> = [];

        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (!item || typeof item !== 'object') {
            skipped.push({ index: i, reason: '无效条目' });
            continue;
          }
          const fluentName = typeof item.fluentEmoji === 'string' ? item.fluentEmoji.trim() : '';
          const rawSrc = typeof item.src === 'string' ? item.src.trim() : '';
          if (!fluentName && !rawSrc) {
            skipped.push({ index: i, reason: '缺少 fluentEmoji 或 src' });
            continue;
          }
          let validatedSrc = '';
          if (!fluentName) {
            const checkedSrc = validateMcpMediaSrc(rawSrc);
            if (!checkedSrc) {
              skipped.push({ index: i, reason: '非法的贴纸路径或不支持的文件扩展名' });
              continue;
            }
            validatedSrc = checkedSrc;
          }
          let found: { row: Row; index: number };
          try {
            found = findRow(
              tab,
              typeof item.rowId === 'string' ? item.rowId : undefined,
              typeof item.rowIndex === 'number' ? item.rowIndex : undefined
            );
          } catch (err) {
            skipped.push({ index: i, reason: (err as Error).message });
            continue;
          }

          const { row, index } = found;
          const preset =
            presets.find((p) => p.id === (row.presetId || project.defaults?.presetId)) || presets[0];
          let layers: Layer[] = structuredClone(getRowLayers(row, preset?.layers));
          if (replacePrefix) {
            layers = layers.filter(
              (l) => !(l.type === 'media' && typeof l.name === 'string' && l.name.startsWith(replacePrefix))
            );
          }

          let resolvedSrc = validatedSrc;
          let natW = 512;
          let natH = 512;
          let defaultName = '贴纸图层';
          if (fluentName) {
            const mat = materializeFluentEmoji(fluentName);
            resolvedSrc = mat.src;
            natW = mat.width;
            natH = mat.height;
            defaultName = `Emoji · ${mat.name}`;
          } else {
            defaultName = baseNameOf(validatedSrc) || '贴纸图层';
          }

          const titleLayer =
            layers.find(
              (l) =>
                l.type === 'textCard' &&
                l.enabled !== false &&
                ((l as any).slot === 'title' || l.id === 'layer-title')
            ) || layers.find((l) => l.type === 'textCard' && l.enabled !== false);

          const w = Math.max(
            32,
            Math.min(1080, Math.round(typeof item.w === 'number' && Number.isFinite(item.w) ? item.w : 200))
          );
          const h = Math.max(
            32,
            Math.min(1920, Math.round(typeof item.h === 'number' && Number.isFinite(item.h) ? item.h : w))
          );
          const x =
            typeof item.x === 'number' && Number.isFinite(item.x)
              ? Math.round(item.x)
              : Math.round((1080 - w) / 2);
          const y =
            typeof item.y === 'number' && Number.isFinite(item.y)
              ? Math.round(item.y)
              : Math.round((1920 - h) / 2);
          const opacity =
            typeof item.opacity === 'number' && Number.isFinite(item.opacity)
              ? Math.max(0, Math.min(1, item.opacity))
              : 1;
          const rotation =
            typeof item.rotation === 'number' && Number.isFinite(item.rotation) ? Math.round(item.rotation) : 0;
          const start =
            typeof item.start === 'number' && Number.isFinite(item.start)
              ? Math.max(0, item.start)
              : defaultSyncTitle && titleLayer
              ? Math.max(0, titleLayer.start ?? 0)
              : 0;
          const end =
            item.end === undefined
              ? defaultSyncTitle && titleLayer
                ? (titleLayer.end ?? null)
                : null
              : item.end === null
              ? null
              : typeof item.end === 'number' && Number.isFinite(item.end)
              ? Math.max(start, item.end)
              : null;
          const fadeIn =
            typeof item.fadeIn === 'number' && Number.isFinite(item.fadeIn) ? Math.max(0, item.fadeIn) : 0;
          const fadeOut =
            typeof item.fadeOut === 'number' && Number.isFinite(item.fadeOut) ? Math.max(0, item.fadeOut) : 0;

          const newLayer: MediaLayer = {
            id: `layer-${nanoid(6)}`,
            name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : defaultName,
            type: 'media',
            src: resolvedSrc,
            enabled: true,
            x,
            y,
            w,
            h,
            naturalWidth: natW,
            naturalHeight: natH,
            lockRatio: true,
            opacity,
            start,
            end,
            fadeIn,
            fadeOut,
            anchor: 'canvas',
            loop: true,
            fit: 'contain',
            rotation,
            flipH: Boolean(item.flipH),
            flipV: Boolean(item.flipV),
            blendMode: 'source-over',
          };

          layers.push(newLayer);
          row.customLayers = layers;
          applied.push({
            rowIndex: index + 1,
            rowId: row.id,
            layerId: newLayer.id,
            name: newLayer.name,
            x,
            y,
            w,
            h,
            start,
            end,
          });
        }

        saveProjectAndNotify(filePath, projectId, project, `MCP 批量添加 ${applied.length} 条任务覆层`);
        return jsonText({
          ok: true,
          projectId,
          tabId: tab.id,
          appliedCount: applied.length,
          skippedCount: skipped.length,
          applied,
          skipped,
        });
      }

      case 'delete_task_layer': {
        const layerId = typeof args.layerId === 'string' ? args.layerId.trim() : '';
        const layerName = typeof args.name === 'string' ? args.name.trim() : '';
        if (!layerId && !layerName) {
          return errorResult('必须提供 layerId 或 name 以指定要删除的图层');
        }
        const { projectId, filePath, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const { row, index } = findRow(
          tab,
          typeof args.rowId === 'string' ? args.rowId : undefined,
          typeof args.rowIndex === 'number' ? args.rowIndex : undefined
        );
        const presets = loadAllPresets(presetsDir);
        const preset =
          presets.find((p) => p.id === (row.presetId || project.defaults?.presetId)) || presets[0];
        const layers: Layer[] = structuredClone(getRowLayers(row, preset?.layers));

        const targetIdx = layerId
          ? layers.findIndex((l) => l.id === layerId)
          : layers.findIndex((l) => l.name === layerName);
        if (targetIdx < 0) {
          return errorResult(`未找到匹配图层: ${layerId || layerName}`);
        }
        const [removed] = layers.splice(targetIdx, 1);
        row.customLayers = layers;
        saveProjectAndNotify(filePath, projectId, project, `MCP 删除任务 #${index + 1} 图层 ${removed.name}`);
        return jsonText({
          ok: true,
          projectId,
          rowId: row.id,
          removed: { id: removed.id, name: removed.name, type: removed.type },
          remainingLayers: layers.length,
        });
      }

      case 'list_presets': {
        const presets = loadAllPresets(presetsDir);
        const gridPresetMap = new Map<string, { id: string; name: string }>();
        const globalGridDir = gridPresetsDir;
        if (fs.existsSync(globalGridDir)) {
          for (const f of fs.readdirSync(globalGridDir).filter((x) => x.endsWith('.json'))) {
            try {
              const g = JSON.parse(fs.readFileSync(path.join(globalGridDir, f), 'utf8'));
              if (g?.id && g?.name) gridPresetMap.set(String(g.id), { id: String(g.id), name: String(g.name) });
            } catch {
              // ignore malformed file
            }
          }
        }
        try {
          const { project } = resolveProjectFile(
            projectsDir,
            typeof args.projectName === 'string' ? args.projectName : undefined
          );
          for (const g of project.customGridPresets || []) {
            if (g?.id && !gridPresetMap.has(g.id)) {
              gridPresetMap.set(g.id, { id: g.id, name: g.name });
            }
          }
        } catch {
          // optional
        }
        const customGridPresets = Array.from(gridPresetMap.values());
        return jsonText({
          overlayPresets: presets.map((p) => ({
            id: p.id,
            name: p.name,
            layoutTag: p.layoutTag || 'all',
            layerCount: p.layers?.length || 0,
            isBuiltin: Boolean(p.isBuiltin),
          })),
          gridPresets: [
            ...BUILTIN_GRID_PRESETS.map((g) => ({ id: g.id, name: g.name, isBuiltin: true })),
            ...customGridPresets.map((g) => ({ ...g, isBuiltin: false })),
          ],
        });
      }

      case 'render_preview_frame': {
        const { project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const { row, index } = findRow(
          tab,
          typeof args.rowId === 'string' ? args.rowId : undefined,
          typeof args.rowIndex === 'number' ? args.rowIndex : undefined
        );
        if (!row.longVideo || isUnsafePathInput(row.longVideo) || !fs.existsSync(row.longVideo)) {
          return errorResult(`主视频文件不存在、路径不安全或未设置，无法渲染预览帧：${row.longVideo || '(空)'}`);
        }
        const presets = loadAllPresets(presetsDir);
        const timeSec = typeof args.timeSec === 'number' && Number.isFinite(args.timeSec) ? args.timeSec : 1.0;
        const includeOverlays = args.includeOverlays !== false;
        const width = typeof args.width === 'number' && Number.isFinite(args.width) ? args.width : 540;

        const out = await renderPreviewFrameJpeg(
          row,
          index,
          project,
          tab,
          presets,
          previewCacheDir,
          timeSec,
          includeOverlays,
          width
        );
        const base64 = fs.readFileSync(out.jpegPath).toString('base64');
        try {
          fs.unlinkSync(out.jpegPath);
        } catch {}

        return {
          content: [
            { type: 'image', data: base64, mimeType: 'image/jpeg' },
            { type: 'text', text: JSON.stringify(out.specSummary, null, 2) },
          ],
        };
      }

      case 'render_contact_sheet': {
        const { projectId, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const presets = loadAllPresets(presetsDir);
        const dedupe = args.dedupeByComposition !== false;
        const timeSec = typeof args.timeSec === 'number' && Number.isFinite(args.timeSec) ? args.timeSec : 1.0;
        const cols = Math.max(2, Math.min(6, Math.round(typeof args.columns === 'number' ? args.columns : 5)));
        const cellW = Math.max(160, Math.min(360, Math.round((typeof args.cellWidth === 'number' ? args.cellWidth : 240) / 2) * 2));
        const cellH = Math.round((cellW * 16) / 9 / 2) * 2;

        const targetIndices: number[] =
          Array.isArray(args.rowIndices) && args.rowIndices.length > 0
            ? Array.from(
                new Set(
                  args.rowIndices
                    .map((n) => Math.round(Number(n)))
                    .filter((n) => n >= 1 && n <= tab.rows.length)
                )
              ).sort((a, b) => a - b)
            : tab.rows.map((_, idx) => idx + 1);

        interface CompGroup {
          key: string;
          repRowIndex: number;
          repRow: Row;
          layout: string;
          width: number;
          height: number;
          titleBox: { x: number; y: number; w: number; h: number; start: number; end: number | null } | null;
          rows: Array<{ rowIndex: number; rowId: string; title: string }>;
        }

        const groups: CompGroup[] = [];
        const groupMap = new Map<string, CompGroup>();

        for (const rowIndex of targetIndices) {
          const row = tab.rows[rowIndex - 1];
          const spec = resolveRow(row, rowIndex, project, presets, {}, undefined, tab.layout, tab.gridLayout);
          const titleL =
            spec.layers.find((l) => l.type === 'textCard' && ((l as any).slot === 'title' || l.id === 'layer-title')) ||
            spec.layers.find((l) => l.type === 'textCard');
          const titleBox = titleL
            ? {
                x: titleL.x,
                y: titleL.y,
                w: titleL.w,
                h: titleL.h,
                start: titleL.start,
                end: titleL.end ?? null,
              }
            : null;
          const compKey = dedupe
            ? `${row.longVideo || ''}|${spec.layout}|${spec.width}x${spec.height}|${titleBox ? `${titleBox.x},${titleBox.y},${titleBox.w}x${titleBox.h}` : 'none'}`
            : `row_${rowIndex}`;

          let g = groupMap.get(compKey);
          if (!g) {
            g = {
              key: compKey,
              repRowIndex: rowIndex,
              repRow: row,
              layout: spec.layout || 'split2',
              width: spec.width,
              height: spec.height,
              titleBox,
              rows: [],
            };
            groupMap.set(compKey, g);
            groups.push(g);
          }
          const contactTracePrefixes = collectActiveTracePrefixes(project.watermarks);
          g.rows.push({
            rowIndex,
            rowId: row.id,
            title:
              row.texts?.title ||
              cleanTitleFromFilename(
                row.longVideo || '',
                contactTracePrefixes.length > 0 ? { tracePrefixes: contactTracePrefixes } : undefined
              ) ||
              row.exportName ||
              '',
          });
        }

        if (groups.length > MAX_MCP_CONTACT_SHEET_GROUPS) {
          return errorResult(
            `单次拼图最多支持 ${MAX_MCP_CONTACT_SHEET_GROUPS} 组唯一构图（当前 ${groups.length} 组），请通过 rowIndices 分批查看`
          );
        }

        ensureDir(previewCacheDir);
        const framePaths: Array<string | null> = new Array(groups.length).fill(null);

        // 4 路并发快速抽帧（仅底层画面，单帧 ~0.3s）
        const CONCURRENCY = 4;
        for (let startIdx = 0; startIdx < groups.length; startIdx += CONCURRENCY) {
          const slice = groups.slice(startIdx, startIdx + CONCURRENCY);
          await Promise.all(
            slice.map(async (g, offset) => {
              const gIdx = startIdx + offset;
              if (!g.repRow.longVideo || isUnsafePathInput(g.repRow.longVideo) || !fs.existsSync(g.repRow.longVideo)) return;
              try {
                const out = await renderPreviewFrameJpeg(
                  g.repRow,
                  g.repRowIndex - 1,
                  project,
                  tab,
                  presets,
                  previewCacheDir,
                  timeSec,
                  false,
                  cellW
                );
                framePaths[gIdx] = out.jpegPath;
              } catch {
                framePaths[gIdx] = null;
              }
            })
          );
        }

        const validIndices = framePaths
          .map((p, idx) => (p && fs.existsSync(p) ? idx : -1))
          .filter((idx) => idx >= 0);

        if (validIndices.length === 0) {
          return errorResult('没有可用于拼图的有效视频帧（请检查主视频路径是否存在）');
        }

        const gridCols = Math.min(cols, validIndices.length);
        const gridRows = Math.ceil(validIndices.length / gridCols);
        const sheetPath = path.join(previewCacheDir, `sheet_${Date.now()}_${nanoid(4)}.jpg`);

        const ffInputs: string[] = [];
        const filterParts: string[] = [];
        for (let k = 0; k < validIndices.length; k++) {
          const gIdx = validIndices[k];
          ffInputs.push('-i', framePaths[gIdx]!);
          filterParts.push(
            `[${k}:v]scale=${cellW}:${cellH}:force_original_aspect_ratio=decrease,pad=${cellW}:${cellH}:(ow-iw)/2:(oh-ih)/2:color=0x111827[c${k}]`
          );
        }
        const totalSlots = gridCols * gridRows;
        for (let k = validIndices.length; k < totalSlots; k++) {
          filterParts.push(`color=c=0x0b1020:s=${cellW}x${cellH}:d=1[c${k}]`);
        }

        let stackFilter = '';
        if (gridRows === 1 && gridCols === 1) {
          stackFilter = `[c0]copy[sheet]`;
        } else {
          const rowLabels: string[] = [];
          for (let r = 0; r < gridRows; r++) {
            const cellsInRow: string[] = [];
            for (let c = 0; c < gridCols; c++) {
              cellsInRow.push(`[c${r * gridCols + c}]`);
            }
            if (gridCols === 1) {
              rowLabels.push(cellsInRow[0]);
            } else {
              filterParts.push(`${cellsInRow.join('')}hstack=inputs=${gridCols}[r${r}]`);
              rowLabels.push(`[r${r}]`);
            }
          }
          if (gridRows === 1) {
            stackFilter = `${rowLabels[0]}copy[sheet]`;
          } else {
            stackFilter = `${rowLabels.join('')}vstack=inputs=${gridRows}[sheet]`;
          }
        }

        const fullFilter = `${filterParts.join(';')};${stackFilter}`;
        const settings = getSettings();
        const ffCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg');
        if (!ffCheck.ok) {
          return errorResult(ffCheck.error);
        }
        const ffmpegBin = ffCheck.resolved;

        await new Promise<void>((resolve, reject) => {
          const proc = spawn(
            ffmpegBin,
            ['-y', ...ffInputs, '-filter_complex', fullFilter, '-map', '[sheet]', '-frames:v', '1', '-q:v', '4', sheetPath],
            { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }
          );
          let stderr = '';
          proc.stderr?.on('data', (d) => {
            stderr += d.toString();
            if (stderr.length > 2048) stderr = stderr.slice(-2048);
          });
          proc.on('close', (code) => {
            if (code === 0 && fs.existsSync(sheetPath)) resolve();
            else reject(new Error(`拼图渲染失败 (code ${code}): ${stderr.slice(-400)}`));
          });
          proc.on('error', reject);
        });

        const base64 = fs.readFileSync(sheetPath).toString('base64');
        // 清理临时单帧与拼图文件
        for (const fp of framePaths) {
          if (fp) {
            try {
              fs.unlinkSync(fp);
            } catch {}
          }
        }
        try {
          fs.unlinkSync(sheetPath);
        } catch {}

        const meta = {
          projectId,
          tabId: tab.id,
          totalInputRows: targetIndices.length,
          uniqueCompositions: groups.length,
          grid: { columns: gridCols, rows: gridRows, cellWidth: cellW, cellHeight: cellH },
          cells: validIndices.map((gIdx, cellOrder) => {
            const g = groups[gIdx];
            return {
              cell: cellOrder + 1,
              gridRow: Math.floor(cellOrder / gridCols) + 1,
              gridCol: (cellOrder % gridCols) + 1,
              representativeRowIndex: g.repRowIndex,
              layout: g.layout,
              canvas: `${g.width}x${g.height}`,
              titleBox: g.titleBox,
              rowCount: g.rows.length,
              rows: g.rows,
            };
          }),
        };

        return {
          content: [
            { type: 'image', data: base64, mimeType: 'image/jpeg' },
            { type: 'text', text: JSON.stringify(meta, null, 2) },
          ],
        };
      }

      case 'start_render': {
        let safeOutputDir: string | undefined;
        if (args.outputDir !== undefined && args.outputDir !== null && String(args.outputDir).trim() !== '') {
          if (typeof args.outputDir !== 'string') {
            return errorResult('outputDir 必须为合法的本地文件夹路径字符串');
          }
          const validatedOut = validateMcpOutputDir(args.outputDir);
          if (!validatedOut) {
            return errorResult('非法的导出目录 outputDir（禁止 UNC 网络路径与控制字符）');
          }
          safeOutputDir = validatedOut;
        }
        const { renderQueue } = await import('../services/queue.js');
        const { projectId, project } = resolveProjectFile(
          projectsDir,
          typeof args.projectName === 'string' ? args.projectName : undefined
        );
        const tab = findTab(project, typeof args.tabId === 'string' ? args.tabId : undefined);
        const presets = loadAllPresets(presetsDir);
        const rowIds = Array.isArray(args.rowIds) ? args.rowIds.map(String) : [];
        const settings = getSettings();
        const state = renderQueue.enqueue(project, tab.id, rowIds, presets, {
          overwrite: args.overwrite !== false,
          outputDir: safeOutputDir,
          concurrency: settings.concurrency,
          includeIndex: settings.includeIndex,
          indexFormat: settings.indexFormat,
          nameSource: settings.exportNameSource,
          customPrefix: settings.exportNamePrefix,
          includeLayoutTag: settings.exportIncludeLayoutTag,
          performanceMode: settings.performanceMode,
          videoQuality: settings.videoQuality,
          autoDateFolder: settings.autoDateFolder,
        });
        return jsonText({ ok: true, projectId, tabId: tab.id, queue: state });
      }

      case 'get_render_status': {
        const { renderQueue } = await import('../services/queue.js');
        return jsonText(renderQueue.getState());
      }

      default:
        return errorResult(`未知工具: ${name}`);
    }
  } catch (err) {
    return errorResult(`执行工具 ${name} 失败: ${(err as Error).message}`);
  }
}
