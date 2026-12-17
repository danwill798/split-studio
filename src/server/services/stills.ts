import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { StillLayer, WatermarkItem } from '../../shared/types.js';
import { resolveMediaDiskPath } from '../routes/media.js';
import { sanitizeSvgMarkup } from '../routes/stickers.js';
import { sanitizePrimaryFontFamily } from '../security.js';
import { cacheDir as baseCacheDir, resourcesDir } from './storage.js';
import { trimTransparentPng, type PngCropRect } from './png-trim.js';

const ALLOWED_STILL_IMAGE_EXTS = new Set([
  '.png',
  '.apng',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.svg',
  '.avif',
  '.ico',
]);

function readSafeImageDataUri(rawPath: string): string | null {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(rawPath);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;
  const ext = path.extname(rawPath).toLowerCase();
  if (!ALLOWED_STILL_IMAGE_EXTS.has(ext)) return null;
  try {
    if (ext === '.svg') {
      const cleanSvg = sanitizeSvgMarkup(fs.readFileSync(rawPath, 'utf8'));
      return `data:image/svg+xml;base64,${Buffer.from(cleanSvg, 'utf8').toString('base64')}`;
    }
    const sub = ext.slice(1);
    const mime = sub === 'jpg' ? 'jpeg' : sub;
    const base64 = fs.readFileSync(rawPath).toString('base64');
    return `data:image/${mime};base64,${base64}`;
  } catch {
    return null;
  }
}

export interface ElectronStillRenderRequest {
  kind: 'card' | 'watermark' | 'svg';
  width: number;
  height: number;
  payload: Record<string, any>;
}

export type ElectronStillRenderFn = (req: ElectronStillRenderRequest) => Promise<Buffer>;

const stillsCacheDir = path.join(baseCacheDir, 'stills');

let stillRendererFn: ElectronStillRenderFn | null = null;
let stillRenderQueue: Promise<any> = Promise.resolve();

export function setStillRenderer(fn: ElectronStillRenderFn | null): void {
  stillRendererFn = fn;
}

export async function closeBrowser(): Promise<void> {
  // Handled by Electron main process
}

export async function initStillsEngine(): Promise<void> {
  // No-op in Electron packaged mode (uses built-in offscreen Chromium)
}

function writeFileAtomic(targetPath: string, data: Buffer): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, targetPath);
}

const fontCssCache = new Map<string, string | null>();

