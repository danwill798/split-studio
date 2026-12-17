import {
  CoverTransform,
  SlotSpec,
  TabLayout,
  CanvasRatio,
  GridNode,
  GridPreset,
  GridSlotRole,
  ResolvedGridCell,
  ResolvedSplitLine,
  Row,
  ProjectDefaults,
  Framing,
} from './types.js';

/** 确保数值为偶数，向上取整 */
export const evenCeil = (n: number): number => {
  const c = Math.ceil(n);
  return c % 2 === 0 ? c : c + 1;
};

/** 确保数值为偶数，向下取整 */
export const evenFloor = (n: number): number => {
  const f = Math.floor(n);
  return f % 2 === 0 ? f : f - 1;
};

export interface ComputeCoverInput {
  src: { w: number; h: number };
  slot: { w: number; h: number };
  focus: { focusX: number; focusY: number; zoom: number };
}

/**
 * 唯一的取景数学算法
 * 效果等同于 CSS 的 object-fit: cover + object-position + zoom 放大
 */
export function computeCover(
  src: { w: number; h: number },
  slot: { w: number; h: number },
  focus: { focusX: number; focusY: number; zoom: number }
): CoverTransform {
  if (src.w <= 0 || src.h <= 0 || slot.w <= 0 || slot.h <= 0) {
    return { scaledW: evenCeil(slot.w || 1080), scaledH: evenCeil(slot.h || 960), cropX: 0, cropY: 0 };
  }

  const zoom = Math.max(1, focus.zoom || 1);
  const baseScale = Math.max(slot.w / src.w, slot.h / src.h);
  const scale = baseScale * zoom;

  const scaledW = evenCeil(src.w * scale);
  const scaledH = evenCeil(src.h * scale);

  const maxCropX = Math.max(0, scaledW - slot.w);
  const maxCropY = Math.max(0, scaledH - slot.h);

  const clampedFocusX = Math.max(0, Math.min(100, focus.focusX ?? 50));
  const clampedFocusY = Math.max(0, Math.min(100, focus.focusY ?? 50));

  let cropX = Math.round(maxCropX * (clampedFocusX / 100));
  let cropY = Math.round(maxCropY * (clampedFocusY / 100));

  // 必须对齐为偶数以支持 YUV420P
  cropX = evenFloor(cropX);
  cropY = evenFloor(cropY);

  // 严格防止边界溢出
  if (cropX + slot.w > scaledW) {
    cropX = evenFloor(scaledW - slot.w);
  }
  if (cropY + slot.h > scaledH) {
    cropY = evenFloor(scaledH - slot.h);
  }

  cropX = Math.max(0, cropX);
  cropY = Math.max(0, cropY);

  return { scaledW, scaledH, cropX, cropY };
}

/** 分界线允许范围 */
export const SPLIT_MIN = 0.1;
export const SPLIT_MAX = 0.9;

export const clampSplit = (splitY: number | null | undefined): number =>
  Math.max(0.2, Math.min(0.8, splitY || 0.5));

/** 分界线在画面中的像素位置（= 上槽位高度，偶数） */
export const splitPxFor = (splitY: number | null | undefined, totalH = 1920): number =>
  evenCeil(totalH * clampSplit(splitY));

/**
 * 内置自由切割多格模板库 (BSP 树结构)
 * 每种人数/结构仅保留 1 款经典模板，不同方位可通过画面翻转或拖拽格内互换自由调整。
 */
export const BUILTIN_GRID_PRESETS: GridPreset[] = [
  {
    id: 'grid-5-pastor-right',
    name: '🔥 1主+4副 (爆款五分屏)',
    description: '大格主讲 + 4 个反应位（位置可自由翻转/拖拽互换）',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.65,
      first: {
        id: 'sp-top',
        type: 'split',
        dir: 'v',
        ratio: 0.38,
        first: {
          id: 'sp-tl',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
          second: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
        },
        second: { id: 'leaf-long', type: 'leaf', role: 'long' },
      },
      second: {
        id: 'sp-bot',
        type: 'split',
        dir: 'v',
        ratio: 0.5,
        first: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
        second: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
      },
    },
  },
  {
    id: 'grid-6-left2-right4',
    name: '🔥 1主+5副 (六分屏)',
    description: '一侧上下 2 大格 + 另一侧四竖排（位置可自由翻转/互换）',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'v',
      ratio: 0.64,
      first: {
        id: 'sp-l-main',
        type: 'split',
        dir: 'h',
        ratio: 0.5,
        first: { id: 'leaf-long', type: 'leaf', role: 'long' },
        second: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
      },
      second: {
        id: 'sp-r-half',
        type: 'split',
        dir: 'h',
        ratio: 0.5,
        first: {
          id: 'sp-r-top',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
          second: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
        },
        second: {
          id: 'sp-r-bot',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
          second: { id: 'leaf-s5', type: 'leaf', role: 'short5' },
        },
      },
    },
  },
  {
    id: 'grid-4-top1-bot3',
    name: '⚡ 1主+3副 (上主下三四分屏)',
    description: '大格主讲 + 三等分反应位（位置可自由翻转/互换）',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.6,
      first: { id: 'leaf-long', type: 'leaf', role: 'long' },
      second: {
        id: 'sp-bot1',
        type: 'split',
        dir: 'v',
        ratio: 0.333,
        first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
        second: {
          id: 'sp-bot2',
          type: 'split',
          dir: 'v',
          ratio: 0.5,
          first: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
          second: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
        },
      },
    },
  },
  {
    id: 'grid-4-quad',
    name: '⊞ 田字四宫格 (2×2 四分屏)',
    description: '经典 2×2 四宫格：1 主 + 3 副（格内位置可自由互换）',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.5,
      first: {
        id: 'sp-top',
        type: 'split',
        dir: 'v',
        ratio: 0.5,
        first: { id: 'leaf-long', type: 'leaf', role: 'long' },
        second: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
      },
      second: {
        id: 'sp-bot',
        type: 'split',
        dir: 'v',
        ratio: 0.5,
        first: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
        second: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
      },
    },
  },
  {
    id: 'grid-3-rows',
    name: '☰ 三段横切 (上中下三分屏)',
    description: '上中下三段横切：1 主 + 2 副（格内位置可自由互换）',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.33,
      first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
      second: {
        id: 'sp-mid',
        type: 'split',
        dir: 'h',
        ratio: 0.5,
        first: { id: 'leaf-long', type: 'leaf', role: 'long' },
        second: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
      },
    },
  },
  {
    id: 'grid-sandwich-3-1-2',
    name: '🔥 上3中1下2 (六格三明治围观)',
    description: '顶部 3 反应 + 中间 50% 大屏主讲 + 底部 2 反应（共 1 主 5 副，高停留爆款）',
    isBuiltin: true,
    canvasRatio: '9:16',
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.25,
      first: {
        id: 'sp-top1',
        type: 'split',
        dir: 'v',
        ratio: 0.333,
        first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
        second: {
          id: 'sp-top2',
          type: 'split',
          dir: 'v',
          ratio: 0.5,
          first: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
          second: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
        },
      },
      second: {
        id: 'sp-mid',
        type: 'split',
        dir: 'h',
        ratio: 0.667,
        first: { id: 'leaf-long', type: 'leaf', role: 'long' },
        second: {
          id: 'sp-bot',
          type: 'split',
          dir: 'v',
          ratio: 0.5,
          first: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
          second: { id: 'leaf-s5', type: 'leaf', role: 'short5' },
        },
      },
    },
  },
  {
    id: 'grid-sandwich-2-1-2',
    name: '⚡ 上2中1下2 (五格三明治围观)',
    description: '顶部 2 反应 + 中间 50% 大屏主讲 + 底部 2 反应（共 1 主 4 副，人脸更大更清晰）',
    isBuiltin: true,
    canvasRatio: '9:16',
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.25,
      first: {
        id: 'sp-top',
        type: 'split',
        dir: 'v',
        ratio: 0.5,
        first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
        second: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
      },
      second: {
        id: 'sp-mid',
        type: 'split',
        dir: 'h',
        ratio: 0.667,
        first: { id: 'leaf-long', type: 'leaf', role: 'long' },
        second: {
          id: 'sp-bot',
          type: 'split',
          dir: 'v',
          ratio: 0.5,
          first: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
          second: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
        },
      },
    },
  },
  {
    id: 'grid-sandwich-3-1-3',
    name: '🔥 上3中1下3 (七格三明治围观)',
    description: '顶部 3 反应 + 中间 50% 大屏主讲 + 底部 3 反应（1主+6副 · 7路对称爆款）',
    isBuiltin: true,
    canvasRatio: '9:16',
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.25,
      first: {
        id: 'sp-top1',
        type: 'split',
        dir: 'v',
        ratio: 0.333,
        first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
        second: {
          id: 'sp-top2',
          type: 'split',
          dir: 'v',
          ratio: 0.5,
          first: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
          second: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
        },
      },
      second: {
        id: 'sp-mid',
        type: 'split',
        dir: 'h',
        ratio: 0.667,
        first: { id: 'leaf-long', type: 'leaf', role: 'long' },
        second: {
          id: 'sp-bot1',
          type: 'split',
          dir: 'v',
          ratio: 0.333,
          first: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
          second: {
            id: 'sp-bot2',
            type: 'split',
            dir: 'v',
            ratio: 0.5,
            first: { id: 'leaf-s5', type: 'leaf', role: 'short5' },
            second: { id: 'leaf-s6', type: 'leaf', role: 'short6' },
          },
        },
      },
    },
  },
  {
    id: 'grid-live-1-6',
    name: '🎙️ 上1下2×3 (七格线上连麦墙)',
    description: '上方 52% 大屏主讲 + 下方 2×3 六人连麦矩阵（1主+6副 · 7路查经连麦）',
    isBuiltin: true,
    canvasRatio: '9:16',
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.52,
      first: { id: 'leaf-long', type: 'leaf', role: 'long' },
      second: {
        id: 'sp-rows',
        type: 'split',
        dir: 'h',
        ratio: 0.5,
        first: {
          id: 'sp-r1a',
          type: 'split',
          dir: 'v',
          ratio: 0.333,
          first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
          second: {
            id: 'sp-r1b',
            type: 'split',
            dir: 'v',
            ratio: 0.5,
            first: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
            second: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
          },
        },
        second: {
          id: 'sp-r2a',
          type: 'split',
          dir: 'v',
          ratio: 0.333,
          first: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
          second: {
            id: 'sp-r2b',
            type: 'split',
            dir: 'v',
            ratio: 0.5,
            first: { id: 'leaf-s5', type: 'leaf', role: 'short5' },
            second: { id: 'leaf-s6', type: 'leaf', role: 'short6' },
          },
        },
      },
    },
  },
];

