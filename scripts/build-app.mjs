import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packagerRoot = path.resolve(__dirname, '..');

function runBin(binName, args) {
  const ext = process.platform === 'win32' ? '.cmd' : '';
  const binPath = path.join(packagerRoot, 'node_modules', '.bin', `${binName}${ext}`);
  execFileSync(binPath, args, {
    cwd: packagerRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

console.log('=== [1/2] Building UI + still-renderer with Vite ===');
runBin('vite', ['build', '--config', path.join(packagerRoot, 'vite.config.ts')]);

console.log('=== [2/2] Building Fastify server + Electron runtime ===');
execFileSync(process.execPath, [path.join(packagerRoot, 'scripts', 'build-server.mjs')], {
  cwd: packagerRoot,
  stdio: 'inherit',
});
