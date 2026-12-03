import { FastifyPluginAsync } from 'fastify';
import fs from 'fs';
import path from 'path';
import { nanoid } from 'nanoid';
import { Preset, TextCardLayer, LayerGroupTemplate } from '../../shared/types.js';
import { BUILTIN_PRESETS, isBuiltinPreset } from '../../shared/defaults.js';
import { normalizeTextLayer } from '../../shared/text-layer.js';
import { layerAnchor } from '../../shared/layout.js';
import { migrateLayers } from '../../shared/wa-card.js';
import type { TextStyleTemplate } from '../../shared/templates.js';
import { dataDir } from '../services/storage.js';
import { safeJsonPath } from '../security.js';

const presetsDir = path.join(dataDir, 'presets');
const stylesDir = path.join(dataDir, 'text-styles');
const groupsDir = path.join(dataDir, 'layer-groups');
const MIGRATION_MARK = path.join(presetsDir, '.builtin-from-code-v2');
const MAX_BATCH_PRESET_IMPORT = 200;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripDangerousObjectKeys<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    out[key] = obj[key];
  }
  return out as T;
}

function canonicalLayer(l: Preset['layers'][number]): unknown {
  if (l.type !== 'textCard') return l;
  const t = l as TextCardLayer;
  return {
    n: normalizeTextLayer(t),
    g: [t.x, t.y, t.w, t.h, t.start, t.end ?? null, t.fadeIn, t.fadeOut, t.opacity, t.enabled],
    a: [layerAnchor(t), t.anchorOffsetY ?? null],
    s: [t.slot, t.fixedText, t.defaultText, t.name],
  };
}

function migrateBuiltinFiles() {
  if (fs.existsSync(MIGRATION_MARK)) return;
  for (const builtin of BUILTIN_PRESETS) {
    const pPath = path.join(presetsDir, `${builtin.id}.json`);
    if (!fs.existsSync(pPath)) continue;
    try {
      const disk: Preset = JSON.parse(fs.readFileSync(pPath, 'utf8'));
      const same =
        JSON.stringify((disk.layers || []).map(canonicalLayer)) ===
        JSON.stringify(builtin.layers.map(canonicalLayer));
      if (!same) {
        const copyId = `preset-mine-${builtin.id}`;
        const copy: Preset = {
          ...disk,
          id: copyId,
          name: `${disk.name || builtin.name}（我的修改）`,
          isBuiltin: false,
          category: 'custom',
          updatedAt: new Date().toISOString(),
        };
        fs.writeFileSync(path.join(presetsDir, `${copyId}.json`), JSON.stringify(copy, null, 2), 'utf8');
      }
      fs.unlinkSync(pPath);
    } catch (err) {
      console.error(`[presets] migrate ${builtin.id} failed:`, err);
    }
  }
  fs.writeFileSync(MIGRATION_MARK, new Date().toISOString(), 'utf8');
}

function ensureDirs() {
  for (const d of [presetsDir, stylesDir, groupsDir]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }
  migrateBuiltinFiles();
}

function readJsonDir<T>(dir: string): T[] {
  const out: T[] = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    try {
      out.push(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
    } catch (err) {
      console.error(`Failed to parse ${path.join(dir, f)}:`, err);
    }
  }
  return out;
}

