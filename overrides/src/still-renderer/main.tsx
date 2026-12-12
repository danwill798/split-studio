import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TextCard } from '../remotion/components/TextCard';
import { WaCard } from '../remotion/components/WaCard';
import { WatermarkOverlay } from '../ui/components/WatermarkOverlay';
import type { StillLayer, WatermarkItem } from '../shared/types';

export interface StillRenderRequest {
  kind: 'card' | 'watermark' | 'svg';
  width: number;
  height: number;
  payload: {
    layer?: StillLayer;
    text?: string;
    fontFaceCss?: string;
    watermarks?: WatermarkItem[];
    svgDataUri?: string;
  };
}

declare global {
  interface Window {
    __renderStill?: (req: StillRenderRequest) => Promise<{ ok: boolean }>;
  }
}

let rootInstance: Root | null = null;
let fontsCssLoaded = false;

function ensureGlobalFontsCss(): Promise<void> {
  if (fontsCssLoaded || document.getElementById('videokit-fonts')) {
    fontsCssLoaded = true;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const link = document.createElement('link');
    link.id = 'videokit-fonts';
    link.rel = 'stylesheet';
    link.href = '/fonts/fonts.css';
    const timer = setTimeout(() => {
      fontsCssLoaded = true;
      resolve();
    }, 2000);
    link.onload = () => {
      clearTimeout(timer);
      fontsCssLoaded = true;
      resolve();
    };
    link.onerror = () => {
      clearTimeout(timer);
      fontsCssLoaded = true;
      resolve();
    };
    document.head.appendChild(link);
  });
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function waitForImagesIn(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  if (imgs.length === 0) return;

  await Promise.race([
    Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) {
              resolve();
              return;
            }
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
          })
      )
    ),
    new Promise<void>((resolve) => setTimeout(resolve, 2500)),
  ]);
}

const StillScene: React.FC<{ req: StillRenderRequest }> = ({ req }) => {
  const w = req.width || 1080;
  const h = req.height || 1920;

  if (req.kind === 'card' && req.payload.layer) {
    const layer = req.payload.layer;
    return (
      <div
        style={{
          position: 'relative',
          width: `${w}px`,
          height: `${h}px`,
          backgroundColor: 'transparent',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: layer.x,
            top: layer.y,
            width: layer.w,
            height: layer.h,
          }}
        >
          {layer.type === 'waCard' ? (
            <WaCard key={`wa-${Date.now()}`} layer={layer} text={req.payload.text} />
          ) : (
            <TextCard key={`tc-${Date.now()}`} layer={layer} text={req.payload.text} />
          )}
        </div>
      </div>
    );
  }

  if (req.kind === 'watermark') {
    return (
      <div
        style={{
          width: `${w}px`,
          height: `${h}px`,
          backgroundColor: 'transparent',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <WatermarkOverlay watermarks={req.payload.watermarks || []} width={w} height={h} scale={1.0} />
      </div>
    );
  }

  return (
    <div
      style={{
        width: `${w}px`,
        height: `${h}px`,
        backgroundColor: 'transparent',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {req.payload.svgDataUri ? (
        <img
          src={req.payload.svgDataUri}
          alt="svg"
          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        />
      ) : null}
    </div>
  );
};

window.__renderStill = async (req: StillRenderRequest) => {
  document.documentElement.lang = 'zh-CN';
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
  document.body.style.margin = '0';
  document.body.style.padding = '0';
  document.body.style.fontFamily =
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif";

  await ensureGlobalFontsCss();

  let customStyle = document.getElementById('custom-font-face') as HTMLStyleElement | null;
  if (!customStyle) {
    customStyle = document.createElement('style');
    customStyle.id = 'custom-font-face';
    document.head.appendChild(customStyle);
  }
  customStyle.textContent = req.payload.fontFaceCss || '';

  const container = document.getElementById('root');
  if (!container) {
    throw new Error('Missing #root element in still-renderer');
  }
  if (!rootInstance) {
    rootInstance = createRoot(container);
  }

  rootInstance.render(<StillScene req={req} />);
  await nextAnimationFrame();

  if (document.fonts) {
    const fontTasks: Promise<any>[] = [document.fonts.ready];
    if (req.kind === 'card' && req.payload.layer) {
      const layer = req.payload.layer;
      const fam = layer.type === 'waCard' ? layer.fontFamily : layer.font?.family;
      const primaryFamily = (fam || 'sans-serif')
        .split(',')[0]
        .replace(/['"]/g, '')
        .trim();
      const weight =
        layer.type === 'waCard' ? layer.phoneWeight || 900 : layer.font?.weight || 700;
      const size = layer.type === 'waCard' ? layer.phoneSize || 50 : layer.font?.size || 50;
      if (primaryFamily) {
        fontTasks.push(document.fonts.load(`${weight} ${size}px "${primaryFamily}"`));
      }
    }
    try {
      await Promise.race([
        Promise.all(fontTasks),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
    } catch {
      // ignore font load errors
    }
  }

  await waitForImagesIn(container);
  await nextAnimationFrame();
  await nextAnimationFrame();

  return { ok: true };
};
