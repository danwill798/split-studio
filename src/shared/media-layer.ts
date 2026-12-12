import type { Layer } from './types.js';

/**
 * 判断媒体路径是否为视频文件（支持常见封装格式）
 */
export function isVideoMediaPath(src?: string | null): boolean {
  if (!src) return false;
  const clean = src.split('?')[0].trim();
  return /\.(mp4|webm|mov|mkv|m4v|avi)$/i.test(clean);
}

/**
 * 判断媒体路径是否为 GIF / APNG 动图（在 FFmpeg 中使用 -ignore_loop 0 循环播放）
 */
export function isGifMediaPath(src?: string | null): boolean {
  if (!src) return false;
  const clean = src.split('?')[0].trim();
  return /\.(gif|apng)$/i.test(clean);
}

/**
 * 判断媒体路径是否为静态图片
 */
export function isStaticImageMediaPath(src?: string | null): boolean {
  if (!src) return false;
  const clean = src.split('?')[0].trim();
  return /\.(png|jpe?g|webp|bmp|svg)$/i.test(clean);
}

/**
 * 图层遮挡层级（Painter's Algorithm 规范）：
 * - 底层基准 (z = 8)：分屏主副视频画面 (1号主视频 + 2..N号副视频)
 * - 覆层数组 `layers[0 .. N-1]`：
 *   - `layers[0]` 为最靠近分屏视频的下层覆层 (z = 20)
 *   - `layers[N-1]` 为画面最前方的顶层覆层 (z = 20 + N - 1)，遮挡下方所有图层
 * - 重要原则：选中状态 (`isSelected`) 绝不改变图层内容本身的 zIndex，避免选中时临时跳到最前、取消选中或导出时又掉回后面的视觉欺骗 Bug。
 */
export function getLayerContentZIndex(layerIndexInArray: number): number {
  return 20 + Math.max(0, layerIndexInArray);
}

/**
 * 将底层->顶层存储的 `layers` 数组转换为 UI 面板从上到下（顶层在最上、底层在最下）的展示视图项
 */
export interface DisplayLayerItem<T extends Layer = Layer> {
  layer: T;
  /** 在原 `layers` 数组中的真实下标 (0 = 最下层覆层, length - 1 = 最顶层覆层) */
  arrayIndex: number;
  /** 在 UI 列表中从上往下的展示序号 (0 = 列表第一行即最顶层) */
  displayIndex: number;
  /** 是否为最顶层覆层（不可再上移） */
  isTopmost: boolean;
  /** 是否为最下层覆层（不可再下移，紧贴分屏底片之上） */
  isBottommost: boolean;
  /** 直观层级说明标签 */
  stackLabel: string;
}

export function getTopDownDisplayLayers<T extends Layer = Layer>(
  layers: T[]
): DisplayLayerItem<T>[] {
  const total = layers.length;
  const result: DisplayLayerItem<T>[] = [];
  for (let displayIdx = 0; displayIdx < total; displayIdx++) {
    const arrayIndex = total - 1 - displayIdx;
    const layer = layers[arrayIndex];
    const isTopmost = arrayIndex === total - 1;
    const isBottommost = arrayIndex === 0;
    const stackLabel =
      total === 1
        ? '顶层'
        : isTopmost
        ? '顶层'
        : isBottommost
        ? '下层'
        : `第${total - arrayIndex}层`;
    result.push({
      layer,
      arrayIndex,
      displayIndex: displayIdx,
      isTopmost,
      isBottommost,
      stackLabel,
    });
  }
  return result;
}

/**
 * 调整图层在视觉遮挡栈中的上下位置：
 * - `'up'` (上移一层 / 移向画面最前方): 在 `layers` 数组中向末尾 (`arrayIndex + 1`) 移动
 * - `'down'` (下移一层 / 移向分屏底片方向): 在 `layers` 数组中向开头 (`arrayIndex - 1`) 移动
 * - `'top'` (置顶): 移到 `layers[length - 1]`
 * - `'bottom'` (置底): 移到 `layers[0]`
 */
export function moveLayerInStack<T extends Layer = Layer>(
  layers: T[],
  layerId: string,
  direction: 'up' | 'down' | 'top' | 'bottom'
): T[] {
  const idx = layers.findIndex((l) => l.id === layerId);
  if (idx === -1 || layers.length <= 1) return layers;

  const next = [...layers];
  if (direction === 'up') {
    if (idx >= next.length - 1) return layers;
    const [item] = next.splice(idx, 1);
    next.splice(idx + 1, 0, item);
    return next;
  }
  if (direction === 'down') {
    if (idx <= 0) return layers;
    const [item] = next.splice(idx, 1);
    next.splice(idx - 1, 0, item);
    return next;
  }
  if (direction === 'top') {
    if (idx >= next.length - 1) return layers;
    const [item] = next.splice(idx, 1);
    next.push(item);
    return next;
  }
  if (direction === 'bottom') {
    if (idx <= 0) return layers;
    const [item] = next.splice(idx, 1);
    next.unshift(item);
    return next;
  }
  return layers;
}

/**
 * 判断图层在画布预览区是否应自动「鼠标穿透」（不拦截底层视频拖拽、分界线与下方图层的点选）：
 * 1. 显式锁定 (`layer.locked === true`) 的任意图层；
 * 2. 覆盖画布 >= 85% 面积的全画布氛围/边框类媒体覆层（如飘雪 GIF、暖金散景、全屏细金框等）。
 *
 * 注意：鼠标穿透仅影响画布区直接点选，用户仍可随时在右侧「图层」列表中点击选中、调透明度、改时间、隐藏或删除该图层。
 */
export function shouldLayerPassThroughPointer(
  layer: { type?: Layer['type']; w?: number; h?: number; locked?: boolean } | null | undefined,
  canvasW = 1080,
  canvasH = 1920
): boolean {
  if (!layer) return false;
  if (layer.locked) return true;
  if (layer.type === 'media') {
    const cw = canvasW > 0 ? canvasW : 1080;
    const ch = canvasH > 0 ? canvasH : 1920;
    if ((layer.w || 0) >= cw * 0.85 && (layer.h || 0) >= ch * 0.85) {
      return true;
    }
  }
  return false;
}

/**
 * 计算视频类覆层媒体在当前预览时间点 (`previewTime`) 应定格或播放的内部秒数
 */
export function computeMediaVideoTargetTime(
  previewTime: number,
  layerStart: number,
  videoDurationSec: number,
  loop = true
): number {
  const rel = Math.max(0, previewTime - Math.max(0, layerStart || 0));
  if (!Number.isFinite(videoDurationSec) || videoDurationSec <= 0.05) {
    return rel;
  }
  if (loop) {
    return rel % videoDurationSec;
  }
  return Math.min(Math.max(0, videoDurationSec - 0.01), rel);
}
