/**
 * 零版权风险商用贴纸 / 表情包共享目录与中英文关键词映射：
 * - Microsoft Fluent Emoji (MIT)
 * - Iconify 精选开源图标集 (MIT / Apache-2.0)
 * - Google Noto Animated Emoji (CC BY 4.0)
 */

export const SAFE_ICONIFY_PREFIXES = [
  'fluent-emoji',
  'fluent-emoji-flat',
  'noto',
  'lucide',
  'solar',
  'tabler',
] as const;

export type SafeIconifyPrefix = (typeof SAFE_ICONIFY_PREFIXES)[number];

export function isSafeIconifyPrefix(prefix: string): prefix is SafeIconifyPrefix {
  return (SAFE_ICONIFY_PREFIXES as readonly string[]).includes(prefix);
}

export const CN_STICKER_KEYWORDS: Record<string, string[]> = {
  哭: ['cry', 'sob', 'tear'],
  流泪: ['cry', 'tear', 'pleading'],
  大哭: ['loudly-crying', 'sob', 'cry'],
  伤心: ['sad', 'cry', 'broken-heart'],
  委屈: ['pleading', 'holding-back-tears'],
  感动: ['holding-back-tears', 'hearts', 'pleading'],
  祈祷: ['pray', 'folded-hands'],
  祷告: ['pray', 'folded-hands'],
  合十: ['folded-hands', 'pray'],
  十字架: ['cross', 'latin-cross'],
  教堂: ['church'],
  圣经: ['book', 'open-book'],
  天使: ['angel', 'halo'],
  鸽子: ['dove'],
  蜡烛: ['candle'],
  爱: ['heart', 'love'],
  爱心: ['heart', 'red-heart', 'hearts'],
  心碎: ['broken-heart'],
  火: ['fire', 'flame'],
  爆: ['fire', 'collision', 'exploding'],
  笑: ['joy', 'laugh', 'smile', 'grin'],
  大笑: ['joy', 'rolling-on-the-floor-laughing'],
  微笑: ['smile', 'blush'],
  惊讶: ['astonished', 'scream', 'open-mouth'],
  震惊: ['scream', 'exploding-head', 'astonished'],
  害怕: ['fear', 'scream'],
  生气: ['angry', 'rage'],
  思考: ['thinking'],
  赞: ['thumbs-up', 'clap'],
  点赞: ['thumbs-up', 'heart'],
  鼓掌: ['clapping-hands', 'clap'],
  举手: ['raising-hands'],
  握手: ['handshake'],
  加油: ['muscle', 'flexed-biceps', 'fire'],
  力量: ['flexed-biceps', 'muscle'],
  手指: ['pointing', 'index'],
  箭头: ['arrow', 'pointing'],
  右: ['right'],
  左: ['left'],
  上: ['up'],
  下: ['down'],
  警告: ['warning', 'exclamation'],
  警示: ['warning', 'police-car-light'],
  警报: ['police-car-light', 'siren', 'alarm'],
  感叹号: ['exclamation'],
  问号: ['question'],
  闪亮: ['sparkles', 'star'],
  星星: ['star', 'glowing-star', 'sparkles'],
  皇冠: ['crown'],
  奖杯: ['trophy'],
  百分: ['hundred-points'],
  满分: ['hundred-points'],
  庆祝: ['party-popper', 'partying'],
  礼物: ['gift', 'wrapped-gift'],
  玫瑰: ['rose'],
  花: ['rose', 'flower'],
  眼睛: ['eyes', 'eye'],
  看: ['eyes'],
  耳朵: ['ear'],
  耳: ['ear'],
  听: ['ear'],
  闪电: ['high-voltage', 'zap'],
  铃铛: ['bell'],
  喇叭: ['megaphone', 'loudspeaker'],
  电话: ['phone', 'mobile-phone'],
  手机: ['mobile-phone'],
  钱: ['money-bag', 'dollar', 'coin'],
  钻石: ['gem-stone', 'diamond'],
  音乐: ['musical-note', 'music'],
};

/**
 * 将中英文搜索词扩展为去重后的检索关键词数组（保留原始词并附加中文对应的英文检索词）
 */
export function expandStickerQuery(raw: string): string[] {
  const trimmed = (raw || '').trim().toLowerCase();
  if (!trimmed) return [];

  const out: string[] = [];
  const seen = new Set<string>();
  const pushToken = (tok: string) => {
    const clean = tok.trim().toLowerCase();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };

  for (const part of trimmed.split(/[\s,/、，]+/)) {
    pushToken(part);
  }

  for (const [zh, enList] of Object.entries(CN_STICKER_KEYWORDS)) {
    if (trimmed.includes(zh)) {
      for (const en of enList) {
        pushToken(en);
      }
    }
  }

  return out;
}

