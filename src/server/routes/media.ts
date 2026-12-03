import { FastifyPluginAsync } from 'fastify';
import fs from 'fs';
import path from 'path';
import { isUnsafePathInput } from '../security.js';
import { resourcesDir, userDataDir } from '../services/storage.js';

const ALLOWED_SERVE_MEDIA_EXTS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
  '.flv',
  '.wmv',
  '.mpg',
  '.mpeg',
  '.ts',
  '.3gp',
  '.mp3',
  '.wav',
  '.aac',
  '.m4a',
  '.flac',
  '.ogg',
  '.wma',
  '.jpg',
  '.jpeg',
  '.png',
  '.apng',
  '.webp',
  '.gif',
  '.bmp',
  '.svg',
  '.tiff',
  '.tif',
  '.ico',
  '.avif',
  '.heic',
  '.heif',
]);

const SVG_SANDBOX_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.mov':
      return 'video/quicktime';
    case '.webm':
      return 'video/webm';
    case '.mkv':
      return 'video/x-matroska';
    case '.avi':
      return 'video/x-msvideo';
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.aac':
      return 'audio/aac';
    case '.m4a':
      return 'audio/mp4';
    case '.flac':
      return 'audio/flac';
    case '.ogg':
      return 'audio/ogg';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.apng':
      return 'image/apng';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.bmp':
      return 'image/bmp';
    case '.tiff':
    case '.tif':
      return 'image/tiff';
    case '.ico':
      return 'image/x-icon';
    case '.avif':
      return 'image/avif';
    case '.svg':
      return 'image/svg+xml';
    default:
      return 'application/octet-stream';
  }
}

export function resolveMediaDiskPath(rawPath: string): string {
  if (!rawPath || isUnsafePathInput(rawPath)) return '';
  if (path.isAbsolute(rawPath) && fs.existsSync(rawPath)) {
    const abs = path.resolve(rawPath);
    return /^(\\\\|\/\/)/.test(abs) ? '' : abs;
  }

  const userCandidate = path.resolve(userDataDir, rawPath);
  if (fs.existsSync(userCandidate)) {
    return userCandidate;
  }

  if (rawPath.startsWith('/')) {
    const pubSlashCandidate = path.join(resourcesDir, 'public', rawPath.replace(/^\/+/, ''));
    if (fs.existsSync(pubSlashCandidate)) {
      return pubSlashCandidate;
    }
  }

  const pubRelCandidate = path.join(resourcesDir, 'public', rawPath);
  if (fs.existsSync(pubRelCandidate)) {
    return pubRelCandidate;
  }

  const resCandidate = path.resolve(resourcesDir, rawPath);
  if (fs.existsSync(resCandidate)) {
    return resCandidate;
  }

  const fallback = path.resolve(rawPath);
  return /^(\\\\|\/\/)/.test(fallback) ? '' : fallback;
}

export const mediaRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get<{ Querystring: { path: string } }>('/media', async (req, reply) => {
    const rawPath = req.query.path;
    if (!rawPath) {
      return reply.status(400).send({ error: 'Missing path query parameter' });
    }
    if (isUnsafePathInput(rawPath)) {
      return reply.status(400).send({ error: 'Invalid or network UNC media path' });
    }

    const resolved = resolveMediaDiskPath(rawPath);
    if (!resolved || !fs.existsSync(resolved)) {
      return reply.status(404).send({ error: `File not found: ${resolved}` });
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      return reply.status(404).send({ error: `Cannot stat file: ${resolved}` });
    }
    if (!stat.isFile()) {
      return reply.status(404).send({ error: 'Target is not a regular file' });
    }
    const ext = path.extname(resolved).toLowerCase();
    if (!ALLOWED_SERVE_MEDIA_EXTS.has(ext)) {
      return reply.status(403).send({ error: 'Disallowed file type for media endpoint' });
    }
    const fileSize = stat.size;
    const mime = getMimeType(resolved);
    const securityHeaders: Record<string, string> = {
      'X-Content-Type-Options': 'nosniff',
      ...(mime === 'image/svg+xml' ? { 'Content-Security-Policy': SVG_SANDBOX_CSP } : {}),
    };
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, parseInt(parts[0], 10) || 0);
      const parsedEnd = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const end = Number.isFinite(parsedEnd) ? Math.min(fileSize - 1, parsedEnd) : fileSize - 1;

      if (start >= fileSize || end >= fileSize || start > end) {
        reply.header('Content-Range', `bytes */${fileSize}`);
        return reply.status(416).send('Requested range not satisfiable');
      }

      const chunkSize = end - start + 1;
      const stream = fs.createReadStream(resolved, { start, end });
      stream.on('error', () => {
        try {
          stream.destroy();
        } catch {}
      });
      req.raw.on('close', () => {
        try {
          stream.destroy();
        } catch {}
      });

      reply.status(206);
      reply.headers({
        ...securityHeaders,
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': mime,
      });

      return reply.send(stream);
    } else {
      reply.status(200);
      reply.headers({
        ...securityHeaders,
        'Content-Length': fileSize,
        'Content-Type': mime,
        'Accept-Ranges': 'bytes',
      });

      const stream = fs.createReadStream(resolved);
      stream.on('error', () => {
        try {
          stream.destroy();
        } catch {}
      });
      req.raw.on('close', () => {
        try {
          stream.destroy();
        } catch {}
      });
      return reply.send(stream);
    }
  });
};
