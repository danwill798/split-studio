import React, { useState, useMemo, useRef, useEffect } from 'react';
import { getRowLayers } from '../../../shared/row-layers.js';
import { useStore } from '../../store/index.js';
import { Preset, PresetStyleGroupId, TextCardLayer, WaCardLayer, Layer } from '../../../shared/types.js';
import {
  isBuiltinPreset,
  BUILTIN_STYLE_GROUPS,
  getPresetStyleGroupMeta,
} from '../../../shared/defaults.js';
import {
  BUILTIN_TEXT_STYLES,
  TextStyleTemplate,
  applyTextStyle,
  extractTextStyle,
  getPresetCategory,
  getPresetStyleGroup,
  buildTemplateFile,
  getPresetLayoutTag,
  getPresetLayoutMeta,
  PRESET_LAYOUT_TAGS,
  matchesPresetFilter,
} from '../../../shared/templates.js';
import { savePreset, deletePreset } from '../../api/index.js';
import { nanoid } from 'nanoid';
import {
  PresetStagePreview,
  StyleTemplateStagePreview,
  PRESET_TIMELINE_MAX,
  STANDARD_2_3_LINE_SAMPLE,
} from './PresetStagePreview.js';
import {
  X,
  Sparkles,
  Check,
  Star,
  Copy,
  CheckCircle2,
  Trash2,
  Edit2,
  Plus,
  Download,
  Upload,
  Tag,
  Settings,
  Phone,
  Clock,
  Palette,
  Layers,
  Heart,
  ChevronDown,
  ChevronRight,
  FolderOpen,
} from 'lucide-react';

const FAVORITES_STORAGE_KEY = 'split-studio:favorite-preset-ids';

