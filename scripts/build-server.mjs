import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packagerRoot = path.resolve(__dirname, '..');
const appDir = path.join(packagerRoot, 'app');

const rootPkg = JSON.parse(fs.readFileSync(path.join(packagerRoot, 'package.json'), 'utf8'));

console.log('[build-server] Bundling Fastify backend with esbuild...');
await esbuild.build({
  entryPoints: [path.join(packagerRoot, 'src', 'server', 'index.ts')],
  outfile: path.join(appDir, 'dist-server', 'server.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  sourcemap: false,
  logLevel: 'info',
});

const electronOutDir = path.join(appDir, 'electron');
fs.mkdirSync(electronOutDir, { recursive: true });
fs.copyFileSync(
  path.join(packagerRoot, 'src', 'electron', 'main.cjs'),
  path.join(electronOutDir, 'main.cjs')
);
fs.copyFileSync(
  path.join(packagerRoot, 'src', 'electron', 'preload.cjs'),
  path.join(electronOutDir, 'preload.cjs')
);

const appPkg = {
  name: 'split-studio',
  version: rootPkg.version || '1.0.0',
  description: 'Split Studio lightweight desktop release',
  author: 'Split Studio Contributors',
  repository: 'https://github.com/danwill798/split-studio',
  license: 'MIT',
  main: 'electron/main.cjs',
  dependencies: {
    '@fastify/cors': rootPkg.dependencies['@fastify/cors'],
    '@fastify/static': rootPkg.dependencies['@fastify/static'],
    '@iconify-json/fluent-emoji': rootPkg.dependencies['@iconify-json/fluent-emoji'],
    fastify: rootPkg.dependencies.fastify,
    nanoid: rootPkg.dependencies.nanoid,
  },
};

const appPkgPath = path.join(appDir, 'package.json');
const nextPkgStr = JSON.stringify(appPkg, null, 2) + '\n';
const prevPkgStr = fs.existsSync(appPkgPath) ? fs.readFileSync(appPkgPath, 'utf8') : '';
fs.writeFileSync(appPkgPath, nextPkgStr, 'utf8');

const appNodeModules = path.join(appDir, 'node_modules');
if (!fs.existsSync(appNodeModules) || prevPkgStr !== nextPkgStr) {
  console.log('[build-server] Installing minimal runtime dependencies in app/...');
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && fs.existsSync(npmExecPath)) {
    execFileSync(process.execPath, [npmExecPath, 'install', '--omit=dev', '--prefer-offline'], {
      cwd: appDir,
      stdio: 'inherit',
    });
  } else if (process.platform === 'win32') {
    execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm.cmd install --omit=dev --prefer-offline'], {
      cwd: appDir,
      stdio: 'inherit',
    });
  } else {
    execFileSync('npm', ['install', '--omit=dev', '--prefer-offline'], {
      cwd: appDir,
      stdio: 'inherit',
    });
  }
} else {
  console.log('[build-server] app/node_modules up-to-date.');
}

console.log('[build-server] Done.');
