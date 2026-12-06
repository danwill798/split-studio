import { FastifyPluginAsync } from 'fastify';
import { getSettings, rootDir } from '../services/storage.js';
import {
  APP_ID,
  buildStdioLaunchSpec,
  computeInstanceId,
  getCurrentRuntimeInfo,
  MCP_INSTANCE_HEADER,
  sanitizeMcpServerName,
} from '../services/runtime.js';
import {
  handleMcpJsonRpc,
  MCP_DISABLED_ERROR_MESSAGE,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
} from '../mcp/protocol.js';
import { MCP_TOOLS } from '../mcp/tools.js';

/**
 * 本地 Streamable HTTP MCP 路由：
 * - GET  /mcp/status ：查询开关状态、运行目录指纹、监听端口、可用工具数与推荐接入配置
 * - POST /mcp        ：标准 MCP JSON-RPC 2.0 端点（默认关闭，需在设置中开启；支持实例指纹头防串号）
 */
const MAX_MCP_BATCH = 50;

export const mcpRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/mcp/status', async (req) => {
    const settings = getSettings();
    const enabled = Boolean(settings.mcpEnabled);
    const runtime = getCurrentRuntimeInfo();
    const host = runtime?.host || '127.0.0.1';
    const reqPortMatch = typeof req.headers.host === 'string' ? /:(\d+)$/.exec(req.headers.host) : null;
    const port = runtime?.port || (reqPortMatch ? Number(reqPortMatch[1]) : 5174);
    const instanceId = runtime?.instanceId || computeInstanceId(APP_ID, rootDir);
    const serverName = sanitizeMcpServerName(settings.mcpServerName, APP_ID);
    const stdio = buildStdioLaunchSpec(rootDir);

    return {
      enabled,
      appId: APP_ID,
      instanceId,
      serverName,
      rootDir,
      host,
      port,
      pid: process.pid,
      startedAt: runtime?.startedAt || null,
      httpEndpoint: `http://${host}:${port}/mcp`,
      stdioCommand: stdio.command,
      stdioArgs: stdio.args,
      server: MCP_SERVER_INFO,
      protocolVersion: MCP_PROTOCOL_VERSION,
      toolsCount: MCP_TOOLS.length,
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    };
  });

  fastify.post('/mcp', async (req, reply) => {
    const expectedInstanceId = getCurrentRuntimeInfo()?.instanceId || computeInstanceId(APP_ID, rootDir);
    const rawHeaderId = req.headers[MCP_INSTANCE_HEADER];
    const requestedInstanceId = Array.isArray(rawHeaderId) ? rawHeaderId[0] : rawHeaderId;
    if (
      typeof requestedInstanceId === 'string' &&
      requestedInstanceId.trim() &&
      requestedInstanceId.trim() !== expectedInstanceId
    ) {
      const body = req.body as { id?: string | number | null } | undefined;
      return reply.status(409).send({
        jsonrpc: '2.0',
        id: body?.id ?? null,
        error: {
          code: -32002,
          message: `MCP 实例目录不匹配（请求指纹 ${requestedInstanceId.trim()}，当前实例 ${expectedInstanceId} @ ${rootDir}），已拦截以防端口串号。`,
        },
      });
    }

    if (!getSettings().mcpEnabled) {
      const body = req.body as { id?: string | number | null } | undefined;
      return reply.status(403).send({
        jsonrpc: '2.0',
        id: body?.id ?? null,
        error: {
          code: -32001,
          message: MCP_DISABLED_ERROR_MESSAGE,
        },
      });
    }

    // 支持单条请求与 JSON-RPC 批量数组（限制单批条数，防超大批量触发事件循环/资源耗尽）
    if (Array.isArray(req.body)) {
      if (req.body.length > MAX_MCP_BATCH) {
        return reply.status(400).send({
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32600,
            message: `JSON-RPC batch size exceeds limit (${MAX_MCP_BATCH})`,
          },
        });
      }
      const responses = [];
      for (const item of req.body) {
        const res = await handleMcpJsonRpc(item);
        if (res) responses.push(res);
      }
      if (responses.length === 0) return reply.status(202).send();
      return reply.status(200).send(responses);
    }

    const res = await handleMcpJsonRpc(req.body);
    if (!res) {
      return reply.status(202).send();
    }
    return reply.status(200).send(res);
  });
};
