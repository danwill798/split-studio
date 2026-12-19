/**
 * 多工序链路溯源水印纯函数引擎：
 * - 自动从当前任务主视频与启用中的副视频（文件名 / 父文件夹名）提取以 `#` `@` `&`（可自定义）开头的编号；
 * - 同编号自动去重（如多个副视频同属 @YB02 只保留一次），不同编号按顺序累加；
 * - 支持在侧边栏文字水印中自由编排变量模板（{主} / {副} / {全部} + 本道工序自定义后缀），
 *   空变量自动清理多余连接符（绝不出现 `--` 或首尾悬空 `-`）。
 */
import type {
  GridNode,
  ProjectDefaults,
  Row,
  TabLayout,
  WatermarkItem,
  WatermarkTraceConfig,
} from './types.js';
import { DEFAULT_GRID_LAYOUT, resolveGridTree } from './layout.js';

export const DEFAULT_WATERMARK_TRACE_CONFIG: Required<WatermarkTraceConfig> = {
  enabled: false,
  prefixes: '#, @, &',
  separator: '-',
  fromFilename: true,
  fromParentDir: true,
  dedupeAcrossRoles: true,
  caseInsensitiveDedupe: true,
  singleLineAutoShrink: true,
  minFontSize: 10,
};

const TRACE_VAR_RE = /\{(主|副|全部|main|sub|all)\}/i;
const TRACE_VAR_GLOBAL_RE = /\{(主|副|全部|main|sub|all)\}/gi;

const COMMON_EMAIL_DOMAIN_RE = /^\.[a-z]{2,10}(?:\.[a-z]{2,6})?(?:[^A-Za-z0-9]|$)/i;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
}

function unwrapPrefixToken(raw: string): string {
  let s = raw.trim();
  // 剥离成对引号 / 反引号 / 括号（如 `JD`, 'JD', "JD", (JD), [JD], 【JD】）
  for (let i = 0; i < 2; i++) {
    if (
      s.length >= 2 &&
      ((s.startsWith('`') && s.endsWith('`')) ||
        (s.startsWith("'") && s.endsWith("'")) ||
        (s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith('(') && s.endsWith(')')) ||
        (s.startsWith('[') && s.endsWith(']')) ||
        (s.startsWith('（') && s.endsWith('）')) ||
        (s.startsWith('【') && s.endsWith('】')))
    ) {
      s = s.slice(1, -1).trim();
    } else {
      break;
    }
  }
  return s;
}

/**
 * 解析识别前缀列表（支持逗号/顿号/分号/竖线/空格/反引号/括号分隔多字符词组，同时向下兼容无分隔符写法）：
 * - "#, @, &, JD" -> ['#', '@', '&', 'JD']
 * - "`#` `@` `&` `JD`" -> ['#', '@', '&', 'JD']
 * - "#@&JD"（未写分隔符时的智能兜底：每个符号独立，连续字母/中文作为整组词）-> ['#', '@', '&', 'JD']
 */
