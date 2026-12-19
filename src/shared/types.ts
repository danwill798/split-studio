export type Pct = number; // 0–100

/**
 * 导出视频画质档位（全系锁死 1080×1920 真高清分辨率，保证文字卡片与号码锐利不发虚）：
 * - 'ultra': 💎 原画超清（CQ 17 + 峰值 22Mbps + Lanczos 高阶锐化采样 + 256k 音频，适合起号精品贴/欧美大号）
 * - 'high' (默认): ✨ 高清标准（CQ 21 + 峰值 14Mbps + Bicubic 采样 + 192k 音频，画质与体积最佳平衡）
 * - 'fast': 🚀 轻量极速（1080P + CQ 25 + 峰值 5.5Mbps + 快速预设 + 128k 音频，体积缩小约一半、导出提速，适合矩阵跑量）
 */
export type VideoQualityPreset = 'ultra' | 'high' | 'fast';

export type ShortTransitionType = 'fade' | 'smooth' | 'flash' | 'fadeblack' | 'none';

/**
 * 副视频多片段拼接延续片段项：
 * 排在 shortLoop（第 1 段）之后按顺序接力播放。
 */
export interface ShortExtraClip {
  id: string;
  path: string;
  trimStart?: number | null;
  trimEnd?: number | null;
  playDuration?: number | null; // 本段持续播放/循环秒数 (默认 = 单次截取时长)
}

/**
 * 副视频多片段播放模式：
 * - 'last-loop' (默认): 顺序接力 · 末段持续到底（前面各段按截取时长播完后，最后一个片段持续循环铺满剩余时长）
 * - 'all-loop': 多段拼接 · 整组大循环（将所有片段拼接为一个组合周期，整体反复循环直到主视频结束）
 */
export type ShortMultiMode = 'last-loop' | 'all-loop';

export type SubVideoEnhanceMode = 'none' | 'auto' | 'soft' | 'vivid' | 'custom';

export interface VideoEnhanceOptions {
  mode: SubVideoEnhanceMode;
  gamma?: number; // 默认 1.0 (auto: 1.16, soft: 1.25, vivid: 1.10)
  contrast?: number; // 默认 1.0 (auto: 1.06, soft: 1.05, vivid: 1.10)
  saturation?: number; // 默认 1.0 (auto: 1.14, soft: 1.10, vivid: 1.25)
  brightness?: number; // 默认 0 (-50 ~ +50)
}

export interface Framing {
  focusX: Pct | null; // 0 = 最左, 100 = 最右, null = 跟随默认
  focusY: Pct | null; // 0 = 最上, 100 = 最下, null = 跟随默认
  zoom: number | null; // >= 1.0, null = 跟随默认
}

export interface Row {
  id: string; // 唯一ID (nanoid)
  exportName: string; // 留空则按命名模板自动生成
  longVideo: string; // 绝对路径
  longVideoStart?: number | null; // 主视频截取起始秒 (默认 0/null)
  longVideoEnd?: number | null; // 主视频截取结束秒 (null = 播放到结尾)
  longPlayDuration?: number | null; // 主视频第 1 段持续播放/循环秒数（多片段拼接模式下留空 = 播完整段）
  longExtraClips?: ShortExtraClip[] | null; // 主视频多片段拼接延续列表（排在第 1 段 longVideo 之后接力播放）
  longMultiMode?: ShortMultiMode | null; // 主视频多片段循环模式：'all-loop' (默认整组大循环) | 'last-loop' (末段循环到底)
  longTransitionType?: ShortTransitionType | null; // 主视频多段交界过渡：'none' (默认直接硬切) | 'fade' (柔和叠化)
  longTransitionDuration?: number | null; // 主视频多段交界过渡时长 (秒，默认 0.3s)
  longPosition: 'top' | 'bottom' | null;
  longFraming: Framing;
  longVolume: number | null; // 0–2, 1 = 100%, null = 默认
  longSpeed?: number | null; // 主视频播放倍速 (0.5 ~ 2.0, 默认 1.0，仅作用于主视频，绝不影响反应副视频)
  longAutoCapThreeMin?: boolean | null; // 单行覆盖「自动调速不超过3分钟」(null 跟随项目默认，默认 false 关闭)
  longEnhance?: VideoEnhanceOptions | null; // 主视频画质与色彩增强（智能通透/柔和提亮/鲜艳/自定义）
  enableIntroOutro?: boolean | null; // 是否开启前置开场/后置收尾衔接模式（开启时：前置播放期间主视频暂停在首帧，后置播放期间主视频定格在尾帧，总时长 = 前置 + 主视频 + 后置）
  enableIntro?: boolean | null; // 独立开关：是否启用前置开场 (null/true = 启用，false = 隐藏跳过)
  enableOutro?: boolean | null; // 独立开关：是否启用后置收尾 (null/true = 启用，false = 隐藏跳过)
  shortIntro: string; // 绝对路径，空字符串表示无前置开场
  shortIntroStart?: number | null; // 前置截取起始秒 (默认 0/null)
  shortIntroEnd?: number | null; // 前置截取结束秒 (null = 播放到片头结尾)
  shortOutro?: string; // 绝对路径，空字符串表示无后置收尾
  shortOutroStart?: number | null; // 后置截取起始秒 (默认 0/null)
  shortOutroEnd?: number | null; // 后置截取结束秒 (null = 播放到后置结尾)
  shortIntroOutroVolume?: number | null; // 前置/后置开场收尾独立音量 (默认 1.0 = 100%，不受正文循环静音影响)
  shortTransitionType?: ShortTransitionType | null; // 前置/正片/后置衔接处的融合过渡效果 ('fade'=柔和叠化融合, 'smooth'=丝滑缓动, 'flash'=柔光闪白, 'fadeblack'=暗场过渡, 'none'=防黑帧硬切)
  shortTransitionDuration?: number | null; // 衔接过渡时长 (秒，默认 0.35s)
  shortLoop: string; // 绝对路径，循环视频 (在 split2 下为副视频；在 split3 下为下方左副视频)
  shortLoopMode?: 'forward' | 'pingpong' | null; // 循环播放模式：'forward'=常规正向循环, 'pingpong'=往返乒乓循环(正放+倒放 0跳帧), null/缺省=跟随全局默认
  shortLoopStart?: number | null; // 循环截取起始秒 (如 2)
  shortLoopEnd?: number | null; // 循环截取结束秒 (如 6)
  shortLoopPlayDuration?: number | null; // 片段 1 持续播放/循环秒数 (多片段模式下，指定在播放满多少秒后才切入延续片段)
  shortExtraClips?: ShortExtraClip[] | null; // 2号副视频多片段拼接延续列表（排在第1段 shortLoop 之后接力播放）
  shortMultiMode?: ShortMultiMode | null; // 多片段接力模式：'last-loop' (默认末段循环到底) | 'all-loop' (整组大循环)
  shortFraming: Framing;
  shortVolume: number | null;
  shortEnhance?: VideoEnhanceOptions | null; // 副视频画质与色彩增强（智能通透/柔和提亮/鲜艳/自定义）