/**
 * 从扩展关键词里挑出最适合传给上游 Iconify API 的英文检索词
 */
export function pickUpstreamIconifyQuery(raw: string): string {
  const expanded = expandStickerQuery(raw);
  if (expanded.length === 0) return 'heart';
  const asciiTerms = expanded.filter((t) => /^[a-z0-9-]+$/i.test(t));
  if (asciiTerms.length > 0) {
    return asciiTerms.find((t) => !raw.toLowerCase().includes(t) || /^[a-z0-9-]+$/i.test(raw.trim())) || asciiTerms[0];
  }
  return raw.trim();
}

/**
 * 将 Iconify JSON 的 body 包裹为独立可渲染的高清 SVG 文本
 */
export function buildStandaloneSvg(
  body: string,
  width = 32,
  height = 32,
  outputSize = 512
): string {
  const vw = Math.max(1, Number(width) || 32);
  const vh = Math.max(1, Number(height) || 32);
  const out = Math.max(32, Math.min(2048, Math.round(outputSize)));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${out}" height="${out}">${body}</svg>`;
}

/**
 * 默认优先展示的常用 Fluent Emoji 名称（均在 @iconify-json/fluent-emoji 1.2.x 内核验存在）
 */
export const FEATURED_FLUENT_EMOJI_NAMES: string[] = [
  'loudly-crying-face',
  'folded-hands',
  'red-heart',
  'fire',
  'pleading-face',
  'face-screaming-in-fear',
  'face-with-tears-of-joy',
  'sparkles',
  'crying-face',
  'face-holding-back-tears',
  'broken-heart',
  'heart-on-fire',
  'smiling-face-with-hearts',
  'smiling-face-with-halo',
  'thumbs-up',
  'clapping-hands',
  'raising-hands',
  'hundred-points',
  'exploding-head',
  'warning',
  'police-car-light',
  'double-exclamation-mark',
  'eyes',
  'ear',
  'dove',
  'latin-cross',
  'church',
  'open-book',
  'candle',
  'rose',
  'party-popper',
  'crown',
  'trophy',
  'star',
  'glowing-star',
  'money-bag',
  'mobile-phone',
  'megaphone',
  'bell',
  'backhand-index-pointing-down',
  'backhand-index-pointing-right',
  'backhand-index-pointing-left',
  'backhand-index-pointing-up',
  'high-voltage',
  'collision',
  'smiling-face-with-heart-eyes',
  'rolling-on-the-floor-laughing',
  'astonished-face',
  'thinking-face',
];

export type NotoAnimatedCategory = 'emotion' | 'faith' | 'gesture' | 'alert';

export interface NotoAnimatedEmojiItem {
  codepoint: string;
  emoji: string;
  name: string;
  zhName: string;
  keywords: string[];
  category: NotoAnimatedCategory;
}

/**
 * Google Noto Animated Emoji (CC BY 4.0) 精选高频动态表情列表
 * 资源地址: https://fonts.gstatic.com/s/e/notoemoji/latest/{codepoint}/512.gif
 */
