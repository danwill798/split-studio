import type { Row } from './types.js';

/** 统一规范化本地视频路径键（去首尾空白、统一斜杠、忽略大小写，兼容 Windows 路径差异） */
export function normalizeMediaPathKey(filePath?: string | null): string {
  const trimmed = String(filePath || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\\/g, '/').toLowerCase();
}

/** 在当前表内找出所有使用同一个 1 号主视频的任务行 ID（绝不跨批次表） */
export function findRowIdsByMainVideo(
  rows: ReadonlyArray<Pick<Row, 'id' | 'longVideo'>>,
  targetLongVideo?: string | null
): string[] {
  const key = normalizeMediaPathKey(targetLongVideo);
  if (!key) return [];
  const ids: string[] = [];
  for (const r of rows) {
    if (normalizeMediaPathKey(r.longVideo) === key) {
      ids.push(r.id);
    }
  }
  return ids;
}

/** 统计当前表内每个主视频被多少条任务共用（key = normalizeMediaPathKey(longVideo)） */
export function countMainVideoUsage(
  rows: ReadonlyArray<Pick<Row, 'longVideo'>>
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const key = normalizeMediaPathKey(r.longVideo);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}
