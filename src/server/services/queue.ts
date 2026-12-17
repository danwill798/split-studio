import fs from 'fs';
import os from 'os';
import path from 'path';
import { EventEmitter } from 'events';
import { Row, Preset, Project, RenderSpec, TabLayout, GridNode } from '../../shared/types.js';
import { BUILTIN_PRESETS, DEFAULT_PROJECT_DEFAULTS } from '../../shared/defaults.js';
import { resolveRow, isRowIntroEnabled, isRowOutroEnabled } from '../../shared/resolve.js';
import {
  IndexFormat,
  ExportNameSource,
  ExportDateFormat,
  FilenameIllegalCharMode,
  ExportSubfolderMode,
  ImportTitleRule,
  resolveBaseName,
  dedupeNames,
  sanitizeFilename,
} from '../../shared/naming.js';
import { probeFiles } from './probe.js';
import { renderCardStill, renderWatermarkStill, rasterizeSvgToPng } from './stills.js';
import { resolveWatermarksForRow } from '../../shared/watermark-trace.js';
import { renderRowWithFfmpeg, RenderRowProgress, killFfmpegProcess } from './ffmpeg.js';
import { getSettings, allocateDateOutputDir, resolveSafeOutputBaseDir, rootDir } from './storage.js';
import { detectGpuCapabilities } from './gpu-probe.js';
import { resolveMediaDiskPath } from '../routes/media.js';
import { isUnsafePathInput, validateBinaryPath } from '../security.js';

export type TaskStatus =
  | 'idle'
  | 'pending'
  | 'probing'
  | 'stills'
  | 'encoding'
  | 'done'
  | 'failed'
  | 'skipped';

export interface QueueItem {
  id: string; // unique jobId
  rowId?: string; // original row.id
  batchId?: string;
  batchLabel?: string;
  projectName?: string;
  tabId?: string;
  tabName?: string;
  targetOutputDir?: string;
  enqueuedAt?: number;
  index: number;
  row: Row;
  tabLayout?: TabLayout;
  tabGridLayout?: GridNode | null;
  status: TaskStatus;
  percent: number;
  fps: number;
  speed: string;
  outputPath?: string;
  encoderUsed?: 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';
  error?: string;
  elapsedMs?: number;
}

export interface QueueState {
  items: QueueItem[];
  isRunning: boolean;
  total: number;
  pending: number;
  running: number;
  completed: number;
  failed: number;
  skipped: number;
  outputDir?: string;
}

export interface EnqueueOptions {
  overwrite?: boolean;
  concurrency?: number;
  outputDir?: string;
  includeIndex?: boolean;
  indexFormat?: IndexFormat;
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
  importTitleRule?: Partial<ImportTitleRule> | null;
  performanceMode?: 'silent' | 'full';
  videoQuality?: 'ultra' | 'high' | 'fast';
  maxFileSizeMB?: number | null;
  autoDateFolder?: boolean;
}

interface QueueItemContext {
  project: Project;
  presets: Preset[];
  opts: EnqueueOptions;
  /** 批内预去重后的安全文件名（不含 .mp4），彻底杜绝无序号前缀时同标题并发互覆 */
  dedupedBaseName?: string;
  /** 单行目标输出目录（支持按布局/批次分子目录归档） */
  targetOutputDir?: string;
  /** 本批次顶层日期目录（用于后续并发入队自动顺延，避免撞同一空目录） */
  batchBaseDir?: string;
}

export class RenderQueue extends EventEmitter {
  private items: Map<string, QueueItem> = new Map();
  private contexts: Map<string, QueueItemContext> = new Map();
  private retryContexts: Map<string, QueueItemContext> = new Map();
  private isProcessing = false;
  private cancelledIds = new Set<string>();
  private prewarmedIds = new Set<string>();
  private currentOpts: EnqueueOptions = {};
  private activeOutputDir?: string;
  private progressTimer: NodeJS.Timeout | null = null;
  private jobSeq = 0;
  private batchSeq = 0;

  /** 返回所有尚在进行中/排队中批次占用的输出目录，供 allocateDateOutputDir 自动顺延防撞车 */
  public getReservedOutputDirs(): Set<string> {
    const dirs = new Set<string>();
    for (const item of this.items.values()) {
      if (
        item.status === 'pending' ||
        item.status === 'probing' ||
        item.status === 'stills' ||
        item.status === 'encoding'
      ) {
        const ctx = this.contexts.get(item.id);
        if (ctx?.batchBaseDir) dirs.add(ctx.batchBaseDir);
        if (ctx?.targetOutputDir) dirs.add(ctx.targetOutputDir);
        if (item.targetOutputDir) dirs.add(item.targetOutputDir);
      }
    }
    return dirs;
  }

