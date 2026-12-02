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
 * 第 1 款完全还原用户参考图：右上大图主讲 + 左上上下2个反应人物 + 底部左右2个反应人物 (1主+4副)
 */
export const BUILTIN_GRID_PRESETS: GridPreset[] = [
  {
    id: 'grid-5-pastor-right',
    name: '🔥 1主+4副 (右上主讲·爆款五分屏)',
    description: '右上 62%×65% 主讲视频，左侧上下 2 个反应人物，底部左右 2 个反应人物',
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
    id: 'grid-5-pastor-left',
    name: '🔥 1主+4副 (左上主讲·镜像五分屏)',
    description: '左上 62%×65% 主讲视频，右侧上下 2 个反应人物，底部左右 2 个反应人物',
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
        ratio: 0.62,
        first: { id: 'leaf-long', type: 'leaf', role: 'long' },
        second: {
          id: 'sp-tr',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
          second: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
        },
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
    id: 'grid-5-pastor-bottom-right',
    name: '🔥 1主+4副 (右下主讲·顶L五分屏)',
    description: '右下 62%×65% 主讲视频，顶部左右 2 个反应人物，左下上下 2 个反应人物',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.35,
      first: {
        id: 'sp-top',
        type: 'split',
        dir: 'v',
        ratio: 0.5,
        first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
        second: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
      },
      second: {
        id: 'sp-bot',
        type: 'split',
        dir: 'v',
        ratio: 0.38,
        first: {
          id: 'sp-bl',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
          second: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
        },
        second: { id: 'leaf-long', type: 'leaf', role: 'long' },
      },
    },
  },
  {
    id: 'grid-5-pastor-bottom-left',
    name: '🔥 1主+4副 (左下主讲·顶L五分屏)',
    description: '左下 62%×65% 主讲视频，顶部左右 2 个反应人物，右下上下 2 个反应人物',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.35,
      first: {
        id: 'sp-top',
        type: 'split',
        dir: 'v',
        ratio: 0.5,
        first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
        second: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
      },
      second: {
        id: 'sp-bot',
        type: 'split',
        dir: 'v',
        ratio: 0.62,
        first: { id: 'leaf-long', type: 'leaf', role: 'long' },
        second: {
          id: 'sp-br',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
          second: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
        },
      },
    },
  },
  {
    id: 'grid-5-left1-right4',
    name: '🔥 1主+4副 (左主讲+右四竖排)',
    description: '左侧 64% 全高主讲，右侧 36% 侧边栏纵向四等分反应人物',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'v',
      ratio: 0.64,
      first: { id: 'leaf-long', type: 'leaf', role: 'long' },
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
          first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
          second: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
        },
        second: {
          id: 'sp-r-bot',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
          second: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
        },
      },
    },
  },
  {
    id: 'grid-5-right1-left4',
    name: '🔥 1主+4副 (右主讲+左四竖排)',
    description: '右侧 64% 全高主讲，左侧 36% 侧边栏纵向四等分反应人物',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'v',
      ratio: 0.36,
      first: {
        id: 'sp-l-half',
        type: 'split',
        dir: 'h',
        ratio: 0.5,
        first: {
          id: 'sp-l-top',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
          second: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
        },
        second: {
          id: 'sp-l-bot',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
          second: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
        },
      },
      second: { id: 'leaf-long', type: 'leaf', role: 'long' },
    },
  },
  {
    id: 'grid-6-left2-right4',
    name: '🔥 1主+5副 (左上下2大+右四竖排·六分屏)',
    description: '左侧 64% 上下 2 大格 (主+副1)，右侧 36% 侧边栏纵向四等分 (副2~副5)，6 格全部独立可调',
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
    id: 'grid-6-right2-left4',
    name: '🔥 1主+5副 (右上下2大+左四竖排·六分屏)',
    description: '右侧 64% 上下 2 大格 (主+副1)，左侧 36% 侧边栏纵向四等分 (副2~副5)，6 格全部独立可调',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'v',
      ratio: 0.36,
      first: {
        id: 'sp-l-half',
        type: 'split',
        dir: 'h',
        ratio: 0.5,
        first: {
          id: 'sp-l-top',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
          second: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
        },
        second: {
          id: 'sp-l-bot',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s4', type: 'leaf', role: 'short4' },
          second: { id: 'leaf-s5', type: 'leaf', role: 'short5' },
        },
      },
      second: {
        id: 'sp-r-main',
        type: 'split',
        dir: 'h',
        ratio: 0.5,
        first: { id: 'leaf-long', type: 'leaf', role: 'long' },
        second: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
      },
    },
  },
  {
    id: 'grid-4-top1-bot3',
    name: '⚡ 1主+3副 (上主讲+下三并排)',
    description: '上方 60% 主讲视频，下方 40% 横向三等分反应人物',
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
    id: 'grid-4-bot1-top3',
    name: '⚡ 1主+3副 (下主讲+上三并排)',
    description: '下方 60% 主讲视频，上方 40% 横向三等分反应人物',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'h',
      ratio: 0.4,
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
      second: { id: 'leaf-long', type: 'leaf', role: 'long' },
    },
  },
  {
    id: 'grid-4-right1-left3',
    name: '⚡ 1主+3副 (右主讲+左三竖排)',
    description: '右侧 62% 全高主讲，左侧 38% 纵向三等分反应人物',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'v',
      ratio: 0.38,
      first: {
        id: 'sp-l1',
        type: 'split',
        dir: 'h',
        ratio: 0.333,
        first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
        second: {
          id: 'sp-l2',
          type: 'split',
          dir: 'h',
          ratio: 0.5,
          first: { id: 'leaf-s2', type: 'leaf', role: 'short2' },
          second: { id: 'leaf-s3', type: 'leaf', role: 'short3' },
        },
      },
      second: { id: 'leaf-long', type: 'leaf', role: 'long' },
    },
  },
  {
    id: 'grid-4-left1-right3',
    name: '⚡ 1主+3副 (左主讲+右三竖排)',
    description: '左侧 62% 全高主讲，右侧 38% 纵向三等分反应人物',
    isBuiltin: true,
    tree: {
      id: 'sp-root',
      type: 'split',
      dir: 'v',
      ratio: 0.62,
      first: { id: 'leaf-long', type: 'leaf', role: 'long' },
      second: {
        id: 'sp-r1',
        type: 'split',
        dir: 'h',
        ratio: 0.333,
        first: { id: 'leaf-s1', type: 'leaf', role: 'short1' },
        second: {
          id: 'sp-r2',
          type: 'split',
          dir: 'h',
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
    description: '经典 2×2 四宫格：左上主视频 + 其余 3 格副视频',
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
    description: '上中下三段横切：上方副视频1 + 中间主视频 + 下方副视频2',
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
];

export const DEFAULT_GRID_LAYOUT: GridNode = BUILTIN_GRID_PRESETS[0].tree;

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

  // 自动修复历史 6 格切割中的重复槽位：若总格数 <= 6 且存在重复的副视频角色，自动分配尚未使用的 short1~short5 独立轨道
  const allSubRoles: GridSlotRole[] = ['short1', 'short2', 'short3', 'short4', 'short5'];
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
    return Math.round(totalH * r);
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
  const candidates: GridSlotRole[] = ['short1', 'short2', 'short3', 'short4', 'short5'];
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
/** 按从上到下、从左到右的阅读顺序重新归整副视频槽位编号 (short1..short5) */
export function normalizeSubVideoRoles(root: GridNode): GridNode {
  const safeRoot = normalizeGridTree(root);
  const candidates: GridSlotRole[] = ['short1', 'short2', 'short3', 'short4', 'short5'];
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

  const currentSlots: SlotData[] = [
    {
      path: row.shortLoop || '',
      start: row.shortLoopStart ?? null,
      end: row.shortLoopEnd ?? null,
      framing: row.shortFraming || defaultFraming,
      volume: row.shortVolume ?? null,
    },
    {
      path: row.shortLoopRight || '',
      start: row.shortLoopRightStart ?? null,
      end: row.shortLoopRightEnd ?? null,
      framing: row.shortRightFraming || row.shortFraming || defaultFraming,
      volume: row.shortRightVolume ?? null,
    },
    {
      path: row.shortLoop3 || '',
      start: row.shortLoop3Start ?? null,
      end: row.shortLoop3End ?? null,
      framing: row.short3Framing || row.shortFraming || defaultFraming,
      volume: row.short3Volume ?? null,
    },
    {
      path: row.shortLoop4 || '',
      start: row.shortLoop4Start ?? null,
      end: row.shortLoop4End ?? null,
      framing: row.short4Framing || row.shortFraming || defaultFraming,
      volume: row.short4Volume ?? null,
    },
    {
      path: row.shortLoop5 || '',
      start: row.shortLoop5Start ?? null,
      end: row.shortLoop5End ?? null,
      framing: row.short5Framing || row.shortFraming || defaultFraming,
      volume: row.short5Volume ?? null,
    },
  ];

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

  return {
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

    shortLoop3: newSlots[2].path,
    shortLoop3Start: newSlots[2].start,
    shortLoop3End: newSlots[2].end,
    short3Framing: newSlots[2].framing,
    short3Volume: newSlots[2].volume,

    shortLoop4: newSlots[3].path,
    shortLoop4Start: newSlots[3].start,
    shortLoop4End: newSlots[3].end,
    short4Framing: newSlots[3].framing,
    short4Volume: newSlots[3].volume,

    shortLoop5: newSlots[4].path,
    shortLoop5Start: newSlots[4].start,
    shortLoop5End: newSlots[4].end,
    short5Framing: newSlots[4].framing,
    short5Volume: newSlots[4].volume,
  };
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
    if (role === 'short3') {
      return {
        path: row.shortLoop3 || '',
        start: row.shortLoop3Start ?? null,
        end: row.shortLoop3End ?? null,
        framing: row.short3Framing || row.shortFraming || defaultFraming,
        volume: row.short3Volume ?? null,
      };
    }
    if (role === 'short4') {
      return {
        path: row.shortLoop4 || '',
        start: row.shortLoop4Start ?? null,
        end: row.shortLoop4End ?? null,
        framing: row.short4Framing || row.shortFraming || defaultFraming,
        volume: row.short4Volume ?? null,
      };
    }
    if (role === 'short5') {
      return {
        path: row.shortLoop5 || '',
        start: row.shortLoop5Start ?? null,
        end: row.shortLoop5End ?? null,
        framing: row.short5Framing || row.shortFraming || defaultFraming,
        volume: row.short5Volume ?? null,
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
  for (let i = 0; i < 5; i++) {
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

  return {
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

    shortLoop3: newSlots[2].path,
    shortLoop3Start: newSlots[2].start,
    shortLoop3End: newSlots[2].end,
    short3Framing: newSlots[2].framing,
    short3Volume: newSlots[2].volume,

    shortLoop4: newSlots[3].path,
    shortLoop4Start: newSlots[3].start,
    shortLoop4End: newSlots[3].end,
    short4Framing: newSlots[3].framing,
    short4Volume: newSlots[3].volume,

    shortLoop5: newSlots[4].path,
    shortLoop5Start: newSlots[4].start,
    shortLoop5End: newSlots[4].end,
    short5Framing: newSlots[4].framing,
    short5Volume: newSlots[4].volume,

    ...splitYPatch,
  };
}