export function getFontFaceCssForFamily(familyStr?: string, weight: number = 700): string | null {
  if (!familyStr) return null;
  const cacheKey = `${familyStr}|${weight}`;
  if (fontCssCache.has(cacheKey)) {
    return fontCssCache.get(cacheKey) ?? null;
  }
  const primaryFamily = sanitizePrimaryFontFamily(familyStr);
  if (!primaryFamily) {
    return null;
  }

  const fontsDir = path.join(resourcesDir, 'public', 'fonts');
  if (!fs.existsSync(fontsDir)) return null;

  const aliasMap: Record<string, string> = {
    montserrat: 'DM_Sans',
    inter: 'Roboto',
  };
  const mappedDir = aliasMap[primaryFamily.toLowerCase()];
  const targetDirName = mappedDir || primaryFamily.replace(/\s+/g, '_');
  const possibleDirs = [
    path.join(fontsDir, targetDirName),
    path.join(fontsDir, primaryFamily),
    path.join(fontsDir, primaryFamily.replace(/\s+/g, '')),
  ];

  let fontDir = possibleDirs.find((d) => fs.existsSync(d) && fs.statSync(d).isDirectory());
  if (!fontDir) {
    try {
      const allDirs = fs
        .readdirSync(fontsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory());
      const cleanPrimary = primaryFamily.toLowerCase().replace(/[\s_-]/g, '');
      const matched = allDirs.find((d) => {
        const cleanDir = d.name.toLowerCase().replace(/[\s_-]/g, '');
        return (
          cleanDir === cleanPrimary ||
          cleanDir.includes(cleanPrimary) ||
          cleanPrimary.includes(cleanDir)
        );
      });
      if (matched) {
        fontDir = path.join(fontsDir, matched.name);
      }
    } catch {
      return null;
    }
  }

  if (!fontDir) return null;

  try {
    const fontFiles = fs.readdirSync(fontDir).filter((f) => /\.(ttf|otf)$/i.test(f));
    if (fontFiles.length === 0) return null;

    const toFaceRule = (file: string, weightRange: string, style: 'normal' | 'italic'): string | null => {
      const filePath = path.join(fontDir!, file);
      if (!fs.existsSync(filePath)) return null;
      const ext = path.extname(file).toLowerCase();
      const format = ext === '.otf' ? 'opentype' : 'truetype';
      const base64 = fs.readFileSync(filePath).toString('base64');
      const dataUri = `data:font/${format};charset=utf-8;base64,${base64}`;
      return `@font-face {\n  font-family: '${primaryFamily}';\n  src: url('${dataUri}') format('${format}');\n  font-weight: ${weightRange};\n  font-style: ${style};\n  font-display: block;\n}`;
    };

    const rules: string[] = [];
    const varNormal = fontFiles.find((f) => /variable/i.test(f) && !/italic/i.test(f));
    const varItalic = fontFiles.find((f) => /variable/i.test(f) && /italic/i.test(f));

    if (varNormal) {
      const r = toFaceRule(varNormal, '100 900', 'normal');
      if (r) rules.push(r);
      if (varItalic) {
        const ri = toFaceRule(varItalic, '100 900', 'italic');
        if (ri) rules.push(ri);
      }
    } else {
      const normalFiles = fontFiles.filter((f) => !/italic/i.test(f));
      const italicFiles = fontFiles.filter((f) => /italic/i.test(f));

      const regFile =
        normalFiles.find((f) => /regular|normal|book/i.test(f)) || normalFiles[0] || fontFiles[0];
      const boldFile = normalFiles.find(
        (f) =>
          /(?:^|[-_\s])bold(?:\.|$)/i.test(f) ||
          (/bold/i.test(f) && !/extra|semi|demi|ultra/i.test(f))
      );
      const blackFile = normalFiles.find((f) =>
        /black|extra[\s_-]*bold|heavy|ultra[\s_-]*bold/i.test(f)
      );

      if (regFile && (boldFile || blackFile)) {
        const rReg = toFaceRule(regFile, '100 500', 'normal');
        if (rReg) rules.push(rReg);
        if (boldFile && blackFile && boldFile !== blackFile) {
          const rBold = toFaceRule(boldFile, '600 799', 'normal');
          const rBlack = toFaceRule(blackFile, '800 900', 'normal');
          if (rBold) rules.push(rBold);
          if (rBlack) rules.push(rBlack);
        } else {
          const heavyFile = boldFile || blackFile!;
          const rHeavy = toFaceRule(heavyFile, '600 900', 'normal');
          if (rHeavy) rules.push(rHeavy);
        }
      } else if (regFile) {
        const rOnly = toFaceRule(regFile, '100 900', 'normal');
        if (rOnly) rules.push(rOnly);
      }

      const regItalic = italicFiles.find((f) => !/bold|black|heavy/i.test(f));
      const boldItalic = italicFiles.find((f) => /bold|black|heavy/i.test(f));
      if (regItalic && boldItalic) {
        const r1 = toFaceRule(regItalic, '100 500', 'italic');
        const r2 = toFaceRule(boldItalic, '600 900', 'italic');
        if (r1) rules.push(r1);
        if (r2) rules.push(r2);
      } else if (regItalic || boldItalic) {
        const rI = toFaceRule((regItalic || boldItalic)!, '100 900', 'italic');
        if (rI) rules.push(rI);
      }
    }

    if (rules.length === 0) return null;
    const cssRule = rules.join('\n');
    fontCssCache.set(cacheKey, cssRule);
    return cssRule;
  } catch (err) {
    console.warn('[Stills] 读取字体失败:', (err as Error).message);
    return null;
  }
}

export interface RenderCardStillResult {
  filePath: string;
  cacheHit: boolean;
  hash: string;
  crop?: { x: number; y: number; w: number; h: number } | null;
}

const trimMetaMemoryCache = new Map<
  string,
  { filePath: string; crop: { x: number; y: number; w: number; h: number } | null }
>();

