import type { NamingSettings } from './types.js';

const KNOWN_MEDIA_EXT_RE =
  /\.(?:mp4|mov|mkv|webm|avi|flv|wmv|m4v|mpg|mpeg|ts|3gp|mp3|wav|aac|m4a|flac|ogg|wma|srt|vtt|ass|lrc|txt|png|jpe?g|webp|gif|bmp|part)$/i;

function getBasenameWithoutExt(filePath: string): string {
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
    // 2) 分隔符 + 副本/copy/版本号: " - 副本", "_copy", "-v2"
    name = name.replace(/(?:[\s_＿\-–—]+(?:副本|copy\s*\d*)|[_＿\-–—]+\s*v\d{1,2})\s*$/i, '');
    // 3) 独立制作/分类/渠道标签后缀：
    //    - 句末标点(?？!！。…”")后紧跟 _/- + 标签（如 "?_FL自媒体口播"、"”_FL自媒体口播"）
    name = name.replace(/([?？!！。…”"])[_＿\-–—]+[\u4e00-\u9fa5A-Za-z0-9\-]{1,24}\s*$/, '$1');
    //    - 下划线 + 渠道/制作流程标签（如 "_FL自媒体口播"、"_自媒体口播"、"_成片"）
    name = name.replace(
      /^(.+?)[_＿]+(?:[A-Za-z]{1,8}[\u4e00-\u9fa5]{1,16}[\u4e00-\u9fa5A-Za-z0-9\-]*|(?:[A-Za-z0-9]{1,8}[-_])?(?:自媒体|口播|混剪|成片|定稿|初稿|修改版|字幕版|无字幕|纯享版|横屏|竖屏|原片|切片|解说|配音)[\u4e00-\u9fa5A-Za-z0-9\-]*)\s*$/,
      '$1'
    );
    //    - 英文标题正文 + 下划线 + 简短中文/混合后缀标签（如 "...the Father_FL自媒体口播"）
    name = name.replace(
      /^(.+?)[_＿]+([A-Za-z0-9\-]*[\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9\-]{0,20})\s*$/,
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
    // a) 日期+作者/频道代号+序号前缀 / 纯日期前缀: "261125_YTB041_Title", "261028-齐心-8-Title", "20261115_03_Title", "2026-11-15_Title", "2026_Title"
    name = name.replace(
      /^(?:\d{6,8}\s*[-_＿\.]+\s*(?:[\u4e00-\u9fa5A-Za-z]{1,12}(?:[-_]?\d{1,5})?\s*[-_＿\.]+\s*)?(?:\d{1,4}\s*[-_＿\.\s]+)?|(?:20\d{2}|19\d{2})(?:[-_./]\d{1,2}){1,2}\s*[-_＿.\s]+|(?:20\d{2}|19\d{2})\s*[-_＿\.]+\s*)(?=\S)/,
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
export function hasRawFilenameArtifacts(text: string): boolean {
  if (!text) return false;
  const trimmed = text.replace(/[\uFEFF\u200B-\u200D\u2060]/g, '').trim();
  if (!trimmed) return false;
  if (KNOWN_MEDIA_EXT_RE.test(trimmed)) return true;
  if (stripLeadingSequencePrefix(trimmed) !== trimmed) return true;
  if (stripTrailingDuplicateSuffix(trimmed) !== trimmed) return true;
  // Windows 文件名中用下划线+空格代替句中问号/冒号（如 "Is God Male or Female_ The Bible..."）
  if (/[A-Za-z0-9”"'\u4e00-\u9fa5][_＿]\s+[A-Za-z0-9“"'\u4e00-\u9fa5]/.test(trimmed)) return true;
  return false;
}

/**
 * 从文件路径或文件名中智能提取视频标题：
 * 1. 自动循环剔除末尾的重复下载 / 副本序号：如 " (1)", "[2]", "（3）", "_1", "-2", " - 2", " - 副本", "(副本)", 末尾 "_"
 * 2. 自动循环剔除带有明确标识的序号/日期前缀：如 "01. ", "01_", "1、", "01 - ", "06-", "第01讲 ", "EP01 ", "005_2026_", "261028-齐心-8-"
 * 3. 智能保护自然语言核心数字：如 "3 Truths About Tithing...", "7 Habits...", "10 Ways...", "3-Step Guide", "5个核心要点", "COVID-19", "John 3-16"
 * 4. 清理首尾冗余空白与符号
 */
export function cleanTitleFromFilename(rawPathOrName: string): string {
  if (!rawPathOrName) return '';
  let name = getBasenameWithoutExt(rawPathOrName);
  if (!name) return '';

  // 1. 循环剔除末尾由浏览器/系统/下载产生的副本、数字序号与多余下划线
  name = stripTrailingDuplicateSuffix(name);

  // 2. 循环剔除前缀序号与日期/作者批次前缀
  name = stripLeadingSequencePrefix(name);

  // 3. 剥离前缀后再次清理可能暴露的尾部序号（极端双层命名容错）
  name = stripTrailingDuplicateSuffix(name);

  // 4. 将孤立的下划线转换为空格（如果是整个文件名由下划线连接如 snake_case）
  if (name.includes('_') && !name.includes(' ')) {
    name = name.replace(/_+/g, ' ');
  }

  // 5. 清理首尾空格与多余符号
  name = name.replace(/^[\s\-_.:]+|[\s\-_.:]+$/g, '').trim();

  // 6. 智能疑问语气识别与标点补全（让导入时、标题名称、视频预览时均能看到标准标点）
  name = ensureQuestionPunctuation(name);

  return name || getBasenameWithoutExt(rawPathOrName);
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
}

export type ExportNameSource = 'title' | 'longVideo' | 'exportName' | 'index' | 'date';

export interface ExportNamingOptions {
  /**
   * 导出文件名主体来源：
   * - 'title'：任务标题文案（完整不截断，清理问号/换行/非法字符；无标题回退主视频清洗名）
   * - 'longVideo'：原主视频文件名（去扩展名；无主视频回退标题）
   * - 'exportName'：表格「导出命名」列（手填优先，留空回退工程规则/标题）
   * - 'index'：纯序号（如 001、002）
   * - 'date'：当天日期 + 序号（如 20261202-01）
   * 未指定时保持旧版默认兼容行为。
   */
  nameSource?: ExportNameSource;
  /** 可选自定义前缀（默认空；不以 _ / - / 空格结尾时自动用 _ 连接） */
  customPrefix?: string;
  /** 是否在末尾附加布局标签（如 _split3 / _duet，默认 false） */
  includeLayoutTag?: boolean;
  /** 是否添加序号前缀 */
  includeIndex?: boolean;
  /** 序号格式 */
  indexFormat?: IndexFormat;
}

/**
 * 清理 Windows / 文件系统非法字符 (方案 A: 优雅去除问号与冒号引号，保留纯净英文排版)
 */
export function sanitizeFilename(name: string): string {
  if (!name) return 'output';

  let clean = name.replace(/\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]/gi, '');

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

  // 5. 移除多余下划线与空格
  clean = clean.replace(/_+/g, '_').replace(/-\s*-+/g, '-').replace(/\s+/g, ' ').trim();

  // 6. 移除首尾的点、空格、下划线、短横线
  clean = clean.replace(/^[.\s_\-]+|[.\s_\-]+$/g, '');

  // 7. 长度截断为 120
  if (clean.length > 120) {
    clean = clean.slice(0, 120).trim();
  }
  return clean || 'output';
}

/** 替换模板变量生成导出文件名（不含扩展名） */
export function resolveExportName(pattern: string, ctx: NamingContext): string {
  const p = pattern || '{index}_{title}';
  const longBasename = ctx.longVideoPath
    ? getBasenameWithoutExt(ctx.longVideoPath)
    : '';

  const indexStr = String(ctx.index).padStart(3, '0');
  const safeTitle = ctx.title ? ctx.title.slice(0, 50).trim() : '';

  let res = p
    .replace(/\{index\}/gi, indexStr)
    .replace(/\{id\}/gi, ctx.id)
    .replace(/\{title\}/gi, safeTitle)
    .replace(/\{longVideo\}/gi, longBasename)
    .replace(/\{template\}/gi, ctx.presetName)
    .replace(/\{preset\}/gi, ctx.presetName);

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

function addDays(ymd: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  const base = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : new Date();
  if (!m) base.setUTCHours(0, 0, 0, 0);
  base.setUTCDate(base.getUTCDate() + days);
  const y = base.getUTCFullYear();
  const mo = String(base.getUTCMonth() + 1).padStart(2, '0');
  const d = String(base.getUTCDate()).padStart(2, '0');
  return `${y}${mo}${d}`;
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
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${mo}${d}`;
}

function resolveCleanTitleCore(ctx: NamingContext, manual: string): string {
  const rawTitle = (ctx.title || '').replace(/[\r\n]+/g, ' ').trim();
  if (rawTitle) {
    const cleaned = hasRawFilenameArtifacts(rawTitle)
      ? cleanTitleFromFilename(rawTitle) || rawTitle
      : rawTitle;
    const safe = sanitizeFilename(cleaned);
    if (safe && safe !== 'output') return safe;
  }
  const fromVideo = ctx.longVideoPath ? cleanTitleFromFilename(ctx.longVideoPath) : '';
  if (fromVideo) {
    const safe = sanitizeFilename(fromVideo);
    if (safe && safe !== 'output') return safe;
  }
  if (manual && manual.trim()) {
    const safe = sanitizeFilename(manual.trim());
    if (safe && safe !== 'output') return safe;
  }
  return `视频_${ctx.index}`;
}

/**
 * 按命名规则得到导出名（不含扩展名）。
 * - 当 options.nameSource 未指定时保持兼容行为：手填 exportName 优先，否则按 project.naming / pattern。
 * - 当 options.nameSource 指定时按用户选择的来源（标题 / 原视频名 / 表格导出名 / 纯序号 / 日期）生成。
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

  if (source === 'title') {
    baseName = resolveCleanTitleCore(ctx, manual);
  } else if (source === 'longVideo') {
    const rawVideoBase = ctx.longVideoPath ? getBasenameWithoutExt(ctx.longVideoPath) : '';
    const safeVideo = rawVideoBase ? sanitizeFilename(rawVideoBase) : '';
    baseName = safeVideo && safeVideo !== 'output' ? safeVideo : resolveCleanTitleCore(ctx, manual);
  } else if (source === 'index') {
    const padWidth =
      options?.indexFormat === 'pad2'
        ? 2
        : options?.indexFormat === 'num' || options?.indexFormat === 'dot'
        ? 1
        : Math.max(1, naming?.pad || 3);
    baseName = String(ctx.index).padStart(padWidth, '0');
  } else if (source === 'date') {
    const today = formatLocalTodayYmd();
    const seqPad = options?.indexFormat === 'pad3' ? 3 : 2;
    baseName = `${today}-${String(ctx.index).padStart(seqPad, '0')}`;
  } else {
    // source === 'exportName' 或未指定（兼容旧版）
    if (manual && manual.trim()) {
      baseName = sanitizeFilename(manual.trim());
    } else {
      const n = { ...DEFAULT_NAMING, ...(naming || {}) };
      if (n.mode === 'index') {
        const num = String(ctx.index).padStart(Math.max(1, n.pad), '0');
        baseName = sanitizeFilename(`${n.prefix}${num}${n.suffix}`);
      } else if (n.mode === 'date') {
        const perDay = Math.max(1, Math.min(6, n.perDay || 1));
        const i = Math.max(0, ctx.index - 1);
        const day = addDays(n.startDate, Math.floor(i / perDay));
        const seq = (i % perDay) + 1;
        baseName = sanitizeFilename(`${n.prefix}${day}-${seq}${n.suffix}`);
      } else {
        const resolvedPattern = resolveExportName(pattern, ctx);
        baseName =
          source === 'exportName' && (!resolvedPattern || resolvedPattern === 'output')
            ? resolveCleanTitleCore(ctx, '')
            : resolvedPattern;
      }
    }
  }

  // 可选自定义前缀（如 "琳琅" -> "琳琅_xxx"；若已自带 _ / - / 空格分隔符则保留）
  const rawCustomPrefix = (options?.customPrefix || '').trim();
  if (rawCustomPrefix) {
    const hasTrailingSep = /[_\-\s]$/.test(rawCustomPrefix);
    const cleanPre = sanitizeFilename(rawCustomPrefix);
    if (cleanPre && cleanPre !== 'output') {
      const sep = hasTrailingSep ? rawCustomPrefix.slice(-1) : '_';
      baseName = sanitizeFilename(`${cleanPre}${sep}${baseName}`);
    }
  }

  // 可选末尾布局标签（如 _split3 / _duet）
  if (options?.includeLayoutTag && ctx.layout) {
    const cleanTag = sanitizeFilename(ctx.layout);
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
    baseName = applyIndexPrefix(baseName, ctx.index, options.indexFormat);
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