  public getState(): QueueState {
    const rawItems = Array.from(this.items.values());
    let pending = 0;
    let running = 0;
    let completed = 0;
    let failed = 0;
    let skipped = 0;
    // SSE 高频推送仅传输轻量摘要字段，剥离 customLayers / gridLayout / shortExtraClips 等大对象，大幅降低序列化与前端解析开销
    const items: QueueItem[] = rawItems.map((i) => {
      if (i.status === 'pending') pending++;
      else if (i.status === 'probing' || i.status === 'stills' || i.status === 'encoding') running++;
      else if (i.status === 'done') completed++;
      else if (i.status === 'failed') failed++;
      else if (i.status === 'skipped') skipped++;
      return {
        id: i.id,
        rowId: i.rowId,
        batchId: i.batchId,
        batchLabel: i.batchLabel,
        projectName: i.projectName,
        tabId: i.tabId,
        tabName: i.tabName,
        targetOutputDir: i.targetOutputDir,
        enqueuedAt: i.enqueuedAt,
        index: i.index,
        row: {
          id: i.row.id,
          exportName: i.row.exportName,
          longVideo: i.row.longVideo,
          shortLoop: '',
          layout: i.row.layout,
          texts: i.row.texts?.title ? { title: i.row.texts.title } : {},
        } as Row,
        tabLayout: i.tabLayout,
        status: i.status,
        percent: i.percent,
        fps: i.fps,
        speed: i.speed,
        outputPath: i.outputPath,
        encoderUsed: i.encoderUsed,
        error: i.error,
        elapsedMs: i.elapsedMs,
      };
    });
    return {
      items,
      isRunning: this.isProcessing,
      total: items.length,
      pending,
      running,
      completed,
      failed,
      skipped,
      outputDir: this.activeOutputDir,
    };
  }

