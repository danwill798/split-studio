import { nanoid } from 'nanoid';
import { Project, Row, Preset, TabLayout } from './types.js';
import { BUILTIN_PRESETS, DEFAULT_PROJECT_DEFAULTS, DEFAULT_WATERMARKS, createEmptyRow } from './defaults.js';
import { DEFAULT_NAMING, cleanTitleFromFilename, hasRawFilenameArtifacts } from './naming.js';
import { collectActiveTracePrefixes } from './watermark-trace.js';
import { migrateLegacyWaLayer } from './wa-card.js';
import { normalizeGridTree } from './layout.js';
import { parseRuns, serializeRuns } from './rich-runs.js';

const VALID_TAB_LAYOUTS: TabLayout[] = ['single', 'split2', 'split3', 'duet', 'pip', 'grid'];

let cachedBuiltinSampleTitles: Set<string> | null = null;
function getBuiltinSampleTitleSet(): Set<string> {
  if (cachedBuiltinSampleTitles) return cachedBuiltinSampleTitles;
  const set = new Set<string>([
    '标题文案展示区',
    '在这里输入标题',
    '在此输入文字内容',
    '主标题',
  ]);
  for (const p of BUILTIN_PRESETS) {
    for (const l of p.layers || []) {
      if (l && l.type === 'textCard' && typeof l.defaultText === 'string' && l.defaultText.trim()) {
        set.add(l.defaultText.trim());
      }
    }
  }
  cachedBuiltinSampleTitles = set;
  return set;
}

function isTitleTextLayer(l: any): boolean {
  if (!l || l.type !== 'textCard') return false;
  return l.slot === 'title' || l.id === 'layer-title' || /^layer-title/i.test(String(l.id || ''));
}

