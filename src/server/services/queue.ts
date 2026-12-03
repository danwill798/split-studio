import fs from 'fs';
import os from 'os';
import path from 'path';
import { EventEmitter } from 'events';
import { Row, Preset, Project, RenderSpec, TabLayout, GridNode } from '../../shared/types.js';
import { BUILTIN_PRESETS, DEFAULT_PROJECT_DEFAULTS } from '../../shared/defaults.js';
import { resolveRow, isRowIntroEnabled, isRowOutroEnabled } from '../../shared/resolve.js';
import { IndexFormat, ExportNameSource, resolveBaseName, dedupeNames } from '../../shared/naming.js';
import { probeFiles } from './probe.js';
import { renderCardStill, renderWatermarkStill, rasterizeSvgToPng } from './stills.js';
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
  id: string; // rowId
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
  nameSource?: ExportNameSource;
  customPrefix?: string;
  includeLayoutTag?: boolean;
  performanceMode?: 'silent' | 'full';
  videoQuality?: 'ultra' | 'high' | 'fast';
  autoDateFolder?: boolean;
}

interface QueueItemContext {
  project: Project;
  presets: Preset[];
  opts: EnqueueOptions;
  /** 批内预去重后的安全文件名（不含 .mp4），彻底杜绝无序号前缀时同标题并发互覆 */
  dedupedBaseName?: string;
}

class RenderQueue extends EventEmitter {
  private items: Map<string, QueueItem> = new Map();
  private contexts: Map<string, QueueItemContext> = new Map();
  private isProcessing = false;
  private cancelledIds = new Set<string>();
  private currentOpts: EnqueueOptions = {};
  private activeOutputDir?: string;
  private progressTimer: NodeJS.Timeout | null = null;