export const DEFAULT_GRID_LAYOUT: GridNode = BUILTIN_GRID_PRESETS[0].tree;

export const ALL_GRID_SUB_ROLES: GridSlotRole[] = [
  'short1',
  'short2',
  'short3',
  'short4',
  'short5',
  'short6',
  'short7',
  'short8',
  'short9',
];

const LEGACY_GRID_ROLE_MAP: Record<string, GridSlotRole> = {
  main: 'long',
  long: 'long',
  sub1: 'short1',
  short: 'short1',
  short1: 'short1',
  sub2: 'short2',
  short2: 'short2',
  sub3: 'short3',
  short3: 'short3',
  sub4: 'short4',
  short4: 'short4',
  sub5: 'short5',
  short5: 'short5',
  sub6: 'short6',
  short6: 'short6',
  sub7: 'short7',
  short7: 'short7',
  sub8: 'short8',
  short8: 'short8',
  sub9: 'short9',
  short9: 'short9',
};

/**
 * 归一化多格 BSP 树：
 * - 兼容 split-studio-dev 导出的 `{ version: 1, root: { direction: 'horizontal'|'vertical', children: [...] } }` 旧结构；
 * - 映射 `slot: 'main'|'sub1'..'sub5'` -> `role: 'long'|'short1'..'short5'`、`direction: 'horizontal'|'vertical'` -> `dir: 'v'|'h'`；
 * - 对缺失节点/非法分支自动兜底回退，彻底杜绝 `Cannot read properties of undefined (reading 'type')`。
 */
export function normalizeGridTree(raw: unknown): GridNode {
  const cloneDefault = (): GridNode => JSON.parse(JSON.stringify(DEFAULT_GRID_LAYOUT));
  if (!raw || typeof raw !== 'object') {
    return cloneDefault();
  }

  let rootCandidate: any = raw;
  while (
    rootCandidate &&
    typeof rootCandidate === 'object' &&
    'root' in rootCandidate &&
    rootCandidate.root &&
    typeof rootCandidate.root === 'object'
  ) {
    rootCandidate = rootCandidate.root;
  }

  let splitCounter = 0;
  let leafCounter = 0;

  function convert(node: any, depth: number): GridNode | null {
    if (!node || typeof node !== 'object') return null;

    if (node.type === 'leaf') {
      leafCounter += 1;
      const rawRole = typeof node.role === 'string'
        ? node.role
        : typeof node.slot === 'string'
        ? node.slot
        : '';
      const mappedRole: GridSlotRole =
        LEGACY_GRID_ROLE_MAP[rawRole] || (leafCounter === 1 ? 'long' : 'short1');
      const id =
        typeof node.id === 'string' && node.id.trim()
          ? node.id.trim()
          : `leaf-${mappedRole}-${leafCounter}`;
      return {
        id,
        type: 'leaf',
        role: mappedRole,
        ...(node.fit === 'cover' || node.fit === 'contain' ? { fit: node.fit } : {}),
        ...(typeof node.zoom === 'number' && Number.isFinite(node.zoom) ? { zoom: node.zoom } : {}),
      };
    }

    if (node.type === 'split') {
      const myId =
        typeof node.id === 'string' && node.id.trim()
          ? node.id.trim()
          : depth === 0
          ? 'sp-root'
          : `sp-${++splitCounter}`;

      const dir: 'h' | 'v' =
        node.dir === 'h' || node.dir === 'v'
          ? node.dir
          : node.direction === 'horizontal'
          ? 'v'
          : node.direction === 'vertical'
          ? 'h'
          : 'h';

      const rawFirst = node.first ?? (Array.isArray(node.children) ? node.children[0] : undefined);
      const rawSecond = node.second ?? (Array.isArray(node.children) ? node.children[1] : undefined);
      const first = convert(rawFirst, depth + 1);
      const second = convert(rawSecond, depth + 1);

      if (!first && !second) return null;
      if (!first) return second;
      if (!second) return first;

      const rawRatio =
        node.ratio !== null && node.ratio !== undefined && node.ratio !== ''
          ? Number(node.ratio)
          : NaN;
      const ratio = Number.isFinite(rawRatio) ? Math.max(0.1, Math.min(0.9, rawRatio)) : 0.5;

      return {
        id: myId,
        type: 'split',
        dir,
        ratio,
        first,
        second,
      };
    }

    return null;
  }

  return convert(rootCandidate, 0) || cloneDefault();
}

/**
 * 解析多格视窗（grid window）：返回有效的 { y, h }；未设置或已覆盖整张画布时返回 null（= 铺满全画布）
 */
