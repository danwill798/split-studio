import { FastifyPluginAsync } from 'fastify';
import fs from 'fs';
import path from 'path';
import { renderQueue } from '../services/queue.js';
import {
  allocateDateOutputDir,
  dataDir,
  defaultOutputDir,
  getSettings,
  isDevHardcodedPath,
  resolveSafeOutputBaseDir,
} from '../services/storage.js';
import { isUnsafePathInput, safeJsonPath } from '../security.js';
import { Project, Preset } from '../../shared/types.js';
import type {
  ExportNameSource,
  ExportDateFormat,
  FilenameIllegalCharMode,
  ExportSubfolderMode,
} from '../../shared/naming.js';
import { BUILTIN_PRESETS } from '../../shared/defaults.js';
import { sanitizeAndMigrateProject } from '../../shared/migrate.js';

export const renderRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post<{
    Body: {
      projectName: string;
      tabId: string;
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
      project?: Project;
    };
  }>('/api/render', async (req, reply) => {
    const {
      projectName,
      tabId,
      project: incomingProject,
      rowIds = [],
      overwrite = true,
      concurrency,
      outputDir,
      includeIndex,
      indexFormat,
      startIndex,
      nameSource,
      customTemplate,
      customPrefix,
      customSuffix,
      includeLayoutTag,
      dateFormat,
      scheduleStartDate,
      schedulePerDay,
      maxTitleLength,
      illegalCharMode,
      subfolderMode,
      performanceMode,
      videoQuality,
      maxFileSizeMB,
      autoDateFolder,
    } = req.body || {};
    if (!tabId) {
      return reply.status(400).send({ error: 'Missing tabId' });
    }

    let project: Project | null = incomingProject || null;
    const pDir = path.join(dataDir, 'projects');

    if (!project) {
      if (projectName) {
        const directPath = safeJsonPath(pDir, projectName);
        if (directPath && fs.existsSync(directPath)) {
          try {
            project = JSON.parse(fs.readFileSync(directPath, 'utf8'));
          } catch {}
        }
      }

      if (!project && fs.existsSync(pDir)) {
        const files = fs.readdirSync(pDir).filter((f) => f.endsWith('.json'));
        // 尝试按内部 name 匹配
        for (const f of files) {
          try {
            const p = JSON.parse(fs.readFileSync(path.join(pDir, f), 'utf8'));
            if (p.name === projectName || path.basename(f, '.json') === projectName) {
              project = p;
              break;
            }
          } catch {}
        }
        // 如果依然没有找到，回退到最近修改的工程文件
        if (!project && files.length > 0) {
          const sorted = files
            .map((f) => ({ f, mtime: fs.statSync(path.join(pDir, f)).mtimeMs }))
            .sort((a, b) => b.mtime - a.mtime);
          project = JSON.parse(fs.readFileSync(path.join(pDir, sorted[0].f), 'utf8'));
        }
      }
    }

    if (!project) {
      return reply.status(404).send({ error: 'Project not found' });
    }

    // 清洗并迁移工程数据（如修正异常负音量、规范化图层坐标）
    sanitizeAndMigrateProject(project);
    const currentSettings = getSettings();
    if (!project.outputDir || isDevHardcodedPath(project.outputDir)) {
      project.outputDir = currentSettings.outputDir || defaultOutputDir;
    }

    // 自动备份/同步保存当前用于渲染的工程（通过安全路径防穿越与非法文件名）
    try {
      const safeName = String(project.name || projectName || 'current')
        .replace(/[\\/:*?"<>|\x00-\x1F]/g, '_')
        .replace(/\.\.+/g, '_')
        .trim() || 'current';
      const saveTarget = safeJsonPath(pDir, safeName);
      if (saveTarget) {
        if (!fs.existsSync(pDir)) fs.mkdirSync(pDir, { recursive: true });
        fs.writeFileSync(saveTarget, JSON.stringify(project, null, 2), 'utf8');
      }
    } catch {}

    // 如果指定了新的输出目录，校验非 UNC/控制字符后更新 project.outputDir
    let safeOutputDir: string | undefined;
    if (outputDir !== undefined && outputDir !== null && String(outputDir).trim() !== '') {
      if (isUnsafePathInput(outputDir)) {
        return reply.status(400).send({ error: 'Invalid or network UNC outputDir' });
      }
      safeOutputDir = resolveSafeOutputBaseDir(String(outputDir).trim());
      if (/^(\\\\|\/\/)/.test(safeOutputDir)) {
        return reply.status(400).send({ error: 'Network UNC outputDir is not allowed' });
      }
      project.outputDir = safeOutputDir;
    }

    // 读取所有预设（合并内置预设与用户自定义预设）
    const presetsDir = path.join(dataDir, 'presets');
    const presets: Preset[] = [...BUILTIN_PRESETS];
    if (fs.existsSync(presetsDir)) {
      const files = fs.readdirSync(presetsDir).filter((f) => f.endsWith('.json'));
      for (const f of files) {
        try {
          const p = JSON.parse(fs.readFileSync(path.join(presetsDir, f), 'utf8')) as Preset;
          if (!presets.some((b) => b.id === p.id)) {
            presets.push(p);
          }
        } catch {
          // ignore
        }
      }
    }

    const savedSettings = getSettings();
    const resolvedSubfolderMode: ExportSubfolderMode =
      subfolderMode ??
      (autoDateFolder === false
        ? 'none'
        : savedSettings.exportSubfolderMode || (savedSettings.autoDateFolder === false ? 'none' : 'date'));
    const state = renderQueue.enqueue(
      project,
      tabId,
      rowIds,
      presets,
      {
        overwrite,
        concurrency,
        outputDir: safeOutputDir,
        includeIndex: includeIndex ?? savedSettings.includeIndex,
        indexFormat: indexFormat ?? savedSettings.indexFormat,
        startIndex: startIndex ?? savedSettings.exportStartIndex,
        nameSource: nameSource ?? savedSettings.exportNameSource,
        customTemplate: customTemplate !== undefined ? customTemplate : savedSettings.exportCustomTemplate,
        customPrefix: customPrefix !== undefined ? customPrefix : savedSettings.exportNamePrefix,
        customSuffix: customSuffix !== undefined ? customSuffix : savedSettings.exportNameSuffix,
        includeLayoutTag: includeLayoutTag ?? savedSettings.exportIncludeLayoutTag,
        dateFormat: dateFormat ?? savedSettings.exportDateFormat,
        scheduleStartDate:
          scheduleStartDate !== undefined ? scheduleStartDate : savedSettings.exportScheduleStartDate,
        schedulePerDay: schedulePerDay ?? savedSettings.exportSchedulePerDay,
        maxTitleLength: maxTitleLength ?? savedSettings.exportMaxTitleLength,
        illegalCharMode: illegalCharMode ?? savedSettings.exportIllegalCharMode,
        subfolderMode: resolvedSubfolderMode,
        importTitleRule: savedSettings.importTitleRule,
        performanceMode,
        videoQuality,
        maxFileSizeMB:
          typeof maxFileSizeMB === 'number' && Number.isFinite(maxFileSizeMB) && maxFileSizeMB > 0
            ? maxFileSizeMB
            : null,
        autoDateFolder:
          resolvedSubfolderMode === 'date' ||
          resolvedSubfolderMode === 'date_tab' ||
          resolvedSubfolderMode === 'date_layout',
      }
    );
    return { ok: true, state };
  });

  fastify.get<{ Querystring: { baseDir?: string } }>('/api/render/next-folder', async (req, reply) => {
    const settings = getSettings();
    if (req.query.baseDir && isUnsafePathInput(req.query.baseDir)) {
      return reply.status(400).send({ error: 'Invalid or network UNC baseDir' });
    }
    const baseDir = req.query.baseDir ? path.resolve(req.query.baseDir.trim()) : settings.outputDir;
    const allocated = allocateDateOutputDir(baseDir, false, renderQueue.getReservedOutputDirs());
    return allocated;
  });

  fastify.post<{ Body: { jobId?: string; rowId?: string } }>('/api/render/cancel', async (req) => {
    renderQueue.cancel(req.body?.jobId || req.body?.rowId);
    return { ok: true, state: renderQueue.getState() };
  });

  fastify.post<{ Body: { jobId: string } }>('/api/render/remove', async (req, reply) => {
    const jobId = String(req.body?.jobId || '').trim();
    if (!jobId) return reply.status(400).send({ error: 'Missing jobId' });
    const removed = renderQueue.removePending(jobId);
    return { ok: removed, state: renderQueue.getState() };
  });

  fastify.post<{ Body: { jobId: string } }>('/api/render/prioritize', async (req, reply) => {
    const jobId = String(req.body?.jobId || '').trim();
    if (!jobId) return reply.status(400).send({ error: 'Missing jobId' });
    const moved = renderQueue.prioritize(jobId);
    return { ok: moved, state: renderQueue.getState() };
  });

  fastify.post('/api/render/clear-finished', async () => {
    const removed = renderQueue.clearFinished();
    return { ok: true, removed, state: renderQueue.getState() };
  });

  fastify.post<{ Body: { jobId?: string } }>('/api/render/retry-failed', async (req) => {
    const retried = renderQueue.retryFailed(req.body?.jobId);
    return { ok: retried > 0, retried, state: renderQueue.getState() };
  });

  fastify.get('/api/render/state', async () => {
    return renderQueue.getState();
  });

  // Server-Sent Events (SSE) 推送渲染队列状态
  fastify.get('/api/events', async (req, reply) => {
    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.flushHeaders?.();

    const sendState = () => {
      try {
        const data = JSON.stringify(renderQueue.getState());
        reply.raw.write(`event: queue_update\ndata: ${data}\n\n`);
      } catch {
        // ignore write error if client disconnected
      }
    };

    // 建立连接立即推送一次
    sendState();

    const onChange = () => {
      sendState();
    };

    renderQueue.on('change', onChange);

    req.raw.on('close', () => {
      renderQueue.off('change', onChange);
    });
  });
};
