/**
 * 富文本标签解析与「点词即改」纯逻辑工具
 * 支持：[color=#hex]...[/color]、[c=#hex]...[/c]、<c #hex>...</c>、[mark=bg:fg]...[/mark]、[bg=#hex]...[/bg]、[b]...[/b]
 */

export interface RichWordStyle {
  color?: string;
  markBg?: string;
  markFg?: string;
  bg?: string;
  bold?: boolean;
}

export interface RichWordToken {
  index: number;
  /** 去除所有富文本标签后的纯词文本 */
  word: string;
  /** 该词或单字标签包裹段在原字符串中的原始切片 */
  rawSegment: string;
  /** 在原字符串中可安全替换的起始偏移（多词包裹组共享组起点） */
  start: number;
  /** 在原字符串中可安全替换的结束偏移（多词包裹组共享组终点） */
  end: number;
  /** 当前词实际携带的样式 */
  style: RichWordStyle;
  /** 若该词位于多词标签组内，记录所属组边界，便于拆分为逐词标签而不破坏嵌套 */
  groupStart?: number;
  groupEnd?: number;
}

export type RichBrushAction =
  | { type: 'color'; color: string }
  | { type: 'mark'; bg: string; fg: string }
  | { type: 'bold' }
  | { type: 'clear' };

interface StackEntry {
  tag: string;
  color?: string;
  markBg?: string;
  markFg?: string;
  bg?: string;
  bold?: boolean;
}

interface InternalToken {
  word: string;
  wordStart: number;
  wordEnd: number;
  style: RichWordStyle;
  groupId: number | null;
}

interface GroupSpan {
  id: number;
  start: number;
  end: number;
  tokenIndices: number[];
}

const ALL_TAGS_RE =
  /\[(\/?)(color|c|bg|mark|size|icon|b|i|u|s)(?:=([^\]]*))?\]|<(\/?)c(?:\s+(#[0-9a-fA-F]{3,8}|[a-zA-Z]+))?>/gi;

function currentStyleFromStack(stack: StackEntry[]): RichWordStyle {
  const style: RichWordStyle = {};
  for (const entry of stack) {
    if (entry.color) style.color = entry.color;
    if (entry.markBg) {
      style.markBg = entry.markBg;
      style.markFg = entry.markFg;
    }
    if (entry.bg) style.bg = entry.bg;
    if (entry.bold) style.bold = true;
  }
  return style;
}

function stripTagsOnly(raw: string): string {
  return raw
    .replace(/\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]/gi, '')
    .replace(/<\/?c(?:\s+[^>]*)?>/gi, '');
}

/** 根据样式格式化单个纯词为无冲突 BBCode 序列 */
export function formatWordWithStyle(word: string, style: RichWordStyle): string {
  let out = word;
  if (style.markBg && style.markFg) {
    out = `[mark=${style.markBg}:${style.markFg}]${out}[/mark]`;
  } else {
    if (style.bg) {
      out = `[bg=${style.bg}]${out}[/bg]`;
    }
    if (style.color) {
      out = `[color=${style.color}]${out}[/color]`;
    }
  }
  if (style.bold) {
    out = `[b]${out}[/b]`;
  }
  return out;
}

/**
 * 将文案解析为按词切分的数组（保留精确偏移，支持 [color]/[mark]/[bg]/[b]/<c #hex>）。
 */
export function tokenizeRichWords(text: string): RichWordToken[] {
  if (!text) return [];

  const stack: StackEntry[] = [];
  const internalTokens: InternalToken[] = [];
  const groups = new Map<number, GroupSpan>();
  let nextGroupId = 1;
  let activeGroupId: number | null = null;
  let lastIndex = 0;

  const pushPlainSlice = (slice: string, baseOffset: number) => {
    const wordRe = /\S+/g;
    let wm: RegExpExecArray | null;
    while ((wm = wordRe.exec(slice)) !== null) {
      const idx = internalTokens.length;
      internalTokens.push({
        word: wm[0],
        wordStart: baseOffset + wm.index,
        wordEnd: baseOffset + wm.index + wm[0].length,
        style: currentStyleFromStack(stack),
        groupId: activeGroupId,
      });
      if (activeGroupId !== null) {
        groups.get(activeGroupId)?.tokenIndices.push(idx);
      }
    }
  };

  ALL_TAGS_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ALL_TAGS_RE.exec(text)) !== null) {
    if (m.index > lastIndex) {
      pushPlainSlice(text.slice(lastIndex, m.index), lastIndex);
    }

    const isHtmlClose = Boolean(m[4]);
    const htmlColor = m[5];
    const isHtmlOpen = m[0].startsWith('<') && !isHtmlClose;
    const isBbClose = Boolean(m[1]);
    const bbName = m[2]?.toLowerCase();
    const bbVal = (m[3] || '').trim();

    if (isHtmlOpen) {
      if (stack.length === 0) {
        activeGroupId = nextGroupId++;
        groups.set(activeGroupId, {
          id: activeGroupId,
          start: m.index,
          end: m.index + m[0].length,
          tokenIndices: [],
        });
      }
      stack.push({ tag: 'html-c', color: htmlColor || undefined });
    } else if (isHtmlClose) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === 'html-c') {
          stack.splice(i, 1);
          break;
        }
      }
      if (stack.length === 0 && activeGroupId !== null) {
        const g = groups.get(activeGroupId);
        if (g) g.end = m.index + m[0].length;
        activeGroupId = null;
      }
    } else if (bbName === 'icon') {
      // [icon=...] 为行内自闭合图标，不入栈
    } else if (!isBbClose && bbName) {
      if (stack.length === 0) {
        activeGroupId = nextGroupId++;
        groups.set(activeGroupId, {
          id: activeGroupId,
          start: m.index,
          end: m.index + m[0].length,
          tokenIndices: [],
        });
      }
      const entry: StackEntry = { tag: bbName };
      if ((bbName === 'color' || bbName === 'c') && bbVal) {
        entry.color = bbVal;
      } else if (bbName === 'bg' && bbVal) {
        entry.bg = bbVal;
      } else if (bbName === 'mark' && bbVal.includes(':')) {
        const [bgPart, fgPart] = bbVal.split(':');
        entry.markBg = bgPart?.trim();
        entry.markFg = fgPart?.trim();
      } else if (bbName === 'b') {
        entry.bold = true;
      }
      stack.push(entry);
    } else if (isBbClose && bbName) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === bbName || ((bbName === 'color' || bbName === 'c') && (stack[i].tag === 'color' || stack[i].tag === 'c'))) {
          stack.splice(i, 1);
          break;
        }
      }
      if (stack.length === 0 && activeGroupId !== null) {
        const g = groups.get(activeGroupId);
        if (g) g.end = m.index + m[0].length;
        activeGroupId = null;
      }
    }

    lastIndex = m.index + m[0].length;
  }

  if (lastIndex < text.length) {
    pushPlainSlice(text.slice(lastIndex), lastIndex);
  }
  // 若存在未闭合标签，收尾组终点至字符串末尾
  if (activeGroupId !== null) {
    const g = groups.get(activeGroupId);
    if (g) g.end = text.length;
  }

  return internalTokens.map((tok, index) => {
    const group = tok.groupId !== null ? groups.get(tok.groupId) : undefined;
    if (group && group.tokenIndices.length === 1) {
      return {
        index,
        word: tok.word,
        rawSegment: text.slice(group.start, group.end),
        start: group.start,
        end: group.end,
        style: tok.style,
      };
    }
    if (group && group.tokenIndices.length > 1) {
      return {
        index,
        word: tok.word,
        rawSegment: text.slice(tok.wordStart, tok.wordEnd),
        start: tok.wordStart,
        end: tok.wordEnd,
        style: tok.style,
        groupStart: group.start,
        groupEnd: group.end,
      };
    }
    return {
      index,
      word: tok.word,
      rawSegment: text.slice(tok.wordStart, tok.wordEnd),
      start: tok.wordStart,
      end: tok.wordEnd,
      style: tok.style,
    };
  });
}