export function resolveGridWindow(
  windowY: number | null | undefined,
  windowH: number | null | undefined,
  totalH: number
): { y: number; h: number } | null {
  if (typeof windowH !== 'number' || !Number.isFinite(windowH)) return null;
  const h = Math.max(120, Math.min(totalH, evenFloor(windowH)));
  if (h >= totalH) return null;
  const y = evenFloor(Math.max(0, Math.min(totalH - h, Math.round(windowY ?? (totalH - h) / 2))));
  return { y, h };
}

/**
 * 为指定画布尺寸计算默认开启的视窗留白尺寸（确保 9:16、4:5、1:1、16:9 均有明显留白）
 */
export function defaultGridWindowForCanvas(
  _canvasW: number,
  canvasH: number
): { y: number; h: number } {
  let h: number;
  if (canvasH >= 1700) {
    h = 1080; // 9:16 -> 上下各 420 / 默认居中 Y=360 兼容对播视窗
    return { y: 360, h };
  } else if (canvasH >= 1300) {
    h = 960; // 4:5 -> 上下各约 195px 留白
  } else {
    h = Math.max(200, Math.min(canvasH - 120, evenFloor(canvasH * 0.72))); // 1:1 / 16:9 -> 776px，上下各约 152px 留白
  }
  const y = evenFloor(Math.max(0, Math.round((canvasH - h) / 2)));
  return { y, h };
}

/**
 * 切换画布比例时按原占比平滑缩放已开启的视窗参数，避免因为新画布更矮导致视窗意外关闭
 */
export function rescaleGridWindowForCanvas(
  curY: number | null | undefined,
  curH: number | null | undefined,
  oldH: number,
  newH: number
): { y: number; h: number } {
  const prev = resolveGridWindow(curY, curH, oldH);
  if (!prev || oldH <= 0) return defaultGridWindowForCanvas(1080, newH);
  const hRatio = prev.h / oldH;
  const yRatio = prev.y / oldH;
  const nextH = Math.max(200, Math.min(newH - 40, evenFloor(newH * hRatio)));
  const maxY = Math.max(0, newH - nextH);
  const nextY = evenFloor(Math.max(0, Math.min(maxY, Math.round(newH * yRatio))));
  return { y: nextY, h: nextH };
}

/**
 * 将基础布局模式（单屏/双屏/三屏/对播/小窗）无损转换为等价的自由多格切割树，
 * 用于在任意模式下开启「视窗与留白」并保证预览与 FFmpeg 导出 100% 一致
 */
export function buildGridTreeForLayout(
  layout: TabLayout,
  opts?: {
    splitY?: number | null;
    longPosition?: 'top' | 'bottom' | null;
    duetSplitX?: number | null;
    duetSwapVideos?: boolean | null;
    pipSwapVideos?: boolean | null;
  }
): GridNode {
  const splitY = Math.max(0.15, Math.min(0.85, opts?.splitY ?? 0.5));
  const isLongTop = opts?.longPosition !== 'bottom';

  if (layout === 'single') {
    return { type: 'leaf', id: 'cell-main', role: 'long' };
  }
  if (layout === 'split3') {
    const subV: GridNode = {
      type: 'split',
      id: 'split3-sub-v',
      dir: 'v',
      ratio: 0.5,
      first: { type: 'leaf', id: 'cell-left', role: 'short1' },
      second: { type: 'leaf', id: 'cell-right', role: 'short2' },
    };
    const mainLeaf: GridNode = { type: 'leaf', id: 'cell-main', role: 'long' };
    return {
      type: 'split',
      id: 'split3-root-h',
      dir: 'h',
      ratio: splitY,
      first: isLongTop ? mainLeaf : subV,
      second: isLongTop ? subV : mainLeaf,
    };
  }
  if (layout === 'duet') {
    const swap = Boolean(opts?.duetSwapVideos);
    return {
      type: 'split',
      id: 'duet-root-v',
      dir: 'v',
      ratio: Math.max(0.15, Math.min(0.85, opts?.duetSplitX ?? 0.5)),
      first: { type: 'leaf', id: 'cell-left', role: swap ? 'short1' : 'long' },
      second: { type: 'leaf', id: 'cell-right', role: swap ? 'long' : 'short1' },
    };
  }
  if (layout === 'pip') {
    const swap = Boolean(opts?.pipSwapVideos);
    return {
      type: 'split',
      id: 'pip-root-h',
      dir: 'h',
      ratio: 0.5,
      first: { type: 'leaf', id: 'cell-main', role: swap ? 'short1' : 'long' },
      second: { type: 'leaf', id: 'cell-sub', role: swap ? 'long' : 'short1' },
    };
  }
  return {
    type: 'split',
    id: 'split2-root-h',
    dir: 'h',
    ratio: splitY,
    first: { type: 'leaf', id: 'cell-top', role: isLongTop ? 'long' : 'short1' },
    second: { type: 'leaf', id: 'cell-bottom', role: isLongTop ? 'short1' : 'long' },
  };
}

/**
 * 按多格预设生成 Row 更新补丁（同步多格树、gridPresetId、绑定画布比例及视窗留白参数）
 */
export function buildRowPatchFromGridPreset(
  preset: GridPreset,
  opts?: {
    applyBoundRatio?: boolean;
    fallbackRatio?: CanvasRatio;
  }
): Partial<Row> {
  const applyBoundRatio = opts?.applyBoundRatio !== false;
  const targetRatio: CanvasRatio =
    (applyBoundRatio && preset.canvasRatio) || opts?.fallbackRatio || '9:16';
  const { height: targetH } = getCanvasDimensions(targetRatio);

  const patch: Partial<Row> = {
    layout: 'grid',
    gridLayout: normalizeGridTree(preset.tree),
    gridPresetId: preset.id,
  };

  if (applyBoundRatio && preset.canvasRatio) {
    patch.canvasRatio = preset.canvasRatio;
    patch.canvasWidth = null;
    patch.canvasHeight = null;
  }

  if (preset.windowEnabled === true) {
    const resolved =
      resolveGridWindow(preset.windowY, preset.windowH, targetH) ||
      defaultGridWindowForCanvas(getCanvasDimensions(targetRatio).width, targetH);
    patch.gridWindowY = resolved.y;
    patch.gridWindowH = resolved.h;
    if (preset.bgSource === 'color') {
      patch.duetBgSource = 'color';
      patch.duetBgColor = preset.bgColor || '#000000';
    } else if (preset.bgSource === 'main') {
      patch.duetBgSource = 'main';
    }
  } else if (preset.windowEnabled === false) {
    patch.gridWindowY = null;
    patch.gridWindowH = null;
  }

  return patch;
}

function gridStructureKey(node: GridNode): string {
  if (node.type === 'leaf') return `L:${node.role}`;
  return `S:${node.dir}:${Math.round(node.ratio * 100)}(${gridStructureKey(node.first)},${gridStructureKey(node.second)})`;
}

/**
 * 精准识别某行对应的多格预设（优先匹配 gridPresetId，兼容原版与水平/垂直镜像翻转后的结构）
 */
