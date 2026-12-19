import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MediaInfo, ProjectDefaults, RenderSpec, Row } from '../../../shared/types.js';
import { loopPlayhead, shouldPingPong } from '../../../shared/loop-mode.js';
import { useStore } from '../../store/index.js';
import { syncPingPongVideo } from './pingPongSync.js';
import {
  getLongVideoState,
  getShortRightVideoState,
  getShortVideoState,
  resolvePreviewElementVolumes,
  syncForwardLoopVideo,
} from './previewPlayback.js';

export interface UsePreviewPlaybackControllerParams {
  activeRow?: Row;
  spec: RenderSpec | null;
  defaults: ProjectDefaults;
  probeMap: Record<string, MediaInfo>;
  previewTime: number;
  setPreviewTime: (t: number) => void;
  probePaths: (paths: string[]) => void;
  updateProbeInfo: (path: string, info: Partial<MediaInfo>) => void;
  isLongRefOnTop: boolean;
  isSplit3: boolean;
  isGrid: boolean;
}

export function usePreviewPlaybackController({
  activeRow,
  spec,
  defaults,
  probeMap,
  previewTime,
  setPreviewTime,
  probePaths,
  updateProbeInfo,
  isLongRefOnTop,
  isSplit3,
  isGrid,
}: UsePreviewPlaybackControllerParams) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // 仅在刚打开导出监控弹窗 / 批量大表或刚启动后台导出时自动暂停一次，释放 GPU；
  // 后台渲染期间若用户关闭弹窗并主动点击播放，允许正常预览，不再强制弹回暂停
  const shouldPausePreview = useStore(
    (s) => Boolean(s.dialogs?.render || s.dialogs?.batchTable || s.queueState?.isRunning)
  );
  const prevShouldPauseRef = useRef(shouldPausePreview);
  useEffect(() => {
    const justEntered = shouldPausePreview && !prevShouldPauseRef.current;
    prevShouldPauseRef.current = shouldPausePreview;
    if (justEntered) {
      setIsPlaying(false);
    }
  }, [shouldPausePreview]);

  const videoTopRef = useRef<HTMLVideoElement>(null);
  const videoBottomRef = useRef<HTMLVideoElement>(null);
  const videoShortIntroRef = useRef<HTMLVideoElement>(null);
  const videoShortOutroRef = useRef<HTMLVideoElement>(null);
  const videoBottomRightRef = useRef<HTMLVideoElement>(null);
  const videoBgRef = useRef<HTMLVideoElement>(null);
  const extraShortVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const shortExtraClipVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const longExtraClipVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});

  const previewTimeRef = useRef<number>(previewTime);
  useEffect(() => {
    previewTimeRef.current = previewTime;
  }, [previewTime]);

  // 确保当前行使用的所有音视频素材都经过探查，绝不回退至 10s
  useEffect(() => {
    if (!activeRow) return;
    const extraLongClipPaths = Array.isArray(activeRow.longExtraClips)
      ? activeRow.longExtraClips.map((c) => c.path).filter(Boolean)
      : [];
    const extraClipPaths = Array.isArray(activeRow.shortExtraClips)
      ? activeRow.shortExtraClips.map((c) => c.path).filter(Boolean)
      : [];
    const paths = [
      activeRow.longVideo,
      ...extraLongClipPaths,
      activeRow.shortLoop,
      ...extraClipPaths,
      activeRow.shortLoopRight,
      activeRow.shortLoop3,
      activeRow.shortLoop4,
      activeRow.shortLoop5,
      activeRow.shortLoop6,
      activeRow.shortLoop7,
      activeRow.shortLoop8,
      activeRow.shortLoop9,
      activeRow.shortIntro,
      activeRow.shortOutro,
      activeRow.bgm,
    ].filter((p) => Boolean(p) && !probeMap[p!]) as string[];
    if (paths.length > 0) {
      probePaths(paths);
    }
  }, [
    activeRow?.id,
    activeRow?.longVideo,
    activeRow?.longExtraClips,
    activeRow?.shortLoop,
    activeRow?.shortExtraClips,
    activeRow?.shortLoopRight,
    activeRow?.shortLoop3,
    activeRow?.shortLoop4,
    activeRow?.shortLoop5,
    activeRow?.shortLoop6,
    activeRow?.shortLoop7,
    activeRow?.shortLoop8,
    activeRow?.shortLoop9,
    activeRow?.shortIntro,
    activeRow?.shortOutro,
    activeRow?.bgm,
  ]);

  // 浏览器原生 video 加载元数据时，以浏览器真实显示宽高与精确时间实时回填 probeMap，
  // 若后端缓存的宽高与浏览器实际解码显示尺寸不一致（如手机 .MOV 旋转标记），立即自愈修正防止拉伸
  const handleVideoMetadata =
    (path?: string | null) => (e: React.SyntheticEvent<HTMLVideoElement>) => {
      if (!path) return;
      const el = e.currentTarget;
      if (el.duration && isFinite(el.duration) && el.duration > 0) {
        const existing = probeMap[path];
        const vw = el.videoWidth || 0;
        const vh = el.videoHeight || 0;
        const sizeMismatch =
          vw > 0 &&
          vh > 0 &&
          (!existing ||
            !existing.width ||
            !existing.height ||
            existing.width !== vw ||
            existing.height !== vh);
        const durationMismatch =
          !existing || !existing.mtimeMs || Math.abs(existing.durationSec - el.duration) > 0.5;
        if (durationMismatch || sizeMismatch) {
          updateProbeInfo(path, {
            durationSec: durationMismatch ? el.duration : existing.durationSec,
            width: vw > 0 ? vw : existing?.width || 1080,
            height: vh > 0 ? vh : existing?.height || 1920,
          });
        }
      }
    };

  const longState = useMemo(() => {
    return spec ? getLongVideoState(spec, previewTime) : null;
  }, [spec, previewTime]);

  const shortState = useMemo(() => {
    return spec ? getShortVideoState(spec, previewTime) : null;
  }, [spec, previewTime]);

  const shortRightState = useMemo(() => {
    return spec && (isSplit3 || isGrid) ? getShortRightVideoState(spec, previewTime) : null;
  }, [spec, isSplit3, isGrid, previewTime]);

  const duration = spec?.duration || 10;

  // 用户主动跳转进度条（Seek）
  const handleSeek = (time: number) => {
    if (!spec) return;
    const clamped = Math.max(0, Math.min(duration, time));
    previewTimeRef.current = clamped;
    setPreviewTime(clamped);

    const longVid = isLongRefOnTop ? videoTopRef.current : videoBottomRef.current;
    const shortVid = isLongRefOnTop ? videoBottomRef.current : videoTopRef.current;

    const nextLong = getLongVideoState(spec, clamped);
    if (longVid && nextLong) {
      const lDur = longVid.duration || spec.long.info?.durationSec || duration;
      longVid.currentTime = Math.min(nextLong.currentTime, lDur);
      if (isPlaying && !nextLong.paused && nextLong.activeClipIndex === 0) {
        longVid.play().catch(() => {});
      } else {
        longVid.pause();
      }
    }
    if (nextLong?.extraClipStates) {
      for (const ecs of nextLong.extraClipStates) {
        const ecVid = longExtraClipVideoRefs.current[ecs.id];
        if (ecVid) {
          ecVid.currentTime = ecs.currentTime;
          if (isPlaying && !nextLong.paused && ecs.active) {
            ecVid.play().catch(() => {});
          } else {
            ecVid.pause();
          }
        }
      }
    }

    const nextShort = getShortVideoState(spec, clamped);
    if (shortVid && nextShort) {
      shortVid.currentTime = nextShort.currentTime;
      if (isPlaying && nextShort.phase === 'loop' && nextShort.activeClipIndex === 0) {
        shortVid.play().catch(() => {});
      } else {
        shortVid.pause();
      }
    }
    if (nextShort?.extraClipStates) {
      for (const ecs of nextShort.extraClipStates) {
        const ecVid = shortExtraClipVideoRefs.current[ecs.id];
        if (ecVid) {
          ecVid.currentTime = ecs.currentTime;
          if (isPlaying && nextShort.phase === 'loop' && ecs.active) {
            ecVid.play().catch(() => {});
          } else {
            ecVid.pause();
          }
        }
      }
    }
    if (videoShortIntroRef.current && nextShort) {
      videoShortIntroRef.current.currentTime = nextShort.introTime;
      if (isPlaying && nextShort.introOpacity > 0 && nextShort.phase === 'intro') {
        videoShortIntroRef.current.play().catch(() => {});
      } else {
        videoShortIntroRef.current.pause();
      }
    }
    if (videoShortOutroRef.current && nextShort) {
      videoShortOutroRef.current.currentTime = nextShort.outroTime;
      if (isPlaying && nextShort.outroOpacity > 0 && nextShort.phase === 'outro') {
        videoShortOutroRef.current.play().catch(() => {});
      } else {
        videoShortOutroRef.current.pause();
      }
    }

    if (videoBottomRightRef.current && spec.shortRight) {
      const nextRight = getShortRightVideoState(spec, clamped);
      if (nextRight) {
        videoBottomRightRef.current.currentTime = nextRight.currentTime;
      }
    }

    if (spec.extraShorts) {
      for (const ex of spec.extraShorts) {
        const vid = extraShortVideoRefs.current[ex.leafId];
        if (vid && ex.loop.path) {
          const ls = Math.max(0, ex.loop.trimStart ?? 0);
          const rawLe =
            typeof ex.loop.trimEnd === 'number' && ex.loop.trimEnd > ls
              ? ex.loop.trimEnd
              : (ex.loop.info?.durationSec || 10);
          const le = Math.max(ls + 0.05, rawLe - 0.04);
          vid.currentTime = loopPlayhead(clamped, ls, le, shouldPingPong(ex.loop)).time;
        }
      }
    }

    if (videoBgRef.current) {
      const nextLong = getLongVideoState(spec, clamped);
      videoBgRef.current.currentTime = nextLong ? nextLong.currentTime : clamped;
    }
  };

  // 当暂停状态下通过外部面板 (如时序分段卡片 setPreviewTime) 或切换布局更新了 previewTime / spec 时，自动同步各 <video> 帧位置
  useEffect(() => {
    if (isPlaying || !spec) return;
    const clamped = Math.max(0, Math.min(duration, previewTime));
    const longVid = isLongRefOnTop ? videoTopRef.current : videoBottomRef.current;
    const shortVid = isLongRefOnTop ? videoBottomRef.current : videoTopRef.current;
    const nextLong = getLongVideoState(spec, clamped);
    if (longVid && nextLong && Math.abs(longVid.currentTime - nextLong.currentTime) > 0.04) {
      const lDur = longVid.duration || spec.long.info?.durationSec || duration;
      longVid.currentTime = Math.min(nextLong.currentTime, lDur);
    }
    if (nextLong?.extraClipStates) {
      for (const ecs of nextLong.extraClipStates) {
        const ecVid = longExtraClipVideoRefs.current[ecs.id];
        if (ecVid && Math.abs(ecVid.currentTime - ecs.currentTime) > 0.04) {
          ecVid.currentTime = ecs.currentTime;
        }
      }
    }
    const nextShort = getShortVideoState(spec, clamped);
    if (shortVid && nextShort && Math.abs(shortVid.currentTime - nextShort.currentTime) > 0.04) {
      shortVid.currentTime = nextShort.currentTime;
    }
    if (
      videoShortIntroRef.current &&
      nextShort &&
      Math.abs(videoShortIntroRef.current.currentTime - nextShort.introTime) > 0.04
    ) {
      videoShortIntroRef.current.currentTime = nextShort.introTime;
    }
    if (
      videoShortOutroRef.current &&
      nextShort &&
      Math.abs(videoShortOutroRef.current.currentTime - nextShort.outroTime) > 0.04
    ) {
      videoShortOutroRef.current.currentTime = nextShort.outroTime;
    }
  }, [previewTime, isPlaying, spec, duration, isLongRefOnTop]);

  // 播放 / 暂停控制
  const handleTogglePlay = () => {
    const nextPlaying = !isPlaying;
    setIsPlaying(nextPlaying);
    if (nextPlaying) {
      if (previewTime >= duration - 0.1) {
        handleSeek(0);
      }
    } else {
      videoTopRef.current?.pause();
      videoBottomRef.current?.pause();
      videoShortIntroRef.current?.pause();
      videoShortOutroRef.current?.pause();
      videoBottomRightRef.current?.pause();
      videoBgRef.current?.pause();
      Object.values(extraShortVideoRefs.current).forEach((v) => v?.pause());
      Object.values(shortExtraClipVideoRefs.current).forEach((v) => v?.pause());
    }
  };

  // 实时音频音量与静音同步
  useEffect(() => {
    if (!spec) return;

    const shortLoopVol = Math.max(0, Math.min(1, spec.short.loop.volume ?? 0));
    const introVol = Math.max(
      0,
      Math.min(1, spec.short.intro?.volume ?? (activeRow?.shortIntroOutroVolume ?? 1.0))
    );
    const outroVol = Math.max(
      0,
      Math.min(1, spec.short.outro?.volume ?? (activeRow?.shortIntroOutroVolume ?? 1.0))
    );
    const rightVol = Math.max(0, Math.min(1, spec.shortRight?.loop.volume ?? shortLoopVol));

    const longVid = isLongRefOnTop ? videoTopRef.current : videoBottomRef.current;
    const shortVid = isLongRefOnTop ? videoBottomRef.current : videoTopRef.current;

    const applyVol = (el: HTMLVideoElement | null, targetVol: number, forceMuted?: boolean) => {
      if (!el) return;
      const clampedVol = Math.max(0, Math.min(1, targetVol));
      const isMuted = forceMuted ?? (muted || clampedVol <= 0.001);
      el.muted = isMuted;
      el.volume = clampedVol;
    };

    const vols = resolvePreviewElementVolumes(spec, previewTimeRef.current, muted);

    applyVol(longVid, vols.longVolume, vols.longMuted);
    if (longVid) {
      const targetRate =
        typeof spec.long.speed === 'number' && Number.isFinite(spec.long.speed)
          ? Math.max(0.25, Math.min(16, spec.long.speed))
          : 1;
      if (Math.abs(longVid.playbackRate - targetRate) > 0.005) {
        try {
          longVid.playbackRate = targetRate;
        } catch {}
      }
    }
    if (shortVid && Math.abs(shortVid.playbackRate - 1) > 0.005) {
      try {
        shortVid.playbackRate = 1;
      } catch {}
    }
    Object.values(longExtraClipVideoRefs.current).forEach((el) => {
      applyVol(el, vols.longVolume, vols.longMuted);
    });
    applyVol(shortVid, vols.shortVolume, vols.shortMuted);
    applyVol(videoShortIntroRef.current, introVol);
    applyVol(videoShortOutroRef.current, outroVol);
    applyVol(videoBottomRightRef.current, rightVol);
    Object.entries(shortExtraClipVideoRefs.current).forEach(([id, el]) => {
      const ec = (spec.short.extraClips || []).find((c) => c.id === id);
      const ecVol = Math.max(0, Math.min(1, ec?.volume ?? shortLoopVol));
      applyVol(el, ecVol);
    });

    if (videoBgRef.current) {
      videoBgRef.current.muted = true;
      videoBgRef.current.volume = 0;
    }

    Object.entries(extraShortVideoRefs.current).forEach(([leafId, el]) => {
      if (!el) return;
      const ex = (spec.extraShorts || []).find((s) => s.leafId === leafId);
      const exVol = Math.max(0, Math.min(1, ex?.loop.volume ?? shortLoopVol));
      applyVol(el, exVol);
    });
  }, [
    muted,
    spec,
    isLongRefOnTop,
    activeRow?.pipHookEnabled,
    activeRow?.pipHookDuration,
    activeRow?.pipHookMuteBase,
    activeRow?.longVolume,
    activeRow?.longExtraClips,
    activeRow?.shortVolume,
    activeRow?.shortExtraClips,
    activeRow?.shortIntroOutroVolume,
    activeRow?.shortRightVolume,
    activeRow?.short3Volume,
    activeRow?.short4Volume,
    activeRow?.short5Volume,
    activeRow?.short6Volume,
    activeRow?.short7Volume,
    activeRow?.short8Volume,
    activeRow?.short9Volume,
    defaults.longVolume,
    defaults.shortVolume,
  ]);

  // 高精度墙钟驱动：支持前置开场 / 后置收尾期间主视频定格暂停，正片期间主视频与副视频同步推进
  useEffect(() => {
    if (!isPlaying || !spec) {
      videoTopRef.current?.pause();
      videoBottomRef.current?.pause();
      videoShortIntroRef.current?.pause();
      videoShortOutroRef.current?.pause();
      videoBottomRightRef.current?.pause();
      videoBgRef.current?.pause();
      Object.values(extraShortVideoRefs.current).forEach((v) => v?.pause());
      Object.values(shortExtraClipVideoRefs.current).forEach((v) => v?.pause());
      Object.values(longExtraClipVideoRefs.current).forEach((v) => v?.pause());
      return;
    }

    const longVidInit = isLongRefOnTop ? videoTopRef.current : videoBottomRef.current;
    const shortVidInit = isLongRefOnTop ? videoBottomRef.current : videoTopRef.current;
    const initLongState = getLongVideoState(spec, previewTimeRef.current);
    const initShortState = getShortVideoState(spec, previewTimeRef.current);

    if (longVidInit && initLongState) {
      if (!initLongState.paused && initLongState.activeClipIndex === 0) {
        longVidInit.play().catch(() => {});
      } else {
        longVidInit.pause();
        longVidInit.currentTime = initLongState.currentTime;
      }
    }
    if (initLongState?.extraClipStates) {
      for (const ecs of initLongState.extraClipStates) {
        const ecVid = longExtraClipVideoRefs.current[ecs.id];
        if (ecVid) {
          if (!initLongState.paused && ecs.active) {
            ecVid.play().catch(() => {});
          } else {
            ecVid.pause();
            ecVid.currentTime = ecs.currentTime;
          }
        }
      }
    }
    if (shortVidInit && initShortState) {
      if (initShortState.phase === 'loop' && initShortState.activeClipIndex === 0) {
        shortVidInit.play().catch(() => {});
      } else {
        shortVidInit.pause();
        shortVidInit.currentTime = initShortState.currentTime;
      }
    }
    if (initShortState?.extraClipStates) {
      for (const ecs of initShortState.extraClipStates) {
        const ecVid = shortExtraClipVideoRefs.current[ecs.id];
        if (ecVid) {
          if (initShortState.phase === 'loop' && ecs.active) {
            ecVid.play().catch(() => {});
          } else {
            ecVid.pause();
            ecVid.currentTime = ecs.currentTime;
          }
        }
      }
    }
    if (videoShortIntroRef.current && initShortState) {
      if (initShortState.phase === 'intro') {
        videoShortIntroRef.current.play().catch(() => {});
      } else {
        videoShortIntroRef.current.pause();
      }
    }
    if (videoShortOutroRef.current && initShortState) {
      if (initShortState.phase === 'outro') {
        videoShortOutroRef.current.play().catch(() => {});
      } else {
        videoShortOutroRef.current.pause();
      }
    }
    videoBottomRightRef.current?.play().catch(() => {});
    Object.values(extraShortVideoRefs.current).forEach((v) => v?.play().catch(() => {}));
    if (videoBgRef.current) {
      if (initLongState?.paused) {
        videoBgRef.current.pause();
      } else {
        videoBgRef.current.play().catch(() => {});
      }
    }

    let animId: number;
    let lastFrameTs = performance.now();
    let lastUiCommitTs = 0;

    const syncLoop = () => {
      if (!spec) return;
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0, (now - lastFrameTs) / 1000));
      lastFrameTs = now;

      const longVid = isLongRefOnTop ? videoTopRef.current : videoBottomRef.current;
      const shortVid = isLongRefOnTop ? videoBottomRef.current : videoTopRef.current;
      const introVid = videoShortIntroRef.current;
      const outroVid = videoShortOutroRef.current;
      const rightVid = videoBottomRightRef.current;
      const bgVid = videoBgRef.current;

      const cur = previewTimeRef.current + dt;
      if (cur >= duration) {
        handleSeek(0);
        lastFrameTs = performance.now();
      } else {
        previewTimeRef.current = cur;
        if (now - lastUiCommitTs >= 66) {
          lastUiCommitTs = now;
          setPreviewTime(cur);
        }

        // 1. 实时独立同步主视频与副视频音量/静音（不因画中画互换而混淆）
        const vols = resolvePreviewElementVolumes(spec, cur, mutedRef.current);
        if (longVid) {
          if (longVid.muted !== vols.longMuted) longVid.muted = vols.longMuted;
          if (Math.abs(longVid.volume - vols.longVolume) > 0.02) {
            longVid.volume = vols.longVolume;
          }
        }
        if (shortVid) {
          if (shortVid.muted !== vols.shortMuted) shortVid.muted = vols.shortMuted;
          if (Math.abs(shortVid.volume - vols.shortVolume) > 0.02) {
            shortVid.volume = vols.shortVolume;
          }
        }

        const nextLong = getLongVideoState(spec, cur);
        if (longVid && nextLong) {
          if (nextLong.paused || nextLong.activeClipIndex !== 0) {
            if (!longVid.paused) longVid.pause();
            if (Math.abs(longVid.currentTime - nextLong.currentTime) > 0.15 && longVid.readyState >= 1) {
              longVid.currentTime = nextLong.currentTime;
            }
          } else {
            syncForwardLoopVideo(longVid, nextLong.currentTime, nextLong.trimStart, nextLong.trimEnd);
          }
        }
        if (nextLong?.extraClipStates && nextLong.extraClipStates.length > 0) {
          for (const ecs of nextLong.extraClipStates) {
            const ecVid = longExtraClipVideoRefs.current[ecs.id];
            if (!ecVid) continue;
            if (ecVid.muted !== vols.longMuted) ecVid.muted = vols.longMuted;
            if (Math.abs(ecVid.volume - vols.longVolume) > 0.02) {
              ecVid.volume = vols.longVolume;
            }
            if (!nextLong.paused && ecs.active) {
              syncForwardLoopVideo(ecVid, ecs.currentTime, ecs.trimStart, ecs.trimEnd);
            } else {
              if (!ecVid.paused) ecVid.pause();
              if (Math.abs(ecVid.currentTime - ecs.currentTime) > 0.12 && ecVid.readyState >= 1) {
                ecVid.currentTime = ecs.currentTime;
              }
            }
          }
        }

        if (bgVid && nextLong) {
          if (nextLong.paused) {
            if (!bgVid.paused) bgVid.pause();
          } else if (bgVid.paused && bgVid.readyState >= 2) {
            bgVid.play().catch(() => {});
          }
        }

        // 2. 同步副视频三段独立常驻节点
        const nextShort = getShortVideoState(spec, cur);
        if (nextShort) {
          if (shortVid) {
            if (nextShort.phase === 'loop' && nextShort.activeClipIndex === 0) {
              if (shouldPingPong(spec.short.loop)) {
                syncPingPongVideo(
                  shortVid,
                  nextShort.currentTime,
                  Boolean(nextShort.isPingPongReverse),
                  nextShort.trimStart,
                  nextShort.trimEnd
                );
              } else {
                syncForwardLoopVideo(shortVid, nextShort.currentTime, nextShort.trimStart, nextShort.trimEnd);
              }
            } else if (nextShort.phase === 'intro') {
              if (!shortVid.paused) shortVid.pause();
              if (Math.abs(shortVid.currentTime - nextShort.trimStart) > 0.1 && shortVid.readyState >= 1) {
                shortVid.currentTime = nextShort.trimStart;
              }
            } else {
              if (!shortVid.paused) shortVid.pause();
            }
          }

          if (nextShort.extraClipStates && nextShort.extraClipStates.length > 0) {
            for (const ecs of nextShort.extraClipStates) {
              const ecVid = shortExtraClipVideoRefs.current[ecs.id];
              if (!ecVid) continue;
              if (nextShort.phase === 'loop' && ecs.active) {
                if (ecs.pingPong) {
                  syncPingPongVideo(
                    ecVid,
                    ecs.currentTime,
                    Boolean(ecs.isPingPongReverse),
                    ecs.trimStart,
                    ecs.trimEnd
                  );
                } else {
                  syncForwardLoopVideo(ecVid, ecs.currentTime, ecs.trimStart, ecs.trimEnd);
                }
              } else if (ecs.opacity > 0) {
                if (!ecVid.paused) ecVid.pause();
              } else {
                if (!ecVid.paused) ecVid.pause();
                if (Math.abs(ecVid.currentTime - ecs.trimStart) > 0.1 && ecVid.readyState >= 1) {
                  ecVid.currentTime = ecs.trimStart;
                }
              }
            }
          }

          if (introVid && spec.short.intro?.path) {
            if (nextShort.phase === 'intro') {
              if (introVid.currentTime >= nextShort.introEnd - 0.02) {
                if (!introVid.paused) introVid.pause();
              } else {
                if (introVid.paused && introVid.readyState >= 2) {
                  introVid.play().catch(() => {});
                }
                if (Math.abs(introVid.currentTime - nextShort.introTime) > 0.35 && introVid.readyState >= 1) {
                  introVid.currentTime = nextShort.introTime;
                }
              }
            } else if (nextShort.introOpacity > 0) {
              if (!introVid.paused) introVid.pause();
            } else {
              if (!introVid.paused) introVid.pause();
              if (Math.abs(introVid.currentTime - nextShort.introStart) > 0.1 && introVid.readyState >= 1) {
                introVid.currentTime = nextShort.introStart;
              }
            }
          }

          if (outroVid && spec.short.outro?.path) {
            if (nextShort.phase === 'outro') {
              if (outroVid.currentTime >= nextShort.outroEnd - 0.02) {
                if (!outroVid.paused) outroVid.pause();
              } else {
                if (outroVid.paused && outroVid.readyState >= 2) {
                  outroVid.play().catch(() => {});
                }
                if (Math.abs(outroVid.currentTime - nextShort.outroTime) > 0.35 && outroVid.readyState >= 1) {
                  outroVid.currentTime = nextShort.outroTime;
                }
              }
            } else {
              if (!outroVid.paused) outroVid.pause();
              if (Math.abs(outroVid.currentTime - nextShort.outroStart) > 0.1 && outroVid.readyState >= 1) {
                outroVid.currentTime = nextShort.outroStart;
              }
            }
          }
        }

        // 3. 同步三分屏右侧副视频 / 多格副视频2
        if (rightVid && spec.shortRight) {
          const nextRight = getShortRightVideoState(spec, cur);
          if (nextRight) {
            if (shouldPingPong(spec.shortRight.loop)) {
              syncPingPongVideo(
                rightVid,
                nextRight.currentTime,
                nextRight.isPingPongReverse,
                nextRight.trimStart,
                nextRight.trimEnd
              );
            } else {
              syncForwardLoopVideo(rightVid, nextRight.currentTime, nextRight.trimStart, nextRight.trimEnd);
            }
          }
        }

        // 4. 同步自由切割多格扩展副视频 (short3 / short4 / short5)
        if (spec.extraShorts) {
          for (const ex of spec.extraShorts) {
            const vid = extraShortVideoRefs.current[ex.leafId];
            if (vid && ex.loop.path) {
              const ls = Math.max(0, ex.loop.trimStart ?? 0);
              const rawLe =
                typeof ex.loop.trimEnd === 'number' && ex.loop.trimEnd > ls
                  ? ex.loop.trimEnd
                  : (ex.loop.info?.durationSec || 10);
              const le = Math.max(ls + 0.05, rawLe - 0.04);
              const ph = loopPlayhead(cur, ls, le, shouldPingPong(ex.loop));
              if (shouldPingPong(ex.loop)) {
                syncPingPongVideo(vid, ph.time, ph.reverse, ls, le);
              } else {
                syncForwardLoopVideo(vid, ph.time, ls, le);
              }
            }
          }
        }
      }

      animId = requestAnimationFrame(syncLoop);
    };

    animId = requestAnimationFrame(syncLoop);
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, duration, spec, isLongRefOnTop]);

  // 切换行或视频素材变化时重置
  useEffect(() => {
    setIsPlaying(false);
    previewTimeRef.current = 0;
    setPreviewTime(0);
    handleSeek(0);
  }, [
    activeRow?.id,
    activeRow?.longVideo,
    activeRow?.shortLoop,
    activeRow?.shortLoopRight,
    activeRow?.shortLoop3,
    activeRow?.shortLoop4,
    activeRow?.shortLoop5,
    activeRow?.shortLoop6,
    activeRow?.shortLoop7,
    activeRow?.shortLoop8,
    activeRow?.shortLoop9,
    activeRow?.enableIntroOutro,
    activeRow?.shortIntro,
    activeRow?.shortOutro,
    activeRow?.duetBgSource,
    activeRow?.duetSwapVideos,
    activeRow?.pipSwapVideos,
    activeRow?.longPosition,
    activeRow?.layout,
  ]);

  return {
    isPlaying,
    setIsPlaying,
    muted,
    setMuted,
    videoTopRef,
    videoBottomRef,
    videoShortIntroRef,
    videoShortOutroRef,
    videoBottomRightRef,
    videoBgRef,
    extraShortVideoRefs,
    shortExtraClipVideoRefs,
    longExtraClipVideoRefs,
    previewTimeRef,
    longState,
    shortState,
    shortRightState,
    duration,
    handleVideoMetadata,
    handleSeek,
    handleTogglePlay,
  };
}
