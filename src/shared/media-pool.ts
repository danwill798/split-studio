import type { TabMountedFolder } from './types.js';

export function normalizeDirKey(p: string): string {
  return String(p || '')
    .trim()
    .replace(/[\\/]+$/, '')
    .toLowerCase();
}

export function getParentDirPath(filePath: string): string {
  const cleaned = String(filePath || '').trim().replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
  if (idx <= 0) return '';
  // 保留 Windows 盘符根路径如 D:\
  if (idx === 2 && cleaned[1] === ':') return cleaned.slice(0, 3);
  return cleaned.slice(0, idx);
}

export function getBaseName(p: string): string {
  const cleaned = String(p || '').trim().replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
  return idx >= 0 ? cleaned.slice(idx + 1) || cleaned : cleaned;
}

/** 构造「仅选定指定文件」的显示标签，去掉可能残留的旧 (选定N个) 后缀 */
export function formatLooseSelectionLabel(folderPath: string, count: number): string {
  const base = getBaseName(folderPath).replace(/\s*\(选定\d+个\)\s*$/, '').trim() || '选定文件';
  return `${base} (选定${count}个)`;
}

/** 将一批松散文件按真实父目录分组为 sourceType='files' 的挂载项（绝不把不同目录混在一起，也不冒充整夹挂载） */
export function groupLooseFilesByDir(files: string[]): TabMountedFolder[] {
  const byDir = new Map<string, { folderPath: string; files: string[] }>();
  const seenFiles = new Set<string>();

  for (const raw of files) {
    const f = String(raw || '').trim();
    if (!f || seenFiles.has(f)) continue;
    seenFiles.add(f);
    const parent = getParentDirPath(f);
    const key = normalizeDirKey(parent) || '__loose__';
    let bucket = byDir.get(key);
    if (!bucket) {
      bucket = { folderPath: parent || '__loose__', files: [] };
      byDir.set(key, bucket);
    }
    bucket.files.push(f);
  }

  return Array.from(byDir.values()).map((b) => ({
    folderPath: b.folderPath,
    folderName: formatLooseSelectionLabel(b.folderPath, b.files.length),
    files: b.files,
    sourceType: 'files',
  }));
}

/**
 * 合并已有挂载源与新拖入/新选择的挂载源：
 * - 同目录 + 原来也是 'files' + 新入也是 'files'：追加合并选定文件并更新计数，不丢已选文件；
 * - 同目录 + 原来是 'folder'（整夹）+ 新入是 'files'（指定文件）：替换为本次指定的精确文件子集，踢掉未拖入的同目录多余素材；
 * - 同目录 + 新入是 'folder'：替换为完整文件夹；
 * - 不同目录：保留并追加。
 */
export function mergeMountedGroups(
  existingFolders: TabMountedFolder[],
  existingFiles: string[],
  incomingFolders: TabMountedFolder[],
  incomingFiles: string[]
): { folders: TabMountedFolder[]; files: string[] } {
  const nextFolders: TabMountedFolder[] = existingFolders.map((f) => ({
    ...f,
    files: [...f.files],
  }));

  // 记录因「整夹被降级为指定文件子集」或「同目录整夹刷新」而被替换掉的旧文件，避免残留进 nextFiles
  const replacedOutFiles = new Set<string>();

  for (const inc of incomingFolders) {
    const incKey = normalizeDirKey(inc.folderPath);
    const incIsFiles = inc.sourceType === 'files';
    const matchIdx = nextFolders.findIndex((x) => normalizeDirKey(x.folderPath) === incKey);

    if (matchIdx === -1) {
      nextFolders.push({
        ...inc,
        files: Array.from(new Set(inc.files)),
        folderName: incIsFiles
          ? formatLooseSelectionLabel(inc.folderPath, Array.from(new Set(inc.files)).length)
          : inc.folderName,
      });
      continue;
    }

    const prev = nextFolders[matchIdx];
    const prevIsFiles = prev.sourceType === 'files';

    if (prevIsFiles && incIsFiles) {
      // 同目录连续多次拖入/多选单文件：累积合并
      const mergedFiles = Array.from(new Set([...prev.files, ...inc.files]));
      nextFolders[matchIdx] = {
        folderPath: prev.folderPath,
        folderName: formatLooseSelectionLabel(prev.folderPath, mergedFiles.length),
        files: mergedFiles,
        sourceType: 'files',
      };
    } else {
      // 整夹 -> 指定文件（收窄），或 指定文件/整夹 -> 整夹（刷新）
      for (const oldFile of prev.files) {
        replacedOutFiles.add(oldFile);
      }
      const cleanIncFiles = Array.from(new Set(inc.files));
      nextFolders[matchIdx] = {
        ...inc,
        files: cleanIncFiles,
        folderName: incIsFiles
          ? formatLooseSelectionLabel(inc.folderPath, cleanIncFiles.length)
          : inc.folderName,
      };
    }
  }

  // 合并最终文件列表：优先从 nextFolders 汇总，同时保留不属于被替换目录的既有文件 + 本次新入文件
  const keptInFolders = new Set<string>();
  for (const f of nextFolders) {
    for (const p of f.files) keptInFolders.add(p);
  }

  const finalFilesSet = new Set<string>();
  for (const f of existingFiles) {
    if (!f) continue;
    if (replacedOutFiles.has(f) && !keptInFolders.has(f)) continue;
    finalFilesSet.add(f);
  }
  for (const f of nextFolders) {
    for (const p of f.files) {
      if (p) finalFilesSet.add(p);
    }
  }
  for (const f of incomingFiles) {
    if (f) finalFilesSet.add(f);
  }

  return {
    folders: nextFolders,
    files: Array.from(finalFilesSet),
  };
}

