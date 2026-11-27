/**
 * 解析用户输入的行号范围字符串（对齐 Canva 手动输入选择模式）
 * 支持格式：
 * - "1-10" -> 1 到 10
 * - "1, 3, 5, 8" -> 1, 3, 5, 8
 * - "1-5, 8, 12-15" -> 1, 2, 3, 4, 5, 8, 12, 13, 14, 15
 * - "1~5" / 中文逗号等
 */
export function parseRangeString(input: string, max: number): number[] {
  if (!input || !input.trim()) return [];
  const parts = input.split(/[,，\s]+/);
  const result = new Set<number>();

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.includes('-') || trimmed.includes('~')) {
      const [startStr, endStr] = trimmed.split(/[-~]/);
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      if (!isNaN(start) && !isNaN(end)) {
        const from = Math.max(1, Math.min(start, end));
        const to = Math.min(max, Math.max(start, end));
        for (let i = from; i <= to; i++) result.add(i);
      }
    } else {
      const num = parseInt(trimmed, 10);
      if (!isNaN(num) && num >= 1 && num <= max) {
        result.add(num);
      }
    }
  }

  return Array.from(result).sort((a, b) => a - b);
}
