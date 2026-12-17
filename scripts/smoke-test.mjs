import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packagerRoot = path.resolve(__dirname, '..');

const exePath = path.join(packagerRoot, 'release', 'win-unpacked', 'Split Studio.exe');
const ffmpegBin = 'D:\\Remotion\\split-studio\\bin\\ffmpeg.exe';
const ffprobeBin = 'D:\\Remotion\\split-studio\\bin\\ffprobe.exe';

const tmpRoot = path.join(packagerRoot, '.smoke-tmp');
const userDataDir = path.join(tmpRoot, 'userData');
const mediaDir = path.join(tmpRoot, 'media');
const outDir = path.join(tmpRoot, 'out');
const zipPayloadDir = path.join(tmpRoot, 'mock-ffmpeg-pkg', 'bin');
const mockZipPath = path.join(tmpRoot, 'mock-ffmpeg.zip');
const PORT = 15174;
const BASE = `http://127.0.0.1:${PORT}`;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function inspectPngRgba(pngPath) {
  const buf = fs.readFileSync(pngPath);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(sig)) {
    throw new Error(`Invalid PNG signature in ${pngPath}`);
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];
  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  let cornerAlpha = null;
  let opaqueSampleCount = 0;
  if (bitDepth === 8 && colorType === 6 && width > 0 && height > 0) {
    const raw = zlib.inflateSync(Buffer.concat(idatChunks));
    const stride = width * 4;
    const recon = Buffer.alloc(height * stride);
    let inPos = 0;
    for (let y = 0; y < height; y++) {
      const filter = raw[inPos++];
      const rowOut = y * stride;
      for (let x = 0; x < stride; x++) {
        const cur = raw[inPos++];
        const a = x >= 4 ? recon[rowOut + x - 4] : 0;
        const b = y > 0 ? recon[rowOut - stride + x] : 0;
        const c = x >= 4 && y > 0 ? recon[rowOut - stride + x - 4] : 0;
        let val = cur;
        if (filter === 1) val = (cur + a) & 0xff;
        else if (filter === 2) val = (cur + b) & 0xff;
        else if (filter === 3) val = (cur + ((a + b) >> 1)) & 0xff;
        else if (filter === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          val = (cur + pr) & 0xff;
        }
        recon[rowOut + x] = val;
      }
    }
    cornerAlpha = recon[3];
    for (let y = 0; y < height; y += 8) {
      for (let x = 0; x < width; x += 8) {
        if (recon[y * stride + x * 4 + 3] > 20) {
          opaqueSampleCount++;
        }
      }
    }
  }

  return { width, height, bitDepth, colorType, cornerAlpha, opaqueSampleCount };
}

async function expectOk(urlPath, label) {
  const res = await fetch(`${BASE}${urlPath}`);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${label} (${urlPath}) returned HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  return res;
}

fs.rmSync(tmpRoot, { recursive: true, force: true });
fs.mkdirSync(userDataDir, { recursive: true });
fs.mkdirSync(mediaDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(zipPayloadDir, { recursive: true });

if (!fs.existsSync(exePath)) {
  throw new Error(`Packaged executable not found: ${exePath}`);
}

// Create mock FFmpeg zip package for testing one-click installer end-to-end
fs.copyFileSync(ffmpegBin, path.join(zipPayloadDir, 'ffmpeg.exe'));
fs.copyFileSync(ffprobeBin, path.join(zipPayloadDir, 'ffprobe.exe'));
execFileSync('tar', ['-a', '-cf', mockZipPath, '-C', path.join(tmpRoot, 'mock-ffmpeg-pkg'), 'bin'], {
  stdio: 'ignore',
  windowsHide: true,
});

const zipStat = fs.statSync(mockZipPath);
const zipServer = http.createServer((req, res) => {
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Length': zipStat.size,
  });
  fs.createReadStream(mockZipPath).pipe(res);
});
await new Promise((resolve) => zipServer.listen(0, '127.0.0.1', resolve));
const zipAddr = zipServer.address();
const mockZipUrl = `http://127.0.0.1:${zipAddr.port}/ffmpeg.zip`;

// Generate two tiny 1-second test videos
const mainVideo = path.join(mediaDir, 'main_test.mp4');
const subVideo = path.join(mediaDir, 'sub_test.mp4');
execFileSync(
  ffmpegBin,
  [
    '-y',
    '-f', 'lavfi', '-i', 'color=c=blue:s=540x960:r=30:d=1',
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
    '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', mainVideo,
  ],
  { stdio: 'ignore', windowsHide: true }
);
execFileSync(
  ffmpegBin,
  [
    '-y',
    '-f', 'lavfi', '-i', 'color=c=green:s=540x960:r=30:d=1',
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
    '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', subVideo,
  ],
  { stdio: 'ignore', windowsHide: true }
);

