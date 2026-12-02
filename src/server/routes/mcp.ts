import { FastifyPluginAsync } from 'fastify';
import { getSettings } from '../services/storage.js';
import {
  handleMcpJsonRpc,
  MCP_DISABLED_ERROR_MESSAGE,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
} from '../mcp/protocol.js';
import { MCP_TOOLS } from '../mcp/tools.js';

/**
 * 本地 Streamable HTTP MCP 路由：
 * - GET  /mcp/status ：查询开关状态与可用工具数（供设置弹窗展示）
 * - POST /mcp        ：标准 MCP JSON-RPC 2.0 端点（默认关闭，需在设置中开启）
 */
const MAX_MCP_BATCH = 50;

export const mcpRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/mcp/status', async () => {
    const enabled = Boolean(getSettings().mcpEnabled);
    return {
      enabled,
      server: MCP_SERVER_INFO,
      protocolVersion: MCP_PROTOCOL_VERSION,
      toolsCount: MCP_TOOLS.length,
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    };
  });

  fastify.post('/mcp', async (req, reply) => {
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
