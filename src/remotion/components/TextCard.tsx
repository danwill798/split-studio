import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TextCardLayer } from '../../shared/types';
import {
  normalizeTextLayer,
  gradientToCss,
  shadowsToCss,
  buildFeatherMask,
  colorWithAlpha,
  computeSmartBaseMaxLines,
  NormalizedTextLayer,
} from '../../shared/text-layer';
export { buildFeatherMask, colorWithAlpha };
import { renderInlineIconHtml } from '../../shared/inline-icons';
import { parseRuns, serializeRuns, splitRunsByNewline, RichRun } from '../../shared/rich-runs';
import { isSingleWeightFontFamily, resolveEffectiveFontWeight } from '../../shared/fonts';

export interface TextCardProps {
  layer: TextCardLayer;
  text?: string;
  style?: React.CSSProperties;
}

let sharedWordSegmenter: any = undefined;
function getSharedWordSegmenter(): any {
  if (sharedWordSegmenter === undefined) {
    sharedWordSegmenter =
      typeof Intl !== 'undefined' && (Intl as any).Segmenter
        ? new (Intl as any).Segmenter(undefined, { granularity: 'word' })
        : null;
  }
  return sharedWordSegmenter;
}

let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined = undefined;
function getSharedMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (sharedMeasureCtx === undefined) {
    try {
      sharedMeasureCtx = document.createElement('canvas').getContext('2d');
    } catch {
      sharedMeasureCtx = null;
    }
  }
  return sharedMeasureCtx;
}

/**
 * 模拟浏览器 CSS 的分词折行计算 (针对英文单词边界与中日韩字符折行)
 */
function tokenizeForWrapping(paragraph: string): string[] {
  const segmenter = getSharedWordSegmenter();
  if (segmenter) {
    const rawTokens = Array.from(segmenter.segment(paragraph), (s: any) => s.segment as string);
    const merged: string[] = [];
    for (let i = 0; i < rawTokens.length; i++) {
      const tok = rawTokens[i];
      if (/^[^\w\s\u4e00-\u9fa5]+$/.test(tok) && merged.length > 0 && !/\s$/.test(merged[merged.length - 1])) {
        merged[merged.length - 1] += tok;
      } else {
        merged.push(tok);
      }
    }
    return merged;
  }
  return paragraph.split(/(\s+)/);
}

function countLinesForTokens(
  ctx: CanvasRenderingContext2D,
  tokens: string[],
  availW: number
): number {
  let lines = 0;
  let currentLine = '';
  const splitChars = (str: string) => {
    let sub = '';
    for (const char of str) {
      if (ctx.measureText(sub + char).width > availW && sub) {
        lines++;
        sub = char;
      } else {
        sub += char;
      }
    }
    return sub;
  };

  for (const token of tokens) {
    const testLine = currentLine + token;
    if (ctx.measureText(testLine).width > availW) {
      if (currentLine.trim()) {
        lines++;
        currentLine = token.trimStart();
        if (ctx.measureText(currentLine).width > availW) currentLine = splitChars(currentLine);
      } else {
        currentLine = splitChars(token);
      }
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine.trim()) lines++;
  return Math.max(1, lines);
}

/**
 * 剥离富文本标签（BBCode 与 HTML），仅保留实际可见文本用于字号测量
 */
export function stripRichTextTags(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]/gi, '')
    .replace(/<[^>]+>/g, '');
}

/**
 * 清除所有富文本标签以及因重复点击误生成的占位符（如 "高亮文字"），
 * 彻底还原为纯净原文字。
 */
export function cleanAllRichTextArtifacts(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/高亮文字|高亮文本|底色高亮/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** 只允许安全的颜色值（#hex / rgb[a]() / hsl[a]() / 颜色名），杜绝样式注入 */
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

export interface RichTextCompileOptions {
  /** 图层基础字重：当基础字重已 >= 600（如默认 Bold 700）时，为 [b] 追加轻微光学加粗描边，避免双字重字体（如 Roboto）下 700 与 900 毫无视觉差异 */
  baseWeight?: number;
  /** 图层已启用外描边时不覆盖 -webkit-text-stroke */
  hasTextStroke?: boolean;
  /** 图层使用渐变字时不加纯色 text-stroke */
  useGradientText?: boolean;
}

/**
 * 将简易富文本标记转换为安全 HTML：
 * [color=#F00]词[/color]、<c #F00>词</c>、[bg=#FD0]词[/bg]、[mark=#FD0:#000]词[/mark]、[size=130%]词[/size]、[b] [i] [u] [s]
 * 输入中的原生 HTML 一律转义（表格/Excel 粘贴的文案不会被当作 HTML 执行）。
 */
export function compileRichTextToHtml(raw: string, opts?: RichTextCompileOptions): string {
  if (!raw) return '';
  let out = raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (!/\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]|<c(?:\s+[^>]+)?\s*>|<\/c>/i.test(raw)) return out;

  // 预处理：消除连续无意义重叠同类标签（如 [color=...][color=...] 保留最内层），避免标签无限堆积
  out = out.replace(/(?:\[(?:color|c)=[^\]]+\]\s*)+(?=\[(?:color|c)=[^\]]+\])/gi, '');
  out = out.replace(/(?:\[\/(?:color|c)\]\s*)+(?=\[\/(?:color|c)\])/gi, '');

  const useOpticalHeavyBold =
    (opts?.baseWeight ?? 400) >= 600 && !opts?.hasTextStroke && !opts?.useGradientText;
  const boldStyle = useOpticalHeavyBold
    ? 'font-weight:900;-webkit-text-stroke:0.04em currentColor;paint-order:stroke fill;'
    : 'font-weight:900;';

  const pill = 'padding:0.04em 0.24em;border-radius:0.18em;-webkit-box-decoration-break:clone;box-decoration-break:clone;';
  for (let pass = 0; pass < 20; pass++) {
    const prev = out;
    out = out
      .replace(/\[(?:color|c)=([^\]]+)\]([\s\S]*?)\[\/(?:color|c)\]/gi, (m, color, inner) => {
        const c = safeColor(color);
        return c ? `<span style="color:${c};-webkit-text-fill-color:${c};">${inner}</span>` : inner;
      })
      .replace(/&lt;c\s+(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)&gt;([\s\S]*?)&lt;\/c&gt;/gi, (m, color, inner) => {
        const c = safeColor(color);
        return c ? `<span style="color:${c};-webkit-text-fill-color:${c};">${inner}</span>` : inner;
      })
      .replace(/\[bg=([^\]]+)\]([\s\S]*?)\[\/bg\]/gi, (m, bg, inner) => {
        const c = safeColor(bg);
        return c ? `<span style="background:${c};${pill}">${inner}</span>` : inner;
      })
      .replace(/\[mark=([^:\]]+):([^\]]+)\]([\s\S]*?)\[\/mark\]/gi, (m, bg, fg, inner) => {
        const b = safeColor(bg);
        const f = safeColor(fg);
        return b && f
          ? `<span style="background:${b};color:${f};-webkit-text-fill-color:${f};${pill}">${inner}</span>`
          : inner;
      })
      .replace(/\[size=([^\]]+)\]([\s\S]*?)\[\/size\]/gi, (m, sz, inner) => {
        const s = safeSize(sz);
        return s ? `<span style="font-size:${s};">${inner}</span>` : inner;
      })
      .replace(/\[b\]([\s\S]*?)\[\/b\]/gi, `<strong style="${boldStyle}">$1</strong>`)
      .replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '<em style="font-style:italic;">$1</em>')
      .replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '<span style="text-decoration:underline;text-underline-offset:0.12em;">$1</span>')
      .replace(/\[s\]([\s\S]*?)\[\/s\]/gi, '<span style="text-decoration:line-through;">$1</span>');
    if (out === prev) break;
  }
  // 最终兜底防线：清除所有未匹配/未闭合/孤立的 BBCode 与 <c> 标签，严禁在成片画面中暴露源码字符
  out = out.replace(/\[icon=([a-z0-9_-]+)\]/gi, (_m, name) => renderInlineIconHtml(name));
  out = out
    .replace(/\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]/gi, '')
    .replace(/&lt;\/?c(?:\s+[^&]*?)?&gt;/gi, '');
  return out;
}

