import { Layer, PhoneGroupPreset, Preset, Row, TextCardLayer, WaCardLayer } from './types.js';
import { getRowLayers } from './row-layers.js';
import { shuffleArray } from './cycle-assign.js';
import {
  applyUniformRichStyleToPlainText,
  extractUniformRichColor,
  hasInlineColorTags,
  splitRichLines,
} from './rich-runs.js';
import type { AssignAlgoMode } from './batch-assign.js';

/**
 * 匹配文本中的常见国际/本地电话号码（兼容 +1 555 010 0199、+1 (202) 555-0194、0044 7700 900077、3-4-4 分组数字等），
 * 同时避免误匹配四位年份（2026）、画幅比例（9:16）或颜色值（#38BDF8）。
 */
const PHONE_MATCH_RE =
  /(?:\+\d[\d\s\-().]{5,22}\d|\b00\d{1,3}[\s\-]\d[\d\s\-().]{5,20}\d|\b\d{2,4}[\s\-]\d{3,4}[\s\-]\d{3,5}(?:[\s\-]\d{2,4})?\b)/g;

const RICH_TAG_STRIP_RE = /\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]|<\/?c(?:\s+[^>]*)?>/gi;

/** 归一化号码字符串用于去重与匹配（仅保留 + 与数字） */
export function normalizePhoneKey(raw: string): string {
  return (raw || '').replace(/[^\d+]/g, '');
}

/** 清洗多行号码字符串，返回标签完整闭合的有效号码数组 */
export function parsePhoneLines(phones: string | null | undefined): string[] {
  if (!phones) return [];
  return splitRichLines(phones);
}

/** 上下对调号码组内多行号码顺序（保留各自颜色/加粗/字号等富文本标签） */
export function reversePhoneLines(phones: string | null | undefined): string {
  const lines = parsePhoneLines(phones);
  if (lines.length < 2) return phones || '';
  return [...lines].reverse().join('\n');
}

/** 从纯文本或富文本字符串中提取所有可见电话号码（去重，保持出现顺序） */
export function extractPhonesFromText(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const plain = raw.replace(RICH_TAG_STRIP_RE, ' ');
  PHONE_MATCH_RE.lastIndex = 0;
  const found: string[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = PHONE_MATCH_RE.exec(plain)) !== null) {
    const cleaned = m[0].trim().replace(/[.,;:!?。，；：]+$/, '');
    const key = normalizePhoneKey(cleaned);
    if (key.replace(/\+/g, '').length < 6) continue;
    if (!seen.has(key)) {
      seen.add(key);
      found.push(cleaned);
    }
  }
  return found;
}

/**
 * 原位替换富文本/普通文本中的手机号片段，严格保留外围的 BBCode 富文本标签（如 [size=130%][color=#EF4444][b]...[/b][/color][/size]）与前后引导文案。
 * 支持多号码按顺序替换（第 1 个号码替第 1 处，第 2 个号码替第 2 处，超出则回退第 1 个）。
 */
export function replacePhonesInRichText(
  raw: string,
  newPhones: string
): { text: string; replaced: boolean; count: number } {
  const targets = parsePhoneLines(newPhones);
  if (!raw || targets.length === 0) {
    return { text: raw, replaced: false, count: 0 };
  }

  // 把文本按 BBCode 标签与纯文本分段，仅对纯文本段做正则替换，绝对不破坏任何标签参数
  const parts = raw.split(/(\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]|<\/?c(?:\s+[^>]*)?>)/gi);
  let matchIdx = 0;
  let replacedCount = 0;

  const rebuilt = parts
    .map((part, i) => {
      // 奇数下标为标签本身，原样保留
      if (i % 2 === 1 || !part) return part;
      PHONE_MATCH_RE.lastIndex = 0;
      return part.replace(PHONE_MATCH_RE, (full) => {
        const digits = full.replace(/\D/g, '');
        if (digits.length < 6) return full;
        const nextPhone = targets[Math.min(matchIdx, targets.length - 1)];
        matchIdx++;
        replacedCount++;
        return nextPhone;
      });
    })
    .join('');

  return {
    text: rebuilt,
    replaced: replacedCount > 0,
    count: replacedCount,
  };
}