  // 三分屏 (split3) / 多格分屏 第 2 路副视频
  shortLoopRight?: string; // 绝对路径 (在 split3 下为下方右副视频，在 grid 下为副视频2)
  shortLoopRightStart?: number | null;
  shortLoopRightEnd?: number | null;
  shortRightFraming?: Framing;
  shortRightVolume?: number | null;

  // 自由切割多格分屏 (grid) 第 3、第 4、第 5 路副视频
  shortLoop3?: string; // 绝对路径 (副视频3)
  shortLoop3Start?: number | null;
  shortLoop3End?: number | null;
  short3Framing?: Framing;
  short3Volume?: number | null;

  shortLoop4?: string; // 绝对路径 (副视频4)
  shortLoop4Start?: number | null;
  shortLoop4End?: number | null;
  short4Framing?: Framing;
  short4Volume?: number | null;

  shortLoop5?: string; // 绝对路径 (副视频5 / 6格第6路)
  shortLoop5Start?: number | null;
  shortLoop5End?: number | null;
  short5Framing?: Framing;
  short5Volume?: number | null;

  // 扩展自定义多格分屏第 6~9 路副视频（最高支持 1主+9副 共 10 路）
  shortLoop6?: string; // 绝对路径 (副视频6 / 7格第7路)
  shortLoop6Start?: number | null;
  shortLoop6End?: number | null;
  short6Framing?: Framing;
  short6Volume?: number | null;

  shortLoop7?: string; // 绝对路径 (副视频7 / 8格第8路)
  shortLoop7Start?: number | null;
  shortLoop7End?: number | null;
  short7Framing?: Framing;
  short7Volume?: number | null;

  shortLoop8?: string; // 绝对路径 (副视频8 / 9格第9路)
  shortLoop8Start?: number | null;
  shortLoop8End?: number | null;
  short8Framing?: Framing;
  short8Volume?: number | null;

  shortLoop9?: string; // 绝对路径 (副视频9 / 10格第10路)
  shortLoop9Start?: number | null;
  shortLoop9End?: number | null;
  short9Framing?: Framing;
  short9Volume?: number | null;

  // 单行独立排版覆盖（null/缺省 = 跟随当前标签页统一排版）
  layout?: TabLayout | null;
  gridLayout?: GridNode | null;
  /** 记录本行套用的多格预设 ID（便于左侧任务栏精准按预设分组筛选，仍兼容按树结构匹配） */
  gridPresetId?: string | null;
  /** 多格 (grid) 视窗：多格只占画布中的一段纵向区域（如由 9:16 对播加切割线转换而来），其余区域显示背景；null = 铺满全画布 */
  gridWindowY?: number | null;
  gridWindowH?: number | null;
  canvasRatio?: CanvasRatio | null;
  canvasWidth?: number | null;
  canvasHeight?: number | null;

  // 左右对播并排 (duet) 专属配置
  duetBgSource?: 'main' | 'sub' | 'color' | 'right' | 'left' | null; // 背景来源 (默认 'main' 跟随主视频模糊，可设为 'sub' 跟随副视频或 'color' 纯色背景，兼容 'left'/'right')
  duetBgColor?: string | null; // 纯色背景颜色 (当 duetBgSource === 'color' 时生效，默认 '#000000')
  duetWindowY?: number | null; // 中间视窗起始 Y (默认 360)
  duetWindowH?: number | null; // 中间视窗高度 (默认 1080)
  duetSplitX?: number | null; // 左右分界线位置比例 (0.2~0.8，默认 0.5 均分)
  duetSwapVideos?: boolean | null; // 是否左右互换主副视频 (false=主视频居左+副视频居右，true=副视频居左+主视频居右)

  // 悬浮小窗合拍 (pip) 专属配置
  pipX?: number | null; // 小窗左上角 X (默认 604，右下角)
  pipY?: number | null; // 小窗左上角 Y (默认 1080，右下角)
  pipW?: number | null; // 小窗宽度 (默认 440)
  pipH?: number | null; // 小窗高度 (默认 780)
  pipBorderWidth?: number | null; // 小窗相框描边粗细 (0~24px，默认 0 = 无边框)
  pipBorderColor?: string | null; // 小窗相框颜色 (默认 '#ffffff')
  pipSwapVideos?: boolean | null; // 是否互换主副视频 (false=长视频全屏+短视频小窗，true=短视频全屏+长视频小窗)
  pipHookEnabled?: boolean | null; // 是否启用全屏开场 Hook (开场前 N 秒小窗视频全屏铺满，随后转入右上角小窗)
  pipHookDuration?: number | null; // 全屏开场时长 (秒，默认 3.0)
  pipHookTransition?: 'smooth' | 'cut' | null; // 开场转入小窗过渡方式 ('smooth'=丝滑缩放入位, 'cut'=瞬间卡点瞬切)
  pipHookTransDuration?: number | null; // 过渡动画时长 (秒，默认 0.4，仅在 smooth 下生效)
  pipHookMuteBase?: boolean | null; // 全屏开场期间是否自动静音主视频底片 (默认 true，防止两路人声重叠嘈杂)

  // 全屏吸睛开场 (时序解耦：0s~N秒全屏铺满播放，随后切入目标小窗或上下分屏；两阶段取景坐标完全独立)
  fullscreenHookEnabled?: boolean | null; // 是否启用全屏吸睛开场 (支持 画中画 pip 与 上下分屏 split2)
  fullscreenHookDuration?: number | null; // 全屏开场时长 (秒，默认 3.0)
  fullscreenHookTransition?: 'smooth' | 'cut' | null; // 转入目标窗口过渡方式 ('smooth'=丝滑缩放/渐变, 'cut'=瞬切卡点)
  fullscreenHookTransDuration?: number | null; // 过渡动画时长 (秒，默认 0.4)
  fullscreenHookMuteBase?: boolean | null; // 全屏开场期间是否静音底片主视频 (默认 true)
  // ↑ pipHook* / fullscreenHook* 已废弃（由下方「时序分段」取代），仅为兼容旧工程保留字段

