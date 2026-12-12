import type { FaceBox } from '../../shared/face-framing-math.js';
import type { MediaGender, MediaGenderEntry } from '../../shared/types.js';
import { isMediaImage } from '../../shared/resolve.js';
import {
  detectFaceInSource,
  getSharedFaceDetector,
  seekVideoElementTo,
  toLocalMediaUrl,
} from './faceFraming.js';
import * as api from '../api/index.js';

export const GENDER_MODEL_INPUT_SIZE = 96;
export const GENDER_CONFIDENCE_THRESHOLD = 0.62;

export interface GenderCropRect {
  x: number;
  y: number;
  size: number;
}

/**
 * 按 InsightFace attribute.py 规范计算 1.5x 正方形人脸裁剪区域（含头发、下颌、额头等关键性别特征）。
 */
export function computeExpandedFaceCrop(
  box: FaceBox,
  srcW: number,
  srcH: number,
  scale = 1.5
): GenderCropRect {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const side = Math.min(Math.min(safeW, safeH), Math.max(16, Math.round(Math.max(box.width, box.height) * scale)));
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.48; // 略微上偏一点点以兼顾额头与发型
  let x = Math.round(cx - side * 0.5);
  let y = Math.round(cy - side * 0.5);
  x = Math.max(0, Math.min(safeW - side, x));
  y = Math.max(0, Math.min(safeH - side, y));
  return { x, y, size: side };
}

/**
 * 将 96×96 RGBA 像素数据转为 InsightFace genderage.onnx 所需的 NCHW float32 RGB [0..255] 张量。
 */
export function rgbaToInsightFaceTensorData(
  rgba: Uint8ClampedArray,
  size = GENDER_MODEL_INPUT_SIZE,
  flipH = false
): Float32Array {
  const plane = size * size;
  const out = new Float32Array(3 * plane);
  for (let row = 0; row < size; row++) {
    const rowOff = row * size;
    for (let col = 0; col < size; col++) {
      const srcCol = flipH ? size - 1 - col : col;
      const srcIdx = (rowOff + srcCol) * 4;
      const dstIdx = rowOff + col;
      out[dstIdx] = rgba[srcIdx]; // R [0..255]
      out[plane + dstIdx] = rgba[srcIdx + 1]; // G [0..255]
      out[2 * plane + dstIdx] = rgba[srcIdx + 2]; // B [0..255]
    }
  }
  return out;
}

/**
 * 解析 genderage.onnx 的 [female_logit, male_logit, age/100] 输出向量。
 */
export function parseGenderAgeLogits(
  logits: ArrayLike<number>,
  threshold = GENDER_CONFIDENCE_THRESHOLD
): { gender: MediaGender; confidence: number; pMale: number } {
  const f = Number(logits[0] ?? 0);
  const m = Number(logits[1] ?? 0);
  if (!Number.isFinite(f) || !Number.isFinite(m)) {
    return { gender: 'unknown', confidence: 0, pMale: 0.5 };
  }
  const maxVal = Math.max(f, m);
  const ef = Math.exp(f - maxVal);
  const em = Math.exp(m - maxVal);
  const pMale = em / (ef + em);
  const pFemale = 1 - pMale;
  if (pMale >= threshold) return { gender: 'male', confidence: Number(pMale.toFixed(4)), pMale };
  if (pFemale >= threshold) return { gender: 'female', confidence: Number(pFemale.toFixed(4)), pMale };
  return { gender: 'unknown', confidence: Number(Math.max(pMale, pFemale).toFixed(4)), pMale };
}

/**
 * 综合多帧 + 水平翻转 TTA 样本得出稳定性别判定，低置信度归为 unknown，避免误配。
 */
export function aggregateGenderSamples(
  samples: Array<{ pMale: number }>,
  threshold = GENDER_CONFIDENCE_THRESHOLD
): { gender: MediaGender; confidence: number } {
  if (!samples || samples.length === 0) {
    return { gender: 'unknown', confidence: 0 };
  }
  const avgPMale = samples.reduce((acc, s) => acc + s.pMale, 0) / samples.length;
  const avgPFemale = 1 - avgPMale;
  if (avgPMale >= threshold) return { gender: 'male', confidence: Number(avgPMale.toFixed(4)) };
  if (avgPFemale >= threshold) return { gender: 'female', confidence: Number(avgPFemale.toFixed(4)) };
  return { gender: 'unknown', confidence: Number(Math.max(avgPMale, avgPFemale).toFixed(4)) };
}