function splitInlineDualPhones(line: string): string[] {
  if (!line) return [];
  const parts: string[] = [];
  let buf = '';
  let bracketDepth = 0;
  let angleDepth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '[') {
      bracketDepth++;
      buf += ch;
      continue;
    }
    if (ch === ']' && bracketDepth > 0) {
      bracketDepth--;
      buf += ch;
      continue;
    }
    if (ch === '<') {
      angleDepth++;
      buf += ch;
      continue;
    }
    if (ch === '>' && angleDepth > 0) {
      angleDepth--;
      buf += ch;
      continue;
    }
    if (bracketDepth === 0 && angleDepth === 0) {
      if (ch === '|' || ch === '｜') {
        if (buf.trim()) parts.push(buf.trim());
        buf = '';
        continue;
      }
      if (ch === '/' && i > 0 && i < line.length - 1 && /\s/.test(line[i - 1]) && /\s/.test(line[i + 1])) {
        if (buf.trim()) parts.push(buf.trim());
        buf = '';
        continue;
      }
    }
    buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

/**
 * 解析临时手动输入的号码列表为可分配的号码组列表：
 * - 若包含空行分段：每个段落作为 1 组（支持双号/多号卡片）
 * - 否则每行作为 1 组；单行内若用 `|` 或 ` / ` 分隔（如 `+1 555 010 0101 | +1 555 010 0102`），自动拆成该组双号（绝不破坏 [/color] 富文本闭合标签）
 */
export function parseInlinePhoneGroups(raw: string): PhoneGroupPreset[] {
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];

  const hasBlankLine = /\r?\n\s*\r?\n/.test(trimmed);
  const rawBlocks = hasBlankLine
    ? trimmed.split(/\r?\n\s*\r?\n/)
    : trimmed.split(/\r?\n/);

  const groups: PhoneGroupPreset[] = [];
  rawBlocks.forEach((block, idx) => {
    const cleanLines = block
      .split(/\r?\n/)
      .flatMap((line) => (hasBlankLine ? [line] : splitInlineDualPhones(line)))
      .map((s) => s.trim())
      .filter(Boolean);
    if (cleanLines.length === 0) return;
    const phones = cleanLines.join('\n');
    const firstPlain = cleanLines[0].replace(RICH_TAG_STRIP_RE, '').trim() || cleanLines[0];
    const label =
      cleanLines.length > 1
        ? `临时双号组 #${idx + 1} (${firstPlain})`
        : firstPlain;
    groups.push({
      id: `inline-phone-${idx + 1}`,
      name: label,
      phones,
    });
  });

  return groups;
}

/** 生成号码组跨行分配序列（支持均摊洗牌 / 顺序轮替 / 独立真随机 / 每 N 行换一组） */
export function generatePhoneGroupSequence(
  groups: PhoneGroupPreset[],
  count: number,
  algoMode: AssignAlgoMode,
  chunkSize: number = 5,
  rng: () => number = Math.random
): PhoneGroupPreset[] {
  if (groups.length === 0 || count <= 0) return [];
  if (groups.length === 1) {
    return Array.from({ length: count }, () => groups[0]);
  }
  if (algoMode === 'cycle') {
    return Array.from({ length: count }, (_, i) => groups[i % groups.length]);
  }
  if (algoMode === 'shuffle') {
    const out: PhoneGroupPreset[] = [];
    while (out.length < count) {
      out.push(...shuffleArray(groups, rng));
    }
    return out.slice(0, count);
  }
  if (algoMode === 'random') {
    return Array.from({ length: count }, () => groups[Math.floor(rng() * groups.length)]);
  }
  if (algoMode === 'chunk') {
    const validChunk = Math.max(1, chunkSize);
    return Array.from({ length: count }, (_, i) => {
      const grp = Math.floor(i / validChunk);
      return groups[grp % groups.length];
    });
  }
  return Array.from({ length: count }, (_, i) => groups[i % groups.length]);
}