  // 时序分段 (开场 → 正文 → 收尾)：每段独立 素材槽位 / 显示位置 / 取景 / 转场
  introStage?: 'slot' | 'fullscreen' | null; // 前置开场显示位置：原位(跟随小窗/分屏) 或 全屏，null = 跟随默认
  outroStage?: 'slot' | 'fullscreen' | null; // 后置收尾显示位置
  introFraming?: Framing; // 开场全屏独立取景（关闭同步时生效）
  outroFraming?: Framing; // 收尾全屏独立取景（关闭同步时生效）
  stageFramingSync?: boolean | null; // 全屏段取景是否与正文窗口取景同步 (默认 true)
  stageTransition?: 'zoom' | 'fade' | 'cut' | null; // 全屏段 ↔ 正文槽位转场：缩入 / 渐变 / 瞬切
  stageTransDuration?: number | null; // 转场时长秒 (默认 0.5)
  bgm: string; // 绝对路径，空字符串表示无
  bgmVolume: number | null;
  presetId: string | null; // null = 项目默认预设
  texts: Record<string, string>; // 槽位文字映射，例如 { title: '...', invite: '...' }
  duration: number | null; // 秒数，null = 跟随长视频时长
  splitY?: number | null; // 本行分界线（上部分占比 0.2–0.8），null/缺省 = 跟随默认
  splitFeather?: number | null; // 本行中缝羽化过渡高度（像素 0~240，0=硬切），null/缺省 = 跟随默认
  /** 任务硬锁定：为 true 时锁死本行，画布拖拽、批量混排、图层批量、同类应用等全部跳过，除非手动解锁 */
  locked?: boolean;
  customLayers?: Layer[]; // 任务专属独立覆层（若定义则优先于预设）
  /** 任务级动态高亮字幕覆盖（null/缺省 = 跟随工程默认） */
  dynamicSubtitles?: DynamicSubtitleConfig | null;
  aiFraming?: {
    long?: 'ok' | 'noface' | 'outofbounds';
    short?: 'ok' | 'noface' | 'outofbounds';
  };
}

export type DynamicSubtitleStyle = 'yellow' | 'pill' | 'serif';

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

export interface DynamicSubtitleConfig {
  enabled: boolean;
  style: DynamicSubtitleStyle;
  /** 垂直位置（占画布高度百分比 10~90，默认 36，避免挡住底部邀约卡） */
  posYPercent?: number;
  /** 基准字号（像素，默认 48） */
  fontSize?: number;
  /** 每行最大词数（默认 4） */
  maxWordsPerLine?: number;
}

export interface ProjectDefaults {
  presetId: string;
  canvasRatio?: CanvasRatio;
  longPosition: 'top' | 'bottom';
  splitY: number; // 上部分占画面比例，默认 0.5
  splitFeather?: number; // 中缝羽化过渡高度（像素 0~240，默认 0 为硬切）
  longFraming: Required<{ [K in keyof Framing]: number }>;
  shortFraming: Required<{ [K in keyof Framing]: number }>;
  longVolume: number;
  longSpeed?: number | null; // 全局默认主视频倍速 (默认 1.0，仅作用于主视频)
  longAutoCapThreeMin?: boolean; // 全局默认「自动调速/不超过3分钟」开关（默认 false 关闭）
  dynamicSubtitles?: DynamicSubtitleConfig | null; // 全局默认动态高亮英文字幕配置（默认关闭）
  shortVolume: number;
  shortIntroOutroVolume?: number; // 默认前置开场独立原声音量 (默认 1.0 = 100%)
  shortLoopMode?: 'forward' | 'pingpong'; // 全局默认副视频循环模式 (默认 'forward')
  bgmVolume: number;
  exportNamePattern: string; // 默认 '{index}_{title}'
  longEnhance?: VideoEnhanceOptions; // 全局默认主视频画质增强配置
  shortEnhance?: VideoEnhanceOptions; // 全局默认副视频画质增强配置
  shortIntroStart?: number | null;
  shortIntroEnd?: number | null;
  shortLoopStart?: number | null;
  shortLoopEnd?: number | null;
  shortTransitionType?: ShortTransitionType | null;
  shortTransitionDuration?: number | null;
  enableIntro?: boolean | null;
  enableOutro?: boolean | null;
  pipHookEnabled?: boolean | null;
  pipHookDuration?: number | null;
  pipHookTransition?: 'smooth' | 'cut' | null;
  pipHookTransDuration?: number | null;
  pipHookMuteBase?: boolean | null;
  fullscreenHookEnabled?: boolean | null;
  fullscreenHookDuration?: number | null;
  fullscreenHookTransition?: 'smooth' | 'cut' | null;
  fullscreenHookTransDuration?: number | null;
  fullscreenHookMuteBase?: boolean | null;
  introStage?: 'slot' | 'fullscreen' | null;
  outroStage?: 'slot' | 'fullscreen' | null;
  stageFramingSync?: boolean | null;
  stageTransition?: 'zoom' | 'fade' | 'cut' | null;
  stageTransDuration?: number | null;
}

/**
 * 导出命名规则（参考 VideoKit「导出命名规则」）
 * - pattern：按 exportNamePattern 模板（{index} {title} {longVideo} {preset} {id}）
 * - index：前缀 + 序号 + 后缀
 * - date：前缀 + YYYYMMDD-序号 + 后缀，每天 perDay 条，从 startDate 开始
 * 手填的 exportName 永远优先；重名自动加 _2、_3…
 */
export interface NamingSettings {
  mode: 'pattern' | 'index' | 'date';
  prefix: string;
  suffix: string;
  startDate: string; // YYYY-MM-DD
  perDay: number; // 1–6
  pad: number; // 序号位数
}

export type TabLayout = 'single' | 'split2' | 'split3' | 'duet' | 'pip' | 'grid';

/** 画布画幅比例：9:16 (竖屏 1080×1920) | 1:1 (正方形 1080×1080 · 左右对播推荐) | 4:5 (信息流 1080×1350) | 16:9 (横屏 1920×1080) */
export type CanvasRatio = '9:16' | '1:1' | '4:5' | '16:9';

/** 自由切割多格布局 (BSP 二叉空间分割树，最高支持 1主+9副 共 10 路独立视频轨道) */
export type GridSlotRole =
  | 'long'
  | 'short1'
  | 'short2'
  | 'short3'
  | 'short4'
  | 'short5'
  | 'short6'
  | 'short7'
  | 'short8'
  | 'short9';

export interface GridLeafNode {
  id: string;
  type: 'leaf';
  role: GridSlotRole;
}

export interface GridSplitNode {
  id: string;
  type: 'split';
  /** 'h' = 横切一刀 (上下分割), 'v' = 竖切一刀 (左右分割) */
  dir: 'h' | 'v';
  /** 切割位置比例 (0.15 ~ 0.85, 默认 0.5) */
  ratio: number;
  first: GridNode;
  second: GridNode;
}

export type GridNode = GridLeafNode | GridSplitNode;

export interface GridPreset {
  id: string;
  name: string;
  description?: string;
  tree: GridNode;
  isBuiltin?: boolean;
  /** 绑定的画布比例（null/undefined = 不限画幅，套用或混排时不强制改动画幅） */
  canvasRatio?: CanvasRatio | null;
  /** 是否绑定视窗留白配置（true = 开启视窗并还原下方参数；false = 强制铺满全画布；undefined = 旧预设不改视窗） */
  windowEnabled?: boolean;
  /** 绑定的视窗顶部 Y 坐标（px） */
  windowY?: number | null;
  /** 绑定的视窗高度（px） */
  windowH?: number | null;
  /** 绑定的视窗背景来源（'main' 主视频毛玻璃 | 'color' 纯色背景） */
  bgSource?: 'main' | 'color' | null;
  /** 绑定的视窗纯色背景（Hex） */
  bgColor?: string | null;
}