function normalizeTitleCompare(s: string): string {
  return s
    .trim()
    .replace(/[？?！!。.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * 从视频文件名及现有标题文本恢复完整标题：
 * 1. 先清理现有标题中残留的后缀/前缀序号与扩展名（如 "-2"、"007_"、".mp4"）
 * 2. 若现有标题为空或属于错删了自然开头的数字（如源视频是 "3 Truths..." 而标题被历史版本误裁成 "Truths..."），则用视频源名重新完整还原
 */
export function recoverRowTitleFromVideo(
  currentTitle: string,
  longVideo?: string,
  tracePrefixes?: string[]
): string {
  const rule = tracePrefixes && tracePrefixes.length > 0 ? { tracePrefixes } : undefined;
  let cleaned = String(currentTitle || '');
  if (cleaned && hasRawFilenameArtifacts(cleaned, tracePrefixes)) {
    cleaned = cleanTitleFromFilename(cleaned, rule) || cleaned;
  }
  if (!longVideo) return cleaned;
  const fromVideo = cleanTitleFromFilename(longVideo, rule);
  if (!fromVideo) return cleaned;

  const trimmed = cleaned.trim();
  if (!trimmed) return fromVideo;

  const videoWithoutLeadingDigits = fromVideo.replace(/^\d+\s+/, '');
  if (
    videoWithoutLeadingDigits !== fromVideo &&
    normalizeTitleCompare(videoWithoutLeadingDigits) === normalizeTitleCompare(trimmed)
  ) {
    return fromVideo;
  }

  return cleaned;
}

/**
 * 归一化入出点截取范围 [start, end]：
 * 当 end <= 0 或 end <= start 时视为“未设置截取终点”(null)，
 * 若 start == 0 且 end == null，则 start 也归为 null，避免 `0 ?? duration` 把截取终点误判为 0s 导致副视频卡死首帧。
 */
function normalizeTrimPair(rawStart: any, rawEnd: any): [number | null, number | null] {
  const s = typeof rawStart === 'number' && Number.isFinite(rawStart) && rawStart >= 0 ? rawStart : null;
  const startVal = s ?? 0;
  const e =
    typeof rawEnd === 'number' && Number.isFinite(rawEnd) && rawEnd > 0 && rawEnd > startVal
      ? rawEnd
      : null;
  const finalStart = s !== null && (s > 0 || e !== null) ? s : null;
  return [finalStart, e];
}

const RICH_TAG_TOKEN_RE = /\[(\/?)(color|c|bg|mark|size|b|i|u|s)(?:=([^\]]*))?\]/gi;

/**
 * 清理真正损坏的富文本 BBCode（未闭合、孤立闭合或冗余套叠同类 color/c 标签）：
 * - 合法成对的多段富文本（包括 3 段、5 段及以上 [color=...]/[c=...]/[size=...]/[mark=...] 等）原样保留。
 * - 存在未闭合/孤立标签时，仅剥离孤立的损坏标签 Token，保留其余成对合法样式。
 * - 若仍存在连续重复嵌套的同源 color/c 标签（如 [color=#f00][color=#0f0]...[/color][/color]），用 parseRuns/serializeRuns 规范化。
 */
export function sanitizeCorruptedRichText(raw: string): string {
  if (!raw || !raw.includes('[')) return raw;

  interface RichTagToken {
    start: number;
    end: number;
    tag: string;
    isClose: boolean;
  }

  const tokens: RichTagToken[] = [];
  RICH_TAG_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = RICH_TAG_TOKEN_RE.exec(raw)) !== null) {
    tokens.push({
      start: m.index,
      end: RICH_TAG_TOKEN_RE.lastIndex,
      tag: m[2].toLowerCase(),
      isClose: Boolean(m[1]),
    });
  }

  const hasRedundantNesting =
    /(?:\[(?:color|c)=[^\]]+\]\s*){2,}/i.test(raw) ||
    /\[\/(?:color|c)\]\s*\[\/(?:color|c)\]/i.test(raw);

  if (tokens.length === 0) {
    return raw;
  }

  const matched = new Array<boolean>(tokens.length).fill(false);
  const stacks = new Map<string, number[]>();

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!t.isClose) {
      let stack = stacks.get(t.tag);
      if (!stack) {
        stack = [];
        stacks.set(t.tag, stack);
      }
      stack.push(i);
    } else {
      const stack = stacks.get(t.tag);
      if (stack && stack.length > 0) {
        const openIdx = stack.pop()!;
        matched[openIdx] = true;
        matched[i] = true;
      }
    }
  }

  const hasUnmatched = matched.some((ok) => !ok);
  if (!hasUnmatched && !hasRedundantNesting) {
    return raw;
  }

  let cleaned = raw;
  if (hasUnmatched) {
    let out = '';
    let cursor = 0;
    for (let i = 0; i < tokens.length; i++) {
      if (!matched[i]) {
        out += raw.slice(cursor, tokens[i].start);
        cursor = tokens[i].end;
      }
    }
    out += raw.slice(cursor);
    cleaned = out;
  }

  if (
    hasRedundantNesting ||
    /(?:\[(?:color|c)=[^\]]+\]\s*){2,}/i.test(cleaned) ||
    /\[\/(?:color|c)\]\s*\[\/(?:color|c)\]/i.test(cleaned)
  ) {
    return serializeRuns(parseRuns(cleaned));
  }

  return cleaned;
}

/**
 * 归一化旧版贴纸或媒体图层：统一转为标准 MediaLayer（按素材路径放入覆层）
 */