/**
 * 将指定号码组安全注入单行任务：
 * - 优先穿透 WA 邀约卡（waCard.phones）
 * - 同时穿透普通文字图层（textCard）中含有的手机号片段，严格保留富文本样式与前后文案
 * - 若该行原跟随预设模板（customLayers 为空），自动深拷贝落盘到该行 customLayers，绝不污染原预设模板
 */
export function applyPhoneGroupToRow(
  row: Row,
  presetLayers: Layer[] | undefined,
  group: Pick<PhoneGroupPreset, 'phones' | 'inviteText'>,
  opts?: { applyInviteText?: boolean }
): Partial<Row> | null {
  const phoneLines = parsePhoneLines(group.phones);
  if (phoneLines.length === 0) return null;
  const cleanPhones = phoneLines.join('\n');
  const nextInviteText = opts?.applyInviteText && group.inviteText?.trim() ? group.inviteText.trim() : null;

  const baseLayers = structuredClone(getRowLayers(row, presetLayers));
  const nextTexts: Record<string, string> = { ...(row.texts || { title: '', invite: '' }) };
  let layersChanged = false;
  let textsChanged = false;

  const nextLayers = baseLayers.map((layer) => {
    if (layer.type === 'waCard') {
      const wa = layer as WaCardLayer;
      const uniformPhoneColor = extractUniformRichColor(wa.phones);
      let nextPhones = cleanPhones;
      if (wa.phones && /\[(?:color|c|bg|mark|size|b|i|u|s)(?:=|\])|<c\s+/i.test(wa.phones)) {
        const uniformStyled = applyUniformRichStyleToPlainText(wa.phones, cleanPhones);
        if (uniformStyled !== cleanPhones) {
          nextPhones = uniformStyled;
        } else {
          const prevCount = parsePhoneLines(wa.phones).length;
          if (prevCount === phoneLines.length) {
            const replaced = replacePhonesInRichText(wa.phones, cleanPhones);
            if (replaced.replaced) nextPhones = replaced.text;
          }
        }
      }
      const updated: WaCardLayer = {
        ...wa,
        phones: nextPhones,
        ...(uniformPhoneColor ? { phoneColor: uniformPhoneColor } : {}),
      };
      if (nextInviteText) {
        const uniformTextColor = extractUniformRichColor(wa.defaultText);
        const styledInvite = hasInlineColorTags(nextInviteText)
          ? nextInviteText
          : applyUniformRichStyleToPlainText(wa.defaultText, nextInviteText);
        updated.defaultText = styledInvite;
        if (uniformTextColor && !hasInlineColorTags(nextInviteText)) {
          updated.textColor = uniformTextColor;
        }
        if (!wa.fixedText && wa.slot) {
          nextTexts[wa.slot] = styledInvite;
          textsChanged = true;
        }
      }
      layersChanged = true;
      return updated;
    }

    if (layer.type === 'textCard') {
      const tc = layer as TextCardLayer;
      const slotKey = tc.slot || 'title';
      const isInviteTextCard = slotKey === 'invite' || /邀约|号码|电话|whatsapp/i.test(tc.name || '');

      let updatedDefault = tc.defaultText || '';
      let layerMutated = false;

      if (updatedDefault) {
        const res = replacePhonesInRichText(updatedDefault, cleanPhones);
        if (res.replaced) {
          updatedDefault = res.text;
          layerMutated = true;
        } else if (isInviteTextCard && /^\+?\s*$/.test(updatedDefault.replace(RICH_TAG_STRIP_RE, '').trim())) {
          updatedDefault = cleanPhones;
          layerMutated = true;
        }
      }

      if (!tc.fixedText && nextTexts[slotKey]) {
        const resSlot = replacePhonesInRichText(nextTexts[slotKey], cleanPhones);
        if (resSlot.replaced) {
          nextTexts[slotKey] = resSlot.text;
          textsChanged = true;
          if (!layerMutated) {
            updatedDefault = resSlot.text;
            layerMutated = true;
          }
        }
      }

      if (layerMutated) {
        layersChanged = true;
        return { ...tc, defaultText: updatedDefault };
      }
    }

    return layer;
  });

  // 也检查 row.texts.invite 自身是否带有号码
  if (nextTexts.invite) {
    const resInv = replacePhonesInRichText(nextTexts.invite, cleanPhones);
    if (resInv.replaced) {
      nextTexts.invite = resInv.text;
      textsChanged = true;
    }
  }

  if (!layersChanged && !textsChanged) {
    return null;
  }

  return {
    ...(layersChanged ? { customLayers: nextLayers } : {}),
    ...(textsChanged ? { texts: nextTexts } : {}),
  };
}

