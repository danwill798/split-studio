import { FastifyPluginAsync } from 'fastify';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { createRequire } from 'module';
import { dataDir } from '../services/storage.js';
import {
  buildStandaloneSvg,
  expandStickerQuery,
  FEATURED_FLUENT_EMOJI_NAMES,
  FLUENT_ANIMATED_EMOJIS,
  FluentAnimatedEmojiItem,
  isSafeIconifyPrefix,
  pickUpstreamIconifyQuery,
  SAFE_ICONIFY_PREFIXES,
} from '../../shared/emoji-catalog.js';

interface IconifyJsonDataset {
  prefix: string;
  width?: number;
  height?: number;
  icons: Record<string, { body: string; width?: number; height?: number }>;
  aliases?: Record<string, { parent: string }>;
}

const require = createRequire(import.meta.url);
const stickerCacheDir = path.join(dataDir, 'sticker-cache');

let cachedFluentDataset: IconifyJsonDataset | null = null;
function getFluentDataset(): IconifyJsonDataset {
  if (!cachedFluentDataset) {
    const fluentPkgDir = path.dirname(require.resolve('@iconify-json/fluent-emoji/package.json'));
    const gzPath = path.join(fluentPkgDir, 'icons.json.gz');
    if (fs.existsSync(gzPath)) {
      const rawBuf = zlib.gunzipSync(fs.readFileSync(gzPath));
      cachedFluentDataset = JSON.parse(rawBuf.toString('utf8')) as IconifyJsonDataset;
    } else {
      cachedFluentDataset = require('@iconify-json/fluent-emoji/icons.json') as IconifyJsonDataset;
    }
  }
  return cachedFluentDataset;
}

function resolveFluentIcon(name: string): { body: string; width: number; height: number } | null {
  const dataset = getFluentDataset();
  let entry = Object.prototype.hasOwnProperty.call(dataset.icons, name)
    ? dataset.icons[name]
    : undefined;
  if (!entry && dataset.aliases && Object.prototype.hasOwnProperty.call(dataset.aliases, name)) {
    const parentName = dataset.aliases[name]?.parent;
    if (parentName && Object.prototype.hasOwnProperty.call(dataset.icons, parentName)) {
      entry = dataset.icons[parentName];
    }
  }
  if (!entry || typeof entry.body !== 'string') return null;
  return {
    body: entry.body,
    width: entry.width ?? dataset.width ?? 32,
    height: entry.height ?? dataset.height ?? 32,
  };
}

function writeFileAtomic(targetPath: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content);
  fs.renameSync(tmpPath, targetPath);
}

