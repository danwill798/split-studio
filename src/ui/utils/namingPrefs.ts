import type { Project, Preset, Row, Tab, WatermarkItem } from '../../shared/types.js';
import type { AppSettings } from '../api/index.js';
import { collectActiveTracePrefixes } from '../../shared/watermark-trace.js';
import {
  DEFAULT_EXPORT_NAMING_CONFIG,
  DEFAULT_IMPORT_TITLE_RULE,
  ExportNamingConfig,
  ImportTitleRule,
  normalizeExportNamingConfig,
  normalizeImportTitleRule,
  resolveBaseName,
  dedupeNames,
} from '../../shared/naming.js';

const LS_IMPORT_RULE_KEY = 'split_studio_import_title_rule_v1';
const LS_EXPORT_CONFIG_KEY = 'split_studio_export_naming_v2';

let uiActiveTracePrefixes: string[] | null = null;

/** 将当前工程已启用的动态溯源水印前缀同步至前端封面清洗规则，保持封面识别与溯源规则实时一致 */
export function syncUiActiveTracePrefixes(watermarks?: WatermarkItem[] | null): void {
  uiActiveTracePrefixes = collectActiveTracePrefixes(watermarks);
}

export function getUiActiveTracePrefixes(): string[] {
  if (uiActiveTracePrefixes !== null) return uiActiveTracePrefixes;
  const rawWms = safeReadLocalStorage('reels_watermarks');
  if (rawWms) {
    try {
      const parsed = JSON.parse(rawWms);
      if (Array.isArray(parsed)) {
        return collectActiveTracePrefixes(parsed);
      }
    } catch {
      // ignore
    }
  }
  return [];
}

function safeReadLocalStorage(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteLocalStorage(key: string, val: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, val);
  } catch {
    // ignore quota/private-mode errors
  }
}

function dispatchSettingsChanged(): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('split-studio-settings-changed'));
    }
  } catch {
    // ignore non-browser env (e.g. vitest node)
  }
}

export function loadImportTitleRule(settings?: Partial<AppSettings> | null): ImportTitleRule {
  let base: ImportTitleRule = { ...DEFAULT_IMPORT_TITLE_RULE, ignoreWords: [] };
  const rawLs = safeReadLocalStorage(LS_IMPORT_RULE_KEY);
  let loadedFromLs = false;
  if (rawLs) {
    try {
      base = normalizeImportTitleRule(JSON.parse(rawLs));
      loadedFromLs = true;
    } catch {
      // fall through
    }
  }
  if (!loadedFromLs && settings?.importTitleRule) {
    base = normalizeImportTitleRule(settings.importTitleRule);
  }
  const tracePrefixes = getUiActiveTracePrefixes();
  return tracePrefixes.length > 0 ? { ...base, tracePrefixes } : { ...base, tracePrefixes: undefined };
}

export function persistImportTitleRule(rule: ImportTitleRule): void {
  const { tracePrefixes: _runtimeOnly, ...rest } = normalizeImportTitleRule(rule);
  safeWriteLocalStorage(LS_IMPORT_RULE_KEY, JSON.stringify(rest));
  dispatchSettingsChanged();
}

export function loadExportNamingConfig(settings?: Partial<AppSettings> | null): ExportNamingConfig {
  // 1) 基础值来自后端 AppSettings（兼容首次打开或跨浏览器同步）
  const baseFromSettings: Partial<ExportNamingConfig> = settings
    ? {
        nameSource: settings.exportNameSource,
        customTemplate: settings.exportCustomTemplate,
        includeIndex: settings.includeIndex,
        indexFormat: settings.indexFormat,
        startIndex: settings.exportStartIndex,
        customPrefix: settings.exportNamePrefix,
        customSuffix: settings.exportNameSuffix,
        includeLayoutTag: settings.exportIncludeLayoutTag,
        dateFormat: settings.exportDateFormat,
        scheduleStartDate: settings.exportScheduleStartDate,
        schedulePerDay: settings.exportSchedulePerDay,
        maxTitleLength: settings.exportMaxTitleLength,
        illegalCharMode: settings.exportIllegalCharMode,
        subfolderMode:
          settings.exportSubfolderMode ??
          (settings.autoDateFolder === false ? 'none' : 'date'),
      }
    : {};

  // 2) 兼容旧版分散的 localStorage 键
  const lsSource = safeReadLocalStorage('split_studio_export_name_source');
  const lsIdx = safeReadLocalStorage('split_studio_include_index');
  const lsFmt = safeReadLocalStorage('split_studio_index_format');
  const lsPre = safeReadLocalStorage('split_studio_export_name_prefix');
  const lsTag = safeReadLocalStorage('split_studio_export_layout_tag');
  const lsDate = safeReadLocalStorage('split_studio_auto_date_folder');

  const legacyOverlay: Partial<ExportNamingConfig> = {
    ...(lsSource ? { nameSource: lsSource as any } : {}),
    ...(lsIdx !== null ? { includeIndex: lsIdx === 'true' } : {}),
    ...(lsFmt ? { indexFormat: lsFmt as any } : {}),
    ...(lsPre !== null ? { customPrefix: lsPre } : {}),
    ...(lsTag !== null ? { includeLayoutTag: lsTag === 'true' } : {}),
    ...(lsDate !== null ? { subfolderMode: lsDate === 'true' ? 'date' : 'none' } : {}),
  };

  // 3) 优先读取 v2 完整结构
  let v2Overlay: Partial<ExportNamingConfig> = {};
  const rawV2 = safeReadLocalStorage(LS_EXPORT_CONFIG_KEY);
  if (rawV2) {
    try {
      const parsed = JSON.parse(rawV2);
      if (parsed && typeof parsed === 'object') {
        v2Overlay = parsed;
      }
    } catch {
      // ignore
    }
  }

  return normalizeExportNamingConfig({
    ...DEFAULT_EXPORT_NAMING_CONFIG,
    ...baseFromSettings,
    ...legacyOverlay,
    ...v2Overlay,
  });
}

