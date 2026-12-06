import { FastifyPluginAsync } from 'fastify';
import {
  applyPendingUpdate,
  checkForUpdates,
  fetchHistoryReleases,
  getUpdateInfo,
  getUpdateStatus,
  setUpdateChannel,
} from '../services/updater.js';
import type { UpdateChannel } from '../../shared/version.js';

export const updateRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/update/info', async () => {
    return getUpdateInfo();
  });

  fastify.get('/api/update/status', async () => {
    return getUpdateStatus();
  });

  fastify.put<{ Body: { channel?: string } }>('/api/update/channel', async (req) => {
    const ch: UpdateChannel = req.body?.channel === 'beta' ? 'beta' : 'stable';
    const saved = setUpdateChannel(ch);
    return { ok: true, channel: saved };
  });

  fastify.post<{ Body: { channel?: string } }>('/api/update/check', async (req) => {
    const ch: UpdateChannel | undefined =
      req.body?.channel === 'beta'
        ? 'beta'
        : req.body?.channel === 'stable'
        ? 'stable'
        : undefined;
    return checkForUpdates(ch);
  });

  fastify.get<{ Querystring: { refresh?: string } }>('/api/update/releases', async (req) => {
    const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    return fetchHistoryReleases(forceRefresh);
  });

  fastify.post('/api/update/apply', async () => {
    return applyPendingUpdate();
  });
};
