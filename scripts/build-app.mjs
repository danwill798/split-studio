import { execFileSync } from 'child_process';
import fs from 'fs';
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

// genderDetect.ts 显式从 /models/gender-detector/wasm/ 加载 ONNX Runtime WASM，
// 移除 Vite 从 onnxruntime-web 额外导出的重复 ~14MB .wasm 资产，避免双份打包
const distAssetsDir = path.join(packagerRoot, 'app', 'dist', 'assets');
if (fs.existsSync(distAssetsDir)) {
  for (const name of fs.readdirSync(distAssetsDir)) {
    if (/^ort-wasm.*\.wasm$/i.test(name)) {
      const full = path.join(distAssetsDir, name);
      const szMb = (fs.statSync(full).size / (1024 * 1024)).toFixed(2);
      fs.unlinkSync(full);
      console.log(`[build-app] Pruned duplicate Vite asset ${name} (-${szMb} MB)`);
    }
  }
}

console.log('=== [2/2] Building Fastify server + Electron runtime ===');
execFileSync(process.execPath, [path.join(packagerRoot, 'scripts', 'build-server.mjs')], {
  cwd: packagerRoot,
  stdio: 'inherit',
});
