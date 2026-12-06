import { nanoid } from 'nanoid';
import { Layer, TextCardLayer, WaCardLayer } from './types.js';
import { detectSplitAnchorBias, layerAnchor } from './layout.js';

export interface GroupBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 获取指定 groupId 的全部成员图层 */
export function getGroupMembers(layers: Layer[], groupId?: string | null): Layer[] {
  if (!groupId || !Array.isArray(layers)) return [];
  return layers.filter((l) => l && l.groupId === groupId);
}

/** 判断某图层是否处于有效分组中（同组至少 2 个图层） */
export function isGroupedLayer(layers: Layer[], layer?: Layer | null): boolean {
  if (!layer?.groupId) return false;
  return getGroupMembers(layers, layer.groupId).length >= 2;
}

/** 计算一组图层的联合包围盒 */
export function getGroupBounds(members: Layer[]): GroupBounds | null {
  if (!Array.isArray(members) || members.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const m of members) {
    const x1 = Number(m.x) || 0;
    const y1 = Number(m.y) || 0;
    const x2 = x1 + Math.max(1, Number(m.w) || 0);
    const y2 = y1 + Math.max(1, Number(m.h) || 0);
    if (x1 < minX) minX = x1;
    if (y1 < minY) minY = y1;
    if (x2 > maxX) maxX = x2;
    if (y2 > maxY) maxY = y2;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return {
    x: Math.round(minX),
    y: Math.round(minY),
    w: Math.max(1, Math.round(maxX - minX)),
    h: Math.max(1, Math.round(maxY - minY)),
  };
}

/** 生成默认分组名称 */
export function buildDefaultGroupName(members: Layer[]): string {
  const names = members
    .slice(0, 2)
    .map((m) => (m.name || '').trim())
    .filter(Boolean);
  if (names.length === 0) return '素材组合';
  const joined = names.join(' + ');
  return members.length > 2 ? `${joined} 等${members.length}层` : joined;
}

/** 将选中的多个图层合并为同一个分组 */
export function groupLayersByIds(
  layers: Layer[],
  ids: string[],
  groupName?: string,
  idGen: () => string = () => nanoid(6)
): { layers: Layer[]; groupId: string } {
  const idSet = new Set(ids);
  const matched = layers.filter((l) => idSet.has(l.id));
  if (matched.length < 2) {
    return { layers, groupId: '' };
  }
  const groupId = `grp-${idGen()}`;
  const finalName = (groupName || '').trim() || buildDefaultGroupName(matched);
  const nextLayers = layers.map((l) =>
    idSet.has(l.id) ? { ...l, groupId, groupName: finalName } : l
  );
  return { layers: nextLayers, groupId };
}

/** 解除指定分组（保留所有图层） */
export function ungroupLayersByGroupId(layers: Layer[], groupId: string): Layer[] {
  if (!groupId) return layers;
  return layers.map((l) => {
    if (l.groupId !== groupId) return l;
    const { groupId: _gid, groupName: _gname, ...rest } = l;
    return rest as Layer;
  });
}

/** 重命名指定分组 */
export function renameLayerGroup(layers: Layer[], groupId: string, name: string): Layer[] {
  const trimmed = name.trim();
  if (!groupId || !trimmed) return layers;
  return layers.map((l) => (l.groupId === groupId ? { ...l, groupName: trimmed } : l));
}

/** 计算整组平移时各成员图层的增量补丁 */
export function buildGroupTranslatePatches(
  startMembers: Layer[],
  dx: number,
  dy: number,
  splitPx = 960
): Record<string, Record<string, any>> {
  const patches: Record<string, Record<string, any>> = {};
  for (const m of startMembers) {
    const newX = Math.round((Number(m.x) || 0) + dx);
    const newY = Math.round((Number(m.y) || 0) + dy);
    const patch: Record<string, any> = { x: newX, y: newY };
    if (layerAnchor(m) === 'split') {
      const newOffset = Math.round(newY + (Number(m.h) || 0) / 2 - splitPx);
      patch.anchor = 'split';
      patch.anchorOffsetY = newOffset;
      patch.anchorBias = detectSplitAnchorBias(newOffset);
    } else {
      patch.anchor = 'canvas';
      patch.anchorOffsetY = undefined;
    }
    patches[m.id] = patch;
  }
  return patches;
}

/**
 * 将分组内的全部图层作为一个刚体整体对齐到分屏中缝（保持组内各层相对间距不变）：
 * - 'above'：整组底边贴紧中缝上方（默认留 gap=12px）
 * - 'center'：整组联合包围盒中心正对中缝线
 * - 'below'：整组顶边贴紧中缝下方（默认留 gap=12px）
 * - 'offset'：整组中心落在 splitPx + offsetY
 * - 'canvas'：整组解除中缝跟随，保留当前渲染坐标
 */
export function buildGroupSplitAlignPatches(
  members: Layer[],
  mode: 'above' | 'center' | 'below' | 'offset' | 'canvas',
  options: { splitPx: number; offsetY?: number; gap?: number }
): Record<string, Record<string, any>> {
  const bounds = getGroupBounds(members);
  if (!bounds) return {};
  const splitPx = options.splitPx;

  if (mode === 'canvas') {
    const patches: Record<string, Record<string, any>> = {};
    for (const m of members) {
      patches[m.id] = {
        y: Math.round(Number(m.y) || 0),
        anchor: 'canvas',
        anchorOffsetY: undefined,
      };
    }
    return patches;
  }

  const gap = options.gap ?? 12;
  const curCenterY = bounds.y + bounds.h / 2;
  let targetCenterY = splitPx;
  if (mode === 'above') {
    targetCenterY = splitPx - gap - bounds.h / 2;
  } else if (mode === 'below') {
    targetCenterY = splitPx + gap + bounds.h / 2;
  } else if (mode === 'offset') {
    targetCenterY = splitPx + (options.offsetY ?? 0);
  }

  const dy = Math.round(targetCenterY - curCenterY);
  const patches: Record<string, Record<string, any>> = {};
  for (const m of members) {
    const newY = Math.round((Number(m.y) || 0) + dy);
    const newOffset = Math.round(newY + (Number(m.h) || 0) / 2 - splitPx);
    patches[m.id] = {
      y: newY,
      anchor: 'split',
      anchorOffsetY: newOffset,
      anchorBias: detectSplitAnchorBias(newOffset),
    };
  }
  return patches;
}

/** 将分组作为一个刚体整体移动到目标画布中心坐标 (cx, cy)，保持组内相对位置不变 */
export function buildGroupCenterPositionPatches(
  members: Layer[],
  target: { cx?: number; cy?: number },
  options: { canvasW: number; canvasH: number; splitPx: number }
): Record<string, Record<string, any>> {
  const bounds = getGroupBounds(members);
  if (!bounds) return {};
  const curCx = bounds.x + bounds.w / 2 - options.canvasW / 2;
  const curCy = bounds.y + bounds.h / 2 - options.canvasH / 2;
  const dx = target.cx !== undefined ? Math.round(target.cx - curCx) : 0;
  const dy = target.cy !== undefined ? Math.round(target.cy - curCy) : 0;
  return buildGroupTranslatePatches(members, dx, dy, options.splitPx);
}

/** 计算整组缩放时各成员图层的增量补丁（位置、宽高及文字/邀约卡字号同步等比缩放） */
export function buildGroupScalePatches(
  startMembers: Layer[],
  startBounds: GroupBounds,
  nextBounds: GroupBounds,
  splitPx = 960
): Record<string, Record<string, any>> {
  const baseW = Math.max(1, startBounds.w);
  const baseH = Math.max(1, startBounds.h);
  const sx = nextBounds.w / baseW;
  const sy = nextBounds.h / baseH;
  const f = (sx + sy) / 2;

  const patches: Record<string, Record<string, any>> = {};
  for (const m of startMembers) {
    const mW = Math.max(1, Number(m.w) || 0);
    const mH = Math.max(1, Number(m.h) || 0);
    const newX = Math.round(nextBounds.x + (m.x - startBounds.x) * sx);
    const newY = Math.round(nextBounds.y + (m.y - startBounds.y) * sy);
    const newW = Math.max(20, Math.round(mW * sx));
    const newH = Math.max(20, Math.round(mH * sy));

    const patch: Record<string, any> = {
      x: newX,
      y: newY,
      w: newW,
      h: newH,
    };

    if (m.type === 'textCard') {
      const tc = m as TextCardLayer;
      if (tc.font) {
        patch.font = {
          ...tc.font,
          size: Math.max(12, Math.min(260, Math.round((tc.font.size || 52) * f))),
        };
      }
      if (typeof tc.radius === 'number') {
        patch.radius = Math.max(0, Math.round(tc.radius * f));
      }
      if (typeof tc.paddingX === 'number') {
        patch.paddingX = Math.max(0, Math.round(tc.paddingX * f));
      }
      if (typeof tc.paddingY === 'number') {
        patch.paddingY = Math.max(0, Math.round(tc.paddingY * f));
      }
    } else if (m.type === 'waCard') {
      const wa = m as WaCardLayer;
      patch.phoneSize = Math.max(12, Math.min(220, Math.round((wa.phoneSize || 42) * f)));
      patch.textSize = Math.max(10, Math.min(180, Math.round((wa.textSize || 28) * f)));
    }

    if (layerAnchor(m) === 'split') {
      const newOffset = Math.round(newY + newH / 2 - splitPx);
      patch.anchor = 'split';
      patch.anchorOffsetY = newOffset;
      patch.anchorBias = detectSplitAnchorBias(newOffset);
    } else {
      patch.anchor = 'canvas';
      patch.anchorOffsetY = undefined;
    }

    patches[m.id] = patch;
  }
  return patches;
}

function buildUniqueCopyName(baseName: string, existingNames: Set<string>): string {
  const cleanBase = (baseName || '图层').trim().replace(/\s*\(副本(?:\s*\d+)?\)$/, '') || '图层';
  let candidate = `${cleanBase} (副本)`;
  if (!existingNames.has(candidate)) {
    existingNames.add(candidate);
    return candidate;
  }
  let idx = 2;
  while (existingNames.has(`${cleanBase} (副本 ${idx})`)) {
    idx++;
  }
  candidate = `${cleanBase} (副本 ${idx})`;
  existingNames.add(candidate);
  return candidate;
}

function detachClonedTextSlot(
  copy: any,
  occupiedSlots: Set<string>,
  sourceTexts: Record<string, string> | undefined,
  forceDetach: boolean,
  idGen: () => string
): void {
  if (copy.type !== 'textCard' && copy.type !== 'waCard') return;
  const curSlot = typeof copy.slot === 'string' && copy.slot.trim() ? copy.slot.trim() : copy.type === 'waCard' ? 'invite' : 'title';
  // 先快照来源行当前展示文案，确保解绑后保留用户看到的实际文字而不是模板占位符
  if (!copy.fixedText && sourceTexts && typeof sourceTexts[curSlot] === 'string' && sourceTexts[curSlot].trim() !== '') {
    copy.defaultText = sourceTexts[curSlot];
  }
  if (forceDetach || (!copy.fixedText && occupiedSlots.has(curSlot))) {
    copy.fixedText = true;
    copy.slot = `${copy.type === 'waCard' ? 'wa' : 'text'}_${idGen()}`;
  } else if (!copy.fixedText) {
    occupiedSlots.add(curSlot);
  }
}

/**
 * 复制单个图层为完全独立的副本：
 * - 深拷贝全部样式字段（零对象引用共享）
 * - 生成全新唯一 id，并解除原有 groupId 分组联动
 * - 对文字卡 / WA 邀约卡自动快照当前文案并解绑行槽位（fixedText=true + 独立 slot），修改文字/富文本/样式互不干扰
 */
export function duplicateSingleLayer(
  target: Layer,
  existingLayers: Layer[] = [],
  options?: {
    canvasH?: number;
    dx?: number;
    dy?: number;
    sourceTexts?: Record<string, string> | null;
    idGen?: () => string;
  }
): Layer {
  const idGen = options?.idGen || (() => nanoid(6));
  const canvasH = options?.canvasH ?? 1920;
  const dx = options?.dx ?? 0;
  const dy = options?.dy ?? 40;
  const existingNames = new Set(existingLayers.map((l) => (l.name || '').trim()).filter(Boolean));
  const occupiedSlots = new Set<string>();
  for (const l of existingLayers) {
    if ((l.type === 'textCard' || l.type === 'waCard') && !l.fixedText && l.slot) {
      occupiedSlots.add(l.slot);
    }
  }

  const copy = structuredClone(target) as any;
  copy.id = `layer-${idGen()}`;
  copy.name = buildUniqueCopyName(target.name || '图层', existingNames);
  delete copy.groupId;
  delete copy.groupName;

  copy.x = Math.round((Number(copy.x) || 0) + dx);
  copy.y = Math.min(Math.max(0, canvasH - 60), Math.round((Number(copy.y) || 0) + dy));
  if (layerAnchor(copy) === 'split' && dy !== 0) {
    copy.anchor = 'split';
    const curOff =
      typeof copy.anchorOffsetY === 'number'
        ? copy.anchorOffsetY
        : copy.anchorBias === 'above'
        ? -Math.round((Number(copy.h) || 100) / 2 + 12)
        : copy.anchorBias === 'below'
        ? Math.round((Number(copy.h) || 100) / 2 + 12)
        : 0;
    copy.anchorOffsetY = Math.round(curOff + dy);
    copy.anchorBias = detectSplitAnchorBias(copy.anchorOffsetY);
  }

  detachClonedTextSlot(copy, occupiedSlots, options?.sourceTexts || undefined, true, idGen);
  return copy as Layer;
}

/** 克隆一组图层准备插入目标任务（重新生成唯一图层 ID，≥2 层时绑定同一新 groupId，并自动防止文案槽位冲突） */
export function cloneLayersForInsert(
  sourceLayers: Layer[],
  groupName?: string,
  options?: {
    dx?: number;
    dy?: number;
    idGen?: () => string;
    existingLayers?: Layer[];
    sourceTexts?: Record<string, string> | null;
    /** 同行复制粘贴或整组复制时强制解绑文案槽位，避免与原图层共用 row.texts[slot] */
    alwaysDetachSlots?: boolean;
  }
): Layer[] {
  const idGen = options?.idGen || (() => nanoid(6));
  const dx = options?.dx || 0;
  const dy = options?.dy || 0;
  const shouldGroup = sourceLayers.length >= 2;
  const newGroupId = shouldGroup ? `grp-${idGen()}` : undefined;
  const resolvedGroupName = shouldGroup
    ? (groupName || '').trim() ||
      sourceLayers.find((l) => l.groupName)?.groupName ||
      buildDefaultGroupName(sourceLayers)
    : undefined;

  const existingLayers = options?.existingLayers || [];
  const existingNames = new Set(existingLayers.map((l) => (l.name || '').trim()).filter(Boolean));
  const occupiedSlots = new Set<string>();
  for (const l of existingLayers) {
    if ((l.type === 'textCard' || l.type === 'waCard') && !l.fixedText && l.slot) {
      occupiedSlots.add(l.slot);
    }
  }

  return sourceLayers.map((raw) => {
    const copy = structuredClone(raw) as any;
    copy.id = `layer-${idGen()}`;
    if (options?.alwaysDetachSlots && copy.name && existingNames.has(String(copy.name).trim())) {
      copy.name = buildUniqueCopyName(copy.name, existingNames);
    }
    copy.x = Math.round((Number(copy.x) || 0) + dx);
    copy.y = Math.round((Number(copy.y) || 0) + dy);
    if (layerAnchor(copy) === 'split' && dy !== 0) {
      copy.anchorOffsetY = Math.round((Number(copy.anchorOffsetY) || 0) + dy);
      copy.anchorBias = detectSplitAnchorBias(copy.anchorOffsetY);
    }
    if (shouldGroup && newGroupId) {
      copy.groupId = newGroupId;
      copy.groupName = resolvedGroupName;
    } else {
      delete copy.groupId;
      delete copy.groupName;
    }
    detachClonedTextSlot(
      copy,
      occupiedSlots,
      options?.sourceTexts || undefined,
      Boolean(options?.alwaysDetachSlots),
      idGen
    );
    return copy as Layer;
  });
}