export interface ResolvedGridCell {
  leafId: string;
  role: GridSlotRole;
  slot: Required<SlotSpec>;
}

export interface ResolvedSplitLine {
  splitId: string;
  dir: 'h' | 'v';
  ratio: number;
  /** 该切割线所属父区域的矩形范围 (1080×1920 坐标系) */
  bounds: Required<SlotSpec>;
  /** 切割线在画布上的几何坐标 */
  lineX: number;
  lineY: number;
  lineW: number;
  lineH: number;
}

export interface TabMountedFolder {
  folderPath: string;
  folderName: string;
  files: string[];
  /** 'folder' = 挂载了整个文件夹（刷新时可重扫目录）；'files' = 仅选定/拖入了该目录下的指定文件（严禁自动扫描同目录其他文件） */
  sourceType?: 'folder' | 'files';
}

export interface PhoneGroupPreset {
  id: string;
  name: string;
  /** 1 个或多个手机号（一行一个，支持单号/双号邀约卡） */
  phones: string;
  /** 可选配套引导文案（留空则仅替换号码，保留原卡片文案） */
  inviteText?: string;
  /** 列表显示/轮配排序序号（越小越靠前） */
  sortOrder?: number;
  updatedAt?: string;
}

export type MediaGender = 'male' | 'female' | 'unknown';

export interface MediaGenderEntry {
  gender: MediaGender;
  confidence: number;
  source: 'ai' | 'manual';
  mtimeMs?: number;
  size?: number;
  updatedAt: string;
}

export interface TabRandomAssignConfig {
  subPoolMode?: 'unified' | 'perSlot';
  fillMode?: 'overwrite' | 'fillEmptyOnly';
  clearUnusedSlots?: boolean;
  /** 仅限恰好 2 个副视频（三分屏 / 1:1左2右1 等）同性别配对（两男或两女）；4分屏及以上可自由男女混搭 */
  sameGenderPairing?: boolean;
  batchTrimMode?: 'none' | 'skip2' | 'first5' | 'custom';
  batchTrimStart?: number;
  batchTrimEnd?: number | null;
  enableSubVideo?: boolean;
  /** 是否让 1号主视频 (longVideo) 也参与混排/随机填充 */
  includeMainVideo?: boolean;
  /** 1号主视频混排来源模式：shared=与副视频共用统一素材池；shuffle_existing=将表格现有主视频跨行洗牌；dedicated=使用独立1号主视频素材池 */
  mainVideoMode?: 'shared' | 'shuffle_existing' | 'dedicated';
  /** 独立挂载的 1号主视频文件夹列表 */
  mainMountedFolders?: TabMountedFolder[];
  /** 独立挂载的 1号主视频文件列表 */
  mainVideoFiles?: string[];
  /** 1号主视频比例控制维度：file=按单个主视频设%；folder=按已挂载文件夹设% */
  mainVideoRatioMode?: 'file' | 'folder';
  /** 1号主视频百分比配比表（key=文件路径或文件夹路径，value=0~100；未设置的项自动均分剩余比例） */
  mainVideoRatios?: Record<string, number>;
  enableLayout?: boolean;
  selectedLayoutIds?: string[];
  layoutAlgoMode?: 'cycle' | 'shuffle' | 'random' | 'chunk';
  layoutChunkSize?: number;
  /** 画布比例混排：勾选参与混排的画幅比例列表（空数组 = 保持各行原比例不变） */
  selectedRatios?: CanvasRatio[];
  /** 混排时是否优先跟随各布局预设自身绑定的画布比例与视窗配置（默认 true） */
  followLayoutRatio?: boolean;
  /** 左右对播 (duet) 布局行是否自动优先使用 1:1 方形画幅 */
  autoSquareForDuet?: boolean;
  /** 混排时是否随机互换主/副视频画面位置 (上下/左右/大小窗互换) */
  randomSwapMainSub?: boolean;
  enablePreset?: boolean;
  selectedPresetIds?: string[];
  presetAlgoMode?: 'cycle' | 'shuffle' | 'random' | 'chunk';
  presetChunkSize?: number;
  /** 覆层预设轮配时是否按每行布局/画幅自动分桶匹配专属预设（默认 true，防止混排错位） */
  matchPresetByLayout?: boolean;
  /** 模块 4：号码组批量配发与多号轮配 */
  enablePhone?: boolean;
  phoneSourceMode?: 'groups' | 'inline';
  selectedPhoneGroupIds?: string[];
  phoneInlineText?: string;
  phoneAlgoMode?: 'cycle' | 'shuffle' | 'random' | 'chunk';
  phoneChunkSize?: number;
  phoneApplyInviteText?: boolean;
  mountedFolders?: TabMountedFolder[];
  subVideoFiles?: string[];
  slotFolders?: Record<string, TabMountedFolder[]>;
  slotFiles?: Record<string, string[]>;
}

export interface Tab {
  id: string;
  name: string;
  layout?: TabLayout; // 'split2' | 'split3' | 'duet' | 'pip' | 'grid' (自由切割多格)
  gridLayout?: GridNode | null; // 当前标签页统一的自由切割网格树
  canvasRatio?: CanvasRatio; // 统一画布比例 ('9:16' | '1:1' | '4:5' | '16:9')
  width?: number; // 统一基准宽度 (默认 1080)
  height?: number; // 统一基准高度 (默认 1920, 1:1 时为 1080)
  rows: Row[];
  /** 列显示设置（列 key → 是否显示），按标签页记忆；缺省 = 用默认列集 */
  columnVisibility?: Record<string, boolean>;
  /** 各媒体列挂载的素材池/文件夹路径与文件清单（用于「🎲 一键重新随机刷新/换一批副视频」） */
  mediaPools?: Record<string, { folderPath?: string; files: string[]; folders?: TabMountedFolder[] }>;
  /** 批量混排配片中心（画面布局/副视频素材池/覆层预设）记忆配置，按标签页完全隔离并持久化 */
  randomAssignConfig?: TabRandomAssignConfig;
}

export interface Project {
  version: 1;
  name: string;
  outputDir: string;
  width: number;
  height: number;
  fps: 30;
  defaults: ProjectDefaults;
  naming?: NamingSettings;
  tabs: Tab[];
  activeTabId: string;
  watermarks?: WatermarkItem[];
  customGridPresets?: GridPreset[];
}

/* ---------- 水印 (VideoKit 架构移植) ---------- */
export type WatermarkPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'custom';

