import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cleanAllRichTextArtifacts } from '../../../remotion/components/TextCard.js';
import { INLINE_ICON_SVGS, InlineIconId } from '../../../shared/inline-icons.js';
import { ensureQuestionPunctuation } from '../../../shared/naming.js';
import {
  applyStyleToRange,
  extractDarkInlineColor,
  extractStyle,
  mergeRuns,
  parseRuns,
  RichRun,
  RichRunStyle,
  runsPlainText,
  serializeRuns,
} from '../../../shared/rich-runs.js';
import { IxButton, IxNote, IxTag } from '../inspector/ix.js';

export interface RichTextEditorProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  minRows?: number;
  showQuestionPunctuation?: boolean;
  /** 外部基础文字颜色，用于自动判断深色字是否需要浅色编辑画布 */
  defaultTextColor?: string;
  /** 编辑画布明暗模式（默认 'auto' 自动检测深色字切换浅底） */
  canvasTone?: 'auto' | 'dark' | 'light';
  style?: React.CSSProperties;
}

/** 判断颜色是否为深色（亮度 < 95），深色字体在暗黑编辑框中需要浅底反衬 */
function isDarkColorHex(hex: string | undefined): boolean {
  const s = (hex || '').trim();
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (!m) return false;
  const full = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 95;
}

/** 根据背景颜色自动选取高对比度前景字色 */
function contrastFg(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return '#000000';
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return luma > 150 ? '#000000' : '#FFFFFF';
}

