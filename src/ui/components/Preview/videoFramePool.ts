import { useEffect, useRef, useState } from 'react';

const ALREADY_MEDIA_URL_RE =
  /^(?:https?:\/\/|data:|blob:|\/(?:media\?|api\/|stickers\/|models\/|fonts\/|assets\/))/i;

export function toMediaUrl(filePath?: string | null): string {
  if (!filePath) return '';
  const trimmed = filePath.trim();
  if (!trimmed) return '';
  if (ALREADY_MEDIA_URL_RE.test(trimmed)) {
    return trimmed;
  }
  return `/media?path=${encodeURIComponent(trimmed)}`;
}

/** 将采样时间量化到 0.2s 步长，提升时间线拖拽时的缓存命中率并降低重复解码 */
export function quantizeFrameTime(sec: number): number {
  if (!Number.isFinite(sec) || sec <= 0) return 0;
  return Math.round(sec * 5) / 5;
}

/** 生成按文件路径 + 量化时间唯一定位的帧缓存键 */
export function makeFrameCacheKey(filePath: string, sec: number): string {
  return `${filePath}@@${quantizeFrameTime(sec).toFixed(1)}`;
}

export interface PaginationSliceResult<T> {
  pageItems: T[];
  safePage: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/** 计算当前分页切片（pageSize <= 0 表示“不分页/全部显示”） */
export function computePaginationSlice<T>(
  items: T[],
  page: number,
  pageSize: number
): PaginationSliceResult<T> {
  if (pageSize <= 0) {
    return {
      pageItems: items,
      safePage: 0,
      totalPages: 1,
      startIndex: 0,
      endIndex: items.length,
    };
  }
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const safePage = Math.max(
    0,
    Math.min(totalPages - 1, Math.floor(Number.isFinite(page) ? page : 0))
  );
  const startIndex = items.length === 0 ? 0 : safePage * safeSize;
  const endIndex = Math.min(items.length, startIndex + safeSize);
  return {
    pageItems: items.slice(startIndex, endIndex),
    safePage,
    totalPages,
    startIndex,
    endIndex,
  };
}

/** 根据任务行 ID 查找其所在页码（未找到返回 null） */
export function findPageForRowId(
  items: Array<{ row: { id: string } }>,
  rowId: string | null | undefined,
  pageSize: number
): number | null {
  if (!rowId) return null;
  const idx = items.findIndex((item) => item.row.id === rowId);
  if (idx === -1) return null;
  if (pageSize <= 0) return 0;
  return Math.floor(idx / Math.max(1, Math.floor(pageSize)));
}

/* ─────────────────────────────────────────────────────────────
 * 受控视频抽帧解码器池 + 引用计数 LRU 缓存（浏览器端运行时使用）
 * 严格限制同时挂载 <video> 解码器数量 <= 4，卡片网格全部改为轻量 <img>
 * ───────────────────────────────────────────────────────────── */

const MAX_DECODER_WORKERS = 4;
const MAX_CACHE_ENTRIES = 480;
const MAX_THUMB_SIDE = 360;
const IDLE_RELEASE_MS = 2000;

interface CacheEntry {
  url: string;
  isObjectUrl: boolean;
}

interface DecoderWorker {
  id: number;
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  currentFilePath: string;
  busy: boolean;
}

interface QueuedRequest {
  subId: number;
  key: string;
  filePath: string;
  qTime: number;
  resolvers: Array<(url: string) => void>;
}

const frameCache = new Map<string, CacheEntry>();
const pinCounts = new Map<string, number>();
const inflightJobs = new Map<string, Promise<string>>();

// 每个订阅者只保留最新未开始的任务（快速拖时间线时不堆积过期队列）
const subscriberQueue: QueuedRequest[] = [];
const activeSubKeys = new Map<number, string>();
let workers: DecoderWorker[] = [];
let poolContainer: HTMLDivElement | null = null;
let nextSubId = 1;
let idleReleaseTimer: ReturnType<typeof setTimeout> | null = null;

function pinKey(key: string | null) {
  if (!key) return;
  pinCounts.set(key, (pinCounts.get(key) || 0) + 1);
}

function unpinKey(key: string | null) {
  if (!key) return;
  const cur = pinCounts.get(key) || 0;
  if (cur <= 1) {
    pinCounts.delete(key);
  } else {
    pinCounts.set(key, cur - 1);
  }
}

function getCachedEntry(key: string): string | null {
  const hit = frameCache.get(key);
  if (!hit) return null;
  // 刷新 LRU 位置
  frameCache.delete(key);
  frameCache.set(key, hit);
  return hit.url;
}

function findAnyCachedUrlForFile(filePath: string): string {
  const prefix = `${filePath}@@`;
  let latest = '';
  for (const [k, v] of frameCache.entries()) {
    if (k.startsWith(prefix)) {
      latest = v.url;
    }
  }
  return latest;
}

function putCachedEntry(key: string, url: string, isObjectUrl: boolean): string {
  const existing = frameCache.get(key);
  if (existing && existing.url !== url && existing.isObjectUrl) {
    try {
      URL.revokeObjectURL(existing.url);
    } catch {
      // ignore
    }
  }
  frameCache.delete(key);
  frameCache.set(key, { url, isObjectUrl });

  if (frameCache.size > MAX_CACHE_ENTRIES) {
    for (const [k, entry] of frameCache.entries()) {
      if (frameCache.size <= MAX_CACHE_ENTRIES) break;
      if ((pinCounts.get(k) || 0) > 0) continue;
      frameCache.delete(k);
      if (entry.isObjectUrl) {
        try {
          URL.revokeObjectURL(entry.url);
        } catch {
          // ignore
        }
      }
    }
  }
  return url;
}

function ensurePoolContainer(): HTMLDivElement | null {
  if (typeof document === 'undefined') return null;
  if (poolContainer && document.body.contains(poolContainer)) return poolContainer;
  const div = document.createElement('div');
  div.setAttribute('data-review-decoder-pool', '1');
  div.style.cssText =
    'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;overflow:hidden;';
  document.body.appendChild(div);
  poolContainer = div;
  return div;
}

function ensureWorkers(): DecoderWorker[] {
  if (workers.length > 0 || typeof document === 'undefined') return workers;
  const host = ensurePoolContainer();
  if (!host) return workers;
  for (let i = 0; i < MAX_DECODER_WORKERS; i++) {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    host.appendChild(video);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    workers.push({
      id: i,
      video,
      canvas,
      ctx,
      currentFilePath: '',
      busy: false,
    });
  }
  return workers;
}

function detachWorker(w: DecoderWorker) {
  w.currentFilePath = '';
  try {
    w.video.pause();
    w.video.removeAttribute('src');
    w.video.load();
  } catch {
    // ignore
  }
}

/** 释放所有空闲视频解码器，彻底清空 Chromium 硬件解码占用 */
export function releaseIdleVideoDecoders(): void {
  if (idleReleaseTimer) {
    clearTimeout(idleReleaseTimer);
    idleReleaseTimer = null;
  }
  for (const w of workers) {
    if (!w.busy && w.currentFilePath) {
      detachWorker(w);
    }
  }
}

function scheduleIdleRelease() {
  if (idleReleaseTimer) clearTimeout(idleReleaseTimer);
  idleReleaseTimer = setTimeout(() => {
    idleReleaseTimer = null;
    if (subscriberQueue.length === 0 && workers.every((w) => !w.busy)) {
      releaseIdleVideoDecoders();
    }
  }, IDLE_RELEASE_MS);
}

function normalizeAbsoluteUrl(url: string): string {
  try {
    if (typeof window !== 'undefined' && window.location?.href) {
      return new URL(url, window.location.href).href;
    }
  } catch {
    // ignore
  }
  return url;
}

function waitForVideoEvent(
  video: HTMLVideoElement,
  targetEvent: 'loadeddata' | 'seeked',
  timeoutMs: number,
  expectedAbsUrl?: string
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener(targetEvent, onOk);
      video.removeEventListener('error', onErr);
      resolve(ok);
    };
    const onOk = () => {
      if (expectedAbsUrl && video.currentSrc && normalizeAbsoluteUrl(video.currentSrc) !== expectedAbsUrl) {
        return; // 忽略上一个视频残留的过期事件，防止串帧
      }
      if (video.readyState < 2) return;
      finish(true);
    };
    const onErr = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    video.addEventListener(targetEvent, onOk);
    video.addEventListener('error', onErr, { once: true });
  });
}