export interface WatermarkTraceConfig {
  /** 是否为该水印启用动态溯源（默认 false；新建溯源水印或已有含 {主}/{副}/{全部} 变量的水印自动开启） */
  enabled?: boolean;
  /** 识别触发前缀列表，支持逗号/空格/引号分隔多字符词组（默认 '#, @, &'，如 '#, @, &, JD'） */
  prefixes?: string;
  /** 多个编号之间的拼接连接符（默认 '-'） */
  separator?: string;
  /** 是否扫描素材文件名（默认 true） */
  fromFilename?: boolean;
  /** 是否扫描素材父文件夹名（默认 true） */
  fromParentDir?: boolean;
  /** 主/副视频出现相同标记时是否全局去重（默认 true） */
  dedupeAcrossRoles?: boolean;
  /** 是否不区分大小写去重（默认 true） */
  caseInsensitiveDedupe?: boolean;
  /** 文本超宽时是否自动缩小字号保持单行（默认 true） */
  singleLineAutoShrink?: boolean;
  /** 单行自动缩小的最小字号 px（默认 10） */
  minFontSize?: number;
}

export interface WatermarkItem {
  id: string;
  enabled: boolean;
  type: 'text' | 'image';
  // 文字水印字段
  text?: string;
  fontFamily?: string; // 字体家族
  fontSize?: number; // 默认 20
  color?: string; // 默认 #FFFFFF
  textOpacity?: number; // 0..1, 默认 0.8
  bgColor?: string; // 默认 #000000
  bgOpacity?: number; // 0..1, 默认 0.5
  /** 动态溯源水印解析与单行缩放配置（当 text 含 {主}/{副}/{全部} 变量或开启单行缩放时生效） */
  trace?: WatermarkTraceConfig;
  // 图片水印字段
  imagePath?: string;
  imageScale?: number; // 10..500 %, 默认 100
  imageAnchor?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center';
  opacity?: number; // 0..1, 默认 1.0
  flipH?: boolean;
  flipV?: boolean;
  // 位置与偏移
  position: WatermarkPosition;
  x?: number; // 偏移 X
  y?: number; // 偏移 Y
}

/* ---------- 覆层与预设 ---------- */
export type LayerAnimType =
  | 'none'
  | 'fade'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'zoom';

export interface LayerBase {
  id: string;
  name: string;
  enabled: boolean;
  x: number; // 1080x1920 坐标系
  y: number;
  w: number;
  h: number;
  opacity: number; // 0–1
  start: number; // 开始秒数
  end: number | null; // 结束秒数，null 表示到视频结尾
  /** 结尾倒数定时（例如 10 表示自动在视频最后 10 秒出现直到结尾，优先级高于 start；手动改起止秒时清为 null） */
  tailSec?: number | null;
  fadeIn: number; // 淡入秒数
  fadeOut: number; // 淡出秒数
  /** 入场动画类型（默认 'none' = 仅保留 fadeIn） */
  enterAnim?: LayerAnimType;
  /** 入场动画时长秒数（默认 0.45s） */
  enterAnimDur?: number;
  /** 出场动画类型（默认 'none' = 仅保留 fadeOut） */
  exitAnim?: LayerAnimType;
  /** 出场动画时长秒数（默认 0.35s） */
  exitAnimDur?: number;
  /**
   * 纵向锚点：
   * - 'canvas'：y 为画面绝对坐标
   * - 'split'：图层中心贴着分界线走，偏移 = anchorOffsetY（px，正数向下）
   * 缺省：title 槽位的文字卡 = 'split'，其余 = 'canvas'
   */
  anchor?: 'canvas' | 'split';
  /** 缺省时按「设计位置相对默认分界线」自动计算，保证默认分界线下位置不变 */
  anchorOffsetY?: number;
  /** 中缝对齐快捷偏向：'above' 偏上(上屏底) | 'center' 居中(跨中缝) | 'below' 偏下(下屏顶) */
  anchorBias?: 'above' | 'center' | 'below';
  /** 打组/组合绑定 ID：同属于一个 groupId 的图层作为组件整体，支持同步移动和缩放 */
  groupId?: string;
  groupName?: string;
}

export type ContactPlatform =
  | 'whatsapp'
  | 'telegram'
  | 'line'
  | 'instagram'
  | 'phone'
  | 'wechat'
  | 'youtube';

export interface TextShadowSpec {
  color: string;
  blur: number;
  x: number;
  y: number;
}

export interface GradientFill {
  type: 'linear' | 'radial';
  angle: number; // 线性渐变角度（deg）
  colors: string[]; // ≥2 个色值
}

export interface TextCardLayer extends LayerBase {
  type: 'textCard';
  slot: string; // 绑定的文本槽位 key，例如 'title' | 'invite'
  fixedText: boolean; // 是否固定文字（不被表格覆盖）
  defaultText: string;

  /* ---- 统一模型 v2（全部可选；缺省时由 normalizeTextLayer 从旧字段迁移） ---- */
  /** 尺寸行为：fixed=固定框 | autoHeight=宽固定高随文字 | hug=宽高贴合文字(w 为最大宽) */
  sizing?: 'fixed' | 'autoHeight' | 'hug';
  /** 自动长高的基准边 */
  growFrom?: 'top' | 'center' | 'bottom';
  /** 文字超出时：visible=不限制 | clip=裁切 | shrink=自动缩小字号 */
  overflow?: 'visible' | 'clip' | 'shrink';
  /** 最大行数（仅 shrink 时生效，0=不限） */
  maxLines?: number;
  /** 智能行数（方案 C：≤10词优先2行，≥11词或字号被压低于75%自动放宽到3行，超长兜底4行） */
  smartLines?: boolean;
  /** 旋转角度（deg） */
  rotation?: number;
  /** 锁定：画布上不可拖动 */
  locked?: boolean;
  /** 是否显示蒙版框 */
  boxEnabled?: boolean;
  /** 四角独立圆角 [左上, 右上, 右下, 左下]；缺省用 radius */
  radii?: [number, number, number, number];
  /** 蒙版渐变填充（优先于 bgColor） */
  bgGradient?: GradientFill | null;
  /** 蒙版多层阴影（缺省用 shadow） */
  boxShadows?: TextShadowSpec[];
  /** 逐行/独立文字底色（支持整块 block、每行独立包裹 inline、连体包裹 inline-joined） */
  textBg?: {
    mode: 'none' | 'block' | 'inline' | 'inline-joined';
    color: string;
    opacity: number;
    radius: number;
    padX: number;
    padY: number;
    padTop?: number;
    padBottom?: number;
  } | null;

