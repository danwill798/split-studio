import { FastifyInstance } from 'fastify';
import fs from 'fs';
import path from 'path';
import { dataDir } from '../services/storage.js';
import type { MediaGender, MediaGenderEntry } from '../../shared/types.js';

const CACHE_FILE = path.join(dataDir, 'media-gender-cache.json');

const VALID_GENDERS = new Set<MediaGender>(['male', 'female', 'unknown']);

function readCacheFile(): Record<string, MediaGenderEntry> {
  try {
    if (!fs.existsSync(CACHE_FILE)) return {};
    const raw = fs.readFileSync(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const entries = parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : parsed;
    const out: Record<string, MediaGenderEntry> = {};
    for (const [k, v] of Object.entries(entries)) {
      if (!k || !v || typeof v !== 'object') continue;
      const entry = v as any;
      if (!VALID_GENDERS.has(entry.gender)) continue;
      out[k] = {
        gender: entry.gender,
        confidence: typeof entry.confidence === 'number' ? entry.confidence : 0,
        source: entry.source === 'manual' ? 'manual' : 'ai',
        ...(typeof entry.mtimeMs === 'number' ? { mtimeMs: entry.mtimeMs } : {}),
        ...(typeof entry.size === 'number' ? { size: entry.size } : {}),
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

function writeCacheFile(entries: Record<string, MediaGenderEntry>): void {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmpPath = `${CACHE_FILE}.tmp-${process.pid}-${Date.now()}`;
  const payload = JSON.stringify({ version: 1, entries }, null, 2);
  fs.writeFileSync(tmpPath, payload, 'utf8');
  fs.renameSync(tmpPath, CACHE_FILE);
}

export async function mediaGenderRoutes(fastify: FastifyInstance) {
  fastify.get('/api/media-gender', async () => {
    return { entries: readCacheFile() };
  });

  fastify.post<{
    Body: { entries?: Record<string, Partial<MediaGenderEntry>> };
  }>('/api/media-gender', async (request, reply) => {
    const incoming = request.body?.entries;
    if (!incoming || typeof incoming !== 'object') {
      return reply.code(400).send({ error: 'entries object is required' });
    }
    const existing = readCacheFile();
    const now = new Date().toISOString();
    let updatedCount = 0;

    for (const [filePath, raw] of Object.entries(incoming)) {
      if (!filePath || !raw || typeof raw !== 'object') continue;
      if (!VALID_GENDERS.has(raw.gender as MediaGender)) continue;
      const source: 'ai' | 'manual' = raw.source === 'manual' ? 'manual' : 'ai';
      const prev = existing[filePath];
      // 人工手动纠正的记录优先级最高：不会被 AI 批量扫描覆盖
      if (prev?.source === 'manual' && source !== 'manual') continue;

      existing[filePath] = {
        gender: raw.gender as MediaGender,
        confidence:
          typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
            ? Math.max(0, Math.min(1, raw.confidence))
            : source === 'manual'
            ? 1
            : 0,
        source,
        ...(typeof raw.mtimeMs === 'number' ? { mtimeMs: raw.mtimeMs } : {}),
        ...(typeof raw.size === 'number' ? { size: raw.size } : {}),
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
      };
      updatedCount += 1;
    }

    if (updatedCount > 0) {
      writeCacheFile(existing);
    }
    return { ok: true, updatedCount, entries: existing };
  });
}