/** 等待 Chromium 解码器将最新视频帧提交到纹理，避免 drawImage 读到上一帧/上一个视频残留像素 */
function waitForPaintedFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 120);
    const rvfc = (video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    }).requestVideoFrameCallback;
    if (typeof rvfc === 'function') {
      try {
        rvfc.call(video, () => finish());
        return;
      } catch {
        // fallback to rAF
      }
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(finish));
    } else {
      finish();
    }
  });
}

async function fetchServerThumbnailFallback(filePath: string, qTime: number): Promise<string> {
  try {
    const res = await fetch('/api/thumb', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath, t: qTime }),
    });
    if (!res.ok) return '';
    const data = (await res.json()) as { thumbUrl?: string };
    return typeof data?.thumbUrl === 'string' ? data.thumbUrl : '';
  } catch {
    return '';
  }
}

async function decodeFrameWithWorker(
  worker: DecoderWorker,
  filePath: string,
  qTime: number
): Promise<{ url: string; isObjectUrl: boolean } | null> {
  const { video, canvas, ctx } = worker;
  if (!ctx) return null;

  const targetUrl = toMediaUrl(filePath);
  const expectedAbsUrl = normalizeAbsoluteUrl(targetUrl);

  try {
    const switchedFile = worker.currentFilePath !== filePath;
    if (switchedFile || video.readyState < 2) {
      // 切换视频文件时先彻底清空旧 src，把 readyState 归零，杜绝复用 <video> 触发旧事件/残留旧帧串图
      detachWorker(worker);
      const loadPromise = waitForVideoEvent(video, 'loadeddata', 4500, expectedAbsUrl);
      video.src = targetUrl;
      video.load();
      const loaded = await loadPromise;
      if (!loaded || video.readyState < 2) {
        detachWorker(worker);
        return null;
      }
      if (video.currentSrc && normalizeAbsoluteUrl(video.currentSrc) !== expectedAbsUrl) {
        detachWorker(worker);
        return null;
      }
      worker.currentFilePath = filePath;
    }

    if (!video.paused) video.pause();
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const seekTarget = dur > 0 ? Math.max(0, Math.min(dur - 0.05, qTime)) : Math.max(0, qTime);

    if (Math.abs(video.currentTime - seekTarget) > 0.06 || video.readyState < 2) {
      const seekPromise = waitForVideoEvent(video, 'seeked', 3500, expectedAbsUrl);
      video.currentTime = seekTarget;
      const seeked = await seekPromise;
      if (!seeked || video.readyState < 2) {
        detachWorker(worker);
        return null;
      }
    }

    await waitForPaintedFrame(video);

    if (
      video.readyState < 2 ||
      (video.currentSrc && normalizeAbsoluteUrl(video.currentSrc) !== expectedAbsUrl)
    ) {
      detachWorker(worker);
      return null;
    }

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) {
      detachWorker(worker);
      return null;
    }

    const scale = Math.min(1, MAX_THUMB_SIDE / Math.max(vw, vh));
    const cw = Math.max(2, Math.round(vw * scale));
    const ch = Math.max(2, Math.round(vh * scale));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;

    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(video, 0, 0, cw, ch);
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82);
      } catch {
        resolve(null);
      }
    });
    if (!blob || blob.size === 0) return null;
    return { url: URL.createObjectURL(blob), isObjectUrl: true };
  } catch {
    detachWorker(worker);
    return null;
  }
}

