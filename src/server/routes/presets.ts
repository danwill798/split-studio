import { FastifyPluginAsync } from 'fastify';
import fs from 'fs';
import path from 'path';
import { nanoid } from 'nanoid';
import { Preset, TextCardLayer, LayerGroupTemplate, GridPreset, PhoneGroupPreset } from '../../shared/types.js';
import { BUILTIN_PRESETS, isBuiltinPreset } from '../../shared/defaults.js';
import { normalizeTextLayer } from '../../shared/text-layer.js';
import { layerAnchor, normalizeGridTree } from '../../shared/layout.js';
import { migrateLayers } from '../../shared/wa-card.js';
import type { TextStyleTemplate } from '../../shared/templates.js';
import { dataDir } from '../services/storage.js';
import { safeJsonPath } from '../security.js';

const presetsDir = path.join(dataDir, 'presets');
const stylesDir = path.join(dataDir, 'text-styles');
const groupsDir = path.join(dataDir, 'layer-groups');
const gridPresetsDir = path.join(dataDir, 'grid-presets');
const phoneGroupsDir = path.join(dataDir, 'phone-groups');
const projectsDir = path.join(dataDir, 'projects');
const MIGRATION_MARK = path.join(presetsDir, '.builtin-from-code-v2');
const GRID_MIGRATION_MARK = path.join(gridPresetsDir, '.migrated-from-projects-v1');
const MAX_BATCH_PRESET_IMPORT = 200;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripDangerousDeep<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripDangerousDeep(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const key of Object.keys(val as Record<string, any>)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      out[key] = stripDangerousDeep((val as Record<string, any>)[key]);
    }
    return out as T;
  }
  return val;
}

function stripDangerousObjectKeys<T extends Record<string, any>>(obj: T): T {
  return stripDangerousDeep(obj);
}

/** 画面等价比较用的规范化图层（新旧字段写法不同但画面相同 → 视为未修改） */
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

/**
 * 一次性迁移：旧版本把内置模板写到了磁盘、读取时又以磁盘为准，导致代码里更新的内置模板永远不生效，
 * 且用户可以直接改写内置模板。现在内置模板一律以代码为准（只读）。
 * 若磁盘上的内置模板与代码版本「画面不同」（= 用户改过），则另存为「我的模板」，保证用户修改不丢失。
 */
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

/**
 * 一次性迁移：将旧版保存在单个工程文件 (data/projects/*.json) 中的 customGridPresets
 * 自动汇聚到全局目录 data/grid-presets/，实现跨所有工程共享。
 */
function migrateProjectGridPresets() {
  if (fs.existsSync(GRID_MIGRATION_MARK)) return;
  try {
    if (fs.existsSync(projectsDir)) {
      for (const f of fs.readdirSync(projectsDir).filter((x) => x.endsWith('.json'))) {
        try {
          const proj = JSON.parse(fs.readFileSync(path.join(projectsDir, f), 'utf8'));
          if (!Array.isArray(proj?.customGridPresets) || proj.customGridPresets.length === 0) continue;
          for (const raw of proj.customGridPresets) {
            if (!raw || typeof raw !== 'object' || !raw.id || !raw.tree) continue;
            const targetPath = safeJsonPath(gridPresetsDir, String(raw.id));
            if (!targetPath || fs.existsSync(targetPath)) continue;
            const normalized: GridPreset = {
              id: String(raw.id),
              name: String(raw.name || '自定义切割版式').slice(0, 80),
              ...(raw.description ? { description: String(raw.description) } : {}),
              tree: normalizeGridTree(raw.tree),
              isBuiltin: false,
            };
            fs.writeFileSync(targetPath, JSON.stringify(normalized, null, 2), 'utf8');
          }
        } catch (err) {
          console.error(`[grid-presets] migrate from ${f} failed:`, err);
        }
      }
    }
    fs.writeFileSync(GRID_MIGRATION_MARK, new Date().toISOString(), 'utf8');
  } catch (err) {
    console.error('[grid-presets] migration failed:', err);
  }
}

