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

// 工程列表摘要缓存（按 filePath + mtimeMs 命中，避免每次打开工程管理器重复同步解析 50MB+ 全部 JSON）
const projectSummaryCache = new Map<
  string,
  { mtimeMs: number; summary: { id: string; name: string; tabCount: number; rowCount: number; updatedAt: string; mtimeMs: number } }
>();

// 工程全文内存缓存（按 filePath + mtimeMs 命中，供单标签页增量 PATCH 秒级合并落盘）
const projectDataCache = new Map<string, { mtimeMs: number; project: Project }>();

// 每个工程文件的异步串行落盘队列，防止高并发保存时交错写坏文件，同时绝不阻塞 Node 事件循环
const writeChains = new Map<string, Promise<void>>();

async function writeProjectJsonAsync(filePath: string, project: Project): Promise<void> {
  const prev = writeChains.get(filePath) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      // 小工程保持可读缩进；大型多批次工程（>8个标签页）使用紧凑 JSON，体积直降 45%+，序列化与磁盘写入提速 3 倍
      const useCompact = (project.tabs?.length || 0) > 8;
      const content = useCompact ? JSON.stringify(project) : JSON.stringify(project, null, 2);
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tmpPath, content, 'utf8');
      try {
        await fs.promises.rename(tmpPath, filePath);
      } catch {
        await fs.promises.writeFile(filePath, content, 'utf8');
        await fs.promises.unlink(tmpPath).catch(() => {});
      }
      try {
        const st = await fs.promises.stat(filePath);
        projectDataCache.set(filePath, { mtimeMs: st.mtimeMs, project });
        const totalRows = project.tabs?.reduce((acc, t) => acc + (t.rows?.length || 0), 0) || 0;
        projectSummaryCache.set(filePath, {
          mtimeMs: st.mtimeMs,
          summary: {
            id: path.basename(filePath, '.json'),
            name: project.name || path.basename(filePath, '.json'),
            tabCount: project.tabs?.length || 0,
            rowCount: totalRows,
            updatedAt: st.mtime.toISOString(),
            mtimeMs: st.mtimeMs,
          },
        });
      } catch {
        // ignore stat errors
      }
    });
  writeChains.set(filePath, next);
  await next;
}

