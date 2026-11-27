/**
 * 素材循环分配与加权交错算法（源自 VideoKit）
 */

/**
 * 数组随机洗牌 (Fisher-Yates)
 */
export function shuffleArray<T>(arr: T[], rng: () => number = Math.random): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 加权交错序列生成（最大剩余份额法），当候选项数 >= 2 时保证相邻两个不重复
 * @param weights 权重数组（正数）
 * @param count 目标生成总条数
 * @returns 选中的索引序列
 */
export function generateCycleSequenceIndices(weights: number[], count: number): number[] {
  if (weights.length === 0 || count <= 0) return [];
  if (weights.length === 1) return new Array(count).fill(0);

  const totalWeight = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (totalWeight <= 0) {
    // 权重全为 0 时平分
    return Array.from({ length: count }, (_, i) => i % weights.length);
  }

  const seq: number[] = [];
  const remaining = weights.map((w, idx) => ({
    idx,
    rem: (Math.max(0, w) / totalWeight) * count,
  }));
  let lastIdx = -1;

  for (let i = 0; i < count; i++) {
    let best = -1;
    let bestRem = -Infinity;
    for (const r of remaining) {
      if (r.idx === lastIdx) continue;
      if (r.rem > bestRem) {
        bestRem = r.rem;
        best = r.idx;
      }
    }
    if (best === -1) best = remaining[0].idx;

    seq.push(best);
    const chosen = remaining.find((r) => r.idx === best);
    if (chosen) chosen.rem -= 1;
    lastIdx = best;
  }

  return seq;
}

/**
 * 加权交错分配元素
 */
export function generateCycleSequence<T>(items: T[], weights: number[], count: number): T[] {
  if (items.length === 0 || count <= 0) return [];
  const indices = generateCycleSequenceIndices(weights, count);
  return indices.map((idx) => items[idx]);
}

/**
 * 先用不重复随机序列（洗牌发牌）；用完一轮后再重新洗牌，保证素材均摊且每轮不重复
 */
export function shuffleAssign<T>(pool: T[], count: number, rng: () => number = Math.random): T[] {
  const uniquePool = Array.from(new Set(pool));
  if (uniquePool.length === 0 || count <= 0) return [];

  let deck = shuffleArray(uniquePool, rng);
  let cursor = 0;
  const result: T[] = [];

  for (let i = 0; i < count; i++) {
    if (cursor >= deck.length) {
      deck = shuffleArray(uniquePool, rng);
      cursor = 0;
    }
    result.push(deck[cursor++]);
  }

  return result;
}