  bgColor: string; // 十六进制色值或 rgba
  bgOpacity: number; // 0–1
  radius: number; // 圆角 px
  paddingX: number;
  paddingY: number;
  padTop?: number; // 独立上边距 px (若未设则使用 paddingY)
  padBottom?: number; // 独立下边距 px (若未设则使用 paddingY)
  padLeft?: number; // 独立左边距 px (若未设则使用 paddingX)
  padRight?: number; // 独立右边距 px (若未设则使用 paddingX)
  textOffsetX?: number; // 蒙版内文字独立水平偏移 px (以 0 为中心)
  textOffsetY?: number; // 蒙版内文字独立垂直偏移 px (以 0 为中心)
  textWidth?: number; // 独立文字排版/折行宽度 px（缺省时自动填满卡片内边距宽度）
  textBoundHeight?: number; // 独立文字边界高 px (0 = 无限制)
  verticalAlign?: 'top' | 'center' | 'bottom'; // 蒙版内文字垂直对齐 (默认 center)
  /** @deprecated 旧字段：请使用 boxEnabled + textBg */
  textBgMode?: 'block' | 'inline' | 'inline-joined';
  /** @deprecated 旧字段：请使用 sizing */
  heightMode: 'fixed' | 'auto';
  font: {
    family: string;
    size: number;
    minSize: number;
    weight: number;
    color: string;
    lineHeight: number;
    letterSpacing: number;
    align: 'left' | 'center' | 'right' | 'justify';
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
    transform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
    stroke?: { color: string; width: number };
    /** @deprecated 单层阴影：请使用 shadows */
    shadow?: TextShadowSpec;
    /** 多层文字阴影（可叠出投影 + 外发光） */
    shadows?: TextShadowSpec[];
    /** 渐变字（优先于 color） */
    gradient?: GradientFill | null;
  };
  /** @deprecated 旧字段：请使用 overflow='shrink' */
  autoShrink: boolean;
  stroke?: { color: string; width: number }; // 蒙版边框
  borderStyle?: 'solid' | 'dashed' | 'dotted' | 'double'; // 蒙版边框样式 (默认 solid)
  borderSides?: 'all' | 'top' | 'bottom' | 'left' | 'right' | 'top-bottom' | 'left-right'; // 蒙版边框生效位置 (默认 all)
  borderOpacity?: number; // 蒙版边框不透明度 0..1 (默认 1)
  /** 边框渐变填充配置 (开启后覆盖单色 stroke.color，呈现霓虹双色渐变边框) */
  borderGradient?: GradientFill | null;
  /** 是否开启双色霓虹发光光晕 (配合边框渐变) */
  borderGlow?: boolean;
  /** 边框动效类型：'none' (静止) | 'marquee' (流光跑马灯) | 'pulse' (霓虹呼吸脉冲) */
  borderAnim?: 'none' | 'marquee' | 'pulse';
  /** 流光动效周期速度 (秒/圈，默认 3.5s) */
  borderAnimSpeed?: number;
  feather?: {
    enabled: boolean;
    dir: 'bottom' | 'top' | 'left' | 'right' | 'radial' | 'top-bottom' | 'left-right';
    start: number; // 0..100 实体边界百分比
    end: number;   // 0..100 全透明边界百分比
  };
  /** 蒙版磨砂模糊 (VideoKit 磨砂模糊) */
  backdropBlur?: {
    enabled: boolean;
    amount: number; // 1..40 px
  };
  /** 艺术笔刷背景 (VideoKit 艺术笔刷) */
  brush?: {
    enabled: boolean;
    style: 'acrylic' | 'watercolor' | 'drybrush' | 'tornpaper';
    width: number; // 0 = 自动适配
    height: number; // 0 = 自动适配
    solidity: number; // 0..100 (默认 100)
    offsetX: number; // -500..500 (默认 0)
    offsetY: number; // -500..500 (默认 0)
  };
  /** 标题装饰线 (VideoKit 标题装饰线) */
  deco?: {
    enabled: boolean;
    position: 'top' | 'bottom' | 'left' | 'right';
    style: 'solid' | 'dashed' | 'dotted' | 'double' | 'gradient';
    align: 'left' | 'center' | 'right';
    color: string;
    color2: string;
    thickness: number; // 1..20 (默认 3)
    length: number; // 0 = 自动 (0..1000)
    gap: number; // -50..50 (默认 12)
    opacity: number; // 0..1 (默认 1)
  };
  /** @deprecated 单层蒙版阴影：请使用 boxShadows */
  shadow?: TextShadowSpec;
  stitchBorder?: boolean;   // 是否开启复古内缝线边框
  stitchBorderColor?: string; // 缝线颜色
  /** 按回车分行的逐行字号倍率，1 = 100%；第 i 项作用于第 i 个硬换行段，缺省为 1 */
  lineScales?: number[];
}

/* ─────────────────────────────────────────────────────────────
 * WA 邀约卡（独立图层类型，与文字卡片完全分离）
 * 文字卡片只负责「文字 + 背景 + 背景效果」；号码、图标、胶囊配色等邀约专属参数全部在这里。
 * ───────────────────────────────────────────────────────────── */

/** 邀约卡版式：双层胶囊 / 单卡·上号下文 / 单卡·上文下号 / 双号三明治 / 圣诞双段贺卡 / 自由定制 */
export type WaCardVariant =
  | 'dual-pill'
  | 'phones-first'
  | 'text-first'
  | 'sandwich'
  | 'festive-banner'
  | 'free';

export type WaFestiveDecorStyle = 'xmas-classic' | 'xmas-gold-bow' | 'xmas-snow-only' | 'none';

export type WaIconStyle =
  | 'none'
  | 'whatsapp-classic'
  | 'whatsapp-clean'
  | 'whatsapp-square'
  | 'whatsapp-badge'
  | 'telegram-classic'
  | 'phone-call'
  | 'custom';

export interface WaCardLayer extends LayerBase {
  type: 'waCard';
  /** 绑定的表格文本列（默认 'invite'）：表格内容可覆盖号码和说明文案 */
  slot: string;
  /** 固定内容：批量表格不覆盖 */
  fixedText: boolean;
  /** 说明文案（双层胶囊 = 下层白卡文字；单卡 = 引导语） */
  defaultText: string;
  /** 号码：一行一个 */
  phones: string;
  variant: WaCardVariant;
  /** auto = 自适应内容；fixed = 固定宽度；fullWidth = 左右通栏平铺铺满边界 */
  sizing: 'auto' | 'fixed' | 'fullWidth';
  /** fixed 模式自动缩放的最小字号 px */
  minFontSize: number;
  rotation?: number;
  locked?: boolean;
  fontFamily: string;

  /* 号码 */
  phoneSize: number;
  phoneWeight: number;
  phoneColor: string;
  phoneLetterSpacing: number;
  /** 多个号码之间的行距 px */
  phoneLineGap: number;
  /** 号码排列方向：vertical 竖排（一行一个，默认）；horizontal 横排（左右并排一行） */
  phoneLayout?: 'vertical' | 'horizontal';
  /** 横排号码并排时的水平间距 px（默认 28） */
  phoneInlineGap?: number;