/**
 * 从挂载源和文件列表中精准移除单个文件。
 * 若该文件原属于某个整夹 ('folder')，移除后自动将该组降级为 'files'，
 * 确保后续刷新/洗牌不会把这个刚踢出的文件重新扫回来。
 */
export function removeSingleFileFromPool(
  folders: TabMountedFolder[],
  files: string[],
  targetFile: string
): { folders: TabMountedFolder[]; files: string[] } {
  const nextFolders: TabMountedFolder[] = [];
  for (const g of folders) {
    if (!g.files.includes(targetFile)) {
      nextFolders.push(g);
      continue;
    }
    const remaining = g.files.filter((p) => p !== targetFile);
    if (remaining.length === 0) continue;
    nextFolders.push({
      folderPath: g.folderPath,
      folderName: formatLooseSelectionLabel(g.folderPath, remaining.length),
      files: remaining,
      sourceType: 'files',
    });
  }
  const nextFiles = files.filter((p) => p !== targetFile);
  return { folders: nextFolders, files: nextFiles };
}

/**
 * 判断一组挂载源中是否存在真正的「整文件夹挂载」。
 * 若全部为 sourceType === 'files'（手动多选或拖拽指定文件），返回 undefined，
 * 避免写入 mediaPools[col].folderPath 触发后续整目录重扫。
 */
export function resolvePrimaryFolderPath(folders?: TabMountedFolder[] | null): string | undefined {
  if (!Array.isArray(folders) || folders.length === 0) return undefined;
  const realFolder = folders.find((f) => f && f.folderPath && f.sourceType !== 'files');
  return realFolder?.folderPath;
}

/** 判断某列素材池是否仅由手动指定的松散文件构成（禁止对其 folderPath 执行整目录扫描） */
export function isLooseFilesOnlyPool(pool?: {
  folderPath?: string;
  files?: string[];
  folders?: TabMountedFolder[];
} | null): boolean {
  if (!pool) return false;
  if (Array.isArray(pool.folders) && pool.folders.length > 0) {
    return pool.folders.every((f) => f.sourceType === 'files');
  }
  return !pool.folderPath && Array.isArray(pool.files) && pool.files.length > 0;
}

/**
 * 将「按槽位分路径」下所有副视频槽位（2~6号副视频）的挂载源与文件做纯并集汇总到「统一混排池」：
 * - 不同目录：全部完整保留为各自的文件组/文件夹标签；
 * - 同目录：文件列表做无损并集（不会缩窄已有整夹），更新 `(选定N个)` 计数；
 * - 汇总后的 files 严格去重并保持原有顺序。
 */
