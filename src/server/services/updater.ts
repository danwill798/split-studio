import fs from 'fs';
import path from 'path';
import https from 'https';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { cacheDir, getSettings, rootDir, saveSettings } from './storage.js';
import {
  formatHistoryReleases,
  isAllowedUpdateDownloadUrl,
  isBetaVersion,
  isSafeUpdateRelativePath,
  selectTargetRelease,
  type GitHubReleaseItem,
  type HistoryReleaseEntry,
  type ResolvedReleaseInfo,
  type UpdateChannel,
} from '../../shared/version.js';

export const DEFAULT_UPDATE_REPO = 'danwill798/split-studio';
const MAX_UPDATE_DOWNLOAD_BYTES = 300 * 1024 * 1024;

function resolveWindowsSystemExe(relSegments: string[], fallbackName: string): string {
  if (process.platform !== 'win32') return fallbackName;
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const candidate = path.join(sysRoot, ...relSegments);
  return fs.existsSync(candidate) ? candidate : fallbackName;
}

function runProcessChecked(
  cmd: string,
  args: string[],
  timeoutMs = 120000
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {}
      reject(new Error(`${path.basename(cmd)} 执行超时`));
    }, timeoutMs);
    proc.stdout?.on('data', (d) => {
      stdout += d.toString();
    });
    proc.stderr?.on('data', (d) => {
      stderr += d.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

export type UpdateStateKind =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'extracting'
  | 'ready'
  | 'error';

export interface UpdateStatusSnapshot {
  state: UpdateStateKind;
  message: string;
  percent: number;
  downloadedBytes?: number;
  totalBytes?: number;
  targetVersion?: string;
  isBeta?: boolean;
  isDowngrade?: boolean;
  releaseNotes?: string;
  checkedAt?: string;
}

let statusSnapshot: UpdateStatusSnapshot = {
  state: 'idle',
  message: '',
  percent: 0,
};
let pendingUpdate: ResolvedReleaseInfo | null = null;
let cachedHistory: HistoryReleaseEntry[] = [];
let isApplying = false;

export function getAppVersion(): string {
  try {
    if (process.env.SPLIT_STUDIO_APP_VERSION) return process.env.SPLIT_STUDIO_APP_VERSION;
  const pkgPath = path.join(rootDir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (typeof pkg?.version === 'string' && pkg.version.trim()) {
      return pkg.version.trim();
    }
  } catch {
    // fallback
  }
  return '1.1.0';
}

export function getUpdateChannel(): UpdateChannel {
  const ch = getSettings().updateChannel;
  return ch === 'beta' ? 'beta' : 'stable';
}

export function setUpdateChannel(channel: UpdateChannel): UpdateChannel {
  const safe: UpdateChannel = channel === 'beta' ? 'beta' : 'stable';
  const cur = getSettings();
  saveSettings({ ...cur, updateChannel: safe });
  return safe;
}

export function getUpdateInfo() {
  const version = getAppVersion();
  return {
    version,
    isBeta: isBetaVersion(version),
    channel: getUpdateChannel(),
    repo: DEFAULT_UPDATE_REPO,
    status: { ...statusSnapshot },
    pendingUpdate,
    history: cachedHistory,
  };
}

export function getUpdateStatus(): UpdateStatusSnapshot {
  return { ...statusSnapshot };
}

function httpGetJson(url: string, redirectsLeft = 4): Promise<any> {
  return new Promise((resolve, reject) => {
    if (!isAllowedUpdateDownloadUrl(url)) {
      return reject(new Error('不允许访问非白名单更新地址'));
    }
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `SplitStudio-Updater/${getAppVersion()}`,
          Accept: 'application/vnd.github.v3+json',
        },
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          res.resume();
          let nextUrl: string;
          try {
            nextUrl = new URL(res.headers.location, url).toString();
          } catch {
            return reject(new Error('无效的重定向更新地址'));
          }
          return httpGetJson(nextUrl, redirectsLeft - 1).then(resolve).catch(reject);
        }
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 5 * 1024 * 1024) {
            req.destroy();
            reject(new Error('更新接口响应体过大'));
          }
        });
        res.on('end', () => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            if (res.statusCode === 404) {
              return resolve([]);
            }
            if (res.statusCode === 403) {
              return reject(new Error('GitHub 接口请求受限，请稍后再试'));
            }
            return reject(new Error(`查询更新失败 (HTTP ${res.statusCode})`));
          }
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error('解析版本信息失败'));
          }
        });
      }
    );
    req.on('error', (err) => reject(new Error(`网络无法连接 GitHub：${err.message}`)));
    req.setTimeout(15000, () => {
      req.destroy();
      reject(new Error('连接 GitHub 超时，请检查网络或代理设置'));
    });
  });
}