  public enqueue(
    project: Project,
    tabId: string,
    rowIds: string[],
    presets: Preset[] = BUILTIN_PRESETS,
    opts: EnqueueOptions = {},
    autoStart = true
  ): QueueState {
    this.currentOpts = { ...opts };

    // 按归档子目录模式分配输出目录：
    // - none：直接放输出目录
    // - date：当天日期目录（同日顺延 _02, _03；同时避开当前仍在排队/运行中的批次目录）
    // - date_tab / tab：按批次名建子目录
    // - date_layout / layout：按每行布局+画幅建子目录
    const subfolderMode: ExportSubfolderMode =
      opts.subfolderMode ?? (opts.autoDateFolder === false ? 'none' : 'date');
    const useDateBase =
      subfolderMode === 'date' || subfolderMode === 'date_tab' || subfolderMode === 'date_layout';

    const reservedDirs = this.getReservedOutputDirs();
    let effectiveOutputDir = resolveSafeOutputBaseDir(opts.outputDir || project.outputDir);
    let batchBaseDir: string | undefined;
    if (useDateBase) {
      const allocated = allocateDateOutputDir(effectiveOutputDir, true, reservedDirs);
      effectiveOutputDir = allocated.dirPath;
      batchBaseDir = allocated.dirPath;
    } else if (!fs.existsSync(effectiveOutputDir)) {
      fs.mkdirSync(effectiveOutputDir, { recursive: true });
    }

    const tab = project.tabs.find((t) => t.id === tabId) || project.tabs[0];
    if (!tab) throw new Error('Tab not found');

    if (subfolderMode === 'date_tab' || subfolderMode === 'tab') {
      const tabFolder = sanitizeFilename(tab.name || '默认批次', 'smart', 48);
      if (tabFolder && tabFolder !== '.' && tabFolder !== '..') {
        effectiveOutputDir = path.join(effectiveOutputDir, tabFolder);
        if (!fs.existsSync(effectiveOutputDir)) {
          fs.mkdirSync(effectiveOutputDir, { recursive: true });
        }
      }
    }

    this.activeOutputDir = effectiveOutputDir;
    // 深拷贝快照，确保用户入队后继续切表/编辑/换工程完全不影响已排队任务
    const projectSnapshot: Project = JSON.parse(
      JSON.stringify({ ...project, outputDir: effectiveOutputDir })
    );
    const presetsSnapshot: Preset[] = JSON.parse(JSON.stringify(presets));
    const snapshotTab =
      projectSnapshot.tabs.find((t) => t.id === tab.id) || projectSnapshot.tabs[0];

    const targetRows =
      rowIds.length > 0
        ? snapshotTab.rows.filter((r) => rowIds.includes(r.id))
        : snapshotTab.rows;

    // 批内预计算并按目标目录分组去重全部目标文件名（大小写不敏感，重名自动追加 _2, _3）
    const defaults = projectSnapshot.defaults || DEFAULT_PROJECT_DEFAULTS;
    const namingOpts = {
      includeIndex: opts.includeIndex,
      indexFormat: opts.indexFormat,
      startIndex: opts.startIndex,
      nameSource: opts.nameSource,
      customTemplate: opts.customTemplate,
      customPrefix: opts.customPrefix,
      customSuffix: opts.customSuffix,
      includeLayoutTag: opts.includeLayoutTag,
      dateFormat: opts.dateFormat,
      scheduleStartDate: opts.scheduleStartDate,
      schedulePerDay: opts.schedulePerDay,
      maxTitleLength: opts.maxTitleLength,
      illegalCharMode: opts.illegalCharMode,
      subfolderMode,
      importTitleRule: opts.importTitleRule,
    };

    const rowDirs: string[] = [];
    const rawNames = targetRows.map((row, i) => {
      const rowIndex = snapshotTab.rows.findIndex((r) => r.id === row.id) + 1;
      const idx = rowIndex > 0 ? rowIndex : i + 1;
      const preset =
        presetsSnapshot.find((p) => p.id === (row.presetId || defaults.presetId)) ||
        BUILTIN_PRESETS.find((p) => p.id === (row.presetId || defaults.presetId)) ||
        presetsSnapshot[0] ||
        BUILTIN_PRESETS[0];
      const layout = row.layout || snapshotTab.layout || 'split2';
      const ratio = row.canvasRatio || snapshotTab.canvasRatio || defaults.canvasRatio || '9:16';

      let rowTargetDir = effectiveOutputDir;
      if (subfolderMode === 'date_layout' || subfolderMode === 'layout') {
        const subFolder = sanitizeFilename(`${layout}_${ratio.replace(':', 'x')}`, 'smart', 48);
        if (subFolder && subFolder !== '.' && subFolder !== '..') {
          rowTargetDir = path.join(effectiveOutputDir, subFolder);
          if (!fs.existsSync(rowTargetDir)) {
            fs.mkdirSync(rowTargetDir, { recursive: true });
          }
        }
      }
      rowDirs.push(rowTargetDir);

      return resolveBaseName(
        row.exportName,
        projectSnapshot.naming,
        defaults.exportNamePattern,
        {
          index: idx,
          id: row.id,
          title: row.texts?.title || '',
          longVideoPath: row.longVideo,
          presetName: preset?.name || '默认',
          layout,
          canvasRatio: ratio,
          tabName: snapshotTab.name || '',
        },
        namingOpts
      );
    });

    // 同目录内去重（同时避开当前仍在队列中同目录的已排文件名，防止连续入队重名覆盖）
    const existingNamesByDir = new Map<string, string[]>();
    for (const [jid, item] of this.items.entries()) {
      if (
        item.status === 'pending' ||
        item.status === 'probing' ||
        item.status === 'stills' ||
        item.status === 'encoding'
      ) {
        const ctx = this.contexts.get(jid);
        const dirKey = (ctx?.targetOutputDir || item.targetOutputDir || '').toLowerCase();
        const base = ctx?.dedupedBaseName;
        if (dirKey && base) {
          const arr = existingNamesByDir.get(dirKey) || [];
          arr.push(base);
          existingNamesByDir.set(dirKey, arr);
        }
      }
    }

    const uniqueNames: string[] = new Array(rawNames.length);
    const groupIndices = new Map<string, number[]>();
    for (let i = 0; i < rawNames.length; i++) {
      const key = rowDirs[i].toLowerCase();
      const arr = groupIndices.get(key) || [];
      arr.push(i);
      groupIndices.set(key, arr);
    }
    for (const [dirKey, indices] of groupIndices.entries()) {
      const preExisting = existingNamesByDir.get(dirKey) || [];
      const combined = [...preExisting, ...indices.map((idx) => rawNames[idx])];
      const deduped = dedupeNames(combined);
      const offset = preExisting.length;
      indices.forEach((origIdx, j) => {
        uniqueNames[origIdx] = deduped[offset + j];
      });
    }

    const batchId = `batch-${++this.batchSeq}`;
    const tabLabel = snapshotTab.name || '默认批次';
    const projName = projectSnapshot.name || '未命名工程';
    const nowTs = Date.now();

    for (let i = 0; i < targetRows.length; i++) {
      const row = targetRows[i];
      const jobId = `job-${nowTs.toString(36)}-${++this.jobSeq}`;
      const rowIndex = snapshotTab.rows.findIndex((r) => r.id === row.id) + 1;
      const ctx: QueueItemContext = {
        project: projectSnapshot,
        presets: presetsSnapshot,
        opts: { ...opts, outputDir: rowDirs[i] },
        dedupedBaseName: uniqueNames[i],
        targetOutputDir: rowDirs[i],
        batchBaseDir: batchBaseDir || effectiveOutputDir,
      };
      this.contexts.set(jobId, ctx);
      this.retryContexts.set(jobId, ctx);
      this.items.set(jobId, {
        id: jobId,
        rowId: row.id,
        batchId,
        batchLabel: tabLabel,
        projectName: projName,
        tabId: snapshotTab.id,
        tabName: tabLabel,
        targetOutputDir: rowDirs[i],
        enqueuedAt: nowTs,
        index: rowIndex > 0 ? rowIndex : i + 1,
        row,
        tabLayout: snapshotTab.layout,
        tabGridLayout: snapshotTab.gridLayout,
        status: 'pending',
        percent: 0,
        fps: 0,
        speed: '',
      });
    }

    this.emitChange();
    if (autoStart) {
      void this.processQueue(projectSnapshot, presetsSnapshot);
    }
    return this.getState();
  }

