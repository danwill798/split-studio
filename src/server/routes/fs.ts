import { FastifyPluginAsync } from 'fastify';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { isUnsafePathInput } from '../security.js';
import { groupLooseFilesByDir } from '../../shared/media-pool.js';

function isSafeSingleEntryName(name: unknown): name is string {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return false;
  return !/[\\/:*?"<>|\x00-\x1F]/.test(trimmed);
}

function naturalSort(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

const DEFAULT_MEDIA_EXTS = [
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
  '.jpg',
  '.jpeg',
  '.png',
  '.apng',
  '.webp',
  '.gif',
  '.bmp',
];

export const SKIP_DIRS = new Set([
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  'appdata',
  'node_modules',
  '.git',
  '$recycle.bin',
  'system volume information',
  'recovery',
  'perflogs',
  'dist',
  'build',
  '.vite',
  '.next',
  '__pycache__',
  'library',
  'applications',
  'system',
  '已排除',
  'excluded',
  '_excluded',
  '.excluded',
  'trash',
  '已弃用',
]);

export interface ExcludeFileResult {
  ok: boolean;
  originalPath: string;
  newPath: string;
  fileName: string;
  excludeDir: string;
}

const EXCLUDABLE_MEDIA_EXTS = new Set([
  ...DEFAULT_MEDIA_EXTS,
  '.flv',
  '.wmv',
  '.mpg',
  '.mpeg',
  '.ts',
  '.3gp',
  '.mp3',
  '.wav',
  '.aac',
  '.m4a',
  '.flac',
  '.ogg',
  '.wma',
  '.svg',
  '.tiff',
  '.tif',
  '.avif',
  '.heic',
  '.heif',
]);

/**
 * 将指定媒体文件物理移动到当前目录下的排除子目录（默认「已排除」），
 * 支持同名防覆盖自动递增序号，以及跨驱动器 EXDEV 回退。
 */
export function excludeFileOnDisk(
  filePath: string,
  excludeDirName = '已排除'
): ExcludeFileResult {
  if (!filePath || typeof filePath !== 'string') {
    throw new Error('缺少 filePath 参数');
  }
  if (isUnsafePathInput(filePath)) {
    throw new Error('不允许操作网络共享路径 (UNC) 或非法文件路径');
  }

  const resolved = path.resolve(filePath);
  if (isUnsafePathInput(resolved)) {
    throw new Error('不允许操作网络共享路径 (UNC)');
  }
  const extLower = path.extname(resolved).toLowerCase();
  if (!EXCLUDABLE_MEDIA_EXTS.has(extLower)) {
    throw new Error(`仅允许排除音视频或图片素材文件，拒绝操作: ${extLower || '(无后缀)'}`);
  }
  if (!fs.existsSync(resolved)) {
    throw new Error(`文件不存在: ${resolved}`);
  }
  const stat = fs.lstatSync(resolved);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error(`目标路径不是普通文件或为符号链接: ${resolved}`);
  }

  const parentDir = path.dirname(resolved);
  const safeDirName = (excludeDirName || '已排除').trim().replace(/[\\/:*?"<>|]/g, '_') || '已排除';
  const targetDir = path.join(parentDir, safeDirName);

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const fileName = path.basename(resolved);
  const ext = path.extname(fileName);
  const baseName = path.basename(fileName, ext);

  let destPath = path.join(targetDir, fileName);
  let counter = 1;
  while (fs.existsSync(destPath)) {
    destPath = path.join(targetDir, `${baseName}_${counter++}${ext}`);
  }

  try {
    fs.renameSync(resolved, destPath);
  } catch (renameErr: any) {
    if (renameErr && (renameErr.code === 'EXDEV' || renameErr.code === 'EPERM')) {
      fs.copyFileSync(resolved, destPath);
      fs.unlinkSync(resolved);
    } else {
      throw renameErr;
    }
  }

  return {
    ok: true,
    originalPath: resolved,
    newPath: destPath,
    fileName,
    excludeDir: targetDir,
  };
}

/** 递归收集某个文件夹下的全部匹配文件 */
function collectFilesRecursive(
  dirPath: string,
  allowedExts: Set<string> | null,
  maxDepth = 5,
  currentDepth = 0
): string[] {
  if (currentDepth > maxDepth) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const files: string[] = [];
  const subDirs: string[] = [];

  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const fullPath = path.join(dirPath, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name.toLowerCase())) {
        subDirs.push(fullPath);
      }
    } else {
      const ext = path.extname(e.name).toLowerCase();
      if (!allowedExts || allowedExts.has(ext)) {
        files.push(fullPath);
      }
    }
  }

  files.sort(naturalSort);
  subDirs.sort(naturalSort);

  for (const sub of subDirs) {
    files.push(...collectFilesRecursive(sub, allowedExts, maxDepth, currentDepth + 1));
  }

  return files;
}

