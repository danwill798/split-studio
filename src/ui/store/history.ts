/**
 * 工程编辑历史（撤销 / 重做）
 *
 * 设计要点（见 docs/tasks/T002）：
 * - 集中式：由 store 中间件在每次 set 后比较 project 引用自动记录，新功能无需手动调用，天然不会漏。
 * - 零序列化：immer 产出不可变对象且结构共享，直接保存旧 project 引用，内存与性能开销极小。
 * - 手势合并：鼠标/触控按下到抬起期间的所有改动算一步（拖分界线、拖取景、拖滑块…）。
 * - 输入合并：非手势的连续改动在 COALESCE_MS 内合并为一步（例如在输入框里连续打字）。
 * - 仅比较 project；界面状态（选中行、播放时间、弹窗等）不进历史。
 */

export const MAX_HISTORY = 100;
export const COALESCE_MS = 500;

/** 不算作“编辑”的 project 字段：仅改动这些字段时不记录历史 */
const IGNORED_KEYS = new Set(['activeTabId']);

export function isMeaningfulChange(prev: unknown, next: unknown): boolean {
  if (prev === next) return false;
  if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object') return true;
  const a = prev as Record<string, unknown>;
  const b = next as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (IGNORED_KEYS.has(k)) continue;
    if (a[k] !== b[k]) return true;
  }
  return false;
}

export class EditHistory<T> {
  private past: T[] = [];
  private future: T[] = [];
  private gestureDepth = 0;
  private gestureRecorded = false;
  private lastChangeAt = 0;

  constructor(
    private readonly max = MAX_HISTORY,
    private readonly coalesceMs = COALESCE_MS,
    private readonly now: () => number = () => Date.now()
  ) {}

  /** project 发生了有意义的变化：prev 为变化前的状态 */
  record(prev: T): void {
    const t = this.now();
    if (this.gestureDepth > 0) {
      // 手势期间只在第一次变化时记录变化前的状态
      if (!this.gestureRecorded) {
        this.push(prev);
        this.gestureRecorded = true;
      }
    } else if (this.past.length === 0 || t - this.lastChangeAt >= this.coalesceMs) {
      this.push(prev);
    }
    this.lastChangeAt = t;
  }

  beginGesture(): void {
    this.gestureDepth += 1;
    if (this.gestureDepth === 1) this.gestureRecorded = false;
  }

  endGesture(): void {
    if (this.gestureDepth === 0) return;
    this.gestureDepth -= 1;
    if (this.gestureDepth === 0) {
      // 手势结束后的下一次改动必定是新的一步，不与手势合并
      this.gestureRecorded = false;
      this.lastChangeAt = 0;
    }
  }

  /** 强制下一次改动成为新的一步（例如执行完一个完整命令后） */
  breakCoalescing(): void {
    this.lastChangeAt = 0;
  }

  undo(current: T): T | null {
    const prev = this.past.pop();
    if (prev === undefined) return null;
    this.future.push(current);
    this.lastChangeAt = 0;
    return prev;
  }

  redo(current: T): T | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(current);
    this.lastChangeAt = 0;
    return next;
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.gestureRecorded = false;
    this.lastChangeAt = 0;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get size(): { past: number; future: number } {
    return { past: this.past.length, future: this.future.length };
  }

  private push(prev: T): void {
    this.past.push(prev);
    if (this.past.length > this.max) this.past.shift();
    this.future = [];
  }
}
