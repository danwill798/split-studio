/**
 * 欧美爆款英文讲道 / 基督教短视频标题「智能语义配 Emoji」引擎（纯本地毫秒级，零 API 依赖）
 * - 自动识别标题情绪与话题关键词，匹配自然高频的 1~3 枚多表情叠加组合
 * - 同类多套组合轮换，避免整批 100 条全部贴同一个表情
 * - 再次应用前自动剥离首尾旧 Emoji，绝不重复堆叠
 * - 圣诞模式严格不含圣诞老人，仅融入 🎄 / 🎁 / ✨ / 🙏 等信徒友好元素
 */

export type TitleEmojiPosition = 'end' | 'both';
export type TitleEmojiDensity = 'compact' | 'viral';

export interface TitleEmojiOptions {
  position?: TitleEmojiPosition;
  density?: TitleEmojiDensity;
  christmasMode?: boolean;
  /** 可选行索引（用于跨行轮换不同组合，防止相邻两行出现一模一样的表情） */
  rowIndex?: number;
  rng?: () => number;
}

interface EmojiRule {
  id: string;
  pattern: RegExp;
  compactEnd: string[];
  viralEnd: string[];
  prefix: string[];
}

const EMOJI_RULES: EmojiRule[] = [
  {
    id: 'topic-alcohol',
    pattern: /\b(alcohol|beer|wine|drink|drinking|drunk)\b/i,
    compactEnd: ['🍺🤔', '🍷👀', '🍺📖'],
    viralEnd: ['🍺🤔📖', '🍷👀❓', '🍺❌📖'],
    prefix: ['🍺', '🍷', '🤔'],
  },
  {
    id: 'topic-marriage',
    pattern: /\b(marry|marriage|wife|wives|husband|husbands|divorce|dating|man who|woman who)\b/i,
    compactEnd: ['💍⚠️', '💔👀', '💍🙏'],
    viralEnd: ['💍⚠️👀', '💔😭🙏', '💍📖✨'],
    prefix: ['💍', '⚠️', '💔'],
  },
  {
    id: 'topic-money-pastor',
    pattern: /\b(tithe|tithing|salary|rent|money|mercedes|luxury|pastor|rich|wealth)\b/i,
    compactEnd: ['💰👀', '😳⛪', '⚠️📖'],
    viralEnd: ['💰😳👀', '⛪⚠️📖', '💰🤔👇'],
    prefix: ['💰', '😳', '⚠️'],
  },
  {
    id: 'emotion-cry',
    pattern: /\b(cry|cried|crying|tears?|weep|wept|mother|mom|children|child|broken|heartbreak|hurt|pain|grief|lonely|alone|suffering)\b/i,
    compactEnd: ['😭💔', '🥺🙏', '😭❤️‍🩹', '🥹✨', '😢🙏'],
    viralEnd: ['😭💔🙏', '🥺😭❤️‍🩹', '🥹🙏✨', '😭💔🕊️'],
    prefix: ['😭', '🥺', '💔'],
  },
  {
    id: 'emotion-warning',
    pattern: /\b(stop|never|warning|devil|satan|demon|curse|sin|hell|blood|danger|careful|watchful|noah|ark|returns?|end times|judgment|trap|hold you back)\b/i,
    compactEnd: ['⚠️😳', '🚨🙏', '😱🔥', '❗👀', '⚠️🔥'],
    viralEnd: ['⚠️😳🙏', '🚨😱🔥', '❗👀📖', '⚠️🔥🙏'],
    prefix: ['⚠️', '🚨', '😱'],
  },
  {
    id: 'topic-church',
    pattern: /\b(church|worship|sunday|congregation|pulpit)\b/i,
    compactEnd: ['⛪🙏', '⛪🤔', '📖⛪'],
    viralEnd: ['⛪🤔📖', '⛪🙏✨', '⛪👀🔥'],
    prefix: ['⛪', '📖', '🙏'],
  },
  {
    id: 'emotion-question',
    pattern: /\b(why|99%|wrong|truth|truths|really|secret|don'?t know|mistake|shocking|question|clarifies|proof|unanswered|enough to enter)\b|\?$/i,
    compactEnd: ['🤯📖', '👀🔥', '🤔👇', '❓🙏', '😳📖'],
    viralEnd: ['🤯📖🔥', '👀🤔👇', '😳❓🙏', '📖✨👀'],
    prefix: ['🤯', '👀', '🤔'],
  },
  {
    id: 'topic-bible',
    pattern: /\b(bible|verse|verses|scripture|psalm|passages?|gospel|testify)\b/i,
    compactEnd: ['📖✨', '📖🔥', '🙏📖', '🕊️📖'],
    viralEnd: ['📖✨🙏', '📖🔥🙌', '🕊️📖✨'],
    prefix: ['📖', '✨', '🙏'],
  },
  {
    id: 'emotion-prayer',
    pattern: /\b(pray|praying|prayer|prayers|bless|blessing|miracle|heal|healing|anoint|breakthrough|chain|protection|peace|hope|faith|morning|promise|promises|god|jesus|lord|heaven|heavenly|spirit|grace)\b/i,
    compactEnd: ['🙏✨', '🙏🔥', '🙌❤️‍🔥', '🕊️✨', '✨🙏'],
    viralEnd: ['🙏🔥✨', '🙌❤️‍🔥✨', '🕊️🙏✨', '🙏✨💛'],
    prefix: ['🙏', '✨', '🕊️'],
  },
];

const FALLBACK_COMPACT_END = ['🙏✨', '👀🔥', '📖✨', '❤️‍🔥🙏', '🕊️✨'];
const FALLBACK_VIRAL_END = ['🙏🔥✨', '👀📖🔥', '🙌✨🙏', '🕊️❤️‍🔥✨'];
const FALLBACK_PREFIX = ['✨', '🙏', '👀', '📖'];

const XMAS_SUFFIX_EXTRAS = ['🎄', '✨', '🎁'];
const XMAS_COMPACT_END = ['🎄🙏', '🎄✨', '🎁❤️', '✨🎄'];
const XMAS_VIRAL_END = ['🎄🙏✨', '🎄✨🎁', '🎁❤️🙏', '🕊️🎄✨'];
const XMAS_PREFIX = ['🎄', '✨', '🎁'];

// 匹配标题开头或结尾已有的 Emoji 片段（兼容 ZWJ 复合表情、变体选择符 \uFE0F、肤色修饰符）
const SINGLE_EMOJI_UNIT =
  '(?:[\\p{Extended_Pictographic}\\u2600-\\u27BF](?:\\uFE0F|\\u200D[\\p{Extended_Pictographic}\\u2600-\\u27BF]|\\p{Emoji_Modifier})*)';
const LEADING_EMOJIS_RE = new RegExp(`^(?:${SINGLE_EMOJI_UNIT}\\s*)+`, 'u');
const TRAILING_EMOJIS_RE = new RegExp(`(?:\\s*${SINGLE_EMOJI_UNIT})+$`, 'u');

/** 剥离标题首尾已有的 Emoji（保留正文中途文字与标点完整不变） */
export function stripTitleEmojis(rawTitle: string): string {
  const s = String(rawTitle || '');
  if (!s.trim()) return s;
  return s.replace(LEADING_EMOJIS_RE, '').replace(TRAILING_EMOJIS_RE, '').trim();
}

/** 检测标题中语义命中的规则（便于 UI/测试验证） */
export function detectTitleEmojiCategory(rawTitle: string): string {
  const clean = stripTitleEmojis(rawTitle);
  for (const rule of EMOJI_RULES) {
    if (rule.pattern.test(clean)) return rule.id;
  }
  return 'general';
}

function pickFrom<T>(arr: T[], rowIndex: number | undefined, rng: () => number): T {
  if (arr.length === 0) throw new Error('Empty emoji pool');
  if (typeof rowIndex === 'number' && Number.isFinite(rowIndex)) {
    const offset = Math.floor(rng() * arr.length);
    return arr[(Math.abs(Math.floor(rowIndex)) + offset) % arr.length];
  }
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

/** 为单条标题智能匹配并附加欧美爆款风格 Emoji 组合 */
export function applySmartTitleEmoji(rawTitle: string, options: TitleEmojiOptions = {}): string {
  const clean = stripTitleEmojis(rawTitle);
  if (!clean) return rawTitle;

  const {
    position = 'end',
    density = 'compact',
    christmasMode = false,
    rowIndex,
    rng = Math.random,
  } = options;

  let matched: EmojiRule | null = null;
  for (const rule of EMOJI_RULES) {
    if (rule.pattern.test(clean)) {
      matched = rule;
      break;
    }
  }

  let endCombo: string;
  let prefixEmoji: string;

  if (matched) {
    const pool = density === 'viral' ? matched.viralEnd : matched.compactEnd;
    endCombo = pickFrom(pool, rowIndex, rng);
    prefixEmoji = pickFrom(matched.prefix, rowIndex, rng);
    if (christmasMode) {
      const xmasAccent = pickFrom(XMAS_SUFFIX_EXTRAS, rowIndex, rng);
      if (!endCombo.includes(xmasAccent)) {
        endCombo = density === 'viral' ? `${endCombo}${xmasAccent}` : `${xmasAccent}${endCombo}`;
      }
      if (position === 'both') {
        prefixEmoji = pickFrom(XMAS_PREFIX, rowIndex, rng);
      }
    }
  } else if (christmasMode) {
    endCombo = pickFrom(density === 'viral' ? XMAS_VIRAL_END : XMAS_COMPACT_END, rowIndex, rng);
    prefixEmoji = pickFrom(XMAS_PREFIX, rowIndex, rng);
  } else {
    endCombo = pickFrom(density === 'viral' ? FALLBACK_VIRAL_END : FALLBACK_COMPACT_END, rowIndex, rng);
    prefixEmoji = pickFrom(FALLBACK_PREFIX, rowIndex, rng);
  }

  if (position === 'both') {
    return `${prefixEmoji} ${clean} ${endCombo}`;
  }
  return `${clean} ${endCombo}`;
}
