import type { Preset } from './types.js';
import { getPresetCategory } from './templates.js';

/** 系统通用/保留分类名（不算作用户自定义专题文件夹） */
export const GENERIC_CUSTOM_TOPIC_CATS = new Set([
  '',
  '9:16',
  '1:1',
  '4:5',
  '16:9',
  'AI预设',
  'system',
  '未分类',
  '自定义',
]);

export const BUILTIN_PRESET_FOLDERS_STORAGE_KEY = 'split-studio:builtin-preset-folders';

export function isCustomTopicFolderName(name: string | null | undefined): boolean {
  const trimmed = String(name || '').trim();
  return Boolean(trimmed) && !GENERIC_CUSTOM_TOPIC_CATS.has(trimmed);
}

/** 读取官方只读预设的自定义文件夹归属表（presetId -> folderNames[]） */
export function loadBuiltinPresetFolderMap(): Record<string, string[]> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(BUILTIN_PRESET_FOLDERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        const clean = Array.from(
          new Set(
            v
              .map((s) => (typeof s === 'string' ? s.trim() : ''))
              .filter((s) => isCustomTopicFolderName(s))
          )
        );
        if (clean.length > 0) out[k] = clean;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveBuiltinPresetFolderMap(map: Record<string, string[]>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(map)) {
      const list = Array.from(new Set(v.map((s) => s.trim()).filter((s) => isCustomTopicFolderName(s))));
      if (list.length > 0) clean[k] = list;
    }
    localStorage.setItem(BUILTIN_PRESET_FOLDERS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * 获取某预设归属的全部自定义专题文件夹（去重、支持一预设多文件夹）：
 * - 兼容历史单分类 `preset.category`
 * - 合并多文件夹数组 `preset.folders`
 * - 合并官方只读预设的本地文件夹映射 `extraFolderMap`
 */
export function getPresetTopicFolders(
  preset: Pick<Preset, 'id' | 'category' | 'folders'>,
  extraFolderMap?: Record<string, string[]>
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const add = (raw?: string | null) => {
    const t = String(raw || '').trim();
    if (!isCustomTopicFolderName(t) || seen.has(t)) return;
    seen.add(t);
    result.push(t);
  };

  if (Array.isArray(preset.folders)) {
    for (const f of preset.folders) add(f);
  }
  add(getPresetCategory(preset as Preset));
  const extra = extraFolderMap?.[preset.id];
  if (Array.isArray(extra)) {
    for (const f of extra) add(f);
  }
  return result;
}

/** 判断预设是否位于指定自定义专题文件夹内 */
export function isPresetInTopicFolder(
  preset: Pick<Preset, 'id' | 'category' | 'folders'>,
  folderName: string,
  extraFolderMap?: Record<string, string[]>
): boolean {
  const target = folderName.trim();
  if (!target) return false;
  return getPresetTopicFolders(preset, extraFolderMap).includes(target);
}

/**
 * 将自定义预设「加入」某个专题文件夹（保留原有其它文件夹与分类，支持重复存在于多个文件夹，同文件夹自动去重）
 */
export function addPresetToTopicFolder(preset: Preset, folderName: string): { preset: Preset; changed: boolean } {
  const target = folderName.trim();
  if (!isCustomTopicFolderName(target)) return { preset, changed: false };
  const existing = getPresetTopicFolders(preset);
  if (existing.includes(target)) {
    // 若仅存在于 category 而尚未写入 folders，也保持幂等不重复
    return { preset, changed: false };
  }
  const nextFolders = [...existing, target];
  const curCat = getPresetCategory(preset).trim();
  // 若原本是「未分类」，同步把 category 设为新文件夹，保持兼容旧版展示；
  // 若原本已有专题或 AI预设/画幅分类，保留原 category，仅追加到 folders
  const nextCategory = curCat === '未分类' || !curCat ? target : preset.category;
  return {
    preset: {
      ...preset,
      category: nextCategory,
      folders: nextFolders,
    },
    changed: true,
  };
}

/**
 * 将自定义预设从指定专题文件夹「移出」（仅移出该文件夹，不影响预设在其它文件夹里的归属）
 */
export function removePresetFromTopicFolder(
  preset: Preset,
  folderName: string
): { preset: Preset; changed: boolean } {
  const target = folderName.trim();
  if (!target) return { preset, changed: false };
  const existing = getPresetTopicFolders(preset);
  const hadInFolders = Array.isArray(preset.folders) && preset.folders.includes(target);
  const hadInCategory = getPresetCategory(preset).trim() === target;
  if (!hadInFolders && !hadInCategory) {
    return { preset, changed: false };
  }
  const remaining = existing.filter((f) => f !== target);
  const nextCategory = hadInCategory ? remaining[0] || '未分类' : preset.category;
  return {
    preset: {
      ...preset,
      category: nextCategory,
      folders: remaining.length > 0 ? remaining : undefined,
    },
    changed: true,
  };
}

/** 重命名某个自定义专题文件夹时，同步更新预设的 folders 与 category */
export function renameTopicFolderOnPreset(
  preset: Preset,
  oldName: string,
  newName: string
): { preset: Preset; changed: boolean } {
  const from = oldName.trim();
  const to = newName.trim();
  if (!from || !to || from === to || !isCustomTopicFolderName(to)) {
    return { preset, changed: false };
  }
  const existing = getPresetTopicFolders(preset);
  if (!existing.includes(from)) return { preset, changed: false };
  const nextFolders = Array.from(new Set(existing.map((f) => (f === from ? to : f))));
  const curCat = getPresetCategory(preset).trim();
  const nextCategory = curCat === from ? to : preset.category;
  return {
    preset: {
      ...preset,
      category: nextCategory,
      folders: nextFolders,
    },
    changed: true,
  };
}
