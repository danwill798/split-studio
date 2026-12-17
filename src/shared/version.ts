/**
 * 版本号解析、语义化比较与 GitHub Releases 双通道（正式版 / 测试版）筛选逻辑
 * 参考 VideoKit 更新机制：
 * - 正式版通道 (stable): tag 格式 v1.1.0（非 prerelease）
 * - 测试版通道 (beta):   tag 格式 v1.2.0-beta.1（prerelease）
 * - 当前为测试版且切回正式版通道时，允许降级回最新正式版
 */

export type UpdateChannel = 'stable' | 'beta';

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
  digest?: string;
}

export interface GitHubReleaseItem {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export interface ResolvedReleaseInfo {
  version: string;
  tagName: string;
  isBeta: boolean;
  isDowngrade: boolean;
  releaseNotes: string;
  publishedAt: string;
  htmlUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  assetSize: number;
  assetDigest?: string | null;
}

export interface HistoryReleaseEntry {
  version: string;
  tagName: string;
  isBeta: boolean;
  publishedAt: string;
  htmlUrl: string;
  winDownloadUrl: string | null;
  assetName: string | null;
  assetSize: number;
}

export function normalizeVersionTag(raw: string): string {
  return String(raw || '').trim().replace(/^v/i, '');
}

export function isBetaVersion(version: string): boolean {
  return /-(beta|alpha|rc|dev|pre)/i.test(String(version || ''));
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  preParts: Array<string | number>;
}

function parseSemver(raw: string): ParsedSemver {
  const clean = normalizeVersionTag(raw);
  const [corePart, prePart] = clean.split('-', 2);
  const nums = corePart.split('.').map((n) => {
    const parsed = parseInt(n, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
  const preParts: Array<string | number> = prePart
    ? prePart.split('.').map((p) => (/^\d+$/.test(p) ? parseInt(p, 10) : p.toLowerCase()))
    : [];
  return {
    major: nums[0] || 0,
    minor: nums[1] || 0,
    patch: nums[2] || 0,
    preParts,
  };
}

/**
 * 语义化版本比较：>0 表示 a > b，<0 表示 a < b，0 表示相等
 * 正式版高于同主次修订号的预发布版（1.2.0 > 1.2.0-beta.2 > 1.2.0-beta.1）
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  const aPre = pa.preParts;
  const bPre = pb.preParts;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    if (i >= aPre.length) return -1;
    if (i >= bPre.length) return 1;
    const xa = aPre[i];
    const xb = bPre[i];
    if (xa === xb) continue;
    if (typeof xa === 'number' && typeof xb === 'number') return xa - xb;
    if (typeof xa === 'number') return -1;
    if (typeof xb === 'number') return 1;
    return xa < xb ? -1 : 1;
  }
  return 0;
}

function findUpdateZipAsset(
  assets: GitHubReleaseAsset[] | undefined,
  platform: string = typeof process !== 'undefined' ? process.platform : 'win32'
): GitHubReleaseAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const zips = assets.filter((a) => String(a?.name || '').toLowerCase().endsWith('.zip'));
  if (zips.length === 0) return null;

  if (platform === 'darwin') {
    const macPreferred = zips.find((a) => {
      const n = String(a.name).toLowerCase();
      return n.includes('mac') || n.includes('darwin') || n.includes('osx') || n.includes('universal');
    });
    if (macPreferred) return macPreferred;
  } else if (platform === 'win32') {
    const nonMacZips = zips.filter((a) => {
      const n = String(a.name).toLowerCase();
      return !n.includes('mac') && !n.includes('darwin') && !n.includes('osx');
    });
    const winPreferred = nonMacZips.find((a) => {
      const n = String(a.name).toLowerCase();
      return n.includes('win') || n.includes('split') || n.includes('setup') || n.includes('update');
    });
    if (winPreferred) return winPreferred;
    if (nonMacZips.length > 0) return nonMacZips[0];
  }

  // 绿色代码更新包（纯跨平台源码 + 前端构建产物）双系统通用兜底
  const genericPreferred = zips.find((a) => {
    const n = String(a.name).toLowerCase();
    return n.includes('split') || n.includes('update') || n.includes('win');
  });
  return genericPreferred || zips[0];
}

function findWindowsDownloadAsset(assets: GitHubReleaseAsset[] | undefined): GitHubReleaseAsset | null {
  const zip = findUpdateZipAsset(assets);
  if (zip) return zip;
  if (!Array.isArray(assets)) return null;
  return (
    assets.find((a) => {
      const n = String(a?.name || '').toLowerCase();
      return n.endsWith('.exe') || n.endsWith('.dmg');
    }) || null
  );
}

/**
 * 从 GitHub Releases 列表中按当前通道（stable / beta）挑选目标更新版本
 */
export function selectTargetRelease(
  releases: GitHubReleaseItem[],
  currentVersion: string,
  channel: UpdateChannel,
  platform?: string
): ResolvedReleaseInfo | null {
  if (!Array.isArray(releases) || releases.length === 0) return null;

  const allowPrerelease = channel === 'beta';
  const currentIsBeta = isBetaVersion(currentVersion);
  const allowDowngradeToStable = channel === 'stable' && currentIsBeta;

  let best: ResolvedReleaseInfo | null = null;

  for (const rel of releases) {
    if (!rel || rel.draft) continue;
    const tagName = String(rel.tag_name || '').trim();
    const version = normalizeVersionTag(tagName);
    if (!version || !/^\d+\.\d+\.\d+/.test(version)) continue;

    const relIsBeta = Boolean(rel.prerelease) || isBetaVersion(version);
    if (!allowPrerelease && relIsBeta) continue;

    const cmp = compareSemver(version, currentVersion);
    const isDowngrade = cmp < 0 && allowDowngradeToStable && !relIsBeta;
    if (cmp <= 0 && !isDowngrade) continue;

    if (best && compareSemver(version, best.version) <= 0) {
      continue;
    }

    const zipAsset = findUpdateZipAsset(rel.assets, platform);
    const rawHtmlUrl = String(rel.html_url || '').trim();
    const safeHtmlUrl = isAllowedUpdateDownloadUrl(rawHtmlUrl) ? rawHtmlUrl : '';
    const rawDownloadUrl = zipAsset?.browser_download_url
      ? String(zipAsset.browser_download_url).trim()
      : '';
    const safeDownloadUrl =
      rawDownloadUrl && isAllowedUpdateDownloadUrl(rawDownloadUrl) ? rawDownloadUrl : null;
    const rawDigest = typeof zipAsset?.digest === 'string' ? zipAsset.digest.trim() : '';
    const safeDigest = /^sha256:[0-9a-f]{64}$/i.test(rawDigest) ? rawDigest.toLowerCase() : null;
    best = {
      version,
      tagName,
      isBeta: relIsBeta,
      isDowngrade,
      releaseNotes: String(rel.body || '').trim(),
      publishedAt: String(rel.published_at || ''),
      htmlUrl: safeHtmlUrl,
      downloadUrl: safeDownloadUrl,
      assetName: zipAsset?.name || null,
      assetSize: Number(zipAsset?.size || 0),
      assetDigest: safeDigest,
    };
  }

  return best;
}

/**
 * 格式化历史版本下载列表（展示最近 N 个非草稿 Release，便于遇到问题随时回退）
 */
export function formatHistoryReleases(
  releases: GitHubReleaseItem[],
  limit = 5
): HistoryReleaseEntry[] {
  if (!Array.isArray(releases)) return [];
  const items: HistoryReleaseEntry[] = [];

  for (const rel of releases) {
    if (!rel || rel.draft) continue;
    const tagName = String(rel.tag_name || '').trim();
    const version = normalizeVersionTag(tagName);
    if (!version || !/^\d+\.\d+\.\d+/.test(version)) continue;
    const asset = findWindowsDownloadAsset(rel.assets);
    const rawHtmlUrl = String(rel.html_url || '').trim();
    const rawWinUrl = asset?.browser_download_url ? String(asset.browser_download_url).trim() : '';
    items.push({
      version,
      tagName,
      isBeta: Boolean(rel.prerelease) || isBetaVersion(version),
      publishedAt: String(rel.published_at || ''),
      htmlUrl: isAllowedUpdateDownloadUrl(rawHtmlUrl) ? rawHtmlUrl : '',
      winDownloadUrl: rawWinUrl && isAllowedUpdateDownloadUrl(rawWinUrl) ? rawWinUrl : null,
      assetName: asset?.name || null,
      assetSize: Number(asset?.size || 0),
    });
    if (items.length >= limit) break;
  }

  return items;
}

/** 校验远程下载链接域名白名单（仅允许 GitHub Releases HTTPS 官方资源，防止 SSRF/恶意重定向） */
export function isAllowedUpdateDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'api.github.com' ||
      host.endsWith('.githubusercontent.com') ||
      host === 'codeload.github.com'
    );
  } catch {
    return false;
  }
}

/**
 * 更新解压时严格受保护的用户数据与环境目录（严禁覆盖，且拦截路径穿越）
 */
const PROTECTED_TOP_DIRS = new Set([
  'data',
  'out',
  'cache',
  'node_modules',
  '.git',
  'release',
  'bin',
]);

export function isSafeUpdateRelativePath(relPath: string): boolean {
  if (!relPath || typeof relPath !== 'string') return false;
  if (/[\x00-\x1F]/.test(relPath)) return false;
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.includes('\0')) return false;
  if (/^[a-zA-Z]:/.test(norm)) return false;
  const parts = norm.split('/').filter(Boolean);
  if (parts.length === 0) return false;
  if (parts.some((p) => p === '..' || p === '.' || p === '__MACOSX' || p === '.DS_Store' || p.startsWith('._'))) {
    return false;
  }
  const top = parts[0].toLowerCase();
  if (PROTECTED_TOP_DIRS.has(top) || top === '__macosx') return false;
  if (top === '.env' || top.startsWith('.env.')) return false;
  return true;
}
