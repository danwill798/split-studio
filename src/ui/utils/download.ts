/**
 * 触发本地浏览器/客户端下载 JSON 格式文件
 */
export function downloadJsonFile(filename: string, data: any): void {
  const jsonStr = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.json') ? filename : `${filename}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * 打开系统原生文件选择器，异步读取并解析本地选中的 JSON 文件内容
 */
export function readLocalJsonFile(): Promise<{ filename: string; content: any }> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = (e: any) => {
      const file = e.target?.files?.[0];
      if (!file) {
        reject(new Error('未选择任何文件'));
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target?.result as string);
          resolve({ filename: file.name, content: parsed });
        } catch (err) {
          reject(new Error(`JSON 解析失败: ${(err as Error).message}`, { cause: err }));
        }
      };
      reader.onerror = () => reject(new Error('读取文件时发生错误'));
      reader.readAsText(file, 'utf-8');
    };
    input.click();
  });
}
