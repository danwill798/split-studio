/**
 * 富文本标签解析、序列化与区间编辑纯逻辑工具
 *
 * 兼容 TextCard.compileRichTextToHtml 支持的全部 BBCode 标签：
 * [color=#hex]、[c=#hex]、<c #hex>...</c>、[bg=#hex]、[mark=bg:fg]、[size=130%]、[b]、[i]、[u]、[s]、[icon=id]
 */

export interface RichRun {
  /** 纯文本内容；icon 段为 '' */
  text: string;
  /** 内嵌图标 id（如 'siren'） */
  icon?: string;
  color?: string;
  markBg?: string;
  markFg?: string;
  bg?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** 局部字号字符串，例如 '130%' */
  size?: string;
}

export type RichRunStyle = Omit<RichRun, 'text' | 'icon'>;

const STYLE_KEYS: Array<keyof RichRunStyle> = [
  'color',
  'markBg',
  'markFg',
  'bg',
  'bold',
  'italic',
  'underline',
  'strike',
  'size',
];

function safeColor(v: string): string | null {
  const s = v.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
  if (/^(rgb|rgba|hsl|hsla)\(\s*[\d.\s,%/-]+\)$/i.test(s)) return s;
  if (/^[a-z]{3,20}$/i.test(s)) return s;
  return null;
}

function safeSize(v: string): string | null {
  const s = v.trim();
  const m = /^(\d{1,3}(?:\.\d+)?)(%|px|em)?$/i.exec(s);
  if (!m) return null;
  return `${m[1]}${m[2] || '%'}`;
}

export function extractStyle(run: RichRun): RichRunStyle {
  const out: RichRunStyle = {};
  if (run.color) out.color = run.color;
  if (run.markBg) out.markBg = run.markBg;
  if (run.markFg) out.markFg = run.markFg;
  if (run.bg) out.bg = run.bg;
  if (run.bold) out.bold = true;
  if (run.italic) out.italic = true;
  if (run.underline) out.underline = true;
  if (run.strike) out.strike = true;
  if (run.size) out.size = run.size;
  return out;
}

export function sameRunStyle(a: RichRunStyle, b: RichRunStyle): boolean {
  for (const k of STYLE_KEYS) {
    if ((a[k] ?? undefined) !== (b[k] ?? undefined)) return false;
  }
  return true;
}

export function mergeRuns(runs: RichRun[]): RichRun[] {
  const out: RichRun[] = [];
  for (const r of runs) {
    if (r.icon) {
      out.push({ text: '', icon: r.icon });
      continue;
    }
    if (!r.text) continue;
    const style = extractStyle(r);
    const prev = out[out.length - 1];
    if (prev && !prev.icon && sameRunStyle(extractStyle(prev), style)) {
      prev.text += r.text;
    } else {
      out.push({ text: r.text, ...style });
    }
  }
  return out;
}

type Token =
  | { kind: 'text'; raw: string }
  | { kind: 'icon'; raw: string; icon: string }
  | { kind: 'open'; raw: string; tag: string; patch: RichRunStyle }
  | { kind: 'close'; raw: string; tag: string };

const TAG_RE =
  /(\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]|<\/?c(?:\s+(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]+))?\s*>)/gi;

