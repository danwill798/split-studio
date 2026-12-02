import readline from 'readline';
import { handleMcpJsonRpc } from './protocol.js';
import { getSettings } from '../services/storage.js';

/**
 * Split Studio 标准 Stdio MCP 入口（供 Claude Desktop / Cursor / Antigravity 等 MCP 客户端调用）。
 *
 * 行为规范：
 * 1. 所有协议响应写 stdout，日志仅写 stderr（避免污染 JSON-RPC 流）。
 * 2. 严格遵守 settings.json 中的 mcpEnabled 开关（默认关闭）。
 * 3. 若本机 Split Studio 后端正在运行（5174 或 5184 端口），优先转发至本机 HTTP /mcp，
 *    从而确保正在打开的软件界面自动实时热刷新；若后端未启动，则在本进程直接执行。
 */

const rawOverrideUrl = process.env.SPLIT_STUDIO_MCP_URL?.trim();
const safeOverrideUrl =
  rawOverrideUrl && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(rawOverrideUrl)
    ? rawOverrideUrl
    : null;

const CANDIDATE_ENDPOINTS = [
  ...(safeOverrideUrl ? [safeOverrideUrl] : []),
  'http://127.0.0.1:5174/mcp',
  'http://127.0.0.1:5184/mcp',
];

async function tryForwardToRunningServer(rawLine: string): Promise<{ handled: boolean; body?: string }> {
  for (const url of CANDIDATE_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rawLine,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 202) return { handled: true };
      const text = await res.text();
      if (text) return { handled: true, body: text };
    } catch {
      // 该端口未启动，尝试下一个或回退本地执行
    }
  }
  return { handled: false };
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  // 若本地设置未开启 MCP 开关，直接拦截，不发请求
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      }) + '\n'
    );
    return;
  }

  if (getSettings().mcpEnabled) {
    const forwarded = await tryForwardToRunningServer(trimmed);
    if (forwarded.handled) {
      if (forwarded.body) process.stdout.write(`${forwarded.body}\n`);
      return;
    }
  }

  const res = await handleMcpJsonRpc(parsed);
  if (res) {
    process.stdout.write(`${JSON.stringify(res)}\n`);
  }
});

process.stderr.write('[split-studio-mcp] stdio bridge ready\n');
