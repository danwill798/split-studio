import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packagerRoot = path.resolve(__dirname, '..');
const sourceRoot = 'D:\\Remotion\\split-studio';
const noSync = process.argv.includes('--no-sync');

function runNode(scriptRelPath) {
  execFileSync(process.execPath, [path.join(packagerRoot, scriptRelPath)], {
    cwd: packagerRoot,
    stdio: 'inherit',
  });
}

if (!noSync && fs.existsSync(sourceRoot)) {
  console.log('=== Syncing source from D:\\Remotion\\split-studio ===');
  runNode('scripts/sync-source.mjs');
}

runNode('scripts/build-app.mjs');

console.log('=== Packaging Windows release with electron-builder ===');
fs.rmSync(path.join(packagerRoot, 'release'), { recursive: true, force: true });
const ebCli = path.join(packagerRoot, 'node_modules', 'electron-builder', 'cli.js');
execFileSync(process.execPath, [ebCli, '--win', '--config', path.join(packagerRoot, 'electron-builder.yml')], {
  cwd: packagerRoot,
  stdio: 'inherit',
});

const releaseDir = path.join(packagerRoot, 'release');
if (fs.existsSync(releaseDir)) {
  console.log('\n=== Release Artifacts ===');
  for (const entry of fs.readdirSync(releaseDir)) {
    const full = path.join(releaseDir, entry);
    const stat = fs.statSync(full);
    if (stat.isFile()) {
      console.log(`- ${full} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
    } else if (stat.isDirectory()) {
      console.log(`- ${full}/`);
    }
  }
}