function ensureDirs() {
  for (const d of [presetsDir, stylesDir, groupsDir, gridPresetsDir, phoneGroupsDir]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }
  migrateBuiltinFiles();
  migrateProjectGridPresets();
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

  /* ---------------- 图层组模板 ---------------- */

  fastify.get('/api/presets', async () => {
    ensureDirs();
    // 用户模板（磁盘）在前，按更新时间倒序；内置模板（代码，只读）在后
    const customList = readJsonDir<Preset>(presetsDir)
      .filter((p) => p && p.id && !isBuiltinPreset(p.id))
      .map((p) => ({ ...p, layers: migrateLayers(p.layers) || [], isBuiltin: false, category: p.category || '未分类' }))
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
    return { ...parsed, layers: migrateLayers(parsed.layers) || [], isBuiltin: false, category: parsed.category || '未分类' };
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

  fastify.post<{ Body: { presets?: Preset[] } | Preset[] }>('/api/presets/batch-import', async (req, reply) => {
    ensureDirs();
    const rawList = Array.isArray(req.body) ? req.body : Array.isArray(req.body?.presets) ? req.body.presets : [];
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
  });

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

  /* ---------------- 文字样式模板（仅用户模板；内置样式由前端从代码生成） ---------------- */

  fastify.get('/api/text-styles', async () => {
    ensureDirs();
    const styles = readJsonDir<TextStyleTemplate>(stylesDir)
      .filter((s) => s && s.id && s.style)
      .map((s) => ({ ...s, isBuiltin: false }))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return { styles };
  });

  fastify.put<{ Params: { id: string }; Body: TextStyleTemplate }>('/api/text-styles/:id', async (req, reply) => {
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
      style: stripDangerousDeep(req.body.style),
      updatedAt: new Date().toISOString(),
      isBuiltin: false,
    };
    fs.writeFileSync(sPath, JSON.stringify(style, null, 2), 'utf8');
    return { ok: true, style };
  });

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

  /* ---------------- 常用覆层组合模板（可跨任务一键插入复用） ---------------- */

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
      layers: stripDangerousDeep(req.body.layers).slice(0, 100),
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

  /* ---------------- 全局自定义画面布局模板（跨所有工程共享） ---------------- */

  fastify.get('/api/grid-presets', async () => {
    ensureDirs();
    const gridPresets = readJsonDir<GridPreset>(gridPresetsDir)
      .filter((g) => g && g.id && g.tree)
      .map((g) => ({
        ...g,
        tree: normalizeGridTree(g.tree),
        isBuiltin: false,
      }));
    return { gridPresets };
  });

  fastify.put<{ Params: { id: string }; Body: GridPreset }>('/api/grid-presets/:id', async (req, reply) => {
    ensureDirs();
    const gpPath = safeJsonPath(gridPresetsDir, req.params.id);
    if (!gpPath) return reply.status(400).send({ error: 'Invalid grid preset id' });
    if (!req.body || !req.body.tree) {
      return reply.status(400).send({ error: 'Invalid grid preset tree' });
    }
    const VALID_RATIOS = new Set(['9:16', '1:1', '4:5', '16:9']);
    const rawRatio = typeof req.body.canvasRatio === 'string' && VALID_RATIOS.has(req.body.canvasRatio)
      ? req.body.canvasRatio
      : null;
    const rawWindowEnabled =
      typeof req.body.windowEnabled === 'boolean' ? req.body.windowEnabled : undefined;
    const rawWindowY =
      typeof req.body.windowY === 'number' && Number.isFinite(req.body.windowY)
        ? Math.max(0, Math.round(req.body.windowY))
        : null;
    const rawWindowH =
      typeof req.body.windowH === 'number' && Number.isFinite(req.body.windowH)
        ? Math.max(120, Math.round(req.body.windowH))
        : null;
    const rawBgSource =
      req.body.bgSource === 'color'
        ? 'color'
        : req.body.bgSource === 'main'
        ? 'main'
        : null;
    const trimmedBg =
      typeof req.body.bgColor === 'string' ? req.body.bgColor.trim().slice(0, 32) : '';
    const rawBgColor = /^#[0-9a-fA-F]{3,8}$/.test(trimmedBg) ? trimmedBg : null;

    const gridPreset: GridPreset = {
      id: req.params.id,
      name: String(req.body.name || '自定义切割版式').slice(0, 80),
      ...(req.body.description ? { description: String(req.body.description).slice(0, 160) } : {}),
      tree: normalizeGridTree(req.body.tree),
      isBuiltin: false,
      ...(rawRatio ? { canvasRatio: rawRatio as GridPreset['canvasRatio'] } : { canvasRatio: null }),
      ...(rawWindowEnabled !== undefined ? { windowEnabled: rawWindowEnabled } : {}),
      ...(rawWindowEnabled ? { windowY: rawWindowY, windowH: rawWindowH } : { windowY: null, windowH: null }),
      ...(rawBgSource ? { bgSource: rawBgSource } : {}),
      ...(rawBgSource === 'color' && rawBgColor ? { bgColor: rawBgColor } : {}),
    };
    fs.writeFileSync(gpPath, JSON.stringify(gridPreset, null, 2), 'utf8');
    return { ok: true, gridPreset };
  });

  fastify.delete<{ Params: { id: string } }>('/api/grid-presets/:id', async (req, reply) => {
    ensureDirs();
    const gpPath = safeJsonPath(gridPresetsDir, req.params.id);
    if (!gpPath) return reply.status(400).send({ error: 'Invalid grid preset id' });
    if (fs.existsSync(gpPath)) {
      fs.unlinkSync(gpPath);
      return { ok: true };
    }
    return reply.status(404).send({ error: 'Grid preset not found' });
  });

  /* ---------------- 全局常用号码组（跨所有工程共享） ---------------- */

  fastify.get('/api/phone-groups', async () => {
    ensureDirs();
    const phoneGroups = readJsonDir<PhoneGroupPreset>(phoneGroupsDir)
      .filter((g) => g && g.id && typeof g.phones === 'string' && g.phones.trim().length > 0)
      .sort((a, b) => {
        const oa = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder) ? a.sortOrder : Number.MAX_SAFE_INTEGER;
        const ob = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder) ? b.sortOrder : Number.MAX_SAFE_INTEGER;
        if (oa !== ob) return oa - ob;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
    return { phoneGroups };
  });

  fastify.put<{ Params: { id: string }; Body: PhoneGroupPreset }>('/api/phone-groups/:id', async (req, reply) => {
    ensureDirs();
    const pgPath = safeJsonPath(phoneGroupsDir, req.params.id);
    if (!pgPath) return reply.status(400).send({ error: 'Invalid phone group id' });
    const rawPhones = typeof req.body?.phones === 'string' ? req.body.phones.trim() : '';
    if (!rawPhones) {
      return reply.status(400).send({ error: 'Phone group phones cannot be empty' });
    }
    let preservedOrder: number | undefined =
      typeof req.body.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)
        ? req.body.sortOrder
        : undefined;
    if (preservedOrder === undefined && fs.existsSync(pgPath)) {
      try {
        const existing = JSON.parse(fs.readFileSync(pgPath, 'utf8'));
        if (typeof existing?.sortOrder === 'number' && Number.isFinite(existing.sortOrder)) {
          preservedOrder = existing.sortOrder;
        }
      } catch {
        // ignore read error
      }
    }
    const phoneGroup: PhoneGroupPreset = {
      id: req.params.id,
      name: String(req.body.name || '常用号码组').trim().slice(0, 80) || '常用号码组',
      phones: rawPhones.slice(0, 500),
      ...(typeof req.body.inviteText === 'string' && req.body.inviteText.trim()
        ? { inviteText: req.body.inviteText.trim().slice(0, 600) }
        : {}),
      ...(preservedOrder !== undefined ? { sortOrder: preservedOrder } : {}),
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(pgPath, JSON.stringify(phoneGroup, null, 2), 'utf8');
    return { ok: true, phoneGroup };
  });

  fastify.post<{ Body: { orderedIds?: string[] } }>('/api/phone-groups/reorder', async (req, reply) => {
    ensureDirs();
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds : [];
    if (orderedIds.length === 0) {
      return reply.status(400).send({ error: 'orderedIds cannot be empty' });
    }
    if (orderedIds.length > 500) {
      return reply.status(400).send({ error: 'orderedIds exceeds maximum limit (500)' });
    }
    orderedIds.forEach((id, idx) => {
      if (typeof id !== 'string' || !id) return;
      const pgPath = safeJsonPath(phoneGroupsDir, id);
      if (!pgPath || !fs.existsSync(pgPath)) return;
      try {
        const existing: PhoneGroupPreset = JSON.parse(fs.readFileSync(pgPath, 'utf8'));
        fs.writeFileSync(pgPath, JSON.stringify({ ...existing, sortOrder: idx }, null, 2), 'utf8');
      } catch (err) {
        console.error(`[phone-groups] reorder failed for ${id}:`, err);
      }
    });
    return { ok: true };
  });

  fastify.delete<{ Params: { id: string } }>('/api/phone-groups/:id', async (req, reply) => {
    ensureDirs();
    const pgPath = safeJsonPath(phoneGroupsDir, req.params.id);
    if (!pgPath) return reply.status(400).send({ error: 'Invalid phone group id' });
    if (fs.existsSync(pgPath)) {
      fs.unlinkSync(pgPath);
      return { ok: true };
    }
    return reply.status(404).send({ error: 'Phone group not found' });
  });
};