export function searchFluentNames(q: string, limit: number): { total: number; names: string[] } {
  const dataset = getFluentDataset();
  const allKeys = Object.keys(dataset.icons);
  const query = (q || '').trim();

  if (!query) {
    const featured = FEATURED_FLUENT_EMOJI_NAMES.filter((n) => Boolean(resolveFluentIcon(n)));
    const featuredSet = new Set(featured);
    const merged = [...featured];
    for (const k of allKeys) {
      if (merged.length >= limit) break;
      if (!featuredSet.has(k)) merged.push(k);
    }
    return { total: allKeys.length, names: merged.slice(0, limit) };
  }

  const expanded = expandStickerQuery(query);
  const scored: Array<{ name: string; score: number }> = [];

  for (const key of allKeys) {
    let score = 0;
    const normalized = key.replace(/-/g, ' ');
    for (const tok of expanded) {
      if (key === tok) score += 100;
      else if (key.startsWith(tok)) score += 30;
      else if (key.includes(tok) || normalized.includes(tok)) score += 10;
    }
    if (score > 0) {
      if (FEATURED_FLUENT_EMOJI_NAMES.includes(key)) score += 5;
      scored.push({ name: key, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
  return {
    total: scored.length,
    names: scored.slice(0, limit).map((s) => s.name),
  };
}

const FLUENT_ANIM_BY_ID = new Map<string, FluentAnimatedEmojiItem>(
  FLUENT_ANIMATED_EMOJIS.map((item) => [item.id, item])
);

const FLUENT_ANIM_UPSTREAM_BASES = [
  'https://media.githubusercontent.com/media/microsoft/fluentui-emoji-animated/main',
  'https://github.com/microsoft/fluentui-emoji-animated/raw/main',
] as const;

const MAX_APNG_BYTES = 12 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const APNG_ACTL_TAG = Buffer.from('acTL', 'ascii');
const inflightFluentAnim = new Map<string, Promise<string>>();

export function isApngBuffer(buf: Buffer): boolean {
  if (buf.length < 64 || buf.length > MAX_APNG_BYTES) return false;
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) return false;
  return buf.includes(APNG_ACTL_TAG, 8);
}

function encodeRepoAssetPath(assetPath: string): string {
  return assetPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

async function ensureFluentAnimCached(rawId: string): Promise<string> {
  const cleanId = (rawId || '').trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(cleanId)) {
    throw new Error('无效的 Fluent 动态表情 ID');
  }
  const item = FLUENT_ANIM_BY_ID.get(cleanId);
  if (!item) {
    throw new Error(`未收录的 Fluent 动态表情: ${cleanId}`);
  }

  const cachePath = path.join(stickerCacheDir, `fluent-anim-${item.id}.apng`);
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 64) {
    return cachePath;
  }

  const existingTask = inflightFluentAnim.get(item.id);
  if (existingTask) return existingTask;

  const task = (async () => {
    const encodedRel = encodeRepoAssetPath(item.msAssetPath);
    let lastErr = '';
    for (const base of FLUENT_ANIM_UPSTREAM_BASES) {
      const url = `${base}/${encodedRel}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          continue;
        }
        const contentLen = Number(res.headers.get('content-length') || 0);
        if (contentLen > MAX_APNG_BYTES) {
          lastErr = '上游文件体积超出安全上限';
          continue;
        }
        const arrBuf = await res.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        if (!isApngBuffer(buf)) {
          lastErr = '响应内容不是有效的透明 APNG 动图';
          continue;
        }
        writeFileAtomic(cachePath, buf);
        return cachePath;
      } catch (err) {
        lastErr = (err as Error).message || '网络请求失败';
      }
    }
    throw new Error(lastErr || '无法连接微软 Fluent 动图源，请检查网络');
  })();

  inflightFluentAnim.set(item.id, task);
  try {
    return await task;
  } finally {
    inflightFluentAnim.delete(item.id);
  }
}

function parseIconifyId(id: string): { prefix: string; name: string } | null {
  const parts = (id || '').trim().split(':');
  if (parts.length !== 2) return null;
  const [prefix, name] = parts;
  if (!isSafeIconifyPrefix(prefix)) return null;
  if (!/^[a-z0-9-]+$/.test(name)) return null;
  return { prefix, name };
}

const SVG_SANDBOX_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";

export function sanitizeSvgMarkup(rawSvg: string): string {
  // 剥离脚本、外部对象嵌入、SMIL 动态属性篡改、斜杠/空白分隔的内联事件处理器与危险协议链接，防止上游或本地 SVG 夹带 XSS 载荷
  return rawSvg
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(?:iframe|object|embed|applet|meta|base|link)\b[\s\S]*?<\/(?:iframe|object|embed|applet|meta|base|link)>/gi, '')
    .replace(/<(?:iframe|object|embed|applet|meta|base|link|set|animate|animateTransform|animateMotion)\b[^>]*\/?>/gi, '')
    .replace(/[\s/]+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /(?:href|xlink:href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
      (attr) => {
        const decoded = attr
          .replace(/&#x([0-9a-f]+);?/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16) || 0))
          .replace(/&#(\d+);?/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10) || 0))
          .replace(/[\x00-\x20]+/g, '')
          .toLowerCase();
        if (
          decoded.includes('javascript:') ||
          decoded.includes('vbscript:') ||
          decoded.includes('data:text/html')
        ) {
          return '';
        }
        return attr;
      }
    );
}

const ICONIFY_API_HOSTS = [
  'https://api.iconify.design',
  'https://api.simplesvg.com',
  'https://api.unisvg.com',
] as const;

const iconifySvgMemCache = new Map<string, string>();
const MAX_MEM_SVG_CACHE = 600;

function putMemSvgCache(key: string, svg: string): void {
  if (iconifySvgMemCache.size >= MAX_MEM_SVG_CACHE) {
    const oldest = iconifySvgMemCache.keys().next().value;
    if (oldest) iconifySvgMemCache.delete(oldest);
  }
  iconifySvgMemCache.set(key, svg);
}

interface IconifyBatchPayload {
  width?: number;
  height?: number;
  icons?: Record<string, { body: string; width?: number; height?: number }>;
  aliases?: Record<string, { parent: string }>;
}

async function fetchIconifyBatchPrefix(
  prefix: string,
  names: string[]
): Promise<Record<string, string>> {
  const uniqueNames = Array.from(new Set(names.filter(Boolean)));
  if (uniqueNames.length === 0) return {};

  for (const host of ICONIFY_API_HOSTS) {
    const url = `${host}/${encodeURIComponent(prefix)}.json?icons=${uniqueNames
      .map((n) => encodeURIComponent(n))
      .join(',')}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const data = (await res.json()) as IconifyBatchPayload;
      const out: Record<string, string> = {};
      for (const name of uniqueNames) {
        let icon = data.icons?.[name];
        if (!icon && data.aliases?.[name]) {
          icon = data.icons?.[data.aliases[name].parent];
        }
        if (!icon || !icon.body) continue;
        const svg = sanitizeSvgMarkup(
          buildStandaloneSvg(
            icon.body,
            icon.width ?? data.width ?? 32,
            icon.height ?? data.height ?? 32,
            512
          )
        );
        putMemSvgCache(`${prefix}:${name}`, svg);
        out[name] = svg;
      }
      return out;
    } catch {
      // try next Iconify API mirror host
    }
  }
  return {};
}

async function preloadIconifyBatch(
  items: Array<{ prefix: string; name: string }>
): Promise<void> {
  const grouped = new Map<string, string[]>();
  for (const { prefix, name } of items) {
    if (prefix === 'fluent-emoji') continue;
    const key = `${prefix}:${name}`;
    if (iconifySvgMemCache.has(key)) continue;
    const cachePath = path.join(stickerCacheDir, `iconify-${prefix}-${name}.svg`);
    if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) continue;
    const list = grouped.get(prefix);
    if (list) list.push(name);
    else grouped.set(prefix, [name]);
  }

  if (grouped.size === 0) return;
  await Promise.allSettled(
    Array.from(grouped.entries()).map(([prefix, names]) =>
      fetchIconifyBatchPrefix(prefix, names)
    )
  );
}

async function ensureIconifySvgCached(prefix: string, name: string): Promise<string> {
  if (prefix === 'fluent-emoji') {
    const icon = resolveFluentIcon(name);
    if (!icon) throw new Error(`未找到 Fluent 图标: ${name}`);
    const cachePath = path.join(stickerCacheDir, `fluent-${name}.svg`);
    if (!fs.existsSync(cachePath) || fs.statSync(cachePath).size === 0) {
      writeFileAtomic(
        cachePath,
        sanitizeSvgMarkup(buildStandaloneSvg(icon.body, icon.width, icon.height, 512))
      );
    }
    return cachePath;
  }

  const cachePath = path.join(stickerCacheDir, `iconify-${prefix}-${name}.svg`);
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) {
    return cachePath;
  }

  const memHit = iconifySvgMemCache.get(`${prefix}:${name}`);
  if (memHit) {
    writeFileAtomic(cachePath, memHit);
    return cachePath;
  }

  const batchMap = await fetchIconifyBatchPrefix(prefix, [name]);
  if (batchMap[name]) {
    writeFileAtomic(cachePath, batchMap[name]);
    return cachePath;
  }

  let lastStatus = 0;
  let lastErr = '';
  for (const host of ICONIFY_API_HOSTS) {
    const url = `${host}/${encodeURIComponent(prefix)}/${encodeURIComponent(name)}.svg?width=512&height=512`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) {
        lastStatus = res.status;
        continue;
      }
      const svgText = await res.text();
      if (!svgText.includes('<svg')) {
        lastErr = 'Iconify 返回的不是有效 SVG';
        continue;
      }
      const cleanSvg = sanitizeSvgMarkup(svgText);
      putMemSvgCache(`${prefix}:${name}`, cleanSvg);
      writeFileAtomic(cachePath, cleanSvg);
      return cachePath;
    } catch (err) {
      lastErr = (err as Error).message;
    }
  }
  throw new Error(
    lastStatus ? `Iconify 返回 HTTP ${lastStatus}` : lastErr || 'Iconify SVG 请求失败'
  );
}