function downloadFileChecked(
  url: string,
  destPath: string,
  onProgress: (percent: number, downloaded: number, total: number) => void,
  redirectsLeft = 5
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!isAllowedUpdateDownloadUrl(url)) {
      return reject(new Error('更新包下载链接不在 GitHub 官方白名单内'));
    }

    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `SplitStudio-Updater/${getAppVersion()}`,
          Accept: 'application/octet-stream',
        },
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          res.resume();
          let nextUrl: string;
          try {
            nextUrl = new URL(res.headers.location, url).toString();
          } catch {
            return reject(new Error('无效的更新包重定向地址'));
          }
          return downloadFileChecked(nextUrl, destPath, onProgress, redirectsLeft - 1)
            .then(resolve)
            .catch(reject);
        }

        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`下载更新包失败 (HTTP ${res.statusCode})`));
        }

        const total = parseInt(String(res.headers['content-length'] || '0'), 10) || 0;
        if (total > MAX_UPDATE_DOWNLOAD_BYTES) {
          res.resume();
          return reject(new Error(`更新包体积异常 (${total} bytes)，已拒绝下载`));
        }
        let downloaded = 0;
        let abortedForSize = false;
        const file = fs.createWriteStream(destPath);

        res.on('data', (chunk: Buffer) => {
          downloaded += chunk.length;
          if (downloaded > MAX_UPDATE_DOWNLOAD_BYTES) {
            abortedForSize = true;
            req.destroy();
            file.destroy();
            try {
              if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
            } catch {}
            reject(new Error('更新包下载体积超过 300MB 安全上限，已中止'));
            return;
          }
          if (total > 0) {
            onProgress(Math.min(100, Math.round((downloaded / total) * 100)), downloaded, total);
          }
        });

        res.pipe(file);

        file.on('finish', () => {
          if (abortedForSize) return;
          file.close(() => resolve(destPath));
        });
        file.on('error', (err) => {
          file.close(() => {
            try {
              fs.unlinkSync(destPath);
            } catch {}
            reject(err);
          });
        });
      }
    );

    req.on('error', (err) => {
      try {
        if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
      } catch {}
      reject(new Error(`下载中断：${err.message}`));
    });
    req.setTimeout(180000, () => {
      req.destroy();
      reject(new Error('下载更新包超时'));
    });
  });
}

async function assertSafeUpdateZipEntries(zipPath: string): Promise<void> {
  const tarCmd =
    process.platform === 'win32'
      ? resolveWindowsSystemExe(['System32', 'tar.exe'], 'tar')
      : fs.existsSync('/usr/bin/tar')
      ? '/usr/bin/tar'
      : 'tar';
  const listRes = await runProcessChecked(tarCmd, ['-tf', zipPath], 30000);
  if (listRes.code !== 0) {
    throw new Error(`更新包目录结构预检失败 (exit ${listRes.code})，已中止解压`);
  }
  let entryCount = 0;
  for (const rawLine of listRes.stdout.split(/\r?\n/)) {
    const entry = rawLine.trim();
    if (!entry) continue;
    entryCount++;
    if (
      /[\x00-\x1F]/.test(entry) ||
      /^([\\/]|[A-Za-z]:)/.test(entry) ||
      entry.split(/[\\/]/).includes('..')
    ) {
      throw new Error(`检测到更新包存在越界或非法路径条目，已拒绝解压: ${entry}`);
    }
  }
  if (entryCount === 0) {
    throw new Error('更新包内容为空或格式已损坏，已中止解压');
  }

  const verboseRes = await runProcessChecked(tarCmd, ['-tvf', zipPath], 30000);
  if (verboseRes.code !== 0) {
    throw new Error(`更新包条目权限预检失败 (exit ${verboseRes.code})，已中止解压`);
  }
  for (const rawLine of verboseRes.stdout.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (/^[lh][rwxst-]{9}/i.test(trimmed)) {
      throw new Error('检测到更新包内包含符号链接或硬链接条目，已拒绝解压');
    }
  }
}