function runWorkerLoop(worker: DecoderWorker, initialJob: QueuedRequest) {
  const processJob = async (job: QueuedRequest) => {
    if (idleReleaseTimer) {
      clearTimeout(idleReleaseTimer);
      idleReleaseTimer = null;
    }

    const { key, filePath, qTime, resolvers } = job;
    const cached = getCachedEntry(key);
    if (cached) {
      resolvers.forEach((r) => r(cached));
      return;
    }

    let pending = inflightJobs.get(key);
    if (!pending) {
      pending = (async () => {
        const res = await decodeFrameWithWorker(worker, filePath, qTime);
        if (res) {
          return putCachedEntry(key, res.url, res.isObjectUrl);
        }
        const fallbackUrl = await fetchServerThumbnailFallback(filePath, qTime);
        if (fallbackUrl) {
          return putCachedEntry(key, fallbackUrl, false);
        }
        return '';
      })().finally(() => {
        inflightJobs.delete(key);
      });
      inflightJobs.set(key, pending);
    }

    const finalUrl = await pending;
    resolvers.forEach((r) => r(finalUrl));
  };

  void (async () => {
    worker.busy = true;
    try {
      await processJob(initialJob);
      while (subscriberQueue.length > 0) {
        // 优先匹配同路径的空闲任务，跳过切页后已失活的订阅
        const sameIdx = subscriberQueue.findIndex(
          (q) =>
            q.filePath === worker.currentFilePath &&
            activeSubKeys.get(q.subId) === q.key
        );
        const pickIdx =
          sameIdx >= 0
            ? sameIdx
            : subscriberQueue.findIndex((q) => activeSubKeys.get(q.subId) === q.key);

        if (pickIdx < 0) {
          subscriberQueue.length = 0;
          break;
        }
        const [nextJob] = subscriberQueue.splice(pickIdx, 1);
        await processJob(nextJob);
      }
    } finally {
      worker.busy = false;
      if (subscriberQueue.length === 0) {
        scheduleIdleRelease();
      } else {
        dispatchQueue();
      }
    }
  })();
}

