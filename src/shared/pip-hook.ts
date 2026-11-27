/**
 * 画中画 (PiP) 全屏开场 Hook ➔ 缩入小窗动态几何与时序插值算法
 */

export interface PipHookConfig {
  x: number;
  y: number;
  w: number;
  h: number;
  borderWidth?: number | null;
  borderColor?: string | null;
  swapVideos?: boolean | null;
  hookEnabled?: boolean | null;
  hookDuration?: number | null; // 全屏开场秒数，默认 3.0
  hookTransition?: 'smooth' | 'cut' | null; // 过渡动画方式，默认 'smooth'
  hookTransDuration?: number | null; // 过渡时长，默认 0.4
  hookMuteBase?: boolean | null; // 开场期间是否静音底片主视频，默认 true
}

export interface ComputedPipGeometry {
  /** 是否处于全屏或转场生效期 */
  isHookActive: boolean;
  /** 是否为纯全屏开场阶段 */
  isFullStage: boolean;
  /** 是否处于缩放入位过渡中 */
  isTransitioning: boolean;
  /** 过渡进度 0.0 ~ 1.0 */
  progress: number;
  /** 当前生效 X 绝对坐标 (未乘以 previewScale) */
  x: number;
  /** 当前生效 Y 绝对坐标 (未乘以 previewScale) */
  y: number;
  /** 当前生效宽度 W (未乘以 previewScale) */
  w: number;
  /** 当前生效高度 H (未乘以 previewScale) */
  h: number;
  /** 当前生效相框边框粗细 px */
  borderWidth: number;
  /** 当前生效圆角半径 px */
  borderRadius: number;
  /** 当前时间点底层主视频是否应该静音 */
  shouldMuteBase: boolean;
  /** 当前状态文本提示（供交互栏显示） */
  statusLabel: string;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  const p = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - p, 3);
}

/**
 * 实时计算小窗画中画在任意时间点 (previewTime) 的物理几何位置与属性
 */
export function computePipGeometry(
  pip: PipHookConfig,
  canvasW: number,
  canvasH: number,
  currentTime: number
): ComputedPipGeometry {
  const targetX = pip.x;
  const targetY = pip.y;
  const targetW = pip.w;
  const targetH = pip.h;
  const targetBw = Math.max(0, pip.borderWidth ?? 8);

  // 未启用全屏开场 Hook：直接返回静态小窗位置
  if (!pip.hookEnabled) {
    return {
      isHookActive: false,
      isFullStage: false,
      isTransitioning: false,
      progress: 1,
      x: targetX,
      y: targetY,
      w: targetW,
      h: targetH,
      borderWidth: targetBw,
      borderRadius: 4,
      shouldMuteBase: false,
      statusLabel: '常规小窗',
    };
  }

  const hookDur = Math.max(0.2, pip.hookDuration ?? 3.0);
  const isCut = pip.hookTransition === 'cut';
  const transDur = isCut ? 0 : Math.max(0.1, pip.hookTransDuration ?? 0.4);
  const muteBase = pip.hookMuteBase !== false;

  // 阶段 1：纯全屏开场 (0.0s ~ hookDur)
  if (currentTime < hookDur) {
    return {
      isHookActive: true,
      isFullStage: true,
      isTransitioning: false,
      progress: 0,
      x: 0,
      y: 0,
      w: canvasW,
      h: canvasH,
      borderWidth: 0,
      borderRadius: 0,
      shouldMuteBase: muteBase,
      statusLabel: `🎬 全屏开场 (${currentTime.toFixed(1)}s / ${hookDur.toFixed(1)}s)`,
    };
  }

  // 阶段 2：过渡入位动画 (hookDur ~ hookDur + transDur)
  const transEnd = hookDur + transDur;
  if (!isCut && transDur > 0 && currentTime < transEnd) {
    const rawP = (currentTime - hookDur) / transDur;
    const eased = easeOutCubic(rawP);

    return {
      isHookActive: true,
      isFullStage: false,
      isTransitioning: true,
      progress: Math.max(0, Math.min(1, rawP)),
      x: Math.round(lerp(0, targetX, eased)),
      y: Math.round(lerp(0, targetY, eased)),
      w: Math.round(lerp(canvasW, targetW, eased)),
      h: Math.round(lerp(canvasH, targetH, eased)),
      borderWidth: Math.round(lerp(0, targetBw, eased)),
      borderRadius: Math.round(lerp(0, 4, eased)),
      shouldMuteBase: muteBase && rawP < 0.5,
      statusLabel: `⚡ 缩放入窗中 (${Math.round(rawP * 100)}%)`,
    };
  }

  // 阶段 3：过渡完成，进入小窗正文
  return {
    isHookActive: false,
    isFullStage: false,
    isTransitioning: false,
    progress: 1,
    x: targetX,
    y: targetY,
    w: targetW,
    h: targetH,
    borderWidth: targetBw,
    borderRadius: 4,
    shouldMuteBase: false,
    statusLabel: '常规小窗',
  };
}