/** 文件类型 → Windows 对话框过滤器（固定映射，不拼接用户输入，避免脚本注入） */
const FILE_FILTERS: Record<string, string> = {
  video: '视频文件|*.mp4;*.mov;*.mkv;*.webm;*.avi;*.m4v|所有文件|*.*',
  audio: '音频文件|*.mp3;*.wav;*.aac;*.m4a;*.flac;*.ogg|所有文件|*.*',
  image: '图片文件|*.png;*.jpg;*.jpeg;*.webp|所有文件|*.*',
  media: '媒体文件|*.mp4;*.mov;*.mkv;*.webm;*.mp3;*.wav;*.aac;*.m4a;*.png;*.jpg;*.jpeg;*.webp|所有文件|*.*',
  table: '表格文件|*.xlsx;*.xls;*.csv;*.tsv|所有文件|*.*',
};

/**
 * 运行一段 PowerShell 并按行返回输出。
 * 关键：先把 PowerShell 的输出编码设为 UTF-8，否则中文 Windows 默认用 GBK 输出，
 * Node 按 UTF-8 解码会把中文路径变成乱码。
 */
function resolveWindowsBin(relSegments: string[], fallback: string): string {
  if (process.platform !== 'win32') return fallback;
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const full = path.join(sysRoot, ...relSegments);
  return fs.existsSync(full) ? full : fallback;
}

