/**
 * 全局预览快捷命令：由 App.tsx 的键盘监听派发 window CustomEvent，
 * PreviewPanel 监听后复用工具栏按钮的同一套处理函数，避免重复实现。
 *   S → 'shuffle'（换副） · W → 'swap'（互换主副位置） · R → 'ratio'（循环画幅 9:16 → 4:5 → 1:1）
 */
export type PreviewCommand = 'swap' | 'ratio' | 'shuffle';

export const PREVIEW_CMD_EVENT = 'vk:preview-cmd';

export function dispatchPreviewCommand(cmd: PreviewCommand): void {
  window.dispatchEvent(new CustomEvent<PreviewCommand>(PREVIEW_CMD_EVENT, { detail: cmd }));
}
