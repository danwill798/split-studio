import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packagerRoot = path.resolve(__dirname, '..');

console.log('=== [1/2] Building UI + still-renderer with Vite ===');
const viteCli = path.join(packagerRoot, 'node_modules', 'vite', 'bin', 'vite.js');
execFileSync(process.execPath, [viteCli, 'build', '--config', path.join(packagerRoot, 'vite.config.ts')], {
  cwd: packagerRoot,
  stdio: 'inherit',
});

console.log('=== [2/2] Building Fastify server + Electron runtime ===');
execFileSync(process.execPath, [path.join(packagerRoot, 'scripts', 'build-server.mjs')], {
  cwd: packagerRoot,
  stdio: 'inherit',
});
