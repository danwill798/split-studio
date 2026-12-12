function joinPath(dir: string, file: string): string {
  if (!dir) return file;
  const sep = dir.includes('/') ? '/' : '\\';
  return dir.endsWith(sep) ? `${dir}${file}` : `${dir}${sep}${file}`;
}
import { getRowLayers } from './row-layers.js';
import { isStageLayoutSupported, StageTransition } from './stage-segments.js';
import {
  ClipSpec,
  Layer,
  MediaInfo,
  Preset,
  Project,
  RenderSpec,
  Row,
  SlotSpec,
  TabLayout,
  CanvasRatio,
  GridNode,
} from './types.js';
import {
  clampSplit,
  computeCover,
  DEFAULT_GRID_LAYOUT,
  evenFloor,
  getCanvasDimensions,
  primaryHorizontalSplitPx,
  resolveGridWindow,
  resolveLayerY,
  slotsFor,
  splitPxFor,
} from './layout.js';
import {
  resolveBaseName,
  ExportNamingOptions,
} from './naming.js';
import { BUILTIN_PRESETS, DEFAULT_PROJECT_DEFAULTS } from './defaults.js';

export const LONG_SPEED_MIN = 0.25;
export const LONG_SPEED_MAX = 100;
/** 「自动调速/不超过3分钟」目标上限秒数：2分59秒 (179s)，留 1 秒封装容差确保平台严格 ≤ 3:00 */
export const LONG_AUTO_CAP_THREE_MIN_SEC = 179;

export function clampLongSpeed(raw: number | null | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 1;
  return Math.round(Math.max(LONG_SPEED_MIN, Math.min(LONG_SPEED_MAX, raw)) * 1000) / 1000;
}

/**
 * 计算主视频最终生效倍速（仅作用于主视频，绝不影响反应副视频）：
 * - 手动倍速：无 2 倍上限（支持 0.25× ~ 100×，默认 1.0×）
 * - 开启「不超过3分钟」后：仅当主视频调速后仍超过 179s 时，自动提高倍速压到 ≤ 179s；原本 ≤ 3 分钟的视频保持原速。
 */
export function resolveEffectiveLongSpeed(opts: {
  baseLongDur: number;
  manualSpeed?: number | null;
  autoCapThreeMin?: boolean;
  introPlaySec?: number;
  outroPlaySec?: number;
  isImage?: boolean;
  hasCustomDuration?: boolean;
}): { speed: number; autoCappedThreeMin: boolean } {
  if (opts.isImage || !Number.isFinite(opts.baseLongDur) || opts.baseLongDur <= 0) {
    return { speed: 1, autoCappedThreeMin: false };
  }
  const manual = clampLongSpeed(opts.manualSpeed);
  let speed = manual;
  let autoCappedThreeMin = false;

  if (opts.autoCapThreeMin && !opts.hasCustomDuration) {
    const overhead = Math.max(0, opts.introPlaySec || 0) + Math.max(0, opts.outroPlaySec || 0);
    const availForLong = Math.max(10, LONG_AUTO_CAP_THREE_MIN_SEC - overhead);
    const scaledDur = opts.baseLongDur / manual;
    if (scaledDur > availForLong + 0.05) {
      const needed = opts.baseLongDur / availForLong;
      speed = Math.round(Math.max(manual, Math.min(LONG_SPEED_MAX, needed)) * 1000) / 1000;
      autoCappedThreeMin = true;
    }
  }
  return { speed, autoCappedThreeMin };
}

export function isImagePath(filePath?: string | null): boolean {
  if (!filePath) return false;
  const clean = filePath.split('?')[0].trim().toLowerCase();
  const ext = clean.slice(clean.lastIndexOf('.'));
  return ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.svg', '.tiff'].includes(ext);
}

export function isMediaImage(filePath?: string | null, probe?: MediaInfo | null): boolean {
  if (!filePath) return false;
  if (probe && typeof probe.isImage === 'boolean') return probe.isImage;
  return isImagePath(filePath);
}

/**
 * 统一判定前置开场 / 后置收尾是否启用：
 * 总开关 enableIntroOutro 显式为 false 时关闭两段；否则由各自单段开关 enableIntro / enableOutro 控制。
 */
export function isRowIntroEnabled(
  row: Pick<Row, 'enableIntro' | 'enableIntroOutro'>,
  defaults?: { enableIntro?: boolean | null; enableIntroOutro?: boolean | null }
): boolean {
  const master = row.enableIntroOutro ?? defaults?.enableIntroOutro ?? true;
  if (!master) return false;
  return (row.enableIntro ?? defaults?.enableIntro ?? true) !== false;
}

export function isRowOutroEnabled(
  row: Pick<Row, 'enableOutro' | 'enableIntroOutro'>,
  defaults?: { enableOutro?: boolean | null; enableIntroOutro?: boolean | null }
): boolean {
  const master = row.enableIntroOutro ?? defaults?.enableIntroOutro ?? true;
  if (!master) return false;
  return (row.enableOutro ?? defaults?.enableOutro ?? true) !== false;
}

const DUMMY_MEDIA: MediaInfo = {
  path: '',
  mtimeMs: 0,
  size: 0,
  width: 1080,
  height: 1920,
  durationSec: 10,
  fps: 30,
  hasAudio: true,
  isImage: false,
};