async function expandZipArchive(zipPath: string, destDir: string): Promise<void> {
  await assertSafeUpdateZipEntries(zipPath);
  if (process.platform === 'win32') {
    const psCmd = resolveWindowsSystemExe(
      ['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'],
      'powershell.exe'
    );
    const esc = (p: string) => p.replace(/'/g, "''");
    const cmd = `Expand-Archive -LiteralPath '${esc(zipPath)}' -DestinationPath '${esc(destDir)}' -Force`;
    const res = await runProcessChecked(psCmd, ['-NoProfile', '-NonInteractive', '-Command', cmd], 180000);
    if (res.code !== 0) {
      throw new Error(res.stderr.trim() || `解压更新包失败 (exit ${res.code})`);
    }
    return;
  }
  // macOS 优先使用系统自带 /usr/bin/ditto 解压 zip（原生保留 UTF-8 中文文件名且无需额外依赖），Linux 回退 unzip / tar
  if (process.platform === 'darwin' && fs.existsSync('/usr/bin/ditto')) {
    const res = await runProcessChecked('/usr/bin/ditto', ['-x', '-k', zipPath, destDir], 180000);
    if (res.code !== 0) {
      throw new Error(res.stderr.trim() || `macOS 解压更新包失败 (exit ${res.code})`);
    }
    return;
  }
  const unzipCmd = fs.existsSync('/usr/bin/unzip') ? '/usr/bin/unzip' : 'unzip';
  const res = await runProcessChecked(unzipCmd, ['-oq', zipPath, '-d', destDir], 180000);
  if (res.code !== 0) {
    throw new Error(res.stderr.trim() || `解压更新包失败 (exit ${res.code})`);
  }
}

function collectFilesRecursive(baseDir: string, currentDir = baseDir): string[] {
  const out: string[] = [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(baseDir, full));
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, full));
    }
  }
  return out;
}

export async function checkForUpdates(channelOverride?: UpdateChannel) {
  const channel = channelOverride ? setUpdateChannel(channelOverride) : getUpdateChannel();
  const currentVersion = getAppVersion();

  statusSnapshot = {
    state: 'checking',
    message: '正在检查更新...',
    percent: 0,
  };

  try {
    const apiUrl = `https://api.github.com/repos/${DEFAULT_UPDATE_REPO}/releases?per_page=15`;
    const raw = await httpGetJson(apiUrl);
    const releases: GitHubReleaseItem[] = Array.isArray(raw) ? raw : [];

    cachedHistory = formatHistoryReleases(releases, 5);
    const target = selectTargetRelease(releases, currentVersion, channel);
    pendingUpdate = target;

    const checkedAt = new Date().toISOString();
    if (!target) {
      statusSnapshot = {
        state: 'up-to-date',
        message: '当前已是最新版本',
        percent: 0,
        checkedAt,
      };
      return {
        ok: true,
        currentVersion,
        channel,
        hasUpdate: false,
        update: null,
        history: cachedHistory,
        status: { ...statusSnapshot },
      };
    }

    statusSnapshot = {
      state: 'available',
      message: `发现新版本 v${target.version}`,
      percent: 0,
      targetVersion: target.version,
      isBeta: target.isBeta,
      isDowngrade: target.isDowngrade,
      releaseNotes: target.releaseNotes,
      checkedAt,
    };

    return {
      ok: true,
      currentVersion,
      channel,
      hasUpdate: true,
      update: target,
      history: cachedHistory,
      status: { ...statusSnapshot },
    };
  } catch (err) {
    const msg = (err as Error).message || '检查更新失败';
    statusSnapshot = {
      state: 'error',
      message: msg,
      percent: 0,
      checkedAt: new Date().toISOString(),
    };
    return {
      ok: false,
      error: msg,
      currentVersion,
      channel,
      hasUpdate: false,
      update: null,
      history: cachedHistory,
      status: { ...statusSnapshot },
    };
  }
}

