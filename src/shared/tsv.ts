/**
 * TSV / 剪贴板表格解析器（完美适配 Excel、Google Sheets、CSV 剪贴板格式）
 * 支持单元格内带双引号转义 `""` 以及单元格内换行
 */
export function parseTSV(raw: string): string[][] {
  const rows: string[][] = [];
  let i = 0;
  const len = raw.length;

  while (i < len) {
    const cells: string[] = [];
    while (i < len) {
      let cell = '';
      if (raw[i] === '"') {
        i++;
        while (i < len) {
          if (raw[i] === '"') {
            if (i + 1 < len && raw[i + 1] === '"') {
              cell += '"';
              i += 2;
            } else {
              i++;
              break;
            }
          } else {
            cell += raw[i++];
          }
        }
      } else {
        while (i < len && raw[i] !== '\t' && raw[i] !== '\n' && raw[i] !== '\r') {
          cell += raw[i++];
        }
      }
      cells.push(cell);
      if (i < len && raw[i] === '\t') {
        i++;
        continue;
      }
      if (i < len && (raw[i] === '\n' || raw[i] === '\r')) {
        if (raw[i] === '\r' && i + 1 < len && raw[i + 1] === '\n') i++;
        i++;
        break;
      }
    }
    // 过滤掉全为空白的行
    if (cells.length > 0 && cells.some((c) => c.trim())) {
      rows.push(cells);
    }
  }

  return rows;
}