export function parseTracePrefixes(raw?: string | null): string[] {
  const src = typeof raw === 'string' ? raw.trim() : '';
  if (!src) return ['#', '@', '&'];

  const hasExplicitDelims = /[\s,，、;；|]/.test(src) || /[`'"()\[\]（）【】]/.test(src);
  const rawTokens: string[] = [];

  if (hasExplicitDelims) {
    // 优先识别带引号/括号包裹的项，以及按分隔符切分的项
    const delimMatches =
      src.match(
        /`[^`]+`|'[^']+'|"[^"]+"|\([^)]+\)|\[[^\]]+\]|（[^）]+）|【[^】]+】|[^\s,，、;；|]+/g
      ) || [];
    for (const part of delimMatches) {
      const unwrapped = unwrapPrefixToken(part);
      if (unwrapped) rawTokens.push(unwrapped);
    }
  } else {
    // 无分隔符写法（如 "#@&" 或 "#@&JD"）：非字母数字的符号逐个拆开，连续字母/数字/中文合并为词组
    const plainMatches = src.match(/[A-Za-z0-9\u4e00-\u9fa5]+|[^A-Za-z0-9\u4e00-\u9fa5]/g) || [];
    for (const part of plainMatches) {
      if (part) rawTokens.push(part);
    }
  }

  // 若某个拆出的 token 仍像 "#@&JD"（既含符号又紧跟字母，且用户没用引号包裹），进一步拆出前导/尾随单符号与字母词组
  const expanded: string[] = [];
  for (const tok of rawTokens) {
    if (/^[^A-Za-z0-9\u4e00-\u9fa5]{2,}$/.test(tok) && new Set(tok.split('')).size > 1) {
      // 如 "#@&" 拆成 "#", "@", "&"（相同重复符号如 "##" 保留整体）
      expanded.push(...tok.split(''));
    } else if (/^[^A-Za-z0-9\u4e00-\u9fa5]{2,}[A-Za-z0-9\u4e00-\u9fa5]+$/.test(tok)) {
      // 如 "#@&JD" -> '#', '@', '&', 'JD'
      const parts = tok.match(/[A-Za-z0-9\u4e00-\u9fa5]+|[^A-Za-z0-9\u4e00-\u9fa5]/g) || [tok];
      expanded.push(...parts);
    } else {
      expanded.push(tok);
    }
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of expanded) {
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.length > 0 ? out : ['#', '@', '&'];
}

export function normalizeWatermarkTraceConfig(
  raw?: WatermarkTraceConfig | null
): Required<WatermarkTraceConfig> {
  const parsedPrefixes = parseTracePrefixes(raw?.prefixes);
  const prefixes = parsedPrefixes.join(', ');
  const separator =
    typeof raw?.separator === 'string' && raw.separator.length > 0
      ? raw.separator.slice(0, 6)
      : DEFAULT_WATERMARK_TRACE_CONFIG.separator;
  const minFontSize =
    typeof raw?.minFontSize === 'number' && Number.isFinite(raw.minFontSize)
      ? Math.max(6, Math.min(48, Math.round(raw.minFontSize)))
      : DEFAULT_WATERMARK_TRACE_CONFIG.minFontSize;

  return {
    enabled: Boolean(raw?.enabled),
    prefixes,
    separator,
    fromFilename: raw?.fromFilename !== false,
    fromParentDir: raw?.fromParentDir !== false,
    dedupeAcrossRoles: raw?.dedupeAcrossRoles !== false,
    caseInsensitiveDedupe: raw?.caseInsensitiveDedupe !== false,
    singleLineAutoShrink: raw?.singleLineAutoShrink !== false,
    minFontSize,
  };
}

/** 判断水印文本中是否包含动态溯源变量（{主} / {副} / {全部}） */
export function hasWatermarkTraceVariables(text?: string | null): boolean {
  if (!text) return false;
  return TRACE_VAR_RE.test(text);
}

/**
 * 判断某条水印是否开启了动态溯源：
 * - 显式设置 trace.enabled === false -> 强制关闭；
 * - 显式设置 trace.enabled === true -> 强制开启；
 * - 未显式设置（兼容旧数据）-> 仅当文字中已含 {主}/{副}/{全部} 变量时视为开启，普通文字水印默认关闭。
 */
export function isWatermarkTraceEnabled(
  wm?: Pick<WatermarkItem, 'type' | 'text' | 'trace'> | null
): boolean {
  if (!wm || wm.type !== 'text') return false;
  if (wm.trace?.enabled === false) return false;
  if (wm.trace?.enabled === true) return true;
  return hasWatermarkTraceVariables(wm.text);
}

