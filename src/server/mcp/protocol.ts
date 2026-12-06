import { getSettings } from '../services/storage.js';
import { getAppVersion } from '../services/updater.js';
import { callMcpTool, MCP_TOOLS, McpRuntimeContext } from './tools.js';

export const MCP_PROTOCOL_VERSION = '2025-03-26';
export const MCP_SERVER_INFO = {
  name: 'split-studio-mcp',
  version: getAppVersion(),
};

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpHandlerOptions {
  /** 覆盖默认开关检查（测试用；默认读取 settings.json 的 mcpEnabled） */
  isEnabled?: () => boolean;
  context?: McpRuntimeContext;
}

export const MCP_DISABLED_ERROR_MESSAGE =
  'Split Studio MCP 接口当前处于关闭状态。请先在软件「设置 → MCP 外部 AI 控制接口」中打开开关后再试。';

/**
 * 标准 MCP JSON-RPC 2.0 调度入口（HTTP /mcp 与 stdio 共用同一套协议与权限开关）
 * 返回 null 表示该消息为 JSON-RPC notification，无需回包。
 */
export async function handleMcpJsonRpc(
  rawBody: unknown,
  options?: McpHandlerOptions
): Promise<JsonRpcResponse | null> {
  if (!rawBody || typeof rawBody !== 'object') {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC request' },
    };
  }

  const req = rawBody as Partial<JsonRpcRequest>;
  const hasId = req.id !== undefined;
  const id = req.id ?? null;

  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 envelope' },
    };
  }

  // Notification：无 id，不需要回包
  if (req.method === 'notifications/initialized' || req.method === 'notifications/cancelled') {
    return null;
  }

  // 严格检查设置中的 MCP 开关（默认关闭）
  const enabled = options?.isEnabled ? options.isEnabled() : Boolean(getSettings().mcpEnabled);
  if (!enabled) {
    if (!hasId) return null;
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32001,
        message: MCP_DISABLED_ERROR_MESSAGE,
      },
    };
  }

  switch (req.method) {
    case 'initialize': {
      const requestedVersion =
        typeof req.params?.protocolVersion === 'string'
          ? req.params.protocolVersion
          : MCP_PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: requestedVersion || MCP_PROTOCOL_VERSION,
          serverInfo: MCP_SERVER_INFO,
          capabilities: {
            tools: { listChanged: false },
          },
          instructions:
            'Split Studio 本地视频批量制作 MCP 接口。可查询/新增/修改任务与覆层，并调用 render_preview_frame 查看真实画面帧来微调排版和避让遮挡。',
        },
      };
    }

    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS,
        },
      };

    case 'tools/call': {
      const params = (req.params || {}) as Record<string, unknown>;
      const toolName = typeof params.name === 'string' ? params.name : '';
      const toolArgs =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};
      if (!toolName) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Missing params.name for tools/call' },
        };
      }
      const toolResult = await callMcpTool(toolName, toolArgs, options?.context);
      return {
        jsonrpc: '2.0',
        id,
        result: toolResult,
      };
    }

    default:
      if (!hasId) return null;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${req.method}` },
      };
  }
}