export function aggregateSlotPoolsToUnified<K extends string>(
  slotKeys: readonly K[],
  slotFolders: Partial<Record<K, TabMountedFolder[]>>,
  slotFiles: Partial<Record<K, string[]>>
): { folders: TabMountedFolder[]; files: string[] } {
  const mergedFolders: TabMountedFolder[] = [];
  const mergedFilesSet = new Set<string>();

  for (const key of slotKeys) {
    const rawFiles = (slotFiles[key] || []).map((f) => String(f || '').trim()).filter(Boolean);
    const rawFolders = slotFolders[key] || [];
    const effectiveFolders: TabMountedFolder[] =
      rawFolders.length > 0
        ? rawFolders
        : rawFiles.length > 0
        ? groupLooseFilesByDir(rawFiles)
        : [];

    for (const grp of effectiveFolders) {
      const grpFiles = Array.from(new Set((grp.files || []).map((f) => String(f || '').trim()).filter(Boolean)));
      if (grpFiles.length === 0) continue;

      const dirKey = normalizeDirKey(grp.folderPath);
      const existingIdx = mergedFolders.findIndex((x) => normalizeDirKey(x.folderPath) === dirKey);
      const incIsFiles = grp.sourceType === 'files';

      if (existingIdx === -1) {
        mergedFolders.push({
          ...grp,
          files: grpFiles,
          folderName: incIsFiles
            ? formatLooseSelectionLabel(grp.folderPath, grpFiles.length)
            : grp.folderName || getBaseName(grp.folderPath),
        });
      } else {
        const prev = mergedFolders[existingIdx];
        const prevIsFiles = prev.sourceType === 'files';
        const unionFiles = Array.from(new Set([...prev.files, ...grpFiles]));
        const stillFilesOnly = prevIsFiles && incIsFiles;
        mergedFolders[existingIdx] = {
          folderPath: prev.folderPath,
          folderName: stillFilesOnly
            ? formatLooseSelectionLabel(prev.folderPath, unionFiles.length)
            : prevIsFiles
            ? grp.folderName || getBaseName(grp.folderPath)
            : prev.folderName || getBaseName(prev.folderPath),
          files: unionFiles,
          sourceType: stillFilesOnly ? 'files' : 'folder',
        };
      }

      for (const f of grpFiles) mergedFilesSet.add(f);
    }

    for (const f of rawFiles) mergedFilesSet.add(f);
  }

  return {
    folders: mergedFolders,
    files: Array.from(mergedFilesSet),
  };
}

/**
 * 从「统一混排池」切到「按槽位分路径」时，仅当所有槽位均为空时，
 * 自动把统一池里的已挂载文件夹/文件组依次分配到各副视频槽位（若已有槽位配置则保持不动）。
 */
export function distributeUnifiedToEmptySlots<K extends string>(
  slotKeys: readonly K[],
  existingSlotFolders: Record<K, TabMountedFolder[]>,
  existingSlotFiles: Record<K, string[]>,
  unifiedFolders: TabMountedFolder[],
  unifiedFiles: string[]
): { slotFolders: Record<K, TabMountedFolder[]>; slotFiles: Record<K, string[]>; changed: boolean } {
  const hasAnySlotFiles = slotKeys.some((k) => (existingSlotFiles[k]?.length || 0) > 0);
  if (hasAnySlotFiles || (unifiedFolders.length === 0 && unifiedFiles.length === 0)) {
    return { slotFolders: existingSlotFolders, slotFiles: existingSlotFiles, changed: false };
  }

  const nextFolders = { ...existingSlotFolders };
  const nextFiles = { ...existingSlotFiles };
  for (const k of slotKeys) {
    nextFolders[k] = [];
    nextFiles[k] = [];
  }

  const groups = unifiedFolders.length > 0 ? unifiedFolders : groupLooseFilesByDir(unifiedFiles);
  groups.forEach((grp, idx) => {
    const targetKey = slotKeys[idx % slotKeys.length];
    const cleanFiles = Array.from(new Set((grp.files || []).filter(Boolean)));
    if (cleanFiles.length === 0) return;
    const merged = mergeMountedGroups(nextFolders[targetKey], nextFiles[targetKey], [grp], cleanFiles);
    nextFolders[targetKey] = merged.folders;
    nextFiles[targetKey] = merged.files;
  });

  return { slotFolders: nextFolders, slotFiles: nextFiles, changed: true };
}
