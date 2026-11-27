import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { StillLayer, WatermarkItem } from '../../shared/types.js';
import { resolveMediaDiskPath } from '../routes/media.js';
import { sanitizePrimaryFontFamily } from '../security.js';
import { cacheDir as baseCacheDir, resourcesDir } from './storage.js';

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

    const variableFile = fontFiles.find((f) => /variable/i.test(f) && !/italic/i.test(f));
    let targetFile = variableFile || fontFiles[0];
    if (!variableFile) {
      if (weight >= 800) {
        targetFile =
          fontFiles.find(
            (f) => /black|extra[\s_-]*bold|heavy|ultra[\s_-]*bold/i.test(f) && !/italic/i.test(f)
          ) ||
          fontFiles.find((f) => /bold/i.test(f) && !/italic/i.test(f)) ||
          fontFiles[0];
      } else if (weight >= 600) {
        targetFile =
          fontFiles.find(
            (f) => /semi[\s_-]*bold|demi[\s_-]*bold|bold/i.test(f) && !/italic/i.test(f)
          ) || fontFiles[0];
      } else {
        targetFile =
          fontFiles.find((f) => /regular|normal|book/i.test(f) && !/italic/i.test(f)) ||
          fontFiles[0];
      }
    }

    const filePath = path.join(fontDir, targetFile);
    if (!fs.existsSync(filePath)) return null;

    const ext = path.extname(targetFile).toLowerCase();
    const format = ext === '.otf' ? 'opentype' : 'truetype';
    const base64 = fs.readFileSync(filePath).toString('base64');
    const dataUri = `data:font/${format};charset=utf-8;base64,${base64}`;
    const cssRule = `@font-face {\n  font-family: '${primaryFamily}';\n  src: url('${dataUri}') format('${format}');\n  font-weight: 100 900;\n  font-style: normal;\n  font-display: block;\n}`;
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
    cacheVersion: 7,
    canvas: [canvasW, canvasH],
    layer: styleOnly,
    text: displayText,
  };

  const hash = crypto
    .createHash('sha1')
    .update(JSON.stringify(cachePayload))
    .digest('hex');

  const filePath = path.join(stillsCacheDir, `${hash}.png`);

  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
    return { filePath, cacheHit: true, hash };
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
      if (fs.existsSync(resolvedIcon)) {
        try {
          const ext = path.extname(resolvedIcon).toLowerCase().slice(1) || 'png';
          const mime = ext === 'svg' ? 'svg+xml' : ext === 'jpg' ? 'jpeg' : ext;
          const base64 = fs.readFileSync(resolvedIcon).toString('base64');
          preparedLayer = {
            ...layer,
            customIconSrc: `data:image/${mime};base64,${base64}`,
          };
        } catch {
          // ignore
        }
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

  return { filePath, cacheHit, hash };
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
    if (wm.type === 'image' && wm.imagePath && fs.existsSync(wm.imagePath)) {
      try {
        const ext = path.extname(wm.imagePath).slice(1) || 'png';
        const base64 = fs.readFileSync(wm.imagePath).toString('base64');
        return {
          ...wm,
          imagePath: `data:image/${ext};base64,${base64}`,
        };
      } catch {
        return wm;
      }
    }
    return wm;
  });

  const hash = crypto
    .createHash('sha1')
    .update(JSON.stringify({ watermarks: preparedWatermarks, canvas: [canvasW, canvasH] }))
    .digest('hex');

  const filePath = path.join(stillsCacheDir, `wm_${hash}.png`);
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
    return { filePath, cacheHit: true, hash };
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

  return { filePath, cacheHit, hash };
}

export async function rasterizeSvgToPng(
  svgDiskPath: string,
  targetW = 512,
  targetH = 512
): Promise<string> {
  if (!fs.existsSync(stillsCacheDir)) {
    fs.mkdirSync(stillsCacheDir, { recursive: true });
  }
  const svgBuf = fs.readFileSync(svgDiskPath);
  const w = Math.max(32, Math.min(2048, Math.round(targetW)));
  const h = Math.max(32, Math.min(2048, Math.round(targetH)));
  const hash = crypto
    .createHash('sha1')
    .update('svg-v1:')
    .update(`${w}x${h}:`)
    .update(svgBuf)
    .digest('hex');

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