export function matchGridPresetForRow(
  row: Pick<Row, 'gridPresetId' | 'gridLayout'> & { canvasRatio?: CanvasRatio | null },
  presets: GridPreset[],
  fallbackTree?: GridNode | null,
  effectiveCanvasRatio?: CanvasRatio | null
): GridPreset | null {
  const tree = row.gridLayout || fallbackTree;
  if (!tree || presets.length === 0) return null;
  const normTree = normalizeGridTree(tree);
  const treeKey = gridStructureKey(normTree);
  const targetRatio = effectiveCanvasRatio ?? row.canvasRatio ?? null;

  const ratioCompatible = (p: GridPreset) =>
    !targetRatio || !p.canvasRatio || p.canvasRatio === targetRatio;

  const matchesPreset = (p: GridPreset) => {
    if (!ratioCompatible(p)) return false;
    const pNorm = normalizeGridTree(p.tree);
    if (gridStructureKey(pNorm) === treeKey) return true;
    if (gridStructureKey(flipGridTreeH(pNorm)) === treeKey) return true;
    return false;
  };

  if (row.gridPresetId) {
    const byId = presets.find((p) => p.id === row.gridPresetId);
    if (byId && matchesPreset(byId)) {
      return byId;
    }
  }

  return (
    presets.find((p) => ratioCompatible(p) && gridStructureKey(normalizeGridTree(p.tree)) === treeKey) ||
    presets.find(
      (p) => ratioCompatible(p) && gridStructureKey(flipGridTreeH(normalizeGridTree(p.tree))) === treeKey
    ) ||
    null
  );
}

/**
 * 为未匹配到已保存预设的多格树生成稳定结构指纹与直观中文简称（如「上1下3」「左1右3」「左1右2」）
 */
export function describeGridTreeStructure(tree: GridNode): { signature: string; label: string } {
  const norm = normalizeGridTree(tree);
  const signature = gridStructureKey(norm);

  const countLeaves = (n: GridNode): number =>
    n.type === 'leaf' ? 1 : countLeaves(n.first) + countLeaves(n.second);

  if (norm.type === 'leaf') {
    return { signature, label: '单格多格' };
  }
  const n1 = countLeaves(norm.first);
  const n2 = countLeaves(norm.second);
  const label = norm.dir === 'h' ? `上${n1}下${n2}` : `左${n1}右${n2}`;
  return { signature, label };
}

/**
 * 解析 BSP 网格树为平坦的格子数组 (cells) 与可拖拽切割线数组 (lines)
 */
export function resolveGridTree(
  root: GridNode | null | undefined,
  totalW = 1080,
  totalH = 1920
): { cells: ResolvedGridCell[]; lines: ResolvedSplitLine[] } {
  const tree = root ? normalizeGridTree(root) : DEFAULT_GRID_LAYOUT;
  const cells: ResolvedGridCell[] = [];
  const lines: ResolvedSplitLine[] = [];

  function walk(node: GridNode | null | undefined, bounds: Required<SlotSpec>) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'leaf') {
      cells.push({
        leafId: node.id,
        role: node.role,
        slot: {
          x: evenFloor(bounds.x),
          y: evenFloor(bounds.y),
          w: Math.max(2, evenFloor(bounds.w)),
          h: Math.max(2, evenFloor(bounds.h)),
        },
      });
      return;
    }

    const r = Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, node.ratio || 0.5));
    if (node.dir === 'h') {
      const firstH = Math.max(40, Math.min(bounds.h - 40, evenFloor(bounds.h * r)));
      const secondH = Math.max(40, bounds.h - firstH);
      lines.push({
        splitId: node.id,
        dir: 'h',
        ratio: r,
        bounds,
        lineX: bounds.x,
        lineY: bounds.y + firstH,
        lineW: bounds.w,
        lineH: 0,
      });
      walk(node.first, { x: bounds.x, y: bounds.y, w: bounds.w, h: firstH });
      walk(node.second, { x: bounds.x, y: bounds.y + firstH, w: bounds.w, h: secondH });
    } else {
      const firstW = Math.max(40, Math.min(bounds.w - 40, evenFloor(bounds.w * r)));
      const secondW = Math.max(40, bounds.w - firstW);
      lines.push({
        splitId: node.id,
        dir: 'v',
        ratio: r,
        bounds,
        lineX: bounds.x + firstW,
        lineY: bounds.y,
        lineW: 0,
        lineH: bounds.h,
      });
      walk(node.first, { x: bounds.x, y: bounds.y, w: firstW, h: bounds.h });
      walk(node.second, { x: bounds.x + firstW, y: bounds.y, w: secondW, h: bounds.h });
    }
  }

  walk(tree, { x: 0, y: 0, w: totalW, h: totalH });

  // 自动修复历史多格切割中的重复槽位：若总格数 <= 10 且存在重复的副视频角色，自动分配尚未使用的 short1~short9 独立轨道
  const allSubRoles: GridSlotRole[] = ALL_GRID_SUB_ROLES;
  const usedRoles = new Set<GridSlotRole>(cells.map((c) => c.role));
  const seenRoles = new Set<GridSlotRole>();
  for (const cell of cells) {
    if (cell.role !== 'long' && seenRoles.has(cell.role)) {
      const freeRole = allSubRoles.find((r) => !usedRoles.has(r));
      if (freeRole) {
        cell.role = freeRole;
        usedRoles.add(freeRole);
      }
    }
    seenRoles.add(cell.role);
  }

  return { cells, lines };
}

/** 获取网格树中的主横向分割线像素位置（供锚定分界线的标题卡片自动对齐） */
export function primaryHorizontalSplitPx(
  root: GridNode | null | undefined,
  totalH = 1920
): number {
  const tree = root ? normalizeGridTree(root) : DEFAULT_GRID_LAYOUT;
  if (tree.type === 'split' && tree.dir === 'h') {
    const r = Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, tree.ratio || 0.5));
    // 与 resolveGridTree 的首段高度公式保持 0 像素误差
    return Math.max(40, Math.min(totalH - 40, evenFloor(totalH * r)));
  }
  const { cells, lines } = resolveGridTree(tree, 1080, totalH);
  const longCell = cells.find((c) => c.role === 'long');
  if (longCell) {
    const longBorderLine = lines.find(
      (l) =>
        l.dir === 'h' &&
        l.lineX < longCell.slot.x + longCell.slot.w &&
        l.lineX + l.lineW > longCell.slot.x &&
        (Math.abs(l.lineY - (longCell.slot.y + longCell.slot.h)) <= 4 ||
          Math.abs(l.lineY - longCell.slot.y) <= 4)
    );
    if (longBorderLine) {
      return Math.round(longBorderLine.lineY);
    }
  }
  const firstHLine = lines.find((l) => l.dir === 'h');
  return firstHLine ? evenCeil(firstHLine.lineY) : evenCeil(totalH * 0.65);
}

/** 统计网格树中已使用的槽位角色 */
function collectRoles(node: GridNode, out: GridSlotRole[] = []): GridSlotRole[] {
  const safeRoot = normalizeGridTree(node);
  function walk(n: GridNode) {
    if (n.type === 'leaf') {
      out.push(n.role);
    } else {
      walk(n.first);
      walk(n.second);
    }
  }
  walk(safeRoot);
  return out;
}

/** 在指定叶子格上「横切一刀 (dir='h')」或「竖切一刀 (dir='v')」 */
export function splitGridLeaf(
  root: GridNode,
  leafId: string,
  dir: 'h' | 'v',
  ratio = 0.5
): GridNode {
  const safeRoot = normalizeGridTree(root);
  const used = collectRoles(safeRoot);
  const candidates: GridSlotRole[] = ALL_GRID_SUB_ROLES;
  const nextRole =
    candidates.find((c) => !used.includes(c)) ||
    candidates[(used.filter((r) => r !== 'long').length) % candidates.length] ||
    'short1';

  const uid = Math.random().toString(36).slice(2, 8);

  function recurse(node: GridNode): GridNode {
    if (node.type === 'leaf') {
      if (node.id !== leafId) return node;
      return {
        id: `sp-${uid}`,
        type: 'split',
        dir,
        ratio,
        first: { ...node },
        second: {
          id: `leaf-${uid}`,
          type: 'leaf',
          role: nextRole,
        },
      };
    }
    return {
      ...node,
      first: recurse(node.first),
      second: recurse(node.second),
    };
  }

  return recurse(safeRoot);
}

