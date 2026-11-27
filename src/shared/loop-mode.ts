import { isImagePath } from './resolve.js';

/**
 * 副视频循环模式的共享规则（导出端 ffmpeg-args 与实时预览 PreviewPanel 共用，保证两端表现一致）。
 */

/**
 * 往返乒乓循环 (正放 ➔ 倒放 ➔ 正放) 单段最大时长。
 * reverse 滤镜需把整段帧缓存在内存里，超过该时长自动回落为常规正向循环，避免导出时内存暴涨。
 */
export const PINGPONG_MAX_SNIPPET_SEC = 20;

/** 往返乒乓最短片段时长（过短的片段来回抖动没有意义） */
export const PINGPONG_MIN_SNIPPET_SEC = 0.2;

export type LoopLike = {
  path?: string;
  info?: { durationSec?: number; isImage?: boolean } | null;
  trimStart?: number | null;
  trimEnd?: number | null;
  loopMode?: 'forward' | 'pingpong';
};

/** 计算循环片段的 [起点, 终点]（未截取或 trimEnd <= start 时取整条素材） */
export function loopRange(l: LoopLike, fallbackDur = 10): { start: number; end: number; dur: number } {
  const start = Math.max(0, l.trimStart ?? 0);
  const naturalDur = l.info?.durationSec && l.info.durationSec > 0 ? l.info.durationSec : fallbackDur;
  const end =
    typeof l.trimEnd === 'number' && l.trimEnd > start ? l.trimEnd : naturalDur;
  return { start, end, dur: Math.max(0, end - start) };
}

/** 该循环片段是否真正走往返乒乓（图片 / 过长 / 过短片段自动回落正向） */
export function shouldPingPong(l: LoopLike | null | undefined): boolean {
  if (!l || l.loopMode !== 'pingpong' || !l.path) return false;
  if (isImagePath(l.path) || l.info?.isImage) return false;
  const { dur } = loopRange(l);
  return dur >= PINGPONG_MIN_SNIPPET_SEC && dur <= PINGPONG_MAX_SNIPPET_SEC;
}

/**
 * 循环播放头：给定循环已播放的秒数，返回素材内应显示的时刻（预览用）。
 * - 正向：start → end 后回到 start
 * - 往返：start → end → start …（周期 2×(end-start)），reverse=true 表示处于倒放半程
 */
export function loopPlayhead(
  elapsed: number,
  start: number,
  end: number,
  pingPong: boolean
): { time: number; reverse: boolean } {
  const span = Math.max(0.05, end - start);
  const t = Math.max(0, elapsed);
  if (!pingPong) return { time: start + (t % span), reverse: false };
  const m = t % (span * 2);
  return m <= span ? { time: start + m, reverse: false } : { time: start + (span * 2 - m), reverse: true };
}
