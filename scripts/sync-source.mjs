import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packagerRoot = path.resolve(__dirname, '..');
const sourceRoot = process.env.SPLIT_STUDIO_SOURCE_DIR || 'D:\\Remotion\\split-studio';

if (!fs.existsSync(sourceRoot)) {
  throw new Error(`Source workspace not found: ${sourceRoot}`);
}

console.log(`[sync-source] Syncing from ${sourceRoot} -> ${packagerRoot}`);

function patchTextFile(relPath, replacements) {
  const fullPath = path.join(packagerRoot, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing target file to patch: ${fullPath}`);
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  let content = raw.replace(/\r\n/g, '\n');

  for (const [rawFind, rawReplace] of replacements) {
    const find = rawFind.replace(/\r\n/g, '\n');
    const replace = rawReplace.replace(/\r\n/g, '\n');
    if (!content.includes(find)) {
      throw new Error(`Failed to patch ${relPath}: expected snippet not found:\n${find}`);
    }
    content = content.replaceAll(find, replace);
  }

  fs.writeFileSync(fullPath, content.replace(/\n/g, eol), 'utf8');
  console.log(`[sync-source] Patched ${relPath}`);
}

const syncTargets = ['src', 'public', 'index.html', 'LICENSE'];
const stickersBackup = path.join(packagerRoot, '.tmp-stickers-backup');
const existingStickers = path.join(packagerRoot, 'public', 'stickers');
const srcStickersDir = path.join(sourceRoot, 'public', 'stickers');
const hasSourceStickers =
  fs.existsSync(srcStickersDir) && fs.readdirSync(srcStickersDir).length > 0;
if (!hasSourceStickers && fs.existsSync(existingStickers)) {
  fs.rmSync(stickersBackup, { recursive: true, force: true });
  fs.cpSync(existingStickers, stickersBackup, { recursive: true });
}

for (const item of syncTargets) {
  const srcPath = path.join(sourceRoot, item);
  const dstPath = path.join(packagerRoot, item);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing required source entry: ${srcPath}`);
  }
  fs.rmSync(dstPath, { recursive: true, force: true });
  fs.cpSync(srcPath, dstPath, { recursive: true });
}

if (fs.existsSync(stickersBackup)) {
  fs.rmSync(existingStickers, { recursive: true, force: true });
  fs.cpSync(stickersBackup, existingStickers, { recursive: true });
  fs.rmSync(stickersBackup, { recursive: true, force: true });
  console.log('[sync-source] Preserved packager MIT public/stickers (source public/stickers is empty)');
}

// Per release preference, exclude bundled public/fonts to keep desktop installers compact
const packagerFontsDir = path.join(packagerRoot, 'public', 'fonts');
if (fs.existsSync(packagerFontsDir)) {
  fs.rmSync(packagerFontsDir, { recursive: true, force: true });
  console.log('[sync-source] Excluded public/fonts from packaged release');
}

const remotionFilesToRemove = [
  'src/remotion/CardStill.tsx',
  'src/remotion/WatermarkStill.tsx',
  'src/remotion/SvgStill.tsx',
  'src/remotion/Root.tsx',
  'src/remotion/index.ts',
];
for (const rel of remotionFilesToRemove) {
  fs.rmSync(path.join(packagerRoot, rel), { force: true });
}

// 1. Remove hardcoded dev output path & personal watermark/phone defaults in defaults, store, wa-card, phone-groups
patchTextFile('src/shared/defaults.ts', [
  [
    "export function createDefaultProject(name = '未命名工程', outputDir = 'D:\\\\Remotion\\\\split-studio\\\\out'): Project {",
    "export function createDefaultProject(name = '未命名工程', outputDir = ''): Project {",
  ],
  [
    "    enabled: true,\n    type: 'text',\n    text: 'AI Generated #CZ',",
    "    enabled: false,\n    type: 'text',\n    text: 'AI Generated',",
  ],
  [
    "    text: 'Music generated with Suno AI',",
    "    text: 'Sample Text Watermark',",
  ],
]);

patchTextFile('src/ui/store/index.ts', [
  [
    "        text: item?.text ?? 'AI Generated #CZ',",
    "        text: item?.text ?? 'AI Generated',",
  ],
]);

patchTextFile('src/shared/phone-groups.ts', [
  ['+39 371 646 1545', '+1 555 010 0199'],
  ['+393716461545', '+15550100199'],
  ['+39 111 222 3333 | +39 444 555 6666', '+1 555 010 0101 | +1 555 010 0102'],
]);