/* ─────────────────────────── 运行时懒加载 ONNX 推理器 ─────────────────────────── */

interface OrtSessionBundle {
  ort: any;
  session: any;
  inputName: string;
  outputName: string;
}

let ortSessionPromise: Promise<OrtSessionBundle> | null = null;
let sharedCropCanvas: HTMLCanvasElement | null = null;

async function getGenderSession(): Promise<OrtSessionBundle> {
  if (ortSessionPromise) return ortSessionPromise;
  ortSessionPromise = (async () => {
    const ort = await import('onnxruntime-web/wasm');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = {
      mjs: '/models/gender-detector/wasm/ort-wasm-simd-threaded.mjs',
      wasm: '/models/gender-detector/wasm/ort-wasm-simd-threaded.wasm',
    };
    const res = await fetch('/models/gender-detector/genderage.onnx');
    if (!res.ok) {
      throw new Error(`无法加载本地性别识别模型 (HTTP ${res.status})`);
    }
    const modelBytes = new Uint8Array(await res.arrayBuffer());
    const session = await ort.InferenceSession.create(modelBytes, {
      executionProviders: ['wasm'],
    });
    return {
      ort,
      session,
      inputName: session.inputNames[0] || 'data',
      outputName: session.outputNames[0] || 'fc1',
    };
  })().catch((err) => {
    ortSessionPromise = null;
    throw err;
  });
  return ortSessionPromise;
}

function getCropCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCropCanvas) {
    sharedCropCanvas = document.createElement('canvas');
    sharedCropCanvas.width = GENDER_MODEL_INPUT_SIZE;
    sharedCropCanvas.height = GENDER_MODEL_INPUT_SIZE;
  }
  return sharedCropCanvas.getContext('2d', { willReadFrequently: true });
}

async function classifyFaceCropWithTta(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  box: FaceBox,
  bundle: OrtSessionBundle
): Promise<Array<{ pMale: number }>> {
  const ctx = getCropCtx();
  if (!ctx) return [];
  const crop = computeExpandedFaceCrop(box, srcW, srcH, 1.5);
  ctx.clearRect(0, 0, GENDER_MODEL_INPUT_SIZE, GENDER_MODEL_INPUT_SIZE);
  ctx.drawImage(
    source,
    crop.x,
    crop.y,
    crop.size,
    crop.size,
    0,
    0,
    GENDER_MODEL_INPUT_SIZE,
    GENDER_MODEL_INPUT_SIZE
  );
  const rgba = ctx.getImageData(0, 0, GENDER_MODEL_INPUT_SIZE, GENDER_MODEL_INPUT_SIZE).data;

  const samples: Array<{ pMale: number }> = [];
  for (const flipH of [false, true]) {
    const tensorData = rgbaToInsightFaceTensorData(rgba, GENDER_MODEL_INPUT_SIZE, flipH);
    const tensor = new bundle.ort.Tensor('float32', tensorData, [
      1,
      3,
      GENDER_MODEL_INPUT_SIZE,
      GENDER_MODEL_INPUT_SIZE,
    ]);
    const out = await bundle.session.run({ [bundle.inputName]: tensor });
    const logits = out[bundle.outputName]?.data;
    if (logits && logits.length >= 2) {
      samples.push({ pMale: parseGenderAgeLogits(logits).pMale });
    }
  }
  return samples;
}

async function detectGenderInImageUrl(
  url: string,
  detector: any,
  bundle: OrtSessionBundle
): Promise<{ gender: MediaGender; confidence: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      const w = img.naturalWidth || 1;
      const h = img.naturalHeight || 1;
      try {
        const box = detectFaceInSource(img, w, h, detector);
        if (!box) {
          resolve({ gender: 'unknown', confidence: 0 });
          return;
        }
        const samples = await classifyFaceCropWithTta(img, w, h, box, bundle);
        resolve(aggregateGenderSamples(samples));
      } catch {
        resolve({ gender: 'unknown', confidence: 0 });
      }
    };
    img.onerror = () => resolve({ gender: 'unknown', confidence: 0 });
    img.src = url;
  });
}