function runPowerShellLines(script: string, timeoutMs = 0): Promise<string[]> {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) => {
    const psExe = resolveWindowsBin(
      ['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'],
      'powershell.exe'
    );
    const fullScript = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n${script}`;
    const proc = spawn(psExe, ['-NoProfile', '-STA', '-Command', fullScript], {
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const finish = (lines: string[]) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(lines);
    };
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {}
        finish([]);
      }, timeoutMs);
    }
    proc.stdout.on('data', (d: Buffer) => chunks.push(d));
    proc.on('close', () => {
      const out = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '');
      finish(
        out
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
      );
    });
    proc.on('error', () => finish([]));
  });
}

/** macOS 原生 osascript 执行器（供浏览器非 Electron 模式下调用 Finder 原生对话框与窗口路径探测） */
function runAppleScriptLines(script: string, timeoutMs = 0): Promise<string[]> {
  if (process.platform !== 'darwin') return Promise.resolve([]);
  const bin = fs.existsSync('/usr/bin/osascript') ? '/usr/bin/osascript' : 'osascript';
  return new Promise((resolve) => {
    const proc = spawn(bin, ['-e', script]);
    const chunks: Buffer[] = [];
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const finish = (lines: string[]) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(lines);
    };
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {}
        finish([]);
      }, timeoutMs);
    }
    proc.stdout.on('data', (d: Buffer) => chunks.push(d));
    proc.on('close', () => {
      const out = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '');
      finish(
        out
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
      );
    });
    proc.on('error', () => finish([]));
  });
}

/** 用一个置顶的隐藏窗体作为对话框的父窗口，保证对话框弹在浏览器前面 */
const OWNER_FORM = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }
`;

export function validateOpenFolderPath(
  rawPath: unknown
): { ok: true; resolved: string } | { ok: false; error: string } {
  if (typeof rawPath !== 'string') {
    return { ok: false, error: 'Missing or invalid path parameter' };
  }
  const trimmed = rawPath.trim().replace(/^"+|"+$/g, '').trim();
  if (!trimmed || /[\x00-\x1F]/.test(trimmed)) {
    return { ok: false, error: 'Invalid folder path' };
  }
  if (/^(\\\\|\/\/)/.test(trimmed)) {
    return { ok: false, error: 'Network UNC paths are not allowed' };
  }
  const resolved = path.resolve(trimmed);
  if (/^(\\\\|\/\/)/.test(resolved)) {
    return { ok: false, error: 'Network UNC paths are not allowed' };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    return { ok: false, error: 'Path not found' };
  }
  if (!stat.isDirectory()) {
    return { ok: false, error: 'Target path must be a directory' };
  }
  return { ok: true, resolved };
}

export const fsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post<{ Body: { dir: string; exts?: string[]; recursive?: boolean } }>(
    '/api/fs/list',
    async (req, reply) => {
      const { dir, exts, recursive } = req.body || {};
      if (!dir) {
        return reply.status(400).send({ error: 'Missing dir parameter' });
      }
      if (isUnsafePathInput(dir)) {
        return reply.status(400).send({ error: 'Invalid or network UNC directory path' });
      }

      const resolved = path.resolve(dir);
      if (isUnsafePathInput(resolved)) {
        return reply.status(400).send({ error: 'Network UNC directory paths are not allowed' });
      }
      if (!fs.existsSync(resolved)) {
        return reply.status(404).send({ error: `Path not found: ${resolved}` });
      }
      const stat = fs.statSync(resolved);
      if (!stat.isDirectory()) {
        return { dir: resolved, items: [], isFile: true };
      }

      try {
        const allowedExts = exts ? new Set(exts.map((e) => e.toLowerCase())) : null;

        if (recursive) {
          const allFiles = collectFilesRecursive(resolved, allowedExts, 5, 0);
          const items = allFiles.map((fullPath) => {
            let size = 0;
            try {
              size = fs.statSync(fullPath).size;
            } catch {}
            return {
              name: path.basename(fullPath),
              path: fullPath,
              isDir: false,
              size,
            };
          });
          return { dir: resolved, items };
        }

        const entries = fs.readdirSync(resolved, { withFileTypes: true });
        const items = entries
          .map((e) => {
            const fullPath = path.join(resolved, e.name);
            const ext = path.extname(e.name).toLowerCase();
            const isDir = e.isDirectory();

            if (!isDir && allowedExts && !allowedExts.has(ext)) {
              return null;
            }

            let size = 0;
            try {
              if (!isDir) size = fs.statSync(fullPath).size;
            } catch {
              // ignore
            }

            return {
              name: e.name,
              path: fullPath,
              isDir,
              size,
            };
          })
          .filter(Boolean) as Array<{ name: string; path: string; isDir: boolean; size: number }>;

        items.sort((a, b) => {
          if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
          return naturalSort(a.name, b.name);
        });

        return { dir: resolved, items };
      } catch (err) {
        return reply.status(500).send({ error: (err as Error).message });
      }
    }
  );

  /**
   * 批量扫描一组绝对路径（支持多个文件夹、含子文件夹的父目录、或零散文件混排）
   * 返回每个文件夹的详情及展平后的总文件列表
   */
  fastify.post<{ Body: { paths: string[]; exts?: string[]; recursive?: boolean; filesOnly?: boolean } }>(
    '/api/fs/scan-paths',
    async (req) => {
      const rawPaths = Array.isArray(req.body?.paths) ? req.body.paths : [];
      const exts = req.body?.exts || DEFAULT_MEDIA_EXTS;
      const recursive = req.body?.recursive !== false;
      const filesOnly = req.body?.filesOnly === true;
      const allowedExts = new Set(exts.map((e) => e.toLowerCase()));

      const folders: Array<{
        folderPath: string;
        folderName: string;
        files: string[];
        sourceType: 'folder' | 'files';
      }> = [];
      const mountedDirs: string[] = [];
      const looseFiles: string[] = [];
      const allFilesSet = new Set<string>();

      for (const raw of rawPaths) {
        const cleaned = String(raw || '').trim().replace(/^["']|["']$/g, '');
        if (!cleaned || isUnsafePathInput(cleaned)) continue;
        const resolved = path.resolve(cleaned);
        if (isUnsafePathInput(resolved) || !fs.existsSync(resolved)) continue;

        try {
          const st = fs.statSync(resolved);
          if (st.isDirectory()) {
            if (filesOnly) continue;
            const files = recursive
              ? collectFilesRecursive(resolved, allowedExts, 5, 0)
              : fs
                  .readdirSync(resolved, { withFileTypes: true })
                  .filter((e) => !e.isDirectory() && allowedExts.has(path.extname(e.name).toLowerCase()))
                  .map((e) => path.join(resolved, e.name))
                  .sort(naturalSort);

            mountedDirs.push(resolved);
            folders.push({
              folderPath: resolved,
              folderName: path.basename(resolved) || resolved,
              files,
              sourceType: 'folder',
            });
            for (const f of files) allFilesSet.add(f);
          } else if (st.isFile()) {
            const ext = path.extname(resolved).toLowerCase();
            if (allowedExts.has(ext)) {
              looseFiles.push(resolved);
              allFilesSet.add(resolved);
            }
          }
        } catch {
          // ignore
        }
      }

      if (looseFiles.length > 0) {
        looseFiles.sort(naturalSort);
        const looseGroups = groupLooseFilesByDir(looseFiles);
        for (const g of looseGroups) {
          folders.push({
            folderPath: g.folderPath,
            folderName: g.folderName,
            files: g.files,
            sourceType: 'files',
          });
        }
      }

      return {
        folders,
        allFiles: Array.from(allFilesSet),
        mountedDirs,
        looseFiles,
      };
    }
  );

  /**
   * 针对浏览器（Chrome / Edge）直接拖入文件夹或文件时的本地真实路径反查接口：
   * 浏览器通过 webkitGetAsEntry 提取出被拖入文件夹名与内部样本文件的 { subPath, name, size }，
   * 后端在本地磁盘（优先从当前打开的资源管理器窗口、项目已知素材目录、桌面/下载及各盘符）
   * 极速 BFS 定位真实目录并返回完整媒体路径列表，无需上传文件字节！
   */
  fastify.post<{
    Body: {
      folders?: Array<{
        name: string;
        samples: Array<{ subPath: string; name: string; size: number }>;
      }>;
      files?: Array<{ name: string; size: number }>;
      hintDirs?: string[];
      exts?: string[];
    };
  }>('/api/fs/resolve-dropped', async (req) => {
    const reqFolders = (Array.isArray(req.body?.folders) ? req.body.folders : []).filter(
      (f) => f && isSafeSingleEntryName(f.name)
    );
    const reqFiles = (Array.isArray(req.body?.files) ? req.body.files : []).filter(
      (f) => f && isSafeSingleEntryName(f.name) && typeof f.size === 'number'
    );
    const hintDirs = Array.isArray(req.body?.hintDirs) ? req.body.hintDirs : [];
    const exts = Array.isArray(req.body?.exts)
      ? req.body.exts.filter((e) => typeof e === 'string' && EXCLUDABLE_MEDIA_EXTS.has(e.toLowerCase()))
      : DEFAULT_MEDIA_EXTS;
    const allowedExts = new Set((exts.length > 0 ? exts : DEFAULT_MEDIA_EXTS).map((e) => e.toLowerCase()));

    // 1. 收集高优候选根目录（打开的 Explorer 窗口 + 项目已有素材目录及其父级 + 常用用户目录 + 各盘符）
    const candidateRoots: string[] = [];
    const seenRoots = new Set<string>();
    const addRoot = (p: string) => {
      if (!p || isUnsafePathInput(p)) return;
      try {
        const norm = path.resolve(p);
        if (isUnsafePathInput(norm)) return;
        const key = norm.toLowerCase();
        if (!seenRoots.has(key) && fs.existsSync(norm) && fs.statSync(norm).isDirectory()) {
          seenRoots.add(key);
          candidateRoots.push(norm);
        }
      } catch {}
    };

    // 1a. 获取当前打开的资源管理器 / Finder 窗口路径（设 500ms 超时兜底）
    try {
      if (process.platform === 'win32') {
        const explorerPaths = await runPowerShellLines(
          `(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { try { $_.Document.Folder.Self.Path } catch {} }`,
          500
        );
        for (const ep of explorerPaths) {
          addRoot(ep);
        }
      } else if (process.platform === 'darwin') {
        const finderPaths = await runAppleScriptLines(
          'tell application "Finder"\nset outList to {}\nrepeat with w in Finder windows\ntry\nset end of outList to POSIX path of (target of w as alias)\nend try\nend repeat\nset AppleScript\'s text item delimiters to linefeed\nreturn outList as text\nend tell',
          500
        );
        for (const fp of finderPaths) {
          addRoot(fp);
        }
      }
    } catch {}

    // 1b. 项目已有媒体路径的父目录、祖父目录
    for (const h of hintDirs) {
      if (!h || isUnsafePathInput(h)) continue;
      try {
        const resolved = path.resolve(h);
        if (isUnsafePathInput(resolved)) continue;
        const st = fs.existsSync(resolved) ? fs.statSync(resolved) : null;
        const dir = st ? (st.isDirectory() ? resolved : path.dirname(resolved)) : path.dirname(resolved);
        addRoot(dir);
        addRoot(path.dirname(dir));
        addRoot(path.dirname(path.dirname(dir)));
      } catch {}
    }

    // 1c. 用户常用目录与盘符 / 外接磁盘根目录（兼容 Windows 盘符与 macOS Movies / Volumes）
    const home = os.homedir();
    for (const sub of ['Desktop', 'Downloads', 'Videos', 'Movies', 'Documents']) {
      addRoot(path.join(home, sub));
    }
    if (process.platform === 'win32') {
      for (const drive of ['D:\\', 'E:\\', 'F:\\', 'G:\\', 'H:\\', 'C:\\']) {
        addRoot(drive);
      }
    } else if (process.platform === 'darwin' && fs.existsSync('/Volumes')) {
      try {
        for (const vol of fs.readdirSync('/Volumes')) {
          addRoot(path.join('/Volumes', vol));
        }
      } catch {}
    }

    // 校验某个目录是否匹配拖入的 folder 描述
    const verifyFolderMatch = (
      dirPath: string,
      folderSpec: { name: string; samples: Array<{ subPath: string; name: string; size: number }> }
    ): boolean => {
      if (path.basename(dirPath).toLowerCase() !== folderSpec.name.toLowerCase()) {
        return false;
      }
      if (!folderSpec.samples || folderSpec.samples.length === 0) {
        return true;
      }
      const resolvedBase = path.resolve(dirPath);
      const basePrefix = resolvedBase.endsWith(path.sep) ? resolvedBase : resolvedBase + path.sep;
      for (const s of folderSpec.samples.slice(0, 3)) {
        const rel = String(s.subPath || s.name || '');
        if (!rel || rel.includes('\0')) return false;
        const targetFile = path.resolve(resolvedBase, rel);
        if (!targetFile.toLowerCase().startsWith(basePrefix.toLowerCase())) {
          return false;
        }
        try {
          const st = fs.statSync(targetFile);
          if (!st.isFile() || st.size !== s.size) return false;
        } catch {
          return false;
        }
      }
      return true;
    };

    const resolvedFolderPaths: Array<string | null> = new Array(reqFolders.length).fill(null);
    const resolvedFilePaths: Array<string | null> = new Array(reqFiles.length).fill(null);

    // 先快速检查每个 candidateRoot 下是否直接存在目标文件夹或目标文件（0秒命中）
    for (const root of candidateRoots) {
      for (let i = 0; i < reqFolders.length; i++) {
        if (resolvedFolderPaths[i]) continue;
        if (verifyFolderMatch(root, reqFolders[i])) {
          resolvedFolderPaths[i] = root;
          continue;
        }
        const directChild = path.join(root, reqFolders[i].name);
        if (fs.existsSync(directChild) && verifyFolderMatch(directChild, reqFolders[i])) {
          resolvedFolderPaths[i] = directChild;
        }
      }
      for (let j = 0; j < reqFiles.length; j++) {
        if (resolvedFilePaths[j]) continue;
        const directFile = path.join(root, reqFiles[j].name);
        try {
          const st = fs.statSync(directFile);
          if (st.isFile() && st.size === reqFiles[j].size) {
            resolvedFilePaths[j] = directFile;
          }
        } catch {}
      }
    }

    const needMore = () =>
      resolvedFolderPaths.some((p) => !p) || resolvedFilePaths.some((p) => !p);

    // 2. 若还有未命中的文件夹/文件，执行广度优先搜索 (BFS)，最多向下搜索 5 层（限时 3000ms）
    if (needMore()) {
      const deadline = Date.now() + 3000;
      const visitedDirs = new Set<string>();
      let queue: Array<{ dir: string; depth: number }> = candidateRoots.map((r) => ({
        dir: r,
        depth: 0,
      }));

      while (queue.length > 0 && needMore() && Date.now() < deadline) {
        const nextQueue: Array<{ dir: string; depth: number }> = [];

        for (const { dir, depth } of queue) {
          if (!needMore() || Date.now() >= deadline) break;
          const normKey = dir.toLowerCase();
          if (visitedDirs.has(normKey)) continue;
          visitedDirs.add(normKey);

          // 检查松散文件是否在此目录
          if (resolvedFilePaths.some((p) => !p)) {
            for (let j = 0; j < reqFiles.length; j++) {
              if (resolvedFilePaths[j]) continue;
              const candidateFile = path.join(dir, reqFiles[j].name);
              try {
                const st = fs.statSync(candidateFile);
                if (st.isFile() && st.size === reqFiles[j].size) {
                  resolvedFilePaths[j] = candidateFile;
                }
              } catch {}
            }
          }

          if (depth >= 4) continue;

          let entries: fs.Dirent[];
          try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
          } catch {
            continue;
          }

          for (const e of entries) {
            if (!e.isDirectory() || e.name.startsWith('.')) continue;
            const lowerName = e.name.toLowerCase();
            if (SKIP_DIRS.has(lowerName)) continue;

            const subDir = path.join(dir, e.name);

            // 检查是否匹配待查找的文件夹
            for (let i = 0; i < reqFolders.length; i++) {
              if (!resolvedFolderPaths[i] && lowerName === reqFolders[i].name.toLowerCase()) {
                if (verifyFolderMatch(subDir, reqFolders[i])) {
                  resolvedFolderPaths[i] = subDir;
                }
              }
            }

            nextQueue.push({ dir: subDir, depth: depth + 1 });
          }
        }

        queue = nextQueue;
      }
    }

    // 3. 汇总结果并递归读取命中文件夹内的全部媒体文件
    const folders: Array<{
      folderPath: string;
      folderName: string;
      files: string[];
      sourceType: 'folder' | 'files';
    }> = [];
    const mountedDirs: string[] = [];
    const allFilesSet = new Set<string>();

    for (const folderPath of resolvedFolderPaths) {
      if (!folderPath) continue;
      mountedDirs.push(folderPath);
      const files = collectFilesRecursive(folderPath, allowedExts, 5, 0);
      folders.push({
        folderPath,
        folderName: path.basename(folderPath) || folderPath,
        files,
        sourceType: 'folder',
      });
      for (const f of files) allFilesSet.add(f);
    }

    const validLooseFiles = resolvedFilePaths.filter(
      (p): p is string => typeof p === 'string' && p.length > 0 && allowedExts.has(path.extname(p).toLowerCase())
    );
    if (validLooseFiles.length > 0) {
      validLooseFiles.sort(naturalSort);
      for (const f of validLooseFiles) allFilesSet.add(f);
      const looseGroups = groupLooseFilesByDir(validLooseFiles);
      for (const g of looseGroups) {
        folders.push({
          folderPath: g.folderPath,
          folderName: g.folderName,
          files: g.files,
          sourceType: 'files',
        });
      }
    }

    return {
      folders,
      allFiles: Array.from(allFilesSet),
      mountedDirs,
      looseFiles: validLooseFiles,
    };
  });

  /** 原生"选择文件"对话框（默认方式）。multiple=true 可一次多选，返回顺序按文件名自然排序 */
  fastify.post<{ Body: { kind?: string; multiple?: boolean; title?: string } }>(
    '/api/fs/pick-files',
    async (req) => {
      const kind = req.body?.kind && FILE_FILTERS[req.body.kind] ? req.body.kind : 'media';
      const multiple = req.body?.multiple !== false;

      if (process.platform === 'darwin') {
        const promptText = multiple ? '选择文件（可按住 Cmd / Shift 多选）' : '选择文件';
        const multiClause = multiple ? ' with multiple selections allowed' : '';
        const script = multiple
          ? `set chosen to choose file with prompt "${promptText}"${multiClause}\nset outList to {}\nrepeat with f in chosen\nset end of outList to POSIX path of f\nend repeat\nset AppleScript's text item delimiters to linefeed\nreturn outList as text`
          : `set chosen to choose file with prompt "${promptText}"\nreturn POSIX path of chosen`;
        const lines = await runAppleScriptLines(script);
        const paths = lines.filter((p) => fs.existsSync(p)).sort(naturalSort);
        return { paths };
      }

      const title = multiple ? '选择文件（可按住 Ctrl / Shift 多选）' : '选择文件';
      const lines = await runPowerShellLines(`${OWNER_FORM}
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Multiselect = $${multiple ? 'true' : 'false'}
$dlg.Filter = '${FILE_FILTERS[kind]}'
$dlg.Title = '${title}'
if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
  foreach ($f in $dlg.FileNames) { Write-Output $f }
}
$owner.Dispose()
`);
      const paths = lines.filter((p) => fs.existsSync(p)).sort(naturalSort);
      return { paths };
    }
  );

  /** 原生"选择文件夹"对话框（只在需要整个文件夹时使用） */
  fastify.post('/api/fs/pick-folder', async () => {
    if (process.platform === 'darwin') {
      const lines = await runAppleScriptLines(
        'set chosen to choose folder with prompt "选择文件夹（若选总目录将自动递归读取子文件夹）"\nreturn POSIX path of chosen'
      );
      const picked = lines[0] ? path.resolve(lines[0]) : '';
      return { path: picked && fs.existsSync(picked) ? picked : null };
    }

    const lines = await runPowerShellLines(`${OWNER_FORM}
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = '选择文件夹（若选总目录将自动递归读取子文件夹）'
$dlg.ShowNewFolderButton = $true
if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dlg.SelectedPath
}
$owner.Dispose()
`);
    const picked = lines[0];
    return { path: picked && fs.existsSync(picked) ? picked : null };
  });

  /** 在资源管理器 / macOS Finder 中打开指定文件夹 */
  fastify.post<{ Body: { path: string } }>('/api/fs/open-folder', async (req, reply) => {
    const check = validateOpenFolderPath(req.body?.path);
    if (!check.ok) {
      return reply.status(400).send({ ok: false, error: check.error });
    }
    try {
      const openBin =
        process.platform === 'win32'
          ? resolveWindowsBin(['explorer.exe'], 'explorer.exe')
          : process.platform === 'darwin'
          ? fs.existsSync('/usr/bin/open')
            ? '/usr/bin/open'
            : 'open'
          : 'xdg-open';
      // 注意：explorer.exe 是 GUI 窗口进程，绝不能传 windowsHide: true（SW_HIDE 会导致资源管理器窗口被隐藏或无反应）
      const child = spawn(openBin, [check.resolved], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.on('error', () => {
        // 捕获启动异常，绝不让未处理的 EventEmitter error 击穿 Node 主进程
      });
      child.unref();
      return { ok: true };
    } catch (err) {
      return reply.status(500).send({ ok: false, error: (err as Error).message });
    }
  });

  /** 批量检查路径是否存在（素材失效检测）：返回不存在的路径（UNC 路径不发起 SMB 探测，直接视为失效） */
  fastify.post<{ Body: { paths?: string[] } }>('/api/fs/exists', async (req) => {
    const paths = Array.isArray(req.body?.paths) ? req.body.paths.slice(0, 50000) : [];
    const missing: string[] = [];
    for (const p of paths) {
      if (typeof p !== 'string' || !p.trim()) continue;
      if (isUnsafePathInput(p)) {
        missing.push(p);
        continue;
      }
      try {
        const resolved = path.resolve(p.trim());
        if (isUnsafePathInput(resolved) || !fs.existsSync(resolved)) {
          missing.push(p);
        }
      } catch {
        missing.push(p);
      }
    }
    return { missing };
  });

  /**
   * 素材重新关联：在用户挂载的新文件夹里，按文件名 / 文件夹名查找候选位置。
   * 只返回被请求名称的命中结果（不回传整盘清单），限时限深，避免卡死。
   */
  fastify.post<{ Body: { roots?: string[]; names?: string[]; dirNames?: string[] } }>(
    '/api/fs/relink-search',
    async (req) => {
      const roots = (Array.isArray(req.body?.roots) ? req.body.roots : [])
        .map((r) => String(r || '').trim().replace(/^["']|["']$/g, ''))
        .filter((r) => Boolean(r) && !isUnsafePathInput(r));
      const wantFiles = new Set(
        (Array.isArray(req.body?.names) ? req.body.names : []).map((n) => String(n).toLowerCase())
      );
      const wantDirs = new Set(
        (Array.isArray(req.body?.dirNames) ? req.body.dirNames : []).map((n) => String(n).toLowerCase())
      );
      const files: Record<string, string[]> = {};
      const dirs: Record<string, string[]> = {};
      const MAX_PER_NAME = 30;
      const MAX_DEPTH = 10;
      const deadline = Date.now() + 15000;
      let scannedDirs = 0;
      let truncated = false;
      const visited = new Set<string>();

      const push = (bucket: Record<string, string[]>, key: string, p: string) => {
        const list = bucket[key] || (bucket[key] = []);
        if (list.length < MAX_PER_NAME) list.push(p);
      };

      for (const raw of roots) {
        const root = path.resolve(raw);
        if (isUnsafePathInput(root)) continue;
        try {
          if (!fs.statSync(root).isDirectory()) continue;
        } catch {
          continue;
        }
        if (wantDirs.has(path.basename(root).toLowerCase())) push(dirs, path.basename(root).toLowerCase(), root);
        let queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
        while (queue.length > 0) {
          const next: Array<{ dir: string; depth: number }> = [];
          for (const { dir, depth } of queue) {
            if (Date.now() > deadline) {
              truncated = true;
              break;
            }
            const key = dir.toLowerCase();
            if (visited.has(key)) continue;
            visited.add(key);
            scannedDirs++;
            let entries: fs.Dirent[];
            try {
              entries = fs.readdirSync(dir, { withFileTypes: true });
            } catch {
              continue;
            }
            for (const e of entries) {
              const lower = e.name.toLowerCase();
              const full = path.join(dir, e.name);
              if (e.isDirectory()) {
                if (e.name.startsWith('.') || SKIP_DIRS.has(lower)) continue;
                if (wantDirs.has(lower)) push(dirs, lower, full);
                if (depth < MAX_DEPTH) next.push({ dir: full, depth: depth + 1 });
              } else if (wantFiles.has(lower)) {
                push(files, lower, full);
              }
            }
          }
          if (truncated) break;
          queue = next;
        }
        if (truncated) break;
      }
      return { files, dirs, scannedDirs, truncated };
    }
  );

  /** 将不合格的文件物理移动到当前目录下的排除子目录（默认「已排除」），防止后续再次随机抽中 */
  fastify.post<{ Body: { filePath: string; excludeDirName?: string } }>(
    '/api/fs/exclude-file',
    async (req, reply) => {
      try {
        const { filePath, excludeDirName = '已排除' } = req.body || {};
        const result = excludeFileOnDisk(filePath, excludeDirName);
        return result;
      } catch (err) {
        return reply.status(400).send({ ok: false, error: (err as Error).message });
      }
    }
  );
};
