import { FastifyInstance } from 'fastify';
import fs from 'fs';
import path from 'path';
import { isUnsafePathInput } from '../security.js';
import { dataDir } from '../services/storage.js';
import type { MediaGender, MediaGenderEntry } from '../../shared/types.js';

const CACHE_FILE = path.join(dataDir, 'media-gender-cache.json');

const VALID_GENDERS = new Set<MediaGender>(['male', 'female', 'unknown']);
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_PATH_KEY_LEN = 1024;
const MAX_BATCH_ENTRIES = 5000;
const MAX_CACHE_ENTRIES = 50000;

function isValidCachePathKey(filePath: string): boolean {
  if (!filePath || filePath.length > MAX_PATH_KEY_LEN) return false;
  if (DANGEROUS_KEYS.has(filePath)) return false;
  if (isUnsafePathInput(filePath)) return false;
  return true;
}

function readCacheFile(): Record<string, MediaGenderEntry> {
  try {
    if (!fs.existsSync(CACHE_FILE)) return {};
    const raw = fs.readFileSync(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const entries = parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : parsed;
    const out: Record<string, MediaGenderEntry> = {};
    for (const [k, v] of Object.entries(entries)) {
      if (!isValidCachePathKey(k) || !v || typeof v !== 'object') continue;
      const entry = v as any;
      if (!VALID_GENDERS.has(entry.gender)) continue;
      out[k] = {
        gender: entry.gender,
        confidence:
          typeof entry.confidence === 'number' && Number.isFinite(entry.confidence)
            ? Math.max(0, Math.min(1, entry.confidence))
            : 0,
        source: entry.source === 'manual' ? 'manual' : 'ai',
        ...(typeof entry.mtimeMs === 'number' && Number.isFinite(entry.mtimeMs)
          ? { mtimeMs: entry.mtimeMs }
          : {}),
        ...(typeof entry.size === 'number' && Number.isFinite(entry.size) && entry.size >= 0
          ? { size: entry.size }
          : {}),
        updatedAt:
          typeof entry.updatedAt === 'string'
            ? entry.updatedAt.slice(0, 64)
            : new Date().toISOString(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

function pruneCacheIfOversized(entries: Record<string, MediaGenderEntry>): void {
  const keys = Object.keys(entries);
  if (keys.length <= MAX_CACHE_ENTRIES) return;
  const aiKeys = keys
    .filter((k) => entries[k]?.source !== 'manual')
    .sort((a, b) => (entries[a]?.updatedAt || '').localeCompare(entries[b]?.updatedAt || ''));
  const toRemove = keys.length - MAX_CACHE_ENTRIES;
  for (let i = 0; i < toRemove && i < aiKeys.length; i++) {
    delete entries[aiKeys[i]];
  }
}

function writeCacheFile(entries: Record<string, MediaGenderEntry>): void {
  pruneCacheIfOversized(entries);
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
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return reply.code(400).send({ error: 'entries object is required' });
    }
    const incomingPairs = Object.entries(incoming);
    if (incomingPairs.length > MAX_BATCH_ENTRIES) {
      return reply.code(400).send({ error: `entries batch exceeds limit (${MAX_BATCH_ENTRIES})` });
    }
    const existing = readCacheFile();
    const now = new Date().toISOString();
    let updatedCount = 0;

    for (const [filePath, raw] of incomingPairs) {
      if (!isValidCachePathKey(filePath) || !raw || typeof raw !== 'object') continue;
      if (!VALID_GENDERS.has(raw.gender as MediaGender)) continue;
      const source: 'ai' | 'manual' = raw.source === 'manual' ? 'manual' : 'ai';
      const prev = Object.prototype.hasOwnProperty.call(existing, filePath)
        ? existing[filePath]
        : undefined;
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
        ...(typeof raw.mtimeMs === 'number' && Number.isFinite(raw.mtimeMs)
          ? { mtimeMs: raw.mtimeMs }
          : {}),
        ...(typeof raw.size === 'number' && Number.isFinite(raw.size) && raw.size >= 0
          ? { size: raw.size }
          : {}),
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 64) : now,
      };
      updatedCount += 1;
    }

    if (updatedCount > 0) {
      writeCacheFile(existing);
    }
    return { ok: true, updatedCount, entries: existing };
  });
}
