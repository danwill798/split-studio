import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { cacheDir, getSettings, saveSettings, userDataDir } from './storage.js';

export type InstallState =
  | 'idle'
  | 'downloading'
  | 'extracting'
  | 'verifying'
  | 'done'
  | 'error';

export interface FfmpegInstallStatus {
  state: InstallState;
  percent: number;
  downloadedMB: number;
  totalMB: number;
  message: string;
  error?: string;
  ffmpegPath?: string;
  ffprobePath?: string;
}

let currentStatus: FfmpegInstallStatus = {
  state: 'idle',
  percent: 0,
  downloadedMB: 0,
  totalMB: 0,
  message: '',
};

let activeAbortController: AbortController | null = null;
let installPromise: Promise<void> | null = null;

export function getInstallStatus(): FfmpegInstallStatus {
  return { ...currentStatus };
}

export function cancelFfmpegInstall(): void {
  if (activeAbortController) {
    try {
      activeAbortController.abort();
    } catch {
      // ignore
    }
  }
}

function setStatus(patch: Partial<FfmpegInstallStatus>): void {
  currentStatus = { ...currentStatus, ...patch };
}

function runCommand(cmd: string, args: string[], timeoutMs = 120000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {}
      reject(new Error(`${cmd} timeout after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    proc.stdout?.on('data', (d) => (stdout += d.toString()));
    proc.stderr?.on('data', (d) => (stderr += d.toString()));
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function downloadFileWithProgress(
  url: string,
  destPath: string,
  signal: AbortSignal,
  progressStart: number,
  progressSpan: number,
  label: string
): Promise<void> {
  const res = await fetch(url, { signal, redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} (${url})`);
  }

  const totalBytes = Number(res.headers.get('content-length') || 0);
  let downloadedBytes = 0;

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const writeStream = fs.createWriteStream(destPath);
  const bodyStream = Readable.fromWeb(res.body as any);

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      bodyStream.destroy();
      writeStream.destroy();
      reject(new Error('用户已取消下载'));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });

    bodyStream.on('data', (chunk: Buffer) => {
      downloadedBytes += chunk.length;
      const downloadedMB = Number((downloadedBytes / (1024 * 1024)).toFixed(1));
      const totalMB = totalBytes > 0 ? Number((totalBytes / (1024 * 1024)).toFixed(1)) : 0;
      const ratio = totalBytes > 0 ? Math.min(1, downloadedBytes / totalBytes) : 0;
      const percent = Math.round(progressStart + ratio * progressSpan);
      setStatus({
        state: 'downloading',
        percent,
        downloadedMB,
        totalMB,
        message:
          totalMB > 0
            ? `正在下载 ${label} (${downloadedMB} / ${totalMB} MB)...`
            : `正在下载 ${label} (${downloadedMB} MB)...`,
      });
    });

    bodyStream.on('error', (err) => {
      signal.removeEventListener('abort', onAbort);
      writeStream.destroy();
      reject(err);
    });

    writeStream.on('error', (err) => {
      signal.removeEventListener('abort', onAbort);
      bodyStream.destroy();
      reject(err);
    });

    writeStream.on('finish', () => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    });

    bodyStream.pipe(writeStream);
  });
}

async function extractZip(zipPath: string, destDir: string): Promise<void> {
  fs.mkdirSync(destDir, { recursive: true });
  if (process.platform === 'win32') {
    const sysRoot = process.env.SystemRoot || 'C:\\Windows';
    const tarExe = path.join(sysRoot, 'System32', 'tar.exe');
    const psExe = path.join(
      sysRoot,
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    );
    const tarCmd = fs.existsSync(tarExe) ? tarExe : 'tar';
    const psCmd = fs.existsSync(psExe) ? psExe : 'powershell.exe';

    try {
      const tarRes = await runCommand(tarCmd, ['-xf', zipPath, '-C', destDir], 180000);
      if (tarRes.code === 0) return;
    } catch {
      // fallback to PowerShell Expand-Archive
    }
    const escapedZip = zipPath.replace(/'/g, "''");
    const escapedDest = destDir.replace(/'/g, "''");
    const psRes = await runCommand(
      psCmd,
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${escapedZip}' -DestinationPath '${escapedDest}' -Force`,
      ],
      180000
    );
    if (psRes.code !== 0) {
      throw new Error(`解压压缩包失败: ${psRes.stderr || 'Expand-Archive failed'}`);
    }
    return;
  }

  const unzipRes = await runCommand('/usr/bin/unzip', ['-o', zipPath, '-d', destDir], 180000);
  if (unzipRes.code !== 0) {
    throw new Error(`解压压缩包失败: ${unzipRes.stderr || 'unzip failed'}`);
  }
}

function findFilesRecursive(dir: string, targetNames: Set<string>): Map<string, string> {
  const found = new Map<string, string>();
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        stack.push(full);
      } else if (e.isFile()) {
        const lower = e.name.toLowerCase();
        if (targetNames.has(lower) && !found.has(lower)) {
          found.set(lower, full);
        }
      }
    }
  }
  return found;
}

function installBinaryAtomic(srcPath: string, destPath: string): void {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpDest = `${destPath}.${process.pid}.tmp`;
  fs.copyFileSync(srcPath, tmpDest);
  if (process.platform !== 'win32') {
    fs.chmodSync(tmpDest, 0o755);
  }
  if (fs.existsSync(destPath)) {
    fs.unlinkSync(destPath);
  }
  fs.renameSync(tmpDest, destPath);
}