function loadFavoritePresetIds(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveFavoritePresetIds(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

interface PresetGalleryModalProps {
  onClose?: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function extractPresetPhoneInfo(preset: Preset): { hasWa: boolean; phones: string; defaultText: string } {
  const wa = preset.layers.find((l) => l.type === 'waCard') as WaCardLayer | undefined;
  if (wa) {
    return {
      hasWa: true,
      phones: wa.phones || '',
      defaultText: wa.defaultText || '',
    };
  }
  const phoneText = preset.layers.find(
    (l) => l.type === 'textCard' && (l.slot === 'phone' || l.name?.includes('号码'))
  ) as TextCardLayer | undefined;
  if (phoneText) {
    return {
      hasWa: true,
      phones: phoneText.defaultText || '',
      defaultText: '',
    };
  }
  return { hasWa: false, phones: '', defaultText: '' };
}

function applyPhoneInfoToLayers(layers: Layer[], phones: string, defaultText: string): Layer[] {
  return layers.map((layer) => {
    if (layer.type === 'waCard') {
      return {
        ...layer,
        phones,
        defaultText: defaultText !== undefined ? defaultText : (layer as WaCardLayer).defaultText,
      };
    }
    if (layer.type === 'textCard' && (layer.slot === 'phone' || layer.name?.includes('号码'))) {
      return {
        ...layer,
        defaultText: phones,
      };
    }
    return layer;
  });
}

const FEATURED_IDS = [
  'royal-blue-qa',
  'orange-default',
  'obsidian-gold-vip',
  'frosted-glass-modern',
  'cinema-feather-band',
  'inline-white-black-editorial',
];

export const PresetGalleryModal: React.FC<PresetGalleryModalProps> = ({ onClose }) => {
  const {
    dialogs,
    closeDialog,
    presets,
    reloadPresets,
    saveCurrentPreset,
    project,
    activeTabId,
    activeRowId,
    selectedLayerId,
    updateRow,
    batchApplyToSelected,
    updateProjectDefaults,
    selectedRowIds,
    showPrompt,
    importTemplates,
    textStyles,
    saveTextStyle,
    deleteTextStyle,
  } = useStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const [galleryTab, setGalleryTab] = useState<'presets' | 'styles'>('presets');
  const [filterQuery, setFilterQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [styleGroupFilter, setStyleGroupFilter] = useState<string>('all');
  const [layoutFilter, setLayoutFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'category' | 'layout' | 'name'>('updated');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoritePresetIds());
  const [treeOpen, setTreeOpen] = useState<{ system: boolean; custom: boolean; styleGroups: boolean }>({
    system: true,
    custom: true,
    styleGroups: true,
  });

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const toggleFavoritePreset = (presetId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavoriteIds((prev) => {
      const next = prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [presetId, ...prev];
      saveFavoritePresetIds(next);
      return next;
    });
  };

  // 与多卡审核一致的统一时间线进度条状态（默认 2s 显示 0~8s 开头封面，拖到 10s+ 实时预览邀约卡片）
  const [reviewTime, setReviewTime] = useState<number>(2);
  const [sampleMode, setSampleMode] = useState<'example23' | 'currentRow'>('example23');
  const [gridCols, setGridCols] = useState<3 | 4 | 5>(4);

  const [cloneModalState, setCloneModalState] = useState<{
    isOpen: boolean;
    mode: 'clone' | 'edit';
    preset: Preset;
    name: string;
    category: string;
    layoutTag: string;
    phones: string;
    defaultText: string;
    hasWa: boolean;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [styleToast, setStyleToast] = useState<string>('');

  // 切换页签或目录节点时自动回到顶部，避免保留上一分类的滚动位置
  useEffect(() => {
    if (gridScrollRef.current) {
      gridScrollRef.current.scrollTop = 0;
    }
  }, [galleryTab, categoryFilter, styleGroupFilter]);

  // 允许右侧「文字样式模板」一键直达本画廊的「文字样式」页签
  useEffect(() => {
    const onOpenStyles = () => setGalleryTab('styles');
    window.addEventListener('split-studio-open-style-gallery', onOpenStyles);
    return () => window.removeEventListener('split-studio-open-style-gallery', onOpenStyles);
  }, []);

  const customPresets = useMemo(() => presets.filter((p) => !isBuiltinPreset(p)), [presets]);
  const systemPresets = useMemo(() => presets.filter((p) => isBuiltinPreset(p)), [presets]);
  const favoritePresets = useMemo(
    () => presets.filter((p) => favoriteSet.has(p.id)),
    [presets, favoriteSet]
  );

  const systemCountsByGroup = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of systemPresets) {
      const g = getPresetStyleGroup(p);
      if (g) counts[g] = (counts[g] || 0) + 1;
    }
    return counts;
  }, [systemPresets]);

  const userCategories = useMemo(() => {
    const cats = new Set<string>();
    for (const p of presets) {
      if (!isBuiltinPreset(p)) {
        const c = getPresetCategory(p);
        if (c && c !== '未分类' && c !== '官方精选') cats.add(c);
      }
    }
    return Array.from(cats).sort();
  }, [presets]);

  const uncategorizedCustomCount = useMemo(
    () => presets.filter((p) => !isBuiltinPreset(p) && getPresetCategory(p) === '未分类').length,
    [presets]
  );

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow = currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];
  const activeRowIdx = currentTab?.rows.findIndex((r) => r.id === activeRow?.id) ?? 0;
  const currentDefaultPresetId = project.defaults.presetId;
  const currentRowTitle = activeRow?.texts?.title?.trim() || '';

  const filteredPresets = useMemo(() => {
    return presets.filter((p) => {
      const isCustom = !isBuiltinPreset(p);
      const isFeatured = FEATURED_IDS.includes(p.id);
      const pCat = getPresetCategory(p);
      const pGroup = getPresetStyleGroup(p);

      if (categoryFilter === 'favorites' && !favoriteSet.has(p.id)) return false;
      if (categoryFilter === 'featured' && !isFeatured) return false;
      if (categoryFilter === 'custom' && !isCustom) return false;
      if (categoryFilter === 'system' && isCustom) return false;
      if (categoryFilter.startsWith('style:')) {
        const targetGroup = categoryFilter.slice('style:'.length);
        if (isCustom || pGroup !== targetGroup) return false;
      } else if (categoryFilter.startsWith('preset:')) {
        if (p.id !== categoryFilter.slice('preset:'.length)) return false;
      } else if (
        categoryFilter !== 'all' &&
        categoryFilter !== 'favorites' &&
        categoryFilter !== 'featured' &&
        categoryFilter !== 'custom' &&
        categoryFilter !== 'system'
      ) {
        if (!isCustom || pCat !== categoryFilter) return false;
      }

      if (layoutFilter !== 'all') {
        const pLayout = getPresetLayoutTag(p);
        if (pLayout !== layoutFilter) return false;
      }

      if (filterQuery && !matchesPresetFilter(p, filterQuery)) {
        return false;
      }

      return true;
    });
  }, [presets, categoryFilter, layoutFilter, filterQuery, favoriteSet]);

  const sortedPresets = useMemo(() => {
    const list = [...filteredPresets];
    if (sortBy === 'category') {
      list.sort((a, b) => getPresetCategory(a).localeCompare(getPresetCategory(b), 'zh-CN'));
    } else if (sortBy === 'layout') {
      list.sort((a, b) => getPresetLayoutTag(a).localeCompare(getPresetLayoutTag(b), 'zh-CN'));
    } else if (sortBy === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    } else {
      list.sort((a, b) => {
        const aCustom = !isBuiltinPreset(a);
        const bCustom = !isBuiltinPreset(b);
        if (aCustom && !bCustom) return -1;
        if (!aCustom && bCustom) return 1;
        if (!aCustom && !bCustom) return 0; // 官方预设保持策划顺序
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
    }
    return list;
  }, [filteredPresets, sortBy]);

  const combinedTextStyles = useMemo<TextStyleTemplate[]>(
    () => [...textStyles, ...BUILTIN_TEXT_STYLES],
    [textStyles]
  );

  const styleCountsByGroup = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of BUILTIN_TEXT_STYLES) {
      if (s.styleGroup) counts[s.styleGroup] = (counts[s.styleGroup] || 0) + 1;
    }
    return counts;
  }, []);

  const allTextStyles = useMemo<TextStyleTemplate[]>(() => {
    const q = filterQuery.trim().toLowerCase();
    return combinedTextStyles.filter((s) => {
      if (styleGroupFilter === 'custom' && s.isBuiltin) return false;
      if (styleGroupFilter.startsWith('style:')) {
        const target = styleGroupFilter.slice('style:'.length);
        if (!s.isBuiltin || s.styleGroup !== target) return false;
      }
      if (q) {
        const sgMeta = getPresetStyleGroupMeta(s.styleGroup);
        const hay = `${s.name} ${s.tags?.join(' ') || ''} ${sgMeta?.label || ''} ${sgMeta?.shortLabel || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [combinedTextStyles, styleGroupFilter, filterQuery]);

  if (!dialogs.presetGallery) return null;

  const handleClose = () => {
    closeDialog('presetGallery');
    if (onClose) onClose();
  };

  const handleOpenCloneModal = (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    const info = extractPresetPhoneInfo(preset);
    const cat = getPresetCategory(preset);
    const layoutTag = getPresetLayoutTag(preset);
    setCloneModalState({
      isOpen: true,
      mode: 'clone',
      preset,
      name: `${preset.name} (副本)`,
      category: cat !== '官方精选' ? cat : '未分类',
      layoutTag,
      phones: info.phones,
      defaultText: info.defaultText,
      hasWa: info.hasWa,
    });
  };

  const handleOpenEditModal = (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    const info = extractPresetPhoneInfo(preset);
    const cat = getPresetCategory(preset);
    const layoutTag = getPresetLayoutTag(preset);
    setCloneModalState({
      isOpen: true,
      mode: 'edit',
      preset,
      name: preset.name,
      category: cat !== '官方精选' ? cat : '未分类',
      layoutTag,
      phones: info.phones,
      defaultText: info.defaultText,
      hasWa: info.hasWa,
    });
  };

  const handleSaveCloneOrEdit = async () => {
    if (!cloneModalState) return;
    const { mode, preset, name, category, layoutTag, phones, defaultText, hasWa } = cloneModalState;
    if (!name.trim()) {
      alert('请输入模板名称！');
      return;
    }
    const cleanCategory = category.trim() || '未分类';
    const cleanLayoutTag = layoutTag || 'all';

    try {
      if (mode === 'clone') {
        const newId = `preset-${nanoid(6)}`;
        const updatedLayers = hasWa
          ? applyPhoneInfoToLayers(preset.layers, phones, defaultText)
          : structuredClone(preset.layers);

        await saveCurrentPreset({
          id: newId,
          name: name.trim(),
          category: cleanCategory,
          layoutTag: cleanLayoutTag,
          layers: updatedLayers,
          updatedAt: new Date().toISOString(),
        });
        await reloadPresets();
        setCategoryFilter(cleanCategory !== '未分类' ? cleanCategory : 'custom');
      } else {
        const updatedLayers = hasWa
          ? applyPhoneInfoToLayers(preset.layers, phones, defaultText)
          : preset.layers;

        await savePreset(preset.id, {
          ...preset,
          name: name.trim(),
          category: cleanCategory,
          layoutTag: cleanLayoutTag,
          layers: updatedLayers,
          updatedAt: new Date().toISOString(),
        });
        await reloadPresets();
      }
      setCloneModalState(null);
    } catch (err: any) {
      alert(`保存失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleExportAllPresets = () => {
    const customList = presets.filter((p) => !isBuiltinPreset(p));
    const targetList = customList.length > 0 ? customList : presets;
    const stamp = new Date().toISOString().slice(0, 10);
    const fileData = buildTemplateFile(targetList, textStyles);
    const blob = new Blob([JSON.stringify(fileData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `split-studio-全部模板备份-${stamp}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportSinglePreset = (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    const fileData = buildTemplateFile([preset], []);
    const blob = new Blob([JSON.stringify(fileData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${preset.name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const r = await importTemplates(json);
      await reloadPresets();
      alert(`成功导入 ${r.presets} 套预设、${r.textStyles} 个文字样式！${r.skipped ? `（跳过 ${r.skipped} 个无效项）` : ''}`);
    } catch (err: any) {
      alert(`导入模板失败: ${err?.message || '文件格式不正确'}`);
    }
  };

  const handleChangePresetCategory = async (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBuiltinPreset(preset)) return;
    const currentCat = getPresetCategory(preset);
    const newCat = await showPrompt({
      title: '修改模板分组/作者归类',
      message: `为模板「${preset.name}」指定归类分组（现有分类：${userCategories.join(', ') || '暂无'}）：`,
      defaultValue: currentCat === '未分类' ? '' : currentCat,
      placeholder: '请输入归类名称，例如：李阳 / 文文 / 小夏 / 齐心...',
      confirmText: '保存归类',
    });
    if (newCat === null) return;
    try {
      await savePreset(preset.id, { ...preset, category: newCat.trim() || '未分类' });
      await reloadPresets();
    } catch (err: any) {
      alert(`修改分类失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleSaveCurrentCanvasAsPreset = async () => {
    const activePresetId = activeRow?.presetId || currentDefaultPresetId || presets[0]?.id;
    const basePreset = presets.find((p) => p.id === activePresetId) || presets[0];
    const currentLayers = getRowLayers(activeRow, basePreset?.layers);

    const name = await showPrompt({
      title: '将当前画布另存为新模板 (1/2 命名)',
      message: '保存当前画布上的所有图层、蒙版、WhatsApp 卡片与样式，加入个人自定义预设库。',
      defaultValue: `${basePreset?.name || '新模板'} (我的)`,
      placeholder: '请输入新模板名称...',
      confirmText: '下一步：指定分类',
    });
    if (!name || !name.trim()) return;

    const baseCat = basePreset ? getPresetCategory(basePreset) : '';
    const cat = await showPrompt({
      title: '指定模板归类分组 (2/2 分组)',
      message: `为新模板「${name.trim()}」指定作者或归类分组（现有分类：${userCategories.join(', ') || '暂无'}）：`,
      defaultValue: baseCat && baseCat !== '官方精选' && baseCat !== '未分类' ? baseCat : '',
      placeholder: '请输入分组名称，例如：李阳 / 文文 / 小夏 / 齐心...',
      confirmText: '确认保存模板',
    });

    try {
      const newId = `preset-${nanoid(6)}`;
      const savedCategory = (cat || '').trim() || '未分类';
      await saveCurrentPreset({
        id: newId,
        name: name.trim(),
        category: savedCategory,
        layers: structuredClone(currentLayers),
        updatedAt: new Date().toISOString(),
      });
      if (activeRow) {
        updateRow(activeRow.id, { presetId: newId, customLayers: undefined });
      }
      setCategoryFilter(savedCategory !== '未分类' ? savedCategory : 'custom');
    } catch (err: any) {
      alert(`另存为新模板失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleRenamePreset = async (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    const newName = await showPrompt({
      title: '重命名自定义预设',
      defaultValue: preset.name,
      placeholder: '请输入预设新名称...',
      confirmText: '保存名称',
    });
    if (!newName || !newName.trim() || newName.trim() === preset.name) return;
    try {
      await savePreset(preset.id, { ...preset, name: newName.trim() });
      await reloadPresets();
    } catch (err: any) {
      alert(`重命名失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleDeletePreset = async (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBuiltinPreset(preset)) return;
    if (!confirm(`确认永久删除个人自定义预设「${preset.name}」？此操作无法撤销。`)) return;
    try {
      await deletePreset(preset.id);
      await reloadPresets();
    } catch (err: any) {
      alert(`删除预设失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleApplyToCurrent = (preset: Preset) => {
    if (!activeRow) return;
    updateRow(activeRow.id, {
      presetId: preset.id,
      customLayers: undefined,
    });
    setCopiedId(preset.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleApplyToSelection = (preset: Preset) => {
    if (selectedRowIds.length === 0) {
      alert('请先勾选要批量应用的行！');
      return;
    }
    batchApplyToSelected({
      presetId: preset.id,
      customLayers: undefined,
    });
    alert(`已将「${preset.name}」应用到选中的 ${selectedRowIds.length} 行任务！`);
  };

  const handleApplyToAll = (preset: Preset) => {
    if (!confirm(`确认将预设「${preset.name}」应用到当前批次的全部 ${currentTab.rows.length} 行任务？`)) return;
    currentTab.rows.forEach((r) => {
      updateRow(r.id, {
        presetId: preset.id,
        customLayers: undefined,
      });
    });
    alert(`已将「${preset.name}」应用覆盖到全部 ${currentTab.rows.length} 行任务！`);
  };

  const handleSetDefault = (preset: Preset) => {
    updateProjectDefaults({ presetId: preset.id });
    setStyleToast(`已将「${preset.name}」设为工程默认预设`);
    setTimeout(() => setStyleToast(''), 2000);
  };

  // 套用单层文字样式模板到当前任务的选中文字图层（或首个标题图层）
  const handleApplyTextStyleTemplate = (tpl: TextStyleTemplate) => {
    if (!activeRow) return;
    const basePresetId = activeRow.presetId || currentDefaultPresetId || presets[0]?.id;
    const basePreset = presets.find((p) => p.id === basePresetId) || presets[0];
    const currentLayers = getRowLayers(activeRow, basePreset?.layers);
    const targetIdx = (() => {
      if (selectedLayerId) {
        const idx = currentLayers.findIndex((l) => l.id === selectedLayerId && l.type === 'textCard');
        if (idx >= 0) return idx;
      }
      return currentLayers.findIndex((l) => l.type === 'textCard');
    })();

    if (targetIdx < 0) {
      alert('当前任务没有文字图层，请先在画布添加一个文字图层再套用外观样式。');
      return;
    }

    const updated = currentLayers.map((l, i) =>
      i === targetIdx && l.type === 'textCard' ? applyTextStyle(l, tpl.style) : l
    );
    updateRow(activeRow.id, { customLayers: updated });
    setCopiedId(tpl.id);
    setStyleToast(`已将样式「${tpl.name}」套用到当前任务 #${activeRowIdx + 1}`);
    setTimeout(() => {
      setCopiedId(null);
      setStyleToast('');
    }, 2000);
  };

  const handleSaveCurrentTextStyle = async () => {
    if (!activeRow) return;
    const basePresetId = activeRow.presetId || currentDefaultPresetId || presets[0]?.id;
    const basePreset = presets.find((p) => p.id === basePresetId) || presets[0];
    const currentLayers = getRowLayers(activeRow, basePreset?.layers);
    const target =
      currentLayers.find((l) => l.id === selectedLayerId && l.type === 'textCard') ||
      currentLayers.find((l) => l.type === 'textCard');
    if (!target || target.type !== 'textCard') {
      alert('当前任务没有可保存的文字图层。');
      return;
    }
    const name = await showPrompt({
      title: '保存当前文字图层为样式模板',
      message: '仅保存渐变、边框、阴影、字体等外观参数，不含文案、位置与时间。',
      defaultValue: target.name || '我的文字样式',
      placeholder: '请输入样式名称...',
      confirmText: '保存样式',
    });
    if (!name || !name.trim()) return;
    await saveTextStyle({
      id: `style-${nanoid(6)}`,
      name: name.trim(),
      style: extractTextStyle(target),
      updatedAt: new Date().toISOString(),
    });
    setStyleToast(`已保存文字样式「${name.trim()}」`);
    setTimeout(() => setStyleToast(''), 2000);
  };

  const maxStageW = gridCols === 3 ? 256 : gridCols === 5 ? 175 : 210;
  const phaseLabel =
    reviewTime <= 8 ? '开头封面期' : reviewTime < 10 ? '过渡留白' : '邀约卡片期';
  const phaseColor =
    reviewTime <= 8 ? '#38bdf8' : reviewTime < 10 ? '#94a3b8' : '#34d399';
  const effectiveStyleSample =
    sampleMode === 'currentRow' && currentRowTitle ? currentRowTitle : STANDARD_2_3_LINE_SAMPLE;

  const activeCategoryMeta = (() => {
    if (galleryTab === 'styles') {
      if (styleGroupFilter === 'all') {
        return { title: `全部文字样式 (${allTextStyles.length})`, desc: '点击卡片一键替换当前文字图层外观，不改位置与文案' };
      }
      if (styleGroupFilter === 'custom') {
        return { title: `我的自定义样式 (${allTextStyles.length})`, desc: '个人保存的外观样式模板' };
      }
      if (styleGroupFilter.startsWith('style:')) {
        const g = getPresetStyleGroupMeta(styleGroupFilter.slice('style:'.length) as PresetStyleGroupId);
        if (g) return { title: `${g.icon} ${g.label} (${allTextStyles.length})`, desc: g.description };
      }
      return { title: `文字样式 (${allTextStyles.length})`, desc: '' };
    }
    if (categoryFilter === 'all') {
      return { title: `全部预设 (${sortedPresets.length})`, desc: '个人自定义置顶展示，下方按 6 大风格系列排列' };
    }
    if (categoryFilter === 'favorites') {
      return { title: `❤️ 我的常用收藏 (${sortedPresets.length})`, desc: '点击卡片右上角爱心即可收藏或取消常用预设' };
    }
    if (categoryFilter === 'system') {
      return { title: `📦 官方预设库 (${sortedPresets.length})`, desc: '涵盖纯色边框、流光渐变、无框羽化、杂志高奢、毛玻璃与连体条 6 大系列' };
    }
    if (categoryFilter === 'custom') {
      return { title: `👤 我的自定义 (${sortedPresets.length})`, desc: '全部个人创建、克隆或导入的专属预设' };
    }
    if (categoryFilter.startsWith('style:')) {
      const g = getPresetStyleGroupMeta(categoryFilter.slice('style:'.length) as PresetStyleGroupId);
      if (g) return { title: `${g.icon} ${g.label} (${sortedPresets.length})`, desc: g.description };
    }
    return { title: `🏷️ ${categoryFilter} (${sortedPresets.length})`, desc: '按人员/项目分组筛选的自定义预设' };
  })();

  const treeItemStyle = (active: boolean, indent = 0): React.CSSProperties => ({
    width: '100%',
    minHeight: 28,
    padding: `4px 8px 4px ${10 + indent}px`,
    borderRadius: 6,
    border: active ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid transparent',
    background: active ? 'rgba(56, 189, 248, 0.16)' : 'transparent',
    color: active ? '#e0f2fe' : '#cbd5e1',
    fontSize: indent > 0 ? 11.5 : 12,
    fontWeight: active ? 700 : indent > 0 ? 500 : 600,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    textAlign: 'left',
    boxSizing: 'border-box',
    transition: 'background 0.12s ease',
  });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(4, 6, 16, 0.84)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        style={{
          width: 1360,
          maxWidth: '96vw',
          height: '92vh',
          background: '#0f1224',
          border: '1px solid #262c50',
          borderRadius: 14,
          boxShadow: '0 26px 70px rgba(0, 0, 0, 0.88)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#e2e8f0',
        }}
      >
        {/* ══════════ 1. 顶部栏：画廊模式切换 + 搜索 + 导入导出（自适应换行，绝不重叠） ══════════ */}
        <div
          style={{
            minHeight: 52,
            background: '#151932',
            borderBottom: '1px solid #23294a',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            padding: '8px 18px',
            flexShrink: 0,
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <Sparkles size={16} color="#fbbf24" />
              <span style={{ fontSize: 14, fontWeight: 800, color: '#f8fafc' }}>
                预设与模板画廊
              </span>
            </div>

            {/* 整套预设 vs 文字样式模板 切换 */}
            <div
              style={{
                display: 'inline-flex',
                background: '#0b0e1e',
                border: '1px solid #252c4e',
                borderRadius: 7,
                padding: 2,
                gap: 2,
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setGalleryTab('presets')}
                style={{
                  height: 26,
                  padding: '0 10px',
                  borderRadius: 5,
                  border: 'none',
                  background: galleryTab === 'presets' ? '#2563eb' : 'transparent',
                  color: galleryTab === 'presets' ? '#ffffff' : '#94a3b8',
                  fontSize: 11.5,
                  fontWeight: galleryTab === 'presets' ? 700 : 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Layers size={12.5} />
                <span>整套预设 ({presets.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setGalleryTab('styles')}
                style={{
                  height: 26,
                  padding: '0 10px',
                  borderRadius: 5,
                  border: 'none',
                  background: galleryTab === 'styles' ? '#2563eb' : 'transparent',
                  color: galleryTab === 'styles' ? '#ffffff' : '#94a3b8',
                  fontSize: 11.5,
                  fontWeight: galleryTab === 'styles' ? 700 : 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Palette size={12.5} />
                <span>文字样式 ({textStyles.length + BUILTIN_TEXT_STYLES.length})</span>
              </button>
            </div>

            {styleToast && (
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: '#34d399',
                  background: 'rgba(16, 185, 129, 0.14)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  padding: '2px 8px',
                  borderRadius: 999,
                  whiteSpace: 'nowrap',
                }}
              >
                ✔ {styleToast}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, marginLeft: 'auto' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={handleImportFile}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{
                height: 27,
                padding: '0 8px',
                borderRadius: 6,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: '#cbd5e1',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="导入 .json 预设或文字样式备份"
            >
              <Upload size={12} />
              <span>导入</span>
            </button>

            <button
              type="button"
              onClick={handleExportAllPresets}
              style={{
                height: 27,
                padding: '0 8px',
                borderRadius: 6,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: '#cbd5e1',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="导出全部自定义模板为 .json 文件"
            >
              <Download size={12} />
              <span>导出</span>
            </button>

            <button
              type="button"
              onClick={galleryTab === 'presets' ? handleSaveCurrentCanvasAsPreset : handleSaveCurrentTextStyle}
              style={{
                height: 27,
                padding: '0 9px',
                borderRadius: 6,
                background: 'rgba(139, 92, 246, 0.22)',
                border: '1px solid rgba(167, 139, 250, 0.45)',
                color: '#e9d5ff',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Plus size={12.5} />
              <span>{galleryTab === 'presets' ? '另存当前画布' : '存当前样式'}</span>
            </button>

            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="搜名称/纯色/毛玻璃/号码…"
              style={{
                width: 158,
                height: 27,
                fontSize: 11,
                padding: '0 8px',
                background: '#0b0e1e',
                border: '1px solid #2b3358',
                borderRadius: 6,
                color: '#fff',
                outline: 'none',
              }}
            />

            <button
              type="button"
              onClick={handleClose}
              className="ghost"
              style={{ padding: 5, color: '#94a3b8', cursor: 'pointer' }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* ══════════ 2. 主体双栏区：左侧二级树形目录 + 右侧筛选/时间线/卡片网格 ══════════ */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            overflow: 'hidden',
          }}
        >
          {/* ─── 左侧二级层级导航树 ─── */}
          <aside
            style={{
              width: 214,
              flexShrink: 0,
              background: '#0c1022',
              borderRight: '1px solid #1e2544',
              overflowY: 'auto',
              padding: '10px 8px',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              boxSizing: 'border-box',
            }}
          >
            {galleryTab === 'presets' ? (
              <>
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  style={treeItemStyle(categoryFilter === 'all')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Layers size={13} color="#38bdf8" style={{ flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      全部预设
                    </span>
                  </span>
                  <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>{presets.length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCategoryFilter('favorites')}
                  style={treeItemStyle(categoryFilter === 'favorites')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Heart
                      size={13}
                      color="#f43f5e"
                      fill={favoritePresets.length > 0 ? '#f43f5e' : 'none'}
                      style={{ flexShrink: 0 }}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      常用收藏
                    </span>
                  </span>
                  <span
                    style={{
                      fontSize: 10.5,
                      color: favoritePresets.length > 0 ? '#fda4af' : '#64748b',
                      flexShrink: 0,
                    }}
                  >
                    {favoritePresets.length}
                  </span>
                </button>

                <div style={{ height: 1, background: '#1a2040', margin: '6px 4px' }} />

                {/* 一级目录：官方预设库（含 6 大风格二级子节点） */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    onClick={() => setTreeOpen((prev) => ({ ...prev, system: !prev.system }))}
                    style={{
                      width: 20,
                      height: 26,
                      border: 'none',
                      background: 'transparent',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      flexShrink: 0,
                    }}
                    title={treeOpen.system ? '收起官方风格分类' : '展开官方风格分类'}
                  >
                    {treeOpen.system ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('system')}
                    style={{ ...treeItemStyle(categoryFilter === 'system'), flex: 1, paddingLeft: 6 }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                      <Sparkles size={12.5} color="#fbbf24" style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        官方预设库
                      </span>
                    </span>
                    <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>
                      {systemPresets.length}
                    </span>
                  </button>
                </div>

                {treeOpen.system && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 1 }}>
                    {BUILTIN_STYLE_GROUPS.map((grp) => {
                      const key = `style:${grp.id}`;
                      const active = categoryFilter === key;
                      const cnt = systemCountsByGroup[grp.id] || 0;
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() => setCategoryFilter(key)}
                          style={treeItemStyle(active, 16)}
                          title={grp.description}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <span style={{ fontSize: 11.5, flexShrink: 0 }}>{grp.icon}</span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {grp.label}
                            </span>
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              color: active ? '#7dd3fc' : '#64748b',
                              flexShrink: 0,
                            }}
                          >
                            {cnt}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div style={{ height: 1, background: '#1a2040', margin: '6px 4px' }} />

                {/* 一级目录：我的自定义（按人员/项目二级分类） */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    onClick={() => setTreeOpen((prev) => ({ ...prev, custom: !prev.custom }))}
                    style={{
                      width: 20,
                      height: 26,
                      border: 'none',
                      background: 'transparent',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      flexShrink: 0,
                    }}
                    title={treeOpen.custom ? '收起我的分组' : '展开我的分组'}
                  >
                    {treeOpen.custom ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('custom')}
                    style={{ ...treeItemStyle(categoryFilter === 'custom'), flex: 1, paddingLeft: 6 }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                      <FolderOpen size={12.5} color="#c084fc" style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        我的自定义
                      </span>
                    </span>
                    <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>
                      {customPresets.length}
                    </span>
                  </button>
                </div>

                {treeOpen.custom && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 1 }}>
                    {userCategories.map((cat) => {
                      const active = categoryFilter === cat;
                      const cnt = customPresets.filter((p) => getPresetCategory(p) === cat).length;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          style={treeItemStyle(active, 16)}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                            <Tag size={10.5} color="#c084fc" style={{ flexShrink: 0 }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {cat}
                            </span>
                          </span>
                          <span style={{ fontSize: 10, color: active ? '#e9d5ff' : '#64748b', flexShrink: 0 }}>
                            {cnt}
                          </span>
                        </button>
                      );
                    })}
                    {uncategorizedCustomCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('未分类')}
                        style={treeItemStyle(categoryFilter === '未分类', 16)}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                          <Tag size={10.5} color="#64748b" style={{ flexShrink: 0 }} />
                          <span>未分类</span>
                        </span>
                        <span style={{ fontSize: 10, color: '#64748b', flexShrink: 0 }}>
                          {uncategorizedCustomCount}
                        </span>
                      </button>
                    )}
                    {customPresets.length === 0 && (
                      <div style={{ padding: '4px 10px 4px 26px', fontSize: 10.5, color: '#475569' }}>
                        暂无自定义预设
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* 文字样式页签的左侧树 */
              <>
                <button
                  type="button"
                  onClick={() => setStyleGroupFilter('all')}
                  style={treeItemStyle(styleGroupFilter === 'all')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Palette size={13} color="#38bdf8" style={{ flexShrink: 0 }} />
                    <span>全部文字样式</span>
                  </span>
                  <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>
                    {combinedTextStyles.length}
                  </span>
                </button>

                <div style={{ height: 1, background: '#1a2040', margin: '6px 4px' }} />

                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    onClick={() => setTreeOpen((prev) => ({ ...prev, styleGroups: !prev.styleGroups }))}
                    style={{
                      width: 20,
                      height: 26,
                      border: 'none',
                      background: 'transparent',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      flexShrink: 0,
                    }}
                  >
                    {treeOpen.styleGroups ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', paddingLeft: 4 }}>
                    官方风格系列
                  </span>
                </div>

                {treeOpen.styleGroups && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 1 }}>
                    {BUILTIN_STYLE_GROUPS.map((grp) => {
                      const key = `style:${grp.id}`;
                      const active = styleGroupFilter === key;
                      const cnt = styleCountsByGroup[grp.id] || 0;
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() => setStyleGroupFilter(key)}
                          style={treeItemStyle(active, 16)}
                          title={grp.description}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <span style={{ fontSize: 11.5, flexShrink: 0 }}>{grp.icon}</span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {grp.label}
                            </span>
                          </span>
                          <span style={{ fontSize: 10, color: active ? '#7dd3fc' : '#64748b', flexShrink: 0 }}>
                            {cnt}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div style={{ height: 1, background: '#1a2040', margin: '6px 4px' }} />

                <button
                  type="button"
                  onClick={() => setStyleGroupFilter('custom')}
                  style={treeItemStyle(styleGroupFilter === 'custom')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <FolderOpen size={12.5} color="#c084fc" style={{ flexShrink: 0 }} />
                    <span>我的自定义样式</span>
                  </span>
                  <span style={{ fontSize: 10.5, color: '#64748b', flexShrink: 0 }}>{textStyles.length}</span>
                </button>
              </>
            )}
          </aside>

          {/* ─── 右侧主工作区（当前目录信息 + 辅助筛选 + 统一时间线 + 卡片网格） ─── */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* 子工具栏：当前层级标题 + 布局/排序 + 示例切换 + 列数 */}
            <div
              style={{
                minHeight: 42,
                background: '#12162b',
                borderBottom: '1px solid #1f2544',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '6px 16px',
                flexShrink: 0,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#f1f5f9', whiteSpace: 'nowrap' }}>
                  {activeCategoryMeta.title}
                </span>
                {activeCategoryMeta.desc && (
                  <span
                    style={{
                      fontSize: 11,
                      color: '#64748b',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: 340,
                    }}
                    title={activeCategoryMeta.desc}
                  >
                    {activeCategoryMeta.desc}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {galleryTab === 'presets' && (
                  <>
                    <select
                      value={layoutFilter}
                      onChange={(e) => setLayoutFilter(e.target.value)}
                      style={{
                        height: 24,
                        fontSize: 11,
                        padding: '0 6px',
                        borderRadius: 5,
                        border: '1px solid #262e52',
                        background: '#0b0e1e',
                        color: '#cbd5e1',
                        cursor: 'pointer',
                      }}
                      title="按适用布局筛选"
                    >
                      <option value="all">全部布局</option>
                      {Object.entries(PRESET_LAYOUT_TAGS)
                        .filter(([k]) => k !== 'all')
                        .map(([key, meta]) => (
                          <option key={key} value={key}>
                            {meta.label} ({presets.filter((p) => getPresetLayoutTag(p) === key).length})
                          </option>
                        ))}
                    </select>

                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as any)}
                      style={{
                        height: 24,
                        fontSize: 11,
                        padding: '0 6px',
                        borderRadius: 5,
                        border: '1px solid #262e52',
                        background: '#0b0e1e',
                        color: '#94a3b8',
                        cursor: 'pointer',
                      }}
                      title="排序方式"
                    >
                      <option value="updated">推荐排序</option>
                      <option value="category">按分组</option>
                      <option value="layout">按布局</option>
                      <option value="name">按名称</option>
                    </select>
                  </>
                )}

                <div
                  style={{
                    display: 'inline-flex',
                    background: '#0b0e1e',
                    border: '1px solid #252c4e',
                    borderRadius: 6,
                    padding: 2,
                    gap: 2,
                  }}
                  title="切换预览卡片中标题文字的示例来源"
                >
                  <button
                    type="button"
                    onClick={() => setSampleMode('example23')}
                    style={{
                      height: 20,
                      padding: '0 7px',
                      borderRadius: 4,
                      border: 'none',
                      background: sampleMode === 'example23' ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                      color: sampleMode === 'example23' ? '#7dd3fc' : '#94a3b8',
                      fontSize: 10.5,
                      fontWeight: sampleMode === 'example23' ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    2~3行示例
                  </button>
                  <button
                    type="button"
                    disabled={!currentRowTitle}
                    onClick={() => setSampleMode('currentRow')}
                    style={{
                      height: 20,
                      padding: '0 7px',
                      borderRadius: 4,
                      border: 'none',
                      background: sampleMode === 'currentRow' ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                      color: !currentRowTitle ? '#475569' : sampleMode === 'currentRow' ? '#7dd3fc' : '#94a3b8',
                      fontSize: 10.5,
                      fontWeight: sampleMode === 'currentRow' ? 700 : 500,
                      cursor: currentRowTitle ? 'pointer' : 'not-allowed',
                    }}
                    title={currentRowTitle ? `使用当前任务标题：${currentRowTitle}` : '当前任务暂无标题文案'}
                  >
                    当前任务标题
                  </button>
                </div>

                {galleryTab === 'presets' && (
                  <div
                    style={{
                      display: 'inline-flex',
                      background: '#0b0e1e',
                      border: '1px solid #252c4e',
                      borderRadius: 6,
                      padding: 2,
                      gap: 2,
                    }}
                  >
                    {([3, 4, 5] as const).map((cols) => (
                      <button
                        key={cols}
                        type="button"
                        onClick={() => setGridCols(cols)}
                        style={{
                          height: 20,
                          padding: '0 6px',
                          borderRadius: 4,
                          border: 'none',
                          background: gridCols === cols ? 'rgba(245, 158, 11, 0.24)' : 'transparent',
                          color: gridCols === cols ? '#fcd34d' : '#94a3b8',
                          fontSize: 10.5,
                          fontWeight: gridCols === cols ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {cols}列
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 统一时间线进度条（仅整套预设页签显示） */}
            {galleryTab === 'presets' && (
              <div
                style={{
                  height: 38,
                  background: '#0c1021',
                  borderBottom: '1px solid #1e2544',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '0 16px',
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <Clock size={13} color={phaseColor} />
                  <span
                    style={{
                      fontSize: 11,
                      fontFamily: 'ui-monospace, Consolas, monospace',
                      fontWeight: 700,
                      color: phaseColor,
                      background: 'rgba(56, 189, 248, 0.1)',
                      border: '1px solid rgba(56, 189, 248, 0.28)',
                      borderRadius: 4,
                      padding: '1px 7px',
                      minWidth: 46,
                      textAlign: 'center',
                    }}
                  >
                    {formatClock(reviewTime)}
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: phaseColor, minWidth: 64 }}>
                    {phaseLabel}
                  </span>
                </div>

                <input
                  type="range"
                  min={0}
                  max={PRESET_TIMELINE_MAX}
                  step={0.2}
                  value={reviewTime}
                  onChange={(e) => setReviewTime(Number(e.target.value))}
                  style={{ flex: 1, minWidth: 120, accentColor: phaseColor, cursor: 'pointer' }}
                  title="左右拖拽统一时间线，所有预设卡片同步预览 0~8s 开头封面与 10s+ 邀约卡片"
                />

                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  {[
                    { label: '0s 开头', val: 0 },
                    { label: '2s 封面', val: 2 },
                    { label: '4s', val: 4 },
                    { label: '10s 邀约', val: 10 },
                    { label: '15s 邀约', val: 15 },
                    { label: '30s 后段', val: 30 },
                  ].map((chip) => {
                    const active = Math.abs(reviewTime - chip.val) < 0.15;
                    const isInviteChip = chip.val >= 10;
                    return (
                      <button
                        key={chip.val}
                        type="button"
                        onClick={() => setReviewTime(chip.val)}
                        style={{
                          height: 22,
                          padding: '0 7px',
                          borderRadius: 4,
                          fontSize: 10.5,
                          fontWeight: active ? 700 : 500,
                          color: active
                            ? isInviteChip
                              ? '#d1fae5'
                              : '#e0f2fe'
                            : '#94a3b8',
                          background: active
                            ? isInviteChip
                              ? 'rgba(16, 185, 129, 0.24)'
                              : 'rgba(56, 189, 248, 0.24)'
                            : 'rgba(255, 255, 255, 0.04)',
                          border: active
                            ? isInviteChip
                              ? '1px solid rgba(52, 211, 153, 0.55)'
                              : '1px solid rgba(56, 189, 248, 0.5)'
                            : '1px solid rgba(255, 255, 255, 0.08)',
                          cursor: 'pointer',
                        }}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 卡片网格主体（独立滚动容器 + 内层 Grid） */}
            {galleryTab === 'presets' ? (
              <div
                ref={gridScrollRef}
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  padding: '14px 16px',
                }}
              >
                {sortedPresets.length === 0 ? (
                  <div
                    style={{
                      padding: '64px 20px',
                      textAlign: 'center',
                      color: '#64748b',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div style={{ fontSize: 13, color: '#94a3b8' }}>
                      {categoryFilter === 'favorites'
                        ? '还没有收藏常用预设，点击任意预设卡片上的爱心图标即可加入常用。'
                        : '当前筛选条件下暂无匹配的预设。'}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryFilter('all');
                        setLayoutFilter('all');
                        setFilterQuery('');
                      }}
                      style={{
                        height: 28,
                        padding: '0 14px',
                        borderRadius: 6,
                        border: '1px solid rgba(56, 189, 248, 0.4)',
                        background: 'rgba(56, 189, 248, 0.14)',
                        color: '#7dd3fc',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      查看全部预设
                    </button>
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                      gap: 12,
                      alignItems: 'start',
                    }}
                  >
                    {sortedPresets.map((preset) => {
                      const lMeta = getPresetLayoutMeta(preset);
                      const sgMeta = getPresetStyleGroupMeta(getPresetStyleGroup(preset));
                      const isCurrentRowPreset =
                        activeRow?.presetId === preset.id ||
                        (!activeRow?.presetId && currentDefaultPresetId === preset.id);
                      const isDefault = currentDefaultPresetId === preset.id;
                      const isCustom = !isBuiltinPreset(preset);
                      const isFav = favoriteSet.has(preset.id);
                      const pCat = getPresetCategory(preset);

                      return (
                        <div
                          key={preset.id}
                          style={{
                            background: isCurrentRowPreset ? '#141d38' : '#13172b',
                            border: isCurrentRowPreset
                              ? '1.5px solid #38bdf8'
                              : isCustom
                              ? '1px solid rgba(168, 85, 247, 0.35)'
                              : '1px solid #232a4c',
                            borderRadius: 11,
                            padding: 9,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 7,
                            boxShadow: isCurrentRowPreset
                              ? '0 0 0 1px rgba(56, 189, 248, 0.25), 0 10px 26px rgba(2, 132, 199, 0.18)'
                              : '0 6px 18px rgba(0, 0, 0, 0.28)',
                            minWidth: 0,
                          }}
                        >
                          {/* 真实 9:16 自适应舞台预览 */}
                          <div
                            style={{
                              width: '100%',
                              padding: 5,
                              boxSizing: 'border-box',
                              background: '#090c18',
                              borderRadius: 9,
                              border: '1px solid #1b2240',
                              flexShrink: 0,
                            }}
                          >
                            <PresetStagePreview
                              layers={preset.layers}
                              reviewTime={reviewTime}
                              maxStageW={maxStageW}
                              sampleMode={sampleMode}
                              currentRowTitle={currentRowTitle}
                              onSeekTime={setReviewTime}
                            />
                          </div>

                          {/* 第 1 行：完整标题 */}
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              color: isCurrentRowPreset ? '#7dd3fc' : '#f1f5f9',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              minWidth: 0,
                            }}
                            title={preset.name}
                          >
                            {preset.name}
                          </div>

                          {/* 第 2 行：风格/分类徽标 + 收藏/克隆/导出/编辑操作 */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, minHeight: 20 }}>
                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4, minWidth: 0 }}>
                              {!isCustom && sgMeta ? (
                                <span
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCategoryFilter(`style:${sgMeta.id}`);
                                  }}
                                  style={{
                                    fontSize: 10,
                                    color: sgMeta.accent,
                                    background: 'rgba(255,255,255,0.05)',
                                    border: '1px solid rgba(255,255,255,0.1)',
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                  }}
                                  title={`筛选「${sgMeta.label}」系列`}
                                >
                                  <span>{sgMeta.icon}</span>
                                  <span>{sgMeta.shortLabel}</span>
                                </span>
                              ) : (
                                <span
                                  onClick={(e) => (isCustom ? handleChangePresetCategory(preset, e) : null)}
                                  style={{
                                    fontSize: 10,
                                    color: isCustom ? '#d8b4fe' : '#94a3b8',
                                    background: isCustom ? 'rgba(168, 85, 247, 0.14)' : 'rgba(255,255,255,0.05)',
                                    border: isCustom
                                      ? '1px solid rgba(168, 85, 247, 0.32)'
                                      : '1px solid rgba(255,255,255,0.08)',
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                    cursor: isCustom ? 'pointer' : 'default',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                  }}
                                >
                                  <Tag size={8.5} />
                                  <span>{pCat}</span>
                                </span>
                              )}

                              {getPresetLayoutTag(preset) !== 'all' && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    color: lMeta.badgeColor,
                                    background: lMeta.badgeBg,
                                    border: `1px solid ${lMeta.badgeBorder}`,
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                  }}
                                >
                                  {lMeta.short}
                                </span>
                              )}
                              {isDefault && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 600,
                                    color: '#fbbf24',
                                    background: 'rgba(251, 191, 36, 0.14)',
                                    border: '1px solid rgba(251, 191, 36, 0.3)',
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                  }}
                                >
                                  默认
                                </span>
                              )}
                              {isCurrentRowPreset && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 600,
                                    color: '#34d399',
                                    background: 'rgba(52, 211, 153, 0.14)',
                                    border: '1px solid rgba(52, 211, 153, 0.3)',
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                  }}
                                >
                                  当前
                                </span>
                              )}
                            </div>

                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
                              <button
                                type="button"
                                onClick={(e) => toggleFavoritePreset(preset.id, e)}
                                className="ghost"
                                style={{
                                  padding: '2px 4px',
                                  color: isFav ? '#f43f5e' : '#64748b',
                                  borderRadius: 4,
                                  cursor: 'pointer',
                                }}
                                title={isFav ? '取消常用收藏' : '加入常用收藏'}
                              >
                                <Heart size={11.5} fill={isFav ? '#f43f5e' : 'none'} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleOpenCloneModal(preset, e)}
                                className="ghost"
                                style={{ padding: '2px 4px', color: '#c084fc', borderRadius: 4, cursor: 'pointer' }}
                                title="克隆为新模板（可快速换号/归类）"
                              >
                                <Copy size={11.5} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleExportSinglePreset(preset, e)}
                                className="ghost"
                                style={{ padding: '2px 4px', color: '#38bdf8', borderRadius: 4, cursor: 'pointer' }}
                                title="导出单套模板 (.json)"
                              >
                                <Download size={11.5} />
                              </button>
                              {isCustom && (
                                <>
                                  <button
                                    type="button"
                                    onClick={(e) => handleOpenEditModal(preset, e)}
                                    className="ghost"
                                    style={{ padding: '2px 4px', color: '#94a3b8', borderRadius: 4, cursor: 'pointer' }}
                                    title="编辑标签、布局与号码"
                                  >
                                    <Settings size={11.5} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => handleRenamePreset(preset, e)}
                                    className="ghost"
                                    style={{ padding: '2px 4px', color: '#94a3b8', borderRadius: 4, cursor: 'pointer' }}
                                    title="重命名"
                                  >
                                    <Edit2 size={11.5} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => handleDeletePreset(preset, e)}
                                    className="ghost"
                                    style={{ padding: '2px 4px', color: '#f87171', borderRadius: 4, cursor: 'pointer' }}
                                    title="删除此预设"
                                  >
                                    <Trash2 size={11.5} />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {/* 底部操作行 */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 'auto' }}>
                            <button
                              type="button"
                              onClick={() => handleApplyToCurrent(preset)}
                              style={{
                                flex: 1,
                                height: 27,
                                borderRadius: 6,
                                background: isCurrentRowPreset ? '#0284c7' : '#2563eb',
                                border: 'none',
                                color: '#ffffff',
                                fontSize: 11,
                                fontWeight: 600,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 4,
                              }}
                              title={`应用到当前任务 #${activeRowIdx + 1}`}
                            >
                              {copiedId === preset.id ? <Check size={12} /> : <CheckCircle2 size={12} />}
                              <span>{copiedId === preset.id ? '已应用' : '应用到当前'}</span>
                            </button>

                            {selectedRowIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleApplyToSelection(preset)}
                                style={{
                                  height: 27,
                                  padding: '0 7px',
                                  borderRadius: 6,
                                  background: 'rgba(56, 189, 248, 0.12)',
                                  border: '1px solid rgba(56, 189, 248, 0.32)',
                                  color: '#7dd3fc',
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                                title={`批量应用到已勾选的 ${selectedRowIds.length} 条任务`}
                              >
                                勾选({selectedRowIds.length})
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleApplyToAll(preset)}
                              style={{
                                height: 27,
                                padding: '0 7px',
                                borderRadius: 6,
                                background: 'rgba(255,255,255,0.04)',
                                border: '1px solid rgba(255,255,255,0.12)',
                                color: '#cbd5e1',
                                fontSize: 10.5,
                                cursor: 'pointer',
                              }}
                              title={`覆盖应用到本批次全部 ${currentTab.rows.length} 条任务`}
                            >
                              全部
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSetDefault(preset)}
                              style={{
                                width: 27,
                                height: 27,
                                padding: 0,
                                borderRadius: 6,
                                background: isDefault ? 'rgba(251, 191, 36, 0.18)' : 'rgba(255,255,255,0.04)',
                                border: isDefault
                                  ? '1px solid rgba(251, 191, 36, 0.45)'
                                  : '1px solid rgba(255,255,255,0.12)',
                                color: isDefault ? '#fbbf24' : '#94a3b8',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                              title="设为本工程默认预设"
                            >
                              <Star size={12} fill={isDefault ? '#fbbf24' : 'none'} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* 文字样式模板网格（按左侧风格系列筛选） */
              <div
                ref={gridScrollRef}
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  padding: '14px 16px',
                }}
              >
                {allTextStyles.length === 0 ? (
                  <div
                    style={{
                      padding: '64px 20px',
                      textAlign: 'center',
                      color: '#64748b',
                      fontSize: 13,
                    }}
                  >
                    当前分类下暂无匹配的文字样式模板。
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                      gap: 12,
                      alignItems: 'start',
                    }}
                  >
                    {allTextStyles.map((tpl) => {
                      const isCustomStyle = !tpl.isBuiltin;
                      const isJustApplied = copiedId === tpl.id;
                      const sgMeta = getPresetStyleGroupMeta(tpl.styleGroup);
                      return (
                        <div
                          key={tpl.id}
                          onClick={() => handleApplyTextStyleTemplate(tpl)}
                          style={{
                            background: '#13172b',
                            border: isJustApplied
                              ? '1.5px solid #34d399'
                              : isCustomStyle
                              ? '1px solid rgba(168, 85, 247, 0.38)'
                              : '1px solid #232a4c',
                            borderRadius: 11,
                            padding: 10,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                            cursor: 'pointer',
                            minWidth: 0,
                            transition: 'border-color 0.14s ease',
                          }}
                        >
                          <StyleTemplateStagePreview
                            template={tpl}
                            sampleText={effectiveStyleSample}
                          />
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div
                                style={{
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: '#f1f5f9',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={tpl.name}
                              >
                                {tpl.name}
                              </div>
                              {sgMeta && (
                                <div style={{ fontSize: 10, color: sgMeta.accent, marginTop: 2 }}>
                                  {sgMeta.icon} {sgMeta.label}
                                </div>
                              )}
                            </div>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                              {isCustomStyle && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (confirm(`确认删除自定义文字样式「${tpl.name}」？`)) {
                                      deleteTextStyle(tpl.id);
                                    }
                                  }}
                                  className="ghost"
                                  style={{ padding: '3px 5px', color: '#f87171', borderRadius: 4 }}
                                  title="删除自定义样式"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleApplyTextStyleTemplate(tpl);
                                }}
                                style={{
                                  height: 25,
                                  padding: '0 10px',
                                  borderRadius: 5,
                                  border: 'none',
                                  background: isJustApplied ? '#059669' : '#2563eb',
                                  color: '#fff',
                                  fontSize: 11,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                {isJustApplied ? '✔ 已套用' : '套用外观'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ══════════ 底部状态栏 ══════════ */}
        <div
          style={{
            height: 40,
            background: '#13172b',
            borderTop: '1px solid #212748',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 18px',
            fontSize: 11.5,
            color: '#94a3b8',
            flexShrink: 0,
          }}
        >
          <span>
            {galleryTab === 'presets'
              ? '💡 拖动上方时间线可同步查看所有预设在 0~8s 的开头封面与 10s+ 的邀约卡片；也可直接点击卡片底部的迷你进度条跳转。'
              : '💡 点击任意文字样式卡片即可一键替换当前文字图层外观（渐变、磨砂、羽化、边框等），所有卡片均以 2~3 行真实自动适配高度渲染。'}
          </span>
          <button
            type="button"
            onClick={handleClose}
            style={{
              height: 26,
              padding: '0 14px',
              borderRadius: 6,
              background: '#2a3358',
              border: 'none',
              color: '#f8fafc',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            关闭
          </button>
        </div>
      </div>

      {/* 快速克隆模板并同步团队号码 / 修改预设属性弹窗 */}
      {cloneModalState && cloneModalState.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100005,
            background: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onClick={() => setCloneModalState(null)}
        >
          <div
            style={{
              width: 520,
              background: '#131524',
              border: '1px solid #2d334d',
              borderRadius: 10,
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.85)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              color: '#e2e8f0',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '12px 18px',
                background: '#181b2e',
                borderBottom: '1px solid #242940',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 6,
                    background:
                      cloneModalState.mode === 'clone'
                        ? 'linear-gradient(135deg, #a855f7, #38bdf8)'
                        : '#38bdf8',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#fff',
                  }}
                >
                  {cloneModalState.mode === 'clone' ? <Copy size={14} /> : <Settings size={14} />}
                </div>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc' }}>
                    {cloneModalState.mode === 'clone' ? '快速克隆模板并同步团队' : '设置与修改预设属性'}
                  </div>
                  <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
                    {cloneModalState.mode === 'clone'
                      ? `基于「${cloneModalState.preset.name}」一键生成专属预设`
                      : `修改「${cloneModalState.preset.name}」的标签、布局及号码`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCloneModalState(null)}
                className="ghost"
                style={{ padding: 4, color: '#94a3b8' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1', marginBottom: 4, display: 'block' }}>
                  预设名称：
                </label>
                <input
                  type="text"
                  value={cloneModalState.name}
                  onChange={(e) => setCloneModalState({ ...cloneModalState, name: e.target.value })}
                  placeholder="例如: 文文五宫格+44"
                  style={{
                    width: '100%',
                    height: 30,
                    padding: '0 10px',
                    fontSize: 12,
                    background: '#0a0b14',
                    border: '1px solid #2d334d',
                    borderRadius: 5,
                    color: '#fff',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1' }}>
                    所属人员 / 团队标签：
                  </label>
                  <span style={{ fontSize: 10, color: '#94a3b8' }}>可点下方快捷标签或手动输入</span>
                </div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                  {[
                    '小夏',
                    '文文',
                    '李阳',
                    '齐心',
                    '郝娜',
                    ...userCategories.filter((cat) => !['小夏', '文文', '李阳', '齐心', '郝娜'].includes(cat)),
                  ].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        const newName =
                          cloneModalState.mode === 'clone'
                            ? cloneModalState.name.replace(/^小夏|文文|李阳|齐心|郝娜/, cat)
                            : cloneModalState.name;
                        setCloneModalState({
                          ...cloneModalState,
                          category: cat,
                          name: newName,
                        });
                      }}
                      style={{
                        padding: '2px 8px',
                        fontSize: 10.5,
                        borderRadius: 4,
                        border: cloneModalState.category === cat ? '1px solid #c084fc' : '1px solid #242940',
                        background:
                          cloneModalState.category === cat
                            ? 'rgba(168, 85, 247, 0.25)'
                            : 'rgba(255, 255, 255, 0.03)',
                        color: cloneModalState.category === cat ? '#f3e8ff' : '#94a3b8',
                        cursor: 'pointer',
                      }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={cloneModalState.category}
                  onChange={(e) => setCloneModalState({ ...cloneModalState, category: e.target.value })}
                  placeholder="例如: 文文 / 新人A"
                  style={{
                    width: '100%',
                    height: 28,
                    padding: '0 10px',
                    fontSize: 11.5,
                    background: '#0a0b14',
                    border: '1px solid #2d334d',
                    borderRadius: 5,
                    color: '#c084fc',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1', marginBottom: 4, display: 'block' }}>
                  适用布局标签：
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                  {Object.entries(PRESET_LAYOUT_TAGS).map(([k, meta]) => {
                    const isSel = cloneModalState.layoutTag === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setCloneModalState({ ...cloneModalState, layoutTag: k })}
                        style={{
                          padding: '5px 8px',
                          fontSize: 11,
                          fontWeight: isSel ? 700 : 500,
                          borderRadius: 5,
                          border: isSel ? `1px solid ${meta.badgeColor}` : '1px solid #242940',
                          background: isSel ? meta.badgeBg : 'rgba(255, 255, 255, 0.02)',
                          color: isSel ? meta.badgeColor : '#94a3b8',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          justifyContent: 'center',
                        }}
                      >
                        <span>{meta.icon}</span>
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {cloneModalState.hasWa && (
                <div style={{ background: '#0d0f1b', border: '1px solid #21253b', borderRadius: 6, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: '#34d399', display: 'flex', alignItems: 'center', gap: 4, marginBottom: 6 }}>
                    <Phone size={12} />
                    <span>联系号码同步（一行一个，支持多个号码）：</span>
                  </div>
                  <textarea
                    rows={2}
                    value={cloneModalState.phones}
                    onChange={(e) => setCloneModalState({ ...cloneModalState, phones: e.target.value })}
                    placeholder="+00 0000 000 000"
                    style={{
                      width: '100%',
                      padding: '6px 8px',
                      fontSize: 11,
                      fontFamily: 'ui-monospace, Consolas, monospace',
                      background: '#07080e',
                      border: '1px solid #2d334d',
                      borderRadius: 4,
                      color: '#fff',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />
                </div>
              )}
            </div>

            <div
              style={{
                padding: '10px 18px',
                background: '#16192a',
                borderTop: '1px solid #242940',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: 8,
              }}
            >
              <button
                type="button"
                onClick={() => setCloneModalState(null)}
                className="ghost"
                style={{ padding: '6px 14px', fontSize: 11.5, color: '#94a3b8' }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveCloneOrEdit}
                style={{
                  padding: '6px 16px',
                  fontSize: 11.5,
                  fontWeight: 700,
                  borderRadius: 5,
                  border: 'none',
                  background:
                    cloneModalState.mode === 'clone'
                      ? 'linear-gradient(135deg, #a855f7, #38bdf8)'
                      : '#38bdf8',
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Check size={13} />
                <span>{cloneModalState.mode === 'clone' ? '立即生成新预设' : '保存修改'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
