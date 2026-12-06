import { FastifyPluginAsync } from 'fastify';
import fs from 'fs';
import path from 'path';
import { Project } from '../../shared/types.js';
import { createDefaultProject } from '../../shared/defaults.js';
import { sanitizeAndMigrateProject } from '../../shared/migrate.js';
import { dataDir, defaultOutputDir, getSettings, isDevHardcodedPath } from '../services/storage.js';
import { onProjectUpdated } from '../services/projectEvents.js';
import { safeJsonPath } from '../security.js';

const projectsDir = path.join(dataDir, 'projects');

function ensureDir() {
  if (!fs.existsSync(projectsDir)) {
    fs.mkdirSync(projectsDir, { recursive: true });
  }
}

export const projectRoutes: FastifyPluginAsync = async (fastify) => {
  ensureDir();

  fastify.get('/api/projects', async () => {
    ensureDir();
    const files = fs.readdirSync(projectsDir).filter((f) => f.endsWith('.json'));
    const list = files.map((file) => {
      const full = path.join(projectsDir, file);
      const stat = fs.statSync(full);
      try {
        const content: Project = JSON.parse(fs.readFileSync(full, 'utf8'));
        const totalRows = content.tabs?.reduce((acc, t) => acc + (t.rows?.length || 0), 0) || 0;
        return {
          id: path.basename(file, '.json'),
          name: content.name || path.basename(file, '.json'),
          tabCount: content.tabs?.length || 0,
          rowCount: totalRows,
          updatedAt: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs,
        };
      } catch {
        return {
          id: path.basename(file, '.json'),
          name: path.basename(file, '.json'),
          tabCount: 0,
          rowCount: 0,
          updatedAt: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs,
        };
      }
    });

    list.sort((a, b) => b.mtimeMs - a.mtimeMs);

    return { projects: list };
  });

  /** SSE 实时通知：当 MCP 接口修改工程时，推送给已开启 MCP 的前端界面热刷新 */
  fastify.get('/api/projects/events', async (req, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    reply.raw.write(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);

    const unsub = onProjectUpdated((ev) => {
      try {
        reply.raw.write(`data: ${JSON.stringify(ev)}\n\n`);
      } catch {
        // ignore closed socket
      }
    });

    const keepAlive = setInterval(() => {
      try {
        reply.raw.write(': keepalive\n\n');
      } catch {
        // ignore
      }
    }, 25000);

    req.raw.on('close', () => {
      clearInterval(keepAlive);
      unsub();
    });
    return reply;
  });

  fastify.get<{ Params: { name: string } }>('/api/projects/:name', async (req, reply) => {
    ensureDir();
    const name = req.params.name;
    const filePath = safeJsonPath(projectsDir, name);
    if (!filePath) return reply.status(400).send({ error: `Invalid project name: ${name}` });

    const fallbackOutDir = getSettings().outputDir || defaultOutputDir;
    if (!fs.existsSync(filePath)) {
      if (name === 'default' || name === 'current') {
        const defaultProj = createDefaultProject('默认工程', fallbackOutDir);
        fs.writeFileSync(filePath, JSON.stringify(defaultProj, null, 2), 'utf8');
        return defaultProj;
      }
      return reply.status(404).send({ error: `Project not found: ${name}` });
    }

    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const project: Project = sanitizeAndMigrateProject(raw);
      if (!project.outputDir || isDevHardcodedPath(project.outputDir)) {
        project.outputDir = fallbackOutDir;
      }
      return project;
    } catch (err) {
      return reply.status(500).send({ error: `Failed to read project: ${(err as Error).message}` });
    }
  });

  fastify.put<{ Params: { name: string }; Body: Project }>('/api/projects/:name', async (req, reply) => {
    ensureDir();
    const name = req.params.name;
    const filePath = safeJsonPath(projectsDir, name);
    if (!filePath) return reply.status(400).send({ error: `Invalid project name: ${name}` });

    try {
      const sanitized = sanitizeAndMigrateProject(req.body);
      if (!sanitized.outputDir || isDevHardcodedPath(sanitized.outputDir)) {
        sanitized.outputDir = getSettings().outputDir || defaultOutputDir;
      }
      fs.writeFileSync(filePath, JSON.stringify(sanitized, null, 2), 'utf8');
      return { ok: true, name };
    } catch (err) {
      return reply.status(500).send({ error: (err as Error).message });
    }
  });

  fastify.delete<{ Params: { name: string } }>('/api/projects/:name', async (req, reply) => {
    ensureDir();
    const name = req.params.name;
    const filePath = safeJsonPath(projectsDir, name);
    if (!filePath) return reply.status(400).send({ error: `Invalid project name: ${name}` });

    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return { ok: true, deleted: name };
    }
    return reply.status(404).send({ error: 'Not found' });
  });
};