export interface TextFitResult {
  size: number;
  lines: number;
  contentH: number;
  fits: boolean;
  minSize: number;
  effectiveMaxLines?: number;
}

function sizeMultiplierFromAttr(sizeAttr: string | undefined, baseSize: number): number {
  if (!sizeAttr) return 1;
  const s = sizeAttr.trim();
  const m = /^(\d{1,3}(?:\.\d+)?)(%|px|em)?$/i.exec(s);
  if (!m) return 1;
  const numVal = parseFloat(m[1]);
  if (!Number.isFinite(numVal) || numVal <= 0) return 1;
  const unit = (m[2] || '%').toLowerCase();
  if (unit === '%') return Math.max(0.3, Math.min(3, numVal / 100));
  if (unit === 'em') return Math.max(0.3, Math.min(3, numVal));
  if (unit === 'px') return Math.max(0.3, Math.min(3, numVal / Math.max(1, baseSize)));
  return 1;
}

function multiplyRunSizeAttr(existingSize: string | undefined, scale: number): string {
  if (!existingSize) return `${Math.round(scale * 100)}%`;
  const m = /^(\d{1,3}(?:\.\d+)?)(%|px|em)?$/i.exec(existingSize.trim());
  if (!m) return `${Math.round(scale * 100)}%`;
  const val = parseFloat(m[1]);
  const unit = m[2] || '%';
  if (!Number.isFinite(val)) return `${Math.round(scale * 100)}%`;
  if (unit === '%') return `${Math.round(val * scale)}%`;
  return `${Number((val * scale).toFixed(2))}${unit}`;
}

function inlineMaxScaleForLine(runs: RichRun[], baseSize: number): number {
  let maxMul = 1;
  for (const r of runs) {
    if (r.size) {
      const mul = sizeMultiplierFromAttr(r.size, baseSize);
      if (mul > maxMul) maxMul = mul;
    }
  }
  return maxMul;
}

function applyLineScalesToText(rawText: string, lineScales: number[]): string {
  if (!lineScales.some((s) => Math.abs(s - 1) > 0.001)) return rawText;
  const lines = splitRunsByNewline(parseRuns(rawText));
  return lines
    .map((line, i) => {
      const s = lineScales[i] ?? 1;
      if (Math.abs(s - 1) <= 0.001 || line.length === 0) {
        return serializeRuns(line);
      }
      const scaledLine = line.map((r) =>
        r.icon ? r : { ...r, size: multiplyRunSizeAttr(r.size, s) }
      );
      return serializeRuns(scaledLine);
    })
    .join('\n');
}

/**
 * 计算文字自动缩放后的字号与适配情况（支持逐段 lineScales 与段内 [size]）：
 * - fixed 模式下：必须同时满足总内容高度 <= availH 与行数 <= maxLines
 * - autoHeight / hug 模式下：高度随文字伸展，仅受 maxLines 约束
 */
