import { TabLayout, GridNode, GridPreset, Row, CanvasRatio, MediaGender } from './types.js';
import {
  BUILTIN_GRID_PRESETS,
  defaultGridWindowForCanvas,
  flipGridTreeH,
  getCanvasDimensions,
  normalizeGridTree,
  resolveGridTree,
  resolveGridWindow,
} from './layout.js';
import { shuffleArray } from './cycle-assign.js';

export type SubVideoSlotKey =
  | 'shortLoop'
  | 'shortLoopRight'
  | 'shortLoop3'
  | 'shortLoop4'
  | 'shortLoop5';

export const ALL_SUB_SLOTS: SubVideoSlotKey[] = [
  'shortLoop',
  'shortLoopRight',
  'shortLoop3',
  'shortLoop4',
  'shortLoop5',
];

export const SUB_SLOT_LABELS: Record<SubVideoSlotKey, string> = {
  shortLoop: '2号副视频',
  shortLoopRight: '3号副视频',
  shortLoop3: '4号副视频',
  shortLoop4: '5号副视频',
  shortLoop5: '6号副视频',
};

/**
 * 根据布局类型与可选的宫格树，计算出该行实际需要激活并填入的副视频槽位
 */
export function getRequiredSubVideoSlots(
  layout?: TabLayout | null,
  gridLayout?: GridNode | null
): SubVideoSlotKey[] {
  const effLayout = layout || 'split2';
  if (effLayout === 'single') {
    return [];
  }
  if (effLayout === 'split2' || effLayout === 'duet' || effLayout === 'pip') {
    return ['shortLoop'];
  }
  if (effLayout === 'split3') {
    return ['shortLoop', 'shortLoopRight'];
  }
  if (effLayout === 'grid') {
    const tree = gridLayout || BUILTIN_GRID_PRESETS[0].tree;
    const { cells } = resolveGridTree(tree, 1080, 1920);
    const roles = new Set(cells.map((c) => c.role));

    const needed: SubVideoSlotKey[] = [];
    if (roles.has('short1')) needed.push('shortLoop');
    if (roles.has('short2')) needed.push('shortLoopRight');
    if (roles.has('short3')) needed.push('shortLoop3');
    if (roles.has('short4')) needed.push('shortLoop4');
    if (roles.has('short5')) needed.push('shortLoop5');

    return needed.length > 0 ? needed : ['shortLoop'];
  }
  return ['shortLoop'];
}

/**
 * 支持的副视频与图片文件扩展名
 */
export const SUB_VIDEO_MEDIA_EXTENSIONS = [
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
  '.jpg',
  '.jpeg',
  '.png',
  '.apng',
  '.webp',
  '.gif',
  '.bmp',
];

/**
 * 判断文件路径是否为受支持的副视频/副素材格式
 */
