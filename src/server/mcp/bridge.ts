import {
  APP_ID,
  computeInstanceId,
  matchesInstanceIdentity,
  MCP_INSTANCE_HEADER,
  readRuntimeFile,
} from '../services/runtime.js';
import { dataDir, rootDir } from '../services/storage.js';

export interface BridgeTargetOptions {
  expectedRootDir?: string;
  expectedDataDir?: string;
  overrideUrl?: string;
  fallbackPorts?: number[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface ForwardResult {
  handled: boolean;
  body?: string;
  targetUrl?: string;
}

function parseSafeLocalOrigin(rawUrl?: string): { origin: string; mcpUrl: string } | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(trimmed)) {
    return null;
  }
  try {
    const u = new URL(trimmed);
    const origin = u.origin;
    const pathname = u.pathname && u.pathname !== '/' ? u.pathname : '/mcp';
    return { origin, mcpUrl: `${origin}${pathname}` };
  } catch {
    return null;
  }
}

/**
 * 收集候选本地服务端点（按优先级排序、自动去重）：
 * 1. 显式环境变量 SPLIT_STUDIO_MCP_URL（仅允许本机地址）
 * 2. 本目录 data/runtime.json 中登记的真实监听端口
 * 3. 兜底默认端口（5174 / 5184）
 * 注意：每个候选地址在转发前都必须通过 /mcp/status 的 appId + rootDir + instanceId 校验，绝不串号。
 */
export function buildCandidateTargets(options: BridgeTargetOptions = {}): Array<{ origin: string; mcpUrl: string }> {
  const out: Array<{ origin: string; mcpUrl: string }> = [];
  const seen = new Set<string>();
  const add = (origin: string, mcpUrl = `${origin}/mcp`) => {
    const key = mcpUrl.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ origin, mcpUrl });
    }
  };

  const override = parseSafeLocalOrigin(options.overrideUrl);
  if (override) {
    add(override.origin, override.mcpUrl);
  }

  const rt = readRuntimeFile(options.expectedDataDir ?? dataDir);
  if (rt && rt.port > 0) {
    const host = rt.host === 'localhost' ? 'localhost' : '127.0.0.1';
    add(`http://${host}:${rt.port}`);
  }

  for (const port of options.fallbackPorts ?? [5174, 5184]) {
    add(`http://127.0.0.1:${port}`);
  }

  return out;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 探测并验证与当前目录 100% 匹配的本地运行实例。
 * 若某端口正在运行其他软件或其他目录的 Split Studio 副本，直接跳过绝不转发。
 */
export async function resolveVerifiedMcpTarget(
  options: BridgeTargetOptions = {}
): Promise<{ origin: string; mcpUrl: string; instanceId: string } | null> {
  const targetRoot = options.expectedRootDir ?? rootDir;
  const expectedId = computeInstanceId(APP_ID, targetRoot);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 1200;
  const candidates = buildCandidateTargets(options);

  for (const cand of candidates) {
    try {
      const res = await fetchJsonWithTimeout(
        `${cand.origin}/mcp/status`,
        { method: 'GET' },
        timeoutMs,
        fetchImpl
      );
      if (!res.ok) continue;
      const status = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (status && matchesInstanceIdentity(status, APP_ID, targetRoot)) {
        return { origin: cand.origin, mcpUrl: cand.mcpUrl, instanceId: expectedId };
      }
    } catch {
      // 该端口未监听或非本软件服务，跳过
    }
  }
  return null;
}

export function createVerifiedMcpForwarder(options: BridgeTargetOptions = {}) {
  let cached: { origin: string; mcpUrl: string; instanceId: string; expiresAt: number } | null = null;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 2000;

  return async function forwardLine(rawLine: string): Promise<ForwardResult> {
    const now = Date.now();
    let target = cached && cached.expiresAt > now ? cached : null;
    if (!target) {
      const resolved = await resolveVerifiedMcpTarget(options);
      if (!resolved) {
        cached = null;
        return { handled: false };
      }
      target = { ...resolved, expiresAt: now + 5000 };
      cached = target;
    }

    const tryPost = async (t: { mcpUrl: string; instanceId: string }): Promise<ForwardResult | null> => {
      try {
        const res = await fetchJsonWithTimeout(
          t.mcpUrl,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              [MCP_INSTANCE_HEADER]: t.instanceId,
            },
            body: rawLine,
          },
          timeoutMs,
          fetchImpl
        );
        // 409 表示目标端口已被别的目录实例占用，立刻放弃缓存并拒绝串号转发
        if (res.status === 409) {
          return null;
        }
        if (res.status === 202) {
          return { handled: true, targetUrl: t.mcpUrl };
        }
        const text = await res.text();
        if (text) {
          return { handled: true, body: text, targetUrl: t.mcpUrl };
        }
        return null;
      } catch {
        return null;
      }
    };

    const firstAttempt = await tryPost(target);
    if (firstAttempt) return firstAttempt;

    // 缓存端口失效或发生重启：清缓存后重新按指纹查找一次
    cached = null;
    const retryTarget = await resolveVerifiedMcpTarget(options);
    if (!retryTarget) return { handled: false };
    cached = { ...retryTarget, expiresAt: Date.now() + 5000 };
    const secondAttempt = await tryPost(retryTarget);
    return secondAttempt ?? { handled: false };
  };
}