export function normalizeLegacyLayer(raw: any): any {
  const l: any = migrateLegacyWaLayer(raw);
  if (!l || typeof l !== 'object') return l;

  if (l.type === 'sticker' || l.type === 'media') {
    let src = typeof l.src === 'string' ? l.src.trim() : '';
    if (!src && typeof l.stickerId === 'string' && l.stickerId.trim()) {
      src = `public/stickers/${l.stickerId.trim()}.png`;
    } else if (src.startsWith('/stickers/')) {
      src = `public${src}`;
    }
    const { stickerId: _removedStickerId, ...rest } = l;
    return {
      ...rest,
      type: 'media',
      src,
      fit: rest.fit || 'contain',
      blendMode: rest.blendMode || 'source-over',
    };
  }

  if (l.type === 'textCard' && typeof l.defaultText === 'string') {
    let txt = sanitizeCorruptedRichText(l.defaultText);
    if (isTitleTextLayer(l) && hasRawFilenameArtifacts(txt)) {
      txt = cleanTitleFromFilename(txt) || txt;
    }
    return { ...l, defaultText: txt };
  }

  return l;
}

/**
 * 健壮的工程数据清理、校验与多版本向前兼容迁移函数 (Sanitize & Migrate)
 * 无论用户导入的是旧版工程、手工修改过的 JSON、还是缺少某些新字段的配置文件，
 * 都能自动补齐默认值、修复字段类型，确保 100% 稳定载入且不丢失用户已配置的数据。
 */