export function isSubVideoMedia(filePath: string): boolean {
  if (!filePath) return false;
  const lower = filePath.toLowerCase();
  return SUB_VIDEO_MEDIA_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export interface SubVideoDistributeOptions {
  mode: 'overwrite' | 'fillEmptyOnly';
  clearUnusedSlots?: boolean; // 默认 true：清空该行当前布局不需要的多余槽位，防止表格产生无用冗余列
  slotPools?: Partial<Record<SubVideoSlotKey, string[]>>; // 可选：按槽位独立指定素材池（如 2号用文件夹A，3号用文件夹B）
  /** 是否让 1号主视频 (longVideo) 也参与混排分配 */
  includeMainVideo?: boolean;
  /** 1号主视频素材来源模式：shared (与副视频共用统一池) | shuffle_existing (打乱现有行主视频) | dedicated (使用独立主视频池) */
  mainVideoMode?: 'shared' | 'shuffle_existing' | 'dedicated';
  /** 独立 1号主视频素材池 */
  mainVideoPool?: string[];
  /** 是否开启双副屏（恰好 2 个反应视频：三分屏 / 1:1左2右1 等）同性别配对（两男或两女）；4分屏及以上自由男女混搭 */
  sameGenderPairing?: boolean;
  /** 副视频路径 -> 性别映射表（male / female / unknown） */
  mediaGenderMap?: Record<string, MediaGender>;
  rng?: () => number;
}

export interface SubVideoRowUpdate {
  longVideo?: string;
  shortLoop?: string;
  shortLoopRight?: string;
  shortLoop3?: string;
  shortLoop4?: string;
  shortLoop5?: string;
  // 清理字段
  shortLoopRightStart?: number | null;
  shortLoopRightEnd?: number | null;
  shortLoop3Start?: number | null;
  shortLoop3End?: number | null;
  shortLoop4Start?: number | null;
  shortLoop4End?: number | null;
  shortLoop5Start?: number | null;
  shortLoop5End?: number | null;
}

/**
 * 带有“同一行绝不重复”保障的副视频洗牌发牌器
 */
export class SubVideoDeck {
  private pool: string[];
  private currentShuffled: string[] = [];
  private index: number = 0;
  private rng: () => number;

  constructor(items: string[], rng: () => number = Math.random) {
    // 过滤掉空路径并去重作为母池
    const uniquePool = Array.from(new Set(items.filter((p) => p && p.trim().length > 0)));
    this.pool = uniquePool;
    this.rng = rng;
    this.reshuffle();
  }

  private reshuffle(): void {
    if (this.pool.length > 0) {
      this.currentShuffled = shuffleArray(this.pool, this.rng);
    } else {
      this.currentShuffled = [];
    }
    this.index = 0;
  }

  /**
   * 为单行抽取 count 个不重复的素材。
   * 当池中素材数量 >= count 时，严格保证抽取结果无重复，且尽量避开已存在于该行的素材 (excludedSet)。
   */
  drawDistinct(count: number, excludedSet: Set<string> = new Set()): string[] {
    if (this.pool.length === 0 || count <= 0) return [];

    const picked: string[] = [];
    const usedInRow = new Set<string>(excludedSet);

    let loopSafety = 0;
    const maxLoops = Math.max(100, (this.pool.length + count) * 6);

    while (picked.length < count && loopSafety < maxLoops) {
      loopSafety++;
      if (this.index >= this.currentShuffled.length) {
        this.reshuffle();
      }

      const candidate = this.currentShuffled[this.index++];

      // 只要该候选素材在此行尚未使用，或母池大小本身小于当前已挑+排除数（必须重复），即可选用
      const canUse = !usedInRow.has(candidate) || this.pool.length <= picked.length;
      if (canUse) {
        picked.push(candidate);
        usedInRow.add(candidate);
      }
    }

    // 若极端情况仍不足，用母池循环兜底填满
    while (picked.length < count) {
      picked.push(this.pool[picked.length % this.pool.length]);
    }

    return picked;
  }
}

/**
 * 执行副视频批量随机分配核心计算
 * 返回每行需要更新的字段映射 Record<rowId, SubVideoRowUpdate>
 */
export function distributeSubVideosToRows(
  rows: Array<{
    id: string;
    layout?: TabLayout | null;
    gridLayout?: GridNode | null;
    longVideo?: string;
    shortLoop?: string;
    shortLoopRight?: string;
    shortLoop3?: string;
    shortLoop4?: string;
    shortLoop5?: string;
  }>,
  mediaPool: string[],
  options: SubVideoDistributeOptions
): Record<string, SubVideoRowUpdate> {
  const {
    mode = 'overwrite',
    clearUnusedSlots = true,
    slotPools,
    includeMainVideo = false,
    mainVideoMode = 'shared',
    mainVideoPool = [],
    sameGenderPairing = false,
    mediaGenderMap,
    rng = Math.random,
  } = options;
  const updates: Record<string, SubVideoRowUpdate> = {};

  const deck = new SubVideoDeck(mediaPool, rng);
  // 同性别配对分桶发牌器（按 male / female 分桶，确保 3分屏/多格同行抽到全男或全女，兼容统一池与按槽位池）
  const malePool =
    sameGenderPairing && mediaGenderMap
      ? mediaPool.filter((p) => mediaGenderMap[p] === 'male')
      : [];
  const femalePool =
    sameGenderPairing && mediaGenderMap
      ? mediaPool.filter((p) => mediaGenderMap[p] === 'female')
      : [];
  const maleDeck = malePool.length > 0 ? new SubVideoDeck(malePool, rng) : null;
  const femaleDeck = femalePool.length > 0 ? new SubVideoDeck(femalePool, rng) : null;
  const slotGenderDecks: Partial<
    Record<SubVideoSlotKey, { male: SubVideoDeck | null; female: SubVideoDeck | null; malePool: string[]; femalePool: string[] }>
  > = {};
  // 交替指针：让多行 3分屏自然均衡出「两男 / 两女」（起始随机决定先男还是先女）
  let nextPairGender: 'male' | 'female' = rng() < 0.5 ? 'male' : 'female';
  const slotDecks: Partial<Record<SubVideoSlotKey, SubVideoDeck>> = {};
  let hasAnySlotPool = false;
  if (slotPools) {
    for (const k of ALL_SUB_SLOTS) {
      const sp = slotPools[k];
      if (sp && sp.length > 0) {
        slotDecks[k] = new SubVideoDeck(sp, rng);
        hasAnySlotPool = true;
        if (sameGenderPairing && mediaGenderMap) {
          const sm = sp.filter((p) => mediaGenderMap[p] === 'male');
          const sf = sp.filter((p) => mediaGenderMap[p] === 'female');
          slotGenderDecks[k] = {
            male: sm.length > 0 ? new SubVideoDeck(sm, rng) : null,
            female: sf.length > 0 ? new SubVideoDeck(sf, rng) : null,
            malePool: sm,
            femalePool: sf,
          };
        }
      }
    }
  }

  // 构建 1号主视频 (longVideo) 抽取序列或发牌器
  const existingMains = rows.map((r) => r.longVideo?.trim() || '').filter(Boolean);
  let shuffledExistingMains: string[] = [];
  let mainDeck: SubVideoDeck | null = null;
  let hasMainSource = false;

  if (includeMainVideo) {
    if (mainVideoMode === 'shuffle_existing') {
      if (existingMains.length > 0) {
        shuffledExistingMains = shuffleArray(existingMains, rng);
        // 若有多条不同主视频且洗牌后恰好与原顺序一致，循环左移一位确保直观发生变化
        if (
          shuffledExistingMains.length >= 2 &&
          new Set(shuffledExistingMains).size >= 2 &&
          shuffledExistingMains.every((v, idx) => v === existingMains[idx])
        ) {
          shuffledExistingMains = [...shuffledExistingMains.slice(1), shuffledExistingMains[0]];
        }
        hasMainSource = true;
      } else if (mainVideoPool.length > 0 || mediaPool.length > 0) {
        mainDeck = new SubVideoDeck(mainVideoPool.length > 0 ? mainVideoPool : mediaPool, rng);
        hasMainSource = true;
      }
    } else if (mainVideoMode === 'dedicated' || mainVideoPool.length > 0) {
      const poolForMain = mainVideoPool.length > 0 ? mainVideoPool : mediaPool;
      if (poolForMain.length > 0) {
        mainDeck = new SubVideoDeck(poolForMain, rng);
        hasMainSource = true;
      }
    } else {
      // 'shared'：与副视频共用统一素材池 deck（若统一池为空但有现有主视频则兜底洗牌现有主视频）
      if (mediaPool.length > 0) {
        mainDeck = deck;
        hasMainSource = true;
      } else if (existingMains.length > 0) {
        shuffledExistingMains = shuffleArray(existingMains, rng);
        hasMainSource = true;
      }
    }
  }

  for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
    const row = rows[rowIdx];
    const rowUpdate: SubVideoRowUpdate = {};
    const requiredSlots = getRequiredSubVideoSlots(row.layout, row.gridLayout);
    const requiredSet = new Set<SubVideoSlotKey>(requiredSlots);

    // 1. 若开启清理多余未用槽位，将不在 requiredSlots 中的槽位清空
    if (clearUnusedSlots) {
      for (const slotKey of ALL_SUB_SLOTS) {
        if (!requiredSet.has(slotKey)) {
          if (row[slotKey]) {
            rowUpdate[slotKey] = '';
            if (slotKey === 'shortLoopRight') {
              rowUpdate.shortLoopRightStart = null;
              rowUpdate.shortLoopRightEnd = null;
            } else if (slotKey === 'shortLoop3') {
              rowUpdate.shortLoop3Start = null;
              rowUpdate.shortLoop3End = null;
            } else if (slotKey === 'shortLoop4') {
              rowUpdate.shortLoop4Start = null;
              rowUpdate.shortLoop4End = null;
            } else if (slotKey === 'shortLoop5') {
              rowUpdate.shortLoop5Start = null;
              rowUpdate.shortLoop5End = null;
            }
          }
        }
      }
    }

    // 如果素材池与主视频源均为空，直接记录清理结果即可
    if (mediaPool.length === 0 && !hasAnySlotPool && !hasMainSource) {
      if (Object.keys(rowUpdate).length > 0) {
        updates[row.id] = rowUpdate;
      }
      continue;
    }

    // 2. 处理 1号主视频 (longVideo) 及行内已用素材去重集合
    const alreadyUsedInRow = new Set<string>();
    const currentMain = row.longVideo?.trim() || '';

    if (includeMainVideo && hasMainSource) {
      const shouldFillMain =
        mainVideoMode === 'shuffle_existing' || mode === 'overwrite' || !currentMain;
      if (shouldFillMain) {
        let pickedMain = '';
        if (shuffledExistingMains.length > 0) {
          pickedMain = shuffledExistingMains[rowIdx % shuffledExistingMains.length];
        } else if (mainDeck) {
          const [drawnMain] = mainDeck.drawDistinct(1, alreadyUsedInRow);
          pickedMain = drawnMain || '';
        }
        if (pickedMain) {
          rowUpdate.longVideo = pickedMain;
          alreadyUsedInRow.add(pickedMain);
        }
      } else if (currentMain) {
        alreadyUsedInRow.add(currentMain);
      }
    } else if (currentMain) {
      // 即使主视频不重新分配，也将已有主视频加入本行排重集合，防止副视频抽到与主视频相同的素材
      alreadyUsedInRow.add(currentMain);
    }

    // 3. 统计需要填入新素材的副视频槽位
    const slotsToFill: SubVideoSlotKey[] = [];

    for (const slotKey of requiredSlots) {
      const currentVal = row[slotKey]?.trim() || '';
      if (mode === 'fillEmptyOnly' && currentVal) {
        // 保留已有素材，并将其加入当前行的已用集合
        alreadyUsedInRow.add(currentVal);
      } else {
        slotsToFill.push(slotKey);
      }
    }

    if (slotsToFill.length > 0 && (mediaPool.length > 0 || hasAnySlotPool)) {
      if (hasAnySlotPool) {
        let chosenSlotGender: 'male' | 'female' | null = null;
        if (sameGenderPairing && requiredSlots.length === 2 && mediaGenderMap) {
          let lockedGender: 'male' | 'female' | null = null;
          if (mode === 'fillEmptyOnly') {
            for (const slotKey of requiredSlots) {
              const existing = row[slotKey]?.trim() || '';
              if (!existing) continue;
              const g = mediaGenderMap[existing];
              if (g === 'male' || g === 'female') {
                lockedGender = g;
                break;
              }
            }
          }
          // 检查该性别能否为本行全部待填槽位提供去重后的候选素材
          const canFillSlotsWithGender = (g: 'male' | 'female') => {
            const union = new Set<string>();
            for (const slotKey of slotsToFill) {
              const pool = slotGenderDecks[slotKey]
                ? g === 'male'
                  ? slotGenderDecks[slotKey]!.malePool
                  : slotGenderDecks[slotKey]!.femalePool
                : g === 'male'
                ? malePool
                : femalePool;
              const avail = pool.filter((p) => !alreadyUsedInRow.has(p));
              if (avail.length === 0) return false;
              avail.forEach((p) => union.add(p));
            }
            return union.size >= slotsToFill.length;
          };
          const maleOk = canFillSlotsWithGender('male');
          const femaleOk = canFillSlotsWithGender('female');
          if (lockedGender === 'male' && maleOk) {
            chosenSlotGender = 'male';
          } else if (lockedGender === 'female' && femaleOk) {
            chosenSlotGender = 'female';
          } else if (maleOk && femaleOk) {
            chosenSlotGender = nextPairGender;
            nextPairGender = nextPairGender === 'male' ? 'female' : 'male';
          } else if (maleOk) {
            chosenSlotGender = 'male';
          } else if (femaleOk) {
            chosenSlotGender = 'female';
          }
        }

        for (const slotKey of slotsToFill) {
          const genderDeck = chosenSlotGender
            ? slotGenderDecks[slotKey]
              ? chosenSlotGender === 'male'
                ? slotGenderDecks[slotKey]!.male
                : slotGenderDecks[slotKey]!.female
              : chosenSlotGender === 'male'
              ? maleDeck
              : femaleDeck
            : null;
          const sDeck = genderDeck || slotDecks[slotKey] || (mediaPool.length > 0 ? deck : null);
          if (sDeck) {
            const [picked] = sDeck.drawDistinct(1, alreadyUsedInRow);
            if (picked) {
              rowUpdate[slotKey] = picked;
              alreadyUsedInRow.add(picked);
            }
          }
        }
      } else if (mediaPool.length > 0) {
        let drawn: string[] | null = null;
        if (sameGenderPairing && requiredSlots.length === 2 && mediaGenderMap) {
          // 若是「仅填空白槽位」且同行已有副视频，优先沿用已有副视频的性别
          let lockedGender: 'male' | 'female' | null = null;
          if (mode === 'fillEmptyOnly') {
            for (const slotKey of requiredSlots) {
              const existing = row[slotKey]?.trim() || '';
              if (!existing) continue;
              const g = mediaGenderMap[existing];
              if (g === 'male' || g === 'female') {
                lockedGender = g;
                break;
              }
            }
          }

          const countAvailable = (pool: string[]) =>
            pool.reduce((acc, p) => (alreadyUsedInRow.has(p) ? acc : acc + 1), 0);
          const maleAvail = countAvailable(malePool);
          const femaleAvail = countAvailable(femalePool);
          const needed = slotsToFill.length;

          let chosenGender: 'male' | 'female' | null = null;
          if (lockedGender === 'male' && maleAvail >= needed) {
            chosenGender = 'male';
          } else if (lockedGender === 'female' && femaleAvail >= needed) {
            chosenGender = 'female';
          } else if (maleAvail >= needed && femaleAvail >= needed) {
            chosenGender = nextPairGender;
            nextPairGender = nextPairGender === 'male' ? 'female' : 'male';
          } else if (maleAvail >= needed) {
            chosenGender = 'male';
          } else if (femaleAvail >= needed) {
            chosenGender = 'female';
          }

          if (chosenGender === 'male' && maleDeck) {
            drawn = maleDeck.drawDistinct(needed, alreadyUsedInRow);
          } else if (chosenGender === 'female' && femaleDeck) {
            drawn = femaleDeck.drawDistinct(needed, alreadyUsedInRow);
          }
        }
        if (!drawn) {
          drawn = deck.drawDistinct(slotsToFill.length, alreadyUsedInRow);
        }
        slotsToFill.forEach((slotKey, idx) => {
          rowUpdate[slotKey] = drawn![idx] || '';
        });
      }
    }

    if (Object.keys(rowUpdate).length > 0) {
      updates[row.id] = rowUpdate;
    }
  }

  return updates;
}