export interface ScannedPhoneSummary {
  /** 最常见的原始展示格式，例如 '+1 555 010 0199' */
  displayPhone: string;
  /** 归一化号码键，例如 '+15550100199' */
  normalizedKey: string;
  /** 出现该号码的任务行数 */
  rowCount: number;
  /** 命中该号码的行 ID 列表 */
  rowIds: string[];
  /** 来源类型标签 */
  sources: Array<'waCard' | 'textCard' | 'invite'>;
}

/**
 * 扫描当前批次所有任务（含尚未独立化、仍跟随模板的行）中正在使用的全部手机号并聚合去重，
 * 供「批量查找替换」一键点选旧号码使用。
 */
export function scanBatchPhones(
  rows: Row[],
  presets: Preset[] = [],
  defaultPresetId?: string,
  selectedRowIds: string[] = [],
  scope: 'all' | 'selected' = 'all'
): ScannedPhoneSummary[] {
  const selectedSet = new Set(selectedRowIds);
  const presetMap = new Map(presets.map((p) => [p.id, p]));
  const fallbackPreset = presets[0];

  const agg = new Map<
    string,
    {
      displayCounts: Map<string, number>;
      rowIds: Set<string>;
      sources: Set<'waCard' | 'textCard' | 'invite'>;
    }
  >();

  const record = (phone: string, rowId: string, source: 'waCard' | 'textCard' | 'invite') => {
    const clean = phone.trim();
    const key = normalizePhoneKey(clean);
    if (key.replace(/\+/g, '').length < 6) return;
    let entry = agg.get(key);
    if (!entry) {
      entry = {
        displayCounts: new Map(),
        rowIds: new Set(),
        sources: new Set(),
      };
      agg.set(key, entry);
    }
    entry.displayCounts.set(clean, (entry.displayCounts.get(clean) || 0) + 1);
    entry.rowIds.add(rowId);
    entry.sources.add(source);
  };

  for (const row of rows) {
    if (scope === 'selected' && !selectedSet.has(row.id)) continue;

    // 1. row.texts.invite
    if (row.texts?.invite) {
      for (const p of extractPhonesFromText(row.texts.invite)) {
        record(p, row.id, 'invite');
      }
    }

    // 2. 实际生效的覆层列表（穿透模板行）
    const pid = row.presetId || defaultPresetId;
    const preset = (pid ? presetMap.get(pid) : undefined) || fallbackPreset;
    const layers = getRowLayers(row, preset?.layers);

    for (const layer of layers) {
      if (layer.type === 'waCard') {
        const wa = layer as WaCardLayer;
        if (wa.phones) {
          for (const line of parsePhoneLines(wa.phones)) {
            const extracted = extractPhonesFromText(line);
            if (extracted.length > 0) {
              extracted.forEach((p) => record(p, row.id, 'waCard'));
            } else if (normalizePhoneKey(line).replace(/\+/g, '').length >= 6) {
              record(line, row.id, 'waCard');
            }
          }
        }
        if (wa.defaultText) {
          for (const p of extractPhonesFromText(wa.defaultText)) {
            record(p, row.id, 'waCard');
          }
        }
      } else if (layer.type === 'textCard') {
        const tc = layer as TextCardLayer;
        const slotKey = tc.slot || 'title';
        const effectiveText =
          !tc.fixedText && row.texts?.[slotKey]?.trim()
            ? row.texts[slotKey]
            : tc.defaultText || '';
        if (effectiveText) {
          for (const p of extractPhonesFromText(effectiveText)) {
            record(p, row.id, 'textCard');
          }
        }
      }
    }
  }

  return Array.from(agg.entries())
    .map(([normalizedKey, entry]) => {
      let bestDisplay = normalizedKey;
      let bestCount = -1;
      for (const [disp, cnt] of entry.displayCounts.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestDisplay = disp;
        }
      }
      return {
        displayPhone: bestDisplay,
        normalizedKey,
        rowCount: entry.rowIds.size,
        rowIds: Array.from(entry.rowIds),
        sources: Array.from(entry.sources),
      };
    })
    .sort((a, b) => b.rowCount - a.rowCount || a.displayPhone.localeCompare(b.displayPhone));
}