/** 删除/合并指定叶子格（将其父分割节点替换为兄弟节点），并重新归整剩余副视频角色编号 */
export function removeGridLeaf(root: GridNode, leafId: string): GridNode {
  const safeRoot = normalizeGridTree(root);
  if (safeRoot.type === 'leaf') return safeRoot;

  function recurse(node: GridNode): GridNode | null {
    if (node.type === 'leaf') {
      return node.id === leafId ? null : node;
    }
    const left = recurse(node.first);
    const right = recurse(node.second);
    if (!left && !right) return null;
    if (!left) return right;
    if (!right) return left;
    return { ...node, first: left, second: right };
  }

  const res = recurse(safeRoot) || safeRoot;
  let normalized = res;
  if (!nodeHasRole(normalized, 'long')) {
    function fixLong(n: GridNode): GridNode {
      if (n.type === 'leaf') return { ...n, role: 'long' };
      return { ...n, first: fixLong(n.first) };
    }
    normalized = fixLong(normalized);
  }
  return normalizeSubVideoRoles(normalized);
}

function nodeHasRole(node: GridNode, targetRole: GridSlotRole): boolean {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'leaf') return node.role === targetRole;
  return nodeHasRole(node.first, targetRole) || nodeHasRole(node.second, targetRole);
}

/** 删除指定分割线（将该分割节点合并，保留包含主视频或主要一侧的分支），并重新归整剩余副视频角色编号 */
export function removeGridSplit(root: GridNode, splitId: string): GridNode {
  const safeRoot = normalizeGridTree(root);
  if (safeRoot.type === 'leaf') return safeRoot;

  function recurse(node: GridNode): GridNode {
    if (node.type === 'leaf') return node;
    if (node.id === splitId) {
      if (nodeHasRole(node.second, 'long') && !nodeHasRole(node.first, 'long')) {
        return node.second;
      }
      return node.first;
    }
    return {
      ...node,
      first: recurse(node.first),
      second: recurse(node.second),
    };
  }

  const result = recurse(safeRoot);
  let normalized = result;
  if (!nodeHasRole(normalized, 'long')) {
    function fixLong(n: GridNode): GridNode {
      if (n.type === 'leaf') return { ...n, role: 'long' };
      return { ...n, first: fixLong(n.first) };
    }
    normalized = fixLong(normalized);
  }
  return normalizeSubVideoRoles(normalized);
}

/** 拖动切割线：更新指定分割节点的比例 ratio */
/** 按从上到下、从左到右的阅读顺序重新归整副视频槽位编号 (short1..short9) */
export function normalizeSubVideoRoles(root: GridNode): GridNode {
  const safeRoot = normalizeGridTree(root);
  const candidates: GridSlotRole[] = ALL_GRID_SUB_ROLES;
  let subIdx = 0;
  function walk(node: GridNode): GridNode {
    if (node.type === 'leaf') {
      if (node.role === 'long') return { ...node };
      const role = candidates[subIdx % candidates.length] || 'short1';
      subIdx += 1;
      return { ...node, id: node.id || `leaf-s${subIdx}`, role };
    }
    return {
      ...node,
      first: walk(node.first),
      second: walk(node.second),
    };
  }
  return walk(safeRoot);
}

/** 水平镜像翻转多格树（左右对调，如：右上主讲 ↔ 左上主讲、右下主讲 ↔ 左下主讲） */
export function flipGridTreeH(root: GridNode): GridNode {
  const safeRoot = normalizeGridTree(root);
  function recurse(node: GridNode): GridNode {
    if (node.type === 'leaf') return { ...node };
    if (node.dir === 'v') {
      const flippedRatio = Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, Math.round((1 - (node.ratio || 0.5)) * 1000) / 1000));
      return {
        ...node,
        ratio: flippedRatio,
        first: recurse(node.second),
        second: recurse(node.first),
      };
    }
    return {
      ...node,
      first: recurse(node.first),
      second: recurse(node.second),
    };
  }
  return normalizeSubVideoRoles(recurse(safeRoot));
}

/** 垂直翻转多格树（上下对调，如：右上主讲 ↔ 右下主讲、左上主讲 ↔ 左下主讲） */
export function flipGridTreeV(root: GridNode): GridNode {
  const safeRoot = normalizeGridTree(root);
  function recurse(node: GridNode): GridNode {
    if (node.type === 'leaf') return { ...node };
    if (node.dir === 'h') {
      const flippedRatio = Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, Math.round((1 - (node.ratio || 0.5)) * 1000) / 1000));
      return {
        ...node,
        ratio: flippedRatio,
        first: recurse(node.second),
        second: recurse(node.first),
      };
    }
    return {
      ...node,
      first: recurse(node.first),
      second: recurse(node.second),
    };
  }
  return normalizeSubVideoRoles(recurse(safeRoot));
}

/** 互换指定分割线两侧的子节点（保持分割线比例不变，并保留各自绑定的视频槽位以实现直观位置对调） */
export function swapGridSplitChildren(root: GridNode, splitId: string): GridNode {
  const safeRoot = normalizeGridTree(root);
  function recurse(node: GridNode): GridNode {
    if (node.type === 'leaf') return { ...node };
    if (node.id === splitId) {
      return {
        ...node,
        first: node.second,
        second: node.first,
      };
    }
    return {
      ...node,
      first: recurse(node.first),
      second: recurse(node.second),
    };
  }
  return recurse(safeRoot);
}

export function updateGridSplitRatio(
  root: GridNode,
  splitId: string,
  ratio: number
): GridNode {
  const safeRoot = normalizeGridTree(root);
  const clamped = Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, Math.round(ratio * 1000) / 1000));
  function recurse(node: GridNode): GridNode {
    if (node.type === 'leaf') return node;
    if (node.id === splitId) {
      return { ...node, ratio: clamped };
    }
    return {
      ...node,
      first: recurse(node.first),
      second: recurse(node.second),
    };
  }
  return recurse(safeRoot);
}

/** 更改指定格子的视频槽位角色（若设为 'long'，自动与原 'long' 格互换角色，确保始终有主视频） */
export function updateGridLeafRole(
  root: GridNode,
  leafId: string,
  newRole: GridSlotRole
): GridNode {
  const safeRoot = normalizeGridTree(root);
  let oldRoleOfTarget: GridSlotRole | null = null;
  function findTarget(n: GridNode) {
    if (n.type === 'leaf') {
      if (n.id === leafId) oldRoleOfTarget = n.role;
    } else {
      findTarget(n.first);
      findTarget(n.second);
    }
  }
  findTarget(safeRoot);

  function recurse(node: GridNode): GridNode {
    if (node.type === 'leaf') {
      if (node.id === leafId) {
        return { ...node, role: newRole };
      }
      if (newRole === 'long' && node.role === 'long' && oldRoleOfTarget) {
        return { ...node, role: oldRoleOfTarget };
      }
      return node;
    }
    return {
      ...node,
      first: recurse(node.first),
      second: recurse(node.second),
    };
  }
  return recurse(safeRoot);
}


/**
 * 根据画幅比例及自定义宽高解析最终画布像素尺寸 (偶数对齐)
 */