patchTextFile('src/shared/wa-card.ts', [
  [
    "      layer.phones === '+00 0000 000 000\\n+00 1111 111 111' ||\n      layer.phones === '+33 755857485\\n+39 3791962408'",
    "      layer.phones === '+00 0000 000 000\\n+00 1111 111 111'",
  ],
  ['+44 7301 902 513', '+1 555 010 0100'],
]);

patchTextFile('src/ui/components/VideoKit/MultiPresetAssignModal.tsx', [
  ['+39 371 646 1545\\n+39 371 646 1888', '+1 555 010 0101\\n+1 555 010 0102'],
  ['+39 111... | +39 222...', '+1 555 010... | +1 555 011...'],
  ['+44 7700 900123 | +44 7700 900456', '+1 555 010 0123 | +1 555 010 0456'],
]);

patchTextFile('src/shared/migrate.ts', [
  [
    "const outputDir = typeof raw.outputDir === 'string' ? raw.outputDir : 'D:\\\\Remotion\\\\split-studio\\\\out';",
    "const outputDir = typeof raw.outputDir === 'string' ? raw.outputDir : '';",
  ],
]);

// 2. Add macOS VideoToolbox encoder support to shared ffmpeg-args builder
patchTextFile('src/shared/ffmpeg-args.ts', [
  [
    "  encoder: 'h264_nvenc' | 'libx264';",
    "  encoder: 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';",
  ],
  [
    "  } else {\n    if (quality === 'ultra') {",
    `  } else if (encoder === 'h264_videotoolbox') {
    const vtQuality = quality === 'ultra' ? '72' : quality === 'fast' ? '58' : '65';
    const vtBvArgs = sizeCap?.applied && sizeCap.videoTargetKbps ? ['-b:v', \`\${sizeCap.videoTargetKbps}k\`] : [];
    args.push(
      '-c:v', 'h264_videotoolbox',
      '-q:v', vtQuality,
      ...vtBvArgs,
      '-maxrate', maxRateArg,
      '-bufsize', bufSizeArg,
      '-g', '60',
      '-profile:v', 'high',
      '-pix_fmt', 'yuv420p'
    );
  } else {
    if (quality === 'ultra') {`,
  ],
]);

// 3. Queue types + macOS hardware concurrency guard
patchTextFile('src/server/services/queue.ts', [
  [
    "  encoderUsed?: 'h264_nvenc' | 'libx264';",
    "  encoderUsed?: 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';",
  ],
  [
    "if (!isCpuOnly && queueFfCheck.ok) {",
    "if (!isCpuOnly && process.platform !== 'darwin' && queueFfCheck.ok) {",
  ],
]);

// 4. Cross-platform fs.ts & dataDir sticker/project/render adaptations
patchTextFile('src/server/routes/fs.ts', [
  [
    "  '.next',\n  '__pycache__',",
    "  '.next',\n  '__pycache__',\n  'library',\n  'applications',\n  'system',",
  ],
  [
    'function runPowerShellLines(script: string, timeoutMs = 0): Promise<string[]> {\n  return new Promise((resolve) => {',
    'function runPowerShellLines(script: string, timeoutMs = 0): Promise<string[]> {\n  if (process.platform !== \'win32\') return Promise.resolve([]);\n  return new Promise((resolve) => {',
  ],
  [
    "    for (const drive of ['D:\\\\', 'E:\\\\', 'F:\\\\', 'G:\\\\', 'H:\\\\', 'C:\\\\']) {\n      addRoot(drive);\n    }",
    `    if (process.platform === 'win32') {
      for (const drive of ['D:\\\\', 'E:\\\\', 'F:\\\\', 'G:\\\\', 'H:\\\\', 'C:\\\\']) {
        addRoot(drive);
      }
    } else if (process.platform === 'darwin') {
      addRoot('/Volumes');
      addRoot(home);
    }`,
  ],
  [
    "      const explorerExe = resolveWindowsBin(['explorer.exe'], 'explorer.exe');\n      spawn(explorerExe, [check.resolved], { detached: true, stdio: 'ignore' });",
    `      const cmd =
        process.platform === 'win32'
          ? resolveWindowsBin(['explorer.exe'], 'explorer.exe')
          : process.platform === 'darwin'
          ? '/usr/bin/open'
          : 'xdg-open';
      spawn(cmd, [check.resolved], { detached: true, stdio: 'ignore' });`,
  ],
]);

