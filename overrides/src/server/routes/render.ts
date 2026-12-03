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
} from '../services/storage.js';
import { isUnsafePathInput, safeJsonPath } from '../security.js';
import { Project, Preset } from '../../shared/types.js';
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
      performanceMode?: 'silent' | 'full';
      videoQuality?: 'ultra' | 'high' | 'fast';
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
      performanceMode,
      videoQuality,
      autoDateFolder = true,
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
        for (const f of files) {
          try {
            const p = JSON.parse(fs.readFileSync(path.join(pDir, f), 'utf8'));
            if (p.name === projectName || path.basename(f, '.json') === projectName) {
              project = p;
              break;
            }
          } catch {}
        }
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

    sanitizeAndMigrateProject(project);
    const settings = getSettings();
    const fallbackOut = settings.outputDir || defaultOutputDir;
    if (!project.outputDir || isDevHardcodedPath(project.outputDir)) {
      project.outputDir = fallbackOut;
    }

    try {
      const safeName =
        String(project.name || projectName || 'current')
          .replace(/[\\/:*?"<>|\x00-\x1F]/g, '_')
          .replace(/\.\.+/g, '_')
          .trim() || 'current';
      const saveTarget = safeJsonPath(pDir, safeName);
      if (saveTarget) {
        if (!fs.existsSync(pDir)) fs.mkdirSync(pDir, { recursive: true });
        fs.writeFileSync(saveTarget, JSON.stringify(project, null, 2), 'utf8');
      }
    } catch {}

    let safeOutputDir: string | undefined;
    if (outputDir !== undefined && outputDir !== null && String(outputDir).trim() !== '') {
      if (isUnsafePathInput(outputDir)) {
        return reply.status(400).send({ error: 'Invalid or network UNC outputDir' });
      }
      safeOutputDir = path.resolve(String(outputDir).trim());
      if (/^(\\\\|\/\/)/.test(safeOutputDir)) {
        return reply.status(400).send({ error: 'Network UNC outputDir is not allowed' });
      }
      project.outputDir = safeOutputDir;
    }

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

    const state = renderQueue.enqueue(project, tabId, rowIds, presets, {
      overwrite,
      concurrency,
      outputDir: safeOutputDir,
      includeIndex,
      indexFormat,
      performanceMode,
      videoQuality,
      autoDateFolder,
    });
    return { ok: true, state };
  });

  fastify.get<{ Querystring: { baseDir?: string } }>('/api/render/next-folder', async (req, reply) => {
    const settings = getSettings();
    if (req.query.baseDir && isUnsafePathInput(req.query.baseDir)) {
      return reply.status(400).send({ error: 'Invalid or network UNC baseDir' });
    }
    const baseDir = req.query.baseDir ? path.resolve(req.query.baseDir.trim()) : settings.outputDir;
    const allocated = allocateDateOutputDir(baseDir, false);
    return allocated;
  });

  fastify.post<{ Body: { rowId?: string } }>('/api/render/cancel', async (req) => {
    renderQueue.cancel(req.body?.rowId);
    return { ok: true, state: renderQueue.getState() };
  });

  fastify.get('/api/render/state', async () => {
    return renderQueue.getState();
  });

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
        // ignore
      }
    };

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