export function persistExportNamingConfig(
  patch: Partial<ExportNamingConfig>,
  current?: ExportNamingConfig
): ExportNamingConfig {
  const merged = normalizeExportNamingConfig({
    ...(current || loadExportNamingConfig()),
    ...patch,
  });
  safeWriteLocalStorage(LS_EXPORT_CONFIG_KEY, JSON.stringify(merged));
  // 同步写入旧版 localStorage 键，保证顶栏与旧监听器即时联动
  safeWriteLocalStorage('split_studio_export_name_source', merged.nameSource);
  safeWriteLocalStorage('split_studio_include_index', String(merged.includeIndex));
  safeWriteLocalStorage('split_studio_index_format', merged.indexFormat);
  safeWriteLocalStorage('split_studio_export_name_prefix', merged.customPrefix);
  safeWriteLocalStorage('split_studio_export_layout_tag', String(merged.includeLayoutTag));
  const usesDateFolder =
    merged.subfolderMode === 'date' ||
    merged.subfolderMode === 'date_tab' ||
    merged.subfolderMode === 'date_layout';
  safeWriteLocalStorage('split_studio_auto_date_folder', String(usesDateFolder));
  dispatchSettingsChanged();
  return merged;
}

export function exportNamingConfigToServerPatch(
  patch: Partial<ExportNamingConfig>
): Partial<AppSettings> {
  const out: Partial<AppSettings> = {};
  if (patch.nameSource !== undefined) out.exportNameSource = patch.nameSource;
  if (patch.customTemplate !== undefined) out.exportCustomTemplate = patch.customTemplate;
  if (patch.includeIndex !== undefined) out.includeIndex = patch.includeIndex;
  if (patch.indexFormat !== undefined) out.indexFormat = patch.indexFormat;
  if (patch.startIndex !== undefined) out.exportStartIndex = patch.startIndex;
  if (patch.customPrefix !== undefined) out.exportNamePrefix = patch.customPrefix;
  if (patch.customSuffix !== undefined) out.exportNameSuffix = patch.customSuffix;
  if (patch.includeLayoutTag !== undefined) out.exportIncludeLayoutTag = patch.includeLayoutTag;
  if (patch.dateFormat !== undefined) out.exportDateFormat = patch.dateFormat;
  if (patch.scheduleStartDate !== undefined) out.exportScheduleStartDate = patch.scheduleStartDate;
  if (patch.schedulePerDay !== undefined) out.exportSchedulePerDay = patch.schedulePerDay;
  if (patch.maxTitleLength !== undefined) out.exportMaxTitleLength = patch.maxTitleLength;
  if (patch.illegalCharMode !== undefined) out.exportIllegalCharMode = patch.illegalCharMode;
  if (patch.subfolderMode !== undefined) {
    out.exportSubfolderMode = patch.subfolderMode;
    out.autoDateFolder =
      patch.subfolderMode === 'date' ||
      patch.subfolderMode === 'date_tab' ||
      patch.subfolderMode === 'date_layout';
  }
  return out;
}

export function computeExportPreviewBaseNames(
  rows: Row[],
  project: Project | undefined,
  presets: Preset[],
  tab: Tab | undefined,
  config: ExportNamingConfig,
  importRule?: ImportTitleRule
): string[] {
  if (!rows || rows.length === 0) return [];
  const defaultPresetId = project?.defaults?.presetId;
  const defaultPattern = project?.defaults?.exportNamePattern || '{index}_{title}';
  const rawBases = rows.map((r, i) => {
    const idx = i + 1;
    const presetName =
      presets.find((p) => p.id === (r?.presetId || defaultPresetId))?.name || '默认';
    const layout = r?.layout || tab?.layout || 'split2';
    const canvasRatio = r?.canvasRatio || tab?.canvasRatio || project?.defaults?.canvasRatio || '9:16';
    return resolveBaseName(
      r?.exportName || '',
      project?.naming,
      defaultPattern,
      {
        index: idx,
        id: r?.id || `row_${idx}`,
        title: r?.texts?.title || '',
        longVideoPath: r?.longVideo || '',
        presetName,
        layout,
        canvasRatio,
        tabName: tab?.name || '',
      },
      {
        nameSource: config.nameSource,
        customTemplate: config.customTemplate,
        customPrefix: config.customPrefix,
        customSuffix: config.customSuffix,
        includeLayoutTag: config.includeLayoutTag,
        includeIndex: config.includeIndex,
        indexFormat: config.indexFormat,
        startIndex: config.startIndex,
        dateFormat: config.dateFormat,
        scheduleStartDate: config.scheduleStartDate,
        schedulePerDay: config.schedulePerDay,
        maxTitleLength: config.maxTitleLength,
        illegalCharMode: config.illegalCharMode,
        subfolderMode: config.subfolderMode,
        importTitleRule: importRule,
      }
    );
  });
  return dedupeNames(rawBases);
}
