import { FastifyInstance } from 'fastify';
import {
  getCachedTranscript,
  getOrTranscribeVideoWords,
  testGladiaApiKey,
} from '../services/transcription.js';
import { isUnsafePathInput } from '../security.js';

export async function subtitleRoutes(fastify: FastifyInstance) {
  fastify.get('/api/subtitles/cache', async (request, reply) => {
    const videoPath = String((request.query as any)?.path || '').trim();
    if (!videoPath || isUnsafePathInput(videoPath)) {
      return reply.code(400).send({ ok: false, error: '无效的视频路径' });
    }
    const cached = getCachedTranscript(videoPath);
    if (!cached) {
      return { ok: true, cached: false, words: [] };
    }
    return {
      ok: true,
      cached: true,
      provider: cached.provider,
      words: cached.words,
    };
  });

  fastify.post('/api/subtitles/transcribe', async (request, reply) => {
    const body = (request.body as any) || {};
    const videoPath = String(body.path || '').trim();
    if (!videoPath || isUnsafePathInput(videoPath)) {
      return reply.code(400).send({ ok: false, error: '无效的视频路径' });
    }
    try {
      const { transcript, cached } = await getOrTranscribeVideoWords(videoPath, {
        force: Boolean(body.force),
        language: typeof body.language === 'string' ? body.language : 'en',
      });
      return {
        ok: true,
        cached,
        provider: transcript.provider,
        words: transcript.words,
      };
    } catch (err: any) {
      return reply.code(400).send({
        ok: false,
        error: err?.message || '语音识别失败',
      });
    }
  });

  fastify.post('/api/subtitles/test-gladia', async (request) => {
    const body = (request.body as any) || {};
    const key = String(body.apiKey || '').trim();
    return testGladiaApiKey(key);
  });
}