/**
 * 布局模板选择项接口
 */
export type LayoutCategory = 'basic' | 'builtin_grid' | 'custom_grid';

export interface LayoutChoiceItem {
  id: string;
  category: LayoutCategory;
  name: string;
  description: string;
  layout: TabLayout;
  gridLayout?: GridNode | null;
  gridPresetId?: string | null;
  boundCanvasRatio?: CanvasRatio | null;
  windowEnabled?: boolean;
  windowY?: number | null;
  windowH?: number | null;
  bgSource?: 'main' | 'color' | null;
  bgColor?: string | null;
  subVideoSlotsNeeded: number;
}

/**
 * 获取系统内置的基础布局选项
 */
export function getBasicLayoutChoices(): LayoutChoiceItem[] {
  return [
    {
      id: 'basic:split2',
      category: 'basic',
      name: '上下双分屏',
      description: '经典垂直双分屏 (1主 + 1副)',
      layout: 'split2',
      gridLayout: null,
      subVideoSlotsNeeded: 1,
    },
    {
      id: 'basic:split3',
      category: 'basic',
      name: 'T型三分屏',
      description: '上方主视频 + 下方左右双副视频 (1主 + 2副)',
      layout: 'split3',
      gridLayout: null,
      subVideoSlotsNeeded: 2,
    },
    {
      id: 'basic:duet',
      category: 'basic',
      name: '左右对播并排',
      description: '中间视窗左右双列对播 (1主 + 1副)',
      layout: 'duet',
      gridLayout: null,
      subVideoSlotsNeeded: 1,
    },
    {
      id: 'basic:pip',
      category: 'basic',
      name: '小窗画中画合拍',
      description: '全屏主讲 + 右下角圆角悬浮副视频 (1主 + 1副)',
      layout: 'pip',
      gridLayout: null,
      subVideoSlotsNeeded: 1,
    },
  ];
}