  /** 移除尚未开始渲染的排队任务 */
  public removePending(jobId: string): boolean {
    const item = this.items.get(jobId);
    if (!item || item.status !== 'pending') return false;
    this.items.delete(jobId);
    this.contexts.delete(jobId);
    this.retryContexts.delete(jobId);
    this.cancelledIds.delete(jobId);
    this.emitChange();
    return true;
  }

  /** 将某个排队中的任务置顶插队（排到所有待渲染任务最前面） */
  public prioritize(jobId: string): boolean {
    const target = this.items.get(jobId);
    if (!target || target.status !== 'pending') return false;
    const ordered: Array<[string, QueueItem]> = [];
    let inserted = false;
    for (const [id, item] of this.items.entries()) {
      if (id === jobId) continue;
      if (!inserted && item.status === 'pending') {
        ordered.push([jobId, target]);
        inserted = true;
      }
      ordered.push([id, item]);
    }
    if (!inserted) {
      ordered.push([jobId, target]);
    }
    this.items = new Map(ordered);
    this.emitChange();
    return true;
  }

  /** 清理已完成 / 已跳过 / 已失败的历史记录（保留正在渲染和排队中的任务） */
  public clearFinished(): number {
    let removed = 0;
    for (const [id, item] of Array.from(this.items.entries())) {
      if (item.status === 'done' || item.status === 'failed' || item.status === 'skipped') {
        this.items.delete(id);
        this.contexts.delete(id);
        this.retryContexts.delete(id);
        this.cancelledIds.delete(id);
        removed++;
      }
    }
    if (this.items.size === 0) {
      this.activeOutputDir = undefined;
    }
    if (removed > 0) this.emitChange();
    return removed;
  }

  /** 将失败任务重新放回排队（支持运行期间随时重试单个或全部失败项） */
  public retryFailed(jobId?: string): number {
    let retried = 0;
    let firstCtx: QueueItemContext | undefined;
    for (const [id, item] of this.items.entries()) {
      if (jobId && id !== jobId && item.rowId !== jobId) continue;
      if (item.status !== 'failed') continue;
      const savedCtx = this.retryContexts.get(id);
      if (!savedCtx) continue;
      this.cancelledIds.delete(id);
      this.prewarmedIds.delete(id);
      this.contexts.set(id, savedCtx);
      item.status = 'pending';
      item.percent = 0;
      item.fps = 0;
      item.speed = '';
      item.error = undefined;
      item.elapsedMs = undefined;
      if (!firstCtx) firstCtx = savedCtx;
      retried++;
    }
    if (retried > 0) {
      this.emitChange();
      if (firstCtx) {
        void this.processQueue(firstCtx.project, firstCtx.presets);
      }
    }
    return retried;
  }