patchTextFile('src/server/routes/projects.ts', [
  [
    "import { rootDir } from '../services/storage.js';",
    "import { dataDir, defaultOutputDir, getSettings, isDevHardcodedPath } from '../services/storage.js';",
  ],
  [
    "const projectsDir = path.join(rootDir, 'data', 'projects');",
    "const projectsDir = path.join(dataDir, 'projects');",
  ],
  [
    `    if (!fs.existsSync(filePath)) {
      if (name === 'default' || name === 'current') {
        const defaultProj = createDefaultProject('默认工程');
        fs.writeFileSync(filePath, JSON.stringify(defaultProj, null, 2), 'utf8');
        return defaultProj;
      }
      return reply.status(404).send({ error: \`Project not found: \${name}\` });
    }

    try {
      const stat = await fs.promises.stat(filePath);
      const cached = projectDataCache.get(filePath);
      if (cached && cached.mtimeMs === stat.mtimeMs) {
        return cached.project;
      }
      const raw = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
      const project: Project = sanitizeAndMigrateProject(raw);
      projectDataCache.set(filePath, { mtimeMs: stat.mtimeMs, project });
      return project;`,
    `    const fallbackOutDir = getSettings().outputDir || defaultOutputDir;
    if (!fs.existsSync(filePath)) {
      if (name === 'default' || name === 'current') {
        const defaultProj = createDefaultProject('默认工程', fallbackOutDir);
        fs.writeFileSync(filePath, JSON.stringify(defaultProj, null, 2), 'utf8');
        return defaultProj;
      }
      return reply.status(404).send({ error: \`Project not found: \${name}\` });
    }

    try {
      const stat = await fs.promises.stat(filePath);
      const cached = projectDataCache.get(filePath);
      if (cached && cached.mtimeMs === stat.mtimeMs) {
        const p = cached.project;
        if (!p.outputDir || isDevHardcodedPath(p.outputDir)) p.outputDir = fallbackOutDir;
        return p;
      }
      const raw = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
      const project: Project = sanitizeAndMigrateProject(raw);
      if (!project.outputDir || isDevHardcodedPath(project.outputDir)) {
        project.outputDir = fallbackOutDir;
      }
      projectDataCache.set(filePath, { mtimeMs: stat.mtimeMs, project });
      return project;`,
  ],
  [
    `      const sanitized = sanitizeAndMigrateProject(req.body);
      await writeProjectJsonAsync(filePath, sanitized);`,
    `      const sanitized = sanitizeAndMigrateProject(req.body);
      if (!sanitized.outputDir || isDevHardcodedPath(sanitized.outputDir)) {
        sanitized.outputDir = getSettings().outputDir || defaultOutputDir;
      }
      await writeProjectJsonAsync(filePath, sanitized);`,
  ],
]);

patchTextFile('src/server/routes/render.ts', [
  [
    "import { rootDir, getSettings, allocateDateOutputDir, resolveSafeOutputBaseDir } from '../services/storage.js';",
    "import {\n  allocateDateOutputDir,\n  dataDir,\n  defaultOutputDir,\n  getSettings,\n  isDevHardcodedPath,\n  resolveSafeOutputBaseDir,\n} from '../services/storage.js';",
  ],
  [
    "    const pDir = path.join(rootDir, 'data', 'projects');",
    "    const pDir = path.join(dataDir, 'projects');",
  ],
  [
    "    sanitizeAndMigrateProject(project);",
    `    sanitizeAndMigrateProject(project);
    const currentSettings = getSettings();
    if (!project.outputDir || isDevHardcodedPath(project.outputDir)) {
      project.outputDir = currentSettings.outputDir || defaultOutputDir;
    }`,
  ],
  [
    "    const presetsDir = path.join(rootDir, 'data', 'presets');",
    "    const presetsDir = path.join(dataDir, 'presets');",
  ],
]);

patchTextFile('src/server/routes/stickers.ts', [
  [
    "import { rootDir } from '../services/storage.js';",
    "import { dataDir } from '../services/storage.js';",
  ],
  [
    "const stickerCacheDir = path.join(rootDir, 'data', 'sticker-cache');",
    "const stickerCacheDir = path.join(dataDir, 'sticker-cache');",
  ],
  [
    "  const absPath = path.join(rootDir, relPath);",
    "  const absPath = path.join(stickerCacheDir, `fluent-${name}.svg`);",
  ],
]);

// 5. Desktop updater compatibility (reads app.getVersion() & avoids unpacking source over app.asar)
const packagerPkg = JSON.parse(fs.readFileSync(path.join(packagerRoot, 'package.json'), 'utf8'));
const appVersion = packagerPkg.version || '1.1.2';

patchTextFile('src/server/services/updater.ts', [
  [
    "  const pkgPath = path.join(rootDir, 'package.json');",
    "  if (process.env.SPLIT_STUDIO_APP_VERSION) return process.env.SPLIT_STUDIO_APP_VERSION;\n  const pkgPath = path.join(rootDir, 'package.json');",
  ],
  [
    "export async function applyPendingUpdate() {",
    `export async function applyPendingUpdate() {
  if (process.env.SPLIT_STUDIO_PACKAGED === '1') {
    return {
      ok: false,
      error: '桌面安装版请点击「详情页」下载最新安装包升级（您的设置、工程与预设会自动保留）',
      htmlUrl: pendingUpdate?.htmlUrl || \`https://github.com/\${DEFAULT_UPDATE_REPO}/releases\`,
    };
  }`,
  ],
]);

