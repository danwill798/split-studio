/**
 * 列批量分配规划（纯函数，便于单测）
 *
 * 范围规则：
 *  - 有选中行：只填选中行（按表格顺序），多余的值忽略，不新增行
 *  - 指定 startRowId：从该行往下填，不够则追加新行
 *  - 否则：从第一行开始，不够则追加新行
 */
export type AssignMode = 'overwrite' | 'fillEmpty' | 'append' | 'sameForAll';

export function shuffleArray<T>(arr: T[]): T[] {
  const result = [...arr];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export interface AssignInput {
  /** 当前标签页所有行的该列现值（按表格顺序） */
  rows: { id: string; current: string }[];
  values: string[];
  mode: AssignMode;
  selectedIds?: string[];
  startRowId?: string | null;
  /** 🎲 是否随机打乱分配顺序（默认 false，按素材顺序） */
  randomOrder?: boolean;
}

export interface AssignPlan {
  /** 需要写入的现有行 */
  updates: { rowIndex: number; value: string }[];
  /** 需要新建的行（每个值一行） */
  newRows: string[];
  /** 因选中行不够而被忽略的值数量 */
  ignored: number;
}

export function planColumnAssign(input: AssignInput): AssignPlan {
  let values = input.values.map((v) => v.trim()).filter(Boolean);
  if (input.randomOrder) {
    values = shuffleArray(values);
  }
  const plan: AssignPlan = { updates: [], newRows: [], ignored: 0 };
  if (values.length === 0) return plan;

  const selected = new Set(input.selectedIds ?? []);
  // 关键修复：当选中的行数 <= 1 时，用户在普通 overwrite 模式下可能只是聚焦或点击了单行，
  // 绝不能因此将整批素材截断为只填1个；而在 sameForAll 模式下，单选行代表只将值赋予该选中行。
  const hasSelectionScope = input.mode === 'sameForAll' ? selected.size > 0 : selected.size > 1;

  if (input.mode === 'append') {
    plan.newRows = values;
    return plan;
  }

  // 计算范围内的行索引
  let scope: number[];
  if (hasSelectionScope) {
    scope = input.rows.map((r, i) => (selected.has(r.id) ? i : -1)).filter((i) => i >= 0);
  } else {
    // 关键修复：绝不把单个选中行(例如用户之前点击过某行查看预览)默认为批量分配的起始行！
    // 只有当调用方显式指定了 startRowId（例如用户在特定单元格上明确执行插入）时才使用 startRowId；
    // 否则一律从第 1 行 (index 0) 开始，绝不留空前面的行！
    const startId = input.startRowId ?? null;
    const start = startId ? Math.max(0, input.rows.findIndex((r) => r.id === startId)) : 0;
    scope = input.rows.map((_, i) => i).slice(start);
  }

  if (input.mode === 'sameForAll') {
    const v = values[0];
    plan.updates = scope.map((rowIndex) => ({ rowIndex, value: v }));
    return plan;
  }

  if (input.mode === 'fillEmpty') {
    scope = scope.filter((i) => !input.rows[i].current?.trim());
  }

  const n = Math.min(scope.length, values.length);
  for (let i = 0; i < n; i++) plan.updates.push({ rowIndex: scope[i], value: values[i] });

  const rest = values.slice(n);
  if (hasSelectionScope) plan.ignored = rest.length;
  else plan.newRows = rest;
  return plan;
}
