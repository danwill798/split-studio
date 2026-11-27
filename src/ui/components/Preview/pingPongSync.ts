/**
 * 往返乒乓循环的 <video> 同步（预览面板在 rAF 中每帧调用）。
 * - 正放段：交给原生播放；到出点时定格等待倒放（不回跳入点，避免折返前闪一下首帧）；漂移过大才校正
 * - 倒放段：浏览器不支持负速率，只能逐帧 seek；上一次 seek 未完成时跳过，避免 seek 堆积导致越卡越慢
 */
export function syncPingPongVideo(
  vid: HTMLVideoElement,
  target: number,
  reverse: boolean,
  trimStart: number,
  trimEnd: number
): void {
  if (reverse) {
    if (!vid.paused) vid.pause();
    if (vid.readyState >= 1 && !vid.seeking && Math.abs(vid.currentTime - target) > 0.02) {
      vid.currentTime = target;
    }
    return;
  }
  if (vid.currentTime >= trimEnd - 0.02) {
    if (!vid.paused) vid.pause();
    return;
  }
  if (
    vid.readyState >= 1 &&
    !vid.seeking &&
    (vid.currentTime < trimStart - 0.15 || Math.abs(vid.currentTime - target) > 0.3)
  ) {
    vid.currentTime = target;
  }
  if (vid.paused && vid.readyState >= 2) vid.play().catch(() => {});
}