  public getState(): QueueState {
    const rawItems = Array.from(this.items.values());
    let completed = 0;
    let failed = 0;
    let skipped = 0;
    // SSE 高频推送仅传输轻量摘要字段，剥离 customLayers / gridLayout / shortExtraClips 等大对象，大幅降低序列化与前端解析开销
    const items: QueueItem[] = rawItems.map((i) => {
      if (i.status === 'done') completed++;
      else if (i.status === 'failed') failed++;
      else if (i.status === 'skipped') skipped++;
      return {
        id: i.id,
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
    opts: EnqueueOptions = {}
  ): QueueState {
    this.currentOpts = opts;

    // 按日期（如 2026-10-09）自动新建批次输出目录，同日多次导出顺延 _02, _03；
    // 若盘符在本机不存在（如跨电脑复制工程含 G:\），自动安全回退到软件内置 out 目录
    let effectiveOutputDir = resolveSafeOutputBaseDir(opts.outputDir || project.outputDir);
    if (opts.autoDateFolder ?? true) {
      const allocated = allocateDateOutputDir(effectiveOutputDir, true);
      effectiveOutputDir = allocated.dirPath;
    }
    this.activeOutputDir = effectiveOutputDir;
    const projectSnapshot: Project = { ...project, outputDir: effectiveOutputDir };

    const tab = projectSnapshot.tabs.find((t) => t.id === tabId) || projectSnapshot.tabs[0];
    if (!tab) throw new Error('Tab not found');

    const targetRows = rowIds.length > 0
      ? tab.rows.filter((r) => rowIds.includes(r.id))
      : tab.rows;

    // 批内预计算并去重全部目标文件名（大小写不敏感，重名自动追加 _2, _3），防止关闭序号前缀时并发覆盖丢片
    const defaults = projectSnapshot.defaults || DEFAULT_PROJECT_DEFAULTS;
    const rawNames = targetRows.map((row, i) => {
      const rowIndex = tab.rows.findIndex((r) => r.id === row.id) + 1;
      const idx = rowIndex > 0 ? rowIndex : i + 1;
      const preset =
        presets.find((p) => p.id === (row.presetId || defaults.presetId)) ||
        BUILTIN_PRESETS.find((p) => p.id === (row.presetId || defaults.presetId)) ||
        presets[0] ||
        BUILTIN_PRESETS[0];
      const layout = row.layout || tab.layout || 'split2';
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
        },
        {
          includeIndex: opts.includeIndex,
          indexFormat: opts.indexFormat,
          nameSource: opts.nameSource,
          customPrefix: opts.customPrefix,
          includeLayoutTag: opts.includeLayoutTag,
        }
      );
    });
    const uniqueNames = dedupeNames(rawNames);

    for (let i = 0; i < targetRows.length; i++) {
      const row = targetRows[i];
      this.cancelledIds.delete(row.id);
      const rowIndex = tab.rows.findIndex((r) => r.id === row.id) + 1;
      this.contexts.set(row.id, {
        project: projectSnapshot,
        presets,
        opts: { ...opts, outputDir: effectiveOutputDir },
        dedupedBaseName: uniqueNames[i],
      });
      this.items.set(row.id, {
        id: row.id,
        index: rowIndex > 0 ? rowIndex : i + 1,
        row,
        tabLayout: tab.layout,
        tabGridLayout: tab.gridLayout,
        status: 'pending',
        percent: 0,
        fps: 0,
        speed: '',
      });
    }

    this.emitChange();
    void this.processQueue(projectSnapshot, presets);
    return this.getState();
  }

  public cancel(rowId?: string): void {
    if (rowId) {
      this.cancelledIds.add(rowId);
      killFfmpegProcess(rowId);
      const item = this.items.get(rowId);
      if (item && item.status !== 'done') {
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
    this.progressTimer = setTimeout(() => {
      this.progressTimer = null;
      this.emit('change', this.getState());
    }, 280);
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
          Math.min(4, this.currentOpts.concurrency || settings.concurrency || 2)
        );
        // 纯 CPU 编码（无 NVIDIA 显卡或手动指定 libx264）时自动限制安全并发上限（1~2 路），避免低配/办公笔记本同时跑 4 路 x264 卡死
        let isCpuOnly = settings.encoder === 'libx264';
        const queueFfCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg', rootDir);
        if (!isCpuOnly && queueFfCheck.ok) {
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
              ctx?.dedupedBaseName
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
    dedupedBaseName?: string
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
          nameSource: opts.nameSource,
          customPrefix: opts.customPrefix,
          includeLayoutTag: opts.includeLayoutTag,
        },
        item.tabLayout,
        item.tabGridLayout
      );
      // 若批内存在同标题重名任务，使用预去重后的唯一文件名
      if (dedupedBaseName) {
        spec.outputPath = path.join(project.outputDir, `${dedupedBaseName}.mp4`);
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
      const textLayers = spec.layers.filter((l) => l.type === 'textCard' || l.type === 'waCard');
      const stillResults = await Promise.all(
        textLayers.map(async (layer) => {
          const res = await renderCardStill(layer as any, layer.text, spec.width, spec.height);
          return { id: layer.id, filePath: res.filePath };
        })
      );
      for (const r of stillResults) {
        stillPaths[r.id] = r.filePath;
      }

      // 渲染启用中的 AI 水印 (VideoKit 架构移植)
      let watermarkPath: string | undefined;
      const activeWatermarks = (project.watermarks || []).filter((w) => w.enabled);
      if (activeWatermarks.length > 0) {
        try {
          const wmRes = await renderWatermarkStill(activeWatermarks, spec.width, spec.height);
          if (wmRes?.filePath) {
            watermarkPath = wmRes.filePath;
          }
        } catch (err) {
          console.warn('[Queue] 水印渲染异常，跳过水印合成:', (err as Error).message);
        }
      }

      if (this.cancelledIds.has(item.id)) return;

      // 6. FFmpeg 合成（应用静默低占用 / 全力极速模式）
      item.status = 'encoding';
      this.emitChange();

      const res = await renderRowWithFfmpeg(spec, {
        taskId: item.id,
        stillPaths,
        watermarkPath,
        performanceMode: opts.performanceMode || 'full',
        videoQuality: opts.videoQuality,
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
    }
  }
}

export const renderQueue = new RenderQueue();