console.log('[smoke] Launching packaged Split Studio.exe in headless test mode (empty PATH)...');
const appProc = spawn(exePath, [], {
  env: {
    ...process.env,
    PATH: '',
    SPLIT_STUDIO_USER_DATA_DIR: userDataDir,
    SPLIT_STUDIO_PORT: String(PORT),
    SPLIT_STUDIO_HEADLESS_TEST: '1',
    SPLIT_STUDIO_ALLOW_TEST_URL: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});

let logs = '';
appProc.stdout.on('data', (d) => {
  logs += `[OUT] ${d.toString()}`;
});
appProc.stderr.on('data', (d) => {
  logs += `[ERR] ${d.toString()}`;
});

try {
  let ready = false;
  for (let i = 0; i < 40; i++) {
    if (appProc.exitCode !== null) {
      throw new Error(`Split Studio.exe exited prematurely with code ${appProc.exitCode}\n${logs}`);
    }
    try {
      const res = await fetch(`${BASE}/api/settings`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // retry
    }
    await sleep(500);
  }
  if (!ready) {
    throw new Error(`Timed out waiting for packaged backend on ${BASE}\n${logs}`);
  }
  console.log('[smoke] Backend is online!');

  // 1. Static & API endpoint checks
  const rootHtml = await (await expectOk('/', 'UI root')).text();
  if (!rootHtml.includes('<div id="root">')) throw new Error('UI root HTML missing #root');
  await expectOk('/still-renderer.html', 'Still renderer HTML');
  if (fs.existsSync(path.join(packagerRoot, 'public', 'fonts', 'fonts.css'))) {
    await expectOk('/fonts/fonts.css', 'Bundled fonts CSS');
  }
  await expectOk('/stickers/whatsapp-classic.png', 'Bundled sticker PNG');
  await expectOk('/models/gender-detector/genderage.onnx', 'Bundled gender ONNX model');
  await expectOk('/api/media-gender', 'Media gender cache GET');

  const initialCheck = await (await expectOk('/api/settings/check', 'Initial settings check')).json();
  if (initialCheck.ok) {
    throw new Error(`Expected initial check.ok === false with empty PATH, got ${JSON.stringify(initialCheck)}`);
  }
  console.log('[smoke] Confirmed missing FFmpeg is properly detected on fresh launch.');

  // 2. Test one-click FFmpeg installer pipeline
  const installStart = await fetch(`${BASE}/api/settings/install-ffmpeg`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ overrideUrl: mockZipUrl }),
  });
  if (!installStart.ok) {
    throw new Error(`POST /api/settings/install-ffmpeg failed: ${await installStart.text()}`);
  }

  let installDone = null;
  for (let i = 0; i < 120; i++) {
    await sleep(250);
    const st = await (await expectOk('/api/settings/install-ffmpeg/status', 'Install status')).json();
    if (st.state === 'done' || st.state === 'error') {
      installDone = st;
      break;
    }
  }
  if (!installDone || installDone.state !== 'done') {
    throw new Error(`FFmpeg install failed: ${JSON.stringify(installDone)}`);
  }
  const installedFfmpeg = path.join(userDataDir, 'bin', 'ffmpeg.exe');
  const installedFfprobe = path.join(userDataDir, 'bin', 'ffprobe.exe');
  if (!fs.existsSync(installedFfmpeg) || !fs.existsSync(installedFfprobe)) {
    throw new Error('Installed FFmpeg/FFprobe binaries missing from userData/bin');
  }
  console.log('[smoke] One-click FFmpeg auto-installer succeeded ->', installedFfmpeg);

  const afterCheck = await (await expectOk('/api/settings/check', 'Post-install settings check')).json();
  if (!afterCheck.ok) {
    throw new Error(`Post-install check failed: ${JSON.stringify(afterCheck)}`);
  }
  console.log(`[smoke] FFmpeg check OK: ${afterCheck.ffmpegVersion}`);

  // Update outputDir & encoder for fast deterministic test render
  const putSettingsRes = await fetch(`${BASE}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      encoder: 'libx264',
      outputDir: outDir,
    }),
  });
  if (!putSettingsRes.ok) {
    throw new Error(`PUT /api/settings failed: ${await putSettingsRes.text()}`);
  }

  const projectsList = await (await expectOk('/api/projects', 'GET projects')).json();
  const defaultProj = await (await expectOk('/api/projects/default', 'GET default project')).json();
  const presetsResp = await (await expectOk('/api/presets', 'GET presets')).json();
  const fluentResp = await (await expectOk('/api/stickers/fluent/search?q=fire', 'Fluent emoji search')).json();
  if (!Array.isArray(fluentResp.items) || fluentResp.items.length === 0) {
    throw new Error('Fluent emoji search returned empty results');
  }
  console.log(
    `[smoke] Endpoints OK: projects=${projectsList.projects.length}, presets=${presetsResp.presets.length}, fluentItems=${fluentResp.items.length}`
  );

  // 3. Submit a real render job using the auto-installed FFmpeg + offscreen still PNG
  const firstPreset = presetsResp.presets.find((p) =>
    (p.layers || []).some((l) => l.type === 'textCard')
  );
  if (!firstPreset) {
    throw new Error('No preset with textCard layer found');
  }
  const tab = defaultProj.tabs[0];
  tab.layout = 'split2';
  tab.rows[0].longVideo = mainVideo;
  tab.rows[0].shortLoop = subVideo;
  tab.rows[0].presetId = firstPreset.id;
  tab.rows[0].texts = { title: 'Split Studio v1.1.4 Test' };
  tab.rows[0].exportName = 'smoke_output';
  defaultProj.outputDir = outDir;

  const renderRes = await fetch(`${BASE}/api/render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectName: 'smoke',
      tabId: tab.id,
      project: defaultProj,
      rowIds: [tab.rows[0].id],
      overwrite: true,
      autoDateFolder: false,
      includeIndex: false,
      outputDir: outDir,
      performanceMode: 'full',
      videoQuality: 'fast',
    }),
  });
  if (!renderRes.ok) {
    throw new Error(`POST /api/render failed: ${await renderRes.text()}`);
  }

  let finalState = null;
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    const st = await (await expectOk('/api/render/state', 'Render state')).json();
    const item = st.items?.[0];
    if (item && (item.status === 'done' || item.status === 'failed')) {
      finalState = st;
      break;
    }
  }
  if (!finalState) {
    throw new Error(`Render timed out\n${logs}`);
  }
  const item = finalState.items[0];
  if (item.status !== 'done') {
    throw new Error(`Render failed: ${item.error}\n${logs}`);
  }
  console.log(`[smoke] Render completed in ${item.elapsedMs}ms -> ${item.outputPath}`);

  // 4. Verify generated transparent PNG still
  const stillsDir = path.join(userDataDir, 'cache', 'stills');
  const pngFiles = fs.existsSync(stillsDir)
    ? fs.readdirSync(stillsDir).filter((f) => f.endsWith('.png') && !f.endsWith('_trim.png'))
    : [];
  if (pngFiles.length === 0) {
    throw new Error(`No cached still PNG found in ${stillsDir}`);
  }
  const pngInfo = inspectPngRgba(path.join(stillsDir, pngFiles[0]));
  console.log('[smoke] Still PNG verification:', JSON.stringify(pngInfo));
  if (pngInfo.width !== 1080 || pngInfo.height !== 1920) {
    throw new Error(`Expected 1080x1920 still PNG, got ${pngInfo.width}x${pngInfo.height}`);
  }
  if (pngInfo.cornerAlpha !== 0) {
    throw new Error(`Expected transparent background (cornerAlpha === 0), got ${pngInfo.cornerAlpha}`);
  }
  if (pngInfo.opaqueSampleCount === 0) {
    throw new Error('Still PNG appears completely empty/transparent (no visible card pixels)');
  }

  // 5. Verify output MP4 via ffprobe
  if (!item.outputPath || !fs.existsSync(item.outputPath) || fs.statSync(item.outputPath).size === 0) {
    throw new Error(`Output MP4 missing or empty: ${item.outputPath}`);
  }
  if (!path.resolve(item.outputPath).toLowerCase().startsWith(path.resolve(outDir).toLowerCase() + path.sep)) {
    throw new Error(`Output MP4 escaped requested outDir (${outDir}): ${item.outputPath}`);
  }
  const probeOut = execFileSync(
    installedFfprobe,
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,codec_name', '-of', 'json', item.outputPath],
    { encoding: 'utf8', windowsHide: true }
  );
  const probeJson = JSON.parse(probeOut);
  const vStream = probeJson.streams?.[0];
  console.log('[smoke] Output MP4 video stream:', JSON.stringify(vStream));
  if (!vStream || vStream.width !== 1080 || vStream.height !== 1920) {
    throw new Error(`Unexpected MP4 dimensions: ${probeOut}`);
  }

  console.log('[smoke] ALL CHECKS PASSED!');
} finally {
  zipServer.close();
  if (appProc.exitCode === null && appProc.pid) {
    try {
      execFileSync('taskkill', ['/PID', String(appProc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } catch {
      try {
        appProc.kill('SIGKILL');
      } catch {}
    }
  }
  await sleep(400);
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}
