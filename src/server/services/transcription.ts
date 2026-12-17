import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import https from 'https';
import { execFile } from 'child_process';
import { cacheDir, getSettings, rootDir } from './storage.js';
import { validateBinaryPath } from '../security.js';
import type { TranscriptWord } from '../../shared/types.js';
import { parseSrtToWords } from '../../shared/subtitles-ass.js';

const subtitlesCacheDir = path.join(cacheDir, 'subtitles');
fs.mkdirSync(subtitlesCacheDir, { recursive: true });

export interface CachedTranscript {
  sourcePath: string;
  mtimeMs: number;
  size: number;
  provider: 'gladia' | 'external_whisper' | 'srt';
  language: string;
  words: TranscriptWord[];
  updatedAt: string;
}

let gladiaKeyCursor = 0;

function getCacheFilePath(videoPath: string): string {
  const norm = path.resolve(videoPath).toLowerCase();
  const hash = crypto.createHash('sha1').update(norm).digest('hex');
  return path.join(subtitlesCacheDir, `${hash}.json`);
}

export function getCachedTranscript(videoPath: string): CachedTranscript | null {
  if (!videoPath || !fs.existsSync(videoPath)) return null;
  const cachePath = getCacheFilePath(videoPath);
  if (!fs.existsSync(cachePath)) return null;
  try {
    const stat = fs.statSync(videoPath);
    const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as CachedTranscript;
    if (
      parsed &&
      Array.isArray(parsed.words) &&
      parsed.words.length > 0 &&
      Math.abs((parsed.mtimeMs || 0) - stat.mtimeMs) < 2000 &&
      parsed.size === stat.size
    ) {
      return parsed;
    }
  } catch {}
  return null;
}