export function getCanvasDimensions(
  ratio?: CanvasRatio | null,
  customW?: number | null,
  customH?: number | null
): { width: number; height: number } {
  if (customW && customH && customW > 0 && customH > 0 && !ratio) {
    return {
      width: evenFloor(Math.max(240, Math.min(4096, customW))),
      height: evenFloor(Math.max(240, Math.min(4096, customH))),
    };
  }
  switch (ratio) {
    case '1:1':
      return { width: 1080, height: 1080 };
    case '4:5':
      return { width: 1080, height: 1350 };
    case '16:9':
      return { width: 1920, height: 1080 };
    case '9:16':
    default:
      if (customW && customH && customW > 0 && customH > 0 && (customW !== 1080 || customH !== 1920)) {
        return {
          width: evenFloor(Math.max(240, Math.min(4096, customW))),
          height: evenFloor(Math.max(240, Math.min(4096, customH))),
        };
      }
      return { width: 1080, height: 1920 };
  }
}

/**
 * 计算槽位的高度与位置（支持 9:16、1:1 等任意画布比例与左右对播/三屏/多格/画中画）
 */
export function slotsFor(
  splitY: number,
  longPos: 'top' | 'bottom',
  totalH = 1920,
  layout: TabLayout = 'split2',
  duetOpts?: {
    windowY?: number | null;
    windowH?: number | null;
    splitX?: number | null;
    duetSwapVideos?: boolean | null;
    pipX?: number | null;
    pipY?: number | null;
    pipW?: number | null;
    pipH?: number | null;
    pipSwapVideos?: boolean | null;
    gridLayout?: GridNode | null;
    gridWindowY?: number | null;
    gridWindowH?: number | null;
    splitFeather?: number | null;
  },
  totalW = 1080
): {
  long: SlotSpec;
  short: SlotSpec;
  shortRight?: SlotSpec;
  duetBg?: SlotSpec;
  gridCells?: ResolvedGridCell[];
  gridSplitLines?: ResolvedSplitLine[];
} {
  if (layout === 'single') {
    // 极简单屏/纯享模式 (不分屏)：主视频全幅铺满整张画布 (9:16、1:1、4:5、16:9等)，无副视频
    return {
      long: { x: 0, y: 0, w: totalW, h: totalH },
      short: { x: 0, y: 0, w: 0, h: 0 },
    };
  }

  if (layout === 'grid') {
    const win = resolveGridWindow(duetOpts?.gridWindowY, duetOpts?.gridWindowH, totalH);
    const { cells, lines } = resolveGridTree(duetOpts?.gridLayout, totalW, win ? win.h : totalH);
    if (win) {
      // 视窗模式：整棵切割树只铺在 [win.y, win.y + win.h] 这段区域，格子与切割线整体下移
      for (const c of cells) c.slot = { ...c.slot, y: c.slot.y + win.y };
      for (const l of lines) {
        l.lineY += win.y;
        l.bounds = { ...l.bounds, y: l.bounds.y + win.y };
      }
    }
    const longCell = cells.find((c) => c.role === 'long') || cells[0];
    const short1Cell =
      cells.find((c) => c.role === 'short1' && c.leafId !== longCell?.leafId) ||
      cells.find((c) => c.leafId !== longCell?.leafId) ||
      longCell;
    const short2Cell = cells.find(
      (c) => c.role === 'short2' && c.leafId !== longCell?.leafId && c.leafId !== short1Cell?.leafId
    );
    return {
      long: longCell ? longCell.slot : { x: 0, y: 0, w: totalW, h: evenCeil(totalH * 0.65) },
      short: short1Cell ? short1Cell.slot : { x: 0, y: evenCeil(totalH * 0.65), w: totalW, h: totalH - evenCeil(totalH * 0.65) },
      shortRight: short2Cell ? short2Cell.slot : undefined,
      gridCells: cells,
      gridSplitLines: lines,
    };
  }

  if (layout === 'pip') {
    // 悬浮小窗画中画合拍模式：1个全屏底视频 + 1个自由位置/尺寸悬浮小窗
    const pipW = Math.max(120, Math.min(totalW - 20, evenFloor(duetOpts?.pipW ?? 440)));
    const pipH = Math.max(120, Math.min(totalH - 20, evenFloor(duetOpts?.pipH ?? 780)));
    const pipX = Math.max(0, Math.min(totalW - pipW, Math.round(duetOpts?.pipX ?? (totalW - pipW - 36))));
    const pipY = Math.max(0, Math.min(totalH - pipH, Math.round(duetOpts?.pipY ?? (totalH - pipH - 60))));
    const fullSlot: SlotSpec = { x: 0, y: 0, w: totalW, h: totalH };
    const pipSlot: SlotSpec = { x: pipX, y: pipY, w: pipW, h: pipH };
    return duetOpts?.pipSwapVideos
      ? { long: pipSlot, short: fullSlot }
      : { long: fullSlot, short: pipSlot };
  }

  if (layout === 'duet') {
    // 左右对播/合拍模式：全幅并排双立屏 (1:1 正方形模式下锁定全幅铺满 1080×1080，杜绝上下黑边与漂移；9:16 支持居中或自定义纵向 Y 与高度)
    const isSquare = totalH === totalW;
    const windowH = isSquare ? totalH : Math.max(120, Math.min(totalH, evenFloor(duetOpts?.windowH ?? 1080)));
    const windowY = isSquare ? 0 : Math.max(0, Math.min(Math.max(0, totalH - windowH), Math.round(duetOpts?.windowY ?? 360)));
    const splitRatio = Math.max(0.1, Math.min(0.9, duetOpts?.splitX ?? 0.5));
    const leftW = evenFloor(totalW * splitRatio);
    const rightW = totalW - leftW;
    const leftSlot: SlotSpec = { x: 0, y: windowY, w: leftW, h: windowH };
    const rightSlot: SlotSpec = { x: leftW, y: windowY, w: rightW, h: windowH };
    const bgSlot: SlotSpec = { x: 0, y: 0, w: totalW, h: totalH };
    return duetOpts?.duetSwapVideos
      ? {
          long: rightSlot,
          short: leftSlot,
          duetBg: bgSlot,
        }
      : {
          long: leftSlot, // 左侧视频
          short: rightSlot, // 右侧视频
          duetBg: bgSlot,
        };
  }

  const feather = Math.max(0, Math.min(300, evenFloor(duetOpts?.splitFeather ?? 0)));
  const halfFeather = evenFloor(feather / 2);

  const topH = splitPxFor(splitY, totalH);
  const bottomH = totalH - topH;

  if (layout === 'split3') {
    // T型三分屏：支持主视频居上(上1下2) 或 主视频居下(上2下1)
    const isTop = longPos !== 'bottom';
    const longY = isTop ? 0 : Math.max(0, topH - halfFeather);
    const longH = Math.min(totalH - longY, (isTop ? topH : bottomH) + halfFeather);
    const shortY = isTop ? Math.max(0, topH - halfFeather) : 0;
    const shortH = Math.min(totalH - shortY, (isTop ? bottomH : topH) + halfFeather);
    const leftHalf = evenFloor(totalW / 2);
    const rightHalf = totalW - leftHalf;
    const longSlot: SlotSpec = { x: 0, y: longY, w: totalW, h: longH };
    const shortLeftSlot: SlotSpec = { x: 0, y: shortY, w: leftHalf, h: shortH };
    const shortRightSlot: SlotSpec = { x: leftHalf, y: shortY, w: rightHalf, h: shortH };
    return {
      long: longSlot,
      short: shortLeftSlot,
      shortRight: shortRightSlot,
    };
  }

  // 经典双分屏 (当开启羽化时，上下槽位各往中缝延伸 halfFeather 像素形成重叠融合区)
  const top: SlotSpec = { x: 0, y: 0, w: totalW, h: Math.min(totalH, topH + halfFeather) };
  const bottom: SlotSpec = { x: 0, y: Math.max(0, topH - halfFeather), w: totalW, h: Math.min(totalH - Math.max(0, topH - halfFeather), bottomH + halfFeather) };

  return longPos === 'top'
    ? { long: top, short: bottom }
    : { long: bottom, short: top };
}