function tokenizeBBCode(input: string): Token[] {
  const tokens: Token[] = [];
  let lastIdx = 0;
  TAG_RE.lastIndex = 0;
  let m: RegExpExecArray | null;

  while ((m = TAG_RE.exec(input)) !== null) {
    if (m.index > lastIdx) {
      tokens.push({ kind: 'text', raw: input.slice(lastIdx, m.index) });
    }
    const raw = m[0];
    lastIdx = TAG_RE.lastIndex;

    // <c #hex> / </c>
    if (raw.startsWith('<')) {
      if (/^<\/c>$/i.test(raw)) {
        tokens.push({ kind: 'close', raw, tag: 'c-html' });
      } else {
        const cm = /^<c\s+(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)\s*>$/i.exec(raw);
        const col = cm ? safeColor(cm[1]) : null;
        if (col) {
          tokens.push({ kind: 'open', raw, tag: 'c-html', patch: { color: col } });
        } else {
          tokens.push({ kind: 'text', raw });
        }
      }
      continue;
    }

    const inner = raw.slice(1, -1);
    if (inner.startsWith('/')) {
      const name = inner.slice(1).trim().toLowerCase();
      if (name === 'icon') {
        tokens.push({ kind: 'text', raw });
      } else {
        const normTag = name === 'c' ? 'color' : name;
        tokens.push({ kind: 'close', raw, tag: normTag });
      }
      continue;
    }

    const eqIdx = inner.indexOf('=');
    const name = (eqIdx >= 0 ? inner.slice(0, eqIdx) : inner).trim().toLowerCase();
    const arg = eqIdx >= 0 ? inner.slice(eqIdx + 1).trim() : '';

    if (name === 'icon') {
      if (arg && /^[a-z0-9_-]+$/i.test(arg)) {
        tokens.push({ kind: 'icon', raw, icon: arg });
      } else {
        tokens.push({ kind: 'text', raw });
      }
      continue;
    }

    if ((name === 'color' || name === 'c') && eqIdx >= 0) {
      const c = safeColor(arg);
      if (c) tokens.push({ kind: 'open', raw, tag: 'color', patch: { color: c } });
      else tokens.push({ kind: 'text', raw });
    } else if (name === 'bg' && eqIdx >= 0) {
      const c = safeColor(arg);
      if (c) tokens.push({ kind: 'open', raw, tag: 'bg', patch: { bg: c } });
      else tokens.push({ kind: 'text', raw });
    } else if (name === 'mark' && eqIdx >= 0) {
      const colonIdx = arg.indexOf(':');
      const bg = colonIdx >= 0 ? safeColor(arg.slice(0, colonIdx)) : null;
      const fg = colonIdx >= 0 ? safeColor(arg.slice(colonIdx + 1)) : null;
      if (bg && fg) {
        tokens.push({
          kind: 'open',
          raw,
          tag: 'mark',
          patch: { markBg: bg, markFg: fg },
        });
      } else {
        tokens.push({ kind: 'text', raw });
      }
    } else if (name === 'size' && eqIdx >= 0) {
      const sz = safeSize(arg);
      if (sz) tokens.push({ kind: 'open', raw, tag: 'size', patch: { size: sz } });
      else tokens.push({ kind: 'text', raw });
    } else if (eqIdx < 0 && (name === 'b' || name === 'i' || name === 'u' || name === 's')) {
      const patch: RichRunStyle =
        name === 'b'
          ? { bold: true }
          : name === 'i'
          ? { italic: true }
          : name === 'u'
          ? { underline: true }
          : { strike: true };
      tokens.push({ kind: 'open', raw, tag: name, patch });
    } else {
      tokens.push({ kind: 'text', raw });
    }
  }

  if (lastIdx < input.length) {
    tokens.push({ kind: 'text', raw: input.slice(lastIdx) });
  }
  return tokens;
}

/**
 * 把 BBCode 字符串解析为结构化 RichRun 序列。
 * - 支持嵌套（例如 [color][b]x[/b][/color]）
 * - 未闭合或孤立闭合标签保留为普通文本，不抛错
 */
export function parseRuns(bbcode: string): RichRun[] {
  if (!bbcode) return [];
  const tokens = tokenizeBBCode(bbcode);

  // 先配对已闭合的 open/close token；未配对的降级为普通文本
  const matched = new Array<boolean>(tokens.length).fill(false);
  const stack: Array<{ idx: number; tag: string }> = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === 'open') {
      stack.push({ idx: i, tag: t.tag });
    } else if (t.kind === 'close') {
      let found = -1;
      for (let j = stack.length - 1; j >= 0; j--) {
        if (stack[j].tag === t.tag) {
          found = j;
          break;
        }
      }
      if (found >= 0) {
        matched[stack[found].idx] = true;
        matched[i] = true;
        stack.splice(found, stack.length - found);
      }
    }
  }

  const runs: RichRun[] = [];
  const activeStack: Array<{ tag: string; patch: RichRunStyle }> = [];

  const currentStyle = (): RichRunStyle => {
    const res: RichRunStyle = {};
    for (const item of activeStack) {
      Object.assign(res, item.patch);
    }
    return res;
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === 'icon') {
      runs.push({ text: '', icon: t.icon });
    } else if (t.kind === 'open' && matched[i]) {
      activeStack.push({ tag: t.tag, patch: t.patch });
    } else if (t.kind === 'close' && matched[i]) {
      for (let j = activeStack.length - 1; j >= 0; j--) {
        if (activeStack[j].tag === t.tag) {
          activeStack.splice(j, 1);
          break;
        }
      }
    } else {
      runs.push({ text: t.raw, ...currentStyle() });
    }
  }

  return mergeRuns(runs);
}

function serializeStyledText(text: string, style: RichRunStyle): string {
  let out = text;
  if (style.strike) out = `[s]${out}[/s]`;
  if (style.underline) out = `[u]${out}[/u]`;
  if (style.italic) out = `[i]${out}[/i]`;
  if (style.bold) out = `[b]${out}[/b]`;
  if (style.markBg && style.markFg) out = `[mark=${style.markBg}:${style.markFg}]${out}[/mark]`;
  else if (style.bg) out = `[bg=${style.bg}]${out}[/bg]`;
  if (style.color) out = `[color=${style.color}]${out}[/color]`;
  if (style.size) out = `[size=${style.size}]${out}[/size]`;
  return out;
}