function nextStyleForBrush(cur: RichWordStyle, brush: RichBrushAction): RichWordStyle {
  if (brush.type === 'clear') {
    return {};
  }
  if (brush.type === 'bold') {
    return { ...cur, bold: !cur.bold };
  }
  if (brush.type === 'color') {
    const sameColor = cur.color?.toUpperCase() === brush.color.toUpperCase() && !cur.markBg;
    if (sameColor) {
      return { bold: cur.bold };
    }
    return { bold: cur.bold, color: brush.color };
  }
  // brush.type === 'mark'
  const sameMark = cur.markBg?.toUpperCase() === brush.bg.toUpperCase();
  if (sameMark) {
    return { bold: cur.bold };
  }
  return { bold: cur.bold, markBg: brush.bg, markFg: brush.fg };
}

/**
 * 对指定词汇 Token 应用当前画笔样式（支持单色、高亮胶囊、加粗、擦除及再次点击取消）。
 * 若词汇处于多词闭合标签组中，会自动拆解为独立逐词标签，绝不产生错乱嵌套。
 */
export function applyBrushToWordToken(
  text: string,
  target: RichWordToken,
  brush: RichBrushAction
): string {
  const tokens = tokenizeRichWords(text);
  const current = tokens[target.index];
  if (!current) return text;

  // 单一独立词（未包裹或独享外层标签）：直接原位替换
  if (current.groupStart === undefined || current.groupEnd === undefined) {
    const nextStyle = nextStyleForBrush(current.style, brush);
    const formatted = formatWordWithStyle(current.word, nextStyle);
    return text.slice(0, current.start) + formatted + text.slice(current.end);
  }

  // 多词共享同一组外层标签（例如 [color=#FACC15]God is Good[/color]）：展开整组并逐词重写
  const gStart = current.groupStart;
  const gEnd = current.groupEnd;
  const groupTokens = tokens.filter((t) => t.groupStart === gStart && t.groupEnd === gEnd);
  if (groupTokens.length === 0) return text;

  let rebuilt = '';
  for (let i = 0; i < groupTokens.length; i++) {
    const tok = groupTokens[i];
    if (i > 0) {
      const gap = stripTagsOnly(text.slice(groupTokens[i - 1].end, tok.start));
      rebuilt += gap || ' ';
    }
    const nextStyle =
      tok.index === current.index ? nextStyleForBrush(tok.style, brush) : tok.style;
    rebuilt += formatWordWithStyle(tok.word, nextStyle);
  }
  return text.slice(0, gStart) + rebuilt + text.slice(gEnd);
}
