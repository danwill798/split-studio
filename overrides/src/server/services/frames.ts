import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { validateBinaryPath } from '../routes/settings.js';
import { isUnsafePathInput } from '../security.js';
import { cacheDir, getSettings } from './storage.js';
import { probeMedia } from './probe.js';

const thumbsDir = path.join(cacheDir, 'thumbs');
const framesDir = path.join(cacheDir, 'frames');

function runSingleFrameExtract(
  ffmpegPath: string,
  inputPath: string,
  timeSec: number,
  outPath: string
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const proc = spawn(
      ffmpegPath,
      [
        '-y',
        ...(timeSec > 0 ? ['-ss', String(timeSec)] : []),
        '-i',
        inputPath,
        '-vframes',
        '1',
        '-vf',
        'scale=360:-2',
        '-q:v',
        '3',
        outPath,
      ],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {
        // ignore
      }
      reject(new Error(`Frame extract timeout after 15s for ${inputPath}`));
    }, 15000);
    proc.stderr?.on('data', (d) => {
      stderr += d.toString();
      if (stderr.length > 4096) stderr = stderr.slice(-4096);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Extract frame failed (code ${code}): ${stderr}`));
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

export async function extractThumbnail(filePath: string, timeSec = 1): Promise<string> {
  if (isUnsafePathInput(filePath)) {
    throw new Error('Invalid or network UNC media path');
  }
  if (!fs.existsSync(thumbsDir)) {
    fs.mkdirSync(thumbsDir, { recursive: true });
  }

  const resolved = path.resolve(filePath);
  if (/^(\\\\|\/\/)/.test(resolved)) {
    throw new Error('Network UNC media paths are not allowed');
  }
  const stat = fs.statSync(resolved);
  const hash = crypto
    .createHash('sha256')
    .update(`${resolved}:${stat.mtimeMs}:${timeSec}`)
    .digest('hex')
    .slice(0, 32);
  const outPath = path.join(thumbsDir, `${hash}.jpg`);

  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 0) {
    return outPath;
  }

  const settings = getSettings();
  const ffCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg');
  if (!ffCheck.ok) {
    throw new Error(ffCheck.error);
  }
  await runSingleFrameExtract(ffCheck.resolved, resolved, timeSec, outPath);
  if ((!fs.existsSync(outPath) || fs.statSync(outPath).size === 0) && timeSec > 0) {
    await runSingleFrameExtract(ffCheck.resolved, resolved, 0, outPath);
  }

  return outPath;
}

export async function extractFrames(filePath: string, count = 6): Promise<string[]> {
  if (isUnsafePathInput(filePath)) {
    throw new Error('Invalid or network UNC media path');
  }
  const safeCount = Math.max(1, Math.min(30, Math.round(Number(count) || 6)));
  if (!fs.existsSync(framesDir)) {
    fs.mkdirSync(framesDir, { recursive: true });
  }

  const info = await probeMedia(filePath);
  const duration = info.durationSec > 0 ? info.durationSec : 10;
  const step = duration / (safeCount + 1);
  const settings = getSettings();
  const ffCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg');
  if (!ffCheck.ok) {
    throw new Error(ffCheck.error);
  }
  const stat = fs.statSync(info.path);

  const results: string[] = [];
  for (let i = 1; i <= safeCount; i++) {
    const t = info.isImage ? 0 : Number((i * step).toFixed(2));
    const hash = crypto
      .createHash('sha256')
      .update(`${info.path}:${stat.mtimeMs}:${t}:w360`)
      .digest('hex')
      .slice(0, 32);
    const outPath = path.join(framesDir, `${hash}.jpg`);

    if (!fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
      await runSingleFrameExtract(ffCheck.resolved, info.path, t, outPath);
    }

    results.push(outPath);
  }

  return results;
}