/**
 * 获取系统内置的多宫格模板选项
 */
export function getBuiltinGridChoices(): LayoutChoiceItem[] {
  return BUILTIN_GRID_PRESETS.map((preset) => {
    const slots = getRequiredSubVideoSlots('grid', preset.tree);
    return {
      id: `builtin:${preset.id}`,
      category: 'builtin_grid',
      name: preset.name,
      description: preset.description || '自由切割多宫格',
      layout: 'grid',
      gridLayout: preset.tree,
      gridPresetId: preset.id,
      boundCanvasRatio: preset.canvasRatio ?? null,
      windowEnabled: preset.windowEnabled,
      windowY: preset.windowY ?? null,
      windowH: preset.windowH ?? null,
      bgSource: preset.bgSource ?? null,
      bgColor: preset.bgColor ?? null,
      subVideoSlotsNeeded: slots.length,
    };
  });
}

/**
 * 将用户自定义的宫格预设转为布局选项
 */
export function getCustomGridChoices(customPresets: GridPreset[] = []): LayoutChoiceItem[] {
  return customPresets.map((preset) => {
    const slots = getRequiredSubVideoSlots('grid', preset.tree);
    return {
      id: `custom:${preset.id}`,
      category: 'custom_grid',
      name: `⭐ ${preset.name}`,
      description: preset.description || '用户保存的自定义宫格预设',
      layout: 'grid',
      gridLayout: preset.tree,
      gridPresetId: preset.id,
      boundCanvasRatio: preset.canvasRatio ?? null,
      windowEnabled: preset.windowEnabled,
      windowY: preset.windowY ?? null,
      windowH: preset.windowH ?? null,
      bgSource: preset.bgSource ?? null,
      bgColor: preset.bgColor ?? null,
      subVideoSlotsNeeded: slots.length,
    };
  });
}

