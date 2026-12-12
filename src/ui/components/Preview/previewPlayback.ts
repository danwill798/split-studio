import { RenderSpec } from '../../../shared/types.js';
import { shouldPingPong, loopPlayhead } from '../../../shared/loop-mode.js';

export type LongVideoPlaybackState = {
  paused: boolean;
  currentTime: number;
  phase: 'frozen-start' | 'frozen-end' | 'playing';
  activeClipIndex: number;
  trimStart: number;
  trimEnd: number;
  extraClipStates: ExtraClipPlaybackState[];
};

export type ExtraClipPlaybackState = {
  id: string;
  path: string;
  currentTime: number;
  trimStart: number;
  trimEnd: number;
  opacity: number;
  active: boolean;
  pingPong?: boolean;
  isPingPongReverse?: boolean;
};

export type ShortVideoPlaybackState = {
  src: string;
  activeSrc: string;
  transform: RenderSpec['short']['loop']['transform'];
  currentTime: number;
  trimStart: number;
  trimEnd: number;
  activeClipIndex: number;
  extraClipStates: ExtraClipPlaybackState[];
  introTime: number;
  introStart: number;
  introEnd: number;
  outroTime: number;
  outroStart: number;
  outroEnd: number;
  introOpacity: number;
  outroOpacity: number;
  introSlideX: number;
  outroSlideX: number;
  flashOverlayColor: string;
  flashOverlayOpacity: number;
  phase: 'intro' | 'loop' | 'outro';
  isIntro: boolean;
  isOutro: boolean;
  isPingPongReverse?: boolean;
};

export type ShortRightPlaybackState = {
  src: string;
  transform: RenderSpec['short']['loop']['transform'];
  currentTime: number;
  trimStart: number;
  trimEnd: number;
  isPingPongReverse: boolean;
};

/**
 * 计算主视频（长视频）在当前全局时间 t 下的播放/暂停状态
 *（支持起始/结束截取，前置开场期间定格在截取首帧，后置收尾期间定格在截取尾帧）
 */