export const NOTO_ANIMATED_EMOJIS: NotoAnimatedEmojiItem[] = [
  // ─── 情绪反应 (emotion) ───
  { codepoint: '1f62d', emoji: '😭', name: 'loudly crying face', zhName: '嚎啕大哭', keywords: ['cry', 'sob', 'sad', '哭', '流泪', '大哭'], category: 'emotion' },
  { codepoint: '1f622', emoji: '😢', name: 'crying face', zhName: '流泪感动', keywords: ['cry', 'tear', '哭', '流泪'], category: 'emotion' },
  { codepoint: '1f97a', emoji: '🥺', name: 'pleading face', zhName: '恳求委屈', keywords: ['pleading', 'puppy', '委屈', '感动'], category: 'emotion' },
  { codepoint: '1f979', emoji: '🥹', name: 'face holding back tears', zhName: '强忍泪水', keywords: ['tear', 'moved', '感动', '流泪'], category: 'emotion' },
  { codepoint: '1f631', emoji: '😱', name: 'face screaming in fear', zhName: '震惊尖叫', keywords: ['scream', 'shock', '震惊', '害怕'], category: 'emotion' },
  { codepoint: '1f632', emoji: '😲', name: 'astonished face', zhName: '大吃一惊', keywords: ['astonished', 'shock', '惊讶', '震惊'], category: 'emotion' },
  { codepoint: '1f92f', emoji: '🤯', name: 'exploding head', zhName: '头脑爆炸', keywords: ['exploding', 'mindblown', '震惊', '爆'], category: 'emotion' },
  { codepoint: '1f602', emoji: '😂', name: 'face with tears of joy', zhName: '笑哭', keywords: ['joy', 'laugh', '笑', '大笑'], category: 'emotion' },
  { codepoint: '1f923', emoji: '🤣', name: 'rolling on the floor laughing', zhName: '笑翻', keywords: ['laugh', 'rofl', '笑', '大笑'], category: 'emotion' },
  { codepoint: '1f60d', emoji: '😍', name: 'smiling face with heart eyes', zhName: '花痴喜爱', keywords: ['love', 'heart', '爱', '喜欢'], category: 'emotion' },
  { codepoint: '1f970', emoji: '🥰', name: 'smiling face with hearts', zhName: '满心欢喜', keywords: ['love', 'hearts', '爱', '微笑'], category: 'emotion' },
  { codepoint: '1f607', emoji: '😇', name: 'smiling face with halo', zhName: '天使微笑', keywords: ['angel', 'halo', '天使', '微笑'], category: 'emotion' },
  { codepoint: '1f62e', emoji: '😮', name: 'face with open mouth', zhName: '惊讶张嘴', keywords: ['wow', 'surprise', '惊讶'], category: 'emotion' },
  { codepoint: '1f914', emoji: '🤔', name: 'thinking face', zhName: '认真思考', keywords: ['thinking', '思考'], category: 'emotion' },
  { codepoint: '1f621', emoji: '😡', name: 'enraged face', zhName: '愤怒生气', keywords: ['angry', 'rage', '生气'], category: 'emotion' },

  // ─── 祈祷与爱心祝福 (faith) ───
  { codepoint: '1f64f', emoji: '🙏', name: 'folded hands', zhName: '祈祷合十', keywords: ['pray', 'folded-hands', '祈祷', '祷告', '合十'], category: 'faith' },
  { codepoint: '2764', emoji: '❤️', name: 'red heart', zhName: '红心跳动', keywords: ['heart', 'love', '爱', '爱心'], category: 'faith' },
  { codepoint: '2764_fe0f_200d_1f525', emoji: '❤️‍🔥', name: 'heart on fire', zhName: '炽热红心', keywords: ['heart', 'fire', '爱', '火'], category: 'faith' },
  { codepoint: '1f496', emoji: '💖', name: 'sparkling heart', zhName: '闪亮爱心', keywords: ['heart', 'sparkle', '爱', '闪亮'], category: 'faith' },
  { codepoint: '1f495', emoji: '💕', name: 'two hearts', zhName: '双心环绕', keywords: ['hearts', 'love', '爱'], category: 'faith' },
  { codepoint: '1f494', emoji: '💔', name: 'broken heart', zhName: '心碎', keywords: ['broken-heart', '心碎', '伤心'], category: 'faith' },
  { codepoint: '2728', emoji: '✨', name: 'sparkles', zhName: '闪耀星光', keywords: ['sparkles', 'star', '闪亮', '星星'], category: 'faith' },
  { codepoint: '1f31f', emoji: '🌟', name: 'glowing star', zhName: '耀眼金星', keywords: ['star', 'glow', '星星', '闪亮'], category: 'faith' },
  { codepoint: '1f54a', emoji: '🕊️', name: 'dove', zhName: '和平白鸽', keywords: ['dove', 'peace', '鸽子'], category: 'faith' },
  { codepoint: '1f339', emoji: '🌹', name: 'rose', zhName: '玫瑰花', keywords: ['rose', 'flower', '玫瑰', '花'], category: 'faith' },
  { codepoint: '1f56f', emoji: '🕯️', name: 'candle', zhName: '烛光', keywords: ['candle', 'light', '蜡烛'], category: 'faith' },

  // ─── 手势互动 (gesture) ───
  { codepoint: '1f44d', emoji: '👍', name: 'thumbs up', zhName: '竖起大拇指', keywords: ['thumbs-up', 'like', '赞', '点赞'], category: 'gesture' },
  { codepoint: '1f44f', emoji: '👏', name: 'clapping hands', zhName: '热烈鼓掌', keywords: ['clap', 'applause', '鼓掌', '赞'], category: 'gesture' },
  { codepoint: '1f64c', emoji: '🙌', name: 'raising hands', zhName: '欢呼举手', keywords: ['raising-hands', 'praise', '举手', '祈祷'], category: 'gesture' },
  { codepoint: '1f91d', emoji: '🤝', name: 'handshake', zhName: '握手同行', keywords: ['handshake', '握手'], category: 'gesture' },
  { codepoint: '1f4aa', emoji: '💪', name: 'flexed biceps', zhName: '加油力量', keywords: ['muscle', 'strong', '加油', '力量'], category: 'gesture' },
  { codepoint: '1faf6', emoji: '🫶', name: 'heart hands', zhName: '双手比心', keywords: ['heart', 'hands', '爱', '点赞'], category: 'gesture' },
  { codepoint: '1f91e', emoji: '🤞', name: 'crossed fingers', zhName: '许愿祈福', keywords: ['luck', 'wish', '祈祷'], category: 'gesture' },
  { codepoint: '1f449', emoji: '👉', name: 'backhand index pointing right', zhName: '向右指示', keywords: ['point', 'right', '箭头', '右', '手指'], category: 'gesture' },
  { codepoint: '1f448', emoji: '👈', name: 'backhand index pointing left', zhName: '向左指示', keywords: ['point', 'left', '箭头', '左', '手指'], category: 'gesture' },
  { codepoint: '1f446', emoji: '👆', name: 'backhand index pointing up', zhName: '向上指示', keywords: ['point', 'up', '箭头', '上', '手指'], category: 'gesture' },
  { codepoint: '1f447', emoji: '👇', name: 'backhand index pointing down', zhName: '向下指示', keywords: ['point', 'down', '箭头', '下', '手指'], category: 'gesture' },
  { codepoint: '1f442', emoji: '👂', name: 'ear', zhName: '倾听耳朵', keywords: ['ear', 'listen', 'hear', '耳朵', '耳', '听'], category: 'gesture' },

  // ─── 吸睛热点与警示 (alert) ───
  { codepoint: '1f525', emoji: '🔥', name: 'fire', zhName: '爆款火焰', keywords: ['fire', 'hot', '火', '爆'], category: 'alert' },
  { codepoint: '1f4af', emoji: '💯', name: 'hundred points', zhName: '满分必看', keywords: ['hundred', '100', '满分', '百分'], category: 'alert' },
  { codepoint: '1f6a8', emoji: '🚨', name: 'police car light', zhName: '动态警报灯', keywords: ['siren', 'alarm', '警报', '警示'], category: 'alert' },
  { codepoint: '26a0', emoji: '⚠️', name: 'warning', zhName: '警告提醒', keywords: ['warning', 'alert', '警告', '警示'], category: 'alert' },
  { codepoint: '2757', emoji: '❗', name: 'red exclamation mark', zhName: '重点感叹号', keywords: ['exclamation', 'important', '感叹号'], category: 'alert' },
  { codepoint: '2753', emoji: '❓', name: 'red question mark', zhName: '疑问号', keywords: ['question', '问号'], category: 'alert' },
  { codepoint: '26a1', emoji: '⚡', name: 'high voltage', zhName: '闪电高能', keywords: ['lightning', 'zap', '闪电'], category: 'alert' },
  { codepoint: '1f4a5', emoji: '💥', name: 'collision', zhName: '震撼爆炸', keywords: ['boom', 'collision', '爆'], category: 'alert' },
  { codepoint: '1f514', emoji: '🔔', name: 'bell', zhName: '订阅小铃铛', keywords: ['bell', 'notify', '铃铛'], category: 'alert' },
  { codepoint: '1f4e3', emoji: '📣', name: 'megaphone', zhName: '重磅扩音器', keywords: ['megaphone', 'announce', '喇叭'], category: 'alert' },
  { codepoint: '1f389', emoji: '🎉', name: 'party popper', zhName: '礼花庆祝', keywords: ['party', 'confetti', '庆祝'], category: 'alert' },
  { codepoint: '1f973', emoji: '🥳', name: 'partying face', zhName: '欢庆派对', keywords: ['party', 'celebrate', '庆祝'], category: 'alert' },
  { codepoint: '1f3c6', emoji: '🏆', name: 'trophy', zhName: '冠军奖杯', keywords: ['trophy', 'win', '奖杯'], category: 'alert' },
  { codepoint: '1f451', emoji: '👑', name: 'crown', zhName: '王者皇冠', keywords: ['crown', 'king', '皇冠'], category: 'alert' },
  { codepoint: '1f4b0', emoji: '💰', name: 'money bag', zhName: '钱袋财富', keywords: ['money', 'rich', '钱'], category: 'alert' },
  { codepoint: '1f48e', emoji: '💎', name: 'gem stone', zhName: '闪耀钻石', keywords: ['diamond', 'gem', '钻石'], category: 'alert' },
  { codepoint: '1f381', emoji: '🎁', name: 'wrapped gift', zhName: '惊喜礼物', keywords: ['gift', 'present', '礼物'], category: 'alert' },
  { codepoint: '1f440', emoji: '👀', name: 'eyes', zhName: '双目注视', keywords: ['eyes', 'look', '眼睛', '看'], category: 'alert' },
];