  public cancel(targetId?: string): void {
    if (targetId) {
      for (const [id, item] of this.items.entries()) {
        if (id !== targetId && item.rowId !== targetId) continue;
        if (item.status === 'done' || item.status === 'skipped') continue;
        this.cancelledIds.add(id);
        killFfmpegProcess(id);
        item.status = 'failed';
        item.error = '用户取消';
      }
    } else {
      for (const [id, item] of this.items.entries()) {
        if (
          item.status === 'pending' ||
          item.status === 'probing' ||
          item.status === 'stills' ||
          item.status === 'encoding'
        ) {
          this.cancelledIds.add(id);
          item.status = 'failed';
          item.error = '用户取消';
        }
      }
      killFfmpegProcess();
      this.prewarmedIds.clear();
    }
    this.emitChange();
  }

  private emitChange(): void {
    if (this.progressTimer) {
      clearTimeout(this.progressTimer);
      this.progressTimer = null;
    }
    this.emit('change', this.getState());
  }

  private emitProgressThrottled(): void {
    if (this.progressTimer) return;
    // 大批量（>25 条）时适度拉长 SSE 推送间隔，减少前端 React 高频全表重绘导致的卡顿
    const intervalMs = this.items.size > 25 ? 550 : 280;
    this.progressTimer = setTimeout(() => {
      this.progressTimer = null;
      this.emit('change', this.getState());
    }, intervalMs);
  }

  /**
   * 静帧提前预热流水线：当前任务进入 FFmpeg 编码阶段后，后台利用空闲的无头 Chrome 提前渲染后续 1~2 个排队任务的卡片与水印静帧，
   * 下个任务被 worker 认领时可直接命中磁盘缓存（0ms 等待）。全程异步不阻塞主编码流程。
   */
  private prewarmUpcomingStills(
    fallbackProject: Project,
    fallbackPresets: Preset[],
    limit = 2
  ): void {
    const candidates: QueueItem[] = [];
    for (const next of this.items.values()) {
      if (candidates.length >= limit) break;
      if (
        next.status === 'pending' &&
        !this.cancelledIds.has(next.id) &&
        !this.prewarmedIds.has(next.id)
      ) {
        this.prewarmedIds.add(next.id);
        candidates.push(next);
      }
    }
    if (candidates.length === 0) return;

    void (async () => {
      for (const next of candidates) {
        if (this.cancelledIds.has(next.id) || next.status !== 'pending') continue;
        try {
          const ctx = this.contexts.get(next.id);
          const proj = ctx?.project || fallbackProject;
          const presets = ctx?.presets || fallbackPresets;
          const opts = ctx?.opts || this.currentOpts;
          const spec = resolveRow(
            next.row,
            next.index,
            proj,
            presets,
            {},
            {
              includeIndex: opts.includeIndex,
              indexFormat: opts.indexFormat,
              startIndex: opts.startIndex,
              nameSource: opts.nameSource,
              customTemplate: opts.customTemplate,
              customPrefix: opts.customPrefix,
              customSuffix: opts.customSuffix,
              includeLayoutTag: opts.includeLayoutTag,
              dateFormat: opts.dateFormat,
              scheduleStartDate: opts.scheduleStartDate,
              schedulePerDay: opts.schedulePerDay,
              maxTitleLength: opts.maxTitleLength,
              illegalCharMode: opts.illegalCharMode,
              subfolderMode: opts.subfolderMode,
              importTitleRule: opts.importTitleRule,
            },
            next.tabLayout,
            next.tabGridLayout
          );
          const textLayers = spec.layers.filter((l) => l.type === 'textCard' || l.type === 'waCard');
          for (const layer of textLayers) {
            if (this.cancelledIds.has(next.id) || next.status !== 'pending') break;
            await renderCardStill(layer as any, layer.text, spec.width, spec.height);
          }
          const activeWatermarks = resolveWatermarksForRow(proj.watermarks, next.row, {
            layout: next.tabLayout,
            gridLayout: next.tabGridLayout,
            defaults: proj.defaults,
          }).filter((w) => w.enabled && (w.type === 'image' || Boolean((w.text || '').trim())));
          if (
            activeWatermarks.length > 0 &&
            !this.cancelledIds.has(next.id) &&
            next.status === 'pending'
          ) {
            await renderWatermarkStill(activeWatermarks, spec.width, spec.height);
          }
        } catch {
          // 预热为最佳努力优化，任何异常静默忽略，由正式执行阶段兜底处理
        }
      }
    })();
  }

