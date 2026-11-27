import { Row, Layer, TextCardLayer, WaCardLayer } from './types.js';
import { cleanTitleFromFilename } from './naming.js';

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

/**
 * 在文本中查找并替换所有匹配项
 */
export function replaceInString(
  text: string,
  regex: RegExp,
  replacement: string
): { replaced: string; hasMatch: boolean; count: number } {
  if (!text) return { replaced: text, hasMatch: false, count: 0 };
  let matchCount = 0;
  // 重置正则 lastIndex
  regex.lastIndex = 0;
  const matches = text.match(regex);
  if (matches) {
    matchCount = matches.length;
  }
  regex.lastIndex = 0;
  const replaced = text.replace(regex, replacement);
  return { replaced, hasMatch: matchCount > 0, count: matchCount };
}

/**
 * 预览查找匹配结果清单
 */
export function previewFindMatches(
  rows: Row[],
  options: FindReplaceOptions,
  selectedRowIds: string[] = []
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

    // 5. 穿透检查独立自定义图层 (customLayers) 内置的 WhatsApp 卡片号码与默认文本
    if (row.customLayers && row.customLayers.length > 0) {
      row.customLayers.forEach((layer: Layer) => {
        if (layer.type === 'textCard' || layer.type === 'waCard') {
          const textCard = layer as TextCardLayer | WaCardLayer;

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
                fieldLabel: `📇 邀约卡号码 [${layer.name || 'WA邀约卡'}]`,
                oldValue: layer.phones,
                newValue: replaced,
                matchedSnippet: `${layer.phones.replace(/\n/g, ' / ')}  ➔  ${replaced.replace(/\n/g, ' / ')}`,
              });
            }
          }

          // 穿透检查固定文案 defaultText
          if (textCard.fixedText && textCard.defaultText) {
            const isInviteSlot = textCard.slot === 'invite' || textCard.name.includes('邀约');
            const isTitleSlot = textCard.slot === 'title' || textCard.name.includes('标题');

            const shouldCheck =
              options.targetField === 'all' ||
              (options.targetField === 'invite' && isInviteSlot) ||
              (options.targetField === 'title' && isTitleSlot);

            if (shouldCheck) {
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
                  fieldLabel: `📇 图层固定文案 [${layer.name || '文本'}]`,
                  oldValue: textCard.defaultText,
                  newValue: replaced,
                  matchedSnippet: `${textCard.defaultText}  ➔  ${replaced}`,
                });
              }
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
  selectedRowIds: string[] = []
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

    // 5. 穿透替换自定义图层内部的 WhatsApp 卡片号码与固定文本
    if (newCustomLayers && newCustomLayers.length > 0) {
      let layersChanged = false;
      const mappedLayers = newCustomLayers.map((layer) => {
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

        // 替换固定文案 defaultText
        if (textCard.fixedText && updatedDefaultText) {
          const isInviteSlot = textCard.slot === 'invite' || textCard.name.includes('邀约');
          const isTitleSlot = textCard.slot === 'title' || textCard.name.includes('标题');
          const shouldCheck =
            options.targetField === 'all' ||
            (options.targetField === 'invite' && isInviteSlot) ||
            (options.targetField === 'title' && isTitleSlot);

          if (shouldCheck) {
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
      const MEDIA_KEYS = ['longVideo', 'shortLoop', 'shortLoopRight', 'shortLoop3', 'shortLoop4', 'shortLoop5', 'shortIntro', 'shortOutro', 'bgm'];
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