/**
 * 把 RichRun 序列化为规范且标签平衡的 BBCode（相邻同样式自动合并；无样式则为纯文本）
 */
export function serializeRuns(runs: RichRun[]): string {
  const merged = mergeRuns(runs);
  let out = '';
  for (const r of merged) {
    if (r.icon) {
      out += `[icon=${r.icon}]`;
    } else if (r.text) {
      out += serializeStyledText(r.text, extractStyle(r));
    }
  }
  return out;
}

/** 提取纯文本；icon 段计 1 个字符 `\uFFFC` */
export function runsPlainText(runs: RichRun[]): string {
  let s = '';
  for (const r of runs) {
    s += r.icon ? '\uFFFC' : r.text;
  }
  return s;
}

function applyPatchToStyle(base: RichRunStyle, patch: Partial<RichRunStyle>): RichRunStyle {
  const next: RichRunStyle = { ...base };
  for (const k of STYLE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(patch, k)) {
      const val = patch[k];
      if (val === undefined || val === false || val === '') {
        delete next[k];
      } else {
        (next as Record<string, unknown>)[k] = val;
      }
    }
  }
  return next;
}

/**
 * 按 runsPlainText 的字符偏移区间 `[start, end)` 应用样式补丁或 `'clear'`
 */
export function applyStyleToRange(
  runs: RichRun[],
  start: number,
  end: number,
  patch: Partial<RichRunStyle> | 'clear'
): RichRun[] {
  const s = Math.max(0, start);
  const e = Math.max(s, end);
  if (s >= e) return mergeRuns(runs);

  const out: RichRun[] = [];
  let pos = 0;

  for (const r of runs) {
    const len = r.icon ? 1 : r.text.length;
    const rStart = pos;
    const rEnd = pos + len;
    pos = rEnd;

    if (rEnd <= s || rStart >= e) {
      out.push({ ...r });
      continue;
    }

    if (r.icon) {
      out.push({ text: '', icon: r.icon });
      continue;
    }

    const baseStyle = extractStyle(r);
    const nextStyle = patch === 'clear' ? {} : applyPatchToStyle(baseStyle, patch);
    const sliceStart = Math.max(0, s - rStart);
    const sliceEnd = Math.min(len, e - rStart);

    if (sliceStart > 0) {
      out.push({ text: r.text.slice(0, sliceStart), ...baseStyle });
    }
    if (sliceEnd > sliceStart) {
      out.push({ text: r.text.slice(sliceStart, sliceEnd), ...nextStyle });
    }
    if (sliceEnd < len) {
      out.push({ text: r.text.slice(sliceEnd), ...baseStyle });
    }
  }

  return mergeRuns(out);
}

/** 在纯文本偏移处插入 `[icon=...]` */
export function insertIconAt(runs: RichRun[], offset: number, icon: string): RichRun[] {
  if (!icon) return mergeRuns(runs);
  const target = Math.max(0, offset);
  const out: RichRun[] = [];
  let pos = 0;
  let inserted = false;

  for (const r of runs) {
    const len = r.icon ? 1 : r.text.length;
    const rStart = pos;
    const rEnd = pos + len;
    pos = rEnd;

    if (!inserted && target <= rStart) {
      out.push({ text: '', icon });
      inserted = true;
    }

    if (!inserted && !r.icon && target > rStart && target < rEnd) {
      const splitAt = target - rStart;
      const style = extractStyle(r);
      out.push({ text: r.text.slice(0, splitAt), ...style });
      out.push({ text: '', icon });
      out.push({ text: r.text.slice(splitAt), ...style });
      inserted = true;
    } else {
      out.push({ ...r });
    }
  }

  if (!inserted) {
    out.push({ text: '', icon });
  }
  return mergeRuns(out);
}

/** 按硬换行 `'\n'` 切分 runs（`'\n'` 本身不保留），每行内部标签独立 */
export function splitRunsByNewline(runs: RichRun[]): RichRun[][] {
  const lines: RichRun[][] = [[]];
  for (const r of runs) {
    if (r.icon) {
      lines[lines.length - 1].push({ text: '', icon: r.icon });
      continue;
    }
    if (!r.text.includes('\n')) {
      if (r.text) lines[lines.length - 1].push({ ...r });
      continue;
    }
    const style = extractStyle(r);
    const parts = r.text.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) lines.push([]);
      if (parts[i]) {
        lines[lines.length - 1].push({ text: parts[i], ...style });
      }
    }
  }
  return lines.map((line) => mergeRuns(line));
}