  private hasPendingItems(): boolean {
    for (const item of this.items.values()) {
      if (item.status === 'pending' && !this.cancelledIds.has(item.id)) {
        return true;
      }
    }
    return false;
  }

  private async processQueue(
    fallbackProject: Project,
    fallbackPresets: Preset[]
  ): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (this.hasPendingItems()) {
        const settings = getSettings();
        const requestedConcurrency = Math.max(
          1,
          Math.min(4, this.currentOpts.concurrency || settings.concurrency || 3)
        );
        // 纯 CPU 编码（无 NVIDIA 显卡或手动指定 libx264）时自动限制安全并发上限（1~2 路），避免低配/办公笔记本同时跑 4 路 x264 卡死
        let isCpuOnly = settings.encoder === 'libx264';
        const queueFfCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg', rootDir);
        if (!isCpuOnly && process.platform !== 'darwin' && queueFfCheck.ok) {
          const caps = await detectGpuCapabilities(queueFfCheck.resolved);
          if (!caps.nvencAvailable) {
            isCpuOnly = true;
          }
        }
        const cpuSafeMax = Math.max(1, Math.min(2, Math.floor((os.cpus()?.length || 4) / 4) || 1));
        const concurrency = isCpuOnly
          ? Math.min(requestedConcurrency, cpuSafeMax)
          : requestedConcurrency;

        const claimNextPending = (): QueueItem | undefined => {
          for (const item of this.items.values()) {
            if (item.status === 'pending' && !this.cancelledIds.has(item.id)) {
              item.status = 'probing';
              return item;
            }
          }
          return undefined;
        };

        const runWorker = async (): Promise<void> => {
          while (true) {
            const nextItem = claimNextPending();
            if (!nextItem) break;
            const ctx = this.contexts.get(nextItem.id);
            await this.processItem(
              nextItem,
              ctx?.project || fallbackProject,
              ctx?.presets || fallbackPresets,
              concurrency,
              ctx?.opts || this.currentOpts,
              ctx?.dedupedBaseName,
              ctx?.targetOutputDir
            );
          }
        };

        const workers = Array.from({ length: concurrency }, () => runWorker());
        await Promise.all(workers);
      }
    } finally {
      this.isProcessing = false;
      this.emitChange();
    }
  }

  private async processItem(
    item: QueueItem,
    project: Project,
    presets: Preset[],
    concurrency: number = 1,
    opts: EnqueueOptions = this.currentOpts,
    dedupedBaseName?: string,
    targetOutputDir?: string
  ): Promise<void> {
    if (this.cancelledIds.has(item.id)) return;

    try {
      const effectiveLayout = item.row.layout || item.tabLayout || 'split2';
      const isSingle = effectiveLayout === 'single';

      // 1. 按当前生效布局与开关精准校验素材安全性与存在性（拦截 UNC 共享路径防 SMB 泄露，避免单屏模式因遗留副视频路径误报错）
      const isLocalExistingFile = (p?: string | null) =>
        Boolean(p && !isUnsafePathInput(p) && fs.existsSync(p));

      if (!isLocalExistingFile(item.row.longVideo)) {
        item.status = 'failed';
        item.error = isUnsafePathInput(item.row.longVideo || '') && item.row.longVideo
          ? `主视频路径不安全（禁止 UNC 网络共享路径）: ${item.row.longVideo}`
          : `主视频文件不存在: ${item.row.longVideo || '(未设置)'}`;
        this.emitChange();
        return;
      }
      if (!isSingle) {
        if (item.row.shortLoop && !isLocalExistingFile(item.row.shortLoop)) {
          item.status = 'failed';
          item.error = `循环副视频文件不存在或路径不安全: ${item.row.shortLoop}`;
          this.emitChange();
          return;
        }
        if (
          item.row.shortIntro &&
          isRowIntroEnabled(item.row, project.defaults) &&
          !isLocalExistingFile(item.row.shortIntro)
        ) {
          item.status = 'failed';
          item.error = `前置开场视频文件不存在或路径不安全: ${item.row.shortIntro}`;
          this.emitChange();
          return;
        }
        if (
          item.row.shortOutro &&
          isRowOutroEnabled(item.row, project.defaults) &&
          !isLocalExistingFile(item.row.shortOutro)
        ) {
          item.status = 'failed';
          item.error = `后置收尾视频文件不存在或路径不安全: ${item.row.shortOutro}`;
          this.emitChange();
          return;
        }
        if (
          (effectiveLayout === 'split3' || effectiveLayout === 'grid') &&
          item.row.shortLoopRight &&
          !isLocalExistingFile(item.row.shortLoopRight)
        ) {
          item.status = 'failed';
          item.error = `3号副视频文件不存在或路径不安全: ${item.row.shortLoopRight}`;
          this.emitChange();
          return;
        }
      }
      if (
        item.row.bgm &&
        (item.row.bgmVolume ?? project.defaults.bgmVolume) > 0 &&
        !isLocalExistingFile(item.row.bgm)
      ) {
        item.status = 'failed';
        item.error = `BGM 配乐文件不存在或路径不安全: ${item.row.bgm}`;
        this.emitChange();
        return;
      }

      // 2. 探测
      item.status = 'probing';
      this.emitChange();

      const extraLongClipPaths = Array.isArray(item.row.longExtraClips)
        ? item.row.longExtraClips.map((c) => c?.path).filter(Boolean)
        : [];
      for (const ecPath of extraLongClipPaths) {
        if (!isLocalExistingFile(ecPath)) {
          item.status = 'failed';
          item.error = `主视频延续片段文件不存在或路径不安全: ${ecPath}`;
          this.emitChange();
          return;
        }
      }
      const extraShortClipPaths = Array.isArray(item.row.shortExtraClips)
        ? item.row.shortExtraClips.map((c) => c?.path).filter(Boolean)
        : [];
      for (const optSubPath of [
        ...extraShortClipPaths,
        item.row.shortLoop3,
        item.row.shortLoop4,
        item.row.shortLoop5,
        item.row.shortLoop6,
        item.row.shortLoop7,
        item.row.shortLoop8,
        item.row.shortLoop9,
      ]) {
        if (optSubPath && isUnsafePathInput(optSubPath)) {
          item.status = 'failed';
          item.error = `副视频素材路径不安全（禁止 UNC 网络共享路径）: ${optSubPath}`;
          this.emitChange();
          return;
        }
      }

      const mediaPaths = [
        item.row.longVideo,
        ...extraLongClipPaths,
        item.row.shortIntro,
        item.row.shortOutro,
        item.row.shortLoop,
        ...extraShortClipPaths,
        item.row.shortLoopRight,
        item.row.shortLoop3,
        item.row.shortLoop4,
        item.row.shortLoop5,
        item.row.shortLoop6,
        item.row.shortLoop7,
        item.row.shortLoop8,
        item.row.shortLoop9,
        item.row.bgm,
      ].filter(Boolean) as string[];

      const probeMap = await probeFiles(mediaPaths);

      // 3. 解析规格（传入真实行号 item.index，并传入命名与序号选项及当前标签页布局）
      const spec = resolveRow(
        item.row,
        item.index,
        project,
        presets,
        probeMap,
        {
          includeIndex: opts.includeIndex,
          indexFormat: opts.indexFormat,
          startIndex: opts.startIndex,
          nameSource: opts.nameSource,
          customTemplate: opts.customTemplate,
          customPrefix: opts.customPrefix,
          customSuffix: opts.customSuffix,
          includeLayoutTag: opts.includeLayoutTag,
          dateFormat: opts.dateFormat,
          scheduleStartDate: opts.scheduleStartDate,
          schedulePerDay: opts.schedulePerDay,
          maxTitleLength: opts.maxTitleLength,
          illegalCharMode: opts.illegalCharMode,
          subfolderMode: opts.subfolderMode,
          importTitleRule: opts.importTitleRule,
        },
        item.tabLayout,
        item.tabGridLayout
      );
      // 若批内存在同标题重名任务或分子目录归档，使用预计算的目标目录与唯一文件名
      const finalDir = targetOutputDir || project.outputDir;
      if (dedupedBaseName) {
        spec.outputPath = path.join(finalDir, `${dedupedBaseName}.mp4`);
      } else if (targetOutputDir && targetOutputDir !== project.outputDir) {
        spec.outputPath = path.join(targetOutputDir, path.basename(spec.outputPath));
      }
      // 将内置贴纸或相对路径媒体图层解析为本地磁盘绝对路径，供 FFmpeg 直接读取
      for (const layer of spec.layers) {
        if (layer.type === 'media' && layer.src) {
          layer.src = resolveMediaDiskPath(layer.src);
        }
      }
      item.outputPath = spec.outputPath;

      // 4. 检查是否跳过已存在
      const overwrite = opts.overwrite ?? true;
      if (!overwrite && fs.existsSync(spec.outputPath) && fs.statSync(spec.outputPath).size > 0) {
        item.status = 'skipped';
        item.percent = 100;
        this.emitChange();
        return;
      }

      // 5. 渲染卡片 (stills) 与 .svg 矢量媒体图层光栅化
      item.status = 'stills';
      this.emitChange();

      for (const layer of spec.layers) {
        if (layer.type === 'media' && layer.src) {
          const resolvedDisk = resolveMediaDiskPath(layer.src);
          if (fs.existsSync(resolvedDisk)) {
            layer.src = resolvedDisk;
          }
          if (/\.svg$/i.test(layer.src) && fs.existsSync(layer.src)) {
            const rw = Math.max(512, Math.round((layer.w || 256) * 2));
            const rh = Math.max(512, Math.round((layer.h || 256) * 2));
            layer.src = await rasterizeSvgToPng(layer.src, rw, rh);
          }
        }
      }

      const stillPaths: Record<string, string> = {};
      const stillCrops: Record<string, { x: number; y: number; w: number; h: number }> = {};
      const textLayers = spec.layers.filter((l) => l.type === 'textCard' || l.type === 'waCard');
      const stillResults = await Promise.all(
        textLayers.map(async (layer) => {
          const res = await renderCardStill(layer as any, layer.text, spec.width, spec.height);
          return { id: layer.id, filePath: res.filePath, crop: res.crop };
        })
      );
      for (const r of stillResults) {
        stillPaths[r.id] = r.filePath;
        if (r.crop) {
          stillCrops[r.id] = r.crop;
        }
      }

      // 渲染启用中的 AI 水印（按当前任务主/副视频自动解析溯源变量，每条任务独立缓存渲染）
      let watermarkPath: string | undefined;
      let watermarkCrop: { x: number; y: number; w: number; h: number } | undefined;
      const activeWatermarks = resolveWatermarksForRow(project.watermarks, item.row, {
        layout: item.tabLayout,
        gridLayout: item.tabGridLayout,
        defaults: project.defaults,
      }).filter((w) => w.enabled && (w.type === 'image' || Boolean((w.text || '').trim())));
      if (activeWatermarks.length > 0) {
        try {
          const wmRes = await renderWatermarkStill(activeWatermarks, spec.width, spec.height);
          if (wmRes?.filePath) {
            watermarkPath = wmRes.filePath;
            if (wmRes.crop) {
              watermarkCrop = wmRes.crop;
            }
          }
        } catch (err) {
          console.warn('[Queue] 水印渲染异常，跳过水印合成:', (err as Error).message);
        }
      }

      if (this.cancelledIds.has(item.id)) return;

      // 6. FFmpeg 合成（应用静默低占用 / 全力极速模式，同时后台预热后续 2 个排队任务的静帧）
      item.status = 'encoding';
      this.emitChange();
      this.prewarmUpcomingStills(project, presets, 2);

      const res = await renderRowWithFfmpeg(spec, {
        taskId: item.id,
        stillPaths,
        stillCrops,
        watermarkPath,
        watermarkCrop,
        performanceMode: opts.performanceMode || 'full',
        videoQuality: opts.videoQuality,
        maxFileSizeMB: opts.maxFileSizeMB,
        concurrency,
        isCancelled: () => this.cancelledIds.has(item.id),
        onProgress: (p: RenderRowProgress) => {
          if (this.cancelledIds.has(item.id)) return;
          item.percent = p.percent;
          item.fps = p.fps;
          item.speed = p.speed;
          this.emitProgressThrottled();
        },
      });

      if (this.cancelledIds.has(item.id)) return;
      item.status = 'done';
      item.percent = 100;
      item.encoderUsed = res.encoderUsed;
      item.elapsedMs = res.elapsedMs;
      this.emitChange();
    } catch (err) {
      if (this.cancelledIds.has(item.id)) return;
      item.status = 'failed';
      item.error = (err as Error).message;
      this.emitChange();
    } finally {
      this.contexts.delete(item.id);
      this.prewarmedIds.delete(item.id);
      if (item.status === 'done' || item.status === 'skipped') {
        this.retryContexts.delete(item.id);
      }
    }
  }
}

export const renderQueue = new RenderQueue();