export async function fetchHistoryReleases(forceRefresh = false) {
  if (!forceRefresh && cachedHistory.length > 0) {
    return { ok: true, releases: cachedHistory };
  }
  try {
    const apiUrl = `https://api.github.com/repos/${DEFAULT_UPDATE_REPO}/releases?per_page=15`;
    const raw = await httpGetJson(apiUrl);
    const releases: GitHubReleaseItem[] = Array.isArray(raw) ? raw : [];
    cachedHistory = formatHistoryReleases(releases, 5);
    return { ok: true, releases: cachedHistory };
  } catch (err) {
    return { ok: false, error: (err as Error).message || '加载历史版本失败', releases: cachedHistory };
  }
}

/**
 * 绿色包原地热更新：下载 zip -> 解压到临时目录 -> 自动跳过 data/out/cache 等用户目录 -> 备份旧文件 -> 覆盖程序文件
 */
export async function applyPendingUpdate() {
  if (process.env.SPLIT_STUDIO_PACKAGED === '1') {
    return {
      ok: false,
      error: '桌面安装版请点击「详情页」下载最新安装包升级（您的设置、工程与预设会自动保留）',
      htmlUrl: pendingUpdate?.htmlUrl || `https://github.com/${DEFAULT_UPDATE_REPO}/releases`,
    };
  }
  if (isApplying) {
    return { ok: false, error: '正在更新中，请稍候...' };
  }
  if (!pendingUpdate) {
    return { ok: false, error: '没有待安装的更新，请先检查更新' };
  }
  if (!pendingUpdate.downloadUrl) {
    return {
      ok: false,
      error: '该发布版本未附带绿色更新 zip 包，请点击详情页手动下载',
      htmlUrl: pendingUpdate.htmlUrl,
    };
  }

  const target = pendingUpdate;
  const downloadUrl = target.downloadUrl;
  if (!downloadUrl) {
    return {
      ok: false,
      error: '该发布版本未附带绿色更新 zip 包，请点击详情页手动下载',
      htmlUrl: target.htmlUrl,
    };
  }
  const expectedPrefix = `https://github.com/${DEFAULT_UPDATE_REPO}/releases/download/`;
  if (!downloadUrl.toLowerCase().startsWith(expectedPrefix.toLowerCase())) {
    return {
      ok: false,
      error: '更新包下载链接不属于官方仓库 Releases，已拦截安装',
    };
  }
  isApplying = true;
  const prevVersion = getAppVersion();
  const tmpDir = path.join(cacheDir, '.update-tmp');
  const extractDir = path.join(tmpDir, 'extracted');
  const zipPath = path.join(tmpDir, `SplitStudio-${target.version}.zip`);

  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });

    statusSnapshot = {
      state: 'downloading',
      message: `正在下载 v${target.version}... 0%`,
      percent: 0,
      targetVersion: target.version,
      isBeta: target.isBeta,
      releaseNotes: target.releaseNotes,
    };

    await downloadFileChecked(downloadUrl, zipPath, (percent, downloaded, total) => {
      statusSnapshot = {
        ...statusSnapshot,
        state: 'downloading',
        message: `正在下载 v${target.version}... ${percent}%`,
        percent,
        downloadedBytes: downloaded,
        totalBytes: total,
      };
    });

    statusSnapshot = {
      ...statusSnapshot,
      state: 'extracting',
      message: '正在安全解压并校验文件...',
      percent: 100,
    };

    if (target.assetDigest && /^sha256:[0-9a-f]{64}$/i.test(target.assetDigest)) {
      const expectedHex = target.assetDigest.slice('sha256:'.length).toLowerCase();
      const actualHex = crypto
        .createHash('sha256')
        .update(fs.readFileSync(zipPath))
        .digest('hex')
        .toLowerCase();
      if (actualHex !== expectedHex) {
        throw new Error('更新包 SHA-256 哈希校验不匹配，已中止安装');
      }
    }

    await expandZipArchive(zipPath, extractDir);

    // 若 zip 顶层仅有一个包裹目录（忽略 macOS __MACOSX / .DS_Store），自动剥离该外层目录
    let payloadRoot = extractDir;
    const topEntries = fs
      .readdirSync(extractDir, { withFileTypes: true })
      .filter((e) => e.name !== '__MACOSX' && e.name !== '.DS_Store' && !e.name.startsWith('._'));
    if (topEntries.length === 1 && topEntries[0].isDirectory() && !topEntries[0].isSymbolicLink()) {
      const candidate = path.join(extractDir, topEntries[0].name);
      if (
        fs.existsSync(path.join(candidate, 'package.json')) ||
        fs.existsSync(path.join(candidate, 'dist'))
      ) {
        payloadRoot = candidate;
      }
    }

    const relFiles = collectFilesRecursive(payloadRoot);
    const safeFiles = relFiles.filter((rel) => isSafeUpdateRelativePath(rel));
    if (safeFiles.length === 0) {
      throw new Error('更新包内未包含有效的程序文件');
    }

    // 备份即将被替换的文件，便于必要时回退
    const backupDir = path.join(cacheDir, '.update-backup', `v${prevVersion}-${Date.now()}`);
    const realRootDir = fs.realpathSync(rootDir);
    const realPayloadRoot = fs.realpathSync(payloadRoot);
    let copiedCount = 0;

    for (const rel of safeFiles) {
      const srcFile = path.join(payloadRoot, rel);
      const srcStat = fs.lstatSync(srcFile);
      if (!srcStat.isFile() || srcStat.isSymbolicLink()) {
        continue;
      }
      const realSrc = fs.realpathSync(srcFile);
      if (!realSrc.toLowerCase().startsWith(realPayloadRoot.toLowerCase() + path.sep)) {
        continue;
      }

      const destFile = path.resolve(rootDir, rel);
      if (!destFile.toLowerCase().startsWith(path.resolve(rootDir).toLowerCase() + path.sep)) {
        continue;
      }
      if (fs.existsSync(destFile) && fs.lstatSync(destFile).isSymbolicLink()) {
        continue;
      }
      if (fs.existsSync(destFile)) {
        const bakFile = path.join(backupDir, rel);
        fs.mkdirSync(path.dirname(bakFile), { recursive: true });
        fs.copyFileSync(destFile, bakFile);
      }
      fs.mkdirSync(path.dirname(destFile), { recursive: true });
      const realDestParent = fs.realpathSync(path.dirname(destFile));
      if (
        realDestParent.toLowerCase() !== realRootDir.toLowerCase() &&
        !realDestParent.toLowerCase().startsWith(realRootDir.toLowerCase() + path.sep)
      ) {
        throw new Error(`检测到目标父目录越界符号链接，已拒绝写入: ${rel}`);
      }
      fs.copyFileSync(srcFile, destFile);
      if (process.platform !== 'win32' && /\.(sh|command)$/i.test(destFile)) {
        try {
          fs.chmodSync(destFile, 0o755);
        } catch {}
      }
      copiedCount++;
    }

    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }

    statusSnapshot = {
      state: 'ready',
      message: `v${target.version} 已更新完成（已替换 ${copiedCount} 个文件，个人数据已完整保留），重启即可生效`,
      percent: 100,
      targetVersion: target.version,
      isBeta: target.isBeta,
      releaseNotes: target.releaseNotes,
    };

    return { ok: true, version: target.version, copiedCount, status: { ...statusSnapshot } };
  } catch (err) {
    const msg = (err as Error).message || '更新失败';
    statusSnapshot = {
      state: 'error',
      message: `更新失败：${msg}`,
      percent: 0,
      targetVersion: target.version,
    };
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
    return { ok: false, error: msg, status: { ...statusSnapshot } };
  } finally {
    isApplying = false;
  }
}