export function resolveRow(
  row: Row,
  index: number,
  project: Project,
  presets: Preset[] = BUILTIN_PRESETS,
  probeMap: Record<string, MediaInfo> = {},
  options?: ExportNamingOptions,
  tabLayout?: TabLayout,
  tabGridLayout?: GridNode | null
): RenderSpec {
  const warnings: string[] = [];
  const defaults = project.defaults || DEFAULT_PROJECT_DEFAULTS;

  // 1. 预设查找
  const targetPresetId = row.presetId || defaults.presetId;
  const preset =
    presets.find((p) => p.id === targetPresetId) ||
    BUILTIN_PRESETS.find((p) => p.id === targetPresetId) ||
    presets[0] ||
    BUILTIN_PRESETS[0];

  // 2. 上下位置与槽位（支持单行独立 layout / gridLayout 覆盖整表默认配置）
  const matchedTab = project.tabs?.find((t) => t.rows.some((r) => r.id === row.id));
  const layout: TabLayout =
    row.layout ||
    tabLayout ||
    matchedTab?.layout ||
    'split2';
  const effectiveGridLayout: GridNode =
    row.gridLayout ||
    tabGridLayout ||
    matchedTab?.gridLayout ||
    DEFAULT_GRID_LAYOUT;
  const longPos = row.longPosition || defaults.longPosition || 'top';

  // 解析当前行最终画幅比例与分辨率 (row自定义 > tab定义 > 全局默认)
  const effectiveCanvasRatio: CanvasRatio =
    row.canvasRatio ||
    matchedTab?.canvasRatio ||
    defaults.canvasRatio ||
    '9:16';
  const customW = row.canvasWidth ?? matchedTab?.width ?? null;
  const customH = row.canvasHeight ?? matchedTab?.height ?? null;
  const { width: totalW, height: totalH } = getCanvasDimensions(
    effectiveCanvasRatio,
    customW,
    customH
  );

  const rowSplit = clampSplit(row.splitY ?? defaults.splitY);
  const splitFeather = Math.max(0, Math.min(300, Number(row.splitFeather ?? defaults.splitFeather ?? 0)));
  const slots = slotsFor(rowSplit, longPos, totalH, layout, {
    windowY: row.duetWindowY,
    windowH: row.duetWindowH,
    splitX: row.duetSplitX,
    duetSwapVideos: row.duetSwapVideos,
    pipX: row.pipX,
    pipY: row.pipY,
    pipW: row.pipW,
    pipH: row.pipH,
    pipSwapVideos: row.pipSwapVideos,
    gridLayout: effectiveGridLayout,
    gridWindowY: row.gridWindowY,
    gridWindowH: row.gridWindowH,
    splitFeather,
  }, totalW);

  const rawPipW = Math.max(120, Math.min(totalW - 20, evenFloor(row.pipW ?? 440)));
  const rawPipH = Math.max(120, Math.min(totalH - 20, evenFloor(row.pipH ?? 780)));
  const rawPipX = Math.max(0, Math.min(totalW - rawPipW, Math.round(row.pipX ?? (totalW - rawPipW - 36))));
  const rawPipY = Math.max(0, Math.min(totalH - rawPipH, Math.round(row.pipY ?? (totalH - rawPipH - 60))));

  // 注意：全屏吸睛开场 (Fullscreen Hook) 与后续小窗/分屏的取景坐标完全解耦！
  // 严禁在此强行将 slots.short 覆盖为 1080x1920，必须保留目标窗口独立物理尺寸 (440x780)，
  // 确保用户可在小窗/分屏内自由调整 shortFraming (FocusX, FocusY, Zoom) 居中对准人物。

  const gridWin = layout === 'grid' ? resolveGridWindow(row.gridWindowY, row.gridWindowH, totalH) : null;
  // 多格视窗模式（如由 9:16 对播加线转来）与对播保持一致：中缝锚点固定在画布 splitY，
  // 挪动视窗 Y / 高度时，锚定中缝的标题卡与邀约卡稳稳待在原地，不会被视窗拖着跑
  const rowSplitPx =
    layout === 'grid' && !gridWin
      ? primaryHorizontalSplitPx(effectiveGridLayout, totalH)
      : splitPxFor(rowSplit, totalH);
  const defaultSplitPx = splitPxFor(defaults.splitY, totalH);

  const isSingle = layout === 'single';

  // 3. 素材信息查找（前置、正文循环、后置同属一个场景画面，未探测完成时优先继承同场景已知分辨率，确保取景坐标 100% 同步）
  const longIsImg = isMediaImage(row.longVideo, probeMap[row.longVideo]);
  const longInfo = probeMap[row.longVideo] || { ...DUMMY_MEDIA, path: row.longVideo, isImage: longIsImg };
  if (!probeMap[row.longVideo] && row.longVideo) {
    warnings.push(`长视频尚未探测或文件丢失: ${row.longVideo}`);
  }

  const introPath = row.shortIntro ? row.shortIntro.trim() : '';
  const outroPath = row.shortOutro ? row.shortOutro.trim() : '';
  const knownShortProbe =
    probeMap[row.shortLoop] ||
    (introPath ? probeMap[introPath] : undefined) ||
    (outroPath ? probeMap[outroPath] : undefined);
  const sharedShortFallback: MediaInfo = knownShortProbe
    ? { ...DUMMY_MEDIA, width: knownShortProbe.width, height: knownShortProbe.height }
    : DUMMY_MEDIA;

  const loopIsImg = isMediaImage(row.shortLoop, probeMap[row.shortLoop]);
  const loopInfo = probeMap[row.shortLoop] || { ...sharedShortFallback, path: row.shortLoop, isImage: loopIsImg };
  if (!probeMap[row.shortLoop] && row.shortLoop && !isSingle) {
    warnings.push(`短视频循环段尚未探测或文件丢失: ${row.shortLoop}`);
  }

  const introEnabled = !isSingle && isRowIntroEnabled(row, defaults) && Boolean(introPath);
  const outroEnabled = !isSingle && isRowOutroEnabled(row, defaults) && Boolean(outroPath);

  let availableIntroDur = 0;
  let introStart = 0;
  let rawIntroEnd: number | null = null;
  let introEnd = 0;
  const introIsImg = isMediaImage(introPath, probeMap[introPath]);
  let introInfo: MediaInfo = { ...sharedShortFallback, path: introPath, isImage: introIsImg };
  if (introEnabled) {
    introInfo = probeMap[introPath] || { ...sharedShortFallback, path: introPath, isImage: introIsImg };
    if (!probeMap[introPath]) {
      warnings.push(`短视频开头段尚未探测或文件丢失: ${introPath}`);
    }
    introStart = introInfo.isImage ? 0 : Math.max(0, row.shortIntroStart ?? defaults.shortIntroStart ?? 0);
    const candidateIntroEnd = row.shortIntroEnd ?? defaults.shortIntroEnd ?? null;
    rawIntroEnd =
      typeof candidateIntroEnd === 'number' && candidateIntroEnd > introStart ? candidateIntroEnd : null;
    const naturalIntroDur =
      introInfo.isImage || !(introInfo.durationSec > 0) ? (rawIntroEnd ?? 3) : introInfo.durationSec;
    introEnd = rawIntroEnd !== null ? Math.min(naturalIntroDur, rawIntroEnd) : naturalIntroDur;
    availableIntroDur = Math.max(0.1, introEnd - introStart);
  }

  let availableOutroDur = 0;
  let outroStart = 0;
  let rawOutroEnd: number | null = null;
  let outroEnd = 0;
  const outroIsImg = isMediaImage(outroPath, probeMap[outroPath]);
  let outroInfo: MediaInfo = { ...sharedShortFallback, path: outroPath, isImage: outroIsImg };
  if (outroEnabled) {
    outroInfo = probeMap[outroPath] || { ...sharedShortFallback, path: outroPath, isImage: outroIsImg };
    if (!probeMap[outroPath]) {
      warnings.push(`短视频后置段尚未探测或文件丢失: ${outroPath}`);
    }
    outroStart = outroInfo.isImage ? 0 : Math.max(0, row.shortOutroStart ?? 0);
    const candidateOutroEnd = row.shortOutroEnd ?? null;
    rawOutroEnd =
      typeof candidateOutroEnd === 'number' && candidateOutroEnd > outroStart ? candidateOutroEnd : null;
    const naturalOutroDur =
      outroInfo.isImage || !(outroInfo.durationSec > 0) ? (rawOutroEnd ?? 3) : outroInfo.durationSec;
    outroEnd = rawOutroEnd !== null ? Math.min(naturalOutroDur, rawOutroEnd) : naturalOutroDur;
    availableOutroDur = Math.max(0.1, outroEnd - outroStart);
  }

  // 4. 总时长与三阶段时长计算：
  // 当前置/后置启用时：前置播放期间主视频暂停在首帧，后置播放期间主视频暂停在尾帧
  // 因此 总时长 = 前置时长 (introPlaySec) + 主视频时长 (longPlaySec) + 后置时长 (outroPlaySec)
  const fullLongDur = longInfo.isImage ? 10 : (longInfo.durationSec || 10);
  const longTrimStart = Math.max(0, row.longVideoStart ?? 0);
  const rawLongEnd =
    typeof row.longVideoEnd === 'number' && row.longVideoEnd > longTrimStart
      ? row.longVideoEnd
      : null;
  const hasLongTrim = longTrimStart > 0 || rawLongEnd !== null;
  const longTrimEnd =
    rawLongEnd !== null && rawLongEnd > longTrimStart
      ? Math.min(fullLongDur, rawLongEnd)
      : fullLongDur;
  let baseLongDur = hasLongTrim
    ? Math.max(0.1, Number((longTrimEnd - longTrimStart).toFixed(3)))
    : fullLongDur;
  const longSnippetDur = Math.max(0.1, Number(baseLongDur.toFixed(3)));
  const longFirstPlayDuration =
    row.longPlayDuration && row.longPlayDuration > 0
      ? Number(row.longPlayDuration)
      : longSnippetDur;

  // 主视频多片段延续元数据预解析（决定「跟随视频」模式下的自然拼接总时长）
  const rawLongExtras: Array<{
    id: string;
    path: string;
    info: MediaInfo;
    snippetDur: number;
    playDuration: number;
    trimStart: number | null;
    trimEnd: number | null;
  }> = [];
  if (Array.isArray(row.longExtraClips) && row.longExtraClips.length > 0) {
    for (const ec of row.longExtraClips) {
      const ecPath = ec?.path?.trim() || '';
      if (!ecPath) continue;
      let ecInfo =
        probeMap[ecPath] ||
        probeMap[ecPath.replace(/\\/g, '/')] ||
        probeMap[ecPath.replace(/\//g, '\\')];
      if (!ecInfo) {
        const ecIsImg = isMediaImage(ecPath, undefined);
        warnings.push(`主视频延续片段尚未探测完成: ${ecPath}`);
        ecInfo = {
          path: ecPath,
          mtimeMs: 0,
          size: 0,
          width: longInfo.width || 1080,
          height: longInfo.height || 1920,
          durationSec: 5,
          fps: 30,
          hasAudio: false,
          isImage: ecIsImg,
        };
      }
      const ecStart = ecInfo.isImage ? 0 : Math.max(0, Number(ec.trimStart || 0));
      const ecNatDur = ecInfo.isImage ? 5 : Math.max(0.2, ecInfo.durationSec || 5);
      const validEcTrimEnd =
        !ecInfo.isImage && typeof ec.trimEnd === 'number' && ec.trimEnd > ecStart
          ? ec.trimEnd
          : null;
      const ecEnd =
        validEcTrimEnd !== null ? Math.min(ecNatDur, Number(validEcTrimEnd)) : ecNatDur;
      const ecSnippetDur = Math.max(0.2, Number((ecEnd - ecStart).toFixed(3)));
      const ecPlayDuration =
        ec.playDuration && ec.playDuration > 0 ? Number(ec.playDuration) : ecSnippetDur;
      rawLongExtras.push({
        id: ec.id || `lec-${rawLongExtras.length}`,
        path: ecPath,
        info: ecInfo,
        snippetDur: ecSnippetDur,
        playDuration: ecPlayDuration,
        trimStart: ecInfo.isImage ? null : ecStart > 0 || validEcTrimEnd !== null ? ecStart : null,
        trimEnd: ecInfo.isImage ? null : validEcTrimEnd,
      });
    }
  }
  if (rawLongExtras.length > 0) {
    baseLongDur = Number(
      (
        longFirstPlayDuration +
        rawLongExtras.reduce((acc, item) => acc + item.playDuration, 0)
      ).toFixed(3)
    );
  }

  if (!hasLongTrim && !introEnabled && !outroEnabled && (layout === 'duet' || layout === 'pip')) {
    const loopProbe = probeMap[row.shortLoop];
    const maxDur = Math.max(longInfo.durationSec || 0, loopProbe?.durationSec || 0);
    baseLongDur = maxDur > 0 ? maxDur : (longInfo.durationSec || 10);
  }
  if (!baseLongDur || baseLongDur <= 0) {
    baseLongDur = 10;
    warnings.push('无法获取有效视频时长，回退为默认 10 秒');
  }

  let introPlaySec = 0;
  let outroPlaySec = 0;
  let longPlaySec = baseLongDur;
  let duration: number;

  const hasCustomDuration = row.duration !== undefined && row.duration !== null && row.duration > 0;
  const rawAutoCapThreeMin = Boolean(row.longAutoCapThreeMin ?? defaults.longAutoCapThreeMin ?? false);
  const rawManualSpeed = row.longSpeed ?? defaults.longSpeed ?? 1;
  const preliminaryIntro = introEnabled ? availableIntroDur : 0;
  const preliminaryOutro = outroEnabled ? availableOutroDur : 0;
  const { speed: effectiveLongSpeed, autoCappedThreeMin } = resolveEffectiveLongSpeed({
    baseLongDur,
    manualSpeed: rawManualSpeed,
    autoCapThreeMin: rawAutoCapThreeMin,
    introPlaySec: preliminaryIntro,
    outroPlaySec: preliminaryOutro,
    isImage: longInfo.isImage,
    hasCustomDuration,
  });
  const scaledBaseLongDur =
    Math.abs(effectiveLongSpeed - 1) >= 0.002
      ? Math.max(0.1, Number((baseLongDur / effectiveLongSpeed).toFixed(3)))
      : baseLongDur;

  if (hasCustomDuration) {
    duration = row.duration!;
    if (introEnabled) {
      introPlaySec = Math.min(availableIntroDur, duration);
      if (availableIntroDur >= duration) {
        warnings.push('短视频开头段时长大于或等于成片时长，将不再播放循环段');
      }
    }
    const remAfterIntro = Math.max(0, Number((duration - introPlaySec).toFixed(3)));
    if (outroEnabled && remAfterIntro > 0) {
      outroPlaySec = Math.min(availableOutroDur, remAfterIntro);
    }
    longPlaySec = Math.max(0, Number((remAfterIntro - outroPlaySec).toFixed(3)));
  } else {
    introPlaySec = preliminaryIntro;
    outroPlaySec = preliminaryOutro;
    longPlaySec = scaledBaseLongDur;
    duration = Number((introPlaySec + longPlaySec + outroPlaySec).toFixed(3));
  }

  // 5. 取景与缩放计算
  // 同一场景同步保证：前置(intro)、正文(loop)、后置(outro) 严格共享同一个 slots.short (X/Y/W/H) 与同一个 shortFraming (focusX/focusY/zoom)
  const longFraming = {
    focusX: row.longFraming?.focusX ?? defaults.longFraming.focusX,
    focusY: row.longFraming?.focusY ?? defaults.longFraming.focusY,
    zoom: row.longFraming?.zoom ?? defaults.longFraming.zoom,
  };
  const shortFraming = {
    focusX: row.shortFraming?.focusX ?? defaults.shortFraming.focusX,
    focusY: row.shortFraming?.focusY ?? defaults.shortFraming.focusY,
    zoom: row.shortFraming?.zoom ?? defaults.shortFraming.zoom,
  };

  const longTransform = computeCover(
    { w: longInfo.width, h: longInfo.height },
    { w: slots.long.w || totalW, h: slots.long.h },
    longFraming
  );

  const resolvedLongVol =
    row.longVolume !== null && row.longVolume !== undefined && row.longVolume >= 0
      ? row.longVolume
      : defaults.longVolume;

  const resolvedLongExtraClips: NonNullable<RenderSpec['long']['extraClips']> = rawLongExtras.map(
    (ec) => ({
      id: ec.id,
      path: ec.path,
      info: ec.info,
      transform: computeCover(
        { w: ec.info.width, h: ec.info.height },
        { w: slots.long.w || totalW, h: slots.long.h },
        longFraming
      ),
      volume: ec.info.isImage ? 0 : resolvedLongVol,
      snippetDur: ec.snippetDur,
      playDuration: ec.playDuration,
      trimStart: ec.trimStart,
      trimEnd: ec.trimEnd,
    })
  );

  const longClip: RenderSpec['long'] = {
    path: row.longVideo,
    info: longInfo,
    transform: longTransform,
    volume: resolvedLongVol,
    enhance: row.longEnhance || defaults.longEnhance || null,
    slot: slots.long,
    delaySec: introPlaySec,
    playSec: longPlaySec,
    padEndSec: outroPlaySec,
    trimStart: longTrimStart > 0 || rawLongEnd !== null ? longTrimStart : null,
    trimEnd: rawLongEnd !== null ? longTrimEnd : null,
    snippetDur: longSnippetDur,
    playDuration: longFirstPlayDuration,
    extraClips: resolvedLongExtraClips.length > 0 ? resolvedLongExtraClips : undefined,
    multiMode: row.longMultiMode === 'last-loop' ? 'last-loop' : 'all-loop',
    transitionType: row.longTransitionType === 'fade' ? 'fade' : 'none',
    transitionDuration:
      typeof row.longTransitionDuration === 'number' && row.longTransitionDuration > 0
        ? row.longTransitionDuration
        : 0.3,
  };

  // 6. 短视频安排 (前置开场段 + 正文循环段 + 后置收尾段，共享同一画布区域与取景)
  const shortSlotSize = {
    w: slots.short.w || (layout === 'split3' ? evenFloor(totalW / 2) : totalW),
    h: slots.short.h,
  };

  const loopTransform = computeCover(
    { w: loopInfo.width, h: loopInfo.height },
    shortSlotSize,
    shortFraming
  );

  const rawLoopStart = row.shortLoopStart ?? defaults.shortLoopStart ?? null;
  const rawLoopEnd = row.shortLoopEnd ?? defaults.shortLoopEnd ?? null;
  const loopStartVal = typeof rawLoopStart === 'number' && rawLoopStart >= 0 ? rawLoopStart : 0;
  const loopEnd =
    typeof rawLoopEnd === 'number' && rawLoopEnd > loopStartVal ? rawLoopEnd : null;
  const loopStart = loopStartVal > 0 || loopEnd !== null ? loopStartVal : null;
  // 前置开场与后置收尾独立音量：默认 1.0 (100% 原声有声音)，与正片循环/后续副视频静音彻底分开
  const introOutroVol =
    row.shortIntroOutroVolume !== null &&
    row.shortIntroOutroVolume !== undefined &&
    row.shortIntroOutroVolume >= 0
      ? row.shortIntroOutroVolume
      : (defaults.shortIntroOutroVolume ?? 1.0);

  let introClip: RenderSpec['short']['intro'] = null;
  if (introEnabled && introPlaySec > 0) {
    const introTransform = computeCover(
      { w: introInfo.width, h: introInfo.height },
      shortSlotSize,
      shortFraming
    );
    introClip = {
      path: introPath,
      info: introInfo,
      transform: introTransform,
      volume: introOutroVol,
      playSec: introPlaySec,
      trimStart: introStart > 0 || rawIntroEnd !== null ? introStart : null,
      trimEnd: rawIntroEnd !== null ? introEnd : null,
    };
  }

  let outroClip: RenderSpec['short']['outro'] = null;
  if (outroEnabled && outroPlaySec > 0) {
    const outroTransform = computeCover(
      { w: outroInfo.width, h: outroInfo.height },
      shortSlotSize,
      shortFraming
    );
    outroClip = {
      path: outroPath,
      info: outroInfo,
      transform: outroTransform,
      volume: introOutroVol,
      playSec: outroPlaySec,
      trimStart: outroStart > 0 || rawOutroEnd !== null ? outroStart : null,
      trimEnd: rawOutroEnd !== null ? outroEnd : null,
    };
  }

  const resolvedTransitionType =
    row.shortTransitionType ?? defaults.shortTransitionType ?? 'fade';
  const resolvedTransitionDur = Math.max(
    0.05,
    Math.min(1.5, row.shortTransitionDuration ?? defaults.shortTransitionDuration ?? 0.35)
  );

  const resolvedShortVol = loopInfo.isImage
    ? 0
    : row.shortVolume !== null && row.shortVolume !== undefined && row.shortVolume >= 0
    ? row.shortVolume
    : defaults.shortVolume;

  const loopTrimStartNum = loopInfo.isImage ? 0 : Math.max(0, Number(loopStart || 0));
  const loopNaturalDur = loopInfo.isImage ? 5 : Math.max(0.2, loopInfo.durationSec || 5);
  const loopTrimEndNum =
    !loopInfo.isImage && loopEnd !== null && loopEnd !== undefined && loopEnd > loopTrimStartNum
      ? Math.min(loopNaturalDur, Number(loopEnd))
      : loopNaturalDur;
  const loopSnippetDur = Math.max(0.2, Number((loopTrimEndNum - loopTrimStartNum).toFixed(3)));
  const loopPlayDuration =
    row.shortLoopPlayDuration && row.shortLoopPlayDuration > 0
      ? Number(row.shortLoopPlayDuration)
      : loopSnippetDur;

  // 副视频循环模式：行级显式设置优先，其次全局默认，最后回落常规正向
  const resolvedShortLoopMode: 'forward' | 'pingpong' =
    row.shortLoopMode === 'pingpong' || row.shortLoopMode === 'forward'
      ? row.shortLoopMode
      : defaults.shortLoopMode === 'pingpong'
      ? 'pingpong'
      : 'forward';
  // 往返乒乓模式下，循环段（含延续片段 / 右副视频 / 多格副视频）的原声一律静音：倒放的人声是乱码，用户也绝不需要
  // （前置开场 / 后置收尾不受影响）
  const pingPongMute = resolvedShortLoopMode === 'pingpong';
  const resolvedExtraClips: NonNullable<RenderSpec['short']['extraClips']> = [];
  if (Array.isArray(row.shortExtraClips) && row.shortExtraClips.length > 0) {
    for (const ec of row.shortExtraClips) {
      const ecPath = ec?.path?.trim() || '';
      if (!ecPath) continue;
      let ecInfo =
        probeMap[ecPath] ||
        probeMap[ecPath.replace(/\\/g, '/')] ||
        probeMap[ecPath.replace(/\//g, '\\')];
      if (!ecInfo) {
        const ecIsImg = isMediaImage(ecPath, undefined);
        warnings.push(`延续副视频尚未探测完成: ${ecPath}`);
        ecInfo = {
          ...sharedShortFallback,
          path: ecPath,
          isImage: ecIsImg,
        };
      }
      const ecTransform = computeCover(
        { w: ecInfo.width, h: ecInfo.height },
        shortSlotSize,
        shortFraming
      );
      const ecStart = ecInfo.isImage ? 0 : Math.max(0, Number(ec.trimStart || 0));
      const ecNatDur = ecInfo.isImage ? 5 : Math.max(0.2, ecInfo.durationSec || 5);
      const validEcTrimEnd =
        !ecInfo.isImage && typeof ec.trimEnd === 'number' && ec.trimEnd > ecStart
          ? ec.trimEnd
          : null;
      const ecEnd =
        validEcTrimEnd !== null ? Math.min(ecNatDur, Number(validEcTrimEnd)) : ecNatDur;
      const ecSnippetDur = Math.max(0.2, Number((ecEnd - ecStart).toFixed(3)));
      const ecPlayDuration =
        ec.playDuration && ec.playDuration > 0
          ? Number(ec.playDuration)
          : ecSnippetDur;
      resolvedExtraClips.push({
        id: ec.id || `ec-${resolvedExtraClips.length}`,
        path: ecPath,
        info: ecInfo,
        transform: ecTransform,
        volume: ecInfo.isImage || pingPongMute ? 0 : resolvedShortVol,
        snippetDur: ecSnippetDur,
        playDuration: ecPlayDuration,
        trimStart: ecInfo.isImage ? null : ecStart > 0 || validEcTrimEnd !== null ? ecStart : null,
        trimEnd: ecInfo.isImage ? null : validEcTrimEnd,
        loopMode: resolvedShortLoopMode,
      });
    }
  }

  const resolvedEnhance = row.shortEnhance !== undefined && row.shortEnhance !== null ? row.shortEnhance : defaults.shortEnhance;

  const shortSchedule: RenderSpec['short'] = {
    slot: slots.short,
    enhance: resolvedEnhance,
    transitionType: resolvedTransitionType,
    transitionDuration: resolvedTransitionDur,
    intro: introClip,
    loop: {
      path: row.shortLoop,
      info: loopInfo,
      transform: loopTransform,
      volume: pingPongMute ? 0 : resolvedShortVol,
      playSec: longPlaySec,
      snippetDur: loopSnippetDur,
      playDuration: loopPlayDuration,
      trimStart: loopInfo.isImage ? null : loopStart,
      trimEnd: loopInfo.isImage ? null : loopEnd,
      loopMode: resolvedShortLoopMode,
    },
    extraClips: resolvedExtraClips.length > 0 ? resolvedExtraClips : undefined,
    multiMode: row.shortMultiMode === 'all-loop' ? 'all-loop' : 'last-loop',
    outro: outroClip,
  };

  // 6.5 三分屏 / 多格分屏 第 2 路副视频 (shortLoopRight)
  let shortRightSchedule: RenderSpec['shortRight'] = null;
  if ((layout === 'split3' || layout === 'grid') && slots.shortRight) {
    const rightFraming = {
      focusX: row.shortRightFraming?.focusX ?? defaults.shortFraming.focusX,
      focusY: row.shortRightFraming?.focusY ?? defaults.shortFraming.focusY,
      zoom: row.shortRightFraming?.zoom ?? defaults.shortFraming.zoom,
    };
    const rightPath = row.shortLoopRight || '';
    const rightIsImg = isMediaImage(rightPath, probeMap[rightPath]);
    const rightInfo = probeMap[rightPath] || { ...sharedShortFallback, path: rightPath, isImage: rightIsImg };
    if (!probeMap[rightPath] && rightPath) {
      warnings.push(`右副视频循环段尚未探测或文件丢失: ${rightPath}`);
    }

    const rightTransform = computeCover(
      { w: rightInfo.width, h: rightInfo.height },
      { w: slots.shortRight.w || 540, h: slots.shortRight.h },
      rightFraming
    );

    const rawRightStart = row.shortLoopRightStart ?? defaults.shortLoopStart ?? null;
    const rawRightEnd = row.shortLoopRightEnd ?? defaults.shortLoopEnd ?? null;
    const rightStartVal = typeof rawRightStart === 'number' && rawRightStart >= 0 ? rawRightStart : 0;
    const rightEnd =
      typeof rawRightEnd === 'number' && rawRightEnd > rightStartVal ? rawRightEnd : null;
    const rightStart = rightStartVal > 0 || rightEnd !== null ? rightStartVal : null;

    shortRightSchedule = {
      slot: slots.shortRight,
      enhance: resolvedEnhance,
      intro: null,
      loop: {
        path: rightPath,
        info: rightInfo,
        transform: rightTransform,
        volume: rightInfo.isImage || pingPongMute
          ? 0
          : row.shortRightVolume !== null &&
            row.shortRightVolume !== undefined &&
            row.shortRightVolume >= 0
          ? row.shortRightVolume
          : row.shortVolume !== null && row.shortVolume !== undefined && row.shortVolume >= 0
          ? row.shortVolume
          : defaults.shortVolume,
        trimStart: rightInfo.isImage ? null : rightStart,
        trimEnd: rightInfo.isImage ? null : rightEnd,
        loopMode: resolvedShortLoopMode,
      },
    };
  }

  // 6.6 自由切割多格分屏 (grid) 下第 3、第 4 及更多额外副视频格子
  let extraShorts: RenderSpec['extraShorts'] = undefined;
  if (layout === 'grid' && slots.gridCells && slots.gridCells.length > 0) {
    const cells = slots.gridCells;
    const longCell = cells.find((c) => c.role === 'long') || cells[0];
    const short1Cell =
      cells.find((c) => c.role === 'short1' && c.leafId !== longCell?.leafId) ||
      cells.find((c) => c.leafId !== longCell?.leafId) ||
      longCell;
    const short2Cell = cells.find(
      (c) =>
        c.role === 'short2' &&
        c.leafId !== longCell?.leafId &&
        c.leafId !== short1Cell?.leafId
    );
    const primaryIds = new Set(
      [longCell?.leafId, short1Cell?.leafId, short2Cell?.leafId].filter(Boolean) as string[]
    );
    const remainingCells = cells.filter((c) => !primaryIds.has(c.leafId));
    if (remainingCells.length > 0) {
      extraShorts = remainingCells.map((cell) => {
        let cellPath = '';
        let rawFraming = row.shortFraming;
        let rawVol = row.shortVolume;
        let trimStart = row.shortLoopStart ?? defaults.shortLoopStart ?? null;
        let trimEnd = row.shortLoopEnd ?? defaults.shortLoopEnd ?? null;

        if (cell.role === 'short3') {
          cellPath = row.shortLoop3 || '';
          rawFraming = row.short3Framing || row.shortFraming;
          rawVol = row.short3Volume ?? row.shortVolume;
          trimStart = row.shortLoop3Start ?? defaults.shortLoopStart ?? null;
          trimEnd = row.shortLoop3End ?? defaults.shortLoopEnd ?? null;
        } else if (cell.role === 'short4') {
          cellPath = row.shortLoop4 || '';
          rawFraming = row.short4Framing || row.shortFraming;
          rawVol = row.short4Volume ?? row.shortVolume;
          trimStart = row.shortLoop4Start ?? defaults.shortLoopStart ?? null;
          trimEnd = row.shortLoop4End ?? defaults.shortLoopEnd ?? null;
        } else if (cell.role === 'short5') {
          cellPath = row.shortLoop5 || '';
          rawFraming = row.short5Framing || row.shortFraming;
          rawVol = row.short5Volume ?? row.shortVolume;
          trimStart = row.shortLoop5Start ?? defaults.shortLoopStart ?? null;
          trimEnd = row.shortLoop5End ?? defaults.shortLoopEnd ?? null;
        } else if (cell.role === 'short2') {
          cellPath = row.shortLoopRight || '';
          rawFraming = row.shortRightFraming || row.shortFraming;
          rawVol = row.shortRightVolume ?? row.shortVolume;
          trimStart = row.shortLoopRightStart ?? defaults.shortLoopStart ?? null;
          trimEnd = row.shortLoopRightEnd ?? defaults.shortLoopEnd ?? null;
        } else {
          cellPath = row.shortLoop || '';
        }

        const cellFraming = {
          focusX: rawFraming?.focusX ?? defaults.shortFraming.focusX,
          focusY: rawFraming?.focusY ?? defaults.shortFraming.focusY,
          zoom: rawFraming?.zoom ?? defaults.shortFraming.zoom,
        };
        const cellIsImg = isMediaImage(cellPath, probeMap[cellPath]);
        const cellInfo = probeMap[cellPath] || { ...sharedShortFallback, path: cellPath, isImage: cellIsImg };
        const cellTransform = computeCover(
          { w: cellInfo.width, h: cellInfo.height },
          { w: cell.slot.w, h: cell.slot.h },
          cellFraming
        );
        const effVol =
          rawVol !== null && rawVol !== undefined && rawVol >= 0
            ? rawVol
            : row.shortVolume !== null && row.shortVolume !== undefined && row.shortVolume >= 0
            ? row.shortVolume
            : defaults.shortVolume;

        return {
          leafId: cell.leafId,
          role: cell.role,
          slot: cell.slot,
          enhance: resolvedEnhance,
          loop: {
            path: cellPath,
            info: cellInfo,
            transform: cellTransform,
            volume: cellInfo.isImage || pingPongMute ? 0 : effVol,
            trimStart:
              cellInfo.isImage
                ? null
                : (typeof trimStart === 'number' && trimStart > 0) ||
                  (typeof trimEnd === 'number' && trimEnd > (trimStart ?? 0))
                ? Math.max(0, trimStart ?? 0)
                : null,
            trimEnd:
              cellInfo.isImage
                ? null
                : typeof trimEnd === 'number' && trimEnd > Math.max(0, trimStart ?? 0)
                ? trimEnd
                : null,
            loopMode: resolvedShortLoopMode,
          },
        };
      });
    }
  }

  // 7. 配乐
  let bgmSpec: { path: string; volume: number } | null = null;
  if (row.bgm) {
    bgmSpec = {
      path: row.bgm,
      volume:
        row.bgmVolume !== null && row.bgmVolume !== undefined && row.bgmVolume >= 0
          ? row.bgmVolume
          : defaults.bgmVolume,
    };
  }

  // 8. 图层与文案插值（优先使用任务专属独立覆层 customLayers，未定制则跟随 preset.layers）
  const resolvedLayers: RenderSpec['layers'] = [];
  const layersSource = getRowLayers(row, preset.layers);
  for (const layer of layersSource) {
    if (!layer.enabled) continue;
    const start = Math.max(0, layer.start);
    if (start >= duration) continue;

    const end =
      layer.end === null ? duration : Math.min(duration, Math.max(start, layer.end));

    let textVal = '';
    if (layer.type === 'waCard') {
      textVal = layer.fixedText
        ? layer.defaultText
        : row.texts[layer.slot] !== undefined && row.texts[layer.slot] !== ''
        ? row.texts[layer.slot]
        : layer.defaultText;
    } else if (layer.type === 'textCard') {
      textVal = layer.fixedText
        ? layer.defaultText
        : row.texts[layer.slot] !== undefined && row.texts[layer.slot] !== ''
        ? row.texts[layer.slot]
        : layer.defaultText;
    }

    resolvedLayers.push({
      ...layer,
      y: resolveLayerY(layer as any, rowSplitPx, defaultSplitPx, totalH),
      start,
      end,
      text: textVal,
    });
  }

  // 9. 输出文件名解析（index = 表格行号，从 1 开始）
  const baseName = resolveBaseName(
    row.exportName,
    project.naming,
    defaults.exportNamePattern,
    {
      index,
      id: row.id,
      title: row.texts.title || '',
      longVideoPath: row.longVideo,
      presetName: preset.name,
      layout,
      canvasRatio: effectiveCanvasRatio,
      tabName: matchedTab?.name || '',
    },
    options
  );

  const outputPath = joinPath(project.outputDir, `${baseName}.mp4`);

  let duetSpec: RenderSpec['duet'] = null;
  if (layout === 'duet') {
    const swap = Boolean(row.duetSwapVideos);
    let bgSource: 'left' | 'right' | 'color';
    if (row.duetBgSource === 'color') {
      bgSource = 'color';
    } else if (row.duetBgSource === 'sub') {
      bgSource = swap ? 'left' : 'right';
    } else if (row.duetBgSource === 'left') {
      bgSource = 'left';
    } else if (row.duetBgSource === 'right') {
      bgSource = 'right';
    } else {
      // 默认跟随主视频 ('main' 或 null/undefined):
      // 未对调(swap=false): 主视频居左 -> 'left'
      // 已对调(swap=true): 主视频居右 -> 'right'
      bgSource = swap ? 'right' : 'left';
    }

    const rawBgColor = (row.duetBgColor || '#000000').trim();
    const bgColor = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(rawBgColor) ? rawBgColor : '#000000';

    duetSpec = {
      bgSource,
      bgColor,
      windowY: slots.long.y,
      windowH: slots.long.h,
      splitX: (row.duetSplitX ?? 0.5),
      swapVideos: swap,
    };
  }

  let gridWindowSpec: RenderSpec['gridWindow'] = null;
  if (gridWin) {
    const rawGridBg = (row.duetBgColor || '#000000').trim();
    gridWindowSpec = {
      y: gridWin.y,
      h: gridWin.h,
      bgSource: row.duetBgSource === 'color' ? 'color' : 'long',
      bgColor: /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(rawGridBg) ? rawGridBg : '#000000',
    };
  }

  // 旧版「全屏 Hook（截正文前 N 秒）」已由「时序分段」取代，不再生效
  const rawHookEnabled = false;
  const hookDuration = 3.0;
  const hookTransition: 'smooth' | 'cut' = 'smooth';
  const hookTransDuration = 0.4;
  const hookMuteBase = true;

  let pipSpec: RenderSpec['pip'] = null;
  if (layout === 'pip') {
    pipSpec = {
      x: rawPipX,
      y: rawPipY,
      w: rawPipW,
      h: rawPipH,
      borderWidth: Math.max(0, Math.min(32, Math.round(row.pipBorderWidth ?? 0))),
      borderColor: row.pipBorderColor || '#ffffff',
      swapVideos: !!row.pipSwapVideos,
      hookEnabled: rawHookEnabled,
      hookDuration,
      hookTransition,
      hookTransDuration,
      hookMuteBase,
    };
  }

  const fullscreenHookSpec: RenderSpec['fullscreenHook'] = null;

  // 时序分段：开场 / 收尾 全屏段（仅画中画 / 上下双分屏；画中画互换主副时副视频本身就是全屏，无需此功能）
  let stageFx: RenderSpec['stageFx'] = null;
  if (isStageLayoutSupported(layout) && !(layout === 'pip' && row.pipSwapVideos)) {
    const introMode = row.introStage ?? defaults.introStage ?? 'slot';
    const outroMode = row.outroStage ?? defaults.outroStage ?? 'slot';
    const sync = (row.stageFramingSync ?? defaults.stageFramingSync ?? true) !== false;
    const transition = (row.stageTransition ?? defaults.stageTransition ?? 'zoom') as StageTransition;
    const transDur = Math.max(0.1, Math.min(2, Number(row.stageTransDuration ?? defaults.stageTransDuration ?? 0.5)));
    const slotRect =
      layout === 'pip'
        ? { x: rawPipX, y: rawPipY, w: rawPipW, h: rawPipH }
        : {
            x: slots.short.x ?? 0,
            y: slots.short.y,
            w: slots.short.w || totalW,
            h: slots.short.h,
          };
    const pickFraming = (f?: { focusX?: number | null; focusY?: number | null; zoom?: number | null }) =>
      sync
        ? shortFraming
        : {
            focusX: f?.focusX ?? shortFraming.focusX,
            focusY: f?.focusY ?? shortFraming.focusY,
            zoom: f?.zoom ?? shortFraming.zoom,
          };

    const introSeg =
      introMode === 'fullscreen' && introClip
        ? {
            kind: 'intro' as const,
            path: introClip.path,
            info: introClip.info,
            transform: computeCover(
              { w: introClip.info.width, h: introClip.info.height },
              { w: totalW, h: totalH },
              pickFraming(row.introFraming)
            ),
            start: 0,
            end: introClip.playSec,
            srcStart: introClip.trimStart ?? 0,
            transition,
            transDur,
            slotRect,
          }
        : null;
    const outroSeg =
      outroMode === 'fullscreen' && outroClip
        ? {
            kind: 'outro' as const,
            path: outroClip.path,
            info: outroClip.info,
            transform: computeCover(
              { w: outroClip.info.width, h: outroClip.info.height },
              { w: totalW, h: totalH },
              pickFraming(row.outroFraming)
            ),
            start: Number(Math.max(0, duration - outroClip.playSec).toFixed(3)),
            end: duration,
            srcStart: outroClip.trimStart ?? 0,
            transition,
            transDur,
            slotRect,
          }
        : null;
    if (introSeg || outroSeg) stageFx = { intro: introSeg, outro: outroSeg };
  }

  return {
    rowId: row.id,
    layout,
    canvasRatio: effectiveCanvasRatio,
    width: totalW,
    height: totalH,
    fps: project.fps || 30,
    duration,
    long: {
      ...longClip,
      speed: effectiveLongSpeed,
      autoCappedThreeMin,
    },
    short: shortSchedule,
    shortRight: shortRightSchedule,
    extraShorts,
    gridCells: slots.gridCells,
    gridWindow: gridWindowSpec,
    gridSplitLines: slots.gridSplitLines,
    duet: duetSpec,
    pip: pipSpec,
    fullscreenHook: fullscreenHookSpec,
    stageFx,
    splitFeather,
    bgm: bgmSpec,
    layers: resolvedLayers,
    outputPath,
    warnings,
  };
}