function resolveTrimmedStill(
  fullPngPath: string,
  expectedW?: number,
  expectedH?: number
): {
  filePath: string;
  crop: { x: number; y: number; w: number; h: number } | null;
} {
  const mem = trimMetaMemoryCache.get(fullPngPath);
  if (mem && fs.existsSync(mem.filePath)) {
    return mem;
  }
  const baseNoExt = fullPngPath.replace(/\.png$/i, '');
  const trimPngPath = `${baseNoExt}_trim.png`;
  const cropMetaPath = `${baseNoExt}.crop.json`;

  if (fs.existsSync(cropMetaPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cropMetaPath, 'utf8'));
      if (parsed && parsed.none === true) {
        const res = { filePath: fullPngPath, crop: null };
        trimMetaMemoryCache.set(fullPngPath, res);
        return res;
      }
      const dimsOk =
        (!expectedW || !parsed?.fullW || parsed.fullW === expectedW) &&
        (!expectedH || !parsed?.fullH || parsed.fullH === expectedH);
      if (
        dimsOk &&
        parsed &&
        typeof parsed.x === 'number' &&
        typeof parsed.y === 'number' &&
        typeof parsed.w === 'number' &&
        typeof parsed.h === 'number' &&
        parsed.w > 0 &&
        parsed.h > 0 &&
        fs.existsSync(trimPngPath) &&
        fs.statSync(trimPngPath).size > 0
      ) {
        const res = {
          filePath: trimPngPath,
          crop: { x: parsed.x, y: parsed.y, w: parsed.w, h: parsed.h },
        };
        trimMetaMemoryCache.set(fullPngPath, res);
        return res;
      }
    } catch {}
  }

  const rect: PngCropRect | null = trimTransparentPng(fullPngPath, trimPngPath);
  if (
    rect &&
    ((expectedW && rect.fullW !== expectedW) || (expectedH && rect.fullH !== expectedH))
  ) {
    try {
      if (fs.existsSync(trimPngPath)) fs.unlinkSync(trimPngPath);
    } catch {}
    const res = { filePath: fullPngPath, crop: null };
    trimMetaMemoryCache.set(fullPngPath, res);
    return res;
  }
  try {
    fs.writeFileSync(
      cropMetaPath,
      JSON.stringify(
        rect
          ? { x: rect.x, y: rect.y, w: rect.w, h: rect.h, fullW: rect.fullW, fullH: rect.fullH }
          : { none: true }
      ),
      'utf8'
    );
  } catch {}
  const res = rect
    ? { filePath: trimPngPath, crop: { x: rect.x, y: rect.y, w: rect.w, h: rect.h } }
    : { filePath: fullPngPath, crop: null };
  trimMetaMemoryCache.set(fullPngPath, res);
  return res;
}

function enqueueStillCapture(task: () => Promise<void>): Promise<void> {
  const run = stillRenderQueue.then(task, task);
  stillRenderQueue = run.catch(() => {});
  return run;
}

export async function renderCardStill(
  layer: StillLayer,
  text?: string,
  canvasW = 1080,
  canvasH = 1920
): Promise<RenderCardStillResult> {
  if (!fs.existsSync(stillsCacheDir)) {
    fs.mkdirSync(stillsCacheDir, { recursive: true });
  }

  const displayText =
    layer.fixedText || !text || text.trim() === '' ? layer.defaultText : text;

  const {
    text: _resolvedText,
    start: _s,
    end: _e,
    fadeIn: _fi,
    fadeOut: _fo,
    opacity: _op,
    enterAnim: _ea,
    enterAnimDur: _ead,
    exitAnim: _xa,
    exitAnimDur: _xad,
    id: _id,
    name: _name,
    enabled: _en,
    slot: _slot,
    defaultText: _dt,
    groupId: _g,
    groupName: _gn,
    ...styleOnly
  } = layer as StillLayer & { text?: string };

  const cachePayload = {
    cacheVersion: 8,
    canvas: [canvasW, canvasH],
    layer: styleOnly,
    text: displayText,
  };

  const hash = crypto
    .createHash('sha256')
    .update(JSON.stringify(cachePayload))
    .digest('hex')
    .slice(0, 40);

  const filePath = path.join(stillsCacheDir, `${hash}.png`);

  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
    const trimmed = resolveTrimmedStill(filePath, canvasW, canvasH);
    return { filePath: trimmed.filePath, crop: trimmed.crop, cacheHit: true, hash };
  }

  let cacheHit = false;
  await enqueueStillCapture(async () => {
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
      cacheHit = true;
      return;
    }
    if (!stillRendererFn) {
      throw new Error('Electron still renderer is not initialized');
    }

    const fontFaceCss =
      layer.type === 'waCard'
        ? getFontFaceCssForFamily(
            layer.fontFamily,
            Math.max(layer.phoneWeight || 900, layer.textWeight || 800)
          )
        : getFontFaceCssForFamily(layer.font?.family, layer.font?.weight);

    let preparedLayer: StillLayer = layer;
    if (
      layer.type === 'waCard' &&
      layer.iconStyle === 'custom' &&
      layer.customIconSrc &&
      !layer.customIconSrc.startsWith('data:') &&
      !layer.customIconSrc.startsWith('http')
    ) {
      const resolvedIcon = resolveMediaDiskPath(layer.customIconSrc);
      const safeDataUri = readSafeImageDataUri(resolvedIcon);
      if (safeDataUri) {
        preparedLayer = {
          ...layer,
          customIconSrc: safeDataUri,
        };
      }
    }

    const pngBuf = await stillRendererFn({
      kind: 'card',
      width: canvasW,
      height: canvasH,
      payload: {
        layer: preparedLayer,
        text: displayText,
        fontFaceCss: fontFaceCss || undefined,
      },
    });
    writeFileAtomic(filePath, pngBuf);
  });

  const trimmed = resolveTrimmedStill(filePath, canvasW, canvasH);
  return { filePath: trimmed.filePath, crop: trimmed.crop, cacheHit, hash };
}

