import { FastifyInstance } from 'fastify';
import path from 'path';

const PORTS = [
  5173,
  5174,
  5184,
  ...(process.env.SPLIT_STUDIO_PORT ? [Number(process.env.SPLIT_STUDIO_PORT)] : []),
];
const HOSTS = ['localhost', '127.0.0.1'];

export const ALLOWED_ORIGINS = new Set(
  HOSTS.flatMap((h) => PORTS.map((p) => `http://${h}:${p}`))
);

const ALLOWED_HOSTS = new Set(HOSTS.flatMap((h) => PORTS.map((p) => `${h}:${p}`)));

export function registerAllowedPort(port: number): void {
  if (!Number.isFinite(port) || port <= 0) return;
  for (const h of HOSTS) {
    ALLOWED_ORIGINS.add(`http://${h}:${port}`);
    ALLOWED_HOSTS.add(`${h}:${port}`);
  }
}

export function safeJsonPath(dir: string, name: string): string | null {
  if (!name || /[\\/:*?"<>|\x00-\x1F]/.test(name) || name.includes('..')) return null;
  const full = path.resolve(dir, `${name}.json`);
  return path.dirname(full) === path.resolve(dir) ? full : null;
}

const SAFE_READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
const LOCAL_REFERER_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i;

export function isAllowedOrigin(origin: string | undefined, method = 'GET'): boolean {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (SAFE_READ_METHODS.has(method.toUpperCase()) && LOCAL_ORIGIN_RE.test(origin)) {
    return true;
  }
  return false;
}

export function isCrossSiteNoOriginRequest(headers: {
  origin?: string;
  referer?: string;
  'sec-fetch-site'?: string | string[];
}): boolean {
  if (headers.origin) return false;
  const rawSecFetch = headers['sec-fetch-site'];
  const secFetchSite = (Array.isArray(rawSecFetch) ? rawSecFetch[0] : rawSecFetch || '').toLowerCase();
  if (secFetchSite !== 'cross-site') return false;
  if (headers.referer && LOCAL_REFERER_RE.test(headers.referer)) return false;
  return true;
}

export function sanitizePrimaryFontFamily(familyStr?: string): string | null {
  if (!familyStr) return null;
  const primary = familyStr.split(',')[0].replace(/['"]/g, '').trim();
  if (
    !primary ||
    !/^[a-zA-Z0-9\u4e00-\u9fa5\s_-]{1,80}$/.test(primary) ||
    primary.toLowerCase() === 'sans-serif' ||
    primary.toLowerCase() === 'serif'
  ) {
    return null;
  }
  return primary;
}

export function isAllowedHost(host: string | undefined): boolean {
  if (!host) return false;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return true;
  return ALLOWED_HOSTS.has(host.toLowerCase());
}

export function registerSecurityGuard(fastify: FastifyInstance): void {
  fastify.addHook('onRequest', async (req, reply) => {
    if (!isAllowedHost(req.headers.host)) {
      return reply.status(403).send({ error: 'Forbidden host' });
    }
    if (isCrossSiteNoOriginRequest(req.headers)) {
      return reply.status(403).send({ error: 'Forbidden cross-site request' });
    }
    if (!isAllowedOrigin(req.headers.origin, req.method)) {
      return reply.status(403).send({ error: 'Forbidden origin' });
    }
  });
}