export type SplitAnchorBias = 'above' | 'center' | 'below';

/** 计算中缝偏向对齐的纵向偏移（px）：'above' 偏上贴缝, 'center' 居中跨缝, 'below' 偏下贴缝 */
export function computeSplitAnchorOffset(
  bias: SplitAnchorBias,
  layerH: number,
  nudge = 0
): number {
  if (bias === 'above') return -Math.round(layerH / 2 + 12) + nudge;
  if (bias === 'below') return Math.round(layerH / 2 + 12) + nudge;
  return nudge;
}

/** 根据当前偏移值反推偏向分类 */
export function detectSplitAnchorBias(offset: number): SplitAnchorBias {
  if (offset <= -20) return 'above';
  if (offset >= 20) return 'below';
  return 'center';
}

/**
 * 构造点击「偏上 / 居中 / 偏下」对齐分界线的统一补丁：
 * - 优先使用高自适应/全自适应文字卡的实时渲染高度 measuredVisualH，消除过期设计框高度导致的贴缝偏差；
 * - 同步设置文字卡的生长方向 growFrom（偏上=bottom 向上长、偏下=top 向下长、居中=center），
 *   确保同批次 1/2/3 行不同长度标题都牢牢钉在分界线同侧，绝不「漏」过分界线。
 */
export function buildSplitBiasPatch(
  layer: {
    type?: string;
    h?: number;
    sizing?: string;
    heightMode?: string;
  },
  bias: SplitAnchorBias,
  measuredVisualH?: number | null
): Record<string, any> {
  const isAutoText =
    layer.type === 'textCard' &&
    layer.sizing !== 'fixed' &&
    !(layer.sizing === undefined && layer.heightMode === 'fixed');
  const effH =
    isAutoText && typeof measuredVisualH === 'number' && Number.isFinite(measuredVisualH) && measuredVisualH > 0
      ? Math.max(20, Math.round(measuredVisualH))
      : Math.max(0, Math.round(layer.h || 0));
  const patch: Record<string, any> = {
    anchor: 'split',
    anchorBias: bias,
    anchorOffsetY: computeSplitAnchorOffset(bias, effH, 0),
  };
  if (isAutoText) {
    if (effH > 0) patch.h = effH;
    patch.growFrom = bias === 'above' ? 'bottom' : bias === 'below' ? 'top' : 'center';
  }
  return patch;
}

/** 图层的有效锚点（缺省：title 文字卡与 WA 邀约卡默认跟随分界线） */
export function layerAnchor(layer: {
  anchor?: 'canvas' | 'split';
  type?: string;
  slot?: string;
}): 'canvas' | 'split' {
  if (layer.anchor) return layer.anchor;
  if (layer.type === 'waCard') return 'split';
  return layer.type === 'textCard' && layer.slot === 'title' ? 'split' : 'canvas';
}

/**
 * 解析图层在本行分界线下的实际 y。
 * split 锚点：中心 = 分界线 + 偏移；偏移缺省 = 设计位置中心 − 默认分界线，
 * 这样分界线保持默认时位置完全不变。
 */
export function resolveLayerY(
  layer: {
    y: number;
    h: number;
    anchor?: 'canvas' | 'split';
    anchorOffsetY?: number;
    anchorBias?: 'above' | 'center' | 'below';
    type?: string;
    slot?: string;
  },
  rowSplitPx: number,
  defaultSplitPx: number,
  totalH = 1920
): number {
  if (layerAnchor(layer) !== 'split') return Math.max(0, Math.min(totalH - layer.h, layer.y));
  let offset = layer.anchorOffsetY;
  if (offset === undefined) {
    if (layer.anchorBias === 'above') {
      offset = -Math.round(layer.h / 2 + 12);
    } else if (layer.anchorBias === 'below') {
      offset = Math.round(layer.h / 2 + 12);
    } else if (layer.anchorBias === 'center') {
      offset = 0;
    } else {
      offset = layer.y + layer.h / 2 - defaultSplitPx;
    }
  }
  const y = Math.round(rowSplitPx + offset - layer.h / 2);
  return Math.max(0, Math.min(totalH - layer.h, y));
}

/**
 * 给定原视频中人脸或焦点的坐标点 srcY，反算能让其落在窗口 targetRatio 处的 focusY 设定值
 * @param targetRatio 目标在窗口高度的比例，默认 0.38（上方约三分之一强，留出头顶空间）
 */
export function focusYForPoint(
  srcY: number,
  src: { w: number; h: number },
  slot: { w: number; h: number },
  zoom = 1,
  targetRatio = 0.38
): number {
  if (src.h <= 0 || slot.h <= 0) return 50;
  const z = Math.max(1, zoom || 1);
  const scale = Math.max(slot.w / src.w, slot.h / src.h) * z;
  const scaledH = evenCeil(src.h * scale);
  const maxCropY = scaledH - slot.h;

  if (maxCropY <= 0) return 50; // 没有可裁剪空间

  const scaledY = srcY * scale;
  const targetCropY = scaledY - slot.h * targetRatio;

  const clampedCropY = Math.max(0, Math.min(maxCropY, targetCropY));
  const focusY = (clampedCropY / maxCropY) * 100;

  return Math.round(focusY * 10) / 10;
}

/**
 * 给定原视频横向坐标 srcX，反算 focusX，默认水平居中 (targetRatio = 0.5)
 */
export function focusXForPoint(
  srcX: number,
  src: { w: number; h: number },
  slot: { w: number; h: number },
  zoom = 1,
  targetRatio = 0.5
): number {
  if (src.w <= 0 || slot.w <= 0) return 50;
  const z = Math.max(1, zoom || 1);
  const scale = Math.max(slot.w / src.w, slot.h / src.h) * z;
  const scaledW = evenCeil(src.w * scale);
  const maxCropX = scaledW - slot.w;

  if (maxCropX <= 0) return 50;

  const scaledX = srcX * scale;
  const targetCropX = scaledX - slot.w * targetRatio;

  const clampedCropX = Math.max(0, Math.min(maxCropX, targetCropX));
  const focusX = (clampedCropX / maxCropX) * 100;

  return Math.round(focusX * 10) / 10;
}

/**
 * 当指定副视频角色 (short1..short5) 对应格子被删除时，将其后的副视频槽位及参数
 * 顺次向上补充 (例如删除 short1 时：shortLoop <- shortLoopRight <- shortLoop3 ...)，
 * 末尾槽位重置为空，并自动清除已被删除副视频的多片段拼接。
 */