/**
 * 为批量布局与画幅混排计算单行更新补丁：
 * 优先级：followLayoutRatio && 布局绑定画幅 > autoSquareForDuet(对播1:1) > explicitRatio > 保持原画幅
 * 同时无损还原该布局预设绑定的 gridPresetId 与视窗留白参数。
 */
export function buildLayoutAssignRowPatch(
  choice: LayoutChoiceItem | null,
  opts: {
    explicitRatio?: CanvasRatio;
    followLayoutRatio?: boolean;
    autoSquareForDuet?: boolean;
    currentRatio?: CanvasRatio;
    currentLayout?: TabLayout;
    currentGridLayout?: GridNode | null;
    flipMainSub?: boolean;
  }
): Partial<Row> {
  const rowPatch: Partial<Row> = {};
  const followLayoutRatio = opts.followLayoutRatio !== false;

  const effectiveLayout: TabLayout = choice ? choice.layout : opts.currentLayout || 'split2';
  let effectiveGridLayout: GridNode | null = choice
    ? choice.gridLayout
      ? normalizeGridTree(choice.gridLayout)
      : null
    : opts.currentGridLayout || null;

  if (choice) {
    rowPatch.layout = choice.layout;
    rowPatch.gridLayout = effectiveGridLayout;
    rowPatch.gridPresetId = choice.layout === 'grid' ? choice.gridPresetId ?? null : null;
  }

  // 解析最终画布比例
  let targetRatio: CanvasRatio | undefined = opts.explicitRatio;
  if (opts.autoSquareForDuet && effectiveLayout === 'duet') {
    targetRatio = '1:1';
  }
  if (followLayoutRatio && choice?.boundCanvasRatio) {
    targetRatio = choice.boundCanvasRatio;
  }

  const finalRatio: CanvasRatio = targetRatio || opts.currentRatio || '9:16';
  const { width: targetW, height: targetH } = getCanvasDimensions(finalRatio);

  if (targetRatio) {
    rowPatch.canvasRatio = targetRatio;
    rowPatch.canvasWidth = null;
    rowPatch.canvasHeight = null;
    if (targetRatio === '1:1' && effectiveLayout === 'duet') {
      rowPatch.duetWindowY = 0;
      rowPatch.duetWindowH = 1080;
    } else if (targetRatio === '4:5' && effectiveLayout === 'duet') {
      rowPatch.duetWindowY = 135;
      rowPatch.duetWindowH = 1080;
    } else if (targetRatio === '9:16' && effectiveLayout === 'duet') {
      rowPatch.duetWindowY = 360;
      rowPatch.duetWindowH = 1080;
    } else if (targetRatio === '16:9' && effectiveLayout === 'duet') {
      rowPatch.duetWindowY = 0;
      rowPatch.duetWindowH = 1080;
    }
  }

  // 还原多格预设绑定的视窗留白配置
  if (choice && choice.layout === 'grid') {
    if (choice.windowEnabled === true) {
      const win =
        resolveGridWindow(choice.windowY, choice.windowH, targetH) ||
        defaultGridWindowForCanvas(targetW, targetH);
      rowPatch.gridWindowY = win.y;
      rowPatch.gridWindowH = win.h;
      if (choice.bgSource === 'color') {
        rowPatch.duetBgSource = 'color';
        rowPatch.duetBgColor = choice.bgColor || '#000000';
      } else if (choice.bgSource === 'main') {
        rowPatch.duetBgSource = 'main';
      }
    } else if (choice.windowEnabled === false) {
      rowPatch.gridWindowY = null;
      rowPatch.gridWindowH = null;
    }
  } else if (choice && choice.layout !== 'grid') {
    rowPatch.gridWindowY = null;
    rowPatch.gridWindowH = null;
  }

  // 主/副视频位置随机互换
  if (opts.flipMainSub !== undefined) {
    const shouldFlip = Boolean(opts.flipMainSub);
    if (effectiveLayout === 'split2' || effectiveLayout === 'split3') {
      rowPatch.longPosition = shouldFlip ? 'bottom' : 'top';
    } else if (effectiveLayout === 'duet') {
      rowPatch.duetSwapVideos = shouldFlip;
    } else if (effectiveLayout === 'pip') {
      rowPatch.pipSwapVideos = shouldFlip;
    } else if (effectiveLayout === 'grid' && effectiveGridLayout && shouldFlip) {
      effectiveGridLayout = flipGridTreeH(effectiveGridLayout);
      rowPatch.gridLayout = effectiveGridLayout;
    }
  }

  return rowPatch;
}