export function sanitizeAndMigrateProject(
  raw: any,
  options?: { extraTracePrefixes?: string[] }
): Project {
  if (!raw || typeof raw !== 'object') {
    throw new Error('无效的工程配置文件：内容必须为 JSON 对象！');
  }

  // 1. 基础工程元数据
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : '未命名工程';
  const outputDir = typeof raw.outputDir === 'string' ? raw.outputDir : '';
  const width = typeof raw.width === 'number' && raw.width > 0 ? raw.width : 1080;
  const height = typeof raw.height === 'number' && raw.height > 0 ? raw.height : 1920;
  const fps = typeof raw.fps === 'number' && raw.fps > 0 ? raw.fps : 30;

  // 2. 默认值与水印
  const rawDefaults = raw.defaults && typeof raw.defaults === 'object' ? raw.defaults : {};
  const [defIntroStart, defIntroEnd] = normalizeTrimPair(rawDefaults.shortIntroStart, rawDefaults.shortIntroEnd);
  const [defLoopStart, defLoopEnd] = normalizeTrimPair(rawDefaults.shortLoopStart, rawDefaults.shortLoopEnd);
  const defaults = {
    ...DEFAULT_PROJECT_DEFAULTS,
    ...rawDefaults,
    shortIntroStart: defIntroStart,
    shortIntroEnd: defIntroEnd,
    shortLoopStart: defLoopStart,
    shortLoopEnd: defLoopEnd,
  };

  const watermarks = Array.isArray(raw.watermarks)
    ? raw.watermarks
    : JSON.parse(JSON.stringify(DEFAULT_WATERMARKS));
  const tracePrefixes = Array.from(
    new Set([
      ...collectActiveTracePrefixes(watermarks),
      ...(Array.isArray(options?.extraTracePrefixes) ? options!.extraTracePrefixes : []),
    ])
  );
  const traceTitleRule = tracePrefixes.length > 0 ? { tracePrefixes } : undefined;

  const naming = {
    ...DEFAULT_NAMING,
    ...(raw.naming && typeof raw.naming === 'object' ? raw.naming : {}),
  };

  // 3. 标签页与行数据迁移 (兼容旧版只有 rows 的工程)
  let rawTabs: any[] = [];
  if (Array.isArray(raw.tabs) && raw.tabs.length > 0) {
    rawTabs = raw.tabs;
  } else if (Array.isArray(raw.rows) && raw.rows.length > 0) {
    rawTabs = [{ id: 'tab-default', name: '批次1', rows: raw.rows }];
  } else {
    rawTabs = [{ id: 'tab-default', name: '批次1', rows: [createEmptyRow()] }];
  }

  const cleanTabs = rawTabs.map((tab: any, tabIdx: number) => {
    const tabId = typeof tab.id === 'string' && tab.id.trim() ? tab.id.trim() : `tab-${nanoid(6)}`;
    const tabName = typeof tab.name === 'string' && tab.name.trim() ? tab.name.trim() : `批次${tabIdx + 1}`;
    const tabLayout: TabLayout = VALID_TAB_LAYOUTS.includes(tab.layout) ? tab.layout : 'split2';
    const rawRows = Array.isArray(tab.rows) ? tab.rows : [];

    const cleanRows: Row[] = rawRows.map((row: any, rowIdx: number) => {
      // 兼容上方视频/下方视频方向别名 (topVideo -> longVideo, bottomVideo -> shortLoop)
      const longVideo = String(row.longVideo || row.topVideo || row.upperVideo || '').trim();
      const shortLoop = String(row.shortLoop || row.bottomVideo || row.lowerVideo || '').trim();
      const shortIntro = String(row.shortIntro || row.introVideo || '').trim();
      const shortOutro = String(row.shortOutro || row.outroVideo || '').trim();
      const shortLoopRight = String(row.shortLoopRight || '').trim();

      // 文本插槽
      const texts: Record<string, string> = {
        title: '',
        invite: '',
      };
      if (row.texts && typeof row.texts === 'object') {
        for (const [k, v] of Object.entries(row.texts)) {
          if (v !== undefined && v !== null) {
            let str = sanitizeCorruptedRichText(String(v));
            // 自动清洗标题中残留的开头序号（如 007_）、后缀序号（如 -2）、已开启的溯源前缀或结尾扩展名
            if (k === 'title') {
              str = recoverRowTitleFromVideo(str, longVideo, tracePrefixes);
            }
            texts[k] = str;
          }
        }
      }

      const sampleTitles = getBuiltinSampleTitleSet();
      let recoveredLayerTitle = '';
      const cleanCustomLayers = Array.isArray(row.customLayers)
        ? row.customLayers
            .filter((rawLayer: any) => rawLayer && typeof rawLayer === 'object')
            .map((rawLayer: any) => normalizeLegacyLayer(rawLayer))
            .filter((layer: any) => layer && typeof layer === 'object' && typeof layer.type === 'string')
            .map((layer: any) => {
              if (
                isTitleTextLayer(layer) &&
                typeof layer.defaultText === 'string' &&
                layer.defaultText.trim() &&
                !sampleTitles.has(layer.defaultText.trim())
              ) {
                const recovered = recoverRowTitleFromVideo(
                  layer.defaultText,
                  longVideo,
                  tracePrefixes
                );
                if (recovered && !recoveredLayerTitle) recoveredLayerTitle = recovered;
                if (recovered !== layer.defaultText) {
                  return { ...layer, defaultText: recovered };
                }
              }
              return layer;
            })
        : undefined;

      if (!texts.title.trim()) {
        if (recoveredLayerTitle) {
          texts.title = recoveredLayerTitle;
        } else if (longVideo) {
          texts.title = cleanTitleFromFilename(longVideo, traceTitleRule);
        }
      }

      // 取景参数
      const longFraming = {
        focusX: typeof row.longFraming?.focusX === 'number' ? row.longFraming.focusX : null,
        focusY: typeof row.longFraming?.focusY === 'number' ? row.longFraming.focusY : null,
        zoom: typeof row.longFraming?.zoom === 'number' ? row.longFraming.zoom : null,
      };

      const shortFraming = {
        focusX: typeof row.shortFraming?.focusX === 'number' ? row.shortFraming.focusX : null,
        focusY: typeof row.shortFraming?.focusY === 'number' ? row.shortFraming.focusY : null,
        zoom: typeof row.shortFraming?.zoom === 'number' ? row.shortFraming.zoom : null,
      };

      const shortRightFraming = {
        focusX: typeof row.shortRightFraming?.focusX === 'number' ? row.shortRightFraming.focusX : null,
        focusY: typeof row.shortRightFraming?.focusY === 'number' ? row.shortRightFraming.focusY : null,
        zoom: typeof row.shortRightFraming?.zoom === 'number' ? row.shortRightFraming.zoom : null,
      };

      const rawExportName = typeof row.exportName === 'string' ? row.exportName : '';
      const cleanExportName =
        rawExportName && hasRawFilenameArtifacts(rawExportName)
          ? cleanTitleFromFilename(rawExportName) || rawExportName
          : rawExportName;

      const [longVideoStart, longVideoEnd] = normalizeTrimPair(
        row.longVideoStart ?? row.longStart,
        row.longVideoEnd ?? row.longEnd
      );
      const [shortIntroStart, shortIntroEnd] = normalizeTrimPair(row.shortIntroStart, row.shortIntroEnd);
      const [shortOutroStart, shortOutroEnd] = normalizeTrimPair(row.shortOutroStart, row.shortOutroEnd);
      const [shortLoopStart, shortLoopEnd] = normalizeTrimPair(row.shortLoopStart, row.shortLoopEnd);
      const [shortLoopRightStart, shortLoopRightEnd] = normalizeTrimPair(
        row.shortLoopRightStart,
        row.shortLoopRightEnd
      );
      const [shortLoop3Start, shortLoop3End] = normalizeTrimPair(row.shortLoop3Start, row.shortLoop3End);
      const [shortLoop4Start, shortLoop4End] = normalizeTrimPair(row.shortLoop4Start, row.shortLoop4End);
      const [shortLoop5Start, shortLoop5End] = normalizeTrimPair(row.shortLoop5Start, row.shortLoop5End);
      const [shortLoop6Start, shortLoop6End] = normalizeTrimPair(row.shortLoop6Start, row.shortLoop6End);
      const [shortLoop7Start, shortLoop7End] = normalizeTrimPair(row.shortLoop7Start, row.shortLoop7End);
      const [shortLoop8Start, shortLoop8End] = normalizeTrimPair(row.shortLoop8Start, row.shortLoop8End);
      const [shortLoop9Start, shortLoop9End] = normalizeTrimPair(row.shortLoop9Start, row.shortLoop9End);

      const cleanRow: Row = {
        ...row,
        id: typeof row.id === 'string' && row.id ? row.id : `row-${nanoid(6)}`,
        exportName: cleanExportName,
        longVideo,
        longVideoStart,
        longVideoEnd,
        longPosition: row.longPosition === 'bottom' ? 'bottom' : row.longPosition === 'top' ? 'top' : null,
        longFraming,
        longVolume: typeof row.longVolume === 'number' && row.longVolume >= 0 ? row.longVolume : null,
        enableIntroOutro: typeof row.enableIntroOutro === 'boolean' ? row.enableIntroOutro : null,
        enableIntro: typeof row.enableIntro === 'boolean' ? row.enableIntro : null,
        enableOutro: typeof row.enableOutro === 'boolean' ? row.enableOutro : null,
        shortIntro,
        shortIntroStart,
        shortIntroEnd,
        shortOutro,
        shortOutroStart,
        shortOutroEnd,
        // 未单独设置时保持 null，跟随全局默认「开场音量」（默认 100%）；之前写死 1.0 会让修改全局默认对老任务失效
        shortIntroOutroVolume: typeof row.shortIntroOutroVolume === 'number' && row.shortIntroOutroVolume >= 0 ? row.shortIntroOutroVolume : null,
        shortLoop,
        shortLoopMode: row.shortLoopMode === 'pingpong' ? 'pingpong' : row.shortLoopMode === 'forward' ? 'forward' : null,
        shortLoopStart,
        shortLoopEnd,
        longPlayDuration:
          typeof row.longPlayDuration === 'number' && row.longPlayDuration > 0
            ? row.longPlayDuration
            : null,
        longExtraClips: Array.isArray(row.longExtraClips)
          ? row.longExtraClips
              .filter((c: any) => c && typeof c.path === 'string' && c.path.trim())
              .map((c: any, idx: number) => {
                const [ecStart, ecEnd] = normalizeTrimPair(c.trimStart, c.trimEnd);
                return {
                  id: typeof c.id === 'string' && c.id ? c.id : `lc-${idx}-${nanoid(4)}`,
                  path: String(c.path).trim(),
                  trimStart: ecStart,
                  trimEnd: ecEnd,
                  playDuration:
                    typeof c.playDuration === 'number' && c.playDuration > 0 ? c.playDuration : null,
                };
              })
          : null,
        longMultiMode:
          row.longMultiMode === 'all-loop'
            ? 'all-loop'
            : row.longMultiMode === 'last-loop'
            ? 'last-loop'
            : null,
        longTransitionType:
          row.longTransitionType === 'fade' || row.longTransitionType === 'none'
            ? row.longTransitionType
            : null,
        longTransitionDuration:
          typeof row.longTransitionDuration === 'number' && row.longTransitionDuration > 0
            ? row.longTransitionDuration
            : null,
        shortExtraClips: Array.isArray(row.shortExtraClips)
          ? row.shortExtraClips
              .filter((c: any) => c && typeof c.path === 'string' && c.path.trim())
              .map((c: any, idx: number) => {
                const [ecStart, ecEnd] = normalizeTrimPair(c.trimStart, c.trimEnd);
                return {
                  id: typeof c.id === 'string' && c.id ? c.id : `sc-${idx}-${nanoid(4)}`,
                  path: String(c.path).trim(),
                  trimStart: ecStart,
                  trimEnd: ecEnd,
                  playDuration: typeof c.playDuration === 'number' && c.playDuration > 0 ? c.playDuration : null,
                };
              })
          : null,
        shortMultiMode: row.shortMultiMode === 'all-loop' ? 'all-loop' : row.shortMultiMode === 'last-loop' ? 'last-loop' : null,
        shortFraming,
        shortVolume: typeof row.shortVolume === 'number' && row.shortVolume >= 0 ? row.shortVolume : null,
        shortLoopRight,
        shortLoopRightStart,
        shortLoopRightEnd,
        shortRightFraming,
        shortRightVolume: typeof row.shortRightVolume === 'number' && row.shortRightVolume >= 0 ? row.shortRightVolume : null,
        shortLoop3Start,
        shortLoop3End,
        shortLoop4Start,
        shortLoop4End,
        shortLoop5Start,
        shortLoop5End,
        shortLoop6Start,
        shortLoop6End,
        shortLoop7Start,
        shortLoop7End,
        shortLoop8Start,
        shortLoop8End,
        shortLoop9Start,
        shortLoop9End,
        layout: VALID_TAB_LAYOUTS.includes(row.layout) ? row.layout : null,
        gridLayout: row.gridLayout ? normalizeGridTree(row.gridLayout) : null,
        gridPresetId:
          typeof row.gridPresetId === 'string' && row.gridPresetId.trim()
            ? row.gridPresetId.trim()
            : null,
        duetBgSource:
          row.duetBgSource === 'sub'
            ? 'sub'
            : row.duetBgSource === 'color'
            ? 'color'
            : row.duetBgSource === 'left'
            ? 'left'
            : row.duetBgSource === 'right'
            ? 'right'
            : 'main',
        duetBgColor: typeof row.duetBgColor === 'string' ? row.duetBgColor : null,
        duetWindowY: typeof row.duetWindowY === 'number' ? row.duetWindowY : null,
        duetWindowH: typeof row.duetWindowH === 'number' ? row.duetWindowH : null,
        gridWindowY: typeof row.gridWindowY === 'number' ? row.gridWindowY : null,
        gridWindowH: typeof row.gridWindowH === 'number' ? row.gridWindowH : null,
        duetSplitX: typeof row.duetSplitX === 'number' ? row.duetSplitX : null,
        duetSwapVideos: typeof row.duetSwapVideos === 'boolean' ? row.duetSwapVideos : null,
        pipX: typeof row.pipX === 'number' ? row.pipX : null,
        pipY: typeof row.pipY === 'number' ? row.pipY : null,
        pipW: typeof row.pipW === 'number' ? row.pipW : null,
        pipH: typeof row.pipH === 'number' ? row.pipH : null,
        pipBorderWidth: typeof row.pipBorderWidth === 'number' ? row.pipBorderWidth : null,
        pipBorderColor: typeof row.pipBorderColor === 'string' ? row.pipBorderColor : null,
        pipSwapVideos: typeof row.pipSwapVideos === 'boolean' ? row.pipSwapVideos : null,
        pipHookEnabled: typeof row.pipHookEnabled === 'boolean' ? row.pipHookEnabled : null,
        pipHookDuration: typeof row.pipHookDuration === 'number' ? row.pipHookDuration : null,
        pipHookTransition: row.pipHookTransition === 'cut' || row.pipHookTransition === 'smooth' ? row.pipHookTransition : null,
        pipHookTransDuration: typeof row.pipHookTransDuration === 'number' ? row.pipHookTransDuration : null,
        pipHookMuteBase: typeof row.pipHookMuteBase === 'boolean' ? row.pipHookMuteBase : null,
        bgm: typeof row.bgm === 'string' ? row.bgm : '',
        bgmVolume: typeof row.bgmVolume === 'number' && row.bgmVolume >= 0 ? row.bgmVolume : null,
        presetId:
          typeof row.presetId === 'string' &&
          row.presetId &&
          !['grid-3-rows', 'grid-4-top1-bot3', 'grid', 'split3', 'duet', 'pip'].includes(row.presetId)
            ? row.presetId
            : null,
        texts,
        duration: typeof row.duration === 'number' && row.duration > 0 ? row.duration : null,
        splitY: typeof row.splitY === 'number' && row.splitY >= 0.1 && row.splitY <= 0.9 ? row.splitY : null,
        splitFeather: typeof row.splitFeather === 'number' && row.splitFeather >= 0 ? row.splitFeather : null,
        customLayers: cleanCustomLayers,
      };

      return cleanRow;
    });

    return {
      ...tab,
      id: tabId,
      name: tabName,
      layout: tabLayout,
      gridLayout: tab.gridLayout ? normalizeGridTree(tab.gridLayout) : null,
      rows: cleanRows.length > 0 ? cleanRows : [createEmptyRow()],
      columnVisibility: tab.columnVisibility && typeof tab.columnVisibility === 'object' ? tab.columnVisibility : undefined,
      mediaPools: tab.mediaPools && typeof tab.mediaPools === 'object' ? tab.mediaPools : undefined,
      randomAssignConfig:
        tab.randomAssignConfig && typeof tab.randomAssignConfig === 'object'
          ? tab.randomAssignConfig
          : undefined,
    };
  });

  const activeTabId =
    typeof raw.activeTabId === 'string' && cleanTabs.some((t: any) => t.id === raw.activeTabId)
      ? raw.activeTabId
      : cleanTabs[0].id;

  const customGridPresets = Array.isArray(raw.customGridPresets)
    ? raw.customGridPresets
        .filter((preset: any) => preset && typeof preset === 'object')
        .map((preset: any) => ({
          ...preset,
          id: typeof preset.id === 'string' && preset.id ? preset.id : `grid-${nanoid(6)}`,
          name: typeof preset.name === 'string' && preset.name ? preset.name : '自定义分屏',
          tree: normalizeGridTree(preset.tree),
        }))
    : undefined;

  return {
    version: typeof raw.version === 'number' ? raw.version : 1,
    name,
    outputDir,
    width,
    height,
    fps,
    defaults,
    watermarks,
    naming,
    tabs: cleanTabs,
    activeTabId,
    ...(customGridPresets ? { customGridPresets } : {}),
  };
}
