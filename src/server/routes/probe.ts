import { FastifyPluginAsync } from 'fastify';
import { probeFiles, probeMedia } from '../services/probe.js';
import { extractThumbnail, extractFrames } from '../services/frames.js';

export const probeRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post<{ Body: { paths: string[] } }>('/api/probe', async (req) => {
    const paths = req.body?.paths || [];
    const result = await probeFiles(paths);
    return { probeMap: result };
  });

  fastify.post<{ Body: { path: string; t?: number } }>('/api/thumb', async (req, reply) => {
    const { path: filePath, t = 1 } = req.body || {};
    if (!filePath) {
      return reply.status(400).send({ error: 'Missing path' });
    }
    try {
      const thumbPath = await extractThumbnail(filePath, t);
      return { thumbPath, thumbUrl: `/media?path=${encodeURIComponent(thumbPath)}` };
    } catch (err) {
      return reply.status(500).send({ error: (err as Error).message });
    }
  });

  fastify.post<{ Body: { path: string; count?: number } }>('/api/frames', async (req, reply) => {
    const { path: filePath, count = 6 } = req.body || {};
    if (!filePath) {
      return reply.status(400).send({ error: 'Missing path' });
    }
    try {
      const framePaths = await extractFrames(filePath, count);
      return {
        framePaths,
        frameUrls: framePaths.map((fp) => `/media?path=${encodeURIComponent(fp)}`),
      };
    } catch (err) {
      return reply.status(500).send({ error: (err as Error).message });
    }
  });
};