/**
 * 获取所有可用布局模板列表（基础 + 内置多格 + 自定义）
 */
export function getAllAvailableLayoutChoices(customPresets: GridPreset[] = []): LayoutChoiceItem[] {
  return [
    ...getBasicLayoutChoices(),
    ...getBuiltinGridChoices(),
    ...getCustomGridChoices(customPresets),
  ];
}

export type AssignAlgoMode = 'cycle' | 'shuffle' | 'random' | 'chunk';

/**
 * 生成布局分配序列
 */
export function generateLayoutSequence(
  selectedItems: LayoutChoiceItem[],
  count: number,
  algoMode: AssignAlgoMode,
  chunkSize: number = 5,
  rng: () => number = Math.random
): LayoutChoiceItem[] {
  if (selectedItems.length === 0 || count <= 0) return [];
  if (selectedItems.length === 1) {
    return Array.from({ length: count }, () => selectedItems[0]);
  }

  if (algoMode === 'cycle') {
    return Array.from({ length: count }, (_, i) => selectedItems[i % selectedItems.length]);
  }

  if (algoMode === 'shuffle') {
    // 均摊洗牌发牌
    const out: LayoutChoiceItem[] = [];
    while (out.length < count) {
      const batch = shuffleArray(selectedItems, rng);
      out.push(...batch);
    }
    return out.slice(0, count);
  }

  if (algoMode === 'random') {
    return Array.from({ length: count }, () => {
      const idx = Math.floor(rng() * selectedItems.length);
      return selectedItems[idx];
    });
  }

  if (algoMode === 'chunk') {
    const validChunk = Math.max(1, chunkSize);
    return Array.from({ length: count }, (_, i) => {
      const grp = Math.floor(i / validChunk);
      return selectedItems[grp % selectedItems.length];
    });
  }

  return Array.from({ length: count }, (_, i) => selectedItems[i % selectedItems.length]);
}