export const presetRoutes: FastifyPluginAsync = async (fastify) => {
  ensureDirs();

  fastify.get('/api/presets', async () => {
    ensureDirs();
    const customList = readJsonDir<Preset>(presetsDir)
      .filter((p) => p && p.id && !isBuiltinPreset(p.id))
      .map((p) => ({
        ...p,
        layers: migrateLayers(p.layers) || [],
        isBuiltin: false,
        category: p.category || '未分类',
      }))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return { presets: [...customList, ...BUILTIN_PRESETS] };
  });

  fastify.get<{ Params: { id: string } }>('/api/presets/:id', async (req, reply) => {
    ensureDirs();
    const builtin = BUILTIN_PRESETS.find((p) => p.id === req.params.id);
    if (builtin) return builtin;
    const pPath = safeJsonPath(presetsDir, req.params.id);
    if (!pPath) return reply.status(400).send({ error: 'Invalid preset id' });
    if (!fs.existsSync(pPath)) return reply.status(404).send({ error: 'Preset not found' });
    const parsed: Preset = JSON.parse(fs.readFileSync(pPath, 'utf8'));
    return {
      ...parsed,
      layers: migrateLayers(parsed.layers) || [],
      isBuiltin: false,
      category: parsed.category || '未分类',
    };
  });

  fastify.put<{ Params: { id: string }; Body: Preset }>('/api/presets/:id', async (req, reply) => {
    ensureDirs();
    if (isBuiltinPreset(req.params.id)) {
      return reply.status(403).send({ error: '内置模板为只读，请「另存为」我的模板后再修改。' });
    }
    const pPath = safeJsonPath(presetsDir, req.params.id);
    if (!pPath) return reply.status(400).send({ error: 'Invalid preset id' });
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || !Array.isArray(req.body.layers)) {
      return reply.status(400).send({ error: 'Invalid preset body' });
    }
    const cleanBody = stripDangerousObjectKeys(req.body as unknown as Record<string, any>) as Preset;
    const preset: Preset = {
      ...cleanBody,
      id: req.params.id,
      name: String(cleanBody.name || '未命名模板').slice(0, 80),
      layers: cleanBody.layers,
      isBuiltin: false,
      category: String(cleanBody.category || '未分类').slice(0, 40),
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(pPath, JSON.stringify(preset, null, 2), 'utf8');
    return { ok: true, preset };
  });

  fastify.post<{ Body: { presets?: Preset[] } | Preset[] }>(
    '/api/presets/batch-import',
    async (req, reply) => {
      ensureDirs();
      const rawList = Array.isArray(req.body)
        ? req.body
        : Array.isArray(req.body?.presets)
        ? req.body.presets
        : [];
      if (!rawList || rawList.length === 0) {
        return reply.status(400).send({ error: '没有提供有效的模板列表' });
      }
      if (rawList.length > MAX_BATCH_PRESET_IMPORT) {
        return reply.status(400).send({ error: `单次批量导入最多支持 ${MAX_BATCH_PRESET_IMPORT} 个模板` });
      }
      let imported = 0;
      for (const p of rawList) {
        if (!p || typeof p !== 'object' || Array.isArray(p) || !Array.isArray(p.layers)) continue;
        const cleanP = stripDangerousObjectKeys(p as unknown as Record<string, any>) as Preset;
        const id = cleanP.id && !isBuiltinPreset(cleanP.id) ? String(cleanP.id) : `preset-${nanoid(8)}`;
        const pPath = safeJsonPath(presetsDir, id);
        if (!pPath) continue;
        const toSave: Preset = {
          ...cleanP,
          id,
          name: String(cleanP.name || '导入的模板').slice(0, 80),
          layers: cleanP.layers,
          isBuiltin: false,
          category: String(cleanP.category || '未分类').slice(0, 40),
          updatedAt: cleanP.updatedAt || new Date().toISOString(),
        };
        fs.writeFileSync(pPath, JSON.stringify(toSave, null, 2), 'utf8');
        imported++;
      }
      return { ok: true, importedCount: imported };
    }
  );

  fastify.delete<{ Params: { id: string } }>('/api/presets/:id', async (req, reply) => {
    ensureDirs();
    const targetId = req.params.id;
    if (isBuiltinPreset(targetId)) {
      return reply.status(403).send({ error: '内置模板受保护，不可删除。' });
    }
    const pPath = safeJsonPath(presetsDir, targetId);
    if (!pPath) return reply.status(400).send({ error: 'Invalid preset id' });
    if (fs.existsSync(pPath)) {
      fs.unlinkSync(pPath);
      return { ok: true };
    }
    return reply.status(404).send({ error: 'Preset not found' });
  });

  fastify.get('/api/text-styles', async () => {
    ensureDirs();
    const styles = readJsonDir<TextStyleTemplate>(stylesDir)
      .filter((s) => s && s.id && s.style)
      .map((s) => ({ ...s, isBuiltin: false }))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return { styles };
  });

  fastify.put<{ Params: { id: string }; Body: TextStyleTemplate }>(
    '/api/text-styles/:id',
    async (req, reply) => {
      ensureDirs();
      if (req.params.id.startsWith('builtin-')) {
        return reply.status(403).send({ error: '内置样式为只读' });
      }
      const sPath = safeJsonPath(stylesDir, req.params.id);
      if (!sPath) return reply.status(400).send({ error: 'Invalid style id' });
      if (!req.body || typeof req.body.style !== 'object') {
        return reply.status(400).send({ error: 'Invalid style body' });
      }
      const style: TextStyleTemplate = {
        id: req.params.id,
        name: String(req.body.name || '未命名样式').slice(0, 80),
        style: req.body.style,
        updatedAt: new Date().toISOString(),
        isBuiltin: false,
      };
      fs.writeFileSync(sPath, JSON.stringify(style, null, 2), 'utf8');
      return { ok: true, style };
    }
  );

  fastify.delete<{ Params: { id: string } }>('/api/text-styles/:id', async (req, reply) => {
    ensureDirs();
    const sPath = safeJsonPath(stylesDir, req.params.id);
    if (!sPath) return reply.status(400).send({ error: 'Invalid style id' });
    if (fs.existsSync(sPath)) {
      fs.unlinkSync(sPath);
      return { ok: true };
    }
    return reply.status(404).send({ error: 'Style not found' });
  });

  fastify.get('/api/layer-groups', async () => {
    ensureDirs();
    const groups = readJsonDir<LayerGroupTemplate>(groupsDir)
      .filter((g) => g && g.id && Array.isArray(g.layers) && g.layers.length > 0)
      .map((g) => ({
        ...g,
        layers: migrateLayers(g.layers) || g.layers,
      }))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return { groups };
  });

  fastify.put<{ Params: { id: string }; Body: LayerGroupTemplate }>('/api/layer-groups/:id', async (req, reply) => {
    ensureDirs();
    const gPath = safeJsonPath(groupsDir, req.params.id);
    if (!gPath) return reply.status(400).send({ error: 'Invalid group id' });
    if (!req.body || !Array.isArray(req.body.layers) || req.body.layers.length === 0) {
      return reply.status(400).send({ error: 'Invalid group layers' });
    }
    const group: LayerGroupTemplate = {
      id: req.params.id,
      name: String(req.body.name || '未命名组合').slice(0, 80),
      layers: req.body.layers,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(gPath, JSON.stringify(group, null, 2), 'utf8');
    return { ok: true, group };
  });

  fastify.delete<{ Params: { id: string } }>('/api/layer-groups/:id', async (req, reply) => {
    ensureDirs();
    const gPath = safeJsonPath(groupsDir, req.params.id);
    if (!gPath) return reply.status(400).send({ error: 'Invalid group id' });
    if (fs.existsSync(gPath)) {
      fs.unlinkSync(gPath);
      return { ok: true };
    }
    return reply.status(404).send({ error: 'Group not found' });
  });
};
