export interface RulerTick {
  time: number;
  major: boolean;
  label?: string;
}

export function roundTimelineSec(sec: number): number {
  if (!Number.isFinite(sec)) return 0;
  return Math.round(sec * 10) / 10;
}

export function formatTimelineClock(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const secInt = Math.floor(rem);
  const tenths = Math.min(9, Math.floor(Math.round((rem - secInt) * 10)));
  return `${String(mins).padStart(2, '0')}:${String(secInt).padStart(2, '0')}.${tenths}`;
}

export function formatTickLabel(sec: number): string {
  const safe = Math.max(0, Math.round(sec * 10) / 10);
  if (safe < 60) {
    return Number.isInteger(safe) ? `${safe}s` : `${safe.toFixed(1)}s`;
  }
  const mins = Math.floor(safe / 60);
  const secs = Math.round(safe - mins * 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function timeToPx(timeSec: number, durationSec: number, widthPx: number): number {
  const dur = Math.max(0.1, durationSec);
  const w = Math.max(1, widthPx);
  const clamped = Math.max(0, Math.min(dur, timeSec));
  return (clamped / dur) * w;
}

export function pxToTime(px: number, durationSec: number, widthPx: number): number {
  const dur = Math.max(0.1, durationSec);
  const w = Math.max(1, widthPx);
  const clampedPx = Math.max(0, Math.min(w, px));
  return (clampedPx / w) * dur;
}

export function computeRulerTicks(durationSec: number, widthPx: number): RulerTick[] {
  const dur = Math.max(0.5, durationSec);
  const w = Math.max(60, widthPx);
  const minMajorPx = 64;
  const minMajorSec = (minMajorPx / w) * dur;

  const candidates = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
  const majorStep = candidates.find((c) => c >= minMajorSec) ?? 1200;
  const subDivisions = majorStep === 5 || majorStep === 15 || majorStep === 0.5 ? 5 : 2;
  const minorStep = majorStep / subDivisions;

  const ticks: RulerTick[] = [];
  const totalSteps = Math.floor(dur / minorStep + 1e-6);
  for (let i = 0; i <= totalSteps; i++) {
    const t = Math.round(i * minorStep * 100) / 100;
    if (t > dur + 1e-6) break;
    const isMajor = i % subDivisions === 0;
    ticks.push({
      time: t,
      major: isMajor,
      label: isMajor ? formatTickLabel(t) : undefined,
    });
  }
  return ticks;
}

export function snapTimelineTime(
  rawTime: number,
  snapTargets: number[],
  thresholdSec: number
): { time: number; snappedTo: number | null } {
  let bestTarget: number | null = null;
  let bestDist = thresholdSec;

  for (const target of snapTargets) {
    if (!Number.isFinite(target)) continue;
    const dist = Math.abs(rawTime - target);
    if (dist <= bestDist) {
      bestDist = dist;
      bestTarget = target;
    }
  }

  if (bestTarget !== null) {
    return {
      time: roundTimelineSec(bestTarget),
      snappedTo: roundTimelineSec(bestTarget),
    };
  }
  return {
    time: roundTimelineSec(rawTime),
    snappedTo: null,
  };
}

export function clampLayerMove(
  origStart: number,
  origEnd: number | null | undefined,
  deltaSec: number,
  durationSec: number,
  minSpanSec = 0.2
): { start: number; end: number | null } {
  const dur = Math.max(minSpanSec, durationSec);
  if (origEnd == null) {
    const maxStart = Math.max(0, dur - minSpanSec);
    const nextStart = roundTimelineSec(Math.max(0, Math.min(maxStart, origStart + deltaSec)));
    return { start: nextStart, end: null };
  }
  const rawSpan = Math.max(minSpanSec, Math.min(dur, origEnd - origStart));
  const maxStart = Math.max(0, dur - rawSpan);
  const nextStart = roundTimelineSec(Math.max(0, Math.min(maxStart, origStart + deltaSec)));
  const nextEnd = roundTimelineSec(Math.min(dur, nextStart + rawSpan));
  return { start: nextStart, end: nextEnd };
}

export function clampLayerTrimStart(
  targetStart: number,
  currentEnd: number | null | undefined,
  durationSec: number,
  minSpanSec = 0.2
): number {
  const dur = Math.max(minSpanSec, durationSec);
  const effectiveEnd = currentEnd == null ? dur : Math.min(dur, Math.max(minSpanSec, currentEnd));
  const maxStart = Math.max(0, effectiveEnd - minSpanSec);
  return roundTimelineSec(Math.max(0, Math.min(maxStart, targetStart)));
}

export function clampLayerTrimEnd(
  targetEnd: number,
  currentStart: number,
  durationSec: number,
  minSpanSec = 0.2
): number {
  const dur = Math.max(minSpanSec, durationSec);
  const minEnd = Math.min(dur, Math.max(0, currentStart) + minSpanSec);
  return roundTimelineSec(Math.max(minEnd, Math.min(dur, targetEnd)));
}

export function clampMainVideoTrim(
  mode: 'start' | 'end',
  targetSec: number,
  curStart: number,
  curEnd: number,
  sourceDurationSec: number,
  minSpanSec = 0.5
): { start: number; end: number } {
  const srcDur = Math.max(minSpanSec, sourceDurationSec);
  const safeStart = Math.max(0, Math.min(srcDur - minSpanSec, curStart));
  const safeEnd = Math.max(safeStart + minSpanSec, Math.min(srcDur, curEnd));

  if (mode === 'start') {
    const nextStart = roundTimelineSec(Math.max(0, Math.min(safeEnd - minSpanSec, targetSec)));
    return { start: nextStart, end: roundTimelineSec(safeEnd) };
  }
  const nextEnd = roundTimelineSec(Math.max(safeStart + minSpanSec, Math.min(srcDur, targetSec)));
  return { start: roundTimelineSec(safeStart), end: nextEnd };
}