export async function renderWatermarkStill(
  watermarks: WatermarkItem[],
  canvasW = 1080,
  canvasH = 1920
): Promise<RenderCardStillResult | null> {
  const active = (watermarks || []).filter((w) => w.enabled);
  if (active.length === 0) return null;

  if (!fs.existsSync(stillsCacheDir)) {
    fs.mkdirSync(stillsCacheDir, { recursive: true });
  }

  const preparedWatermarks = active.map((wm) => {
    if (wm.type === 'image' && wm.imagePath) {
      const safeDataUri = readSafeImageDataUri(wm.imagePath);
      if (safeDataUri) {
        return {
          ...wm,
          imagePath: safeDataUri,
        };
      }
    }
    return wm;
  });

  const hash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ renderVersion: 3, watermarks: preparedWatermarks, canvas: [canvasW, canvasH] }))
    .digest('hex')
    .slice(0, 40);

  const filePath = path.join(stillsCacheDir, `wm_${hash}.png`);
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
    const trimmed = resolveTrimmedStill(filePath, canvasW, canvasH);
    return { filePath: trimmed.filePath, crop: trimmed.crop, cacheHit: true, hash };
  }

  let cacheHit = false;
  await enqueueStillCapture(async () => {
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
      cacheHit = true;
      return;
    }
    if (!stillRendererFn) {
      throw new Error('Electron still renderer is not initialized');
    }
    const pngBuf = await stillRendererFn({
      kind: 'watermark',
      width: canvasW,
      height: canvasH,
      payload: {
        watermarks: preparedWatermarks,
      },
    });
    writeFileAtomic(filePath, pngBuf);
  });

  const trimmed = resolveTrimmedStill(filePath, canvasW, canvasH);
  return { filePath: trimmed.filePath, crop: trimmed.crop, cacheHit, hash };
}

export async function rasterizeSvgToPng(
  svgDiskPath: string,
  targetW = 512,
  targetH = 512
): Promise<string> {
  if (path.extname(svgDiskPath).toLowerCase() !== '.svg') {
    throw new Error(`仅支持光栅化 .svg 文件: ${svgDiskPath}`);
  }
  const st = fs.statSync(svgDiskPath);
  if (!st.isFile()) {
    throw new Error(`目标路径不是有效的 SVG 文件: ${svgDiskPath}`);
  }
  if (!fs.existsSync(stillsCacheDir)) {
    fs.mkdirSync(stillsCacheDir, { recursive: true });
  }
  const cleanSvg = sanitizeSvgMarkup(fs.readFileSync(svgDiskPath, 'utf8'));
  const svgBuf = Buffer.from(cleanSvg, 'utf8');
  const w = Math.max(32, Math.min(2048, Math.round(targetW)));
  const h = Math.max(32, Math.min(2048, Math.round(targetH)));
  const hash = crypto
    .createHash('sha256')
    .update('svg-v1:')
    .update(`${w}x${h}:`)
    .update(svgBuf)
    .digest('hex')
    .slice(0, 40);

  const filePath = path.join(stillsCacheDir, `svg_${hash}.png`);
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
    return filePath;
  }

  const svgDataUri = `data:image/svg+xml;base64,${svgBuf.toString('base64')}`;
  await enqueueStillCapture(async () => {
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
      return;
    }
    if (!stillRendererFn) {
      throw new Error('Electron still renderer is not initialized');
    }
    const pngBuf = await stillRendererFn({
      kind: 'svg',
      width: w,
      height: h,
      payload: { svgDataUri },
    });
    writeFileAtomic(filePath, pngBuf);
  });

  return filePath;
}