export function getLongVideoState(
  s: RenderSpec | null | undefined,
  t: number
): LongVideoPlaybackState | null {
  if (!s) return null;
  const delaySec = Math.max(0, s.long.delaySec || 0);
  const trimStart = Math.max(0, s.long.trimStart ?? 0);
  const naturalDur = Math.max(0, s.long.info?.durationSec || 0);
  const clipEnd =
    s.long.trimEnd != null && s.long.trimEnd > trimStart
      ? naturalDur > 0
        ? Math.min(naturalDur, s.long.trimEnd)
        : s.long.trimEnd
      : naturalDur;
  const clipSpan = clipEnd > trimStart ? Math.max(0.1, clipEnd - trimStart) : 0;
  const playSec = Math.max(
    0.1,
    s.long.playSec ??
      (naturalDur || Math.max(0.1, s.duration - delaySec - (s.long.padEndSec || 0)))
  );
  const padEndSec = Math.max(0, s.long.padEndSec || 0);
  const extraClips = s.long.extraClips || [];

  // 多片段拼接主视频逻辑
  if (extraClips.length > 0) {
    const ls = trimStart;
    const rawLe = clipEnd > ls ? clipEnd : s.long.snippetDur || 5;
    const le = Math.max(ls + 0.05, rawLe - 0.04);
    const seg0Snip = Math.max(0.2, s.long.snippetDur ?? (le - ls));
    const seg0Dur = Math.max(0.2, s.long.playDuration ?? seg0Snip);

    const segDefs = [
      {
        id: '__primary__',
        path: s.long.path,
        trimStart: ls,
        trimEnd: le,
        snippetDur: seg0Snip,
        dur: seg0Dur,
      },
      ...extraClips.map((ec) => {
        const ecs = Math.max(0, ec.trimStart ?? 0);
        const rawEce =
          typeof ec.trimEnd === 'number' && ec.trimEnd > ecs
            ? ec.trimEnd
            : ec.info?.durationSec || 10;
        const ece = Math.max(ecs + 0.05, rawEce - 0.04);
        const sDur = Math.max(0.2, ec.snippetDur ?? (ece - ecs));
        const pDur = Math.max(0.2, ec.playDuration ?? sDur);
        return {
          id: ec.id,
          path: ec.path,
          trimStart: ecs,
          trimEnd: ece,
          snippetDur: sDur,
          dur: pDur,
        };
      }),
    ];

    if (delaySec > 0 && t < delaySec) {
      return {
        paused: true,
        currentTime: ls,
        phase: 'frozen-start',
        activeClipIndex: 0,
        trimStart: ls,
        trimEnd: le,
        extraClipStates: segDefs.slice(1).map((seg) => ({
          id: seg.id,
          path: seg.path,
          currentTime: seg.trimStart,
          trimStart: seg.trimStart,
          trimEnd: seg.trimEnd,
          opacity: 0,
          active: false,
        })),
      };
    }

    const isFrozenEnd = padEndSec > 0 && t >= delaySec + playSec;
    const rawRel = isFrozenEnd ? Math.max(0, playSec - 0.04) : Math.max(0, t - delaySec);
    const multiMode = s.long.multiMode || 'all-loop';
    const totalCycleDur = segDefs.reduce((acc, item) => acc + item.dur, 0);
    const effectiveElapsed =
      multiMode === 'all-loop' && totalCycleDur > 0.1 ? rawRel % totalCycleDur : rawRel;

    let acc = 0;
    let chosenIdx = segDefs.length - 1;
    let segLocalElapsed = 0;
    for (let i = 0; i < segDefs.length; i++) {
      const isLast = i === segDefs.length - 1;
      const segEnd = acc + segDefs[i].dur;
      if (effectiveElapsed < segEnd || (isLast && multiMode !== 'all-loop')) {
        chosenIdx = i;
        segLocalElapsed = Math.max(0, effectiveElapsed - acc);
        break;
      }
      acc = segEnd;
    }

    const seg0Span = Math.max(0.1, le - ls);
    let primaryTime = ls;
    if (chosenIdx === 0) {
      const localT =
        segDefs[0].dur > seg0Span + 0.05
          ? segLocalElapsed % seg0Span
          : Math.min(seg0Span, segLocalElapsed);
      primaryTime = Math.min(le, ls + localT);
    } else {
      primaryTime = le;
    }

    const transType = s.long.transitionType || 'none';
    const rawTransDur = transType === 'none' ? 0 : Math.min(0.8, s.long.transitionDuration ?? 0.3);
    const innerTrans = transType === 'none' ? 0 : Math.min(0.4, rawTransDur);

    const extraClipStates: ExtraClipPlaybackState[] = [];
    let cursor = segDefs[0].dur;
    for (let i = 1; i < segDefs.length; i++) {
      const seg = segDefs[i];
      const isLast = i === segDefs.length - 1;
      const nextCursor = cursor + seg.dur;
      const isCurrent = chosenIdx === i;
      const span = Math.max(0.1, seg.trimEnd - seg.trimStart);
      let localT = Math.max(0, effectiveElapsed - cursor);
      if ((isLast && multiMode !== 'all-loop') || seg.dur > span + 0.05) {
        localT = localT % span;
      } else {
        localT = Math.min(span, localT);
      }
      const clipTime = Math.min(seg.trimEnd, seg.trimStart + localT);

      let op = isCurrent ? 1 : 0;
      if (innerTrans > 0) {
        const half = innerTrans / 2;
        if (Math.abs(effectiveElapsed - cursor) <= half) {
          const p = (effectiveElapsed - (cursor - half)) / innerTrans;
          const sp = Math.max(0, Math.min(1, p * p * (3 - 2 * p)));
          if (i === chosenIdx || i === chosenIdx + 1) op = sp;
        }
        if (
          !(isLast && multiMode !== 'all-loop') &&
          Math.abs(effectiveElapsed - nextCursor) <= half
        ) {
          const p = (effectiveElapsed - (nextCursor - half)) / innerTrans;
          const sp = Math.max(0, Math.min(1, p * p * (3 - 2 * p)));
          if (i === chosenIdx || i === chosenIdx - 1) op = 1 - sp;
        }
      }

      extraClipStates.push({
        id: seg.id,
        path: seg.path,
        currentTime: isCurrent || op > 0 ? clipTime : seg.trimStart,
        trimStart: seg.trimStart,
        trimEnd: seg.trimEnd,
        opacity: op,
        active: !isFrozenEnd && isCurrent,
      });
      cursor = nextCursor;
    }

    return {
      paused: isFrozenEnd,
      currentTime: primaryTime,
      phase: isFrozenEnd ? 'frozen-end' : 'playing',
      activeClipIndex: chosenIdx,
      trimStart: ls,
      trimEnd: le,
      extraClipStates,
    };
  }

  const longSpeed =
    !s.long.info?.isImage && typeof s.long.speed === 'number' && Number.isFinite(s.long.speed) && s.long.speed > 0
      ? Math.max(0.25, Math.min(100, s.long.speed))
      : 1;
  const scaledClipSpan = clipSpan > 0 ? clipSpan / longSpeed : 0;
  const shouldLoopLong = !s.long.info?.isImage && scaledClipSpan > 0 && playSec > scaledClipSpan + 0.05;
  const safeClipEnd = shouldLoopLong
    ? Math.max(trimStart, clipEnd - 0.04)
    : Math.min(
        clipEnd > trimStart ? clipEnd : trimStart + Math.max(0, playSec * longSpeed),
        trimStart + Math.max(0, playSec * longSpeed - 0.04)
      );

  if (delaySec > 0 && t < delaySec) {
    return {
      paused: true,
      currentTime: trimStart,
      phase: 'frozen-start',
      activeClipIndex: 0,
      trimStart,
      trimEnd: safeClipEnd,
      extraClipStates: [],
    };
  }

  if (padEndSec > 0 && t >= delaySec + playSec) {
    const srcElapsedEnd = Math.max(0, playSec - 0.04) * longSpeed;
    const endTime = shouldLoopLong
      ? Math.min(safeClipEnd, trimStart + (srcElapsedEnd % clipSpan))
      : safeClipEnd;
    return {
      paused: true,
      currentTime: endTime,
      phase: 'frozen-end',
      activeClipIndex: 0,
      trimStart,
      trimEnd: safeClipEnd,
      extraClipStates: [],
    };
  }

  const rawRelSrc = Math.max(0, t - delaySec) * longSpeed;
  const effectiveRel = shouldLoopLong ? rawRelSrc % clipSpan : rawRelSrc;
  return {
    paused: false,
    currentTime: Math.min(safeClipEnd, trimStart + effectiveRel),
    phase: 'playing',
    activeClipIndex: 0,
    trimStart,
    trimEnd: safeClipEnd,
    extraClipStates: [],
  };
}

