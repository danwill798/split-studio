import type { DynamicSubtitleConfig, DynamicSubtitleStyle, TranscriptWord } from './types.js';

export interface SubtitleChunk {
  start: number;
  end: number;
  words: TranscriptWord[];
}

export const DEFAULT_DYNAMIC_SUBTITLE_CONFIG: DynamicSubtitleConfig = {
  enabled: false,
  style: 'yellow',
  posYPercent: 36,
  fontSize: 48,
  maxWordsPerLine: 5,
};

/**
 * 将主视频原片词级时间戳映射到最终成片时间轴：
 * - 自动裁剪掉截取区间 [trimStart, trimEnd] 之外的词
 * - 自动按主视频倍速 speed 缩放时间并叠加前置开场延迟 delaySec
 */
export function remapTranscriptWordsToOutput(
  words: TranscriptWord[],
  opts: {
    trimStart?: number | null;
    trimEnd?: number | null;
    speed?: number | null;
    delaySec?: number | null;
    maxDuration?: number;
  }
): TranscriptWord[] {
  const trimStart = Math.max(0, opts.trimStart ?? 0);
  const trimEnd =
    typeof opts.trimEnd === 'number' && opts.trimEnd > trimStart ? opts.trimEnd : Infinity;
  const speed =
    typeof opts.speed === 'number' && Number.isFinite(opts.speed) && opts.speed > 0
      ? Math.max(0.25, Math.min(100, opts.speed))
      : 1;
  const delaySec = Math.max(0, opts.delaySec ?? 0);
  const maxDur = typeof opts.maxDuration === 'number' && opts.maxDuration > 0 ? opts.maxDuration : Infinity;

  const out: TranscriptWord[] = [];
  for (const w of words || []) {
    const clean = (w.word || '').trim();
    if (!clean) continue;
    if (w.end <= trimStart + 0.01 || w.start >= trimEnd - 0.01) continue;
    const clampedStart = Math.max(trimStart, w.start);
    const clampedEnd = Math.min(trimEnd, Math.max(clampedStart + 0.05, w.end));
    const mappedStart = delaySec + (clampedStart - trimStart) / speed;
    const mappedEnd = delaySec + (clampedEnd - trimStart) / speed;
    if (mappedStart >= maxDur) continue;
    out.push({
      word: clean,
      start: Number(mappedStart.toFixed(3)),
      end: Number(Math.min(maxDur, Math.max(mappedStart + 0.05, mappedEnd)).toFixed(3)),
    });
  }
  return out;
}

/**
 * 将逐词时间戳智能分组为短视频高冲击力字幕行（默认每行 ≤ 5 词，遇句末标点或停顿 > 0.45s 自动换行）
 */
export function groupWordsIntoSubtitleChunks(
  words: TranscriptWord[],
  maxWordsPerLine = 5
): SubtitleChunk[] {
  const limit = Math.max(2, Math.min(10, Math.round(maxWordsPerLine || 5)));
  const chunks: SubtitleChunk[] = [];
  let buf: TranscriptWord[] = [];

  const flush = () => {
    if (buf.length === 0) return;
    chunks.push({
      start: buf[0].start,
      end: Math.max(buf[0].end, buf[buf.length - 1].end),
      words: buf,
    });
    buf = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (buf.length > 0) {
      const prev = buf[buf.length - 1];
      const gap = w.start - prev.end;
      const prevEndsSentence = /[.?!。？！]$/.test(prev.word);
      const prevHasClause = /[,;:，；：]$/.test(prev.word) && buf.length >= Math.max(2, limit - 2);
      if (gap > 0.45 || prevEndsSentence || prevHasClause || buf.length >= limit) {
        flush();
      }
    }
    buf.push(w);
  }
  flush();
  return chunks;
}

/**
 * 解析标准 .srt 文件为词级时间戳（当同目录已有同名 .srt 时免调用 API 直接复用）
 */
export function parseSrtToWords(srtText: string): TranscriptWord[] {
  const blocks = String(srtText || '')
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  const toSec = (ts: string) => {
    const m = ts.match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
  };
  const out: TranscriptWord[] = [];
  for (const b of blocks) {
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    const [rawS, rawE] = lines[timeIdx].split('-->').map((s) => s.trim());
    const start = toSec(rawS);
    const end = Math.max(start + 0.1, toSec(rawE));
    const text = lines
      .slice(timeIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const tokens = text.split(' ').filter(Boolean);
    const totalChars = Math.max(1, tokens.reduce((a, t) => a + t.length, 0));
    let cursor = start;
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const frac = tok.length / totalChars;
      const wEnd = i === tokens.length - 1 ? end : Math.min(end, cursor + (end - start) * frac);
      out.push({
        word: tok,
        start: Number(cursor.toFixed(3)),
        end: Number(Math.max(cursor + 0.04, wEnd).toFixed(3)),
      });
      cursor = wEnd;
    }
  }
  return out;
}

