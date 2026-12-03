import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packagerRoot = path.resolve(__dirname, '..');
const sourceRoot = 'D:\\Remotion\\split-studio';
const legacyStageDir = path.join(packagerRoot, 'stage');
const overridesDir = path.join(packagerRoot, 'overrides');

if (!fs.existsSync(sourceRoot)) {
  throw new Error(`Source directory not found: ${sourceRoot}`);
}

if (fs.existsSync(legacyStageDir)) {
  console.log(`[sync-source] Removing legacy stage/ directory...`);
  fs.rmSync(legacyStageDir, { recursive: true, force: true });
}

const syncTargets = ['src', 'public', 'index.html', 'LICENSE'];
for (const item of syncTargets) {
  const srcPath = path.join(sourceRoot, item);
  const dstPath = path.join(packagerRoot, item);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing required source entry: ${srcPath}`);
  }
  fs.rmSync(dstPath, { recursive: true, force: true });
  fs.cpSync(srcPath, dstPath, { recursive: true });
}

// Remove Remotion entry/root/still wrapper files replaced by overrides/src/still-renderer/main.tsx
const remotionWrappers = [
  'src/remotion/index.ts',
  'src/remotion/Root.tsx',
  'src/remotion/CardStill.tsx',
  'src/remotion/WatermarkStill.tsx',
  'src/remotion/SvgStill.tsx',
];
for (const rel of remotionWrappers) {
  const target = path.join(packagerRoot, rel);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { force: true });
  }
}

function patchTextFile(relPath, replacements) {
  const fullPath = path.join(packagerRoot, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing synced file for patch: ${fullPath}`);
  }
  let text = fs.readFileSync(fullPath, 'utf8');
  for (const [fromStr, toStr] of replacements) {
    if (!text.includes(fromStr)) {
      throw new Error(`[sync-source] Expected snippet not found in ${relPath}: ${fromStr}`);
    }
    text = text.split(fromStr).join(toStr);
  }
  fs.writeFileSync(fullPath, text, 'utf8');
}

patchTextFile('src/shared/defaults.ts', [
  ["outputDir = 'D:\\\\Remotion\\\\split-studio\\\\out'", "outputDir = ''"],
]);

patchTextFile('src/shared/migrate.ts', [
  ["'D:\\\\Remotion\\\\split-studio\\\\out'", "''"],
]);

patchTextFile('src/shared/ffmpeg-args.ts', [
  [
    "encoder: 'h264_nvenc' | 'libx264';",
    "encoder: 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';",
  ],
  [
    "  } else {\r\n    if (quality === 'ultra') {\r\n      args.push(\r\n        '-c:v', 'libx264',",
    [
      "  } else if (encoder === 'h264_videotoolbox') {",
      "    const vtQuality = quality === 'ultra' ? '72' : quality === 'fast' ? '58' : '65';",
      "    const vtMaxrate = quality === 'ultra' ? '28M' : quality === 'fast' ? '12M' : '18M';",
      "    const vtBufsize = quality === 'ultra' ? '56M' : quality === 'fast' ? '24M' : '36M';",
      "    args.push(",
      "      '-c:v', 'h264_videotoolbox',",
      "      '-q:v', vtQuality,",
      "      '-maxrate', vtMaxrate,",
      "      '-bufsize', vtBufsize,",
      "      '-g', '60',",
      "      '-profile:v', 'high',",
      "      '-pix_fmt', 'yuv420p'",
      "    );",
      "  } else {",
      "    if (quality === 'ultra') {",
      "      args.push(",
      "        '-c:v', 'libx264',",
    ].join('\r\n'),
  ],
]);

patchTextFile('src/server/services/queue.ts', [
  [
    "encoderUsed?: 'h264_nvenc' | 'libx264';",
    "encoderUsed?: 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';",
  ],
]);

patchTextFile('src/ui/api/index.ts', [
  [
    "encoder: 'auto' | 'h264_nvenc' | 'libx264';",
    "encoder: 'auto' | 'h264_nvenc' | 'h264_videotoolbox' | 'libx264';",
  ],
]);

patchTextFile('src/ui/App.tsx', [
  [
    "import { PromptModal } from './components/PromptModal.js';",
    "import { PromptModal } from './components/PromptModal.js';\r\nimport { FfmpegSetupModal } from './components/FfmpegSetupModal.js';",
  ],
  [
    "<PromptModal />",
    "<PromptModal />\r\n      <FfmpegSetupModal />",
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
    '<option value="h264_nvenc">⚡ 优先 NVIDIA NVENC 显卡硬件加速（Windows 独显推荐）</option>\r\n              <option value="h264_videotoolbox">🍎 Apple VideoToolbox 硬件加速（macOS M 芯片推荐）</option>',
  ],
  [
    "              <button\r\n                type=\"button\"\r\n                onClick={handleCheck}\r\n                disabled={isChecking}",
    [
      '              <div style={{ display: \'flex\', alignItems: \'center\', gap: 6 }}>',
      '                <button',
      '                  type="button"',
      "                  onClick={() => window.dispatchEvent(new Event('split-studio-open-ffmpeg-setup'))}",
      '                  className="ghost"',
      '                  style={{',
      '                    fontSize: 11,',
      "                    padding: '3px 10px',",
      "                    color: '#34d399',",
      "                    background: 'rgba(16, 185, 129, 0.1)',",
      "                    border: '1px solid rgba(16, 185, 129, 0.3)',",
      '                    borderRadius: 4,',
      '                  }}',
      '                >',
      '                  ⬇️ 一键安装/修复 FFmpeg',
      '                </button>',
      '                <button',
      '                  type="button"',
      '                  onClick={handleCheck}',
      '                  disabled={isChecking}',
    ].join('\r\n'),
  ],
  [
    "                <span>{isChecking ? '正在检测显卡...' : '⚡ 测试 NVENC 硬件加速'}</span>\r\n              </button>",
    "                <span>{isChecking ? '正在检测显卡...' : '⚡ 测试硬件加速'}</span>\r\n                </button>\r\n              </div>",
  ],
  [
    "cwd: 'D:\\\\Remotion\\\\split-studio'",
    "cwd: '<你的 Split Studio 源码目录>'",
  ],
]);

console.log(`[sync-source] Applying overrides from ${overridesDir}...`);
fs.cpSync(overridesDir, packagerRoot, { recursive: true, force: true });

console.log('[sync-source] Done.');
