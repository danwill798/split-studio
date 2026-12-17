import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 预览画布统一层级规范（视觉成片严格在下，编辑器交互控件严格在上）：
 *
 * 【视觉成片层 1 ~ 45】（100% 还原 FFmpeg 导出遮挡顺序）
 * - 1..10 : 视频底片 / 分屏 / 多格 / 对播 / 画中画画面
 * - 18    : 动态高亮字幕（视频之上、卡片之下）
 * - 19    : 时序开场 / 收尾全屏转场画面
 * - 20..44: 覆层图层内容（文字卡 / 邀约卡 / 贴纸，getLayerContentZIndex）
 * - 45    : AI 水印（WatermarkOverlay，pointerEvents: 'none'，高于所有成片图层、低于所有交互控件）
 *
 * 【编辑器交互控件层 47 ~ 98】（始终浮在水印与覆层卡片之上，永不被挡住）
 * - 47..52: 图层选中参考线 / 选框 / 缩放手柄 / 多选框
 * - 56    : 槽位悬浮参数工具条（切分、随机换、排除、槽位切换、视窗位置、画中画工具条与缩放点）
 * - 58    : 分界线与视窗边界拖动手柄
 * - 62    : 拖拽进行中的激活手柄
 * - 70    : 轻提示 / 状态浮标
 * - 80    : 平台安全区参考（pointerEvents: 'none'）
 * - 88    : 快捷浮窗 HUD
 * - 98    : 格子「···」弹出菜单
 */
export const PREVIEW_Z = {
  WATERMARK: 45,
  SLOT_CONTROLS: 56,
  SPLIT_HANDLE: 58,
  ACTIVE_DRAG: 62,
  TOAST: 70,
  SAFE_ZONE: 80,
  QUICK_HUD: 88,
  CONTEXT_MENU: 98,
} as const;

/**
 * 悬浮槽位追踪 Hook（带短暂离开防抖）：
 * 当槽位悬浮操作条被提升到顶级 z-index 层（脱离视频槽位 DOM 子树）后，
 * 鼠标从视频区域移动到顶层工具条（哪怕跨越水印或覆层卡片）时不会闪断消失。
 */
export function useSlotHover<T extends string>(leaveDelayMs = 90) {
  const [hovered, setHovered] = useState<T | null>(null);
  const timerRef = useRef<number | null>(null);

  const cancelTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const enter = useCallback(
    (id: T) => {
      cancelTimer();
      setHovered(id);
    },
    [cancelTimer]
  );

  const leave = useCallback(
    (id: T) => {
      cancelTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setHovered((cur) => (cur === id ? null : cur));
      }, leaveDelayMs);
    },
    [cancelTimer, leaveDelayMs]
  );

  const clear = useCallback(() => {
    cancelTimer();
    setHovered(null);
  }, [cancelTimer]);

  useEffect(() => cancelTimer, [cancelTimer]);

  return { hovered, enter, leave, clear };
}