function formatAssTime(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const cs = Math.min(99, Math.round((rem - whole) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

interface StyleSpec {
  fontName: string;
  bold: number;
  uppercase: boolean;
  baseColor: string;     // ASS &HAABBGGRR
  activeColor: string;   // ASS &HAABBGGRR
  outlineColor: string;
  backColor: string;
  borderStyle: number;   // 1=outline+shadow, 3=opaque box
  outline: number;
  shadow: number;
  activeScalePct: number;
}

function getAssStyleSpec(style: DynamicSubtitleStyle): StyleSpec {
  if (style === 'pill') {
    return {
      fontName: 'Arial Black',
      bold: -1,
      uppercase: true,
      baseColor: '&H00FFFFFF',
      activeColor: '&H0081B910', // #10B981 emerald green (BGR)
      outlineColor: '&H000F172A',
      backColor: '&H66000000',
      borderStyle: 1,
      outline: 5,
      shadow: 3,
      activeScalePct: 112,
    };
  }
  if (style === 'serif') {
    return {
      fontName: 'Georgia',
      bold: -1,
      uppercase: false,
      baseColor: '&H00E8F4FA', // #FAF4E8 ivory (BGR)
      activeColor: '&H007ED5F5', // #F5D57E champagne gold (BGR)
      outlineColor: '&H00120B08',
      backColor: '&H80000000',
      borderStyle: 1,
      outline: 3.5,
      shadow: 2.5,
      activeScalePct: 106,
    };
  }
  // 'yellow' (classic viral white + bright yellow pop)
  return {
    fontName: 'Arial Black',
    bold: -1,
    uppercase: true,
    baseColor: '&H00FFFFFF',
    activeColor: '&H0047E0FD', // #FDE047 bright yellow (BGR)
    outlineColor: '&H00000000',
    backColor: '&H80000000',
    borderStyle: 1,
    outline: 5,
    shadow: 3,
    activeScalePct: 110,
  };
}

/**
 * 生成可被 FFmpeg libass 直接高速烧录的逐词高亮 ASS 字幕文件内容
 */
export function buildDynamicHighlightAss(
  words: TranscriptWord[],
  config: DynamicSubtitleConfig,
  canvasW = 1080,
  canvasH = 1920
): string {
  const styleKey: DynamicSubtitleStyle =
    config.style === 'pill' || config.style === 'serif' ? config.style : 'yellow';
  const spec = getAssStyleSpec(styleKey);
  const fontSize = Math.max(24, Math.min(96, Math.round(config.fontSize ?? 48)));
  const posYPercent = Math.max(8, Math.min(92, Number(config.posYPercent ?? 36)));
  const posX = Math.round(canvasW / 2);
  const posY = Math.round((canvasH * posYPercent) / 100);
  const marginH = Math.round(canvasW * 0.06);

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${canvasW}`,
    `PlayResY: ${canvasH}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${spec.fontName},${fontSize},${spec.baseColor},${spec.activeColor},${spec.outlineColor},${spec.backColor},${spec.bold},0,0,0,100,100,0,0,${spec.borderStyle},${spec.outline},${spec.shadow},5,${marginH},${marginH},20,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const chunks = groupWordsIntoSubtitleChunks(words, config.maxWordsPerLine ?? 5);
  const lines: string[] = [];

  for (const chunk of chunks) {
    for (let i = 0; i < chunk.words.length; i++) {
      const activeWord = chunk.words[i];
      const nextWord = chunk.words[i + 1];
      const segStart = i === 0 ? chunk.start : activeWord.start;
      const segEnd = nextWord ? Math.max(segStart + 0.04, nextWord.start) : Math.max(segStart + 0.05, chunk.end);

      const renderedTokens = chunk.words.map((w, idx) => {
        const raw = spec.uppercase ? w.word.toUpperCase() : w.word;
        const safe = escapeAssText(raw);
        if (idx === i) {
          return `{\\c${spec.activeColor}\\fscx${spec.activeScalePct}\\fscy${spec.activeScalePct}}${safe}{\\r}`;
        }
        return safe;
      });

      const posTag = `{\\an5\\pos(${posX},${posY})}`;
      lines.push(
        `Dialogue: 0,${formatAssTime(segStart)},${formatAssTime(segEnd)},Default,,0,0,0,,${posTag}${renderedTokens.join(' ')}`
      );
    }
  }

  return [...header, ...lines, ''].join('\n');
}

/** 将 Windows/POSIX 路径转义为 FFmpeg ass 滤镜安全参数 */
export function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}
