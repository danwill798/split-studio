import readline from 'readline';
import { handleMcpJsonRpc } from './protocol.js';
import { createVerifiedMcpForwarder } from './bridge.js';
import { getSettings, rootDir } from '../services/storage.js';
import { APP_ID, computeInstanceId } from '../services/runtime.js';

/**
 * Split Studio 标准 Stdio MCP 入口（供 Claude Desktop / Cursor / Antigravity 等 MCP 客户端调用）。
 *
 * 行为规范：
 * 1. 所有协议响应写 stdout，日志仅写 stderr（避免污染 JSON-RPC 流）。
 * 2. 严格遵守 settings.json 中的 mcpEnabled 开关（默认关闭）。
 * 3. 通过 data/runtime.json + /mcp/status 实例指纹（appId + rootDir + instanceId）严格校验：
 *    仅当本机运行的后端属于「当前完全相同的安装目录」时才转发至 HTTP /mcp 以实现界面实时热刷新；
 *    绝不误转发到其他软件或其他目录副本；若当前目录未启动前端服务，则在本进程直接执行。
 */

const forwardToVerifiedServer = createVerifiedMcpForwarder({
  overrideUrl: process.env.SPLIT_STUDIO_MCP_URL,
});

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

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
    const forwarded = await forwardToVerifiedServer(trimmed);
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

process.stderr.write(
  `[split-studio-mcp] stdio bridge ready (instance=${computeInstanceId(APP_ID, rootDir)}, root=${rootDir})\n`
);