/** 为单个识别前缀构造编号 token 正则片段（供水印提取与封面标题首尾清洗共用，保证规则 100% 同步） */
export function buildTraceTokenPattern(prefix: string, withWordBoundary = false): string {
  const esc = escapeRegExp(prefix);
  // 1) 纯英文词组前缀（如 JD, BF, YTB）：后接数字编号（如 JD409、JD001），避免误伤普通英文单词
  if (/^[A-Za-z]+$/.test(prefix)) {
    return `${withWordBoundary ? '(?<![A-Za-z0-9])' : ''}(?:${esc})[0-9][A-Za-z0-9]*`;
  }
  // 2) 含数字的字母数字前缀（如 A1, V2）：后接可选编号
  if (/^[A-Za-z0-9]+$/.test(prefix)) {
    return `${withWordBoundary ? '(?<![A-Za-z0-9])' : ''}(?:${esc})[A-Za-z0-9]*`;
  }
  // 3) 中文词组前缀（如 小夏, 剪辑）：后接可选字母数字编号
  if (/^[\u4e00-\u9fa5]/.test(prefix)) {
    return `(?:${esc})[A-Za-z0-9\\u4e00-\\u9fa5]{0,11}`;
  }
  // 4) 纯特殊符号前缀（如 #, @, &, $）：后接英文数字编号或中文短编号
  if (/^[^A-Za-z0-9\u4e00-\u9fa5]+$/.test(prefix)) {
    return `(?:${esc})(?:[A-Za-z0-9]+|[\\u4e00-\\u9fa5][\\u4e00-\\u9fa5A-Za-z0-9]{0,11})`;
  }
  // 5) 符号+字母/中文组合前缀（如 #BF, @LL）：后接可选编号
  return `(?:${esc})[A-Za-z0-9\\u4e00-\\u9fa5]{0,11}`;
}

