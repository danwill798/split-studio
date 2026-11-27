/**
 * 素材失效检测 + 重新关联（前端编排层）
 * - useMediaHealth：失效素材清单（独立小 store，不进撤销历史）
 * - checkMissingMedia：扫描工程所有素材路径是否还存在
 * - searchRelinkPlan：在用户挂载的文件夹里查找新位置，生成关联方案（只预览，不改工程）
 * - applyRelink：把方案写回工程（可 Ctrl+Z 撤销）并自动保存、重新探测
 */
import { create } from 'zustand';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import {
  applyRelinkPlan,
  buildRelinkPlan,
  collectProjectMediaPaths,
  collectRowMediaPaths,
  normPathKey,
  pathBasename,
  RelinkPlan,
} from '../../shared/relink.js';

export interface MediaHealthState {
  missingFiles: string[];
  missingFolders: string[];
  /** 被表格行直接使用的失效素材数（影响导出），其余是素材池里的备选文件 */
  missingRowFiles: number;
  checking: boolean;
  checkedAt: number;
  /** 最近一次「挂载即关联」的自动结果提示 */
  autoNotice: string | null;
}

export const useMediaHealth = create<MediaHealthState>(() => ({
  missingFiles: [],
  missingFolders: [],
  missingRowFiles: 0,
  checking: false,
  checkedAt: 0,
  autoNotice: null,
}));

const ROOTS_KEY = 'split_studio_relink_roots';

export function loadRecentRelinkRoots(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(ROOTS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function rememberRelinkRoots(roots: string[]) {
  try {
    const merged = [...roots, ...loadRecentRelinkRoots()];
    const uniq = Array.from(new Map(merged.map((r) => [normPathKey(r), r])).values()).slice(0, 8);
    localStorage.setItem(ROOTS_KEY, JSON.stringify(uniq));
  } catch {}
}

let checkSeq = 0;

export async function checkMissingMedia(): Promise<MediaHealthState> {
  const seq = ++checkSeq;
  const project = useStore.getState().project;
  const { files, folders } = collectProjectMediaPaths(project);
  useMediaHealth.setState({ checking: true });
  try {
    const missing = await api.checkPathsExist([...files, ...folders]);
    if (seq !== checkSeq) return useMediaHealth.getState();
    const missingSet = new Set(missing.map(normPathKey));
    const folderKeys = new Set(folders.map(normPathKey));
    const rowKeys = new Set(collectRowMediaPaths(project).map(normPathKey));
    const missingFiles = files.filter((f) => missingSet.has(normPathKey(f)));
    const missingFolders = folders.filter((f) => missingSet.has(normPathKey(f)) && folderKeys.has(normPathKey(f)));
    useMediaHealth.setState({
      missingFiles,
      missingFolders,
      missingRowFiles: missingFiles.filter((f) => rowKeys.has(normPathKey(f))).length,
      checking: false,
      checkedAt: Date.now(),
    });
  } catch (err) {
    console.warn('[relink] 素材失效检测失败:', err);
    if (seq === checkSeq) useMediaHealth.setState({ checking: false });
  }
  return useMediaHealth.getState();
}

export interface RelinkSearchOutcome {
  plan: RelinkPlan;
  scannedDirs: number;
  truncated: boolean;
}

export async function searchRelinkPlan(
  roots: string[],
  missingFiles: string[],
  missingFolders: string[]
): Promise<RelinkSearchOutcome> {
  const names = Array.from(new Set(missingFiles.map((f) => pathBasename(f).toLowerCase()).filter(Boolean)));
  const dirNames = Array.from(new Set(missingFolders.map((f) => pathBasename(f).toLowerCase()).filter(Boolean)));
  const res = await api.relinkSearch(roots, names, dirNames);
  const plan = buildRelinkPlan(missingFiles, missingFolders, { files: res.files, dirs: res.dirs });
  return { plan, scannedDirs: res.scannedDirs, truncated: res.truncated };
}

/** 应用方案：返回被替换的引用次数 */
export async function applyRelink(
  plan: Pick<RelinkPlan, 'fileMap' | 'folderMap'>,
  missingFiles: string[],
  missingFolders: string[]
): Promise<number> {
  const missingKeys = new Set([...missingFiles, ...missingFolders].map(normPathKey));
  let count = 0;
  useStore.setState((state) => {
    count = applyRelinkPlan(state.project, plan, missingKeys);
  });
  if (count > 0) {
    const st = useStore.getState();
    try {
      await st.saveProjectNow();
    } catch {}
    const newPaths = Object.values(plan.fileMap);
    if (newPaths.length > 0) st.probePaths(newPaths, true);
  }
  await checkMissingMedia();
  return count;
}

/**
 * 挂载即关联：新挂载的文件夹出现时，若工程里还有失效素材，就静默在这些文件夹中查找，
 * 只自动应用「唯一确定」的匹配；有歧义的留给「重新关联」窗口人工确认。
 */
export async function autoRelinkFromFolders(folders: string[]): Promise<number> {
  const { missingFiles, missingFolders } = useMediaHealth.getState();
  if (folders.length === 0 || (missingFiles.length === 0 && missingFolders.length === 0)) return 0;
  try {
    const { plan } = await searchRelinkPlan(folders, missingFiles, missingFolders);
    const hits = Object.keys(plan.fileMap).length + Object.keys(plan.folderMap).length;
    if (hits === 0) return 0;
    const count = await applyRelink(plan, missingFiles, missingFolders);
    if (count > 0) {
      useMediaHealth.setState({
        autoNotice: `🔗 已从新挂载的文件夹自动重新关联 ${count} 处失效素材（可 Ctrl+Z 撤销）`,
      });
    }
    return count;
  } catch (err) {
    console.warn('[relink] 挂载自动关联失败:', err);
    return 0;
  }
}