for (const uiVerFile of ['src/ui/components/TopMenuBar.tsx', 'src/ui/components/UpdatePanelCard.tsx']) {
  const full = path.join(packagerRoot, uiVerFile);
  if (fs.existsSync(full)) {
    const raw = fs.readFileSync(full, 'utf8');
    const replaced = raw.replace(/'1\.1\.[0-9]+'/g, `'${appVersion}'`);
    if (replaced !== raw) {
      fs.writeFileSync(full, replaced, 'utf8');
      console.log(`[sync-source] Updated fallback version in ${uiVerFile} -> ${appVersion}`);
    }
  }
}

// 6. UI updates (types, FFmpeg setup modal, clean placeholders)
patchTextFile('src/ui/api/index.ts', [
  [
    "  encoder: 'auto' | 'h264_nvenc' | 'libx264';",
    "  encoder: 'auto' | 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';",
  ],
]);

patchTextFile('src/ui/App.tsx', [
  [
    "import { PromptModal } from './components/PromptModal.js';",
    "import { PromptModal } from './components/PromptModal.js';\nimport { FfmpegSetupModal } from './components/FfmpegSetupModal.js';",
  ],
  [
    "      <PromptModal />\n    </div>",
    "      <PromptModal />\n      <FfmpegSetupModal />\n    </div>",
  ],
]);

patchTextFile('src/ui/components/SettingsDialog.tsx', [
  [
    'placeholder="例如: D:\\Remotion\\split-studio\\out"',
    'placeholder="例如: C:\\Users\\YourName\\Videos\\Split Studio"',
  ],
  [
    "useState<'auto' | 'h264_nvenc' | 'libx264'>('auto')",
    "useState<'auto' | 'h264_nvenc' | 'h264_videotoolbox' | 'libx264'>('auto')",
  ],
  [
    '<option value="h264_nvenc">⚡ 优先 NVIDIA NVENC 显卡硬件加速（无 N 卡时仍会自动安全回退 CPU）</option>',
    '<option value="h264_nvenc">⚡ 优先 NVIDIA NVENC 显卡硬件加速（Windows 独显推荐）</option>\n              <option value="h264_videotoolbox">🍎 Apple VideoToolbox 硬件加速（macOS M 芯片推荐）</option>',
  ],
  [
    `              <button
                type="button"
                onClick={handleCheck}
                disabled={isChecking}
                className="ghost"
                style={{
                  fontSize: 11,
                  padding: '3px 10px',
                  color: '#38bdf8',
                  background: 'rgba(56, 189, 248, 0.1)',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  borderRadius: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Zap size={12} />
                <span>{isChecking ? '正在检测显卡...' : '⚡ 测试 NVENC 硬件加速'}</span>
              </button>`,
    `              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event('split-studio-open-ffmpeg-setup'))}
                  className="ghost"
                  style={{
                    fontSize: 11,
                    padding: '3px 10px',
                    color: '#34d399',
                    background: 'rgba(16, 185, 129, 0.12)',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    borderRadius: 4,
                    cursor: 'pointer',
                  }}
                >
                  ⚡ 一键下载配置 FFmpeg
                </button>
                <button
                  type="button"
                  onClick={handleCheck}
                  disabled={isChecking}
                  className="ghost"
                  style={{
                    fontSize: 11,
                    padding: '3px 10px',
                    color: '#38bdf8',
                    background: 'rgba(56, 189, 248, 0.1)',
                    border: '1px solid rgba(56, 189, 248, 0.3)',
                    borderRadius: 4,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Zap size={12} />
                  <span>{isChecking ? '正在检测...' : '⚡ 测试硬件加速'}</span>
                </button>
              </div>`,
  ],
]);

// 7. Apply packager overrides (Electron main/preload, offscreen stills, cross-platform storage & settings)
const overridesRoot = path.join(packagerRoot, 'overrides');
function copyOverrideTree(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(overridesRoot, full);
    const dst = path.join(packagerRoot, rel);
    if (entry.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true });
      copyOverrideTree(full);
    } else {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(full, dst);
      console.log(`[sync-source] Applied override ${rel}`);
    }
  }
}

if (fs.existsSync(overridesRoot)) {
  copyOverrideTree(overridesRoot);
}

console.log('[sync-source] Completed.');