/** 汇总项目所有「已开启」动态溯源水印的识别前缀列表（去重保序），供封面标题清洗与动态溯源保持完全同步 */
export function collectActiveTracePrefixes(watermarks?: WatermarkItem[] | null): string[] {
  if (!Array.isArray(watermarks) || watermarks.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const wm of watermarks) {
    if (!wm || !isWatermarkTraceEnabled(wm)) continue;
    const list = parseTracePrefixes(wm.trace?.prefixes ?? DEFAULT_WATERMARK_TRACE_CONFIG.prefixes);
    for (const p of list) {
      const key = p.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

/**
 * 仅按当前已启用的动态溯源识别前缀，双向链式剥离标题首尾的溯源编号（如 _JD409、_JD409-@LL04-#TAG05、JD409-@LL04_、(JD409)）：
 * - 不写死任何固定代号（未配置的前缀绝不误删）；
 * - 绝不触碰标题正文中间的文字；
 * - 保护自然标题如 "#1 Reason..." / "Rank #1" 不被空格分隔的纯数字 # 号误伤。
 */
export function stripTraceTagsFromTitleEdges(
  input: string,
  tracePrefixes?: string[] | null
): string {
  if (!input || !Array.isArray(tracePrefixes) || tracePrefixes.length === 0) return input;
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of tracePrefixes) {
    const p = typeof raw === 'string' ? raw.trim() : '';
    if (!p) continue;
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(p);
  }
  if (unique.length === 0) return input;

  const sorted = [...unique].sort((a, b) => b.length - a.length);
  const tokenAlt = sorted.map((p) => buildTraceTokenPattern(p, false)).join('|');
  // 支持多个溯源标签无缝紧贴连写（如 _@YB02#ZXW09&GEX02）以及 _ / - 连接写法（如 _JD409-@LL04-#TAG05）
  const tightTokenChain = `(?:${tokenAlt})(?:[_＿\\-–—]*(?:${tokenAlt}))*`;

  const trailingBracketRe = new RegExp(
    `\\s*[\\(\\[（【]\\s*(?:${tokenAlt})(?:[\\s_＿\\-–—]*(?:${tokenAlt}))*\\s*[\\)\\]）】]\\s*$`,
    'i'
  );
  const trailingDelimRe = new RegExp(`([\\s_＿\\-–—]+)(${tightTokenChain})\\s*$`, 'i');
  const leadingBracketRe = new RegExp(
    `^[\\(\\[（【]\\s*(?:${tokenAlt})(?:[\\s_＿\\-–—]*(?:${tokenAlt}))*\\s*[\\)\\]）】]\\s*[-_＿\\.\\s]*(?=\\S)`,
    'i'
  );
  const leadingDelimRe = new RegExp(`^(${tightTokenChain})(\\s*[-_＿\\.\\s]+\\s*)(?=\\S)`, 'i');

  const stripPlainEdges = (plain: string): string => {
    let name = plain;
    for (let i = 0; i < 8; i++) {
      const prev = name;

      // 1) 末尾括号包裹的溯源编号（如 "Title (JD409)"、"Title [#BF01-@LL04]"）
      const afterTrailBracket = name.replace(trailingBracketRe, '');
      if (afterTrailBracket.trim()) name = afterTrailBracket;

      // 2) 末尾分隔符 + 溯源编号（如 "Title_JD409"、"Title-#TAG05"、"Title_JD409-@LL04"）
      name = name.replace(trailingDelimRe, (full, sep: string, tok: string, offset: number) => {
        const head = name.slice(0, offset);
        if (!head.trim()) return full;
        // 保护自然末尾 "#1" / "#2"（仅纯空格分隔且为 # + 1~2 位数字）
        if (/^\s+$/.test(sep) && /^#\d{1,2}$/.test(tok)) return full;
        return '';
      });

      // 3) 开头括号包裹的溯源编号（如 "[JD409] Title"）
      name = name.replace(leadingBracketRe, '');

      // 4) 开头溯源编号 + 分隔符（如 "JD409_Title"、"JD409-@LL04_Title"、"#BF01-Title"）
      name = name.replace(leadingDelimRe, (full, tok: string, sep: string) => {
        // 保护自然开头 "#1 Reason God Loves You"（仅纯空格分隔且为 # + 1~2 位数字）
        if (/^\s+$/.test(sep) && /^#\d{1,2}$/.test(tok)) return full;
        return '';
      });

      if (name === prev) break;
    }
    return name;
  };

  // 兼容整段被富文本标签包裹的标题（如 "[color=#064E3B]Title_JD038[/color]"）
  const leadTagsMatch = /^(?:\s*(?:\[(?:color|c|bg|mark|size|b|i|u|s)(?:=[^\]]+)?\]|<c\s+[^>]+>))+/i.exec(input);
  const trailTagsMatch = /(?:\[\/(?:color|c|bg|mark|size|b|i|u|s)\]|<\/c>)\s*$/i.exec(input);
  if (leadTagsMatch || trailTagsMatch) {
    const lead = leadTagsMatch ? leadTagsMatch[0] : '';
    const afterLead = input.slice(lead.length);
    const trailAllMatch = /((?:\[\/(?:color|c|bg|mark|size|b|i|u|s)\]|<\/c>)\s*)+$/i.exec(afterLead);
    const trail = trailAllMatch ? trailAllMatch[0] : '';
    const inner = trail ? afterLead.slice(0, afterLead.length - trail.length) : afterLead;
    if (inner) {
      const cleanedInner = stripPlainEdges(inner);
      if (cleanedInner !== inner) {
        return `${lead}${cleanedInner}${trail}`;
      }
    }
  }

  return stripPlainEdges(input);
}

/** 从一段纯文本（文件名或目录名）中提取所有以指定前缀（单符号或多字符词组）开头的编号 token */
export function extractTraceTagsFromText(
  input: string,
  prefixes = DEFAULT_WATERMARK_TRACE_CONFIG.prefixes
): string[] {
  if (!input) return [];
  const prefixList = parseTracePrefixes(prefixes);
  if (prefixList.length === 0) return [];

  // 长前缀优先，防止短前缀抢先吞掉多字符前缀（如 '##' 优先于 '#', 'JD' 优先于 'J'）
  const sorted = [...prefixList].sort((a, b) => b.length - a.length);
  const branches = sorted.map((p) => buildTraceTokenPattern(p, true));

  const re = new RegExp(branches.join('|'), 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    const token = m[0];
    const idx = m.index;
    const after = input.slice(idx + token.length);
    // 排除邮箱地址（如 user@gmail.com）
    if (
      token.startsWith('@') &&
      idx > 0 &&
      /[A-Za-z0-9.]/.test(input[idx - 1]) &&
      COMMON_EMAIL_DOMAIN_RE.test(after)
    ) {
      continue;
    }
    out.push(token);
  }
  return out;
}

function stripKnownExtension(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, '');
}

function dedupeTags(tags: string[], caseInsensitive: boolean): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const key = caseInsensitive ? tag.toLowerCase() : tag;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/**
 * 从单个媒体文件路径提取溯源编号：
 * - 先扫描父文件夹（最多向上 2 层有符号目录，如 @YB02/子目录/001.mp4），再扫描去后缀文件名，
 *   保留「上游文件夹 → 当前文件名」的工序顺序并自动去重。
 */
export function extractTraceTagsFromPath(
  filePath?: string | null,
  rawConfig?: WatermarkTraceConfig | null
): string[] {
  if (!filePath || typeof filePath !== 'string') return [];
  const trimmed = filePath.trim();
  if (!trimmed) return [];
  const cfg = normalizeWatermarkTraceConfig(rawConfig);
  const normalized = trimmed.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length === 0) return [];

  const fileName = parts[parts.length - 1];
  const dirParts = parts.slice(0, -1).filter((seg) => !/^[A-Za-z]:$/.test(seg));
  const collected: string[] = [];

  if (cfg.fromParentDir && dirParts.length > 0) {
    // 最多检查最近 2 级父目录（祖父 → 父），跳过不含任何前缀符号的普通目录
    const recentDirs = dirParts.slice(-2);
    for (const dirName of recentDirs) {
      collected.push(...extractTraceTagsFromText(dirName, cfg.prefixes));
    }
  }
  if (cfg.fromFilename && fileName) {
    collected.push(...extractTraceTagsFromText(stripKnownExtension(fileName), cfg.prefixes));
  }
  return dedupeTags(collected, cfg.caseInsensitiveDedupe);
}

export interface WatermarkRowContext {
  layout?: TabLayout;
  gridLayout?: GridNode | null;
  defaults?: Partial<ProjectDefaults> | null;
}

function collectSubRolePaths(
  row: Row,
  role: string,
  defaults?: Partial<ProjectDefaults> | null
): string[] {
  const out: string[] = [];
  const push = (p?: string | null) => {
    if (typeof p === 'string' && p.trim()) out.push(p.trim());
  };
  const pushExtras = (clips?: Array<{ path?: string }> | null) => {
    if (!Array.isArray(clips)) return;
    for (const c of clips) push(c?.path);
  };

  if (role === 'short1') {
    const masterOn = (row.enableIntroOutro ?? true) !== false;
    const introOn = masterOn && (row.enableIntro ?? defaults?.enableIntro ?? true) !== false;
    const outroOn = masterOn && (row.enableOutro ?? defaults?.enableOutro ?? true) !== false;
    if (introOn) push(row.shortIntro);
    push(row.shortLoop);
    pushExtras(row.shortExtraClips);
    if (outroOn) push(row.shortOutro);
    return out;
  }
  if (role === 'short2') {
    push(row.shortLoopRight);
    return out;
  }
  const slotMap: Record<string, string | undefined> = {
    short3: row.shortLoop3,
    short4: row.shortLoop4,
    short5: row.shortLoop5,
    short6: row.shortLoop6,
    short7: row.shortLoop7,
    short8: row.shortLoop8,
    short9: row.shortLoop9,
  };
  push(slotMap[role]);
  return out;
}

/**
 * 收集本条任务在当前布局下真正参与合成的主视频与副视频路径：
 * - 单屏 (single) 不包含副视频；
 * - 双屏/对播/画中画收集 short1；三分屏收集 short1 + short2；
 * - 多格 (grid) 严格按当前 gridLayout 实际存在的格子角色顺序收集，绝不混入切版式后残留的未启用旧副槽位。
 */
export function collectRowMediaPathsForWatermark(
  row?: Row | null,
  ctx?: WatermarkRowContext
): { mainPaths: string[]; subPaths: string[] } {
  if (!row) return { mainPaths: [], subPaths: [] };

  const mainPaths: string[] = [];
  if (row.longVideo && row.longVideo.trim()) mainPaths.push(row.longVideo.trim());
  if (Array.isArray(row.longExtraClips)) {
    for (const c of row.longExtraClips) {
      if (c?.path && c.path.trim()) mainPaths.push(c.path.trim());
    }
  }

  const effectiveLayout: TabLayout = row.layout || ctx?.layout || 'split2';
  const subPaths: string[] = [];

  if (effectiveLayout === 'single') {
    return { mainPaths, subPaths };
  }

  if (effectiveLayout === 'grid') {
    const tree = row.gridLayout || ctx?.gridLayout || DEFAULT_GRID_LAYOUT;
    const { cells } = resolveGridTree(tree, 1080, 1920);
    const seenRoles = new Set<string>();
    for (const cell of cells) {
      if (cell.role === 'long' || seenRoles.has(cell.role)) continue;
      seenRoles.add(cell.role);
      subPaths.push(...collectSubRolePaths(row, cell.role, ctx?.defaults));
    }
    return { mainPaths, subPaths };
  }

  if (effectiveLayout === 'split3') {
    subPaths.push(...collectSubRolePaths(row, 'short1', ctx?.defaults));
    subPaths.push(...collectSubRolePaths(row, 'short2', ctx?.defaults));
    return { mainPaths, subPaths };
  }

  // split2 / duet / pip
  subPaths.push(...collectSubRolePaths(row, 'short1', ctx?.defaults));
  return { mainPaths, subPaths };
}

export interface WatermarkTraceResolution {
  resolvedText: string;
  hasVariables: boolean;
  mainTags: string[];
  subTags: string[];
  allTags: string[];
}

/** 清理因某个变量为空导致的多余连续连接符与首尾孤立连接符（如 #BF01--JD001 -> #BF01-JD001） */
function cleanupEmptyJoiners(text: string, sep: string): string {
  if (!text) return '';
  const escSep = escapeRegExp(sep);
  let out = text;
  // 折叠连续重复的连接符（如 -- -> -）
  out = out.replace(new RegExp(`(?:${escSep}){2,}`, 'g'), sep);
  // 清理空白后紧跟连接符（如 "AI Generated -JD001" -> "AI Generated JD001"）或行首尾悬空连接符
  out = out.replace(new RegExp(`(^|\\s)${escSep}+(?=\\S)`, 'g'), '$1');
  out = out.replace(new RegExp(`${escSep}+(?=\\s|$)`, 'g'), '');
  // 折叠多余空格
  out = out.replace(/[ \t]{2,}/g, ' ').trim();
  return out;
}

/** 关闭溯源时剔除模板中的 {主}/{副}/{全部} 占位符并清理多余连接符，绝不把原始变量字面量印到视频上 */
export function stripTraceVariables(rawTemplate: string, sep = '-'): string {
  if (!rawTemplate || !hasWatermarkTraceVariables(rawTemplate)) return rawTemplate;
  return rawTemplate
    .replace(TRACE_VAR_GLOBAL_RE, '')
    .split('\n')
    .map((line) => cleanupEmptyJoiners(line, sep))
    .join('\n')
    .trim();
}

/** 解析单条水印在指定任务行上的最终展示文本与拆解明细 */
export function resolveWatermarkTraceForRow(
  wm: WatermarkItem,
  row?: Row | null,
  ctx?: WatermarkRowContext
): WatermarkTraceResolution {
  const rawTemplate = wm.text || '';
  const traceOn = isWatermarkTraceEnabled(wm);
  const hasVars = traceOn && hasWatermarkTraceVariables(rawTemplate);
  const cfg = normalizeWatermarkTraceConfig(wm.trace);

  if (!traceOn) {
    return {
      resolvedText: stripTraceVariables(rawTemplate, cfg.separator),
      hasVariables: false,
      mainTags: [],
      subTags: [],
      allTags: [],
    };
  }

  const { mainPaths, subPaths } = collectRowMediaPathsForWatermark(row, ctx);

  const rawMainTags: string[] = [];
  for (const p of mainPaths) {
    rawMainTags.push(...extractTraceTagsFromPath(p, cfg));
  }
  const mainTags = dedupeTags(rawMainTags, cfg.caseInsensitiveDedupe);

  const rawSubTags: string[] = [];
  for (const p of subPaths) {
    rawSubTags.push(...extractTraceTagsFromPath(p, cfg));
  }
  const dedupedSubTags = dedupeTags(rawSubTags, cfg.caseInsensitiveDedupe);

  // 若启用跨主副去重，且模板里同时引用了 {主} 与 {副}，则 {副} 自动剔除 {主} 已出现的同号标记
  const templateHasMain = /\{(主|main)\}/i.test(rawTemplate);
  const mainKeySet = new Set(mainTags.map((t) => (cfg.caseInsensitiveDedupe ? t.toLowerCase() : t)));
  const subTags =
    cfg.dedupeAcrossRoles && templateHasMain
      ? dedupedSubTags.filter((t) => !mainKeySet.has(cfg.caseInsensitiveDedupe ? t.toLowerCase() : t))
      : dedupedSubTags;

  const allTags = dedupeTags([...mainTags, ...dedupedSubTags], cfg.caseInsensitiveDedupe);

  if (!hasVars) {
    return {
      resolvedText: rawTemplate,
      hasVariables: false,
      mainTags,
      subTags: dedupedSubTags,
      allTags,
    };
  }

  const mainStr = mainTags.join(cfg.separator);
  const subStr = subTags.join(cfg.separator);
  const allStr = allTags.join(cfg.separator);

  const expanded = rawTemplate.replace(TRACE_VAR_GLOBAL_RE, (_match, rawKey: string) => {
    const k = rawKey.toLowerCase();
    if (k === '主' || k === 'main') return mainStr;
    if (k === '副' || k === 'sub') return subStr;
    return allStr;
  });

  // 按行清理多余连接符（保留用户手动换行结构）
  const resolvedText = expanded
    .split('\n')
    .map((line) => cleanupEmptyJoiners(line, cfg.separator))
    .join('\n')
    .trim();

  return {
    resolvedText,
    hasVariables: true,
    mainTags,
    subTags,
    allTags,
  };
}

/** 批量将项目水印列表解析为某一条任务行的最终渲染水印数组（供预览、多卡审核与后端 FFmpeg 导出共用） */
export function resolveWatermarksForRow(
  watermarks: WatermarkItem[] | undefined | null,
  row?: Row | null,
  ctx?: WatermarkRowContext
): WatermarkItem[] {
  if (!Array.isArray(watermarks) || watermarks.length === 0) return [];
  return watermarks.map((wm) => {
    if (!wm || wm.type !== 'text' || !hasWatermarkTraceVariables(wm.text)) {
      return wm;
    }
    const traceOn = isWatermarkTraceEnabled(wm);
    const { resolvedText } = resolveWatermarkTraceForRow(wm, row, ctx);
    return {
      ...wm,
      text: resolvedText,
      trace: normalizeWatermarkTraceConfig({ ...wm.trace, enabled: traceOn }),
    };
  });
}