  /* 图标与装饰 */
  iconStyle: WaIconStyle;
  customIconSrc?: string;
  /** 图标尺寸 px（0 = 随号码字号自动） */
  iconSize: number;
  /** 图标与号码的间距 px */
  iconGap: number;
  showDivider: boolean;
  showChevrons: boolean;
  /** >> 箭头颜色（未设 = 跟随主题） */
  chevronColor?: string;

  /* 说明文案 */
  textSize: number;
  textWeight: number;
  textColor: string;
  textLineHeight: number;

  /* 配色 */
  /** 双层胶囊主题预设 id（royal-blue / amber-gold / ...） */
  pillTheme?: string;
  /** 双层胶囊自定义主色（优先于 pillTheme） */
  pillColor?: string;
  /** 卡片底色（单卡 = 整卡底色；双层胶囊 = 下层说明卡底色） */
  cardBg: string;
  /** 卡片边框色（双层胶囊未设时跟随胶囊主题） */
  cardBorderColor?: string;
  cardBorderWidth: number;
  cardRadius: number;
  /** 卡片阴影（CSS box-shadow） */
  cardShadow?: string;
  /** 单卡内边距 */
  padX: number;
  padY: number;
  /** 号码区与文案区的间距 px */
  sectionGap: number;

  /* 自由定制 & 透明渐变背景（与 TextCard 对齐） */
  /** 自由模式下的区块排布顺序（默认 phones-top） */
  freeOrder?: 'phones-top' | 'text-top' | 'sandwich' | 'phones-only';
  /** 自由模式下的内容水平对齐（默认 center） */
  contentAlign?: 'left' | 'center' | 'right';
  /** 是否启用卡片背景底板（false = 纯透明无框悬浮号码与文字，默认 true） */
  boxEnabled?: boolean;
  /** 背景底板不透明度 0..1（仅作用于背景底板，文字与号码保持清晰不透明，默认 1） */
  bgOpacity?: number;
  /** 背景渐变填充（线性或径向，与文字卡一致） */
  bgGradient?: GradientFill | null;
  /** 背景边缘透明羽化（如左右渐隐/上下渐隐/四周羽化，仅作用于背景层） */
  feather?: TextCardLayer['feather'];
  /** 背景磨砂模糊 */
  backdropBlur?: TextCardLayer['backdropBlur'];
  /** 号码外描边 */
  phoneStroke?: { color: string; width: number } | null;
  /** 文案外描边 */
  textStroke?: { color: string; width: number } | null;
  /** 文字投影（无背景框或深色背景下提升对比度） */
  textDropShadow?: boolean;
  /* 圣诞/节日双段贺卡专属字段（variant === 'festive-banner'） */
  /** 号码上方引导小标题（如 'Message me on WhatsApp'，留空则隐藏） */
  eyebrowText?: string;
  /** 底部实体横幅色（缺省跟随主题配色） */
  bannerBg?: string;
  /** 节日角饰挂件风格（红蝴蝶结+双金铃 / 鎏金蝴蝶结+双金铃 / 仅雪花 / 无挂件） */
  festiveDecor?: WaFestiveDecorStyle;
}

export interface MediaLayer extends LayerBase {
  type: 'media';
  src: string; // 本地绝对路径或 static 路径
  fit?: 'contain' | 'cover' | 'stretch';
  loop: boolean;
  scale?: number; // 缩放比例 (百分比 10..500, 默认 100)
  lockRatio?: boolean; // 锁定等比缩放 (默认 true)
  naturalWidth?: number; // 原始素材自然像素宽
  naturalHeight?: number; // 原始素材自然像素高
  rotation?: number; // 旋转角度 0..360
  flipH?: boolean; // 水平翻转镜像
  flipV?: boolean; // 垂直翻转镜像
  blendMode?: 'source-over' | 'multiply' | 'screen' | 'overlay';
  centerX?: number; // 相对 9:16 画布中心的 X 偏移 (-540..540, 0 为居中)
  centerY?: number; // 相对 9:16 画布中心的 Y 偏移 (-960..960, 0 为居中)
}

export type Layer = TextCardLayer | WaCardLayer | MediaLayer;

/** 需要预渲染为整帧透明 PNG 的图层（文字卡 / 邀约卡） */
export type StillLayer = TextCardLayer | WaCardLayer;

export type PresetStyleGroupId =
  | 'solid-border'
  | 'gradient'
  | 'viral-nobox'
  | 'editorial-luxury'
  | 'glass-clean'
  | 'inline-strip';

export interface PresetStyleGroupMeta {
  id: PresetStyleGroupId;
  label: string;
  shortLabel: string;
  icon: string;
  accent: string;
  description: string;
}

/** 模板内嵌的完整布局快照（方案 A：预设 = 布局 + 图层，一套保存、整套复用） */
export interface PresetLayoutSnapshot {
  canvasRatio: CanvasRatio;
  layout: TabLayout;
  splitY?: number | null;
  splitFeather?: number | null;
  longPosition?: 'top' | 'bottom' | null;
  duetSplitX?: number | null;
  duetWindowY?: number | null;
  duetWindowH?: number | null;
  duetSwapVideos?: boolean | null;
  duetBgSource?: 'main' | 'sub' | 'color' | 'right' | 'left' | null;
  duetBgColor?: string | null;
  gridPresetId?: string | null;
  gridLayout?: GridNode | null;
  gridWindowY?: number | null;
  gridWindowH?: number | null;
  pipX?: number | null;
  pipY?: number | null;
  pipW?: number | null;
  pipH?: number | null;
  pipBorderWidth?: number | null;
  pipBorderColor?: string | null;
  pipSwapVideos?: boolean | null;
}

export interface Preset {
  id: string;
  name: string;
  layers: Layer[];
  updatedAt: string;
  /** 随模板保存的画幅与排版布局快照；套用模板时默认整套还原（也可按需仅套图层或仅套布局） */
  layoutSnapshot?: PresetLayoutSnapshot;
  isBuiltin?: boolean; // true = 官方系统预设, false/undefined = 个人自定义预设
  category?: string; // 模板分类/分组：如 "竖屏爆款", "方形对播", "信息流", "官方精选" 或自定义名称
  /** 多自定义专题文件夹列表：允许同一套预设同时归属多个自定义文件夹（互不覆盖、自动去重） */
  folders?: string[];
  styleGroup?: PresetStyleGroupId; // 风格系列二级分类（经典纯色边框 / 流光渐变 / 无框羽化 / 杂志衬线高奢 / 毛玻璃清透 / Ins连体条）
  tags?: string[]; // 语义风格标签（用于搜索与快速筛选，如 纯色 / 渐变 / 边框 / 无框 / 衬线 / 毛玻璃 / 连体）
  layoutTag?: string; // 适用布局标签：'grid' (五格/六格), 'split2' (上下双分屏), 'split3' (T型三分屏), 'duet' (左右对播), 'pip' (画中画), 'all' (通用)
  /** 显式绑定的具体布局 ID 列表（如 'basic:split2' / 'custom:<gridPresetId>' / 'builtin:<id>'） */
  boundLayoutIds?: string[];
  /** 显式绑定的画幅比例列表（如 ['9:16'] 表示所有 9:16 布局通用） */
  boundRatios?: CanvasRatio[];
  /** 显式设为 'any' 时强制作为全通用模板，不触发按分组名自动识别兜底 */
  layoutBindingMode?: 'any';
  order?: number; // 排序权重
}