async function detectPreferredEncoder(ffmpegPath: string): Promise<'h264_nvenc' | 'h264_videotoolbox' | 'libx264'> {
  const candidates: Array<'h264_nvenc' | 'h264_videotoolbox'> =
    process.platform === 'darwin' ? ['h264_videotoolbox'] : ['h264_nvenc'];

  for (const enc of candidates) {
    try {
      const res = await runCommand(
        ffmpegPath,
        [
          '-y',
          '-f', 'lavfi',
          '-i', 'testsrc=size=320x240:rate=30',
          '-t', '0.2',
          '-c:v', enc,
          '-f', 'null',
          '-',
        ],
        8000
      );
      if (res.code === 0) return enc;
    } catch {
      // continue
    }
  }
  return 'libx264';
}

async function performInstall(opts?: { overrideUrl?: string }): Promise<void> {
  const controller = new AbortController();
  activeAbortController = controller;
  const signal = controller.signal;

  const tmpDir = path.join(cacheDir, 'ffmpeg-install-tmp', `${Date.now()}`);
  const extractDir = path.join(tmpDir, 'extracted');
  const binDir = path.join(userDataDir, 'bin');

  const ffmpegName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const ffprobeName = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';

  try {
    setStatus({
      state: 'downloading',
      percent: 0,
      downloadedMB: 0,
      totalMB: 0,
      error: undefined,
      message: '正在连接 FFmpeg 官方分发源...',
    });

    const allowTestUrl = process.env.SPLIT_STUDIO_ALLOW_TEST_URL === '1' && Boolean(opts?.overrideUrl);

    if (process.platform === 'win32' || allowTestUrl) {
      const urls = allowTestUrl
        ? [opts!.overrideUrl!]
        : [
            'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
            'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
          ];

      const zipPath = path.join(tmpDir, 'ffmpeg-pkg.zip');
      let lastErr: Error | null = null;
      for (let i = 0; i < urls.length; i++) {
        try {
          await downloadFileWithProgress(
            urls[i],
            zipPath,
            signal,
            0,
            85,
            i === 0 ? 'FFmpeg 引擎包' : 'FFmpeg 备用镜像包'
          );
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err as Error;
          if (signal.aborted) throw err;
        }
      }
      if (lastErr) throw lastErr;

      setStatus({ state: 'extracting', percent: 88, message: '正在解压 FFmpeg 组件...' });
      await extractZip(zipPath, extractDir);
    } else if (process.platform === 'darwin') {
      const macArch = process.arch === 'arm64' ? 'arm64' : 'amd64';
      const ffmpegZip = path.join(tmpDir, 'ffmpeg.zip');
      const ffprobeZip = path.join(tmpDir, 'ffprobe.zip');

      await downloadFileWithProgress(
        `https://ffmpeg.martin-riedl.de/redirect/latest/macos/${macArch}/release/ffmpeg.zip`,
        ffmpegZip,
        signal,
        0,
        45,
        'FFmpeg 主程序'
      );
      await downloadFileWithProgress(
        `https://ffmpeg.martin-riedl.de/redirect/latest/macos/${macArch}/release/ffprobe.zip`,
        ffprobeZip,
        signal,
        45,
        40,
        'FFprobe 探测程序'
      );

      setStatus({ state: 'extracting', percent: 88, message: '正在解压 FFmpeg 与 FFprobe...' });
      await extractZip(ffmpegZip, extractDir);
      await extractZip(ffprobeZip, extractDir);
    } else {
      throw new Error(`当前系统 (${process.platform}) 暂不支持自动下载，请手动安装 FFmpeg 并指定路径`);
    }

    if (signal.aborted) {
      throw new Error('用户已取消安装');
    }

    const found = findFilesRecursive(extractDir, new Set([ffmpegName, ffprobeName]));
    const foundFfmpeg = found.get(ffmpegName);
    const foundFfprobe = found.get(ffprobeName);
    if (!foundFfmpeg || !foundFfprobe) {
      throw new Error(`解压后未找到 ${ffmpegName} 或 ${ffprobeName}`);
    }

    const destFfmpeg = path.join(binDir, ffmpegName);
    const destFfprobe = path.join(binDir, ffprobeName);
    installBinaryAtomic(foundFfmpeg, destFfmpeg);
    installBinaryAtomic(foundFfprobe, destFfprobe);

    setStatus({ state: 'verifying', percent: 94, message: '正在校验 FFmpeg 与硬件加速支持...' });
    const ffVer = await runCommand(destFfmpeg, ['-version'], 10000);
    if (ffVer.code !== 0) {
      throw new Error(`FFmpeg 校验失败 (exit ${ffVer.code})`);
    }
    const fpVer = await runCommand(destFfprobe, ['-version'], 10000);
    if (fpVer.code !== 0) {
      throw new Error(`FFprobe 校验失败 (exit ${fpVer.code})`);
    }

    const bestEncoder = await detectPreferredEncoder(destFfmpeg);
    const cur = getSettings();
    saveSettings({
      ...cur,
      ffmpegPath: destFfmpeg,
      ffprobePath: destFfprobe,
      encoder: bestEncoder,
    });

    setStatus({
      state: 'done',
      percent: 100,
      message: 'FFmpeg 安装配置完成，已可导出视频！',
      ffmpegPath: destFfmpeg,
      ffprobePath: destFfprobe,
    });
  } catch (err) {
    setStatus({
      state: 'error',
      message: (err as Error).message || '安装失败',
      error: (err as Error).message || '安装失败',
    });
  } finally {
    activeAbortController = null;
    installPromise = null;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}

export function startFfmpegInstall(opts?: { overrideUrl?: string }): FfmpegInstallStatus {
  if (!installPromise) {
    installPromise = performInstall(opts);
  }
  return getInstallStatus();
}
