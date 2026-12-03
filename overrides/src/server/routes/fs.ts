import { FastifyPluginAsync } from 'fastify';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { isUnsafePathInput } from '../security.js';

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
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new Error(`目标路径不是文件: ${resolved}`);
  }

  const parentDir = path.dirname(resolved);
  const safeDirName =
    (excludeDirName || '已排除').trim().replace(/[\\/:*?"<>|]/g, '_') || '已排除';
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

const FILE_FILTERS: Record<string, string> = {
  video: '视频文件|*.mp4;*.mov;*.mkv;*.webm;*.avi;*.m4v|所有文件|*.*',
  audio: '音频文件|*.mp3;*.wav;*.aac;*.m4a;*.flac;*.ogg|所有文件|*.*',
  image: '图片文件|*.png;*.jpg;*.jpeg;*.webp|所有文件|*.*',
  media:
    '媒体文件|*.mp4;*.mov;*.mkv;*.webm;*.mp3;*.wav;*.aac;*.m4a;*.png;*.jpg;*.jpeg;*.webp|所有文件|*.*',
  table: '表格文件|*.xlsx;*.xls;*.csv;*.tsv|所有文件|*.*',
};

function runPowerShellLines(script: string, timeoutMs = 0): Promise<string[]> {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) => {
    const fullScript = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n${script}`;
    const proc = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', fullScript], {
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

  fastify.post<{ Body: { paths: string[]; exts?: string[]; recursive?: boolean } }>(
    '/api/fs/scan-paths',
    async (req) => {
      const rawPaths = Array.isArray(req.body?.paths) ? req.body.paths : [];
      const exts = req.body?.exts || DEFAULT_MEDIA_EXTS;
      const recursive = req.body?.recursive !== false;
      const allowedExts = new Set(exts.map((e) => e.toLowerCase()));

      const folders: Array<{ folderPath: string; folderName: string; files: string[] }> = [];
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
        const parentDir = path.dirname(looseFiles[0]);
        folders.push({
          folderPath: parentDir,
          folderName: `${path.basename(parentDir)} (选定${looseFiles.length}个)`,
          files: looseFiles,
        });
      }

      return {
        folders,
        allFiles: Array.from(allFilesSet),
        mountedDirs,
        looseFiles,
      };
    }
  );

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

    if (process.platform === 'win32') {
      try {
        const explorerPaths = await runPowerShellLines(
          `(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { try { $_.Document.Folder.Self.Path } catch {} }`,
          500
        );
        for (const ep of explorerPaths) {
          addRoot(ep);
        }
      } catch {}
    }

    for (const h of hintDirs) {
      if (!h || isUnsafePathInput(h)) continue;
      try {
        const resolved = path.resolve(h);
        if (isUnsafePathInput(resolved)) continue;
        const st = fs.existsSync(resolved) ? fs.statSync(resolved) : null;
        const dir = st
          ? st.isDirectory()
            ? resolved
            : path.dirname(resolved)
          : path.dirname(resolved);
        addRoot(dir);
        addRoot(path.dirname(dir));
        addRoot(path.dirname(path.dirname(dir)));
      } catch {}
    }

    const home = os.homedir();
    for (const sub of ['Desktop', 'Downloads', 'Videos', 'Movies', 'Documents']) {
      addRoot(path.join(home, sub));
    }
    if (process.platform === 'win32') {
      for (const drive of ['D:\\', 'E:\\', 'F:\\', 'G:\\', 'H:\\', 'C:\\']) {
        addRoot(drive);
      }
    } else if (process.platform === 'darwin') {
      addRoot('/Volumes');
      addRoot(home);
    }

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

    const folders: Array<{ folderPath: string; folderName: string; files: string[] }> = [];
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
      });
      for (const f of files) allFilesSet.add(f);
    }

    const validLooseFiles = resolvedFilePaths.filter(
      (p): p is string => typeof p === 'string' && p.length > 0 && allowedExts.has(path.extname(p).toLowerCase())
    );
    if (validLooseFiles.length > 0) {
      validLooseFiles.sort(naturalSort);
      for (const f of validLooseFiles) allFilesSet.add(f);
      const parentDir = path.dirname(validLooseFiles[0]);
      folders.push({
        folderPath: parentDir,
        folderName: `${path.basename(parentDir)} (选定${validLooseFiles.length}个)`,
        files: validLooseFiles,
      });
    }

    return {
      folders,
      allFiles: Array.from(allFilesSet),
      mountedDirs,
      looseFiles: validLooseFiles,
    };
  });

  fastify.post<{ Body: { kind?: string; multiple?: boolean; title?: string } }>(
    '/api/fs/pick-files',
    async (req) => {
      if (process.platform !== 'win32') {
        return { paths: [] };
      }
      const kind = req.body?.kind && FILE_FILTERS[req.body.kind] ? req.body.kind : 'media';
      const multiple = req.body?.multiple !== false;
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

  fastify.post('/api/fs/pick-folder', async () => {
    if (process.platform !== 'win32') {
      return { path: null };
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

  fastify.post<{ Body: { path: string } }>('/api/fs/open-folder', async (req, reply) => {
    const check = validateOpenFolderPath(req.body?.path);
    if (!check.ok) {
      return reply.status(400).send({ ok: false, error: check.error });
    }
    try {
      const cmd =
        process.platform === 'win32'
          ? 'explorer.exe'
          : process.platform === 'darwin'
          ? 'open'
          : 'xdg-open';
      spawn(cmd, [check.resolved], { detached: true, stdio: 'ignore' });
      return { ok: true };
    } catch (err) {
      return reply.status(500).send({ ok: false, error: (err as Error).message });
    }
  });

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