function dispatchQueue() {
  const pool = ensureWorkers();
  if (pool.length === 0) return;

  while (subscriberQueue.length > 0) {
    // 清理已被替换或取消的无效订阅条目
    const nextIdx = subscriberQueue.findIndex((q) => activeSubKeys.get(q.subId) === q.key);
    if (nextIdx < 0) {
      subscriberQueue.length = 0;
      return;
    }
    if (nextIdx > 0) {
      subscriberQueue.splice(0, nextIdx);
    }

    const candidate = subscriberQueue[0];
    // 如果已在 cache 或正在 inflight 中，直接复用，无需占用新 worker
    const cached = getCachedEntry(candidate.key);
    if (cached) {
      subscriberQueue.shift();
      candidate.resolvers.forEach((r) => r(cached));
      continue;
    }
    const existingInflight = inflightJobs.get(candidate.key);
    if (existingInflight) {
      subscriberQueue.shift();
      existingInflight.then((url) => candidate.resolvers.forEach((r) => r(url)));
      continue;
    }

    const stickyWorker = pool.find(
      (w) => !w.busy && w.currentFilePath === candidate.filePath
    );
    const idleWorker = stickyWorker || pool.find((w) => !w.busy);
    if (!idleWorker) return;

    subscriberQueue.shift();
    runWorkerLoop(idleWorker, candidate);
  }
}

