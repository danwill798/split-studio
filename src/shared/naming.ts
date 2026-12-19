import type { NamingSettings } from './types.js';
import { stripTraceTagsFromTitleEdges } from './watermark-trace.js';

const KNOWN_MEDIA_EXT_RE =
  /\.(?:mp4|mov|mkv|webm|avi|flv|wmv|m4v|mpg|mpeg|ts|3gp|mp3|wav|aac|m4a|flac|ogg|wma|srt|vtt|ass|lrc|txt|png|jpe?g|webp|gif|bmp|part)$/i;

export function getBasenameWithoutExt(filePath: string): string {
  if (!filePath) return '';
  // 清理首尾不可见字符（BOM/零宽字符）与外层成对引号（保留标题内部末尾的闭合引号，如 ..."Father” ）
  const trimmed = filePath
    .replace(/[\uFEFF\u200B-\u200D\u2060]/g, '')
    .trim()
    .replace(/^(["'“”‘’]+)(.+?)(["'“”‘’]+)$/, '$2')
    .trim();
  if (!trimmed) return '';

  const isPathLike = /[\\/]/.test(trimmed) || /^[a-zA-Z]:/.test(trimmed);
  const clean = trimmed.replace(/\\/g, '/');
  let filename = (isPathLike ? clean.split('/').pop() : clean) || '';

  // 循环剥离末尾所有已知音视频/字幕扩展名（兼容 .mp4.mp4 或 .part.mp4 等双重后缀）
  while (KNOWN_MEDIA_EXT_RE.test(filename)) {
    filename = filename.replace(KNOWN_MEDIA_EXT_RE, '');
  }

  // 若是路径且仍有无空格的短扩展名（如自定义后缀），剥离最后一层
  if (isPathLike) {
    filename = filename.replace(/\.[a-zA-Z0-9]{1,5}$/, '');
  }
  return filename.trim();
}

// 常见英文连字符复合词后缀，用于保护 "3-Step Guide"、"5-Minute Prayer"、"7-Day Fast" 等自然标题不被误当作序号前缀
const COMPOUND_HYPHEN_SUFFIX_RE =
  /^(?:step|steps|minute|minutes|min|mins|second|seconds|sec|secs|hour|hours|hr|hrs|day|days|week|weeks|month|months|year|years|part|parts|point|points|way|ways|thing|things|rule|rules|habit|habits|sign|signs|truth|truths|secret|secrets|reason|reasons|lesson|lessons|fold|time|times|word|words|verse|verses|key|keys|pillar|pillars|level|levels|star|stars|pack|figure|figures|person|sided|tier|pieces?|bit|page|pages|foot|feet|inch|inches|mile|miles|pound|pounds|percent|phase|stage|act|chapter|book)\b/i;

// 常见经文/篇章/型号前缀，避免将 "John 3-16"、"COVID-19"、"Part-2" 的后缀数字误当成重复副本序号
const PRESERVED_SUFFIX_HEAD_RE =
  /(?:\b(?:covid|part|pt|vol|volume|chapter|ch|ep|episode|step|day|week|verse|psalm|psalms|john|luke|mark|matthew|acts|romans|isaiah|proverbs|genesis|exodus)\s*[-–—]?|\d)\s*$/i;

function stripTrailingDuplicateSuffix(input: string): string {
  let name = input;
  for (let i = 0; i < 6; i++) {
    const prev = name;
    // 1) 括号副本/编号: " (1)", "[2]", "（3）", "【1】", "(副本)", "(copy 2)"
    name = name.replace(/\s*[\(\[（【]\s*(?:\d+|副本|copy\s*\d*|v\d+)\s*[\)\]）】]\s*$/i, '');
    // 2) 分隔符 + 副本/copy/版本号/工具导出尾标: " - 副本", "_copy", "-v2", "_flow", "02-flow"
    name = name.replace(
      /(?:[\s_＿\-–—]+(?:副本|copy\s*\d*)|[_＿\-–—]+\s*v\d{1,2}|[_＿]+flow(?:cue)?|(?<=[\u4e00-\u9fa5\d])[-–—]+flow(?:cue)?)\s*$/i,
      ''
    );
    // 3) 独立制作/分类/渠道标签后缀：
    //    - 句末标点(?？!！。…”")后紧跟 _/- + 标签（如 "?_FL自媒体口播"、"”_FL自媒体口播"）
    name = name.replace(/([?？!！。…”"])[_＿\-–—]+[\u4e00-\u9fa5A-Za-z0-9\-]{1,24}\s*$/, '$1');
    //    - 下划线 + 渠道/制作流程标签（如 "_FL自媒体口播"、"_自媒体口播"、"_成片"）
    name = name.replace(
      /^(.+?)[_＿]+(?:[A-Za-z]{1,8}[\u4e00-\u9fa5]{1,16}[\u4e00-\u9fa5A-Za-z0-9\-]*|(?:[A-Za-z0-9]{1,8}[-_])?(?:自媒体|口播|混剪|成片|定稿|初稿|修改版|字幕版|无字幕|纯享版|横屏|竖屏|原片|切片|解说|配音)[\u4e00-\u9fa5A-Za-z0-9\-]*)\s*$/,
      '$1'
    );
    //    - 英文标题正文 + 分隔符(_/-) + 可选 0~3 段短编号/大写代号 + 含中文的多段制作人/中文翻译/工具尾标
    //      如 "...without knowing it_02_郝娜_有两种罪会让你的-flow"、"..._O2_郝娜_中文-flow"、"...the Father_FL自媒体口播"
    name = name.replace(
      /^(.+?)(?:[_＿]+|\s*[-–—]+\s*)(?:(?:(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{1,10}|[A-Z]{1,4})[_＿\-–—]+){0,3}[A-Za-z0-9\-]*[\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9_＿\-–—\s·()（）【】\[\]，,。！？!?：:]{0,120}\s*$/,
      (full, head: string) =>
        !/[\u4e00-\u9fa5]/.test(head) && /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(head)
          ? head
          : full
    );
    // 4) 下划线或空格横线 + 純数字后缀: "title_1", "title - 2" (排除 4 位年份如 _2026)
    name = name.replace(/(?:[_＿]\s*\d{1,3}|\s+[-–—]\s*\d{1,3})\s*$/, '');
    // 5) 紧凑短横线 + 1~3位数字后缀: "Tell You-2" (排除 John 3-16、COVID-19、Part-2)
    name = name.replace(/[-–—]\d{1,3}\s*$/, (match, offset) => {
      const head = name.slice(0, offset);
      if (PRESERVED_SUFFIX_HEAD_RE.test(head)) return match;
      return '';
    });
    // 6) 末尾孤立下划线 / 横线: "HIMSELF_"
    name = name.replace(/[_＿]+\s*$/, '');
    // 7) 内层残留扩展名: "007_Title.mp4 (1)"
    while (KNOWN_MEDIA_EXT_RE.test(name)) {
      name = name.replace(KNOWN_MEDIA_EXT_RE, '');
    }
    if (name === prev) break;
  }
  return name;
}

function stripLeadingSequencePrefix(input: string): string {
  let name = input;
  for (let i = 0; i < 6; i++) {
    const prev = name;
    // a) 日期+作者/频道代号前缀 / 纯日期前缀: "261125_YTB041_Title", "261028-齐心-8-Title", "20261115_03_Title", "2026-11-15_Title", "2026_Title"
    //    （日期/作者后面的独立序号交给下方 c~g 规则处理，从而精准保护 "3-Step Guide"、"3 Truths" 等自然数字标题）
    name = name.replace(
      /^(?:\d{6,8}\s*[-_＿\.]+\s*(?:(?:[A-Za-z]{1,12}(?:[-_]?\d{1,5})?|[\u4e00-\u9fa5]{1,12}\d{0,4})\s*[-_＿\.]+\s*)?|(?:20\d{2}|19\d{2})(?:[-_./]\d{1,2}){1,2}\s*[-_＿.\s]+|(?:20\d{2}|19\d{2})\s*[-_＿\.]+\s*)(?=\S)/,
      ''
    );
    // a2) 独立字母+数字代号批次前缀: "YTB041_", "YTB-041_", "TK012_", "VID005-"
    name = name.replace(
      /^(?:[A-Za-z]{1,8}[-_]?\d{1,5}\s*[_＿]+\s*|[A-Za-z]{2,8}\d{2,5}\s*[-–—]+\s*)(?=[A-Za-z\u4e00-\u9fa5“"'\d])/,
      ''
    );
    // b) "第1讲", "第03集", "EP01", "Episode 1", "Vol. 1", "[01]", "(007)", "【01】"
    name = name.replace(
      /^(?:第\s*\d+\s*[集期节讲课话卷篇回部首]|Episode\s*\d+|EP\s*\d+|Vol\s*\.?\s*\d+|[\[\(（【]\s*\d{1,4}\s*[\]\)）】])\s*[-_＿、\.\s]*/i,
      ''
    );
    // c) 带点或顿号的序号: "01. ", "1. ", "1、" (排除 "3.5 Minutes" 等小数点)
    name = name.replace(/^\d{1,4}\s*[\.、]\s*(?!\d)/, '');
    // d) 带空格横线分隔的序号: "01 - ", "1 - "，或带前导 0 的横线序号: "007-Title", "06-Title"
    name = name.replace(/^\d{1,4}\s+[-–—]\s+/, '');
    name = name.replace(/^0+\d*\s*[-–—]\s*(?!\d)/, '');
    // e) 紧凑横线前缀: "6-Why...", "8-为什么..." (排除 "3-Step", "5-Minute" 等复合词及 "3-16")
    const tightDashMatch = name.match(/^\d{1,4}[-–—](.+)$/);
    if (tightDashMatch && !/^\d/.test(tightDashMatch[1]) && !COMPOUND_HYPHEN_SUFFIX_RE.test(tightDashMatch[1])) {
      name = tightDashMatch[1];
    }
    // f) 下划线分隔序号: "01_", "007_", "1_"
    name = name.replace(/^\d{1,4}\s*[_＿]+\s*/, '');
    // g) 带前导 0 的纯数字+空白或紧接中文: "01 Title", "002 Title", "04基督..." ("3 Truths" 无前导 0，绝对保留)
    name = name.replace(/^0+\d*(?:\s+|(?=[\u4e00-\u9fa5]))/, '');
    if (name === prev) break;
  }
  return name;
}

/**
 * 判断一段文本是否带有典型的未清洗文件名特征（如末尾含 .mp4/.mov 后缀、_1/-2 副本序号，或开头含 007_ / 01. / 06- / 日期批次 序号前缀）
 */
export function hasRawFilenameArtifacts(
  text: string,
  tracePrefixes?: string[] | null
): boolean {
  if (!text) return false;
  const trimmed = text.replace(/[\uFEFF\u200B-\u200D\u2060]/g, '').trim();
  if (!trimmed) return false;
  if (KNOWN_MEDIA_EXT_RE.test(trimmed)) return true;
  if (
    Array.isArray(tracePrefixes) &&
    tracePrefixes.length > 0 &&
    stripTraceTagsFromTitleEdges(trimmed, tracePrefixes) !== trimmed
  ) {
    return true;
  }
  if (stripLeadingSequencePrefix(trimmed) !== trimmed) return true;
  if (stripTrailingDuplicateSuffix(trimmed) !== trimmed) return true;
  // Windows 文件名中用下划线+空格代替句中问号/冒号（如 "Is God Male or Female_ The Bible..."）
  if (/[A-Za-z0-9”"'\u4e00-\u9fa5][_＿]\s+[A-Za-z0-9“"'\u4e00-\u9fa5]/.test(trimmed)) return true;
  return false;
}

export type ImportTitleMode = 'smart' | 'split' | 'raw';
export type ImportTitleConflictPolicy = 'fillEmpty' | 'overwrite';

export interface ImportTitleRule {
  /** 总开关：导入/拖入主视频时是否自动将文件名识别为封面标题 */
  enabled: boolean;
  /** 已有标题时的策略：fillEmpty=仅标题为空时填充 | overwrite=换主视频时同步更新 */
  conflictPolicy: ImportTitleConflictPolicy;
  /** 提取方式：smart=智能清理 | split=按符号分段截取 | raw=原样保留文件名(仅去扩展名) */
  mode: ImportTitleMode;
  /** 智能清理：去掉开头序号/日期/批次代号 */
  stripLeadingIndex: boolean;
  /** 智能清理：去掉末尾副本号/版本号/制作尾标 */
  stripTrailingSuffix: boolean;
  /** 智能清理：将蛇形下划线转空格 */
  underscoreToSpace: boolean;
  /** 疑问句自动补问号（及 Windows `_ ` 还原） */
  autoQuestionMark: boolean;
  /** 按符号分段：分隔符（如 '_' / '-' / ' - ' / ' ' 或自定义符号） */
  splitDelimiter: string;
  /** 按符号分段：去掉前几段 */
  skipLeadingSegments: number;
  /** 按符号分段：去掉后几段 */
  skipTrailingSegments: number;
  /** 按符号分段：保留片段拼回方式（delimiter=用原分隔符拼回保护连字符，space=用空格拼回） */
  joinWith: 'delimiter' | 'space';
  /** 额外要自动删掉的关键词/标签（自动同时兼容 _词、-词、空格词、[词]、(词)） */
  ignoreWords: string[];
  /** 运行时同步自项目「已开启的动态溯源水印」识别前缀列表（仅用于首尾链式剥离，不写死固定代号） */
  tracePrefixes?: string[];
}

export const DEFAULT_IMPORT_TITLE_RULE: ImportTitleRule = {
  enabled: true,
  conflictPolicy: 'overwrite',
  mode: 'smart',
  stripLeadingIndex: true,
  stripTrailingSuffix: true,
  underscoreToSpace: true,
  autoQuestionMark: true,
  splitDelimiter: '-',
  skipLeadingSegments: 1,
  skipTrailingSegments: 0,
  joinWith: 'delimiter',
  ignoreWords: [],
};

export function parseIgnoreWordsInput(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[,，\n\r;；]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const cleaned = String(item || '').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned.slice(0, 40));
    if (out.length >= 50) break;
  }
  return out;
}

export function normalizeImportTitleRule(raw?: Partial<ImportTitleRule> | null): ImportTitleRule {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_IMPORT_TITLE_RULE, ignoreWords: [] };
  }
  const mode: ImportTitleMode =
    raw.mode === 'smart' || raw.mode === 'split' || raw.mode === 'raw' ? raw.mode : 'smart';
  const conflictPolicy: ImportTitleConflictPolicy =
    raw.conflictPolicy === 'fillEmpty' || raw.conflictPolicy === 'overwrite'
      ? raw.conflictPolicy
      : 'overwrite';
  const splitDelimiter =
    typeof raw.splitDelimiter === 'string' && raw.splitDelimiter.length > 0 && !/[\x00-\x1F]/.test(raw.splitDelimiter)
      ? raw.splitDelimiter.slice(0, 12)
      : '-';
  const skipLeadingSegments =
    typeof raw.skipLeadingSegments === 'number' && Number.isFinite(raw.skipLeadingSegments)
      ? Math.max(0, Math.min(20, Math.floor(raw.skipLeadingSegments)))
      : 1;
  const skipTrailingSegments =
    typeof raw.skipTrailingSegments === 'number' && Number.isFinite(raw.skipTrailingSegments)
      ? Math.max(0, Math.min(20, Math.floor(raw.skipTrailingSegments)))
      : 0;
  const joinWith = raw.joinWith === 'space' ? 'space' : 'delimiter';

  const tracePrefixes = Array.isArray(raw.tracePrefixes)
    ? raw.tracePrefixes
        .map((x) => (typeof x === 'string' ? x.trim() : ''))
        .filter(Boolean)
    : undefined;
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    conflictPolicy,
    mode,
    stripLeadingIndex: typeof raw.stripLeadingIndex === 'boolean' ? raw.stripLeadingIndex : true,
    stripTrailingSuffix: typeof raw.stripTrailingSuffix === 'boolean' ? raw.stripTrailingSuffix : true,
    underscoreToSpace: typeof raw.underscoreToSpace === 'boolean' ? raw.underscoreToSpace : true,
    autoQuestionMark: typeof raw.autoQuestionMark === 'boolean' ? raw.autoQuestionMark : true,
    splitDelimiter,
    skipLeadingSegments,
    skipTrailingSegments,
    joinWith,
    ignoreWords: parseIgnoreWordsInput(raw.ignoreWords),
    ...(tracePrefixes && tracePrefixes.length > 0 ? { tracePrefixes } : {}),
  };
}

export function shouldApplyImportTitle(
  rule: Partial<ImportTitleRule> | null | undefined,
  currentTitle: string | undefined
): boolean {
  const r = normalizeImportTitleRule(rule);
  if (!r.enabled) return false;
  const hasExisting = Boolean((currentTitle || '').trim());
  if (!hasExisting) return true;
  return r.conflictPolicy === 'overwrite';
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function stripCustomIgnoreWords(input: string, ignoreWords: string[]): string {
  if (!input || !ignoreWords || ignoreWords.length === 0) return input;
  const variants = new Set<string>();
  for (const rawWord of ignoreWords) {
    const trimmed = String(rawWord || '').trim();
    if (!trimmed) continue;
    variants.add(trimmed);
    const bare = trimmed.replace(/^[\s_＿\-–—\(\[（【]+|[\s_＿\-–—\)\]）】]+$/g, '').trim();
    if (bare) variants.add(bare);
  }
  const sorted = Array.from(variants).sort((a, b) => b.length - a.length);
  if (sorted.length === 0) return input;

  let name = input;
  for (let pass = 0; pass < 4; pass++) {
    const prev = name;
    for (const word of sorted) {
      const esc = escapeRegExp(word);
      // 1) 括号包裹标签（如 [终版]、(口播)、【去重】）
      name = name.replace(new RegExp(`\\s*[\\(\\[（【]\\s*${esc}\\s*[\\)\\]）】]\\s*`, 'gi'), ' ');
      // 2) 尾部带分隔符标签（自动兼容 _词 / -词 / 空格词）
      name = name.replace(new RegExp(`(?:[\\s_＿\\-–—]+)${esc}\\s*$`, 'i'), '');
      // 3) 开头带分隔符标签（自动兼容 词_ / 词- / 词空格）
      name = name.replace(new RegExp(`^\\s*${esc}(?:[\\s_＿\\-–—]+)`, 'i'), '');
      // 4) 词本身已带分隔符（如用户输入了 "_FL自媒体口播"）的尾部或开头精确匹配
      if (/^[_＿\-–—]/.test(word)) {
        name = name.replace(new RegExp(`${esc}\\s*$`, 'i'), '');
      }
      if (/[_＿\-–—]$/.test(word)) {
        name = name.replace(new RegExp(`^\\s*${esc}`, 'i'), '');
      }
    }
    name = name.replace(/\s{2,}/g, ' ').replace(/^[\s\-_＿.:]+|[\s\-_＿.:]+$/g, '').trim();
    if (name === prev) break;
  }
  return name;
}

export interface SplitSegmentPreview {
  text: string;
  kept: boolean;
}

export interface ImportTitlePreviewResult {
  rawBase: string;
  result: string;
  segments?: SplitSegmentPreview[];
  fallbackUsed?: boolean;
}

export function previewImportTitleExtraction(
  rawPathOrName: string,
  rule?: Partial<ImportTitleRule> | null
): ImportTitlePreviewResult {
  const r = normalizeImportTitleRule(rule);
  const rawBase = getBasenameWithoutExt(rawPathOrName);
  if (!rawBase) return { rawBase: '', result: '' };

  if (r.mode === 'raw') {
    const out = r.ignoreWords.length > 0 ? stripCustomIgnoreWords(rawBase, r.ignoreWords) || rawBase : rawBase;
    return { rawBase, result: out };
  }

  if (r.mode === 'split') {
    const delim = r.splitDelimiter || '-';
    const parts = delim === ' ' ? rawBase.split(/\s+/).filter(Boolean) : rawBase.split(delim);
    const startIdx = Math.max(0, r.skipLeadingSegments);
    const endIdx = Math.max(startIdx, parts.length - Math.max(0, r.skipTrailingSegments));
    const segments: SplitSegmentPreview[] = parts.map((text, idx) => ({
      text,
      kept: idx >= startIdx && idx < endIdx,
    }));
    const keptParts = segments.filter((s) => s.kept).map((s) => s.text);
    const fallbackUsed = keptParts.length === 0;
    const joiner = r.joinWith === 'space' ? ' ' : delim;
    let joined = (fallbackUsed ? rawBase : keptParts.join(joiner)).trim();
    if (r.ignoreWords.length > 0) {
      joined = stripCustomIgnoreWords(joined, r.ignoreWords) || joined;
    }
    if (r.autoQuestionMark) {
      joined = ensureQuestionPunctuation(joined);
    }
    return {
      rawBase,
      result: joined || rawBase,
      segments,
      fallbackUsed,
    };
  }

  // mode === 'smart'
  const activeTracePrefixes = Array.isArray(r.tracePrefixes) ? r.tracePrefixes : [];
  let name = rawBase;
  if (r.ignoreWords.length > 0) {
    name = stripCustomIgnoreWords(name, r.ignoreWords) || name;
  }
  if (activeTracePrefixes.length > 0) {
    name = stripTraceTagsFromTitleEdges(name, activeTracePrefixes);
  }
  if (r.stripTrailingSuffix) {
    name = stripTrailingDuplicateSuffix(name);
  }
  if (r.stripLeadingIndex) {
    name = stripLeadingSequencePrefix(name);
  }
  if (activeTracePrefixes.length > 0) {
    name = stripTraceTagsFromTitleEdges(name, activeTracePrefixes);
  }
  if (r.stripTrailingSuffix) {
    name = stripTrailingDuplicateSuffix(name);
  }
  if (activeTracePrefixes.length > 0) {
    name = stripTraceTagsFromTitleEdges(name, activeTracePrefixes);
  }
  if (r.ignoreWords.length > 0) {
    name = stripCustomIgnoreWords(name, r.ignoreWords) || name;
  }
  if (r.underscoreToSpace && name.includes('_') && !name.includes(' ')) {
    name = name.replace(/_+/g, ' ');
  }
  name = name.replace(/^[\s\-_.:]+|[\s\-_.:]+$/g, '').trim();
  if (r.autoQuestionMark) {
    name = ensureQuestionPunctuation(name);
  }
  return { rawBase, result: name || rawBase };
}

/**
 * 从文件路径或文件名中按规则提取视频标题：
 * - 省略 rule 时保持默认智能清洗行为（100% 兼容既有逻辑与单测）
 * - 传入 rule 时支持智能清理子开关、按符号分段截取（去前 N 段 + 去后 M 段保护连字符）、原样保留及自定义忽略词
 */
export function cleanTitleFromFilename(
  rawPathOrName: string,
  rule?: Partial<ImportTitleRule> | null
): string {
  if (!rawPathOrName) return '';
  return previewImportTitleExtraction(rawPathOrName, rule).result;
}

/**
 * 智能为疑问句补全问号标点（支持英文与中文疑问语气识别）
 * 1. 若末尾已有任何结束标点（? ! . … ？ ！ 。 等），保持原样不重复添加
 * 2. 识别英文疑问句型：
 *    - 疑问词开头：Why, What, Where, Who, When, Which, Whose, Whom
 *    - 疑问助动词/系动词开头：Is, Are, Am, Was, Were, Do, Does, Did, Can, Could, Should, Would, Will, Shall, Have, Has, Had
 *    - 否定疑问缩写开头：Isn't, Aren't, Wasn't, Weren't, Don't, Doesn't, Didn't, Can't, Couldn't, Shouldn't, Won't
 *    - 复合/选择疑问句：包含 ", or Is ", ", or Can ", ", or Do " 等
 *    - 条件疑问句：如 "If ..., Why Did He..."
 *    - 排除 "How to..." 这种指南陈述短语，但识别 "How can/do/is..."
 * 3. 识别中文疑问语气：以 "吗"、"呢"、"嘛" 结尾，或以 "为什么"、"为何"、"难道" 开头
 */
function isChineseQuestionClause(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  return (
    /[吗呢嘛]$/.test(t) ||
    /^(?:为什么|为何|难道|凭什么)/.test(t) ||
    /(?:是不是|会不会|能不能|能否|可否|可不可以|算不算|到底|还是)\S*$/.test(t)
  );
}

function isEnglishQuestionClause(s: string): boolean {
  const trimmed = s.trim();
  if (!trimmed) return false;
  const strippedVocative = trimmed.replace(
    /^(?:Pastor|Father|Brother|Sister|Lord|Friend|Hey|Excuse\s+me|Tell\s+me)\s*[,，]\s*/i,
    ''
  );
  const isWhyQuestion = /^Why\b/i.test(strippedVocative);
  const isWhQuestion =
    /^(?:What|Where|Who|When|Which|Whom|Whose|How)\s+(?:is|are|am|was|were|do|does|did|can|could|should|would|will|shall|have|has|had|happens|if|makes|come|much|many)\b/i.test(
      strippedVocative
    );
  const isAuxInversion =
    /^(?:Is|Are|Am|Was|Were|Do|Does|Did|Can|Could|Should|Would|Will|Shall|Have|Has|Had)\s+(?:it|he|she|they|we|you|this|that|there|god|jesus|christ|christians|believers|anyone|someone|every|the|a|an|working|wearing|praying|obeying|[A-Za-z]+)\b/i.test(
      strippedVocative
    );
  const isNegativeQuestion =
    /^(?:Isn't|Aren't|Wasn't|Weren't|Doesn't|Didn't|Can't|Couldn't|Shouldn't|Won't|Don't\s+(?:you|we|they|he|she|it|christians|believers|people))\b/i.test(
      strippedVocative
    );
  const isChoiceOrConditionalQuestion =
    /,\s*(?:(?:then\s+)?(?:or\s+)?(?:is|are|am|was|were|do|does|did|can|could|should|would|will|shall|have|has|had)\s+(?:it|he|she|they|we|you|this|that|there|god|jesus|anyone|someone|every|the|a|an|[A-Za-z]+)\b|(?:then\s+)?(?:why|how|what|where|who|which)\b)/i.test(
      trimmed
    );
  return (
    isWhyQuestion ||
    isWhQuestion ||
    isAuxInversion ||
    isNegativeQuestion ||
    isChoiceOrConditionalQuestion
  );
}

// 常见“疑问句 + 钩子/结论句”前半句结束后的后半句起始特征（针对 Windows 文件名缺失句中问号场景）
const ENGLISH_HOOK_CLAUSE_RE =
  /^(.{8,}?)\s+((?:\d+(?:\.\d+)?%\s+of\s+\w+\b|(?:[1-9]\d?|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)\s+(?:Biblical\s+|Spiritual\s+|Important\s+|Hidden\s+|Key\s+|Major\s+|Simple\s+|Powerful\s+|Shocking\s+)?(?:Things|Signs|Reasons|Truths|Ways|Steps|Secrets|Warnings|Mistakes|Sins|Passages|Verses|Rules|Facts|Proofs|Answers|Clues|Lessons|Questions|Keys|Places|Types|Kinds|Stages|Behaviors|Habits|Prayers|Tests|Principles)\b|(?:The\s+Bible|Scripture|God's\s+Word|The\s+Scriptures|The\s+Gospel|History)\s+(?:Reveals|Explains|Shows|Gives|Answers|Tells|Says|Warns|Teaches|Proves|Makes|Has|Clearly\s+\w+|Actually\s+\w+|Finally\s+\w+)\b|(?:Here\s+is|Here's|Here\s+are|This\s+is)\s+(?:why|what|how|the\s+truth|the\s+answer|the\s+reason)\b|(?:Most|Many|Few|Almost\s+all|Millions\s+of|Countless)\s+(?:Christians|believers|people|pastors|churchgoers)\s+(?:have\s+never|never|don't|do\s+not|still\s+don't|get\s+this|misunderstand|miss\s+this|are\s+wrong|have\s+believed)\b|(?:The\s+(?:Real\s+|Shocking\s+|Biblical\s+|Hidden\s+|True\s+)?(?:Answer|Truth|Reason|Meaning|Secret))\s+(?:Will|May|Might|Could|Is)\b).*)$/i;

const TRAILING_CONNECTOR_RE =
  /\b(?:and|or|but|that|what|why|how|when|where|who|which|if|whether|because|while|as|to|for|of|in|on|at|with|from|by|about|into|before|after|is|are|was|were|do|does|did|can|could|will|would|should|have|has|had)\s*$/i;

/**
 * 智能为标题补全中英文问号及句中缺失标点（兼容 Windows 文件名不能含 ? : 等符号导致的粘连标题）
 */
export function ensureQuestionPunctuation(text: string): string {
  if (!text) return '';
  let work = text.trim();
  if (!work) return '';

  // 1. 还原 Windows 文件名里用 "_ " 替代的句中问号/冒号（如 "Is God Male or Female_ The Bible..."）
  const underscoreSepMatch = work.match(
    /^(.+?[\w”"'\u4e00-\u9fa5])[_＿]\s+([\w“"'\u4e00-\u9fa5].*)$/
  );
  if (underscoreSepMatch) {
    const left = underscoreSepMatch[1].trim();
    const right = underscoreSepMatch[2].trim();
    if (isChineseQuestionClause(left)) {
      work = `${left}？${right}`;
    } else if (isEnglishQuestionClause(left)) {
      work = `${left}? ${right}`;
    } else {
      work = `${left}: ${right}`;
    }
    if (/[?？]/.test(work)) return work;
  }

  // 2. 双子句拆分与句中问号补全（当尚未包含内部问号时，识别“疑问句 + 结论/钩子句”，并能修正误加到句尾的 ?）
  const hadTrailingQuestion = /[?？]$/.test(work);
  const core = work.replace(/[?？]+$/, '').trim();
  if (core && !/[?？]/.test(core)) {
    const dashMatch = core.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (
      dashMatch &&
      isEnglishQuestionClause(dashMatch[1]) &&
      !isEnglishQuestionClause(dashMatch[2])
    ) {
      return `${dashMatch[1].replace(/[?？]+$/, '').trim()}? ${dashMatch[2].trim()}`;
    }

    const hookMatch = core.match(ENGLISH_HOOK_CLAUSE_RE);
    if (hookMatch) {
      const left = hookMatch[1].trim();
      const right = hookMatch[2].trim();
      if (
        !/[,:;—–-]$/.test(left) &&
        !TRAILING_CONNECTOR_RE.test(left) &&
        isEnglishQuestionClause(left)
      ) {
        return `${left}? ${right}`;
      }
    }

    const cnHookMatch = core.match(
      /^([\u4e00-\u9fa50-9A-Za-z，、]{4,}?)\s+((?:\d+(?:\.\d+)?%|这?[一二三四五六七八九十\d]+[个件种条大点步]|圣经|其实|很多人|大多数|答案|真相|原来|千万|一定要|你需要)[\u4e00-\u9fa50-9A-Za-z].*)$/
    );
    if (cnHookMatch && isChineseQuestionClause(cnHookMatch[1])) {
      return `${cnHookMatch[1].trim()}？${cnHookMatch[2].trim()}`;
    }
  }

  // 3. 若已有问号（句首/句中/句尾），做英文问号半角规范化后直接返回
  if (/[?？]$/.test(work)) {
    return isChineseQuestionClause(core) ? work : work.replace(/？$/, '?');
  }
  if (/[?？]/.test(work)) {
    return work;
  }

  // 4. 若末尾已有其他明确终结标点（感叹号、省略号、句号），尊重原标点
  if (/[!！\.。…~]$/.test(work)) {
    return work;
  }

  // 5. 多分句中末尾分句是疑问句（如 "When God truly anoints you, life does not become easier. Do you know why"）
  const tailClauseMatch = work.match(/[.!！。…—]\s+([^.!！。…—]+)$/);
  if (tailClauseMatch) {
    const tail = tailClauseMatch[1].trim();
    if (isChineseQuestionClause(tail)) return `${work}？`;
    if (isEnglishQuestionClause(tail)) return `${work}?`;
  }

  // 6. 无标点连接的“陈述铺垫 + 末尾反问句”（如 "Three Sins That God Deeply Hates Are You Also Living in One of Them"）
  if (!isEnglishQuestionClause(work)) {
    const tailQuestionMatch = work.match(
      /^(.{10,}?[a-zA-Z])\s+((?:Are|Is|Do|Does|Did|Can|Could|Will|Would|Should|Have|Has)\s+(?:[Yy]ou|[Ww]e|[Tt]hey|[Hh]e|[Ss]he|[Ii]t|[Tt]his|[Tt]hat|[Tt]here)\s+(?:(?:[Aa]lso|[Ss]till|[Rr]eally|[Tt]ruly|[Ee]ver|[Nn]ever)\s+)?[A-Za-z].*)$/
    );
    if (
      tailQuestionMatch &&
      !/[,:;]$/.test(tailQuestionMatch[1]) &&
      !TRAILING_CONNECTOR_RE.test(tailQuestionMatch[1])
    ) {
      return `${tailQuestionMatch[1].trim()} — ${tailQuestionMatch[2].trim()}?`;
    }
  }

  // 7. 单句中/英文疑问语气检测
  if (isChineseQuestionClause(work)) {
    return `${work}？`;
  }
  if (isEnglishQuestionClause(work)) {
    return `${work}?`;
  }

  return hadTrailingQuestion ? `${core}?` : work;
}

export interface NamingContext {
  index: number;
  id: string;
  title: string;
  longVideoPath: string;
  presetName: string;
  layout?: string;
  canvasRatio?: string;
  tabName?: string;
}

export type ExportNameSource = 'title' | 'exportName' | 'longVideo' | 'index' | 'date' | 'custom';
export type ExportDateFormat = 'YYYYMMDD' | 'YYMMDD' | 'YYYY-MM-DD' | 'MMDD';
export type FilenameIllegalCharMode = 'smart' | 'underscore' | 'space';
export type ExportSubfolderMode = 'none' | 'date' | 'date_tab' | 'date_layout' | 'tab' | 'layout';

export interface ExportNamingOptions {
  /**
   * 导出命名规则：
   * - 'title'：标题文案（默认 · 推荐）
   * - 'exportName'：表格导出名（手填列，空则回退标题）
   * - 'longVideo'：主视频原名（去扩展名）
   * - 'index'：纯序号 (001, 002...)
   * - 'date'：按日期排序（支持起始日期 + 每天条数）
   * - 'custom'：自由组合（支持中文/英文变量标签模板）
   */
  nameSource?: ExportNameSource;
  /** 自由组合模板（仅 nameSource='custom' 时生效，如 "{序号}_{标题}_{模板}"） */
  customTemplate?: string;
  /** 可选自定义前缀（默认空；不以 _ / - / 空格结尾时自动用 _ 连接） */
  customPrefix?: string;
  /** 可选自定义后缀（默认空；不以 _ / - / 空格开头时自动用 _ 连接） */
  customSuffix?: string;
  /** 是否在末尾附加布局标签（如 _split3 / _duet，默认 false） */
  includeLayoutTag?: boolean;
  /** 是否添加序号前缀 */
  includeIndex?: boolean;
  /** 序号格式 */
  indexFormat?: IndexFormat;
  /** 起始序号（默认 1，可改为如 101） */
  startIndex?: number;
  /** 日期格式（默认 YYYYMMDD） */
  dateFormat?: ExportDateFormat;
  /** 按日期排序：起始日期 YYYY-MM-DD（留空默认今天） */
  scheduleStartDate?: string;
  /** 按日期排序：每天条数（0 表示不拆天直接当天递增；>=1 表示每天 N 条顺延日期） */
  schedulePerDay?: number;
  /** 标题最大截断字数（0 表示不截断，最终受安全上限 120 限制） */
  maxTitleLength?: number;
  /** 特殊/非法字符清理策略：smart=优雅清理 | underscore=转下划线 | space=转空格 */
  illegalCharMode?: FilenameIllegalCharMode;
  /** 归档子目录模式 */
  subfolderMode?: ExportSubfolderMode;
  /** 导入提取规则（用于回退或 {清洗名} 标签） */
  importTitleRule?: Partial<ImportTitleRule> | null;
}

export interface ExportNamingConfig {
  nameSource: ExportNameSource;
  customTemplate: string;
  includeIndex: boolean;
  indexFormat: 'pad3' | 'pad2' | 'num' | 'dot';
  startIndex: number;
  customPrefix: string;
  customSuffix: string;
  includeLayoutTag: boolean;
  dateFormat: ExportDateFormat;
  scheduleStartDate: string;
  schedulePerDay: number;
  maxTitleLength: number;
  illegalCharMode: FilenameIllegalCharMode;
  subfolderMode: ExportSubfolderMode;
}

export const DEFAULT_EXPORT_NAMING_CONFIG: ExportNamingConfig = {
  nameSource: 'title',
  customTemplate: '{序号}_{标题}',
  includeIndex: true,
  indexFormat: 'pad3',
  startIndex: 1,
  customPrefix: '',
  customSuffix: '',
  includeLayoutTag: false,
  dateFormat: 'YYYYMMDD',
  scheduleStartDate: '',
  schedulePerDay: 0,
  maxTitleLength: 0,
  illegalCharMode: 'smart',
  subfolderMode: 'date',
};

export const EXPORT_TEMPLATE_TOKENS: ReadonlyArray<{
  token: string;
  label: string;
  desc: string;
}> = [
  { token: '{序号}', label: '序号', desc: '按起始号与位数递增，如 001' },
  { token: '{标题}', label: '标题', desc: '视频封面标题文案' },
  { token: '{主视频名}', label: '主视频名', desc: '1号主视频原始文件名（去后缀）' },
  { token: '{清洗名}', label: '清洗名', desc: '按导入规则提取后的主视频名' },
  { token: '{导出名}', label: '表格导出名', desc: '批量表「导出命名」列手填内容' },
  { token: '{日期}', label: '日期', desc: '当天日期或排期日期' },
  { token: '{当日序号}', label: '当日序号', desc: '按天排期时的当日第几条' },
  { token: '{模板}', label: '模板名', desc: '当前任务所用图层预设名' },
  { token: '{布局}', label: '布局', desc: '布局代号，如 split2 / duet' },
  { token: '{画幅}', label: '画幅', desc: '画布比例，如 9x16 / 1x1' },
  { token: '{批次}', label: '批次名', desc: '当前标签页/批次名称' },
  { token: '{前缀}', label: '前缀', desc: '上方填写的自定义前缀' },
  { token: '{后缀}', label: '后缀', desc: '自定义后缀' },
];

export interface NamingConfigBundle {
  version: 1;
  name?: string;
  importTitleRule: ImportTitleRule;
  exportNaming: ExportNamingConfig;
}

export const BUILTIN_NAMING_PROFILES: ReadonlyArray<{
  id: string;
  label: string;
  desc: string;
  bundle: NamingConfigBundle;
}> = [
  {
    id: 'recommended',
    label: '常用推荐',
    desc: '智能清理主视频名作封面 · 导出「001_标题」· 按当天日期建目录',
    bundle: {
      version: 1,
      name: '常用推荐',
      importTitleRule: { ...DEFAULT_IMPORT_TITLE_RULE, ignoreWords: [] },
      exportNaming: { ...DEFAULT_EXPORT_NAMING_CONFIG },
    },
  },
  {
    id: 'daily-schedule',
    label: '按日期排序',
    desc: '仅空白时自动填封面 · 导出「20261204-01」（每天 3 条自动顺延）',
    bundle: {
      version: 1,
      name: '按日期排序',
      importTitleRule: {
        ...DEFAULT_IMPORT_TITLE_RULE,
        conflictPolicy: 'fillEmpty',
        ignoreWords: [],
      },
      exportNaming: {
        ...DEFAULT_EXPORT_NAMING_CONFIG,
        nameSource: 'date',
        includeIndex: false,
        indexFormat: 'pad2',
        schedulePerDay: 3,
        subfolderMode: 'date',
      },
    },
  },
  {
    id: 'raw-keep',
    label: '原名直出',
    desc: '导入不改封面标题 · 直接沿用主视频原文件名 · 不建子目录',
    bundle: {
      version: 1,
      name: '原名直出',
      importTitleRule: {
        ...DEFAULT_IMPORT_TITLE_RULE,
        enabled: false,
        mode: 'raw',
        conflictPolicy: 'fillEmpty',
        ignoreWords: [],
      },
      exportNaming: {
        ...DEFAULT_EXPORT_NAMING_CONFIG,
        nameSource: 'longVideo',
        includeIndex: false,
        subfolderMode: 'none',
      },
    },
  },
];

const VALID_EXPORT_SOURCES = new Set<string>(['title', 'exportName', 'longVideo', 'index', 'date', 'custom']);
const VALID_INDEX_FMTS = new Set<string>(['pad3', 'pad2', 'num', 'dot']);
const VALID_DATE_FMTS = new Set<string>(['YYYYMMDD', 'YYMMDD', 'YYYY-MM-DD', 'MMDD']);
const VALID_ILLEGAL_MODES = new Set<string>(['smart', 'underscore', 'space']);
const VALID_SUBFOLDER_MODES = new Set<string>(['none', 'date', 'date_tab', 'date_layout', 'tab', 'layout']);

export function normalizeExportNamingConfig(
  raw?: Partial<ExportNamingConfig> | null
): ExportNamingConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_EXPORT_NAMING_CONFIG };
  }
  const cleanStr = (v: unknown, maxLen: number, fallback = ''): string =>
    typeof v === 'string' && !/[\x00-\x1F]/.test(v) ? v.slice(0, maxLen) : fallback;

  return {
    nameSource:
      typeof raw.nameSource === 'string' && VALID_EXPORT_SOURCES.has(raw.nameSource)
        ? (raw.nameSource as ExportNameSource)
        : DEFAULT_EXPORT_NAMING_CONFIG.nameSource,
    customTemplate: cleanStr(raw.customTemplate, 120, DEFAULT_EXPORT_NAMING_CONFIG.customTemplate) || '{序号}_{标题}',
    includeIndex: typeof raw.includeIndex === 'boolean' ? raw.includeIndex : DEFAULT_EXPORT_NAMING_CONFIG.includeIndex,
    indexFormat:
      typeof raw.indexFormat === 'string' && VALID_INDEX_FMTS.has(raw.indexFormat)
        ? (raw.indexFormat as ExportNamingConfig['indexFormat'])
        : DEFAULT_EXPORT_NAMING_CONFIG.indexFormat,
    startIndex:
      typeof raw.startIndex === 'number' && Number.isFinite(raw.startIndex)
        ? Math.max(0, Math.min(999999, Math.floor(raw.startIndex)))
        : 1,
    customPrefix: cleanStr(raw.customPrefix, 40, ''),
    customSuffix: cleanStr(raw.customSuffix, 40, ''),
    includeLayoutTag:
      typeof raw.includeLayoutTag === 'boolean' ? raw.includeLayoutTag : false,
    dateFormat:
      typeof raw.dateFormat === 'string' && VALID_DATE_FMTS.has(raw.dateFormat)
        ? (raw.dateFormat as ExportDateFormat)
        : 'YYYYMMDD',
    scheduleStartDate:
      typeof raw.scheduleStartDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.scheduleStartDate.trim())
        ? raw.scheduleStartDate.trim()
        : '',
    schedulePerDay:
      typeof raw.schedulePerDay === 'number' && Number.isFinite(raw.schedulePerDay)
        ? Math.max(0, Math.min(99, Math.floor(raw.schedulePerDay)))
        : 0,
    maxTitleLength:
      typeof raw.maxTitleLength === 'number' && Number.isFinite(raw.maxTitleLength)
        ? Math.max(0, Math.min(120, Math.floor(raw.maxTitleLength)))
        : 0,
    illegalCharMode:
      typeof raw.illegalCharMode === 'string' && VALID_ILLEGAL_MODES.has(raw.illegalCharMode)
        ? (raw.illegalCharMode as FilenameIllegalCharMode)
        : 'smart',
    subfolderMode:
      typeof raw.subfolderMode === 'string' && VALID_SUBFOLDER_MODES.has(raw.subfolderMode)
        ? (raw.subfolderMode as ExportSubfolderMode)
        : 'date',
  };
}

export function normalizeNamingConfigBundle(raw: unknown): NamingConfigBundle | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.importTitleRule && !obj.exportNaming) return null;
  return {
    version: 1,
    name: typeof obj.name === 'string' ? obj.name.trim().slice(0, 40) : undefined,
    importTitleRule: normalizeImportTitleRule(obj.importTitleRule as Partial<ImportTitleRule>),
    exportNaming: normalizeExportNamingConfig(obj.exportNaming as Partial<ExportNamingConfig>),
  };
}

/**
 * 清理 Windows / 文件系统非法字符
 * - 'smart'（默认，方案 A）：优雅省略末尾问号、句中问号转逗号、冒号转短横线、去引号
 * - 'underscore'：非法字符统一转为下划线
 * - 'space'：非法字符统一转为空格
 */
export function sanitizeFilename(
  name: string,
  mode: FilenameIllegalCharMode = 'smart',
  maxLength = 120
): string {
  if (!name) return 'output';

  let clean = name.replace(/\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]/gi, '');

  if (mode === 'underscore') {
    clean = clean.replace(/[<>:"/\\|?？*\x00-\x1F]/g, '_');
  } else if (mode === 'space') {
    clean = clean.replace(/[<>:"/\\|?？*\x00-\x1F]/g, ' ');
  } else {
    // 1. 方案 A：针对半角问号 (?) 与全角问号 (？)
    // 如果问号在句中（后面紧跟空格与词语），转为逗号加空格（例如 "Is It a Sin? Many..." -> "Is It a Sin, Many..."）
    clean = clean.replace(/[?？]\s+(?=[A-Za-z0-9\u4e00-\u9fa5])/g, ', ');
    // 其余问号（句尾或连续问号）直接移除，绝不保留下划线 _
    clean = clean.replace(/[?？]+/g, '');

    // 2. 针对冒号 (:)：转换为短横线（例如 "Lesson 1: Faith" -> "Lesson 1 - Faith"）
    clean = clean.replace(/:\s*/g, ' - ');

    // 3. 针对引号 ("): 直接移除，不变成下划线
    clean = clean.replace(/["“”'‘’]/g, '');

    // 4. 移除非法字符: < > / \ | * 以及控制字符替换为下划线
    clean = clean.replace(/[<>:"/\\|*\x00-\x1F]/g, '_');
  }

  // 5. 移除多余下划线、连字符与空格
  clean = clean.replace(/_+/g, '_').replace(/-\s*-+/g, '-').replace(/\s+/g, ' ').trim();

  // 6. 移除首尾的点、空格、下划线、短横线
  clean = clean.replace(/^[.\s_\-]+|[.\s_\-]+$/g, '');

  // 7. 长度截断（默认安全上限 120）
  const limit = Math.max(8, Math.min(120, maxLength || 120));
  if (clean.length > limit) {
    clean = clean.slice(0, limit).trim();
  }
  return clean || 'output';
}

/** 替换模板变量生成导出文件名（不含扩展名，兼容旧版接口） */
export function resolveExportName(pattern: string, ctx: NamingContext): string {
  const p = pattern || '{index}_{title}';
  const longBasename = ctx.longVideoPath
    ? getBasenameWithoutExt(ctx.longVideoPath)
    : '';

  const indexStr = String(ctx.index).padStart(3, '0');
  const safeTitle = ctx.title ? ctx.title.slice(0, 50).trim() : '';

  const res = p
    .replace(/\{index\}/gi, indexStr)
    .replace(/\{序号\}/g, indexStr)
    .replace(/\{id\}/gi, ctx.id)
    .replace(/\{title\}/gi, safeTitle)
    .replace(/\{标题\}/g, safeTitle)
    .replace(/\{longVideo\}/gi, longBasename)
    .replace(/\{rawName\}/gi, longBasename)
    .replace(/\{主视频名\}/g, longBasename)
    .replace(/\{template\}/gi, ctx.presetName)
    .replace(/\{preset\}/gi, ctx.presetName)
    .replace(/\{模板\}/g, ctx.presetName)
    .replace(/\{layout\}/gi, ctx.layout || '')
    .replace(/\{布局\}/g, ctx.layout || '')
    .replace(/\{ratio\}/gi, (ctx.canvasRatio || '').replace(':', 'x'))
    .replace(/\{画幅\}/g, (ctx.canvasRatio || '').replace(':', 'x'))
    .replace(/\{tab\}/gi, ctx.tabName || '')
    .replace(/\{批次\}/g, ctx.tabName || '');

  return sanitizeFilename(res);
}

export const DEFAULT_NAMING: NamingSettings = {
  mode: 'pattern',
  prefix: '',
  suffix: '',
  startDate: '',
  perDay: 1,
  pad: 3,
};

function formatDateParts(y: number, m: number, d: number, fmt: ExportDateFormat = 'YYYYMMDD'): string {
  const yyyy = String(y);
  const yy = yyyy.slice(-2);
  const mm = String(m).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  switch (fmt) {
    case 'YYMMDD':
      return `${yy}${mm}${dd}`;
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`;
    case 'MMDD':
      return `${mm}${dd}`;
    case 'YYYYMMDD':
    default:
      return `${yyyy}${mm}${dd}`;
  }
}

function addDaysFormatted(
  ymd: string,
  days: number,
  fmt: ExportDateFormat = 'YYYYMMDD',
  now: Date = new Date()
): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((ymd || '').trim());
  const base = m
    ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
    : new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  base.setUTCDate(base.getUTCDate() + days);
  return formatDateParts(
    base.getUTCFullYear(),
    base.getUTCMonth() + 1,
    base.getUTCDate(),
    fmt
  );
}

export type IndexFormat = 'pad3' | 'pad2' | 'num' | 'dot' | 'none';

export function formatIndexPrefix(index: number, format: IndexFormat = 'pad3'): string {
  switch (format) {
    case 'pad3':
      return `${String(index).padStart(3, '0')}_`;
    case 'pad2':
      return `${String(index).padStart(2, '0')}_`;
    case 'num':
      return `${index}_`;
    case 'dot':
      return `${index}. `;
    case 'none':
    default:
      return '';
  }
}

export function formatIndexNumber(index: number, format: IndexFormat = 'pad3'): string {
  switch (format) {
    case 'pad3':
      return String(index).padStart(3, '0');
    case 'pad2':
      return String(index).padStart(2, '0');
    case 'num':
    case 'dot':
    case 'none':
    default:
      return String(index);
  }
}

/** 智能追加序号前缀，若已有对应序号则不重复追加 */
export function applyIndexPrefix(
  name: string,
  index: number,
  format: IndexFormat = 'pad3'
): string {
  if (format === 'none') return name;
  const prefix = formatIndexPrefix(index, format);
  if (!prefix) return name;

  // 检查是否已有符合的序号前缀（如以 "001_" 或 "01_" 或 "1_" 开头），避免重复追加
  const cleanPrefix = prefix.trim();
  const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const alreadyRegex = new RegExp(`^(0*${index}[_\\.\\-\\s]|${escaped})`, 'i');
  if (alreadyRegex.test(name)) {
    return name;
  }

  return `${prefix}${name}`;
}

export function formatLocalTodayYmd(now: Date = new Date()): string {
  return formatDateParts(now.getFullYear(), now.getMonth() + 1, now.getDate(), 'YYYYMMDD');
}

function truncateIfNeeded(s: string, maxLen?: number): string {
  if (!maxLen || maxLen <= 0 || s.length <= maxLen) return s;
  return s.slice(0, maxLen).trim();
}

function resolveCleanTitleCore(
  ctx: NamingContext,
  manual: string,
  illegalCharMode: FilenameIllegalCharMode = 'smart',
  maxTitleLength?: number,
  importTitleRule?: Partial<ImportTitleRule> | null
): string {
  const rawTitle = (ctx.title || '').replace(/[\r\n]+/g, ' ').trim();
  if (rawTitle) {
    const cleaned =
      importTitleRule === undefined && hasRawFilenameArtifacts(rawTitle)
        ? cleanTitleFromFilename(rawTitle) || rawTitle
        : rawTitle;
    const safe = sanitizeFilename(truncateIfNeeded(cleaned, maxTitleLength), illegalCharMode);
    if (safe && safe !== 'output') return safe;
  }
  const fromVideo = ctx.longVideoPath ? cleanTitleFromFilename(ctx.longVideoPath, importTitleRule) : '';
  if (fromVideo) {
    const safe = sanitizeFilename(truncateIfNeeded(fromVideo, maxTitleLength), illegalCharMode);
    if (safe && safe !== 'output') return safe;
  }
  if (manual && manual.trim()) {
    const safe = sanitizeFilename(truncateIfNeeded(manual.trim(), maxTitleLength), illegalCharMode);
    if (safe && safe !== 'output') return safe;
  }
  return `视频_${ctx.index}`;
}

/**
 * 按命名规则得到导出名（不含扩展名）。
 * - 当 options.nameSource 未指定时保持兼容行为：手填 exportName 优先，否则按 project.naming / pattern。
 * - 当 options.nameSource 指定时按用户选择的模式（标题文案 / 表格导出名 / 主视频原名 / 纯序号 / 按日期排序 / 自由组合）生成。
 * index 为表格行号（从 1 开始）。
 */
export function resolveBaseName(
  manual: string,
  naming: NamingSettings | undefined,
  pattern: string,
  ctx: NamingContext,
  options?: ExportNamingOptions
): string {
  let baseName = '';
  const source = options?.nameSource;
  const illegalMode: FilenameIllegalCharMode = options?.illegalCharMode || 'smart';
  const maxTitleLen = options?.maxTitleLength && options.maxTitleLength > 0 ? options.maxTitleLength : undefined;
  const startIdx =
    typeof options?.startIndex === 'number' && Number.isFinite(options.startIndex)
      ? Math.max(0, Math.floor(options.startIndex))
      : 1;
  const effectiveIndex = startIdx + Math.max(0, ctx.index - 1);
  const dateFmt: ExportDateFormat = options?.dateFormat || 'YYYYMMDD';
  const scheduleStart = (options?.scheduleStartDate || '').trim();
  const schedulePerDay =
    typeof options?.schedulePerDay === 'number' && Number.isFinite(options.schedulePerDay)
      ? Math.max(0, Math.floor(options.schedulePerDay))
      : 0;

  const computeSchedule = () => {
    const zeroBased = Math.max(0, ctx.index - 1);
    if (schedulePerDay >= 1) {
      const dayOffset = Math.floor(zeroBased / schedulePerDay);
      const daySeq = (zeroBased % schedulePerDay) + 1;
      const dateStr = addDaysFormatted(scheduleStart, dayOffset, dateFmt);
      return { dateStr, seq: daySeq };
    }
    const dateStr = addDaysFormatted(scheduleStart, 0, dateFmt);
    return { dateStr, seq: effectiveIndex };
  };

  if (source === 'custom') {
    const tpl = (options?.customTemplate || '{序号}_{标题}').trim() || '{序号}_{标题}';
    const { dateStr, seq: daySeqNum } = computeSchedule();
    const indexStr = formatIndexNumber(effectiveIndex, options?.indexFormat || 'pad3');
    const daySeqStr = formatIndexNumber(
      daySeqNum,
      options?.indexFormat === 'pad3' ? 'pad3' : options?.indexFormat === 'num' ? 'num' : 'pad2'
    );
    const titleVal = resolveCleanTitleCore(ctx, manual, illegalMode, maxTitleLen, options?.importTitleRule);
    const rawVideoVal = ctx.longVideoPath ? getBasenameWithoutExt(ctx.longVideoPath) : '';
    const cleanVideoVal = ctx.longVideoPath
      ? cleanTitleFromFilename(ctx.longVideoPath, options?.importTitleRule)
      : '';
    const exportColVal = (manual || '').trim() || titleVal;
    const ratioVal = (ctx.canvasRatio || '').replace(':', 'x');
    const prefixVal = (options?.customPrefix || '').trim();
    const suffixVal = (options?.customSuffix || '').trim();

    const replaced = tpl
      .replace(/\{(?:序号|index)\}/gi, indexStr)
      .replace(/\{(?:标题|title)\}/gi, titleVal)
      .replace(/\{(?:主视频名|rawName|longVideo)\}/gi, rawVideoVal || titleVal)
      .replace(/\{(?:清洗名|cleanName)\}/gi, cleanVideoVal || titleVal)
      .replace(/\{(?:导出名|exportName)\}/gi, exportColVal)
      .replace(/\{(?:日期|date|scheduleDate)\}/gi, dateStr)
      .replace(/\{(?:当日序号|daySeq)\}/gi, daySeqStr)
      .replace(/\{(?:模板|preset|template)\}/gi, ctx.presetName || '')
      .replace(/\{(?:布局|layout)\}/gi, ctx.layout || '')
      .replace(/\{(?:画幅|ratio)\}/gi, ratioVal)
      .replace(/\{(?:批次|tab)\}/gi, ctx.tabName || '')
      .replace(/\{(?:前缀|prefix)\}/gi, prefixVal)
      .replace(/\{(?:后缀|suffix)\}/gi, suffixVal)
      .replace(/\{id\}/gi, ctx.id);

    // 清理空变量留下的相邻分隔符（如 "{前缀}_{序号}" 在前缀为空时变成 "_001"）
    const cleaned = replaced
      .replace(/([_\-])\1+/g, '$1')
      .replace(/\s+([_\-])\s+/g, '$1');
    const safe = sanitizeFilename(cleaned, illegalMode);
    return safe && safe !== 'output' ? safe : `视频_${effectiveIndex}`;
  }

  if (source === 'title') {
    baseName = resolveCleanTitleCore(ctx, manual, illegalMode, maxTitleLen, options?.importTitleRule);
  } else if (source === 'longVideo') {
    const rawVideoBase = ctx.longVideoPath ? getBasenameWithoutExt(ctx.longVideoPath) : '';
    const safeVideo = rawVideoBase ? sanitizeFilename(rawVideoBase, illegalMode) : '';
    baseName =
      safeVideo && safeVideo !== 'output'
        ? safeVideo
        : resolveCleanTitleCore(ctx, manual, illegalMode, maxTitleLen, options?.importTitleRule);
  } else if (source === 'index') {
    const padWidth =
      options?.indexFormat === 'pad2'
        ? 2
        : options?.indexFormat === 'num' || options?.indexFormat === 'dot'
        ? 1
        : Math.max(1, naming?.pad || 3);
    baseName = String(effectiveIndex).padStart(padWidth, '0');
  } else if (source === 'date') {
    const { dateStr, seq } = computeSchedule();
    const seqPad =
      options?.indexFormat === 'pad3' ? 3 : options?.indexFormat === 'num' || options?.indexFormat === 'dot' ? 1 : 2;
    baseName = `${dateStr}-${String(seq).padStart(seqPad, '0')}`;
  } else if (source === 'exportName') {
    if (manual && manual.trim()) {
      baseName = sanitizeFilename(manual.trim(), illegalMode);
    } else {
      baseName = resolveCleanTitleCore(ctx, '', illegalMode, maxTitleLen, options?.importTitleRule);
    }
  } else {
    // 未指定 source（保持旧版兼容）
    if (manual && manual.trim()) {
      baseName = sanitizeFilename(manual.trim(), illegalMode);
    } else {
      const n = { ...DEFAULT_NAMING, ...(naming || {}) };
      if (n.mode === 'index') {
        const num = String(effectiveIndex).padStart(Math.max(1, n.pad), '0');
        baseName = sanitizeFilename(`${n.prefix}${num}${n.suffix}`, illegalMode);
      } else if (n.mode === 'date') {
        const perDay = Math.max(1, Math.min(6, n.perDay || 1));
        const i = Math.max(0, ctx.index - 1);
        const day = addDaysFormatted(n.startDate, Math.floor(i / perDay), 'YYYYMMDD');
        const seq = (i % perDay) + 1;
        baseName = sanitizeFilename(`${n.prefix}${day}-${seq}${n.suffix}`, illegalMode);
      } else {
        baseName = resolveExportName(pattern, ctx);
      }
    }
  }

  // 可选自定义前缀（如 "琳琅" -> "琳琅_xxx"；若已自带 _ / - / 空格分隔符则保留）
  const rawCustomPrefix = (options?.customPrefix || '').trim();
  if (rawCustomPrefix) {
    const hasTrailingSep = /[_\-\s]$/.test(rawCustomPrefix);
    const cleanPre = sanitizeFilename(rawCustomPrefix, illegalMode);
    if (cleanPre && cleanPre !== 'output') {
      const sep = hasTrailingSep ? rawCustomPrefix.slice(-1) : '_';
      baseName = sanitizeFilename(`${cleanPre}${sep}${baseName}`, illegalMode);
    }
  }

  // 可选自定义后缀（如 "成片" -> "xxx_成片"）
  const rawCustomSuffix = (options?.customSuffix || '').trim();
  if (rawCustomSuffix) {
    const hasLeadingSep = /^[_\-\s]/.test(rawCustomSuffix);
    const cleanSuf = sanitizeFilename(rawCustomSuffix, illegalMode);
    if (cleanSuf && cleanSuf !== 'output') {
      const sep = hasLeadingSep ? rawCustomSuffix[0] : '_';
      const maxCoreLen = Math.max(10, 120 - cleanSuf.length - 1);
      const trimmedCore = baseName.length > maxCoreLen ? baseName.slice(0, maxCoreLen).trim() : baseName;
      baseName = sanitizeFilename(`${trimmedCore}${sep}${cleanSuf}`, illegalMode);
    }
  }

  // 可选末尾布局标签（如 _split3 / _duet）
  if (options?.includeLayoutTag && ctx.layout) {
    const cleanTag = sanitizeFilename(ctx.layout, illegalMode);
    if (cleanTag && cleanTag !== 'output') {
      const suffixRe = new RegExp(`_${cleanTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      if (!suffixRe.test(baseName)) {
        const maxCoreLen = Math.max(10, 120 - cleanTag.length - 1);
        const trimmedCore = baseName.length > maxCoreLen ? baseName.slice(0, maxCoreLen).trim() : baseName;
        baseName = `${trimmedCore}_${cleanTag}`;
      }
    }
  }

  // 如果启用了序号前缀（纯序号/日期模式本身已含序号，不再重复叠加）
  const skipSeqPrefix = source === 'index' || source === 'date';
  if (!skipSeqPrefix && options?.includeIndex && options?.indexFormat && options.indexFormat !== 'none') {
    baseName = applyIndexPrefix(baseName, effectiveIndex, options.indexFormat);
  }

  return baseName;
}

/** 重名去重：第二次出现起加 _2、_3…（大小写不敏感，适配 Windows） */
export function dedupeNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  const used = new Set<string>();
  return names.map((name) => {
    const key = name.toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      seen.set(key, 1);
      return name;
    }
    let k = seen.get(key) ?? 1;
    let candidate: string;
    do {
      k += 1;
      candidate = `${name}_${k}`;
    } while (used.has(candidate.toLowerCase()));
    seen.set(key, k);
    used.add(candidate.toLowerCase());
    return candidate;
  });
}