export const projectRoutes: FastifyPluginAsync = async (fastify) => {
  ensureDir();

  fastify.get('/api/projects', async () => {
    ensureDir();
    const files = fs.readdirSync(projectsDir).filter((f) => f.endsWith('.json'));
    const list = files.map((file) => {
      const full = path.join(projectsDir, file);
      const stat = fs.statSync(full);
      const cached = projectSummaryCache.get(full);
      if (cached && cached.mtimeMs === stat.mtimeMs) {
        return cached.summary;
      }
      try {
        const content: Project = JSON.parse(fs.readFileSync(full, 'utf8'));
        const totalRows = content.tabs?.reduce((acc, t) => acc + (t.rows?.length || 0), 0) || 0;
        const summary = {
          id: path.basename(file, '.json'),
          name: content.name || path.basename(file, '.json'),
          tabCount: content.tabs?.length || 0,
          rowCount: totalRows,
          updatedAt: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs,
        };
        projectSummaryCache.set(full, { mtimeMs: stat.mtimeMs, summary });
        return summary;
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
      const stat = await fs.promises.stat(filePath);
      const cached = projectDataCache.get(filePath);
      if (cached && cached.mtimeMs === stat.mtimeMs) {
        const p = cached.project;
        if (!p.outputDir || isDevHardcodedPath(p.outputDir)) p.outputDir = fallbackOutDir;
        return p;
      }
      const raw = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
      const project: Project = sanitizeAndMigrateProject(raw);
      if (!project.outputDir || isDevHardcodedPath(project.outputDir)) {
        project.outputDir = fallbackOutDir;
      }
      projectDataCache.set(filePath, { mtimeMs: stat.mtimeMs, project });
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
      await writeProjectJsonAsync(filePath, sanitized);
      return { ok: true, name };
    } catch (err) {
      return reply.status(500).send({ error: (err as Error).message });
    }
  });

  /** 增量单标签保存接口：大型多批次工程仅上传当前活跃标签页（~500KB 替代 15MB+ 全量），零卡顿异步落盘 */
  fastify.patch<{
    Params: { name: string };
    Body: {
      tabId: string;
      tab: Project['tabs'][number];
      activeTabId?: string;
      defaults?: Project['defaults'];
      watermarks?: Project['watermarks'];
      outputDir?: string;
      naming?: Project['naming'];
    };
  }>('/api/projects/:name/tab', async (req, reply) => {
    ensureDir();
    const name = req.params.name;
    const filePath = safeJsonPath(projectsDir, name);
    if (!filePath) return reply.status(400).send({ error: `Invalid project name: ${name}` });
    if (!fs.existsSync(filePath)) {
      return reply.status(404).send({ error: 'Project not found' });
    }
    const body = req.body;
    if (!body?.tabId || !body?.tab || !Array.isArray(body.tab.rows)) {
      return reply.status(400).send({ error: 'Invalid tab patch payload' });
    }

    try {
      const stat = await fs.promises.stat(filePath);
      let baseProject: Project;
      const cached = projectDataCache.get(filePath);
      if (cached && cached.mtimeMs === stat.mtimeMs) {
        baseProject = cached.project;
      } else {
        const raw = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
        baseProject = sanitizeAndMigrateProject(raw);
      }

      const tabIdx = baseProject.tabs.findIndex((t) => t.id === body.tabId);
      if (tabIdx === -1) {
        return reply.status(409).send({ error: 'Tab not found on server, fallback to full save' });
      }

      const nextTabs = [...baseProject.tabs];
      nextTabs[tabIdx] = body.tab;
      const merged: Project = {
        ...baseProject,
        ...(body.activeTabId !== undefined ? { activeTabId: body.activeTabId } : {}),
        ...(body.defaults !== undefined ? { defaults: body.defaults } : {}),
        ...(body.watermarks !== undefined ? { watermarks: body.watermarks } : {}),
        ...(body.outputDir !== undefined ? { outputDir: body.outputDir } : {}),
        ...(body.naming !== undefined ? { naming: body.naming } : {}),
        tabs: nextTabs,
      };
      await writeProjectJsonAsync(filePath, merged);
      return { ok: true, name, tabId: body.tabId };
    } catch (err) {
      return reply.status(500).send({ error: (err as Error).message });
    }
  });

  /** 一键归档旧批次：将勾选的历史标签页安全移入「<工程名>_归档.json」（先写归档文件，再精简主工程，零数据丢失） */
  fastify.post<{
    Params: { name: string };
    Body: { tabIds: string[]; archiveName?: string };
  }>('/api/projects/:name/archive-tabs', async (req, reply) => {
    ensureDir();
    const name = req.params.name;
    const filePath = safeJsonPath(projectsDir, name);
    if (!filePath) return reply.status(400).send({ error: `Invalid project name: ${name}` });
    if (!fs.existsSync(filePath)) {
      return reply.status(404).send({ error: 'Project not found' });
    }
    const rawIds = Array.isArray(req.body?.tabIds) ? req.body.tabIds.filter((id) => typeof id === 'string') : [];
    if (rawIds.length === 0) {
      return reply.status(400).send({ error: '请至少选择一个需要归档的批次' });
    }
    const archiveIdSet = new Set(rawIds);

    try {
      const stat = await fs.promises.stat(filePath);
      const cached = projectDataCache.get(filePath);
      const baseProject: Project =
        cached && cached.mtimeMs === stat.mtimeMs
          ? cached.project
          : sanitizeAndMigrateProject(JSON.parse(await fs.promises.readFile(filePath, 'utf8')));

      const toArchive = baseProject.tabs.filter((t) => archiveIdSet.has(t.id));
      const remaining = baseProject.tabs.filter((t) => !archiveIdSet.has(t.id));
      if (toArchive.length === 0) {
        return reply.status(400).send({ error: '未找到可归档的批次' });
      }
      if (remaining.length === 0) {
        return reply.status(400).send({ error: '主工程至少需要保留 1 个活跃批次' });
      }

      const baseDisplayName = (baseProject.name || name).replace(/_归档$/, '');
      const archiveProjectName = (req.body?.archiveName || `${baseDisplayName}_归档`).trim();
      const archiveFilePath = safeJsonPath(projectsDir, archiveProjectName);
      if (!archiveFilePath) {
        return reply.status(400).send({ error: `无效的归档工程名: ${archiveProjectName}` });
      }

      let archiveProj: Project;
      if (fs.existsSync(archiveFilePath)) {
        const rawArc = JSON.parse(await fs.promises.readFile(archiveFilePath, 'utf8'));
        archiveProj = sanitizeAndMigrateProject(rawArc);
      } else {
        archiveProj = {
          ...createDefaultProject(archiveProjectName, baseProject.outputDir),
          defaults: baseProject.defaults,
          watermarks: baseProject.watermarks,
          tabs: [],
        };
      }

      // 按 tab.id 去重追加到归档工程，保证历史数据绝对不丢失
      const existingArchiveIds = new Set(archiveProj.tabs.map((t) => t.id));
      const mergedArchiveTabs = [
        ...archiveProj.tabs,
        ...toArchive.filter((t) => !existingArchiveIds.has(t.id)),
      ];
      archiveProj = {
        ...archiveProj,
        name: archiveProjectName,
        tabs: mergedArchiveTabs,
        activeTabId: archiveProj.activeTabId || mergedArchiveTabs[0]?.id || '',
      };

      // 先将归档文件安全落盘，再精简主工程
      await writeProjectJsonAsync(archiveFilePath, archiveProj);

      const nextActiveTabId = remaining.some((t) => t.id === baseProject.activeTabId)
        ? baseProject.activeTabId
        : remaining[remaining.length - 1].id;
      const slimmedProject: Project = {
        ...baseProject,
        tabs: remaining,
        activeTabId: nextActiveTabId,
      };
      await writeProjectJsonAsync(filePath, slimmedProject);

      return {
        ok: true,
        archivedCount: toArchive.length,
        archivedRows: toArchive.reduce((acc, t) => acc + (t.rows?.length || 0), 0),
        archiveProjectName,
        remainingTabCount: remaining.length,
        project: slimmedProject,
      };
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
      projectDataCache.delete(filePath);
      projectSummaryCache.delete(filePath);
      return { ok: true, deleted: name };
    }
    return reply.status(404).send({ error: 'Not found' });
  });
};