function enqueueFrameDecode(
  subId: number,
  filePath: string,
  targetTime: number
): Promise<string> {
  const qTime = quantizeFrameTime(targetTime);
  const key = makeFrameCacheKey(filePath, qTime);
  activeSubKeys.set(subId, key);

  const cached = getCachedEntry(key);
  if (cached) return Promise.resolve(cached);

  const inflight = inflightJobs.get(key);
  if (inflight) return inflight;

  return new Promise<string>((resolve) => {
    // 若队列中已有同一订阅者的旧请求，先取消它（保留同 key 的去重合并）
    for (let i = subscriberQueue.length - 1; i >= 0; i--) {
      const q = subscriberQueue[i];
      if (q.subId === subId && q.key !== key) {
        q.resolvers.forEach((r) => r(''));
        subscriberQueue.splice(i, 1);
      }
    }

    const sameKeyQueued = subscriberQueue.find((q) => q.key === key);
    if (sameKeyQueued) {
      sameKeyQueued.resolvers.push(resolve);
    } else {
      subscriberQueue.push({
        subId,
        key,
        filePath,
        qTime,
        resolvers: [resolve],
      });
    }
    dispatchQueue();
  });
}

function cancelSubscriber(subId: number) {
  activeSubKeys.delete(subId);
  for (let i = subscriberQueue.length - 1; i >= 0; i--) {
    if (subscriberQueue[i].subId === subId) {
      subscriberQueue[i].resolvers.forEach((r) => r(''));
      subscriberQueue.splice(i, 1);
    }
  }
}

/**
 * 为多卡审核网格提供轻量化、带 LRU 缓存的静态帧 URL（底层仅用 <=4 个离屏解码器，卡片内零 <video> 节点）。
 */
export function useVideoFrameUrl(
  filePath: string | null | undefined,
  targetTime: number,
  enabled = true
): string {
  const subIdRef = useRef<number>(0);
  if (subIdRef.current === 0) {
    subIdRef.current = nextSubId++;
  }

  const normalizedPath = (filePath || '').trim();
  const key = normalizedPath ? makeFrameCacheKey(normalizedPath, targetTime) : '';
  const syncCached = key ? getCachedEntry(key) : null;

  const [rendered, setRendered] = useState<{
    url: string;
    filePath: string;
    key: string;
  }>(() => ({
    url: syncCached || (normalizedPath ? findAnyCachedUrlForFile(normalizedPath) : ''),
    filePath: normalizedPath,
    key: syncCached ? key : '',
  }));

  // 同步响应路径变化或缓存直出（拖时间线同一文件保留上一帧避免黑屏闪烁）
  let displayUrl = rendered.url;
  let activePinKey = rendered.key;
  if (!normalizedPath) {
    displayUrl = '';
    activePinKey = '';
  } else if (syncCached) {
    displayUrl = syncCached;
    activePinKey = key;
  } else if (rendered.filePath !== normalizedPath) {
    displayUrl = findAnyCachedUrlForFile(normalizedPath);
    activePinKey = '';
  }

  // 维持当前显示缓存键的引用计数，防止滚动或拖动时正显示的图片被 LRU 淘汰释放
  const prevPinRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevPinRef.current !== activePinKey) {
      unpinKey(prevPinRef.current);
      pinKey(activePinKey || null);
      prevPinRef.current = activePinKey || null;
    }
  }, [activePinKey]);

  useEffect(() => {
    return () => {
      unpinKey(prevPinRef.current);
      prevPinRef.current = null;
      cancelSubscriber(subIdRef.current);
    };
  }, []);

  useEffect(() => {
    if (!enabled || !normalizedPath) {
      cancelSubscriber(subIdRef.current);
      return;
    }
    const immediate = getCachedEntry(key);
    if (immediate) {
      setRendered((prev) =>
        prev.url === immediate && prev.key === key && prev.filePath === normalizedPath
          ? prev
          : { url: immediate, filePath: normalizedPath, key }
      );
      return;
    }

    let cancelled = false;
    void enqueueFrameDecode(subIdRef.current, normalizedPath, targetTime).then((resolvedUrl) => {
      if (cancelled || !resolvedUrl) return;
      setRendered({
        url: resolvedUrl,
        filePath: normalizedPath,
        key,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, normalizedPath, key, targetTime]);

  return displayUrl;
}