async function detectGenderInVideoUrl(
  url: string,
  detector: any,
  bundle: OrtSessionBundle
): Promise<{ gender: MediaGender; confidence: number }> {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  const loaded = await new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('canplay', onReady);
      video.removeEventListener('error', onErr);
      resolve(ok);
    };
    const onReady = () => finish(video.videoWidth > 0 && video.videoHeight > 0);
    const onErr = () => finish(false);
    const timer = setTimeout(() => finish(video.videoWidth > 0 && video.videoHeight > 0), 7000);
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('canplay', onReady);
    video.addEventListener('error', onErr);
    video.src = url;
    try {
      video.load();
    } catch {}
  });

  if (!loaded || video.videoWidth <= 0 || video.videoHeight <= 0) {
    video.removeAttribute('src');
    video.load();
    return { gender: 'unknown', confidence: 0 };
  }

  const w = video.videoWidth;
  const h = video.videoHeight;
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;

  // 采样 2 个时刻（片头 0.35s + 中段 45%），每帧做原图+水平翻转 TTA，共最多 4 次超快推理 (~50ms)
  const sampleTimes: number[] =
    dur > 1.2
      ? [Math.min(0.35, dur * 0.15), Math.min(dur - 0.2, dur * 0.45)]
      : [dur > 0.2 ? dur * 0.25 : 0];

  const allSamples: Array<{ pMale: number }> = [];
  for (const t of sampleTimes) {
    const ok = await seekVideoElementTo(video, t);
    if (!ok) continue;
    const box = detectFaceInSource(video, w, h, detector);
    if (!box) continue;
    try {
      const s = await classifyFaceCropWithTta(video, w, h, box, bundle);
      allSamples.push(...s);
    } catch {}
  }

  video.pause();
  video.removeAttribute('src');
  video.load();

  return aggregateGenderSamples(allSamples);
}

/**
 * 批量识别素材性别（自动复用服务端持久化缓存，已识别或人工校正过的直接秒过）。
 */
export async function ensureMediaGenders(
  filePaths: string[],
  existingCache: Record<string, MediaGenderEntry>,
  options?: {
    forceRescanAi?: boolean;
    onProgress?: (done: number, total: number, currentCache: Record<string, MediaGenderEntry>) => void;
    signal?: AbortSignal;
  }
): Promise<Record<string, MediaGenderEntry>> {
  const merged: Record<string, MediaGenderEntry> = { ...existingCache };
  const unique = Array.from(new Set(filePaths.filter((p) => Boolean(p && p.trim()))));
  const pending = unique.filter((p) => {
    const prev = merged[p];
    if (!prev) return true;
    if (prev.source === 'manual') return false;
    return Boolean(options?.forceRescanAi);
  });

  if (pending.length === 0) {
    return merged;
  }

  const [detector, bundle] = await Promise.all([getSharedFaceDetector(), getGenderSession()]);
  const unsavedBatch: Record<string, Partial<MediaGenderEntry>> = {};
  let doneCount = 0;

  const flushBatch = async () => {
    const keys = Object.keys(unsavedBatch);
    if (keys.length === 0) return;
    const payload = { ...unsavedBatch };
    for (const k of keys) delete unsavedBatch[k];
    try {
      await api.saveMediaGenderEntries(payload);
    } catch {}
  };

  for (const filePath of pending) {
    if (options?.signal?.aborted) break;
    const url = toLocalMediaUrl(filePath);
    const result = isMediaImage(filePath)
      ? await detectGenderInImageUrl(url, detector, bundle)
      : await detectGenderInVideoUrl(url, detector, bundle);

    const entry: MediaGenderEntry = {
      gender: result.gender,
      confidence: result.confidence,
      source: 'ai',
      updatedAt: new Date().toISOString(),
    };
    merged[filePath] = entry;
    unsavedBatch[filePath] = entry;
    doneCount += 1;

    options?.onProgress?.(doneCount, pending.length, { ...merged });
    if (doneCount % 8 === 0) {
      await flushBatch();
    }
  }

  await flushBatch();
  return merged;
}

export function summarizeGenderCounts(
  filePaths: string[],
  cache: Record<string, MediaGenderEntry>
): { male: number; female: number; unknown: number; unscanned: number } {
  let male = 0;
  let female = 0;
  let unknown = 0;
  let unscanned = 0;
  for (const p of filePaths) {
    const entry = cache[p];
    if (!entry) {
      unscanned += 1;
    } else if (entry.gender === 'male') {
      male += 1;
    } else if (entry.gender === 'female') {
      female += 1;
    } else {
      unknown += 1;
    }
  }
  return { male, female, unknown, unscanned };
}
