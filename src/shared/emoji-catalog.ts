/**
 * 零版权风险免署名商用贴纸 / 表情包共享目录与中英文关键词映射：
 * - Microsoft Fluent Emoji 静态矢量库 (MIT)
 * - Microsoft Fluent UI Emoji Animated 官方 3D 动态表情库 (MIT)
 * - Iconify 精选免署名开源图标集 (MIT / ISC / Apache-2.0)
 */

export const SAFE_ICONIFY_PREFIXES = [
  'fluent-emoji',
  'fluent-emoji-flat',
  'noto',
  'lucide',
  'ph',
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
  火箭: ['rocket'],
  炸弹: ['bomb'],
  闹钟: ['alarm-clock'],
  挥手: ['waving-hand', 'wave'],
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

export type FluentAnimatedCategory = 'emotion' | 'faith' | 'gesture' | 'alert';

export interface FluentAnimatedEmojiItem {
  /** 唯一短标识符（仅含小写字母、数字、连字符） */
  id: string;
  /** 对应的离线 @iconify-json/fluent-emoji 图标名，用于未缓存时的 0ms 本地缩略图预览 */
  fluentIcon: string;
  /** Microsoft 官方仓库 microsoft/fluentui-emoji-animated (MIT) 内的精确 APNG 路径 */
  msAssetPath: string;
  emoji: string;
  name: string;
  zhName: string;
  keywords: string[];
  category: FluentAnimatedCategory;
}

/**
 * Microsoft Fluent UI Emoji Animated (MIT License, 免署名商用) 精选高频 3D 透明动态表情列表
 * 官方仓库: https://github.com/microsoft/fluentui-emoji-animated (MIT License)
 */
export const FLUENT_ANIMATED_EMOJIS: FluentAnimatedEmojiItem[] = [
  // ─── 情绪反应 (emotion) ───
  {
    id: 'loudly-crying-face',
    fluentIcon: 'loudly-crying-face',
    msAssetPath: 'assets/Loudly crying face/animated/loudly_crying_face_animated.png',
    emoji: '😭',
    name: 'loudly crying face',
    zhName: '嚎啕大哭',
    keywords: ['cry', 'sob', 'sad', '哭', '流泪', '大哭'],
    category: 'emotion',
  },
  {
    id: 'crying-face',
    fluentIcon: 'crying-face',
    msAssetPath: 'assets/Crying face/animated/crying_face_animated.png',
    emoji: '😢',
    name: 'crying face',
    zhName: '流泪感动',
    keywords: ['cry', 'tear', '哭', '流泪'],
    category: 'emotion',
  },
  {
    id: 'pleading-face',
    fluentIcon: 'pleading-face',
    msAssetPath: 'assets/Pleading face/animated/pleading_face_animated.png',
    emoji: '🥺',
    name: 'pleading face',
    zhName: '恳求委屈',
    keywords: ['pleading', 'puppy', '委屈', '感动'],
    category: 'emotion',
  },
  {
    id: 'face-holding-back-tears',
    fluentIcon: 'face-holding-back-tears',
    msAssetPath: 'assets/Face holding back tears/animated/face_holding_back_tears_animated.png',
    emoji: '🥹',
    name: 'face holding back tears',
    zhName: '强忍泪水',
    keywords: ['tear', 'moved', '感动', '流泪'],
    category: 'emotion',
  },
  {
    id: 'face-screaming-in-fear',
    fluentIcon: 'face-screaming-in-fear',
    msAssetPath: 'assets/Face screaming in fear/animated/face_screaming_in_fear_animated.png',
    emoji: '😱',
    name: 'face screaming in fear',
    zhName: '震惊尖叫',
    keywords: ['scream', 'shock', '震惊', '害怕'],
    category: 'emotion',
  },
  {
    id: 'astonished-face',
    fluentIcon: 'astonished-face',
    msAssetPath: 'assets/Astonished face/animated/astonished_face_animated.png',
    emoji: '😲',
    name: 'astonished face',
    zhName: '大吃一惊',
    keywords: ['astonished', 'shock', '惊讶', '震惊'],
    category: 'emotion',
  },
  {
    id: 'exploding-head',
    fluentIcon: 'exploding-head',
    msAssetPath: 'assets/Exploding head/animated/exploding_head_animated.png',
    emoji: '🤯',
    name: 'exploding head',
    zhName: '头脑爆炸',
    keywords: ['exploding', 'mindblown', '震惊', '爆'],
    category: 'emotion',
  },
  {
    id: 'face-with-tears-of-joy',
    fluentIcon: 'face-with-tears-of-joy',
    msAssetPath: 'assets/Face with tears of joy/animated/face_with_tears_of_joy_animated.png',
    emoji: '😂',
    name: 'face with tears of joy',
    zhName: '笑哭',
    keywords: ['joy', 'laugh', '笑', '大笑'],
    category: 'emotion',
  },
  {
    id: 'rolling-on-the-floor-laughing',
    fluentIcon: 'rolling-on-the-floor-laughing',
    msAssetPath: 'assets/Rolling on the floor laughing/animated/rolling_on_the_floor_laughing_animated.png',
    emoji: '🤣',
    name: 'rolling on the floor laughing',
    zhName: '笑翻',
    keywords: ['laugh', 'rofl', '笑', '大笑'],
    category: 'emotion',
  },
  {
    id: 'smiling-face-with-heart-eyes',
    fluentIcon: 'smiling-face-with-heart-eyes',
    msAssetPath: 'assets/Smiling face with heart-eyes/animated/smiling_face_with_heart-eyes_animated.png',
    emoji: '😍',
    name: 'smiling face with heart eyes',
    zhName: '花痴喜爱',
    keywords: ['love', 'heart', '爱', '喜欢'],
    category: 'emotion',
  },
  {
    id: 'smiling-face-with-hearts',
    fluentIcon: 'smiling-face-with-hearts',
    msAssetPath: 'assets/Smiling face with hearts/animated/smiling_face_with_hearts_animated.png',
    emoji: '🥰',
    name: 'smiling face with hearts',
    zhName: '满心欢喜',
    keywords: ['love', 'hearts', '爱', '微笑'],
    category: 'emotion',
  },
  {
    id: 'smiling-face-with-halo',
    fluentIcon: 'smiling-face-with-halo',
    msAssetPath: 'assets/Smiling face with halo/animated/smiling_face_with_halo_animated.png',
    emoji: '😇',
    name: 'smiling face with halo',
    zhName: '天使微笑',
    keywords: ['angel', 'halo', '天使', '微笑'],
    category: 'emotion',
  },
  {
    id: 'star-struck',
    fluentIcon: 'star-struck',
    msAssetPath: 'assets/Star-struck/animated/star-struck_animated.png',
    emoji: '🤩',
    name: 'star struck',
    zhName: '星星眼崇拜',
    keywords: ['star', 'wow', '星星', '闪亮'],
    category: 'emotion',
  },
  {
    id: 'face-with-open-mouth',
    fluentIcon: 'face-with-open-mouth',
    msAssetPath: 'assets/Face with open mouth/animated/face_with_open_mouth_animated.png',
    emoji: '😮',
    name: 'face with open mouth',
    zhName: '惊讶张嘴',
    keywords: ['wow', 'surprise', '惊讶'],
    category: 'emotion',
  },
  {
    id: 'thinking-face',
    fluentIcon: 'thinking-face',
    msAssetPath: 'assets/Thinking face/animated/thinking_face_animated.png',
    emoji: '🤔',
    name: 'thinking face',
    zhName: '认真思考',
    keywords: ['thinking', '思考'],
    category: 'emotion',
  },
  {
    id: 'pouting-face',
    fluentIcon: 'pouting-face',
    msAssetPath: 'assets/Pouting face/animated/pouting_face_animated.png',
    emoji: '😡',
    name: 'pouting face',
    zhName: '愤怒生气',
    keywords: ['angry', 'rage', '生气'],
    category: 'emotion',
  },
  {
    id: 'angry-face',
    fluentIcon: 'angry-face',
    msAssetPath: 'assets/Angry face/animated/angry_face_animated.png',
    emoji: '😠',
    name: 'angry face',
    zhName: '不满皱眉',
    keywords: ['angry', 'mad', '生气'],
    category: 'emotion',
  },
  {
    id: 'money-mouth-face',
    fluentIcon: 'money-mouth-face',
    msAssetPath: 'assets/Money-mouth face/animated/money-mouth_face_animated.png',
    emoji: '🤑',
    name: 'money mouth face',
    zhName: '财迷发财',
    keywords: ['money', 'rich', '钱', '财富'],
    category: 'emotion',
  },

  // ─── 祈祷与爱心祝福 (faith) ───
  {
    id: 'folded-hands',
    fluentIcon: 'folded-hands',
    msAssetPath: 'assets/Folded hands/Default/animated/folded_hands_animated_default.png',
    emoji: '🙏',
    name: 'folded hands',
    zhName: '祈祷合十',
    keywords: ['pray', 'folded-hands', '祈祷', '祷告', '合十'],
    category: 'faith',
  },
  {
    id: 'red-heart',
    fluentIcon: 'red-heart',
    msAssetPath: 'assets/Red heart/animated/red_heart_animated.png',
    emoji: '❤️',
    name: 'red heart',
    zhName: '红心跳动',
    keywords: ['heart', 'love', '爱', '爱心'],
    category: 'faith',
  },
  {
    id: 'beating-heart',
    fluentIcon: 'beating-heart',
    msAssetPath: 'assets/Beating heart/animated/beating_heart_animated.png',
    emoji: '💓',
    name: 'beating heart',
    zhName: '砰砰心跳',
    keywords: ['heart', 'beat', 'love', '爱', '爱心'],
    category: 'faith',
  },
  {
    id: 'growing-heart',
    fluentIcon: 'growing-heart',
    msAssetPath: 'assets/Growing heart/animated/growing_heart_animated.png',
    emoji: '💗',
    name: 'growing heart',
    zhName: '层层爱心',
    keywords: ['heart', 'love', '爱', '爱心'],
    category: 'faith',
  },
  {
    id: 'heart-on-fire',
    fluentIcon: 'heart-on-fire',
    msAssetPath: 'assets/Heart on fire/animated/heart_on_fire_animated.png',
    emoji: '❤️‍🔥',
    name: 'heart on fire',
    zhName: '炽热红心',
    keywords: ['heart', 'fire', '爱', '火'],
    category: 'faith',
  },
  {
    id: 'mending-heart',
    fluentIcon: 'mending-heart',
    msAssetPath: 'assets/Mending heart/animated/mending_heart_animated.png',
    emoji: '❤️‍🩹',
    name: 'mending heart',
    zhName: '治愈之心',
    keywords: ['heart', 'heal', '爱', '治愈'],
    category: 'faith',
  },
  {
    id: 'sparkling-heart',
    fluentIcon: 'sparkling-heart',
    msAssetPath: 'assets/Sparkling heart/animated/sparkling_heart_animated.png',
    emoji: '💖',
    name: 'sparkling heart',
    zhName: '闪亮爱心',
    keywords: ['heart', 'sparkle', '爱', '闪亮'],
    category: 'faith',
  },
  {
    id: 'two-hearts',
    fluentIcon: 'two-hearts',
    msAssetPath: 'assets/Two hearts/animated/two_hearts_animated.png',
    emoji: '💕',
    name: 'two hearts',
    zhName: '双心环绕',
    keywords: ['hearts', 'love', '爱'],
    category: 'faith',
  },
  {
    id: 'revolving-hearts',
    fluentIcon: 'revolving-hearts',
    msAssetPath: 'assets/Revolving hearts/animated/revolving_hearts_animated.png',
    emoji: '💞',
    name: 'revolving hearts',
    zhName: '旋转双心',
    keywords: ['hearts', 'love', '爱', '爱心'],
    category: 'faith',
  },
  {
    id: 'broken-heart',
    fluentIcon: 'broken-heart',
    msAssetPath: 'assets/Broken heart/animated/broken_heart_animated.png',
    emoji: '💔',
    name: 'broken heart',
    zhName: '心碎',
    keywords: ['broken-heart', '心碎', '伤心'],
    category: 'faith',
  },
  {
    id: 'dove',
    fluentIcon: 'dove',
    msAssetPath: 'assets/Dove/animated/dove_animated.png',
    emoji: '🕊️',
    name: 'dove',
    zhName: '和平白鸽',
    keywords: ['dove', 'peace', '鸽子'],
    category: 'faith',
  },
  {
    id: 'baby-angel',
    fluentIcon: 'baby-angel',
    msAssetPath: 'assets/Baby angel/Default/animated/baby_angel_animated_default.png',
    emoji: '👼',
    name: 'baby angel',
    zhName: '守护小天使',
    keywords: ['angel', 'bless', '天使', '祈祷'],
    category: 'faith',
  },

  // ─── 手势互动 (gesture) ───
  {
    id: 'thumbs-up',
    fluentIcon: 'thumbs-up',
    msAssetPath: 'assets/Thumbs up/Default/animated/thumbs_up_animated_default.png',
    emoji: '👍',
    name: 'thumbs up',
    zhName: '竖起大拇指',
    keywords: ['thumbs-up', 'like', '赞', '点赞'],
    category: 'gesture',
  },
  {
    id: 'clapping-hands',
    fluentIcon: 'clapping-hands',
    msAssetPath: 'assets/Clapping hands/Default/animated/clapping_hands_animated_default.png',
    emoji: '👏',
    name: 'clapping hands',
    zhName: '热烈鼓掌',
    keywords: ['clap', 'applause', '鼓掌', '赞'],
    category: 'gesture',
  },
  {
    id: 'raising-hands',
    fluentIcon: 'raising-hands',
    msAssetPath: 'assets/Raising hands/Default/animated/raising_hands_animated_default.png',
    emoji: '🙌',
    name: 'raising hands',
    zhName: '欢呼举手',
    keywords: ['raising-hands', 'praise', '举手', '祈祷'],
    category: 'gesture',
  },
  {
    id: 'palms-up-together',
    fluentIcon: 'palms-up-together',
    msAssetPath: 'assets/Palms up together/Default/animated/palms_up_together_animated_default.png',
    emoji: '🤲',
    name: 'palms up together',
    zhName: '双手捧心祈愿',
    keywords: ['pray', 'palms', '祈祷', '祷告'],
    category: 'gesture',
  },
  {
    id: 'handshake',
    fluentIcon: 'handshake',
    msAssetPath: 'assets/Handshake/Default/animated/handshake_animated_default.png',
    emoji: '🤝',
    name: 'handshake',
    zhName: '握手同行',
    keywords: ['handshake', '握手'],
    category: 'gesture',
  },
  {
    id: 'flexed-biceps',
    fluentIcon: 'flexed-biceps',
    msAssetPath: 'assets/Flexed biceps/Default/animated/flexed_biceps_animated_default.png',
    emoji: '💪',
    name: 'flexed biceps',
    zhName: '加油力量',
    keywords: ['muscle', 'strong', '加油', '力量'],
    category: 'gesture',
  },
  {
    id: 'heart-hands',
    fluentIcon: 'heart-hands',
    msAssetPath: 'assets/Heart hands/Default/animated/heart_hands_animated_default.png',
    emoji: '🫶',
    name: 'heart hands',
    zhName: '双手比心',
    keywords: ['heart', 'hands', '爱', '点赞'],
    category: 'gesture',
  },
  {
    id: 'crossed-fingers',
    fluentIcon: 'crossed-fingers',
    msAssetPath: 'assets/Crossed fingers/Default/animated/crossed_fingers_animated_default.png',
    emoji: '🤞',
    name: 'crossed fingers',
    zhName: '许愿祈福',
    keywords: ['luck', 'wish', '祈祷'],
    category: 'gesture',
  },
  {
    id: 'waving-hand',
    fluentIcon: 'waving-hand',
    msAssetPath: 'assets/Waving hand/Default/animated/waving_hand_animated_default.png',
    emoji: '👋',
    name: 'waving hand',
    zhName: '挥手打招呼',
    keywords: ['wave', 'hello', '挥手', '手指'],
    category: 'gesture',
  },
  {
    id: 'backhand-index-pointing-right',
    fluentIcon: 'backhand-index-pointing-right',
    msAssetPath: 'assets/Backhand index pointing right/Default/animated/backhand_index_pointing_right_animated_default.png',
    emoji: '👉',
    name: 'backhand index pointing right',
    zhName: '向右指示',
    keywords: ['point', 'right', '箭头', '右', '手指'],
    category: 'gesture',
  },
  {
    id: 'backhand-index-pointing-left',
    fluentIcon: 'backhand-index-pointing-left',
    msAssetPath: 'assets/Backhand index pointing left/Default/animated/backhand_index_pointing_left_animated_default.png',
    emoji: '👈',
    name: 'backhand index pointing left',
    zhName: '向左指示',
    keywords: ['point', 'left', '箭头', '左', '手指'],
    category: 'gesture',
  },
  {
    id: 'backhand-index-pointing-up',
    fluentIcon: 'backhand-index-pointing-up',
    msAssetPath: 'assets/Backhand index pointing up/Default/animated/backhand_index_pointing_up_animated_default.png',
    emoji: '👆',
    name: 'backhand index pointing up',
    zhName: '向上指示',
    keywords: ['point', 'up', '箭头', '上', '手指'],
    category: 'gesture',
  },
  {
    id: 'backhand-index-pointing-down',
    fluentIcon: 'backhand-index-pointing-down',
    msAssetPath: 'assets/Backhand index pointing down/Default/animated/backhand_index_pointing_down_animated_default.png',
    emoji: '👇',
    name: 'backhand index pointing down',
    zhName: '向下指示',
    keywords: ['point', 'down', '箭头', '下', '手指'],
    category: 'gesture',
  },
  {
    id: 'ear',
    fluentIcon: 'ear',
    msAssetPath: 'assets/Ear/Default/animated/ear_animated_default.png',
    emoji: '👂',
    name: 'ear',
    zhName: '倾听耳朵',
    keywords: ['ear', 'listen', 'hear', '耳朵', '耳', '听'],
    category: 'gesture',
  },

  // ─── 吸睛热点与警示 (alert) ───
  {
    id: 'fire',
    fluentIcon: 'fire',
    msAssetPath: 'assets/Fire/animated/fire_animated.png',
    emoji: '🔥',
    name: 'fire',
    zhName: '爆款火焰',
    keywords: ['fire', 'hot', '火', '爆'],
    category: 'alert',
  },
  {
    id: 'hundred-points',
    fluentIcon: 'hundred-points',
    msAssetPath: 'assets/Hundred points/animated/hundred_points_animated.png',
    emoji: '💯',
    name: 'hundred points',
    zhName: '满分必看',
    keywords: ['hundred', '100', '满分', '百分'],
    category: 'alert',
  },
  {
    id: 'high-voltage',
    fluentIcon: 'high-voltage',
    msAssetPath: 'assets/High voltage/animated/high_voltage_animated.png',
    emoji: '⚡',
    name: 'high voltage',
    zhName: '闪电高能',
    keywords: ['lightning', 'zap', '闪电'],
    category: 'alert',
  },
  {
    id: 'bomb',
    fluentIcon: 'bomb',
    msAssetPath: 'assets/Bomb/animated/bomb_animated.png',
    emoji: '💣',
    name: 'bomb',
    zhName: '重磅引爆',
    keywords: ['bomb', 'boom', '爆', '警报', '警示'],
    category: 'alert',
  },
  {
    id: 'alarm-clock',
    fluentIcon: 'alarm-clock',
    msAssetPath: 'assets/Alarm clock/animated/alarm_clock_animated.png',
    emoji: '⏰',
    name: 'alarm clock',
    zhName: '紧急闹钟提醒',
    keywords: ['alarm', 'clock', '警报', '警示', '警告'],
    category: 'alert',
  },
  {
    id: 'party-popper',
    fluentIcon: 'party-popper',
    msAssetPath: 'assets/Party popper/animated/party_popper_animated.png',
    emoji: '🎉',
    name: 'party popper',
    zhName: '礼花庆祝',
    keywords: ['party', 'confetti', '庆祝'],
    category: 'alert',
  },
  {
    id: 'partying-face',
    fluentIcon: 'partying-face',
    msAssetPath: 'assets/Partying face/animated/partying_face_animated.png',
    emoji: '🥳',
    name: 'partying face',
    zhName: '欢庆派对',
    keywords: ['party', 'celebrate', '庆祝'],
    category: 'alert',
  },
  {
    id: 'glowing-star',
    fluentIcon: 'glowing-star',
    msAssetPath: 'assets/Glowing star/animated/glowing_star_animated.png',
    emoji: '🌟',
    name: 'glowing star',
    zhName: '耀眼金星',
    keywords: ['star', 'glow', 'sparkles', '星星', '闪亮'],
    category: 'alert',
  },
  {
    id: 'star',
    fluentIcon: 'star',
    msAssetPath: 'assets/Star/animated/star_animated.png',
    emoji: '⭐',
    name: 'star',
    zhName: '星标重点',
    keywords: ['star', '星星', '闪亮'],
    category: 'alert',
  },
  {
    id: 'shooting-star',
    fluentIcon: 'shooting-star',
    msAssetPath: 'assets/Shooting star/animated/shooting_star_animated.png',
    emoji: '🌠',
    name: 'shooting star',
    zhName: '流星划过',
    keywords: ['star', 'shooting', '星星', '闪亮'],
    category: 'alert',
  },
  {
    id: 'rocket',
    fluentIcon: 'rocket',
    msAssetPath: 'assets/Rocket/animated/rocket_animated.png',
    emoji: '🚀',
    name: 'rocket',
    zhName: '一飞冲天',
    keywords: ['rocket', 'boost', '火箭', '爆'],
    category: 'alert',
  },
  {
    id: 'eyes',
    fluentIcon: 'eyes',
    msAssetPath: 'assets/Eyes/animated/eyes_animated.png',
    emoji: '👀',
    name: 'eyes',
    zhName: '双目注视',
    keywords: ['eyes', 'look', '眼睛', '看'],
    category: 'alert',
  },
];