function saveCachedTranscript(videoPath: string, data: Omit<CachedTranscript, 'sourcePath' | 'mtimeMs' | 'size' | 'updatedAt'>): CachedTranscript {
  const stat = fs.statSync(videoPath);
  const full: CachedTranscript = {
    sourcePath: videoPath,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    ...data,
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(subtitlesCacheDir, { recursive: true });
  fs.writeFileSync(getCacheFilePath(videoPath), JSON.stringify(full), 'utf8');
  return full;
}

function execFilePromise(cmd: string, args: string[], timeoutMs = 180000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr?.trim() || err.message));
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function httpsRequest(
  method: string,
  urlStr: string,
  headers: Record<string, string | number>,
  body?: Buffer | string,
  timeoutMs = 90000
): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const payload = body ? (Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8')) : null;
    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks) }));
      }
    );
    const absTimer = setTimeout(() => {
      req.destroy();
      reject(new Error(`Gladia 请求超时 (${Math.round(timeoutMs / 1000)}s)`));
    }, timeoutMs);
    req.on('close', () => clearTimeout(absTimer));
    req.on('error', (err) => {
      clearTimeout(absTimer);
      reject(err);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

async function extractMonoAudio(videoPath: string, format: 'mp3' | 'wav'): Promise<string> {
  const settings = getSettings();
  const ffCheck = validateBinaryPath(settings.ffmpegPath, 'ffmpeg', rootDir);
  if (!ffCheck.ok) {
    throw new Error(ffCheck.error);
  }
  const tmpDir = path.join(subtitlesCacheDir, '_tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const outPath = path.join(tmpDir, `asr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${format}`);
  const args =
    format === 'wav'
      ? ['-y', '-i', videoPath, '-vn', '-ar', '16000', '-ac', '1', outPath]
      : ['-y', '-i', videoPath, '-vn', '-ar', '16000', '-ac', '1', '-b:a', '64k', outPath];
  await execFilePromise(ffCheck.resolved, args, 180000);
  return outPath;
}

function extractWordsFromGladiaPayload(data: any): TranscriptWord[] {
  const utterances = data?.result?.transcription?.utterances || [];
  const words: TranscriptWord[] = [];
  for (const u of utterances) {
    if (Array.isArray(u.words) && u.words.length > 0) {
      for (const w of u.words) {
        const text = String(w.word ?? w.text ?? '').trim();
        if (!text) continue;
        const start = Number(w.start ?? u.start ?? 0);
        const end = Math.max(start + 0.04, Number(w.end ?? start + 0.2));
        words.push({ word: text, start: Number(start.toFixed(3)), end: Number(end.toFixed(3)) });
      }
    } else if (u.text) {
      const tokens = String(u.text).trim().split(/\s+/).filter(Boolean);
      const uStart = Number(u.start ?? 0);
      const uEnd = Math.max(uStart + 0.1, Number(u.end ?? uStart + 1));
      const step = (uEnd - uStart) / Math.max(1, tokens.length);
      tokens.forEach((tok, idx) => {
        words.push({
          word: tok,
          start: Number((uStart + idx * step).toFixed(3)),
          end: Number((uStart + (idx + 1) * step).toFixed(3)),
        });
      });
    }
  }
  return words;
}

async function transcribeWithSingleGladiaKey(apiKey: string, audioPath: string, language = 'en'): Promise<TranscriptWord[]> {
  const fileData = fs.readFileSync(audioPath);
  const fileName = path.basename(audioPath);
  const boundary = `----SplitStudioBoundary${Math.random().toString(36).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const formBody = Buffer.concat([head, fileData, tail]);

  const uploadRes = await httpsRequest(
    'POST',
    'https://api.gladia.io/v2/upload',
    {
      'x-gladia-key': apiKey,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': formBody.length,
    },
    formBody,
    90000
  );
  if (uploadRes.status !== 200 && uploadRes.status !== 201) {
    throw new Error(`Gladia 上传失败 (${uploadRes.status}): ${uploadRes.body.toString().slice(0, 200)}`);
  }
  const uploadJson = JSON.parse(uploadRes.body.toString());
  const audioUrl = uploadJson.audio_url || uploadJson.url;
  if (!audioUrl) throw new Error('Gladia 未返回 audio_url');

  const payloadObj: Record<string, any> = { audio_url: audioUrl };
  if (language && language !== 'auto') {
    payloadObj.language_config = { languages: [language] };
  }
  const startBody = JSON.stringify(payloadObj);
  const startRes = await httpsRequest(
    'POST',
    'https://api.gladia.io/v2/pre-recorded',
    {
      'x-gladia-key': apiKey,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(startBody),
    },
    startBody,
    30000
  );
  if (startRes.status !== 200 && startRes.status !== 201) {
    throw new Error(`Gladia 发起转录失败 (${startRes.status}): ${startRes.body.toString().slice(0, 200)}`);
  }
  const startJson = JSON.parse(startRes.body.toString());
  const pollUrl = startJson.id
    ? `https://api.gladia.io/v2/pre-recorded/${startJson.id}`
    : startJson.result_url;
  if (!pollUrl) throw new Error('Gladia 未返回任务查询地址');

  for (let attempt = 0; attempt < 90; attempt++) {
    await new Promise((r) => setTimeout(r, attempt < 5 ? 1500 : 2500));
    const pollRes = await httpsRequest(
      'GET',
      pollUrl,
      { 'x-gladia-key': apiKey, Accept: 'application/json' },
      undefined,
      20000
    );
    if (pollRes.status === 200) {
      const data = JSON.parse(pollRes.body.toString());
      const st = String(data.status || '').toLowerCase();
      if (st === 'done' || st === 'completed') {
        const words = extractWordsFromGladiaPayload(data);
        if (words.length === 0) throw new Error('Gladia 转录完成但未检测到有效语音文字');
        return words;
      }
      if (st === 'error') {
        throw new Error(`Gladia 转录失败: ${data.error_code || data.message || '未知错误'}`);
      }
    } else if (pollRes.status === 401 || pollRes.status === 403 || pollRes.status === 429) {
      throw new Error(`Gladia 鉴权或限流 (${pollRes.status})`);
    }
  }
  throw new Error('Gladia 转录轮询超时');
}

async function transcribeWithGladia(videoPath: string, keys: string[], language = 'en'): Promise<TranscriptWord[]> {
  const validKeys = keys.map((k) => k.trim()).filter(Boolean);
  if (validKeys.length === 0) {
    throw new Error('尚未配置 Gladia API Key，请先在「设置 → 语音字幕」中填入 Key');
  }
  const audioPath = await extractMonoAudio(videoPath, 'mp3');
  try {
    const startIdx = gladiaKeyCursor % validKeys.length;
    gladiaKeyCursor = (gladiaKeyCursor + 1) % validKeys.length;
    let lastErr: Error | null = null;
    for (let i = 0; i < validKeys.length; i++) {
      const key = validKeys[(startIdx + i) % validKeys.length];
      try {
        return await transcribeWithSingleGladiaKey(key, audioPath, language);
      } catch (err: any) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        const msg = lastErr.message.toLowerCase();
        // 限流 / 额度不足 / 401 时自动轮换下一个 Key
        if (i < validKeys.length - 1 && /429|quota|limit|401|403/.test(msg)) {
          continue;
        }
        throw lastErr;
      }
    }
    throw lastErr || new Error('Gladia 转录失败');
  } finally {
    try { fs.unlinkSync(audioPath); } catch {}
  }
}

async function transcribeWithExternalWhisper(
  videoPath: string,
  whisperExe: string,
  modelPath: string,
  language = 'en'
): Promise<TranscriptWord[]> {
  if (!whisperExe || !fs.existsSync(whisperExe)) {
    throw new Error('未找到外部 Whisper 可执行文件，请在「设置 → 语音字幕」中指定外部路径');
  }
  const wavPath = await extractMonoAudio(videoPath, 'wav');
  const outPrefix = wavPath.replace(/\.wav$/i, '');
  const srtOut = `${outPrefix}.srt`;
  try {
    const args: string[] = [];
    if (modelPath) args.push('-m', modelPath);
    args.push('-f', wavPath, '-l', language || 'en', '-osrt', '-of', outPrefix);
    await execFilePromise(whisperExe, args, 300000);
    if (!fs.existsSync(srtOut)) {
      throw new Error('外部 Whisper 执行完成但未生成字幕文件');
    }
    const words = parseSrtToWords(fs.readFileSync(srtOut, 'utf8'));
    if (words.length === 0) throw new Error('外部 Whisper 未识别出有效语音');
    return words;
  } finally {
    try { fs.unlinkSync(wavPath); } catch {}
    try { fs.unlinkSync(srtOut); } catch {}
  }
}

/**
 * 获取或生成主视频词级时间戳（永久按路径+mtime+size 本地缓存，同主视频绝不重复花钱/重复识别）：
 * 1. 命中本地缓存 → 0ms 返回
 * 2. 同目录存在同名 .srt → 直接解析并缓存
 * 3. 按设置调用 Gladia v2（多 Key 轮换）或外部独立 Whisper
 */
export async function getOrTranscribeVideoWords(
  videoPath: string,
  options?: { force?: boolean; language?: string }
): Promise<{ transcript: CachedTranscript; cached: boolean }> {
  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error(`主视频文件不存在: ${videoPath}`);
  }
  if (!options?.force) {
    const hit = getCachedTranscript(videoPath);
    if (hit) return { transcript: hit, cached: true };
  }

  // 检查同目录同名 .srt 自动复用
  const parsedPath = path.parse(videoPath);
  const siblingSrt = path.join(parsedPath.dir, `${parsedPath.name}.srt`);
  if (!options?.force && fs.existsSync(siblingSrt)) {
    const srtWords = parseSrtToWords(fs.readFileSync(siblingSrt, 'utf8'));
    if (srtWords.length > 0) {
      const saved = saveCachedTranscript(videoPath, {
        provider: 'srt',
        language: options?.language || 'en',
        words: srtWords,
      });
      return { transcript: saved, cached: false };
    }
  }

  const settings = getSettings();
  const provider = settings.asrProvider || 'gladia';
  const lang = options?.language || 'en';

  if (provider === 'external_whisper') {
    const words = await transcribeWithExternalWhisper(
      videoPath,
      settings.externalWhisperPath || '',
      settings.externalWhisperModelPath || '',
      lang
    );
    const saved = saveCachedTranscript(videoPath, { provider: 'external_whisper', language: lang, words });
    return { transcript: saved, cached: false };
  }

  const words = await transcribeWithGladia(videoPath, settings.gladiaApiKeys || [], lang);
  const saved = saveCachedTranscript(videoPath, { provider: 'gladia', language: lang, words });
  return { transcript: saved, cached: false };
}

export async function testGladiaApiKey(apiKey: string): Promise<{ ok: boolean; message: string }> {
  const clean = (apiKey || '').trim();
  if (!clean) return { ok: false, message: '请输入 Gladia API Key' };
  try {
    const res = await httpsRequest(
      'GET',
      'https://api.gladia.io/v2/pre-recorded?limit=1',
      { 'x-gladia-key': clean, Accept: 'application/json' },
      undefined,
      15000
    );
    if (res.status === 200) {
      return { ok: true, message: '连接成功，Gladia Key 有效！' };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: `鉴权失败 (${res.status})，请检查 Key 是否正确` };
    }
    return { ok: false, message: `接口返回异常 (${res.status})` };
  } catch (err: any) {
    return { ok: false, message: `连接失败: ${err?.message || '网络异常'}` };
  }
}