/**
 * 计算短视频当前应该播放的文件、取景变换、各段独立时间与衔接处融合过渡状态。
 * 通过常驻预加载独立 <video> 节点 (Intro / Loop + ExtraClips / Outro) + 实时叠化，
 * 彻底消除切换 src 导致的黑屏闪现与跳帧。
 */
export function getShortVideoState(
  s: RenderSpec | null | undefined,
  t: number
): ShortVideoPlaybackState | null {
  if (!s) return null;
  const introPlaySec = s.short.intro?.playSec || 0;
  const outroPlaySec = s.short.outro?.playSec || 0;
  const loopPlaySec =
    s.short.loop.playSec ?? Math.max(0, s.duration - introPlaySec - outroPlaySec);
  const outroStartSec = introPlaySec + loopPlaySec;

  const transType = s.short.transitionType || 'fade';
  const rawTransDur =
    transType === 'none'
      ? 0
      : Math.max(0.05, Math.min(1.5, s.short.transitionDuration ?? 0.35));

  // 1. 计算各段安全首尾时间（自动剥离素材末尾 0.04s 潜在空帧/黑帧；trimEnd <= start 时视为未设置截取终点）
  const introStart = Math.max(0, s.short.intro?.trimStart ?? 0);
  const rawIntroEnd =
    typeof s.short.intro?.trimEnd === 'number' && s.short.intro.trimEnd > introStart
      ? s.short.intro.trimEnd
      : (s.short.intro?.info?.durationSec || 10);
  const introEnd = Math.max(introStart + 0.05, rawIntroEnd - 0.04);
  const introDur = Math.max(0.05, introEnd - introStart);
  const introTime = introStart + Math.min(introDur, Math.max(0, t));

  const loopSpec = s.short.loop;
  const isPingPong = shouldPingPong(loopSpec);
  const ls = Math.max(0, loopSpec.trimStart ?? 0);
  const rawLe =
    typeof loopSpec.trimEnd === 'number' && loopSpec.trimEnd > ls
      ? loopSpec.trimEnd
      : (loopSpec.info?.durationSec || 10);
  const le = Math.max(ls + 0.05, rawLe - 0.04);
  const snippetDur = Math.max(0.1, le - ls);
  const loopElapsed = Math.max(0, t - introPlaySec);

  // 多片段拼接延续状态计算 (第 0 段 = loopSpec, 第 1..N 段 = extraClips)
  const extraClips = s.short.extraClips || [];
  const multiMode = s.short.multiMode || 'last-loop';
  const ph0 = loopPlayhead(loopElapsed, ls, le, isPingPong);
  let loopTime = ph0.time;
  let isPingPongReverse = ph0.reverse;

  let activeClipIndex = 0; // 0 = 主槽位 shortLoop, 1..N = extraClips[k-1]
  const extraClipStates: ExtraClipPlaybackState[] = [];

  if (extraClips.length > 0) {
    const segDefs = [
      {
        id: '__primary__',
        path: loopSpec.path,
        trimStart: ls,
        trimEnd: le,
        snippetDur: Math.max(0.2, loopSpec.snippetDur ?? snippetDur),
        dur: Math.max(0.2, loopSpec.playDuration ?? loopSpec.snippetDur ?? snippetDur),
      },
      ...extraClips.map((ec) => {
        const ecs = Math.max(0, ec.trimStart ?? 0);
        const rawEce =
          typeof ec.trimEnd === 'number' && ec.trimEnd > ecs
            ? ec.trimEnd
            : (ec.info?.durationSec || 10);
        const ece = Math.max(ecs + 0.05, rawEce - 0.04);
        const sDur = Math.max(0.2, ec.snippetDur ?? (ece - ecs));
        const pDur = Math.max(0.2, ec.playDuration ?? sDur);
        return {
          id: ec.id,
          path: ec.path,
          trimStart: ecs,
          trimEnd: ece,
          snippetDur: sDur,
          dur: pDur,
        };
      }),
    ];

    const totalCycleDur = segDefs.reduce((acc, item) => acc + item.dur, 0);
    const effectiveElapsed =
      multiMode === 'all-loop' && totalCycleDur > 0.1
        ? loopElapsed % totalCycleDur
        : loopElapsed;

    let acc = 0;
    let chosenIdx = segDefs.length - 1;
    let segLocalElapsed = 0;
    for (let i = 0; i < segDefs.length; i++) {
      const isLast = i === segDefs.length - 1;
      const segEnd = acc + segDefs[i].dur;
      if (effectiveElapsed < segEnd || (isLast && multiMode !== 'all-loop')) {
        chosenIdx = i;
        segLocalElapsed = Math.max(0, effectiveElapsed - acc);
        break;
      }
      acc = segEnd;
    }

    activeClipIndex = chosenIdx;
    if (chosenIdx === 0) {
      const ph = loopPlayhead(segLocalElapsed, ls, le, isPingPong);
      loopTime = ph.time;
      isPingPongReverse = ph.reverse;
    } else {
      loopTime = le;
      isPingPongReverse = false;
    }

    // 计算各 extraClip 的时间与过渡透明度
    let cursor = segDefs[0].dur;
    const innerTrans = transType === 'none' ? 0 : Math.min(0.3, rawTransDur);
    for (let i = 1; i < segDefs.length; i++) {
      const seg = segDefs[i];
      const segDur = seg.dur;
      const isLast = i === segDefs.length - 1;
      const nextCursor = cursor + segDur;
      const isCurrent = chosenIdx === i;
      let localT = Math.max(0, effectiveElapsed - cursor);
      const clipSpan = Math.max(0.1, seg.trimEnd - seg.trimStart);
      let clipIsReverse = false;
      const segPingPong = shouldPingPong({
        ...extraClips[i - 1],
        trimStart: seg.trimStart,
        trimEnd: seg.trimEnd,
      });
      if ((isLast && multiMode !== 'all-loop') || seg.dur > clipSpan + 0.05) {
        const ph = loopPlayhead(localT, 0, clipSpan, segPingPong);
        localT = ph.time;
        clipIsReverse = ph.reverse;
      } else {
        localT = Math.min(clipSpan, localT);
      }
      const clipTime = seg.trimStart + localT;

      let op = isCurrent ? 1 : 0;
      if (innerTrans > 0) {
        const half = innerTrans / 2;
        if (Math.abs(effectiveElapsed - cursor) <= half) {
          const p = (effectiveElapsed - (cursor - half)) / innerTrans;
          const sp = Math.max(0, Math.min(1, p * p * (3 - 2 * p)));
          if (i === chosenIdx || i === chosenIdx + 1) {
            op = sp;
          }
        }
        if (!(isLast && multiMode !== 'all-loop') && Math.abs(effectiveElapsed - nextCursor) <= half) {
          const p = (effectiveElapsed - (nextCursor - half)) / innerTrans;
          const sp = Math.max(0, Math.min(1, p * p * (3 - 2 * p)));
          if (i === chosenIdx || i === chosenIdx - 1) {
            op = 1 - sp;
          }
        }
      }

      extraClipStates.push({
        id: seg.id,
        path: seg.path,
        currentTime: isCurrent || op > 0 ? clipTime : seg.trimStart,
        trimStart: seg.trimStart,
        trimEnd: seg.trimEnd,
        opacity: op,
        active: isCurrent,
        pingPong: segPingPong,
        isPingPongReverse: clipIsReverse,
      });
      cursor = nextCursor;
    }
  }

  const outroStart = Math.max(0, s.short.outro?.trimStart ?? 0);
  const rawOutroEnd =
    typeof s.short.outro?.trimEnd === 'number' && s.short.outro.trimEnd > outroStart
      ? s.short.outro.trimEnd
      : (s.short.outro?.info?.durationSec || 10);
  const outroEnd = Math.max(outroStart + 0.05, rawOutroEnd - 0.04);
  const outroDur = Math.max(0.05, outroEnd - outroStart);
  const outroElapsed = Math.max(0, t - outroStartSec);
  const outroTime = outroStart + Math.min(outroDur, outroElapsed);

  // 2. 计算衔接处 1 (前置 -> 正片) 与 衔接处 2 (正片 -> 后置) 的叠化透明度与特效参数
  // 若开场/收尾启用了全屏分段 (stageFx)，过渡已由全屏层完成，槽位内不再叠加二次交叉淡化；
  // 原位衔接过渡收敛在 [introPlaySec - d1, introPlaySec) 与 [outroStartSec - d2, outroStartSec)，
  // 确保跳到「▶ 正文」(t = introPlaySec) 或「🏁 收尾」(t = outroStartSec) 时画面 100% 干净无重影。
  const hasIntro = Boolean(s.short.intro?.path && introPlaySec > 0);
  const hasOutro = Boolean(s.short.outro?.path && outroPlaySec > 0);

  const d1 =
    hasIntro && loopPlaySec > 0 && transType !== 'none' && !s.stageFx?.intro
      ? Math.min(rawTransDur, introPlaySec * 0.6, loopPlaySec * 0.6)
      : 0;

  const d2 =
    hasOutro && loopPlaySec > 0 && transType !== 'none' && !s.stageFx?.outro
      ? Math.min(rawTransDur, loopPlaySec * 0.6, outroPlaySec * 0.6)
      : 0;

  let introOpacity = 0;
  let outroOpacity = 0;
  let introSlideX = 0;
  let outroSlideX = 0;
  let flashOverlayColor = '#ffffff';
  let flashOverlayOpacity = 0;

  if (hasIntro) {
    if (d1 <= 0) {
      introOpacity = t < introPlaySec ? 1 : 0;
    } else if (t <= introPlaySec - d1) {
      introOpacity = 1;
    } else if (t >= introPlaySec) {
      introOpacity = 0;
    } else {
      const p = (t - (introPlaySec - d1)) / d1;
      const sp = p * p * (3 - 2 * p);
      introOpacity = 1 - sp;
      if (transType === 'smooth') {
        introSlideX = -sp * 16;
      } else if (transType === 'flash') {
        flashOverlayColor = '#ffffff';
        flashOverlayOpacity = Math.sin(p * Math.PI) * 0.75;
      } else if (transType === 'fadeblack') {
        flashOverlayColor = '#000000';
        flashOverlayOpacity = Math.sin(p * Math.PI) * 0.85;
      }
    }
  }

  if (hasOutro) {
    if (d2 <= 0) {
      outroOpacity = t >= outroStartSec ? 1 : 0;
    } else if (t <= outroStartSec - d2) {
      outroOpacity = 0;
    } else if (t >= outroStartSec) {
      outroOpacity = 1;
    } else {
      const p = (t - (outroStartSec - d2)) / d2;
      const sp = p * p * (3 - 2 * p);
      outroOpacity = sp;
      if (transType === 'smooth') {
        outroSlideX = (1 - sp) * 16;
      } else if (transType === 'flash') {
        flashOverlayColor = '#ffffff';
        flashOverlayOpacity = Math.max(flashOverlayOpacity, Math.sin(p * Math.PI) * 0.75);
      } else if (transType === 'fadeblack') {
        flashOverlayColor = '#000000';
        flashOverlayOpacity = Math.max(flashOverlayOpacity, Math.sin(p * Math.PI) * 0.85);
      }
    }
  }

  if (hasIntro && t < introPlaySec) {
    return {
      src: loopSpec.path || s.short.intro!.path,
      activeSrc: s.short.intro!.path,
      transform: s.short.intro!.transform,
      currentTime: loopTime,
      trimStart: ls,
      trimEnd: le,
      activeClipIndex,
      extraClipStates,
      introTime,
      introStart,
      introEnd,
      outroTime,
      outroStart,
      outroEnd,
      introOpacity,
      outroOpacity,
      introSlideX,
      outroSlideX,
      flashOverlayColor,
      flashOverlayOpacity,
      phase: 'intro',
      isIntro: true,
      isOutro: false,
    };
  }

  if (hasOutro && t >= outroStartSec) {
    return {
      src: loopSpec.path || s.short.outro!.path,
      activeSrc: s.short.outro!.path,
      transform: s.short.outro!.transform,
      currentTime: loopTime,
      trimStart: ls,
      trimEnd: le,
      activeClipIndex,
      extraClipStates,
      introTime,
      introStart,
      introEnd,
      outroTime,
      outroStart,
      outroEnd,
      introOpacity,
      outroOpacity,
      introSlideX,
      outroSlideX,
      flashOverlayColor,
      flashOverlayOpacity,
      phase: 'outro',
      isIntro: false,
      isOutro: true,
    };
  }

  const activeExtra = activeClipIndex > 0 ? extraClipStates[activeClipIndex - 1] : null;
  return {
    src: loopSpec.path,
    activeSrc: activeExtra ? activeExtra.path : loopSpec.path,
    transform: loopSpec.transform,
    currentTime: loopTime,
    trimStart: ls,
    trimEnd: le,
    activeClipIndex,
    extraClipStates,
    introTime,
    introStart,
    introEnd,
    outroTime,
    outroStart,
    outroEnd,
    introOpacity,
    outroOpacity,
    introSlideX,
    outroSlideX,
    flashOverlayColor,
    flashOverlayOpacity,
    phase: 'loop',
    isIntro: false,
    isOutro: false,
    isPingPongReverse,
  };
}