export function materializeFluentEmoji(rawName: string): {
  name: string;
  src: string;
  absPath: string;
  width: number;
  height: number;
} {
  const name = (rawName || '').trim();
  if (!/^[a-z0-9-]+$/.test(name)) {
    throw new Error(`无效的 Fluent Emoji 名称: ${rawName}`);
  }
  const icon = resolveFluentIcon(name);
  if (!icon) {
    throw new Error(`离线 Fluent Emoji 库中未找到: ${name}`);
  }
  const relPath = `data/sticker-cache/fluent-${name}.svg`;
  const absPath = path.join(stickerCacheDir, `fluent-${name}.svg`);
  if (!fs.existsSync(absPath) || fs.statSync(absPath).size === 0) {
    writeFileAtomic(
      absPath,
      sanitizeSvgMarkup(buildStandaloneSvg(icon.body, icon.width, icon.height, 512))
    );
  }
  return { name, src: relPath, absPath, width: 512, height: 512 };
}

export const stickerRoutes: FastifyPluginAsync = async (fastify) => {
  // 1. 离线 Fluent Emoji (MIT) 检索、预览与落盘缓存
  fastify.get<{ Querystring: { q?: string; limit?: string } }>(
    '/api/stickers/fluent/search',
    async (req) => {
      const limit = Math.max(1, Math.min(120, Number(req.query.limit) || 60));
      const { total, names } = searchFluentNames(req.query.q || '', limit);
      return {
        total,
        items: names.map((name) => ({
          name,
          svgUrl: `/api/stickers/fluent/svg/${encodeURIComponent(name)}`,
        })),
      };
    }
  );

  fastify.get<{ Params: { name: string } }>(
    '/api/stickers/fluent/svg/:name',
    async (req, reply) => {
      const name = (req.params.name || '').trim();
      if (!/^[a-z0-9-]+$/.test(name)) {
        return reply.status(400).send({ error: 'Invalid icon name' });
      }
      const icon = resolveFluentIcon(name);
      if (!icon) {
        return reply.status(404).send({ error: 'Icon not found' });
      }
      const svg = sanitizeSvgMarkup(buildStandaloneSvg(icon.body, icon.width, icon.height, 512));
      reply.header('Content-Type', 'image/svg+xml; charset=utf-8');
      reply.header('Content-Security-Policy', SVG_SANDBOX_CSP);
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Cache-Control', 'public, max-age=86400');
      return reply.send(svg);
    }
  );

  fastify.post<{ Body: { name: string } }>(
    '/api/stickers/fluent/materialize',
    async (req, reply) => {
      const name = (req.body?.name || '').trim();
      if (!/^[a-z0-9-]+$/.test(name)) {
        return reply.status(400).send({ error: 'Invalid icon name' });
      }
      const icon = resolveFluentIcon(name);
      if (!icon) {
        return reply.status(404).send({ error: 'Icon not found' });
      }
      const relPath = `data/sticker-cache/fluent-${name}.svg`;
      const absPath = path.join(stickerCacheDir, `fluent-${name}.svg`);
      if (!fs.existsSync(absPath) || fs.statSync(absPath).size === 0) {
        writeFileAtomic(
          absPath,
          sanitizeSvgMarkup(buildStandaloneSvg(icon.body, icon.width, icon.height, 512))
        );
      }
      return { src: relPath, width: 512, height: 512 };
    }
  );

  // 2. Microsoft Fluent UI Emoji Animated (MIT 协议，免署名商用) 列表、代理缓存 APNG 与落盘
  fastify.get<{ Querystring: { q?: string; category?: string } }>(
    '/api/stickers/fluent-anim/list',
    async (req) => {
      const cat = (req.query.category || 'all').trim();
      const q = (req.query.q || '').trim();
      const expanded = expandStickerQuery(q);

      const filtered = FLUENT_ANIMATED_EMOJIS.filter((item) => {
        if (cat !== 'all' && item.category !== cat) return false;
        if (expanded.length === 0) return true;
        const haystack = [
          item.zhName,
          item.name,
          item.emoji,
          item.id,
          ...item.keywords,
        ]
          .join(' ')
          .toLowerCase();
        return expanded.some((tok) => haystack.includes(tok));
      });

      return {
        items: filtered.map((item) => {
          const apngFile = path.join(stickerCacheDir, `fluent-anim-${item.id}.apng`);
          const cached = fs.existsSync(apngFile) && fs.statSync(apngFile).size > 64;
          return {
            id: item.id,
            fluentIcon: item.fluentIcon,
            emoji: item.emoji,
            name: item.name,
            zhName: item.zhName,
            keywords: item.keywords,
            category: item.category,
            staticPreviewUrl: `/api/stickers/fluent/svg/${encodeURIComponent(item.fluentIcon)}`,
            animPreviewUrl: `/api/stickers/fluent-anim/apng/${encodeURIComponent(item.id)}`,
            cached,
          };
        }),
      };
    }
  );

  fastify.get<{ Params: { id: string } }>(
    '/api/stickers/fluent-anim/apng/:id',
    async (req, reply) => {
      const cleanId = (req.params.id || '').trim().toLowerCase();
      if (!FLUENT_ANIM_BY_ID.has(cleanId)) {
        return reply.status(404).send({ error: 'Unknown Fluent animated emoji id' });
      }
      try {
        const cachePath = await ensureFluentAnimCached(cleanId);
        const buf = fs.readFileSync(cachePath);
        reply.header('Content-Type', 'image/apng');
        reply.header('X-Content-Type-Options', 'nosniff');
        reply.header('Cache-Control', 'public, max-age=86400');
        return reply.send(buf);
      } catch (err) {
        return reply.status(502).send({
          error: '无法连接微软 Fluent 动图源，请检查网络',
          detail: (err as Error).message,
        });
      }
    }
  );

  fastify.post<{ Body: { id: string } }>(
    '/api/stickers/fluent-anim/materialize',
    async (req, reply) => {
      const cleanId = (req.body?.id || '').trim().toLowerCase();
      if (!FLUENT_ANIM_BY_ID.has(cleanId)) {
        return reply.status(400).send({ error: 'Invalid or unknown Fluent animated emoji id' });
      }
      try {
        await ensureFluentAnimCached(cleanId);
        return {
          src: `data/sticker-cache/fluent-anim-${cleanId}.apng`,
          width: 1024,
          height: 1024,
          isAnimated: true,
        };
      } catch (err) {
        return reply.status(502).send({
          error: '无法获取微软 Fluent 动图并缓存到本地，请检查网络',
          detail: (err as Error).message,
        });
      }
    }
  );

  // 3. Iconify 开源可商用图标搜索（仅白名单集合，批量预拉取 JSON 避免 429 限流，失败时降级至离线 Fluent 检索）
  fastify.get<{ Querystring: { q?: string; prefix?: string; limit?: string } }>(
    '/api/stickers/iconify/search',
    async (req) => {
      const q = (req.query.q || '').trim();
      const rawPrefix = (req.query.prefix || 'all').trim();
      const limit = Math.max(1, Math.min(96, Number(req.query.limit) || 48));

      const allowedPrefixes =
        rawPrefix !== 'all' && isSafeIconifyPrefix(rawPrefix)
          ? [rawPrefix]
          : [...SAFE_ICONIFY_PREFIXES];

      const upstreamQuery = q ? pickUpstreamIconifyQuery(q) : 'heart';

      for (const host of ICONIFY_API_HOSTS) {
        const url = `${host}/search?query=${encodeURIComponent(
          upstreamQuery
        )}&prefixes=${encodeURIComponent(allowedPrefixes.join(','))}&limit=${limit}`;
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) continue;
          const data = (await res.json()) as { icons?: string[] };
          const items = (data.icons || [])
            .map((id) => ({ raw: id, parsed: parseIconifyId(id) }))
            .filter((x): x is { raw: string; parsed: { prefix: string; name: string } } => Boolean(x.parsed))
            .slice(0, limit)
            .map(({ raw, parsed }) => ({
              id: raw,
              prefix: parsed.prefix,
              name: parsed.name,
              previewUrl: `/api/stickers/iconify/svg?id=${encodeURIComponent(raw)}`,
            }));

          await preloadIconifyBatch(items);
          return { items, offlineFallback: false };
        } catch {
          // try next Iconify API mirror host
        }
      }

      const { names } = searchFluentNames(q || 'heart', limit);
      return {
        offlineFallback: true,
        items: names.map((name) => {
          const id = `fluent-emoji:${name}`;
          return {
            id,
            prefix: 'fluent-emoji',
            name,
            previewUrl: `/api/stickers/fluent/svg/${encodeURIComponent(name)}`,
          };
        }),
      };
    }
  );

  fastify.get<{ Querystring: { id?: string } }>(
    '/api/stickers/iconify/svg',
    async (req, reply) => {
      const parsed = parseIconifyId(req.query.id || '');
      if (!parsed) {
        return reply.status(400).send({ error: 'Invalid or disallowed icon id' });
      }
      try {
        if (parsed.prefix !== 'fluent-emoji') {
          const memHit = iconifySvgMemCache.get(`${parsed.prefix}:${parsed.name}`);
          if (memHit) {
            reply.header('Content-Type', 'image/svg+xml; charset=utf-8');
            reply.header('Content-Security-Policy', SVG_SANDBOX_CSP);
            reply.header('X-Content-Type-Options', 'nosniff');
            reply.header('Cache-Control', 'public, max-age=86400');
            return reply.send(memHit);
          }
        }
        const svgPath = await ensureIconifySvgCached(parsed.prefix, parsed.name);
        const svgText = sanitizeSvgMarkup(fs.readFileSync(svgPath, 'utf8'));
        reply.header('Content-Type', 'image/svg+xml; charset=utf-8');
        reply.header('Content-Security-Policy', SVG_SANDBOX_CSP);
        reply.header('X-Content-Type-Options', 'nosniff');
        reply.header('Cache-Control', 'public, max-age=86400');
        return reply.send(svgText);
      } catch (err) {
        return reply.status(502).send({
          error: '无法加载图标 SVG',
          detail: (err as Error).message,
        });
      }
    }
  );

  fastify.post<{ Body: { id: string } }>(
    '/api/stickers/iconify/materialize',
    async (req, reply) => {
      const parsed = parseIconifyId(req.body?.id || '');
      if (!parsed) {
        return reply.status(400).send({ error: 'Invalid or disallowed icon id' });
      }
      try {
        await ensureIconifySvgCached(parsed.prefix, parsed.name);
        const relPath =
          parsed.prefix === 'fluent-emoji'
            ? `data/sticker-cache/fluent-${parsed.name}.svg`
            : `data/sticker-cache/iconify-${parsed.prefix}-${parsed.name}.svg`;
        return { src: relPath, width: 512, height: 512 };
      } catch (err) {
        return reply.status(502).send({
          error: '缓存 Iconify 图标失败，请检查网络',
          detail: (err as Error).message,
        });
      }
    }
  );
};
