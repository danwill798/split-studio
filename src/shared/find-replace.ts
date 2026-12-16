import { Row, Layer, Preset, TextCardLayer, WaCardLayer } from './types.js';
import { cleanTitleFromFilename } from './naming.js';
import { getRowLayers } from './row-layers.js';
import { resolveWaContent } from './wa-card.js';

export type FindReplaceTargetField = 'all' | 'invite' | 'title' | 'exportName' | 'media';
export type FindReplaceTargetRows = 'all' | 'selected';

export interface FindReplaceOptions {
  query: string;
  replacement: string;
  targetField: FindReplaceTargetField;
  targetRows: FindReplaceTargetRows;
  matchCase?: boolean;
  exactWord?: boolean;
  fuzzyPhone?: boolean; // 忽略空格、横杠智能匹配电话号码
  useRegex?: boolean;
}

export interface MatchOccurrence {
  rowId: string;
  rowIndex: number; // 1-based table display index
  fieldKey: string;
  fieldLabel: string;
  oldValue: string;
  newValue: string;
  matchedSnippet: string;
}

/**
 * 构造用于匹配的正则表达式
 */
export function buildSearchRegex(options: FindReplaceOptions): RegExp | null {
  const { query, matchCase = false, exactWord = false, fuzzyPhone = false, useRegex = false } = options;
  if (!query || query.trim() === '') return null;

  const flags = matchCase ? 'g' : 'gi';

  if (useRegex) {
    try {
      return new RegExp(query, flags);
    } catch {
      return null;
    }
  }

  if (fuzzyPhone) {
    // 提取纯数字和 + 号
    const cleanDigits = query.replace(/[^\d+]/g, '');
    if (cleanDigits.length >= 3) {
      // 允许字符之间有任意空格、横杠或点号
      const parts = cleanDigits.split('').map((ch) => {
        if (ch === '+') return '\\+';
        return ch;
      });
      const pattern = parts.join('[\\s\\-\\.]*');
      return new RegExp(exactWord ? `\\b${pattern}\\b` : pattern, flags);
    }
  }

  // 转义正则特殊字符
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const finalPattern = exactWord ? `\\b${escaped}\\b` : escaped;
  return new RegExp(finalPattern, flags);
}

const RICH_TAG_SEGMENT_RE =
  /(\[\/?(?:color|c|bg|mark|size|icon|b|i|u|s)(?:=[^\]]*)?\]|<\/?c(?:\s+[^>]*)?>)/gi;

/**
 * 在文本中查找并替换所有匹配项（跳过 BBCode / HTML 富文本标签本身，仅替换可见文字片段）
 */