function findWordRangeAtCursor(text: string, pos: number): { start: number; end: number } | null {
  if (!text) return null;
  const len = text.length;
  if (len === 0) return null;
  const p = Math.max(0, Math.min(len, pos));
  const isWordChar = (ch: string) => /[\w\u4e00-\u9fa5'+-]/i.test(ch);

  let probe = p;
  if (probe === len || !isWordChar(text[probe])) {
    if (probe > 0 && isWordChar(text[probe - 1])) {
      probe--;
    } else {
      return null;
    }
  }

  let s = probe;
  while (s > 0 && isWordChar(text[s - 1])) s--;
  let e = probe;
  while (e < len && isWordChar(text[e])) e++;
  return s < e ? { start: s, end: e } : null;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(val: string): string {
  return escapeHtml(val).replace(/"/g, '&quot;');
}

function hasAnyStyle(style: RichRunStyle): boolean {
  return Boolean(
    style.color ||
      style.bg ||
      (style.markBg && style.markFg) ||
      style.bold ||
      style.italic ||
      style.underline ||
      style.strike ||
      style.size
  );
}

function buildRunCss(style: RichRunStyle): string {
  const css: string[] = [];
  if (style.color) {
    css.push(`color:${style.color}`);
  }
  if (style.markBg && style.markFg) {
    css.push(
      `background:${style.markBg}`,
      `color:${style.markFg}`,
      'padding:0 3px',
      'border-radius:3px',
      '-webkit-box-decoration-break:clone',
      'box-decoration-break:clone'
    );
  } else if (style.bg) {
    css.push(
      `background:${style.bg}`,
      'padding:0 3px',
      'border-radius:3px',
      '-webkit-box-decoration-break:clone',
      'box-decoration-break:clone'
    );
  }
  if (style.bold) css.push('font-weight:800');
  if (style.italic) css.push('font-style:italic');
  if (style.underline && style.strike) css.push('text-decoration:underline line-through');
  else if (style.underline) css.push('text-decoration:underline');
  else if (style.strike) css.push('text-decoration:line-through');
  if (style.size) css.push(`font-size:${style.size}`);
  return css.join(';');
}

function runsToHtml(runs: RichRun[]): string {
  if (runs.length === 0) return '';
  let html = '';
  for (const r of runs) {
    if (r.icon) {
      const iconId = r.icon.trim().toLowerCase() as InlineIconId;
      const svg = INLINE_ICON_SVGS[iconId];
      const inner = svg || `<span style="font-size:10px;opacity:.8">[${escapeHtml(r.icon)}]</span>`;
      html += `<span contenteditable="false" data-icon="${escapeAttr(
        r.icon
      )}" style="display:inline-flex;align-items:center;justify-content:center;vertical-align:-0.15em;width:1.12em;height:1.12em;margin:0 1px;user-select:all;">${inner}</span>`;
      continue;
    }
    if (!r.text) continue;
    const style = extractStyle(r);
    if (!hasAnyStyle(style)) {
      html += escapeHtml(r.text);
      continue;
    }
    const attrs: string[] = ['data-rt="1"'];
    if (style.color) attrs.push(`data-color="${escapeAttr(style.color)}"`);
    if (style.bg) attrs.push(`data-bg="${escapeAttr(style.bg)}"`);
    if (style.markBg) attrs.push(`data-mark-bg="${escapeAttr(style.markBg)}"`);
    if (style.markFg) attrs.push(`data-mark-fg="${escapeAttr(style.markFg)}"`);
    if (style.bold) attrs.push('data-bold="1"');
    if (style.italic) attrs.push('data-italic="1"');
    if (style.underline) attrs.push('data-underline="1"');
    if (style.strike) attrs.push('data-strike="1"');
    if (style.size) attrs.push(`data-size="${escapeAttr(style.size)}"`);
    const css = buildRunCss(style);
    if (css) attrs.push(`style="${escapeAttr(css)}"`);
    html += `<span ${attrs.join(' ')}>${escapeHtml(r.text)}</span>`;
  }
  if (runsPlainText(runs).endsWith('\n')) {
    html += '<br data-rt-sentinel="1" />';
  }
  return html;
}

function readElementStyle(el: Element, inherited: RichRunStyle): RichRunStyle {
  const next: RichRunStyle = { ...inherited };
  if (el.getAttribute('data-rt') === '1') {
    const color = el.getAttribute('data-color');
    const bg = el.getAttribute('data-bg');
    const markBg = el.getAttribute('data-mark-bg');
    const markFg = el.getAttribute('data-mark-fg');
    const size = el.getAttribute('data-size');
    if (color) next.color = color;
    if (bg) next.bg = bg;
    if (markBg) next.markBg = markBg;
    if (markFg) next.markFg = markFg;
    if (el.getAttribute('data-bold') === '1') next.bold = true;
    if (el.getAttribute('data-italic') === '1') next.italic = true;
    if (el.getAttribute('data-underline') === '1') next.underline = true;
    if (el.getAttribute('data-strike') === '1') next.strike = true;
    if (size) next.size = size;
  } else {
    const tag = el.tagName;
    if (tag === 'B' || tag === 'STRONG') next.bold = true;
    else if (tag === 'I' || tag === 'EM') next.italic = true;
    else if (tag === 'U') next.underline = true;
    else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') next.strike = true;
  }
  return next;
}

const BLOCK_TAGS = new Set(['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

function isSoleBrInBlock(el: Element): boolean {
  const parent = el.parentElement;
  if (!parent || !BLOCK_TAGS.has(parent.tagName)) return false;
  for (let i = 0; i < parent.childNodes.length; i++) {
    const c = parent.childNodes[i];
    if (c === el) continue;
    if (c.nodeType === Node.TEXT_NODE && (c.textContent || '').length > 0) return false;
    if (c.nodeType === Node.ELEMENT_NODE) return false;
  }
  return true;
}

function hasVisibleNodeAfter(root: HTMLElement, target: Node): boolean {
  let seen = false;
  const visit = (node: Node): boolean => {
    if (node === target) {
      seen = true;
      return false;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (el.getAttribute('data-rt-sentinel') === '1') return false;
      if (el.hasAttribute('data-icon')) {
        return seen;
      }
      if (el.tagName === 'BR') {
        return seen;
      }
    } else if (node.nodeType === Node.TEXT_NODE) {
      if (seen && (node.textContent || '').length > 0) return true;
      return false;
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      if (visit(node.childNodes[i])) return true;
    }
    return false;
  };
  return visit(root);
}

interface DomScanResult {
  runs: RichRun[];
  plainText: string;
  selStart: number | null;
  selEnd: number | null;
}

function scanEditorDom(root: HTMLElement, range: Range | null): DomScanResult {
  const rawRuns: RichRun[] = [];
  let plainLen = 0;
  let hasAnyContent = false;
  let selStart: number | null = null;
  let selEnd: number | null = null;

  const checkBoundary = (container: Node, childIdx: number) => {
    if (!range) return;
    if (range.startContainer === container && range.startOffset === childIdx && selStart === null) {
      selStart = plainLen;
    }
    if (range.endContainer === container && range.endOffset === childIdx && selEnd === null) {
      selEnd = plainLen;
    }
  };

  const pushText = (text: string, style: RichRunStyle) => {
    if (!text) return;
    hasAnyContent = true;
    rawRuns.push({ text, ...style });
    plainLen += text.length;
  };

  const walk = (node: Node, style: RichRunStyle) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const data = (node as Text).data;
      if (range) {
        if (range.startContainer === node && selStart === null) {
          selStart = plainLen + Math.min(data.length, range.startOffset);
        }
        if (range.endContainer === node && selEnd === null) {
          selEnd = plainLen + Math.min(data.length, range.endOffset);
        }
      }
      pushText(data, style);
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;

    if (el.getAttribute('data-rt-sentinel') === '1') {
      if (range) {
        if ((range.startContainer === el || el.contains(range.startContainer)) && selStart === null) {
          selStart = plainLen;
        }
        if ((range.endContainer === el || el.contains(range.endContainer)) && selEnd === null) {
          selEnd = plainLen;
        }
      }
      return;
    }

    const icon = el.getAttribute('data-icon');
    if (icon) {
      if (range) {
        if (range.startContainer === el && selStart === null) {
          selStart = plainLen + (range.startOffset > 0 ? 1 : 0);
        } else if (el.contains(range.startContainer) && selStart === null) {
          selStart = plainLen + (range.startOffset > 0 ? 1 : 0);
        }
        if (range.endContainer === el && selEnd === null) {
          selEnd = plainLen + (range.endOffset > 0 ? 1 : 0);
        } else if (el.contains(range.endContainer) && selEnd === null) {
          selEnd = plainLen + (range.endOffset > 0 ? 1 : 0);
        }
      }
      hasAnyContent = true;
      rawRuns.push({ text: '', icon });
      plainLen += 1;
      return;
    }

    if (el.tagName === 'BR') {
      if (range) {
        if (range.startContainer === el && selStart === null) selStart = plainLen;
        if (range.endContainer === el && selEnd === null) selEnd = plainLen;
      }
      const ignore = isSoleBrInBlock(el) || !hasVisibleNodeAfter(root, el);
      if (!ignore) {
        pushText('\n', style);
      }
      return;
    }

    const isBlock = el !== root && BLOCK_TAGS.has(el.tagName);
    if (isBlock && hasAnyContent) {
      pushText('\n', style);
    }

    const nextStyle = el === root ? style : readElementStyle(el, style);
    const children = el.childNodes;
    for (let i = 0; i < children.length; i++) {
      checkBoundary(el, i);
      walk(children[i], nextStyle);
    }
    checkBoundary(el, children.length);
  };

  walk(root, {});

  if (range) {
    if (selStart === null && root.contains(range.startContainer)) selStart = plainLen;
    if (selEnd === null && root.contains(range.endContainer)) selEnd = plainLen;
  }

  const runs = mergeRuns(rawRuns);
  return {
    runs,
    plainText: runsPlainText(runs),
    selStart,
    selEnd,
  };
}

function resolveDomPoint(
  root: HTMLElement,
  targetOffset: number
): { node: Node; offset: number } {
  let pos = 0;
  const clamped = Math.max(0, targetOffset);

  const find = (node: Node): { node: Node; offset: number } | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      const len = (node as Text).data.length;
      if (clamped <= pos + len) {
        return { node, offset: clamped - pos };
      }
      pos += len;
      return null;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;

    if (el.getAttribute('data-rt-sentinel') === '1') {
      const parent = el.parentNode || root;
      const idx = Array.prototype.indexOf.call(parent.childNodes, el);
      return { node: parent, offset: Math.max(0, idx) };
    }

    if (el.hasAttribute('data-icon')) {
      const parent = el.parentNode || root;
      const idx = Array.prototype.indexOf.call(parent.childNodes, el);
      if (clamped <= pos) return { node: parent, offset: idx };
      if (clamped === pos + 1) return { node: parent, offset: idx + 1 };
      pos += 1;
      return null;
    }

    if (el.tagName === 'BR') {
      const ignore = isSoleBrInBlock(el) || !hasVisibleNodeAfter(root, el);
      if (!ignore) {
        const parent = el.parentNode || root;
        const idx = Array.prototype.indexOf.call(parent.childNodes, el);
        if (clamped <= pos) return { node: parent, offset: idx };
        if (clamped === pos + 1) return { node: parent, offset: idx + 1 };
        pos += 1;
      }
      return null;
    }

    const isBlock = el !== root && BLOCK_TAGS.has(el.tagName);
    if (isBlock && pos > 0) {
      pos += 1;
    }

    for (let i = 0; i < el.childNodes.length; i++) {
      const hit = find(el.childNodes[i]);
      if (hit) return hit;
    }
    return null;
  };

  const found = find(root);
  if (found) return found;

  // 兜底放到最后一个非哨兵位置
  const last = root.lastChild;
  if (last && last.nodeType === Node.ELEMENT_NODE && (last as Element).getAttribute('data-rt-sentinel') === '1') {
    return { node: root, offset: Math.max(0, root.childNodes.length - 1) };
  }
  return { node: root, offset: root.childNodes.length };
}

function restorePlainSelection(root: HTMLElement, start: number, end: number): void {
  const sel = window.getSelection();
  if (!sel) return;
  const p1 = resolveDomPoint(root, Math.min(start, end));
  const p2 = resolveDomPoint(root, Math.max(start, end));
  const r = document.createRange();
  r.setStart(p1.node, p1.offset);
  r.setEnd(p2.node, p2.offset);
  sel.removeAllRanges();
  sel.addRange(r);
}

function isRangeAllProp(
  runs: RichRun[],
  start: number,
  end: number,
  prop: 'bold' | 'italic'
): boolean {
  if (start >= end) return false;
  let pos = 0;
  let sawTextChar = false;
  for (const r of runs) {
    const len = r.icon ? 1 : r.text.length;
    const rStart = pos;
    const rEnd = pos + len;
    pos = rEnd;
    if (rEnd <= start || rStart >= end) continue;
    if (r.icon) continue;
    sawTextChar = true;
    if (!r[prop]) return false;
  }
  return sawTextChar;
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder,
  minRows = 3,
  showQuestionPunctuation = false,
  defaultTextColor,
  canvasTone = 'auto',
  style,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastSyncedValueRef = useRef<string | null>(null);
  const lastSelectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const activeColorRangeRef = useRef<{ start: number; end: number } | null>(null);
  const composingRef = useRef(false);
  const tipTimerRef = useRef<number | null>(null);
  const fixTimerRef = useRef<number | null>(null);

  const [isFocused, setIsFocused] = useState(false);
  const [isEmptyDom, setIsEmptyDom] = useState(() => !value);
  const [textColor, setTextColor] = useState('#FACC15');
  const [markBgColor, setMarkBgColor] = useState('#FFD700');
  const [sizePct, setSizePct] = useState('130');
  const [toolbarTip, setToolbarTip] = useState<string | null>(null);
  const [justFixed, setJustFixed] = useState(false);
  const [selRange, setSelRange] = useState<{ start: number; end: number }>({ start: 0, end: 0 });
  const [toneOverride, setToneOverride] = useState<'auto' | 'dark' | 'light'>(canvasTone);

  const hasDarkText = useMemo(
    () => extractDarkInlineColor(value) || isDarkColorHex(defaultTextColor),
    [value, defaultTextColor]
  );
  const useLightCanvas =
    toneOverride === 'light' || (toneOverride === 'auto' && hasDarkText);

  const parsedRuns = useMemo(() => parseRuns(value || ''), [value]);

  const flashTip = useCallback((msg: string) => {
    setToolbarTip(msg);
    if (tipTimerRef.current !== null) window.clearTimeout(tipTimerRef.current);
    tipTimerRef.current = window.setTimeout(() => {
      setToolbarTip(null);
      tipTimerRef.current = null;
    }, 2500);
  }, []);

  useEffect(() => {
    return () => {
      if (tipTimerRef.current !== null) window.clearTimeout(tipTimerRef.current);
      if (fixTimerRef.current !== null) window.clearTimeout(fixTimerRef.current);
    };
  }, []);

  const readCurrentSelection = useCallback((): { start: number; end: number } | null => {
    const el = editorRef.current;
    if (!el) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
    const scan = scanEditorDom(el, range);
    if (scan.selStart === null || scan.selEnd === null) return null;
    const s = Math.min(scan.selStart, scan.selEnd);
    const e = Math.max(scan.selStart, scan.selEnd);
    return { start: s, end: e };
  }, []);

  const updateSavedSelection = useCallback(() => {
    const cur = readCurrentSelection();
    if (!cur) return;
    lastSelectionRef.current = cur;
    setSelRange(cur);
  }, [readCurrentSelection]);

  useEffect(() => {
    const onSelectionChange = () => {
      const el = editorRef.current;
      if (!el || document.activeElement !== el) return;
      updateSavedSelection();
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [updateSavedSelection]);

  // 当外部 value 变化（如切换行、工具栏改样式、外部清空）时重建 DOM；正常输入不重写 innerHTML
  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const raw = value || '';
    const canonical = serializeRuns(parsedRuns);
    if (
      lastSyncedValueRef.current !== null &&
      (raw === lastSyncedValueRef.current || canonical === lastSyncedValueRef.current)
    ) {
      setIsEmptyDom(!raw);
      return;
    }

    const hadFocus = document.activeElement === el;
    const prevSel = pendingSelectionRef.current || (hadFocus ? readCurrentSelection() : null);

    el.innerHTML = runsToHtml(parsedRuns);
    lastSyncedValueRef.current = raw;
    const plainLen = runsPlainText(parsedRuns).length;
    setIsEmptyDom(plainLen === 0);

    if (prevSel) {
      const s = Math.max(0, Math.min(plainLen, prevSel.start));
      const e = Math.max(s, Math.min(plainLen, prevSel.end));
      lastSelectionRef.current = { start: s, end: e };
      setSelRange({ start: s, end: e });
      if (hadFocus || pendingSelectionRef.current) {
        if (!hadFocus && pendingSelectionRef.current) {
          el.focus({ preventScroll: true });
        }
        restorePlainSelection(el, s, e);
      }
    }
    pendingSelectionRef.current = null;
  }, [value, parsedRuns, readCurrentSelection]);

  const syncFromDom = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    const activeRange =
      sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).startContainer)
        ? sel.getRangeAt(0)
        : null;
    const scan = scanEditorDom(el, activeRange);
    setIsEmptyDom(scan.plainText.length === 0);
    if (scan.selStart !== null && scan.selEnd !== null) {
      const nextSel = {
        start: Math.min(scan.selStart, scan.selEnd),
        end: Math.max(scan.selStart, scan.selEnd),
      };
      lastSelectionRef.current = nextSel;
      setSelRange(nextSel);
    }
    const nextBbcode = serializeRuns(scan.runs);
    if (nextBbcode !== lastSyncedValueRef.current) {
      lastSyncedValueRef.current = nextBbcode;
      onChange(nextBbcode);
    }
  }, [onChange]);

  const resolveTargetRange = useCallback((): { start: number; end: number } | null => {
    const live = readCurrentSelection();
    const base = live ?? lastSelectionRef.current;
    const plain = runsPlainText(parsedRuns);
    let s = Math.max(0, Math.min(plain.length, base.start));
    let e = Math.max(s, Math.min(plain.length, base.end));
    if (s === e) {
      const word = findWordRangeAtCursor(plain, s);
      if (!word) return null;
      s = word.start;
      e = word.end;
    }
    return { start: s, end: e };
  }, [parsedRuns, readCurrentSelection]);

  const applyRangePatch = useCallback(
    (
      patch: Partial<RichRunStyle> | 'clear',
      explicitRange?: { start: number; end: number } | null,
      preserveFocus = true
    ) => {
      const range = explicitRange !== undefined ? explicitRange : resolveTargetRange();
      if (!range) {
        flashTip('先在文字里选中要调整的部分');
        return;
      }
      const nextRuns = applyStyleToRange(parsedRuns, range.start, range.end, patch);
      const nextBbcode = serializeRuns(nextRuns);
      if (preserveFocus) {
        pendingSelectionRef.current = range;
      } else {
        lastSelectionRef.current = range;
        setSelRange(range);
      }
      onChange(nextBbcode);
    },
    [parsedRuns, resolveTargetRange, flashTip, onChange]
  );

  const handleToggleBold = () => {
    const range = resolveTargetRange();
    if (!range) {
      flashTip('先在文字里选中要调整的部分');
      return;
    }
    const allBold = isRangeAllProp(parsedRuns, range.start, range.end, 'bold');
    applyRangePatch({ bold: allBold ? undefined : true }, range, true);
  };

  const handleToggleItalic = () => {
    const range = resolveTargetRange();
    if (!range) {
      flashTip('先在文字里选中要调整的部分');
      return;
    }
    const allItalic = isRangeAllProp(parsedRuns, range.start, range.end, 'italic');
    applyRangePatch({ italic: allItalic ? undefined : true }, range, true);
  };

  const handleApplySize = () => {
    const parsed = parseInt(sizePct, 10);
    const pct = Number.isFinite(parsed) ? Math.max(50, Math.min(300, parsed)) : 130;
    setSizePct(String(pct));
    applyRangePatch({ size: `${pct}%` }, undefined, true);
  };

  const handleQuestionToggle = () => {
    const cur = (value || '').trim();
    const smart = ensureQuestionPunctuation(cur);
    if (smart && smart !== cur) {
      onChange(smart);
    } else if (/[?？]$/.test(cur)) {
      onChange(cur.replace(/[?？]+$/, ''));
    } else if (/[!！.。…~]$/.test(cur)) {
      onChange(`${cur.replace(/[!！.。…~]+$/, '')}?`);
    } else {
      onChange(cur ? `${cur}?` : cur);
    }
  };

  const handleClearStyle = () => {
    const range = resolveTargetRange();
    if (range) {
      applyRangePatch('clear', range, true);
      return;
    }
    const plain = runsPlainText(parsedRuns);
    if (plain.length === 0) return;
    pendingSelectionRef.current = { start: 0, end: 0 };
    onChange(serializeRuns(applyStyleToRange(parsedRuns, 0, plain.length, 'clear')));
  };

  const hasCorruptedTags =
    /高亮文字|高亮文本/.test(value || '') ||
    /(?:\[(?:color|c)=[^\]]+\]\s*){2,}/.test(value || '') ||
    /\[\/(?:color|c)\]\s*\[\/(?:color|c)\]/.test(value || '');

  const handleFixCorrupted = () => {
    onChange(cleanAllRichTextArtifacts(value || ''));
    setJustFixed(true);
    if (fixTimerRef.current !== null) window.clearTimeout(fixTimerRef.current);
    fixTimerRef.current = window.setTimeout(() => {
      setJustFixed(false);
      fixTimerRef.current = null;
    }, 3000);
  };

  const boldActive = isRangeAllProp(parsedRuns, selRange.start, selRange.end, 'bold');
  const italicActive = isRangeAllProp(parsedRuns, selRange.start, selRange.end, 'italic');

  const minHeight = (minRows ?? 3) * 20 + 12;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {/* 紧凑单行选区工具栏 */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 4,
          padding: '4px 6px',
          borderRadius: 6,
          border: '1px solid var(--ix-line)',
          background: 'rgba(255, 255, 255, 0.02)',
        }}
      >
        <IxButton
          variant={boldActive ? 'active' : undefined}
          onMouseDown={(e) => {
            e.preventDefault();
            handleToggleBold();
          }}
          title="加粗选中文字"
          style={{ height: 22, padding: '0 7px', fontWeight: 800 }}
        >
          B
        </IxButton>

        <IxButton
          variant={italicActive ? 'active' : undefined}
          onMouseDown={(e) => {
            e.preventDefault();
            handleToggleItalic();
          }}
          title="斜体选中文字"
          style={{ height: 22, padding: '0 7px', fontStyle: 'italic' }}
        >
          I
        </IxButton>

        <div style={{ display: 'inline-flex', alignItems: 'center', borderRadius: 4, border: '1px solid var(--ix-line)', overflow: 'hidden', height: 22 }}>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              const range = resolveTargetRange();
              if (!range) {
                flashTip('先在文字里选中要调整的部分');
                return;
              }
              applyRangePatch({ color: textColor }, range, true);
            }}
            title={`一键应用当前字体颜色 (${textColor})`}
            style={{
              width: 18,
              height: 22,
              border: 'none',
              background: 'rgba(255,255,255,0.04)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
            }}
          >
            <span style={{ width: 12, height: 12, borderRadius: 2, background: textColor, border: '1px solid rgba(255,255,255,0.35)' }} />
          </button>
          <input
            type="color"
            className="ix-color"
            value={textColor}
            title="选择其他字体颜色"
            style={{ width: 18, height: 22, border: 'none', borderLeft: '1px solid var(--ix-line)', borderRadius: 0 }}
            onMouseDown={() => {
              const range = resolveTargetRange();
              activeColorRangeRef.current = range;
              if (!range) flashTip('先在文字里选中要调整的部分');
            }}
            onChange={(e) => {
              const hex = e.target.value;
              setTextColor(hex);
              if (activeColorRangeRef.current) {
                applyRangePatch({ color: hex }, activeColorRangeRef.current, false);
              }
            }}
          />
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', borderRadius: 4, border: '1px solid var(--ix-line)', overflow: 'hidden', height: 22 }}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                const range = resolveTargetRange();
                if (!range) {
                  flashTip('先在文字里选中要调整的部分');
                  return;
                }
                applyRangePatch(
                  { markBg: markBgColor, markFg: contrastFg(markBgColor), bg: undefined },
                  range,
                  true
                );
              }}
              title={`一键应用底色高亮 (${markBgColor})`}
              style={{
                width: 18,
                height: 22,
                border: 'none',
                background: 'rgba(255,255,255,0.04)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                fontSize: 10,
                fontWeight: 800,
                color: contrastFg(markBgColor),
              }}
            >
              <span style={{ padding: '0 2px', borderRadius: 2, background: markBgColor, lineHeight: '14px' }}>A</span>
            </button>
            <input
              type="color"
              className="ix-color"
              value={markBgColor}
              title="选择其他高亮底色"
              style={{ width: 18, height: 22, border: 'none', borderLeft: '1px solid var(--ix-line)', borderRadius: 0 }}
              onMouseDown={() => {
                const range = resolveTargetRange();
                activeColorRangeRef.current = range;
                if (!range) flashTip('先在文字里选中要调整的部分');
              }}
              onChange={(e) => {
                const bg = e.target.value;
                setMarkBgColor(bg);
                if (activeColorRangeRef.current) {
                  applyRangePatch(
                    { markBg: bg, markFg: contrastFg(bg), bg: undefined },
                    activeColorRangeRef.current,
                    false
                  );
                }
              }}
            />
          </div>
          <IxButton
            onMouseDown={(e) => {
              e.preventDefault();
              applyRangePatch({ markBg: undefined, markFg: undefined, bg: undefined });
            }}
            title="去除选中文字底色"
            style={{ height: 22, padding: '0 5px', fontSize: 10 }}
          >
            无
          </IxButton>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
          <input
            type="number"
            className="ix-num"
            min={50}
            max={300}
            value={sizePct}
            title="局部字号百分比 (50-300%)"
            style={{ width: 46, height: 22, padding: '0 4px' }}
            onChange={(e) => setSizePct(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplySize();
              }
            }}
          />
          <span className="ix-unit" style={{ minWidth: 'auto' }}>
            %
          </span>
          <IxButton
            onMouseDown={(e) => {
              e.preventDefault();
              handleApplySize();
            }}
            title="应用局部字号到选中文字"
            style={{ height: 22, padding: '0 6px' }}
          >
            字号
          </IxButton>
        </div>

        {showQuestionPunctuation && (
          <IxButton
            onMouseDown={(e) => {
              e.preventDefault();
              handleQuestionToggle();
            }}
            title="智能识别疑问语气并补全或切换问号"
            style={{ height: 22, padding: '0 6px' }}
          >
            +?
          </IxButton>
        )}

        <IxButton
          onMouseDown={(e) => {
            e.preventDefault();
            handleClearStyle();
          }}
          title="清除选中样式（未划选时清除整段局部样式）"
          style={{ height: 22, padding: '0 6px' }}
        >
          清除
        </IxButton>

        <IxButton
          onMouseDown={(e) => {
            e.preventDefault();
            setToneOverride(useLightCanvas ? 'dark' : 'light');
          }}
          title="切换编辑框底色（方便看清黑色或白色文字）"
          style={{ height: 22, padding: '0 6px', fontSize: 10, marginLeft: 'auto' }}
        >
          {useLightCanvas ? '🌙 深底' : '☀ 浅底'}
        </IxButton>
      </div>

      {/* 所见即所得富文本编辑区 */}
      <div style={{ position: 'relative' }}>
        {isEmptyDom && placeholder && (
          <div
            style={{
              position: 'absolute',
              top: 6,
              left: 8,
              right: 8,
              color: useLightCanvas ? '#64748b' : 'var(--ix-tx3)',
              fontSize: 12,
              lineHeight: '20px',
              pointerEvents: 'none',
              userSelect: 'none',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              fontFamily: style?.fontFamily,
            }}
          >
            {placeholder}
          </div>
        )}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          className="ix-textarea"
          onFocus={() => {
            setIsFocused(true);
            updateSavedSelection();
          }}
          onBlur={() => {
            setIsFocused(false);
          }}
          onMouseUp={updateSavedSelection}
          onKeyUp={updateSavedSelection}
          onCompositionStart={() => {
            composingRef.current = true;
            setIsEmptyDom(false);
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
            syncFromDom();
          }}
          onInput={() => {
            if (composingRef.current) return;
            syncFromDom();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              const ok = document.execCommand('insertText', false, '\n');
              if (!ok) {
                const sel = window.getSelection();
                if (sel && sel.rangeCount > 0) {
                  const range = sel.getRangeAt(0);
                  range.deleteContents();
                  const nl = document.createTextNode('\n');
                  range.insertNode(nl);
                  range.setStartAfter(nl);
                  range.collapse(true);
                  sel.removeAllRanges();
                  sel.addRange(range);
                  syncFromDom();
                }
              }
            }
          }}
          onPaste={(e) => {
            e.preventDefault();
            const plain = e.clipboardData.getData('text/plain');
            if (!plain) return;
            const hasRichTag =
              /\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]|<\/?c(?:\s+[^>]*)?>/i.test(
                plain
              );
            if (hasRichTag) {
              const selRangeLive = readCurrentSelection() ?? lastSelectionRef.current;
              const startOffset = selRangeLive.start;
              const endOffset = selRangeLive.end;
              const fullPlain = runsPlainText(parsedRuns);
              const beforeRuns = parsedRuns.length > 0 ? parseRuns(serializeRuns(applyStyleToRange(parsedRuns, 0, fullPlain.length, {}))) : [];
              // 通过拼接纯文本起止位置重建 runs：先取 [0, startOffset) 与 [endOffset, len)
              const takeRange = (runsList: RichRun[], from: number, to: number): RichRun[] => {
                if (from >= to) return [];
                const acc: RichRun[] = [];
                let p = 0;
                for (const r of runsList) {
                  const len = r.icon ? 1 : r.text.length;
                  const rEnd = p + len;
                  if (rEnd > from && p < to) {
                    if (r.icon) {
                      acc.push({ text: '', icon: r.icon });
                    } else {
                      const s0 = Math.max(0, from - p);
                      const e0 = Math.min(len, to - p);
                      if (e0 > s0) acc.push({ ...r, text: r.text.slice(s0, e0) });
                    }
                  }
                  p = rEnd;
                }
                return acc;
              };
              const leftRuns = takeRange(beforeRuns.length ? parsedRuns : parsedRuns, 0, startOffset);
              const pastedRuns = parseRuns(plain);
              const rightRuns = takeRange(parsedRuns, endOffset, fullPlain.length);
              const mergedNext = mergeRuns([...leftRuns, ...pastedRuns, ...rightRuns]);
              const nextBbcode = serializeRuns(mergedNext);
              const newCursor = startOffset + runsPlainText(pastedRuns).length;
              pendingSelectionRef.current = { start: newCursor, end: newCursor };
              lastSyncedValueRef.current = '';
              onChange(nextBbcode);
              return;
            }
            const ok = document.execCommand('insertText', false, plain);
            if (!ok) {
              const sel = window.getSelection();
              if (sel && sel.rangeCount > 0) {
                const range = sel.getRangeAt(0);
                range.deleteContents();
                const node = document.createTextNode(plain);
                range.insertNode(node);
                range.setStartAfter(node);
                range.collapse(true);
                sel.removeAllRanges();
                sel.addRange(range);
                syncFromDom();
              }
            }
          }}
          style={{
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            overflowY: 'auto',
            outline: 'none',
            minHeight,
            maxHeight: 220,
            lineHeight: '20px',
            background: useLightCanvas ? '#f1f5f9' : undefined,
            color: useLightCanvas
              ? defaultTextColor && isDarkColorHex(defaultTextColor)
                ? defaultTextColor
                : '#0f172a'
              : defaultTextColor && !isDarkColorHex(defaultTextColor)
              ? defaultTextColor
              : undefined,
            borderColor: isFocused
              ? 'var(--ix-ac)'
              : useLightCanvas
              ? '#cbd5e1'
              : undefined,
            ...style,
          }}
        />
      </div>

      {toolbarTip && <IxNote>{toolbarTip}</IxNote>}

      {hasCorruptedTags && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            padding: '4px 8px',
            borderRadius: 6,
            border: '1px solid var(--ix-line)',
            background: 'rgba(255, 255, 255, 0.02)',
          }}
        >
          <IxTag tone="warn">检测到残留重叠标签</IxTag>
          <IxButton onClick={handleFixCorrupted}>一键修复</IxButton>
        </div>
      )}

      {justFixed && <IxNote>已清除多余嵌套标签，还原纯净文案</IxNote>}
    </div>
  );
};