/** 计算三分屏/多格右副视频的播放状态 */
export function getShortRightVideoState(
  s: RenderSpec | null | undefined,
  t: number
): ShortRightPlaybackState | null {
  if (!s || !s.shortRight) return null;
  const loopSpec = s.shortRight.loop;
  if (!loopSpec || !loopSpec.path) return null;
  const isPingPong = shouldPingPong(loopSpec);
  const ls = Math.max(0, loopSpec.trimStart ?? 0);
  const le =
    typeof loopSpec.trimEnd === 'number' && loopSpec.trimEnd > ls
      ? loopSpec.trimEnd
      : (loopSpec.info?.durationSec || 10);
  const { time: loopTime, reverse: isPingPongReverse } = loopPlayhead(t, ls, le, isPingPong);
  return {
    src: loopSpec.path,
    transform: loopSpec.transform,
    currentTime: loopTime,
    trimStart: ls,
    trimEnd: le,
    isPingPongReverse,
  };
}

/**
 * 正向循环 <video> 的边界回绕与漂移校准：
 * - 兼容整组循环 (all-loop) 再次回到第 0 段时 currentTime 停在上一轮尾帧的复位
 * - 在 video.seeking 期间绝不重复触发 seek，避免连续打断浏览器异步硬件解码器导致画面卡死
 * - 到达 trimEnd 时若墙钟 targetTime 尚在尾点附近，主动回绕到入点 trimStart，杜绝尾界抖动
 */
