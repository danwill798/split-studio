import { cleanTitleFromFilename } from '../../../shared/naming.js';
import type { TabLayout } from '../../../shared/types.js';

/** 左侧任务列表行展示所需的最小行字段（与 Row 兼容，便于单测构造） */
export interface TaskDisplayRowLike {
  exportName?: string | null;
  longVideo?: string | null;
  texts?: Record<string, string> | null;
  duration?: number | null;
  layout?: TabLayout | null;
}

export interface LayoutMeta {
  key: TabLayout;
  label: string;
  glyph: string;
}

/** 中性的小排版图标（取代原先彩色的「📌三屏」徽章） */
export const LAYOUT_META: Record<TabLayout, LayoutMeta> = {
  split3: { key: 'split3', label: '三屏', glyph: '▤3' },
  split2: { key: 'split2', label: '双屏', glyph: '▤' },
  duet: { key: 'duet', label: '对播', glyph: '◫' },
  pip: { key: 'pip', label: '小窗', glyph: '▣' },
  grid: { key: 'grid', label: '多格', glyph: '▦' },
  single: { key: 'single', label: '单屏', glyph: '▢' },
};

export function layoutMeta(layout: TabLayout | null | undefined): LayoutMeta {
  return (layout && LAYOUT_META[layout]) || LAYOUT_META.split2;
}

export function layoutGlyph(layout: TabLayout | null | undefined): string {
  return layoutMeta(layout).glyph;
}

/** 折叠所有空白/换行为单个空格 */
export function collapseWhitespace(text: string | null | undefined): string {
  return (text || '').replace(/[\uFEFF\u200B-\u200D\u2060]/g, '').replace(/\s+/g, ' ').trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 去掉重复的表格名前缀，例如表名「琳琅」时：
 *   "琳琅_01_为什么要祷告" -> "为什么要祷告"
 *   "琳琅-3 标题" -> "标题"
 * 仅在前缀后紧跟分隔符/序号时才剥离，避免误伤以表名开头的正常标题。
 */
export function stripTabPrefix(text: string, tabName?: string | null): string {
  const name = collapseWhitespace(tabName);
  if (!text || !name) return text;
  const re = new RegExp(`^${escapeRegExp(name)}(?:[\\s_\\-.、]+\\d{1,4})?[\\s_\\-.、]+`, 'u');
  const stripped = text.replace(re, '').trim();
  return stripped || text;
}

/** 剥离 exportName 中常见的「批次名_序号_」/「序号_」命名模板前缀 */
function stripExportNameTemplatePrefix(text: string): string {
  let out = text;
  // 例如 "琳琅_01_标题" / "批次A-003-标题"
  out = out.replace(/^[^\s_\-]{1,16}[_\-]\d{1,4}[_\-]+(?=\S)/u, '');
  // 例如 "001_标题" / "01-标题"
  out = out.replace(/^\d{1,4}[_\-.]+(?=\S)/u, '');
  out = out.trim();
  return out || text;
}

/**
 * 计算任务行的展示标题（标题优先）：
 * 1. row.texts.title（折叠空白）
 * 2. cleanTitleFromFilename(row.longVideo)
 * 3. row.exportName（去掉表名/序号模板前缀）
 * 4. 「任务 NN」
 * 所有候选均会去掉重复的表格名前缀。
 */
export function getTaskDisplayTitle(
  row: TaskDisplayRowLike,
  tabName?: string | null,
  index?: number
): string {
  const fromTitle = collapseWhitespace(row.texts?.title);
  if (fromTitle) return stripTabPrefix(fromTitle, tabName);

  const fromVideo = row.longVideo ? collapseWhitespace(cleanTitleFromFilename(row.longVideo)) : '';
  if (fromVideo) return stripTabPrefix(fromVideo, tabName);

  const fromExport = collapseWhitespace(row.exportName);
  if (fromExport) return stripExportNameTemplatePrefix(stripTabPrefix(fromExport, tabName));

  return typeof index === 'number' ? `任务 ${formatRowIndex(index)}` : '未命名任务';
}

/** 两位补零序号（不带 #），index 为 0 基 */
export function formatRowIndex(index: number): string {
  return String(index + 1).padStart(2, '0');
}

export interface RowStatusBadge {
  text: string;
  tooltip: string;
}

/**
 * 原「自动 / Ns / 待填」状态徽章：默认（有主视频 + 时长跟随视频 = 「自动」）时不显示；
 * 仅在偏离默认时返回一个琥珀色徽章：手动时长 → "Ns"，缺主视频 → "待填"。
 */
export function getRowStatusBadge(row: TaskDisplayRowLike): RowStatusBadge | null {
  const hasVideo = !!row.longVideo;
  if (row.duration) {
    return {
      text: `${row.duration}s`,
      tooltip: `独立时长：固定 ${row.duration} 秒（默认跟随主视频时长）${hasVideo ? '' : '；尚未填入主视频'}`,
    };
  }
  if (!hasVideo) {
    return { text: '待填', tooltip: '尚未填入主视频' };
  }
  return null;
}