export function shiftUpSubVideosAfterDeletion(
  row: Row,
  deletedRole: GridSlotRole,
  defaults?: Partial<ProjectDefaults>
): Partial<Row> {
  if (deletedRole === 'long') return {};

  const roleIndexMap: Record<string, number> = {
    short1: 0,
    short2: 1,
    short3: 2,
    short4: 3,
    short5: 4,
    short6: 5,
    short7: 6,
    short8: 7,
    short9: 8,
  };
  const deletedIdx = roleIndexMap[deletedRole];
  if (deletedIdx === undefined) return {};

  const defaultFraming: Framing = defaults?.shortFraming || { focusX: 0.5, focusY: 0.5, zoom: 1 };

  interface SlotData {
    path: string;
    start: number | null;
    end: number | null;
    framing: Framing;
    volume: number | null;
  }

  const readNth = (n: number): SlotData => {
    if (n === 1) return { path: row.shortLoop || '', start: row.shortLoopStart ?? null, end: row.shortLoopEnd ?? null, framing: row.shortFraming || defaultFraming, volume: row.shortVolume ?? null };
    if (n === 2) return { path: row.shortLoopRight || '', start: row.shortLoopRightStart ?? null, end: row.shortLoopRightEnd ?? null, framing: row.shortRightFraming || row.shortFraming || defaultFraming, volume: row.shortRightVolume ?? null };
    const r = row as any;
    return {
      path: r[`shortLoop${n}`] || '',
      start: r[`shortLoop${n}Start`] ?? null,
      end: r[`shortLoop${n}End`] ?? null,
      framing: r[`short${n}Framing`] || row.shortFraming || defaultFraming,
      volume: r[`short${n}Volume`] ?? null,
    };
  };

  const currentSlots: SlotData[] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(readNth);

  const newSlots: SlotData[] = [
    ...currentSlots.slice(0, deletedIdx),
    ...currentSlots.slice(deletedIdx + 1),
    {
      path: '',
      start: null,
      end: null,
      framing: defaultFraming,
      volume: null,
    },
  ];

  const short1Deleted = deletedIdx === 0;
  const out: Record<string, any> = {
    shortLoop: newSlots[0].path,
    shortLoopStart: newSlots[0].start,
    shortLoopEnd: newSlots[0].end,
    shortFraming: newSlots[0].framing,
    shortVolume: newSlots[0].volume,
    ...(short1Deleted ? { shortExtraClips: null, shortLoopPlayDuration: null } : {}),

    shortLoopRight: newSlots[1].path,
    shortLoopRightStart: newSlots[1].start,
    shortLoopRightEnd: newSlots[1].end,
    shortRightFraming: newSlots[1].framing,
    shortRightVolume: newSlots[1].volume,
  };
  for (let n = 3; n <= 9; n++) {
    const s = newSlots[n - 1];
    out[`shortLoop${n}`] = s.path;
    out[`shortLoop${n}Start`] = s.start;
    out[`shortLoop${n}End`] = s.end;
    out[`short${n}Framing`] = s.framing;
    out[`short${n}Volume`] = s.volume;
  }
  return out;
}

/**
 * 当多格分屏 (grid) 树结构发生删格或合并时，将剩余子视频素材及其参数 (缩放对齐、音量、截取区间)
 * 紧凑上移补充到前面的槽位 (shortLoop -> shortLoopRight -> shortLoop3 -> ...)，
 * 避免删除副视频 1 后副视频 2 滞留在原地或导致槽位断层。
 * 若删减后仅剩 1主1副 且为上下横向分割，自动同步 splitY 为当前分割比，确保切换经典双屏无缝对齐。
 */
export function compactSubVideoSlotsAfterTreeChange(
  row: Row,
  treeBefore: GridNode,
  treeAfter: GridNode,
  defaults?: Partial<ProjectDefaults>
): Partial<Row> {
  const safeBefore = normalizeGridTree(treeBefore);
  const safeAfter = normalizeGridTree(treeAfter);

  function collectSubLeaves(node: GridNode): Array<{ id: string; role: GridSlotRole }> {
    const list: Array<{ id: string; role: GridSlotRole }> = [];
    function walk(n: GridNode) {
      if (n.type === 'leaf') {
        if (n.role !== 'long') {
          list.push({ id: n.id, role: n.role });
        }
        return;
      }
      walk(n.first);
      walk(n.second);
    }
    walk(node);
    return list;
  }

  const beforeLeaves = collectSubLeaves(safeBefore);
  const afterLeaves = collectSubLeaves(safeAfter);

  const afterIds = new Set(afterLeaves.map((l) => l.id));
  const hasRemovedLeaf = beforeLeaves.some((l) => !afterIds.has(l.id));

  // 未发生任何副视频叶子格删除或合并，无需修改行素材槽位
  if (!hasRemovedLeaf) {
    return {};
  }

  const beforeMap = new Map<string, GridSlotRole>();
  for (const l of beforeLeaves) {
    beforeMap.set(l.id, l.role);
  }

  const defaultFraming: Framing = defaults?.shortFraming || { focusX: 0.5, focusY: 0.5, zoom: 1 };

  interface SlotData {
    path: string;
    start: number | null;
    end: number | null;
    framing: Framing;
    volume: number | null;
  }

  function getSlotData(role: GridSlotRole): SlotData {
    if (role === 'short1') {
      return {
        path: row.shortLoop || '',
        start: row.shortLoopStart ?? null,
        end: row.shortLoopEnd ?? null,
        framing: row.shortFraming || defaultFraming,
        volume: row.shortVolume ?? null,
      };
    }
    if (role === 'short2') {
      return {
        path: row.shortLoopRight || '',
        start: row.shortLoopRightStart ?? null,
        end: row.shortLoopRightEnd ?? null,
        framing: row.shortRightFraming || row.shortFraming || defaultFraming,
        volume: row.shortRightVolume ?? null,
      };
    }
    const m = /^short([3-9])$/.exec(role);
    if (m) {
      const n = m[1];
      const r = row as any;
      return {
        path: r[`shortLoop${n}`] || '',
        start: r[`shortLoop${n}Start`] ?? null,
        end: r[`shortLoop${n}End`] ?? null,
        framing: r[`short${n}Framing`] || row.shortFraming || defaultFraming,
        volume: r[`short${n}Volume`] ?? null,
      };
    }
    return {
      path: '',
      start: null,
      end: null,
      framing: defaultFraming,
      volume: null,
    };
  }

  const newSlots: SlotData[] = [];
  for (let i = 0; i < 9; i++) {
    if (i < afterLeaves.length) {
      const leaf = afterLeaves[i];
      const sourceRole = beforeMap.get(leaf.id) || beforeLeaves[i]?.role || leaf.role;
      newSlots.push(getSlotData(sourceRole));
    } else {
      newSlots.push({
        path: '',
        start: null,
        end: null,
        framing: defaultFraming,
        volume: null,
      });
    }
  }

  const short1BeforeLeaf = beforeLeaves.find((l) => l.role === 'short1');
  const short1Deleted = Boolean(short1BeforeLeaf && !afterIds.has(short1BeforeLeaf.id));

  let splitYPatch: { splitY?: number } = {};
  if (
    safeAfter.type === 'split' &&
    safeAfter.dir === 'h' &&
    safeAfter.first.type === 'leaf' &&
    safeAfter.second.type === 'leaf'
  ) {
    splitYPatch = { splitY: safeAfter.ratio };
  }

  const compactOut: Record<string, any> = {
    shortLoop: newSlots[0].path,
    shortLoopStart: newSlots[0].start,
    shortLoopEnd: newSlots[0].end,
    shortFraming: newSlots[0].framing,
    shortVolume: newSlots[0].volume,
    ...(short1Deleted ? { shortExtraClips: null, shortLoopPlayDuration: null } : {}),

    shortLoopRight: newSlots[1].path,
    shortLoopRightStart: newSlots[1].start,
    shortLoopRightEnd: newSlots[1].end,
    shortRightFraming: newSlots[1].framing,
    shortRightVolume: newSlots[1].volume,
    ...splitYPatch,
  };
  for (let n = 3; n <= 9; n++) {
    const s = newSlots[n - 1];
    compactOut[`shortLoop${n}`] = s.path;
    compactOut[`shortLoop${n}Start`] = s.start;
    compactOut[`shortLoop${n}End`] = s.end;
    compactOut[`short${n}Framing`] = s.framing;
    compactOut[`short${n}Volume`] = s.volume;
  }
  return compactOut;
}