export function syncForwardLoopVideo(
  vid: HTMLVideoElement,
  targetTime: number,
  trimStart: number,
  trimEnd: number
): void {
  if (vid.paused && vid.readyState >= 2) {
    vid.play().catch(() => {});
  }
  if (vid.seeking || vid.readyState < 1) return;
  const naturalEnd =
    vid.duration && Number.isFinite(vid.duration) && vid.duration > trimStart + 0.1
      ? Math.min(trimEnd, Math.max(trimStart + 0.05, vid.duration - 0.04))
      : trimEnd;
  const span = Math.max(0.2, naturalEnd - trimStart);
  if (vid.currentTime >= naturalEnd || vid.currentTime < trimStart - 0.15) {
    const wrappedTarget =
      targetTime >= naturalEnd - 0.2 ? trimStart + Math.max(0, targetTime - naturalEnd) : targetTime;
    vid.currentTime = Math.max(trimStart, Math.min(naturalEnd - 0.05, wrappedTarget));
    return;
  }
  const rawDiff = Math.abs(vid.currentTime - targetTime);
  const wrapDiff = Math.min(rawDiff, Math.abs(rawDiff - span));
  if (wrapDiff > 0.38) {
    vid.currentTime = Math.max(trimStart, Math.min(naturalEnd - 0.05, targetTime));
  }
}