export const ALL_CANVAS_RATIOS: Array<{
  ratio: CanvasRatio;
  label: string;
  shortLabel: string;
  desc: string;
  icon: string;
}> = [
  { ratio: '9:16', label: '9:16 竖屏', shortLabel: '9:16', desc: '1080×1920 竖屏短视频', icon: '📱' },
  { ratio: '1:1', label: '1:1 方形', shortLabel: '1:1', desc: '1080×1080 对播/方图', icon: '🔲' },
  { ratio: '4:5', label: '4:5 信息流', shortLabel: '4:5', desc: '1080×1350 FB/IG 高屏占比', icon: '🖼️' },
  { ratio: '16:9', label: '16:9 横屏', shortLabel: '16:9', desc: '1920×1080 横版宽屏', icon: '🖥️' },
];

/**
 * 生成画布比例分配序列（支持单选统一比例或多选混排轮换）
 */
export function generateRatioSequence(
  selectedRatios: CanvasRatio[],
  count: number,
  algoMode: AssignAlgoMode,
  chunkSize: number = 5,
  rng: () => number = Math.random
): CanvasRatio[] {
  if (selectedRatios.length === 0 || count <= 0) return [];
  if (selectedRatios.length === 1) {
    return Array.from({ length: count }, () => selectedRatios[0]);
  }
  if (algoMode === 'cycle') {
    return Array.from({ length: count }, (_, i) => selectedRatios[i % selectedRatios.length]);
  }
  if (algoMode === 'shuffle') {
    const out: CanvasRatio[] = [];
    while (out.length < count) {
      out.push(...shuffleArray(selectedRatios, rng));
    }
    return out.slice(0, count);
  }
  if (algoMode === 'random') {
    return Array.from({ length: count }, () => selectedRatios[Math.floor(rng() * selectedRatios.length)]);
  }
  if (algoMode === 'chunk') {
    const validChunk = Math.max(1, chunkSize);
    return Array.from({ length: count }, (_, i) => {
      const grp = Math.floor(i / validChunk);
      return selectedRatios[grp % selectedRatios.length];
    });
  }
  return Array.from({ length: count }, (_, i) => selectedRatios[i % selectedRatios.length]);
}
