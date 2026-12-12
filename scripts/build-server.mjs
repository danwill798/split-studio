import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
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

// Slim packaged app/node_modules without losing any runtime functionality or LICENSE notices:
// 1) Pre-compress @iconify-json/fluent-emoji/icons.json (98.9 MB raw JSON in uncompressed ASAR -> ~11 MB .gz)
const fluentDir = path.join(appNodeModules, '@iconify-json', 'fluent-emoji');
const fluentRawJson = path.join(fluentDir, 'icons.json');
const fluentGzJson = path.join(fluentDir, 'icons.json.gz');
if (fs.existsSync(fluentRawJson)) {
  const rawBuf = fs.readFileSync(fluentRawJson);
  const gzBuf = zlib.gzipSync(rawBuf, { level: 9 });
  fs.writeFileSync(fluentGzJson, gzBuf);
  fs.unlinkSync(fluentRawJson);
  console.log(
    `[build-server] Compressed fluent-emoji icons.json: ${(rawBuf.length / (1024 * 1024)).toFixed(2)} MB -> ${(gzBuf.length / (1024 * 1024)).toFixed(2)} MB`
  );
}

// 2) Prune TypeScript declarations, sourcemaps, and markdown docs from app/node_modules (keep all LICENSE/NOTICE files)
function pruneNodeModulesDocsAndTypes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let saved = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (entry.name === 'test' || entry.name === 'tests' || entry.name === '__tests__' || entry.name === '.github') {
        const measure = (p) => {
          let s = 0;
          for (const e of fs.readdirSync(p, { withFileTypes: true })) {
            const f = path.join(p, e.name);
            s += e.isDirectory() ? measure(f) : fs.lstatSync(f).size;
          }
          return s;
        };
        saved += measure(full);
        fs.rmSync(full, { recursive: true, force: true });
      } else {
        saved += pruneNodeModulesDocsAndTypes(full);
      }
    } else if (entry.isFile()) {
      const lower = entry.name.toLowerCase();
      if (
        lower.endsWith('.d.ts') ||
        lower.endsWith('.d.mts') ||
        lower.endsWith('.d.cts') ||
        lower.endsWith('.js.map') ||
        lower.endsWith('.mjs.map') ||
        ((lower.endsWith('.md') || lower.endsWith('.markdown')) &&
          !lower.startsWith('license') &&
          !lower.startsWith('notice'))
      ) {
        saved += fs.lstatSync(full).size;
        fs.unlinkSync(full);
      }
    }
  }
  return saved;
}

const prunedBytes = pruneNodeModulesDocsAndTypes(appNodeModules);
if (prunedBytes > 0) {
  console.log(`[build-server] Pruned ${(prunedBytes / (1024 * 1024)).toFixed(2)} MB of types/maps/docs from app/node_modules`);
}

console.log('[build-server] Done.');