/**
 * 解析当前时间点下主/副预览 <video> 元素的独立音量与静音状态。
 * 无论画中画/对播是否互换画面位置，1号主视频始终读取 spec.long.volume，
 * 2号副视频始终读取 spec.short.loop.volume，并安全限制在 [0, 1]。
 */
export function resolvePreviewElementVolumes(
  spec: RenderSpec,
  previewTime: number,
  globalMuted: boolean
): {
  longVolume: number;
  longMuted: boolean;
  shortVolume: number;
  shortMuted: boolean;
} {
  const isPipHookMuted =
    ((spec.layout === 'pip' && Boolean(spec.pip?.hookEnabled)) ||
      Boolean(spec.fullscreenHook?.enabled)) &&
    spec.pip?.hookMuteBase !== false &&
    spec.fullscreenHook?.muteBase !== false &&
    previewTime < (spec.pip?.hookDuration ?? spec.fullscreenHook?.duration ?? 3.0);

  const longBase = Math.max(0, Math.min(1, spec.long.volume ?? 1));
  const shortBase = Math.max(0, Math.min(1, spec.short.loop.volume ?? 0));

  const longVolume = isPipHookMuted && !spec.pip?.swapVideos ? 0 : longBase;
  const shortVolume = isPipHookMuted && Boolean(spec.pip?.swapVideos) ? 0 : shortBase;

  return {
    longVolume,
    longMuted: globalMuted || longVolume <= 0.001,
    shortVolume,
    shortMuted: globalMuted || shortVolume <= 0.001,
  };
}