export function measureTextFit(
  text: string,
  n: NormalizedTextLayer,
  overrideMinSize?: number
): TextFitResult {
  const { size, family, weight, lineHeight, letterSpacing, lineScales } = n.text;
  const rawMin =
    typeof overrideMinSize === 'number' && overrideMinSize > 0
      ? overrideMinSize
      : n.minSize && n.minSize > 0
      ? n.minSize
      : 20;
  const effectiveMin =
    rawMin >= size ? Math.min(24, Math.max(8, size - 4)) : Math.max(8, rawMin);

  if (!text) {
    return { size, lines: 1, contentH: size * lineHeight, fits: true, minSize: effectiveMin };
  }

  const isShrink = n.overflow === 'shrink' || Boolean((n as any).autoShrink);
  const pad = n.box.padding;
  const maxAvailW = Math.max(20, n.w - pad.left - pad.right);
  const availW = Math.max(20, (n.text.width ? Math.min(n.text.width, maxAvailW) : maxAvailW) - 4);
  const availH = Math.max(20, n.h - pad.top - pad.bottom);

  const lineRuns = splitRunsByNewline(parseRuns(text.replace(/\r\n/g, '\n')));
  const cleanParagraphs = lineRuns.map((runsForLine) =>
    runsForLine.map((r) => (r.icon ? '国' : stripRichTextTags(r.text))).join('')
  );
  const tokenizedParagraphs = cleanParagraphs.map((p) => (p ? tokenizeForWrapping(p) : null));
  const isHeightConstrained = n.sizing === 'fixed';

  if (typeof document === 'undefined') {
    const approxH = lineRuns.reduce(
      (acc, _p, i) => acc + size * (lineScales[i] ?? 1) * lineHeight,
      0
    );
    return {
      size,
      lines: cleanParagraphs.length,
      contentH: approxH,
      fits: true,
      minSize: effectiveMin,
    };
  }

  try {
    const ctx = getSharedMeasureCtx();
    if (!ctx) {
      return {
        size,
        lines: cleanParagraphs.length,
        contentH: cleanParagraphs.length * size * lineHeight,
        fits: true,
        minSize: effectiveMin,
      };
    }
    const cleanFamily = family.includes(',') ? family : `"${family}", sans-serif`;
    const effectiveWeight = resolveEffectiveFontWeight(family, weight);

    const evaluateAt = (baseS: number, maxLinesLimit: number) => {
      let totalLines = 0;
      let totalContentH = 0;
      for (let i = 0; i < tokenizedParagraphs.length; i++) {
        const toks = tokenizedParagraphs[i];
        const lineScale = lineScales[i] ?? 1;
        const inlineMax = inlineMaxScaleForLine(lineRuns[i] || [], baseS);
        const paraFs = baseS * lineScale * inlineMax;
        ctx.font = `${n.text.italic ? 'italic ' : ''}${effectiveWeight} ${paraFs}px ${cleanFamily}`;
        if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${letterSpacing}px`;
        const paraLines = toks ? countLinesForTokens(ctx, toks, availW) : 1;
        totalLines += paraLines;
        totalContentH += paraLines * paraFs * lineHeight;
      }
      const fitsH = isHeightConstrained ? totalContentH <= availH + 0.5 : true;
      const canSatisfy = maxLinesLimit > 0 && cleanParagraphs.length <= maxLinesLimit;
      const fitsLines = maxLinesLimit === 0 || (canSatisfy && totalLines <= maxLinesLimit);
      return {
        size: baseS,
        lines: totalLines,
        contentH: totalContentH,
        fits: fitsH && fitsLines,
        minSize: effectiveMin,
        effectiveMaxLines: maxLinesLimit,
      };
    };

    const solveForMaxLines = (maxLinesLimit: number) => {
      if (!isShrink || size <= effectiveMin) {
        return evaluateAt(size, maxLinesLimit);
      }
      let lastEval = evaluateAt(size, maxLinesLimit);
      for (let s = size; s >= effectiveMin; s -= 1) {
        lastEval = evaluateAt(s, maxLinesLimit);
        if (lastEval.fits) return lastEval;
      }
      return lastEval;
    };

    // 方案 C：智能行数（词数 + 75% 字号保护线双保险）
    if (isShrink && n.smartLines) {
      const plainAll = cleanParagraphs.join(' ');
      let targetLines = Math.max(cleanParagraphs.length, computeSmartBaseMaxLines(plainAll));
      let best = solveForMaxLines(targetLines);
      if (targetLines === 2 && best.size < size * 0.75) {
        targetLines = 3;
        best = solveForMaxLines(targetLines);
      }
      if (targetLines === 3 && best.size < size * 0.65) {
        targetLines = 4;
        best = solveForMaxLines(targetLines);
      }
      return best;
    }

    return solveForMaxLines(n.maxLines);
  } catch {
    return {
      size,
      lines: cleanParagraphs.length,
      contentH: cleanParagraphs.length * size * lineHeight,
      fits: true,
      minSize: effectiveMin,
    };
  }
}

/**
 * 仅当用户选择 overflow='shrink' 或开启 autoShrink 时才缩小字号
 */
export function computeShrunkFontSize(
  text: string,
  n: NormalizedTextLayer
): number {
  const isShrink = n.overflow === 'shrink' || Boolean((n as any).autoShrink);
  if (!isShrink || !text) return n.text.size;
  return measureTextFit(text, n).size;
}

function borderCss(n: NormalizedTextLayer): React.CSSProperties {
  const b = n.box.border;
  if (!n.box.enabled || b.width <= 0) return {};
  if (b.anim === 'marquee') {
    return {};
  }
  if (b.gradient && b.gradient.colors && b.gradient.colors.length >= 2) {
    const cardBg = n.box.color || '#FFFFFF';
    return {
      border: `${b.width}px solid transparent`,
      backgroundImage: `linear-gradient(${cardBg}, ${cardBg}), ${gradientToCss(b.gradient)}`,
      backgroundOrigin: 'padding-box, border-box',
      backgroundClip: 'padding-box, border-box',
    };
  }
  const spec = `${b.width}px ${b.style} ${colorWithAlpha(b.color, b.opacity)}`;
  switch (b.sides) {
    case 'all':
      return { border: spec };
    case 'top-bottom':
      return { borderTop: spec, borderBottom: spec };
    case 'left-right':
      return { borderLeft: spec, borderRight: spec };
    case 'top':
      return { borderTop: spec };
    case 'bottom':
      return { borderBottom: spec };
    case 'left':
      return { borderLeft: spec };
    case 'right':
      return { borderRight: spec };
    default:
      return {};
  }
}

const MARQUEE_STYLE_ID = 'split-studio-marquee-keyframes';
function ensureMarqueeKeyframes() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById(MARQUEE_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = MARQUEE_STYLE_ID;
    style.textContent = `
      @keyframes splitStudioMarquee {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @keyframes splitStudioPulse {
        0%, 100% { opacity: 0.86; filter: brightness(0.92); }
        50% { opacity: 1; filter: brightness(1.28); }
      }
    `;
    document.head.appendChild(style);
  }
}

/** 字体加载完成后触发一次重新测量（只影响 shrink 模式） */
function useFontsTick(family: string, weight: number, size: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    if (typeof document !== 'undefined' && document.fonts) {
      const primary = (family || 'sans-serif').split(',')[0].replace(/['"]/g, '').trim();
      Promise.all([
        document.fonts.load(`${weight} ${size}px "${primary}"`).catch(() => {}),
        document.fonts.ready.catch(() => {}),
      ]).then(() => {
        if (active) setTick((t) => t + 1);
      });
    }
    return () => {
      active = false;
    };
  }, [family, weight, size]);
  return tick;
}

export interface LineBoxRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * 将多行文字的行框合成为一体式「连体包裹」SVG 路径：
 * - 相邻行在垂直方向无缝共享交界线 Y_i（绝不重叠、无半透明接缝）
 * - 相邻行宽度接近（单侧差值 < snapEps）时自动齐平，消除细碎台阶
 * - 外凸转角（cross > 0）使用圆弧 sweep=1，阶梯交界内凹转角（cross < 0）使用内凹圆角圆弧 sweep=0，
 *   形成如剪映 / Instagram 原生连体字幕的丝滑流体包边过渡
 */
export function buildJoinedContourSvgPath(
  rawLines: LineBoxRect[],
  opts: { padX: number; padTop: number; padBottom: number; radius: number }
): string {
  const valid = rawLines
    .filter((l) => l && l.right - l.left > 0.5 && l.bottom - l.top > 0.5)
    .slice()
    .sort((a, b) => a.top - b.top);
  if (valid.length === 0) return '';

  const padX = Math.max(0, opts.padX);
  const padTop = Math.max(0, opts.padTop);
  const padBottom = Math.max(0, opts.padBottom);
  const targetR = Math.max(0, opts.radius ?? 16);
  const snapEps = Math.max(12, Math.min(24, targetR * 1.1));

  const n = valid.length;
  const L = valid.map((l) => l.left - padX);
  const R = valid.map((l) => l.right + padX);
  const Y: number[] = new Array(n + 1);
  Y[0] = valid[0].top - padTop;
  for (let i = 1; i < n; i++) {
    Y[i] = (valid[i - 1].bottom + valid[i].top) / 2;
  }
  Y[n] = valid[n - 1].bottom + padBottom;

  // 对齐相邻行近似相等的左右边缘，避免极小落差产生突兀微台阶
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n - 1; i++) {
      if (Math.abs(L[i] - L[i + 1]) < snapEps) {
        const minL = Math.min(L[i], L[i + 1]);
        L[i] = minL;
        L[i + 1] = minL;
      }
      if (Math.abs(R[i] - R[i + 1]) < snapEps) {
        const maxR = Math.max(R[i], R[i + 1]);
        R[i] = maxR;
        R[i + 1] = maxR;
      }
    }
    // 若中间行比上下两行都略窄且缩进不足以形成干净凹槽，则自动补齐腰线
    for (let i = 1; i < n - 1; i++) {
      const outerL = Math.max(L[i - 1], L[i + 1]);
      if (L[i] > outerL && L[i] - outerL < targetR * 1.6) L[i] = outerL;
      const outerR = Math.min(R[i - 1], R[i + 1]);
      if (R[i] < outerR && outerR - R[i] < targetR * 1.6) R[i] = outerR;
    }
  }

  // 顺时针构建正交多边形顶点序列
  const rawPts: Array<{ x: number; y: number }> = [];
  rawPts.push({ x: L[0], y: Y[0] });
  rawPts.push({ x: R[0], y: Y[0] });
  for (let i = 0; i < n; i++) {
    rawPts.push({ x: R[i], y: Y[i + 1] });
    if (i < n - 1 && Math.abs(R[i + 1] - R[i]) > 0.5) {
      rawPts.push({ x: R[i + 1], y: Y[i + 1] });
    }
  }
  rawPts.push({ x: L[n - 1], y: Y[n] });
  for (let i = n - 1; i >= 0; i--) {
    if (i > 0) {
      rawPts.push({ x: L[i], y: Y[i] });
      if (Math.abs(L[i - 1] - L[i]) > 0.5) {
        rawPts.push({ x: L[i - 1], y: Y[i] });
      }
    }
  }

  // 剔除重合点与共线中间点
  const dedup: Array<{ x: number; y: number }> = [];
  for (const p of rawPts) {
    const last = dedup[dedup.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.5) {
      dedup.push(p);
    }
  }
  if (
    dedup.length > 1 &&
    Math.hypot(dedup[0].x - dedup[dedup.length - 1].x, dedup[0].y - dedup[dedup.length - 1].y) <= 0.5
  ) {
    dedup.pop();
  }

  const pts: Array<{ x: number; y: number }> = [];
  const m0 = dedup.length;
  for (let i = 0; i < m0; i++) {
    const prev = dedup[(i - 1 + m0) % m0];
    const curr = dedup[i];
    const next = dedup[(i + 1) % m0];
    const sameX = Math.abs(prev.x - curr.x) <= 0.5 && Math.abs(curr.x - next.x) <= 0.5;
    const sameY = Math.abs(prev.y - curr.y) <= 0.5 && Math.abs(curr.y - next.y) <= 0.5;
    if (!sameX && !sameY) {
      pts.push(curr);
    }
  }

  const m = pts.length;
  if (m < 4) return '';

  const fmt = (v: number) => Number(v.toFixed(2));
  const cmds: string[] = [];

  for (let i = 0; i < m; i++) {
    const prev = pts[(i - 1 + m) % m];
    const curr = pts[i];
    const next = pts[(i + 1) % m];

    const dxIn = curr.x - prev.x;
    const dyIn = curr.y - prev.y;
    const lenIn = Math.hypot(dxIn, dyIn);

    const dxOut = next.x - curr.x;
    const dyOut = next.y - curr.y;
    const lenOut = Math.hypot(dxOut, dyOut);

    if (lenIn < 0.5 || lenOut < 0.5) continue;

    const ux = dxIn / lenIn;
    const uy = dyIn / lenIn;
    const vx = dxOut / lenOut;
    const vy = dyOut / lenOut;

    // cross > 0 为外凸角 (sweep=1)，cross < 0 为阶梯交界内凹角 (sweep=0)
    const cross = ux * vy - uy * vx;
    const sweep = cross >= 0 ? 1 : 0;
    const r = Math.min(targetR, lenIn / 2, lenOut / 2);

    const sx = curr.x - ux * r;
    const sy = curr.y - uy * r;
    const ex = curr.x + vx * r;
    const ey = curr.y + vy * r;

    if (i === 0) {
      cmds.push(`M ${fmt(sx)} ${fmt(sy)}`);
    } else {
      cmds.push(`L ${fmt(sx)} ${fmt(sy)}`);
    }
    if (r > 0.25) {
      cmds.push(`A ${fmt(r)} ${fmt(r)} 0 0 ${sweep} ${fmt(ex)} ${fmt(ey)}`);
    }
  }

  cmds.push('Z');
  return cmds.join(' ');
}

/** 兜底行框几何计算（首次挂载未完成 DOM 测量、服务端或带旋转图层时使用） */
export function computeWrappedLineRectsFallback(
  displayText: string,
  n: NormalizedTextLayer,
  fontSize: number
): LineBoxRect[] {
  const clean = stripRichTextTags((displayText || '').replace(/\[icon=[^\]]+\]/gi, '国'));
  const paragraphs = clean ? clean.split('\n') : [''];
  const maxAvailW = Math.max(20, n.w - n.box.padding.left - n.box.padding.right);
  const availW = n.text.width ? Math.min(n.text.width, maxAvailW) : maxAvailW;
  const ctx = getSharedMeasureCtx();
  const cleanFamily = n.text.family.includes(',')
    ? n.text.family
    : `"${n.text.family}", sans-serif`;
  const lhFactor = n.text.lineHeight || 1.25;
  const lineScales = n.text.lineScales || [];

  const visualEntries: Array<{ text: string; fs: number; lineH: number }> = [];
  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx];
    const pFs = fontSize * (lineScales[pIdx] ?? 1);
    const pLineH = Math.max(1, pFs * lhFactor);
    const pApproxCharW = pFs * 0.56;
    if (ctx) {
      try {
        ctx.font = `${n.text.italic ? 'italic ' : ''}${n.text.weight} ${pFs}px ${cleanFamily}`;
        if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${n.text.letterSpacing}px`;
      } catch {
        // ignore
      }
    }
    const measure = (str: string): number => {
      if (!str) return pFs * 0.35;
      if (ctx) return ctx.measureText(str).width;
      let w = 0;
      for (const ch of str) {
        w += /[\u4e00-\u9fa5]/.test(ch) ? pFs : pApproxCharW;
      }
      return w;
    };

    if (!para) {
      visualEntries.push({ text: '', fs: pFs, lineH: pLineH });
      continue;
    }
    const tokens = tokenizeForWrapping(para);
    let currentLine = '';
    const splitChars = (str: string) => {
      let sub = '';
      for (const ch of str) {
        if (measure(sub + ch) > availW && sub) {
          visualEntries.push({ text: sub.trimEnd(), fs: pFs, lineH: pLineH });
          sub = ch;
        } else {
          sub += ch;
        }
      }
      return sub;
    };
    for (const token of tokens) {
      const testLine = currentLine + token;
      if (measure(testLine) > availW) {
        if (currentLine.trim()) {
          visualEntries.push({ text: currentLine.trimEnd(), fs: pFs, lineH: pLineH });
          currentLine = token.trimStart();
          if (measure(currentLine) > availW) currentLine = splitChars(currentLine);
        } else {
          currentLine = splitChars(token);
        }
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine.trim()) {
      visualEntries.push({ text: currentLine.trimEnd(), fs: pFs, lineH: pLineH });
    }
  }
  if (visualEntries.length === 0) return [];

  const lineWidths = visualEntries.map((entry) => {
    const pFs = entry.fs;
    if (ctx) {
      try {
        ctx.font = `${n.text.italic ? 'italic ' : ''}${n.text.weight} ${pFs}px ${cleanFamily}`;
      } catch {}
    }
    const w = !entry.text.trim()
      ? pFs * 0.35
      : ctx
      ? ctx.measureText(entry.text.trim()).width
      : Array.from(entry.text.trim()).reduce(
          (acc, ch) => acc + (/[\u4e00-\u9fa5]/.test(ch) ? pFs : pFs * 0.56),
          0
        );
    return Math.min(availW, Math.max(pFs * 0.5, w));
  });
  const boxW =
    n.sizing === 'hug' && !n.text.width ? Math.min(availW, Math.max(...lineWidths)) : availW;

  let curTop = 0;
  return lineWidths.map((lineW, idx) => {
    const entry = visualEntries[idx];
    const glyphH = Math.min(entry.lineH, entry.fs * 1.15);
    const halfLead = Math.max(0, (entry.lineH - glyphH) / 2);
    const left =
      n.text.align === 'left'
        ? 0
        : n.text.align === 'right'
        ? Math.max(0, boxW - lineW)
        : Math.max(0, (boxW - lineW) / 2);
    const top = curTop + halfLead;
    curTop += entry.lineH;
    return {
      left,
      right: left + lineW,
      top,
      bottom: top + glyphH,
    };
  });
}

/**
 * 文字图层渲染器（蒙版 + 文字）。预览与导出 PNG 共用此组件，保证所见即所得。
 * 组件始终占据设计框 w×h；autoHeight/hug 模式下蒙版可超出设计框（按 growFrom 生长），
 * 外层不裁切（overflow='clip' 除外）。
 */
export const TextCard: React.FC<TextCardProps> = ({ layer, text, style }) => {
  const n = useMemo(() => normalizeTextLayer(layer), [layer]);
  const fontsTick = useFontsTick(n.text.family, n.text.weight, n.text.size);

  const displayText =
    layer.fixedText || !text || text.trim() === '' ? layer.defaultText || '' : text;

  useEffect(() => {
    ensureMarqueeKeyframes();
  }, []);

  const fitResult = useMemo(
    () => (n.overflow === 'shrink' || Boolean((n as any).autoShrink) ? measureTextFit(displayText, n) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayText, n, fontsTick]
  );
  const fontSize = fitResult ? fitResult.size : n.text.size;
  const effectiveClampLines = fitResult?.effectiveMaxLines ?? n.maxLines;
  const singleWeightFont = isSingleWeightFontFamily(n.text.family);
  const effectiveWeight = resolveEffectiveFontWeight(n.text.family, n.text.weight);

  const richHtml = useMemo(
    () =>
      compileRichTextToHtml(applyLineScalesToText(displayText, n.text.lineScales), {
        baseWeight: effectiveWeight,
        hasTextStroke: Boolean(n.text.stroke),
        useGradientText: Boolean(n.text.gradient),
      }),
    [displayText, n.text.lineScales, effectiveWeight, n.text.stroke, n.text.gradient]
  );

  const { box, text: t, textBg, brush, deco, sizing, growFrom } = n;
  const clip = n.overflow === 'clip';
  const isFixed = sizing === 'fixed';
  const isHug = sizing === 'hug';

  // ---- 蒙版框在设计框内的定位 ----
  const boxPos: React.CSSProperties = { position: 'absolute' };
  const translate: string[] = [];
  if (isFixed) {
    Object.assign(boxPos, { inset: 0 });
  } else {
    if (growFrom === 'top') boxPos.top = 0;
    else if (growFrom === 'bottom') boxPos.bottom = 0;
    else {
      boxPos.top = '50%';
      translate.push('translateY(-50%)');
    }
    if (isHug) {
      boxPos.width = 'max-content';
      boxPos.maxWidth = n.w;
      if (t.align === 'left') boxPos.left = 0;
      else if (t.align === 'right') boxPos.right = 0;
      else {
        boxPos.left = '50%';
        translate.unshift('translateX(-50%)');
      }
    } else {
      Object.assign(boxPos, { left: 0, right: 0 });
    }
  }
  if (translate.length) boxPos.transform = translate.join(' ');

  const vJustify = t.vAlign === 'top' ? 'flex-start' : t.vAlign === 'bottom' ? 'flex-end' : 'center';
  const radiusCss = box.radii.map((r) => `${r}px`).join(' ');
  const featherMask = buildFeatherMask(box.feather);
  let boxShadowCss = box.enabled ? shadowsToCss(box.shadows) : undefined;
  if (box.enabled && box.border.gradient && box.border.gradient.colors?.length >= 2 && box.border.borderGlow) {
    const c1 = box.border.gradient.colors[0];
    const c2 = box.border.gradient.colors[box.border.gradient.colors.length - 1];
    const dualNeon = `-6px -6px 20px ${colorWithAlpha(c1, 0.45)}, 6px 6px 20px ${colorWithAlpha(c2, 0.45)}, 0 10px 25px rgba(0, 0, 0, 0.35)`;
    boxShadowCss = boxShadowCss ? `${boxShadowCss}, ${dualNeon}` : dualNeon;
  }

  const isMarquee = box.enabled && box.border.width > 0 && box.border.anim === 'marquee';
  const isPulse = box.enabled && box.border.width > 0 && box.border.anim === 'pulse';
  const marqueeSpeed = box.border.animSpeed || 3.5;
  const marqueeColors =
    box.border.gradient?.colors && box.border.gradient.colors.length >= 2
      ? box.border.gradient.colors
      : [box.border.color || '#00F2FE', '#EC4899'];
  const marqueeC1 = marqueeColors[0];
  const marqueeC2 = marqueeColors[marqueeColors.length - 1];
  const conicBeam =
    marqueeColors.length === 2
      ? `conic-gradient(from 0deg, ${marqueeC1} 0deg, ${marqueeC2} 90deg, ${marqueeC1} 180deg, ${marqueeC2} 270deg, ${marqueeC1} 360deg)`
      : (() => {
          const stops: string[] = [];
          const step = 360 / marqueeColors.length;
          marqueeColors.forEach((c, idx) => {
            stops.push(`${c} ${Math.round(idx * step)}deg`);
          });
          stops.push(`${marqueeColors[0]} 360deg`);
          return `conic-gradient(from 0deg, ${stops.join(', ')})`;
        })();

  const beamStyle: React.CSSProperties = {
    position: 'absolute',
    width: '3200px',
    height: '3200px',
    left: '50%',
    top: '50%',
    marginLeft: '-1600px',
    marginTop: '-1600px',
    background: conicBeam,
    animation: `splitStudioMarquee ${marqueeSpeed}s linear infinite`,
    pointerEvents: 'none',
    willChange: 'transform',
  };

  // ---- 文字样式 ----
  const decorations = [t.underline && 'underline', t.strike && 'line-through'].filter(Boolean).join(' ');
  const textShadowCss = shadowsToCss(t.shadows);
  const useGradientText = !!t.gradient;
  const maxTextAvailW = Math.max(20, n.w - box.padding.left - box.padding.right);
  const textColW = t.width ? Math.min(t.width, maxTextAvailW) : maxTextAvailW;
  const textCss: React.CSSProperties = {
    position: 'relative',
    zIndex: 2,
    boxSizing: 'border-box',
    width: t.width ? `${textColW}px` : isHug ? 'max-content' : '100%',
    maxWidth: t.width ? `${textColW}px` : isHug ? `${n.w}px` : '100%',
    maxHeight: t.boundHeight ? `${t.boundHeight}px` : undefined,
    overflow: t.boundHeight ? 'hidden' : undefined,
    margin: '0 auto',
    padding: t.width
      ? `${box.padding.top}px 0px ${box.padding.bottom}px 0px`
      : `${box.padding.top}px ${box.padding.right}px ${box.padding.bottom}px ${box.padding.left}px`,
    transform: t.offsetX || t.offsetY ? `translate(${t.offsetX}px, ${t.offsetY}px)` : undefined,
    fontFamily: t.family && !/Emoji/i.test(t.family)
      ? `${t.family}, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji'`
      : t.family || "'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji'",
    fontSize: `${fontSize}px`,
    fontWeight: effectiveWeight,
    fontSynthesis: singleWeightFont ? 'style' : undefined,
    fontStyle: t.italic ? 'italic' : 'normal',
    textDecoration: decorations || 'none',
    textTransform: t.transform,
    color: t.color,
    lineHeight: t.lineHeight,
    letterSpacing: `${t.letterSpacing}px`,
    textAlign: t.align,
    textShadow: useGradientText ? undefined : textShadowCss,
    WebkitTextStroke: t.stroke ? `${t.stroke.width}px ${t.stroke.color}` : undefined,
    paintOrder: 'stroke fill',
    textRendering: 'geometricPrecision',
    WebkitFontSmoothing: 'antialiased',
    fontKerning: 'normal',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    overflowWrap: 'anywhere',
  };

  // 渐变字：background-clip:text；阴影改用 drop-shadow，避免盖住渐变
  const activeGradientTextShadows = t.shadows.filter(
    (s) => s && (s.blur > 0 || s.x !== 0 || s.y !== 0)
  );
  const gradientTextCss: React.CSSProperties | undefined = useGradientText
    ? {
        backgroundImage: gradientToCss(t.gradient!),
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
        filter: activeGradientTextShadows.length
          ? activeGradientTextShadows.map((s) => `drop-shadow(${s.x}px ${s.y}px ${s.blur / 2}px ${s.color})`).join(' ')
          : undefined,
      }
    : undefined;

  // 逐行/整块文字底色：inline (每行独立包裹)、inline-joined (SVG 一体连体轮廓)、block (整块紧贴包裹)
  const isPureInlineBg = textBg.mode === 'inline';
  const isJoinedInlineBg = textBg.mode === 'inline-joined';
  const isInlineBg = isPureInlineBg || isJoinedInlineBg;
  const isBlockTextBg = textBg.mode === 'block' && !box.enabled;

  const textBgFill = box.gradient
    ? gradientToCss({
        ...box.gradient,
        colors: box.gradient.colors.map((c) => colorWithAlpha(c, textBg.opacity)),
      })
    : colorWithAlpha(textBg.color, textBg.opacity);

  const textBgCss: React.CSSProperties | undefined =
    isPureInlineBg && !brush
      ? {
          background: textBgFill,
          padding: `${textBg.padTop}px ${textBg.padX}px ${textBg.padBottom}px ${textBg.padX}px`,
          borderRadius: textBg.radius,
          WebkitBoxDecorationBreak: 'clone',
          boxDecorationBreak: 'clone',
        }
      : isBlockTextBg && !brush
      ? {
          display: 'inline-block',
          background: textBgFill,
          padding: `${textBg.padTop}px ${textBg.padX}px ${textBg.padBottom}px ${textBg.padX}px`,
          borderRadius: textBg.radius,
        }
      : undefined;

  const textWrapRef = useRef<HTMLDivElement>(null);
  const textSpanRef = useRef<HTMLSpanElement>(null);
  const [domLineRects, setDomLineRects] = useState<LineBoxRect[]>([]);
  const rawReactId = useId();
  const joinedGradId = `joined-bg-grad-${rawReactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const canMeasureDomJoined = isJoinedInlineBg && !brush && Math.abs(n.rotation || 0) < 0.01;

  useLayoutEffect(() => {
    if (!canMeasureDomJoined) {
      setDomLineRects((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const wrapEl = textWrapRef.current;
    const spanEl = textSpanRef.current;
    if (!wrapEl || !spanEl) return;

    const wrapRect = wrapEl.getBoundingClientRect();
    const layoutW = wrapEl.offsetWidth || wrapRect.width || 1;
    const layoutH = wrapEl.offsetHeight || wrapRect.height || 1;
    const scaleX = wrapRect.width > 0 && layoutW > 0 ? wrapRect.width / layoutW : 1;
    const scaleY = wrapRect.height > 0 && layoutH > 0 ? wrapRect.height / layoutH : 1;

    const rawList = Array.from(spanEl.getClientRects())
      .map((r) => ({
        left: (r.left - wrapRect.left) / scaleX,
        right: (r.right - wrapRect.left) / scaleX,
        top: (r.top - wrapRect.top) / scaleY,
        bottom: (r.bottom - wrapRect.top) / scaleY,
      }))
      .filter((r) => r.right - r.left > 0.5 && r.bottom - r.top > 0.5)
      .sort((a, b) => a.top - b.top);

    const mergeEps = Math.max(6, fontSize * 0.45);
    const merged: LineBoxRect[] = [];
    for (const r of rawList) {
      const cy = (r.top + r.bottom) / 2;
      const match = merged.find((m) => Math.abs((m.top + m.bottom) / 2 - cy) <= mergeEps);
      if (match) {
        match.left = Math.min(match.left, r.left);
        match.right = Math.max(match.right, r.right);
        match.top = Math.min(match.top, r.top);
        match.bottom = Math.max(match.bottom, r.bottom);
      } else {
        merged.push({ ...r });
      }
    }

    setDomLineRects((prev) => {
      if (prev.length === merged.length) {
        let same = true;
        for (let i = 0; i < prev.length; i++) {
          if (
            Math.abs(prev[i].left - merged[i].left) > 0.5 ||
            Math.abs(prev[i].right - merged[i].right) > 0.5 ||
            Math.abs(prev[i].top - merged[i].top) > 0.5 ||
            Math.abs(prev[i].bottom - merged[i].bottom) > 0.5
          ) {
            same = false;
            break;
          }
        }
        if (same) return prev;
      }
      return merged;
    });
  }, [
    canMeasureDomJoined,
    richHtml,
    fontSize,
    t.family,
    t.weight,
    t.italic,
    t.lineHeight,
    t.letterSpacing,
    t.align,
    t.width,
    n.w,
    n.h,
    n.sizing,
    fontsTick,
    box.padding.left,
    box.padding.right,
    box.padding.top,
    box.padding.bottom,
  ]);

  const fallbackLineRects = useMemo(
    () => (isJoinedInlineBg && !brush ? computeWrappedLineRectsFallback(displayText, n, fontSize) : []),
    [isJoinedInlineBg, brush, displayText, n, fontSize]
  );

  const effectiveLineRects =
    canMeasureDomJoined && domLineRects.length > 0 ? domLineRects : fallbackLineRects;

  const joinedPath = useMemo(() => {
    if (!isJoinedInlineBg || brush || effectiveLineRects.length === 0) return '';
    return buildJoinedContourSvgPath(effectiveLineRects, {
      padX: Math.max(0, textBg.padX),
      padTop: Math.max(0, textBg.padTop),
      padBottom: Math.max(0, textBg.padBottom),
      radius: Math.max(0, textBg.radius),
    });
  }, [isJoinedInlineBg, brush, effectiveLineRects, textBg.padX, textBg.padTop, textBg.padBottom, textBg.radius]);

  const activeJoinedShadows = box.shadows.filter(
    (s) => s && (s.blur > 0 || s.x !== 0 || s.y !== 0)
  );
  const joinedShadowCss = activeJoinedShadows.length
    ? activeJoinedShadows
        .map((s) => `drop-shadow(${s.x}px ${s.y}px ${Math.max(1, s.blur / 2)}px ${s.color})`)
        .join(' ')
    : undefined;

  // 艺术笔刷 SVG 渲染 (VideoKit 笔刷风格: acrylic / watercolor / drybrush / tornpaper)
  const brushColor = textBg.mode !== 'none' ? textBg.color : box.color;
  const brushBaseOpacity = textBg.mode !== 'none' ? textBg.opacity : box.opacity;
  const brushAlpha = Math.max(0, Math.min(1, brushBaseOpacity * ((brush?.solidity ?? 100) / 100)));

  const renderBrushSvg = () => {
    if (!brush) return null;
    const bw = brush.width > 0 ? `${brush.width}px` : '106%';
    const bh = brush.height > 0 ? `${brush.height}px` : '118%';
    const fill = colorWithAlpha(brushColor, brushAlpha);
    const softFill = colorWithAlpha(brushColor, brushAlpha * 0.45);
    return (
      <svg
        viewBox="0 0 400 100"
        preserveAspectRatio="none"
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: bw,
          height: bh,
          transform: `translate(calc(-50% + ${brush.offsetX || 0}px), calc(-50% + ${brush.offsetY || 0}px))`,
          pointerEvents: 'none',
          zIndex: 1,
          overflow: 'visible',
        }}
      >
        {brush.style === 'watercolor' ? (
          <>
            <path
              d="M18,22 Q95,8 205,14 T386,24 Q398,52 382,78 Q295,94 195,88 T14,76 Q4,48 18,22 Z"
              fill={softFill}
            />
            <path
              d="M26,28 Q110,16 210,20 T374,30 Q388,50 372,72 Q280,86 190,82 T24,70 Q12,50 26,28 Z"
              fill={fill}
            />
          </>
        ) : brush.style === 'drybrush' ? (
          <>
            <path
              d="M8,18 L385,12 L372,24 L394,32 L380,48 L392,62 L368,74 L384,84 L15,88 L28,72 L6,58 L22,42 L4,28 Z"
              fill={fill}
            />
            <path d="M16,10 L360,8 L345,15 L20,16 Z" fill={softFill} />
            <path d="M24,90 L375,87 L355,94 L30,93 Z" fill={softFill} />
          </>
        ) : brush.style === 'tornpaper' ? (
          <path
            d="M10,14 L45,11 L82,16 L125,10 L170,15 L218,11 L265,16 L312,10 L356,15 L390,12 L386,35 L393,56 L385,78 L391,88 L348,85 L304,90 L256,84 L208,90 L160,85 L112,91 L64,85 L12,89 L16,65 L8,42 Z"
            fill={fill}
          />
        ) : (
          /* acrylic 丙烯干画拉丝 (默认推荐) */
          <>
            <path
              d="M14,20 C75,10 325,10 388,22 C396,38 394,64 384,80 C320,90 80,90 12,78 C4,60 6,36 14,20 Z"
              fill={fill}
            />
            <path
              d="M6,32 C60,24 340,24 396,34 C392,26 330,16 14,24 Z"
              fill={softFill}
            />
          </>
        )}
      </svg>
    );
  };

  // 标题装饰线渲染 (VideoKit 标题装饰线: top / bottom / left / right)
  const renderDecoLine = () => {
    if (!deco) return null;
    const isHoriz = deco.position === 'top' || deco.position === 'bottom';
    const thick = Math.max(1, deco.thickness || 3);
    const lenCss = deco.length > 0 ? `${deco.length}px` : '100%';
    const gapPx = deco.gap ?? 12;
    const op = Math.max(0, Math.min(1, deco.opacity ?? 1));
    const alignSelf =
      deco.align === 'left' ? 'flex-start' : deco.align === 'right' ? 'flex-end' : 'center';

    const lineStyle: React.CSSProperties = {
      alignSelf,
      opacity: op,
      flexShrink: 0,
      pointerEvents: 'none',
    };

    if (isHoriz) {
      lineStyle.width = lenCss;
      lineStyle.marginTop = deco.position === 'bottom' ? `${gapPx}px` : 0;
      lineStyle.marginBottom = deco.position === 'top' ? `${gapPx}px` : 0;
      if (deco.style === 'gradient') {
        lineStyle.height = `${thick}px`;
        lineStyle.background = `linear-gradient(90deg, ${deco.color || '#FFD700'}, ${deco.color2 || '#FF6B35'})`;
        lineStyle.borderRadius = `${thick}px`;
      } else {
        lineStyle.borderTop = `${thick}px ${deco.style || 'solid'} ${deco.color || '#FFD700'}`;
      }
    } else {
      lineStyle.width = `${thick}px`;
      lineStyle.alignSelf = 'stretch';
      lineStyle.marginRight = deco.position === 'left' ? `${gapPx}px` : 0;
      lineStyle.marginLeft = deco.position === 'right' ? `${gapPx}px` : 0;
      if (deco.style === 'gradient') {
        lineStyle.background = `linear-gradient(180deg, ${deco.color || '#FFD700'}, ${deco.color2 || '#FF6B35'})`;
        lineStyle.borderRadius = `${thick}px`;
      } else {
        lineStyle.borderLeft = `${thick}px ${deco.style || 'solid'} ${deco.color || '#FFD700'}`;
      }
    }

    return <div style={lineStyle} />;
  };

  const content = (
    <span
      ref={textSpanRef}
      style={{ position: 'relative', zIndex: 2, ...(textBgCss || {}), ...(gradientTextCss || {}) }}
      dangerouslySetInnerHTML={{ __html: richHtml }}
    />
  );

  const isSideDeco = deco && (deco.position === 'left' || deco.position === 'right');

  return (
    <div
      style={{
        position: 'relative',
        width: n.w,
        height: n.h,
        boxSizing: 'border-box',
        overflow: clip ? 'hidden' : 'visible',
        transform: n.rotation ? `rotate(${n.rotation}deg)` : undefined,
        transformOrigin: 'center center',
        ...style,
      }}
    >
      {isMarquee && box.border.borderGlow && (
        <div
          style={{
            ...boxPos,
            boxSizing: 'border-box',
            borderRadius: radiusCss,
            overflow: 'hidden',
            filter: 'blur(22px)',
            opacity: 0.78,
            pointerEvents: 'none',
            zIndex: 0,
          }}
        >
          <div style={beamStyle} />
        </div>
      )}
      <div
        data-tc-box=""
        style={{
          ...boxPos,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: vJustify,
          alignItems: 'center',
          borderRadius: radiusCss,
          boxShadow: featherMask
            ? undefined
            : isMarquee
            ? '0 10px 30px rgba(0, 0, 0, 0.4)'
            : boxShadowCss,
          backdropFilter: box.backdropBlur ? `blur(${box.backdropBlur.amount}px)` : undefined,
          WebkitBackdropFilter: box.backdropBlur ? `blur(${box.backdropBlur.amount}px)` : undefined,
          overflow: isMarquee ? 'hidden' : clip ? 'hidden' : 'visible',
          animation: isPulse ? `splitStudioPulse ${marqueeSpeed}s ease-in-out infinite` : undefined,
          ...borderCss(n),
        }}
      >
        {isMarquee && <div style={{ ...beamStyle, zIndex: 0 }} />}
        {box.enabled && !brush && (
          <div
            style={{
              position: 'absolute',
              inset: isMarquee ? `${box.border.width}px` : 0,
              background: box.gradient ? gradientToCss(box.gradient) : (box.color || '#FFFFFF'),
              opacity: box.opacity,
              borderRadius: isMarquee
                ? box.radii.map((r) => `${Math.max(0, r - box.border.width)}px`).join(' ')
                : radiusCss,
              maskImage: featherMask,
              WebkitMaskImage: featherMask,
              zIndex: 1,
            }}
          />
        )}
        {box.enabled && box.stitch.enabled && (
          <div
            style={{
              position: 'absolute',
              inset: 6,
              border: `2.5px dashed ${box.stitch.color}`,
              borderRadius: box.radii.map((r) => `${Math.max(4, r - 6)}px`).join(' '),
              pointerEvents: 'none',
              zIndex: 1,
            }}
          />
        )}
        <div
          data-tc-text=""
          style={{
            ...textCss,
            display: deco ? 'flex' : textCss.display,
            flexDirection: isSideDeco ? 'row' : deco ? 'column' : undefined,
            alignItems: isSideDeco
              ? 'center'
              : deco
              ? t.align === 'left'
                ? 'flex-start'
                : t.align === 'right'
                ? 'flex-end'
                : 'center'
              : undefined,
          }}
        >
          {renderBrushSvg()}
          {deco && (deco.position === 'top' || deco.position === 'left') && renderDecoLine()}
          <div
            ref={textWrapRef}
            style={{
              flex: isSideDeco ? 1 : undefined,
              width: isSideDeco ? undefined : '100%',
              position: 'relative',
              zIndex: 2,
              ...(n.overflow === 'shrink' && effectiveClampLines > 0 && !isInlineBg
                ? {
                    display: '-webkit-box',
                    WebkitLineClamp: effectiveClampLines,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }
                : {}),
            }}
          >
            {joinedPath && (
              <svg
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: '100%',
                  height: '100%',
                  overflow: 'visible',
                  pointerEvents: 'none',
                  zIndex: 1,
                  filter: joinedShadowCss,
                }}
              >
                {box.gradient && (
                  <defs>
                    {box.gradient.type === 'radial' ? (
                      <radialGradient id={joinedGradId} cx="50%" cy="50%" r="55%">
                        {box.gradient.colors.map((col, idx) => (
                          <stop
                            key={idx}
                            offset={`${
                              box.gradient!.colors.length === 1
                                ? 0
                                : Math.round((idx / (box.gradient!.colors.length - 1)) * 100)
                            }%`}
                            stopColor={col}
                          />
                        ))}
                      </radialGradient>
                    ) : (
                      <linearGradient
                        id={joinedGradId}
                        gradientUnits="objectBoundingBox"
                        x1="0%"
                        y1="0%"
                        x2="100%"
                        y2="0%"
                        gradientTransform={`rotate(${(box.gradient.angle ?? 90) - 90}, 0.5, 0.5)`}
                      >
                        {box.gradient.colors.map((col, idx) => (
                          <stop
                            key={idx}
                            offset={`${
                              box.gradient!.colors.length === 1
                                ? 0
                                : Math.round((idx / (box.gradient!.colors.length - 1)) * 100)
                            }%`}
                            stopColor={col}
                          />
                        ))}
                      </linearGradient>
                    )}
                  </defs>
                )}
                <path
                  d={joinedPath}
                  fill={box.gradient ? `url(#${joinedGradId})` : textBg.color}
                  fillOpacity={textBg.opacity}
                />
              </svg>
            )}
            {content}
          </div>
          {deco && (deco.position === 'bottom' || deco.position === 'right') && renderDecoLine()}
        </div>
      </div>
    </div>
  );
};
