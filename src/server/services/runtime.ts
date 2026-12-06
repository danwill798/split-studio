import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { dataDir, rootDir } from './storage.js';

export const APP_ID = 'split-studio';
export const MCP_INSTANCE_HEADER = 'x-split-studio-instance';

export interface RuntimeInfo {
  appId: string;
  instanceId: string;
  serverName: string;
  rootDir: string;
  port: number;
  host: string;
  pid: number;
  startedAt: string;
}

export interface RemoteMcpIdentity {
  appId?: unknown;
  instanceId?: unknown;
  rootDir?: unknown;
}

/** 统一规范化目录路径用于跨平台/大小写一致的指纹比对 */
export function normalizePathKey(p: string): string {
  const cleaned = String(p || '').trim();
  if (!cleaned) return '';
  return path.resolve(cleaned).replace(/[\\/]+$/, '').toLowerCase();
}

/** 根据 appId + 安装根目录生成稳定 8 位实例指纹，保证同机多软件与同软件多副本严格隔离 */
export function computeInstanceId(appId = APP_ID, targetRootDir = rootDir): string {
  const material = `${appId}::${normalizePathKey(targetRootDir)}`;
  return crypto.createHash('sha256').update(material).digest('hex').slice(0, 8);
}

/** 清洗自定义 MCP 服务名（仅允许字母、数字、下划线、短横线，避免破坏 JSON 配置键名） */
export function sanitizeMcpServerName(raw: unknown, fallback = APP_ID): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || fallback;
}

export function getRuntimeFilePath(baseDataDir = dataDir): string {
  return path.join(baseDataDir, 'runtime.json');
}

let activeRuntimeInfo: RuntimeInfo | null = null;

export function getCurrentRuntimeInfo(): RuntimeInfo | null {
  return activeRuntimeInfo;
}

export function setCurrentRuntimeInfo(info: RuntimeInfo | null): void {
  activeRuntimeInfo = info;
}

export function writeRuntimeFile(info: RuntimeInfo, baseDataDir = dataDir): void {
  activeRuntimeInfo = info;
  const filePath = getRuntimeFilePath(baseDataDir);
  try {
    if (!fs.existsSync(baseDataDir)) {
      fs.mkdirSync(baseDataDir, { recursive: true });
    }
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(info, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.warn('[Runtime] Failed to write runtime.json:', (err as Error).message);
  }
}

export function readRuntimeFile(baseDataDir = dataDir): RuntimeInfo | null {
  const filePath = getRuntimeFilePath(baseDataDir);
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.port === 'number' &&
      parsed.port > 0 &&
      typeof parsed.rootDir === 'string' &&
      typeof parsed.appId === 'string'
    ) {
      return parsed as RuntimeInfo;
    }
  } catch {
    // ignore corrupt/stale runtime file
  }
  return null;
}

/** 退出时仅清理属于当前进程的 runtime.json，绝不误删新启动实例的文件 */
export function clearRuntimeFileIfOwned(pid = process.pid, baseDataDir = dataDir): void {
  const filePath = getRuntimeFilePath(baseDataDir);
  try {
    const existing = readRuntimeFile(baseDataDir);
    if (existing && existing.pid === pid && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // ignore cleanup error
  }
}

/** 严格校验远端 /mcp/status 返回的身份是否与当前目录 100% 匹配，杜绝多软件/多副本端口串号 */
export function matchesInstanceIdentity(
  remote: RemoteMcpIdentity | null | undefined,
  expectedAppId = APP_ID,
  expectedRootDir = rootDir
): boolean {
  if (!remote || typeof remote !== 'object') return false;
  if (remote.appId !== expectedAppId) return false;
  const expectedId = computeInstanceId(expectedAppId, expectedRootDir);
  if (typeof remote.instanceId === 'string' && remote.instanceId.trim()) {
    if (remote.instanceId.trim() !== expectedId) return false;
  }
  if (typeof remote.rootDir === 'string' && remote.rootDir.trim()) {
    return normalizePathKey(remote.rootDir) === normalizePathKey(expectedRootDir);
  }
  return typeof remote.instanceId === 'string' && remote.instanceId.trim() === expectedId;
}

/** 构造推荐的无 npx 依赖绝对路径 Stdio MCP 启动参数（防 PATH/npx 崩溃与工作目录偏移） */
export function buildStdioLaunchSpec(targetRootDir = rootDir): {
  command: string;
  args: string[];
} {
  return {
    command: 'node',
    args: [
      path.join(targetRootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      path.join(targetRootDir, 'src', 'server', 'mcp', 'stdio.ts'),
    ],
  };
}