export function replaceInString(
  text: string,
  regex: RegExp,
  replacement: string
): { replaced: string; hasMatch: boolean; count: number } {
  if (!text) return { replaced: text, hasMatch: false, count: 0 };
  if (!/[\[<]/.test(text)) {
    let matchCount = 0;
    regex.lastIndex = 0;
    const matches = text.match(regex);
    if (matches) matchCount = matches.length;
    regex.lastIndex = 0;
    const replaced = text.replace(regex, replacement);
    return { replaced, hasMatch: matchCount > 0, count: matchCount };
  }

  let totalCount = 0;
  const parts = text.split(RICH_TAG_SEGMENT_RE);
  const rebuilt = parts
    .map((part, idx) => {
      // 奇数下标为标签本身，原样保留不破坏
      if (idx % 2 === 1 || !part) return part;
      regex.lastIndex = 0;
      const matches = part.match(regex);
      if (matches) totalCount += matches.length;
      regex.lastIndex = 0;
      return part.replace(regex, replacement);
    })
    .join('');

  return { replaced: rebuilt, hasMatch: totalCount > 0, count: totalCount };
}

function resolveEffectiveLayersForFind(
  row: Row,
  presets?: Preset[],
  defaultPresetId?: string
): { layers: Layer[]; fromPreset: boolean } {
  if (Array.isArray(row.customLayers)) {
    return { layers: row.customLayers, fromPreset: false };
  }
  if (!presets || presets.length === 0) {
    return { layers: [], fromPreset: false };
  }
  const pid = row.presetId || defaultPresetId;
  const preset = (pid ? presets.find((p) => p.id === pid) : undefined) || presets[0];
  return {
    layers: getRowLayers(row, preset?.layers),
    fromPreset: true,
  };
}

function shouldCheckLayerDefaultText(
  textCard: TextCardLayer | WaCardLayer,
  row: Row,
  options: FindReplaceOptions
): boolean {
  if (!textCard.defaultText) return false;
  // 若图层未锁定且行槽位已有显式值：
  // - 普通 textCard：整段走 row.texts[slot]
  // - waCard：当 row.texts[slot] 里只有号码行没有文案行时，resolveWaContent 仍显示 defaultText！
  const slotVal = !textCard.fixedText && textCard.slot ? row.texts?.[textCard.slot] : '';
  let defaultIsEffective = Boolean(textCard.fixedText) || !slotVal || !String(slotVal).trim();
  if (!defaultIsEffective && textCard.type === 'waCard' && slotVal) {
    const resolved = resolveWaContent(textCard, String(slotVal));
    if (resolved.body === (textCard.defaultText || '').trim()) {
      defaultIsEffective = true;
    }
  }
  if (!defaultIsEffective) return false;

  const isTitleSlot = textCard.slot === 'title' || (textCard.name || '').includes('标题');
  const isInviteSlot = textCard.slot === 'invite' || (textCard.name || '').includes('邀约');

  if (options.targetField === 'all') return true;
  if (options.targetField === 'title') return isTitleSlot;
  if (options.targetField === 'invite') {
    // 号码/邀约检索模式下：除标题槽位外，也穿透所有普通文字图层（如「文本图层 4」里写的手机号）
    if (isInviteSlot) return true;
    const isPhoneLikeQuery =
      Boolean(options.fuzzyPhone) && options.query.replace(/[^\d]/g, '').length >= 3;
    return !isTitleSlot || isPhoneLikeQuery;
  }
  return false;
}

/**
 * 预览查找匹配结果清单
 */
export function previewFindMatches(
  rows: Row[],
  options: FindReplaceOptions,
  selectedRowIds: string[] = [],
  presets?: Preset[],
  defaultPresetId?: string
): MatchOccurrence[] {
  const regex = buildSearchRegex(options);
  if (!regex) return [];

  const results: MatchOccurrence[] = [];
  const selectedSet = new Set(selectedRowIds);

  rows.forEach((row, idx) => {
    // 过滤行范围
    if (options.targetRows === 'selected' && !selectedSet.has(row.id)) {
      return;
    }

    const rowIndex = idx + 1;

    // 1. 检查导出命名
    if (options.targetField === 'all' || options.targetField === 'exportName') {
      if (row.exportName) {
        const { replaced, hasMatch } = replaceInString(row.exportName, regex, options.replacement);
        if (hasMatch) {
          results.push({
            rowId: row.id,
            rowIndex,
            fieldKey: 'exportName',
            fieldLabel: '导出命名',
            oldValue: row.exportName,
            newValue: replaced,
            matchedSnippet: `${row.exportName}  ➔  ${replaced}`,
          });
        }
      }
    }

    // 2. 检查标题文案
    if (options.targetField === 'all' || options.targetField === 'title') {
      const titleText = row.texts?.title || '';
      if (titleText) {
        const { replaced, hasMatch } = replaceInString(titleText, regex, options.replacement);
        if (hasMatch) {
          results.push({
            rowId: row.id,
            rowIndex,
            fieldKey: 'text:title',
            fieldLabel: '💬 标题文案',
            oldValue: titleText,
            newValue: replaced,
            matchedSnippet: `${titleText.slice(0, 30)}...  ➔  ${replaced.slice(0, 30)}...`,
          });
        }
      }
    }

    // 3. 检查邀请文案 / 电话号码
    if (options.targetField === 'all' || options.targetField === 'invite') {
      const inviteText = row.texts?.invite || '';
      if (inviteText) {
        const { replaced, hasMatch } = replaceInString(inviteText, regex, options.replacement);
        if (hasMatch) {
          results.push({
            rowId: row.id,
            rowIndex,
            fieldKey: 'text:invite',
            fieldLabel: '💬 邀请文案',
            oldValue: inviteText,
            newValue: replaced,
            matchedSnippet: `${inviteText.replace(/\n/g, ' ')}  ➔  ${replaced.replace(/\n/g, ' ')}`,
          });
        }
      }
    }

    // 4. 如果是搜索全部字段，还检查其它动态槽位
    if (options.targetField === 'all' && row.texts) {
      for (const [slotKey, val] of Object.entries(row.texts)) {
        if (slotKey === 'title' || slotKey === 'invite' || !val) continue;
        const textVal = String(val);
        const { replaced, hasMatch } = replaceInString(textVal, regex, options.replacement);
        if (hasMatch) {
          results.push({
            rowId: row.id,
            rowIndex,
            fieldKey: `text:${slotKey}`,
            fieldLabel: `💬 ${slotKey}文案`,
            oldValue: textVal,
            newValue: replaced,
            matchedSnippet: `${textVal}  ➔  ${replaced}`,
          });
        }
      }
    }

    // 5. 穿透检查图层（支持独立 customLayers 与尚未独立化的模板层）内置的 WA 卡片号码与文本
    const { layers: effectiveLayers, fromPreset } = resolveEffectiveLayersForFind(
      row,
      presets,
      defaultPresetId
    );
    if (effectiveLayers.length > 0) {
      effectiveLayers.forEach((layer: Layer) => {
        if (layer.type === 'textCard' || layer.type === 'waCard') {
          const textCard = layer as TextCardLayer | WaCardLayer;
          const presetTag = fromPreset ? ' · 模板层' : '';

          // 穿透检查 WA 邀约卡号码 (关键功能点：只换手机号时彻底更新图层内部数据)
          if (
            layer.type === 'waCard' &&
            (options.targetField === 'all' || options.targetField === 'invite') &&
            layer.phones
          ) {
            const { replaced, hasMatch } = replaceInString(layer.phones, regex, options.replacement);
            if (hasMatch) {
              results.push({
                rowId: row.id,
                rowIndex,
                fieldKey: `layer:${layer.id}:phones`,
                fieldLabel: `📇 邀约卡号码 [${layer.name || 'WA邀约卡'}${presetTag}]`,
                oldValue: layer.phones,
                newValue: replaced,
                matchedSnippet: `${layer.phones.replace(/\n/g, ' / ')}  ➔  ${replaced.replace(/\n/g, ' / ')}`,
              });
            }
          }

          // 穿透检查固定文案或生效中的 defaultText（含普通文本图层里的手机号）
          if (shouldCheckLayerDefaultText(textCard, row, options)) {
            const { replaced, hasMatch } = replaceInString(
              textCard.defaultText,
              regex,
              options.replacement
            );
            if (hasMatch) {
              results.push({
                rowId: row.id,
                rowIndex,
                fieldKey: `layer:${layer.id}:text`,
                fieldLabel: `📇 图层文案 [${layer.name || '文本'}${presetTag}]`,
                oldValue: textCard.defaultText,
                newValue: replaced,
                matchedSnippet: `${textCard.defaultText}  ➔  ${replaced}`,
              });
            }
          }
        }
      });
    }

    // 6. 检查视频与素材文件路径
    if (options.targetField === 'all' || options.targetField === 'media') {
      const MEDIA_NAMES: Record<string, string> = {
        longVideo: '🎬 1号主视频',
        shortLoop: '🔁 2号副视频',
        shortLoopRight: '🎬 3号副视频',
        shortLoop3: '🎬 4号副视频',
        shortLoop4: '🎬 5号副视频',
        shortLoop5: '🎬 6号副视频',
        shortLoop6: '🎬 7号副视频',
        shortLoop7: '🎬 8号副视频',
        shortLoop8: '🎬 9号副视频',
        shortLoop9: '🎬 10号副视频',
        shortIntro: '⏳ 前置开场',
        shortOutro: '🏁 后置收尾',
        bgm: '🎵 BGM配乐',
      };
      for (const [colKey, colLabel] of Object.entries(MEDIA_NAMES)) {
        const val = (row as any)[colKey];
        if (typeof val === 'string' && val.trim()) {
          const { replaced, hasMatch } = replaceInString(val, regex, options.replacement);
          if (hasMatch) {
            results.push({
              rowId: row.id,
              rowIndex,
              fieldKey: colKey,
              fieldLabel: colLabel,
              oldValue: val,
              newValue: replaced,
              matchedSnippet: `${val}  ➔  ${replaced}`,
            });
          }
        }
      }
    }
  });

  return results;
}

/**
 * 执行批量查找与替换
 * 返回替换后的全新 rows 数组、修改项总数，并保留上一版本备份用于撤销
 */
export function executeFindReplace(
  rows: Row[],
  options: FindReplaceOptions,
  selectedRowIds: string[] = [],
  presets?: Preset[],
  defaultPresetId?: string
): { updatedRows: Row[]; count: number; affectedRows: number } {
  const regex = buildSearchRegex(options);
  if (!regex) return { updatedRows: rows, count: 0, affectedRows: 0 };

  const selectedSet = new Set(selectedRowIds);
  let totalMatchCount = 0;
  let affectedRowCount = 0;

  const updatedRows = rows.map((row) => {
    // 过滤行范围
    if (options.targetRows === 'selected' && !selectedSet.has(row.id)) {
      return row;
    }

    let rowChanged = false;
    let newExportName = row.exportName;
    const newTexts = { ...row.texts };
    let newCustomLayers = row.customLayers ? [...row.customLayers] : undefined;

    // 1. 替换导出命名
    if ((options.targetField === 'all' || options.targetField === 'exportName') && newExportName) {
      const { replaced, count } = replaceInString(newExportName, regex, options.replacement);
      if (count > 0) {
        newExportName = replaced;
        totalMatchCount += count;
        rowChanged = true;
      }
    }

    // 2. 替换标题文案
    if ((options.targetField === 'all' || options.targetField === 'title') && newTexts.title) {
      const { replaced, count } = replaceInString(newTexts.title, regex, options.replacement);
      if (count > 0) {
        newTexts.title = replaced;
        totalMatchCount += count;
        rowChanged = true;
      }
    }

    // 3. 替换邀请文案
    if ((options.targetField === 'all' || options.targetField === 'invite') && newTexts.invite) {
      const { replaced, count } = replaceInString(newTexts.invite, regex, options.replacement);
      if (count > 0) {
        newTexts.invite = replaced;
        totalMatchCount += count;
        rowChanged = true;
      }
    }

    // 4. 替换其它动态槽位
    if (options.targetField === 'all') {
      for (const [slotKey, val] of Object.entries(newTexts)) {
        if (slotKey === 'title' || slotKey === 'invite' || !val) continue;
        const textVal = String(val);
        const { replaced, count } = replaceInString(textVal, regex, options.replacement);
        if (count > 0) {
          newTexts[slotKey] = replaced;
          totalMatchCount += count;
          rowChanged = true;
        }
      }
    }

    // 5. 穿透替换图层内部的 WA 卡片号码与文本（若命中模板层则自动深拷贝落盘到该行 customLayers，不污染原预设）
    const { layers: effectiveLayers } = resolveEffectiveLayersForFind(
      row,
      presets,
      defaultPresetId
    );
    if (effectiveLayers.length > 0) {
      let layersChanged = false;
      const mappedLayers = effectiveLayers.map((rawLayer) => {
        const layer = structuredClone(rawLayer);
        if (layer.type !== 'textCard' && layer.type !== 'waCard') return layer;
        const textCard = layer as TextCardLayer | WaCardLayer;
        let layerModified = false;
        let updatedPhones = layer.type === 'waCard' ? layer.phones : undefined;
        let updatedDefaultText = textCard.defaultText;

        // 替换 WA 邀约卡号码
        if (
          (options.targetField === 'all' || options.targetField === 'invite') &&
          updatedPhones
        ) {
          const { replaced, count } = replaceInString(updatedPhones, regex, options.replacement);
          if (count > 0) {
            updatedPhones = replaced;
            totalMatchCount += count;
            layerModified = true;
          }
        }

        // 替换固定文案或生效中的 defaultText（含普通文本图层里的手机号）
        if (shouldCheckLayerDefaultText(textCard, row, options)) {
          const { replaced, count } = replaceInString(
            updatedDefaultText,
            regex,
            options.replacement
          );
          if (count > 0) {
            updatedDefaultText = replaced;
            totalMatchCount += count;
            layerModified = true;
          }
        }

        if (layerModified) {
          layersChanged = true;
          return layer.type === 'waCard'
            ? { ...layer, phones: updatedPhones ?? layer.phones, defaultText: updatedDefaultText }
            : { ...layer, defaultText: updatedDefaultText };
        }
        return layer;
      });

      if (layersChanged) {
        newCustomLayers = mappedLayers;
        rowChanged = true;
      }
    }

    // 6. 替换视频与素材文件路径
    const updatedMedia: Record<string, string> = {};
    if (options.targetField === 'all' || options.targetField === 'media') {
      const MEDIA_KEYS = ['longVideo', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortLoop6', 'shortLoop7', 'shortLoop8', 'shortLoop9', 'shortIntro', 'shortOutro', 'bgm'];
      for (const col of MEDIA_KEYS) {
        const val = (row as any)[col];
        if (typeof val === 'string' && val.trim()) {
          const { replaced, count } = replaceInString(val, regex, options.replacement);
          if (count > 0) {
            updatedMedia[col] = replaced;
            totalMatchCount += count;
            rowChanged = true;
            if (col === 'longVideo') {
              const base = replaced.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '';
              const clean = cleanTitleFromFilename(replaced) || base;
              if (clean) {
                if (!newExportName) newExportName = clean;
                if (!newTexts.title) newTexts.title = clean;
              }
            }
          }
        }
      }
    }

    if (rowChanged) {
      affectedRowCount++;
      const res: Row = {
        ...row,
        ...updatedMedia,
        exportName: newExportName,
        texts: newTexts,
        customLayers: newCustomLayers,
      };
      if (updatedMedia.longVideo) {
        res.duration = null;
      }
      if ((updatedMedia.shortIntro || updatedMedia.shortOutro)) {
        res.enableIntroOutro = true;
      }
      return res;
    }

    return row;
  });

  return { updatedRows, count: totalMatchCount, affectedRows: affectedRowCount };
}
