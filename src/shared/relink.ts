/**
 * 素材路径「重新关联」核心逻辑（纯函数，前后端共用、可单测）
 *
 * 场景：素材整体搬家 / 换盘符 / 改了上级目录名后，工程里记录的绝对路径全部失效。
 * 用户只需挂载（选择）新的素材文件夹，就能按「文件名 + 上级目录相似度 + 同目录一致性」
 * 自动把失效路径重新指向新位置。
 */
import type { Project, TabMountedFolder } from './types.js';

/** 是否为本地绝对路径（C:\...、C:/...、\\server\share\...） */
export function isLocalAbsPath(p: unknown): p is string {
  if (typeof p !== 'string') return false;
  const s = p.trim();
  return /^[a-zA-Z]:[\\/]/.test(s) || /^\\\\[^\\]/.test(s);
}

/** 统一分隔符 + 小写，用于比较 */
export function normPathKey(p: string): string {
  return p.trim().replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

export function pathBasename(p: string): string {
  const parts = p.replace(/\//g, '\\').replace(/\\+$/, '').split('\\');
  return parts[parts.length - 1] || '';
}

export function pathDirname(p: string): string {
  const s = p.replace(/\//g, '\\').replace(/\\+$/, '');
  const idx = s.lastIndexOf('\\');
  return idx > 0 ? s.slice(0, idx) : s;
}

function segments(p: string): string[] {
  return p
    .replace(/\//g, '\\')
    .split('\\')
    .filter(Boolean)
    .map((s) => s.toLowerCase());
}

/** 两个路径从末尾开始连续相同的段数（含文件名本身） */
export function commonSuffixDepth(a: string, b: string): number {
  const sa = segments(a);
  const sb = segments(b);
  let n = 0;
  while (n < sa.length && n < sb.length && sa[sa.length - 1 - n] === sb[sb.length - 1 - n]) n++;
  return n;
}

/* ───────────────────────── 工程内路径遍历 ───────────────────────── */

export type PathKind = 'file' | 'folder';

/**
 * 遍历工程中所有引用本地素材的位置；visitor 返回新值则原地替换（可直接用于 immer draft）。
 * 覆盖：各行全部视频/音频列、多片段、行内图片/动图覆层、素材池 & 混排配片挂载文件夹、图片水印。
 */
export function visitProjectMediaPaths(
  project: Project,
  visit: (p: string, kind: PathKind) => string | void
): void {
  const v = (p: unknown, kind: PathKind): string | undefined => {
    if (!isLocalAbsPath(p)) return undefined;
    const next = visit(p, kind);
    return typeof next === 'string' && next !== p ? next : undefined;
  };
  const visitList = (list: unknown, kind: PathKind) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const n = v(list[i], kind);
      if (n !== undefined) list[i] = n;
    }
  };
  const visitFolders = (folders: TabMountedFolder[] | undefined | null) => {
    if (!Array.isArray(folders)) return;
    for (const f of folders) {
      if (!f) continue;
      const n = v(f.folderPath, 'folder');
      if (n !== undefined) f.folderPath = n;
      visitList(f.files, 'file');
    }
  };

  const ROW_FILE_KEYS = [
    'longVideo',
    'shortIntro',
    'shortOutro',
    'shortLoop',
    'shortLoopRight',
    'shortLoop3',
    'shortLoop4',
    'shortLoop5',
    'shortLoop6',
    'shortLoop7',
    'shortLoop8',
    'shortLoop9',
    'bgm',
  ] as const;

  for (const tab of project.tabs || []) {
    for (const row of tab.rows || []) {
      const r = row as unknown as Record<string, unknown>;
      for (const key of ROW_FILE_KEYS) {
        const n = v(r[key], 'file');
        if (n !== undefined) r[key] = n;
      }
      for (const clip of row.longExtraClips || []) {
        if (!clip) continue;
        const n = v(clip.path, 'file');
        if (n !== undefined) clip.path = n;
      }
      for (const clip of row.shortExtraClips || []) {
        if (!clip) continue;
        const n = v(clip.path, 'file');
        if (n !== undefined) clip.path = n;
      }
      for (const layer of row.customLayers || []) {
        if (layer && layer.type === 'media') {
          const n = v(layer.src, 'file');
          if (n !== undefined) layer.src = n;
        }
      }
    }

    for (const pool of Object.values(tab.mediaPools || {})) {
      if (!pool) continue;
      const n = v(pool.folderPath, 'folder');
      if (n !== undefined) pool.folderPath = n;
      visitList(pool.files, 'file');
      visitFolders(pool.folders);
    }

    const cfg = tab.randomAssignConfig;
    if (cfg) {
      visitFolders(cfg.mountedFolders);
      visitFolders(cfg.mainMountedFolders);
      visitList(cfg.subVideoFiles, 'file');
      visitList(cfg.mainVideoFiles, 'file');
      for (const list of Object.values(cfg.slotFolders || {})) visitFolders(list);
      for (const list of Object.values(cfg.slotFiles || {})) visitList(list, 'file');
    }
  }

  for (const wm of project.watermarks || []) {
    if (wm && wm.type === 'image') {
      const n = v(wm.imagePath, 'file');
      if (n !== undefined) wm.imagePath = n;
    }
  }
}

/** 收集工程内全部去重后的素材文件 / 文件夹路径 */
export function collectProjectMediaPaths(project: Project): { files: string[]; folders: string[] } {
  const files = new Map<string, string>();
  const folders = new Map<string, string>();
  visitProjectMediaPaths(project, (p, kind) => {
    const map = kind === 'file' ? files : folders;
    const k = normPathKey(p);
    if (!map.has(k)) map.set(k, p.trim());
  });
  return { files: Array.from(files.values()), folders: Array.from(folders.values()) };
}

/** 被「行」直接使用的素材（不含素材池里尚未抽中的备选文件），用于区分轻重 */
export function collectRowMediaPaths(project: Project): string[] {
  const rowOnly: Project = {
    ...project,
    watermarks: project.watermarks,
    tabs: (project.tabs || []).map((t) => ({ ...t, mediaPools: undefined, randomAssignConfig: undefined })),
  };
  return collectProjectMediaPaths(rowOnly).files;
}

/* ───────────────────────── 匹配算法 ───────────────────────── */

export interface RelinkCandidates {
  /** 小写文件名 → 新位置候选完整路径 */
  files: Record<string, string[]>;
  /** 小写文件夹名 → 新位置候选文件夹路径 */
  dirs?: Record<string, string[]>;
}

export interface RelinkPlan {
  /** 旧文件路径 → 新文件路径（已唯一确定） */
  fileMap: Record<string, string>;
  /** 旧文件夹路径 → 新文件夹路径 */
  folderMap: Record<string, string>;
  /** 同名多个、无法自动判定的：旧路径 → 候选列表（按相似度降序） */
  ambiguous: Record<string, string[]>;
  /** 新位置中没找到的旧路径 */
  notFound: string[];
}

function pickBest(oldPath: string, candidates: string[]): { best: string | null; ranked: string[] } {
  const unique = Array.from(new Map(candidates.map((c) => [normPathKey(c), c])).values());
  if (unique.length === 0) return { best: null, ranked: [] };
  const scored = unique
    .map((c) => ({ c, s: commonSuffixDepth(oldPath, c) }))
    .sort((a, b) => b.s - a.s || a.c.length - b.c.length);
  const ranked = scored.map((x) => x.c);
  if (scored.length === 1) return { best: scored[0].c, ranked };
  // 上级目录相似度唯一领先才算确定
  if (scored[0].s > scored[1].s) return { best: scored[0].c, ranked };
  return { best: null, ranked };
}

/**
 * 根据候选索引生成重新关联方案：
 * 1) 同名唯一 → 直接命中；同名多个 → 取「上级目录名」连续相同段数最多的那个；
 * 2) 仍打平的，参考同一旧目录下其它文件已搬去的新目录（目录一致性）再判一次；
 * 3) 文件夹：优先由已命中文件推导（旧目录 → 新目录），否则按文件夹名 + 上级相似度匹配。
 */
export function buildRelinkPlan(
  missingFiles: string[],
  missingFolders: string[],
  candidates: RelinkCandidates
): RelinkPlan {
  const fileMap: Record<string, string> = {};
  const ambiguousRanked: Record<string, string[]> = {};
  const notFound: string[] = [];

  for (const oldPath of missingFiles) {
    const list = candidates.files[pathBasename(oldPath).toLowerCase()] || [];
    const { best, ranked } = pickBest(oldPath, list);
    if (best) fileMap[oldPath] = best;
    else if (ranked.length > 0) ambiguousRanked[oldPath] = ranked;
    else notFound.push(oldPath);
  }

  // 目录一致性：旧目录 → 新目录（投票）
  const dirVotes = new Map<string, Map<string, { dir: string; n: number }>>();
  const addVote = (oldP: string, newP: string) => {
    const od = normPathKey(pathDirname(oldP));
    const nd = pathDirname(newP);
    const inner = dirVotes.get(od) || new Map();
    const cur = inner.get(normPathKey(nd)) || { dir: nd, n: 0 };
    cur.n++;
    inner.set(normPathKey(nd), cur);
    dirVotes.set(od, inner);
  };
  for (const [o, n] of Object.entries(fileMap)) addVote(o, n);
  const topDirFor = (oldDirKey: string): string | null => {
    const inner = dirVotes.get(oldDirKey);
    if (!inner) return null;
    const sorted = Array.from(inner.values()).sort((a, b) => b.n - a.n);
    if (sorted.length > 1 && sorted[0].n === sorted[1].n) return null;
    return sorted[0]?.dir ?? null;
  };

  const ambiguous: Record<string, string[]> = {};
  for (const [oldPath, ranked] of Object.entries(ambiguousRanked)) {
    const target = topDirFor(normPathKey(pathDirname(oldPath)));
    const hit = target ? ranked.find((c) => normPathKey(pathDirname(c)) === normPathKey(target)) : undefined;
    if (hit) fileMap[oldPath] = hit;
    else ambiguous[oldPath] = ranked;
  }

  // 文件夹映射
  const folderMap: Record<string, string> = {};
  for (const oldFolder of missingFolders) {
    const ofKey = normPathKey(oldFolder);
    let resolved: string | null = null;

    // a) 由已命中文件推导：旧文件在 oldFolder 之下，新文件对应位置倒推出新文件夹
    const votes = new Map<string, { dir: string; n: number }>();
    for (const [o, n] of Object.entries(fileMap)) {
      const oKey = normPathKey(o);
      if (!oKey.startsWith(ofKey + '\\')) continue;
      const relSegs = oKey.slice(ofKey.length + 1).split('\\').length; // 含文件名
      const nSegs = n.replace(/\//g, '\\').split('\\');
      if (nSegs.length <= relSegs) continue;
      const newFolder = nSegs.slice(0, nSegs.length - relSegs).join('\\');
      const k = normPathKey(newFolder);
      const cur = votes.get(k) || { dir: newFolder, n: 0 };
      cur.n++;
      votes.set(k, cur);
    }
    const sortedVotes = Array.from(votes.values()).sort((a, b) => b.n - a.n);
    if (sortedVotes.length > 0 && (sortedVotes.length === 1 || sortedVotes[0].n > sortedVotes[1].n)) {
      resolved = sortedVotes[0].dir;
    }

    // b) 按文件夹名匹配
    if (!resolved && candidates.dirs) {
      const list = candidates.dirs[pathBasename(oldFolder).toLowerCase()] || [];
      resolved = pickBest(oldFolder, list).best;
    }
    if (resolved) folderMap[oldFolder] = resolved;
  }

  return { fileMap, folderMap, ambiguous, notFound };
}

/**
 * 把方案应用到工程（原地修改，可直接传 immer draft）。
 * 文件：只按精确映射替换（新位置真实存在才会进 fileMap，绝不凭空拼路径）；
 * 文件夹：按映射或「位于已关联的上级文件夹之下」前缀替换。
 * 只替换 missingKeys 里的失效路径，绝不改动仍然有效的路径。
 * 返回替换的引用次数。
 */
export function applyRelinkPlan(
  project: Project,
  plan: Pick<RelinkPlan, 'fileMap' | 'folderMap'>,
  missingKeys: Set<string>
): number {
  const fileMapN = new Map(Object.entries(plan.fileMap).map(([o, n]) => [normPathKey(o), n]));
  const folderEntries = Object.entries(plan.folderMap)
    .map(([o, n]) => ({ oKey: normPathKey(o), n: n.replace(/\//g, '\\').replace(/\\+$/, '') }))
    .sort((a, b) => b.oKey.length - a.oKey.length);

  const viaFolder = (p: string): string | undefined => {
    const k = normPathKey(p);
    for (const f of folderEntries) {
      if (k === f.oKey) return f.n;
      if (k.startsWith(f.oKey + '\\')) {
        const rel = p.trim().replace(/\//g, '\\').slice(f.oKey.length + 1);
        return `${f.n}\\${rel}`;
      }
    }
    return undefined;
  };

  let count = 0;
  visitProjectMediaPaths(project, (p, kind) => {
    const k = normPathKey(p);
    if (!missingKeys.has(k)) return;
    const next = kind === 'file' ? fileMapN.get(k) : viaFolder(p);
    if (next && normPathKey(next) !== k) {
      count++;
      return next;
    }
  });
  return count;
}
