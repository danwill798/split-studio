import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import path from 'path';
import fs from 'fs';
import { settingsRoutes } from './routes/settings.js';
import { projectRoutes } from './routes/projects.js';
import { presetRoutes } from './routes/presets.js';
import { mediaRoutes } from './routes/media.js';
import { probeRoutes } from './routes/probe.js';
import { fsRoutes } from './routes/fs.js';
import { renderRoutes } from './routes/render.js';
import { stickerRoutes } from './routes/stickers.js';
import { mcpRoutes } from './routes/mcp.js';
import { updateRoutes } from './routes/update.js';
import { mediaGenderRoutes } from './routes/media-gender.js';
import { subtitleRoutes } from './routes/subtitles.js';
import { getSettings, resourcesDir as defaultResourcesDir } from './services/storage.js';
import { ElectronStillRenderFn, setStillRenderer } from './services/stills.js';
import { detectGpuCapabilities } from './services/gpu-probe.js';
import {
  APP_ID,
  clearRuntimeFileIfOwned,
  computeInstanceId,
  sanitizeMcpServerName,
  writeRuntimeFile,
} from './services/runtime.js';
import { ALLOWED_ORIGINS, registerAllowedPort, registerSecurityGuard, validateBinaryPath } from './security.js';

export interface StartServerOptions {
  port?: number;
  distDir?: string;
  resourcesDir?: string;
  stillRenderer?: ElectronStillRenderFn;
}

export async function startServer(
  opts: StartServerOptions = {}
): Promise<{ port: number; close: () => Promise<void> }> {
  process.on('uncaughtException', (err: any) => {
    const code = err?.code || '';
    if (code === 'ECONNRESET' || code === 'EPIPE' || code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    console.error('[Server] Uncaught exception (recovered):', err?.message || err);
  });
  process.on('unhandledRejection', (reason: any) => {
    console.error('[Server] Unhandled rejection (recovered):', reason?.message || reason);
  });

  if (opts.stillRenderer) {
    setStillRenderer(opts.stillRenderer);
  }

  const fastify = Fastify({
    logger: false,
    bodyLimit: 100 * 1024 * 1024,
  });

  registerSecurityGuard(fastify);

  await fastify.register(cors, {
    origin: (origin, cb) => cb(null, !origin || ALLOWED_ORIGINS.has(origin)),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await fastify.register(settingsRoutes);
  await fastify.register(projectRoutes);
  await fastify.register(presetRoutes);
  await fastify.register(mediaRoutes);
  await fastify.register(probeRoutes);
  await fastify.register(fsRoutes);
  await fastify.register(renderRoutes);
  await fastify.register(stickerRoutes);
  await fastify.register(mcpRoutes);
  await fastify.register(updateRoutes);
  await fastify.register(mediaGenderRoutes);
  await fastify.register(subtitleRoutes);

  const resDir = opts.resourcesDir || defaultResourcesDir;

  const publicFontsPath = path.join(resDir, 'public', 'fonts');
  if (fs.existsSync(publicFontsPath)) {
    await fastify.register(fastifyStatic, {
      root: publicFontsPath,
      prefix: '/fonts/',
      decorateReply: false,
      setHeaders: (reply, filePath) => {
        reply.header('Access-Control-Allow-Origin', '*');
        reply.header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        reply.header('X-Content-Type-Options', 'nosniff');
        if (filePath && filePath.toLowerCase().endsWith('.svg')) {
          reply.header(
            'Content-Security-Policy',
            "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox"
          );
        }
      },
    });
  }

  const publicStickersPath = path.join(resDir, 'public', 'stickers');
  if (fs.existsSync(publicStickersPath)) {
    await fastify.register(fastifyStatic, {
      root: publicStickersPath,
      prefix: '/stickers/',
      decorateReply: false,
      setHeaders: (reply, filePath) => {
        reply.header('Access-Control-Allow-Origin', '*');
        reply.header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        reply.header('X-Content-Type-Options', 'nosniff');
        if (filePath && filePath.toLowerCase().endsWith('.svg')) {
          reply.header(
            'Content-Security-Policy',
            "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox"
          );
        }
      },
    });
  }

  const publicModelsPath = path.join(resDir, 'public', 'models');
  if (fs.existsSync(publicModelsPath)) {
    await fastify.register(fastifyStatic, {
      root: publicModelsPath,
      prefix: '/models/',
      decorateReply: false,
      setHeaders: (reply) => {
        reply.header('Access-Control-Allow-Origin', '*');
        reply.header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        reply.header('X-Content-Type-Options', 'nosniff');
      },
    });
  }

  const distPath = opts.distDir || path.join(resDir, 'dist');
  if (fs.existsSync(distPath)) {
    await fastify.register(fastifyStatic, {
      root: distPath,
      prefix: '/',
    });
  }

  const requestedPort = opts.port ?? (Number(process.env.SPLIT_STUDIO_PORT) || 0);
  const host = '127.0.0.1';

  await fastify.listen({ port: requestedPort, host });
  const addr = fastify.server.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  registerAllowedPort(boundPort);

  const bootSettings = getSettings();
  const instanceId = computeInstanceId(APP_ID, resDir);
  try {
    writeRuntimeFile({
      appId: APP_ID,
      instanceId,
      serverName: sanitizeMcpServerName(bootSettings.mcpServerName, APP_ID),
      rootDir: resDir,
      port: boundPort,
      host,
      pid: process.pid,
      startedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('[Server] writeRuntimeFile warning:', (err as Error).message);
  }

  console.log(`[Server] Split Studio backend running at http://${host}:${boundPort} (instance=${instanceId})`);

  const bootFfCheck = validateBinaryPath(bootSettings.ffmpegPath, 'ffmpeg', resDir);
  if (bootFfCheck.ok) {
    detectGpuCapabilities(bootFfCheck.resolved).catch(() => {});
  }

  return {
    port: boundPort,
    close: async () => {
      clearRuntimeFileIfOwned(process.pid);
      await fastify.close();
    },
  };
}