/** 判断邀约卡 phones 字符串是否为空白占位（空字符串或仅含 `+` 等无有效数字） */
export function isBlankPhonePlaceholder(phones: string | null | undefined): boolean {
  const plain = String(phones || '')
    .replace(RICH_TAG_STRIP_RE, '')
    .trim();
  return plain.replace(/\D/g, '').length < 4;
}

/** 从当前行已有图层中提取真实有效的 WA 号码文本（去掉空/占位 `+`） */
export function extractExistingRowWaPhones(
  row: Row,
  currentPresetLayers: Layer[] | undefined
): string | null {
  const curLayers = getRowLayers(row, currentPresetLayers);
  for (const layer of curLayers) {
    if (layer.type !== 'waCard') continue;
    const wa = layer as WaCardLayer;
    if (!isBlankPhonePlaceholder(wa.phones)) {
      const lines = parsePhoneLines(wa.phones)
        .map((l) => l.replace(RICH_TAG_STRIP_RE, '').trim())
        .filter((l) => !isBlankPhonePlaceholder(l));
      if (lines.length > 0) return lines.join('\n');
    }
  }
  return null;
}

/**
 * 切换/套用新预设时保护本行已有号码：
 * 若目标预设的 WA 邀约卡为系统空白占位 (`+`)，且该行此前已有真实号码，则将原号码沿用到新预设卡片（同时保留新预设配色与富文本风格），
 * 避免切换模板把已配好的手机号意外洗白成 `+`。
 */
export function preserveExistingPhonesOnPresetSwitch(
  prevRow: Row,
  prevPresetLayers: Layer[] | undefined,
  nextTargetLayers: Layer[]
): { layers: Layer[]; preserved: boolean } {
  const hasBlankWa = nextTargetLayers.some(
    (l) => l.type === 'waCard' && isBlankPhonePlaceholder((l as WaCardLayer).phones)
  );
  if (!hasBlankWa) return { layers: nextTargetLayers, preserved: false };
  const existingPhones = extractExistingRowWaPhones(prevRow, prevPresetLayers);
  if (!existingPhones) return { layers: nextTargetLayers, preserved: false };

  let preserved = false;
  const nextLayers = structuredClone(nextTargetLayers).map((layer) => {
    if (layer.type !== 'waCard') return layer;
    const wa = layer as WaCardLayer;
    if (!isBlankPhonePlaceholder(wa.phones)) return layer;
    const uniformPhoneColor = extractUniformRichColor(wa.phones);
    const styled =
      wa.phones && /\[(?:color|c|bg|mark|size|b|i|u|s)(?:=|\])|<c\s+/i.test(wa.phones)
        ? applyUniformRichStyleToPlainText(wa.phones, existingPhones)
        : existingPhones;
    preserved = true;
    return {
      ...wa,
      phones: styled,
      ...(uniformPhoneColor ? { phoneColor: uniformPhoneColor } : {}),
    };
  });
  return { layers: nextLayers, preserved };
}