/** 可复用的常用覆层组合模板（如多个贴纸/文字卡片打组保存，一键插入任意任务或批量勾选行） */
export interface LayerGroupTemplate {
  id: string;
  name: string;
  layers: Layer[];
  updatedAt: string;
}

/* ---------- 探测结果 ---------- */
export interface MediaInfo {
  path: string;
  mtimeMs: number;
  size: number;
  width: number; // 已结合旋转元数据换算后的实际呈现尺寸
  height: number;
  durationSec: number;
  fps: number;
  hasAudio: boolean;
  isImage: boolean;
}

/* ---------- 取景与渲染规格 ---------- */
export interface CoverTransform {
  scaledW: number;
  scaledH: number;
  cropX: number;
  cropY: number;
}

export interface SlotSpec {
  x?: number; // 默认 0
  y: number;
  w?: number; // 默认 1080
  h: number;
}

export interface ClipSpec {
  path: string;
  info: MediaInfo;
  transform: CoverTransform;
  volume: number;
}

export interface RenderSpec {
  rowId: string;
  layout?: TabLayout; // 'split2' | 'split3'
  canvasRatio?: CanvasRatio;
  width: number;
  height: number;
  fps: 30;
  duration: number; // 秒数
  long: ClipSpec & {
    slot: SlotSpec;
    enhance?: VideoEnhanceOptions | null;
    speed?: number; // 最终生效的主视频倍速 (0.5~2.0, 默认 1；已综合手动倍速与不超过3分钟自动调速)
    autoCappedThreeMin?: boolean; // 是否触发了「超过3分钟自动提速」
    delaySec?: number; // 前置开场期间，主视频在 0~delaySec 处于首帧暂停状态
    playSec?: number; // 主视频实际播放时长
    padEndSec?: number; // 后置收尾期间，主视频在结尾定格等待时长
    trimStart?: number | null; // 主视频截取起始秒
    trimEnd?: number | null; // 主视频截取结束秒
    snippetDur?: number; // 第 1 段截取后的自然时长
    playDuration?: number | null; // 第 1 段在多片段中的播放/循环时长
    extraClips?: Array<
      ClipSpec & {
        id: string;
        snippetDur: number;
        playDuration?: number | null;
        trimStart?: number | null;
        trimEnd?: number | null;
      }
    >;
    multiMode?: ShortMultiMode;
    transitionType?: ShortTransitionType;
    transitionDuration?: number;
  };
  short: {
    slot: SlotSpec;
    enhance?: VideoEnhanceOptions | null;
    transitionType?: ShortTransitionType;
    transitionDuration?: number;
    intro: (ClipSpec & {
      playSec: number;
      trimStart?: number | null;
      trimEnd?: number | null;
    }) | null;
    loop: ClipSpec & {
      playSec?: number;
      snippetDur?: number;
      playDuration?: number | null;
      trimStart?: number | null;
      trimEnd?: number | null;
      loopMode?: 'forward' | 'pingpong';
    };
    extraClips?: Array<
      ClipSpec & {
        id: string;
        snippetDur: number;
        playDuration?: number | null;
        trimStart?: number | null;
        trimEnd?: number | null;
        loopMode?: 'forward' | 'pingpong';
      }
    >;
    multiMode?: ShortMultiMode;
    outro?: (ClipSpec & {
      playSec: number;
      trimStart?: number | null;
      trimEnd?: number | null;
    }) | null;
  };
  shortRight?: {
    slot: SlotSpec;
    enhance?: VideoEnhanceOptions | null;
    intro: (ClipSpec & {
      playSec: number;
      trimStart?: number | null;
      trimEnd?: number | null;
    }) | null;
    loop: ClipSpec & {
      trimStart?: number | null;
      trimEnd?: number | null;
      loopMode?: 'forward' | 'pingpong';
    };
  } | null;
  /** 自由切割多格分屏 (grid) 下第 3、第 4 及更多额外副视频格子 */
  extraShorts?: Array<{
    leafId: string;
    role: GridSlotRole;
    slot: Required<SlotSpec>;
    enhance?: VideoEnhanceOptions | null;
    loop: ClipSpec & {
      trimStart?: number | null;
      trimEnd?: number | null;
      loopMode?: 'forward' | 'pingpong';
    };
  }>;
  gridCells?: ResolvedGridCell[];
  gridSplitLines?: ResolvedSplitLine[];
  /** 多格视窗模式：格子只铺在 y~y+h 区域，视窗外为背景（主视频毛玻璃 或 纯色） */
  gridWindow?: {
    y: number;
    h: number;
    bgSource: 'long' | 'color';
    bgColor: string;
  } | null;
  duet?: {
    bgSource: 'left' | 'right' | 'color';
    bgColor?: string;
    windowY: number;
    windowH: number;
    splitX?: number;
    swapVideos?: boolean;
  } | null;
  pip?: {
    x: number;
    y: number;
    w: number;
    h: number;
    borderWidth: number;
    borderColor: string;
    swapVideos: boolean;
    hookEnabled?: boolean;
    hookDuration?: number;
    hookTransition?: 'smooth' | 'cut';
    hookTransDuration?: number;
    hookMuteBase?: boolean;
  } | null;
  /** 全屏吸睛开场规格 (已废弃，保留类型兼容) */
  fullscreenHook?: {
    enabled: boolean;
    duration: number;
    transition: 'smooth' | 'cut';
    transDuration: number;
    muteBase: boolean;
    targetSlot: 'short' | 'long';
  } | null;
  /** 时序分段：开场 / 收尾全屏段 (仅 pip / split2) */
  stageFx?: import('./stage-segments.js').StageFxSpec | null;
  /** 中缝羽化过渡高度（像素，0=硬切，>0 为羽化过渡） */
  splitFeather?: number;
  bgm: { path: string; volume: number } | null;
  /** 动态高亮英文字幕（由主视频音频识别并随倍速/裁剪自动对齐，FFmpeg libass 烧录） */
  dynamicSubtitles?: DynamicSubtitleConfig | null;
  layers: Array<
    Layer & {
      text?: string;
      start: number;
      end: number; // 已截断到 duration 的具体秒数
    }
  >;
  outputPath: string;
  warnings: string[];
}
