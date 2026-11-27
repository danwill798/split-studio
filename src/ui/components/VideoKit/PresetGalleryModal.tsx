import React, { useState, useMemo, useRef } from 'react';
import { getRowLayers } from '../../../shared/row-layers.js';
import { useStore } from '../../store/index.js';
import { Preset, TextCardLayer, WaCardLayer, Layer } from '../../../shared/types.js';
import { isBuiltinPreset } from '../../../shared/defaults.js';
import { resolveLayerY } from '../../../shared/layout.js';
import {
  getPresetCategory,
  buildTemplateFile,
  getPresetLayoutTag,
  getPresetLayoutMeta,
  PRESET_LAYOUT_TAGS,
  LayoutTagMeta,
  matchesPresetFilter,
  extractPresetTokens,
} from '../../../shared/templates.js';
import { compileRichTextToHtml } from '../../../remotion/components/TextCard.js';
import { WA_PILL_THEMES, splitSandwichText } from '../../../shared/wa-card.js';
import { savePreset, deletePreset } from '../../api/index.js';
import { nanoid } from 'nanoid';
import {
  X,
  Sparkles,
  Check,
  Star,
  Copy,
  Sliders,
  Layers,
  CheckCircle2,
  Trash2,
  Edit2,
  Plus,
  Download,
  Upload,
  Tag,
  Settings,
  Phone,
  LayoutGrid,
} from 'lucide-react';

interface PresetGalleryModalProps {
  onClose?: () => void;
}


/**
 * 提取预设内的 WhatsApp 号码与文案信息
 */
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

/**
 * 将新的号码和文案同步回预设的图层列表
 */
function applyPhoneInfoToLayers(layers: Layer[], phones: string, defaultText: string): Layer[] {
  return layers.map((layer) => {
    if (layer.type === 'waCard') {
      return {
        ...layer,
        phones: phones,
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
    updateRow,
    batchApplyToSelected,
    updateProjectDefaults,
    selectedRowIds,
    showPrompt,
    importTemplates,
    textStyles,
  } = useStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [layoutFilter, setLayoutFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'category' | 'layout' | 'name'>('updated');

  // 快速克隆与团队换号 / 编辑弹窗状态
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
  const [previewModes, setPreviewModes] = useState<Record<string, 'title' | 'invite'>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const FEATURED_IDS = [
    'orange-default',
    'royal-blue-qa',
    'white-navy-amber-glow',
    'obsidian-gold-vip',
    'navy-gold-text-first',
    'sandwich-navy-banner',
  ];
  const featuredPresets = useMemo(
    () => presets.filter((p) => FEATURED_IDS.includes(p.id)),
    [presets]
  );

  const contactPresets = useMemo(
    () =>
      presets.filter((p) =>
        p.layers.some(
          (l) =>
            l.type === 'media' ||
            l.type === 'waCard'
        )
      ),
    [presets]
  );
  const customPresets = useMemo(() => presets.filter((p) => !isBuiltinPreset(p)), [presets]);
  const systemPresets = useMemo(() => presets.filter((p) => isBuiltinPreset(p)), [presets]);

  // 动态提取全部用户自定义分类（例如：文文、李阳、小夏、齐心、郝娜等）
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

  const handleClose = () => {
    closeDialog('presetGallery');
    if (onClose) onClose();
  };

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow = currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];
  const activeRowIdx = currentTab?.rows.findIndex((r) => r.id === activeRow?.id) ?? 0;
  const currentDefaultPresetId = project.defaults.presetId;

  const filteredPresets = presets.filter((p) => {
    const isContact = p.layers.some(
      (l) =>
        l.type === 'waCard'
    );
    const isCustom = !isBuiltinPreset(p);
    const isFeatured = FEATURED_IDS.includes(p.id);
    const pCat = getPresetCategory(p);

    if (categoryFilter === 'featured' && !isFeatured) return false;
    if (categoryFilter === 'contact' && !isContact) return false;
    if (categoryFilter === 'custom' && !isCustom) return false;
    if (categoryFilter === 'system' && isCustom) return false;
    if (categoryFilter.startsWith('preset:')) {
      if (p.id !== categoryFilter.slice('preset:'.length)) return false;
    } else if (
      categoryFilter !== 'all' &&
      categoryFilter !== 'featured' &&
      categoryFilter !== 'contact' &&
      categoryFilter !== 'custom' &&
      categoryFilter !== 'system'
    ) {
      if (!isCustom || pCat !== categoryFilter) return false;
    }

    if (layoutFilter !== 'all') {
      const pLayout = getPresetLayoutTag(p);
      if (pLayout !== layoutFilter) return false;
    }

    const tokens = extractPresetTokens(filterQuery);

    // 1. 空格多词项综合模糊与属性匹配（名称、作者标签、适用布局、图层电话与文案等全部支持）
    if (filterQuery && !matchesPresetFilter(p, filterQuery)) {
      return false;
    }

    return true;
  });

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
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
    }
    return list;
  }, [filteredPresets, sortBy]);

  if (!dialogs.presetGallery) return null;

  // 打开快速克隆并同步团队号码弹窗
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
      layoutTag: layoutTag,
      phones: info.phones,
      defaultText: info.defaultText,
      hasWa: info.hasWa,
    });
  };

  // 打开编辑现有预设属性弹窗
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
      layoutTag: layoutTag,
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
        // mode === 'edit'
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

    // 导出全部自定义模板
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

  // 导出单套模板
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

  // 导入本地模板文件
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const r = await importTemplates(json);
      await reloadPresets();
      alert(`🎉 成功导入 ${r.presets} 套模板！${r.skipped ? `（跳过 ${r.skipped} 个无效项）` : ''}`);
    } catch (err: any) {
      alert(`导入模板失败: ${err?.message || '文件格式不正确'}`);
    }
  };

  // 修改模板分类
  const handleChangePresetCategory = async (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBuiltinPreset(preset)) {
      alert('官方系统模板受保护，不可修改分类！');
      return;
    }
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

  // 将当前画布正在编辑的覆层另存为新模板
  const handleSaveCurrentCanvasAsPreset = async () => {
    const activePresetId = activeRow?.presetId || currentDefaultPresetId || presets[0]?.id;
    const basePreset = presets.find((p) => p.id === activePresetId) || presets[0];
    const currentLayers =
      getRowLayers(activeRow, basePreset?.layers);

    const name = await showPrompt({
      title: '将当前画布另存为新模板 (1/2 命名)',
      message: '保存当前画布上的所有图层、蒙版、WhatsApp卡片与样式，加入「✨ 个人自定义」模板库。',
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

  // 将任意模板另存为一个新的个人自定义模板
  const handleDuplicatePreset = async (preset: Preset, e: React.MouseEvent) => {
    e.stopPropagation();
    const newName = await showPrompt({
      title: '另存为新自定义模板',
      message: `基于「${preset.name}」复制并创建一个属于您的自定义模板：`,
      defaultValue: `${preset.name} (副本)`,
      placeholder: '请输入新模板名称...',
      confirmText: '另存为新模板',
    });
    if (!newName || !newName.trim()) return;
    try {
      const newId = `preset-${nanoid(6)}`;
      const cat = getPresetCategory(preset);
      await saveCurrentPreset({
        id: newId,
        name: newName.trim(),
        category: cat !== '官方精选' ? cat : '未分类',
        layers: structuredClone(preset.layers),
        updatedAt: new Date().toISOString(),
      });
      setCategoryFilter('custom');
    } catch (err: any) {
      alert(`另存为失败: ${err?.message || '未知错误'}`);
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
    if (isBuiltinPreset(preset)) {
      alert('官方系统预设受保护，不可删除！');
      return;
    }
    if (!confirm(`确认永久删除个人自定义预设「${preset.name}」？此操作无法撤销。`)) return;
    try {
      await deletePreset(preset.id);
      await reloadPresets();
    } catch (err: any) {
      alert(`删除预设失败: ${err?.message || '未知错误'}`);
    }
  };

  // 应用到当前任务
  const handleApplyToCurrent = (preset: Preset) => {
    if (!activeRow) return;
    updateRow(activeRow.id, {
      presetId: preset.id,
      customLayers: undefined, // 恢复跟随此预设
    });
    setCopiedId(preset.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  // 应用到勾选任务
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

  // 应用到全部任务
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

  // 设为默认
  const handleSetDefault = (preset: Preset) => {
    updateProjectDefaults({ presetId: preset.id });
    alert(`已将「${preset.name}」设为当前工程的默认预设！`);
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(5, 5, 16, 0.82)',
        backdropFilter: 'blur(6px)',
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
          width: 1260,
          maxWidth: '96vw',
          maxHeight: '92vh',
          background: '#121226',
          border: '1px solid #2d2d50',
          borderRadius: 14,
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#e2e8f0',
        }}
      >
        {/* 顶部标题栏 */}
        <div
          style={{
            minHeight: 56,
            background: '#181834',
            borderBottom: '1px solid #272748',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 20px',
            flexShrink: 0,
            gap: 12,
            overflowX: 'auto',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, whiteSpace: 'nowrap' }}>
            <Sparkles size={18} color="#fbbf24" style={{ flexShrink: 0 }} />
            <span style={{ fontSize: 15, fontWeight: 800, color: '#f8fafc', whiteSpace: 'nowrap' }}>
              🎨 覆层样式预设库 (VideoKit 视觉画廊)
            </span>
            <span style={{ fontSize: 11, color: '#94a3b8', background: '#25254a', padding: '2px 8px', borderRadius: 10, whiteSpace: 'nowrap', flexShrink: 0 }}>
              共 {presets.length} 套
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {/* 隐藏的文件导入 input */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={handleImportFile}
            />

            {/* 导入模板按钮 */}
            <button
              onClick={() => fileInputRef.current?.click()}
              style={{
                height: 28,
                padding: '0 9px',
                borderRadius: 5,
                background: '#1e293b',
                border: '1px solid #38bdf8',
                color: '#38bdf8',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                whiteSpace: 'nowrap',
              }}
              title="从本地导入 .json 模板文件（支持单套模板或批量打包备份）"
            >
              <Upload size={12} />
              <span>导入</span>
            </button>

            {/* 导出全部模板按钮 */}
            <button
              onClick={handleExportAllPresets}
              style={{
                height: 28,
                padding: '0 9px',
                borderRadius: 5,
                background: '#1e293b',
                border: '1px solid #6366f1',
                color: '#818cf8',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                whiteSpace: 'nowrap',
              }}
              title="将全部自定义模板导出备份为 .json 文件"
            >
              <Download size={12} />
              <span>导出全部</span>
            </button>

            <button
              onClick={handleSaveCurrentCanvasAsPreset}
              style={{
                height: 28,
                padding: '0 10px',
                borderRadius: 5,
                background: 'linear-gradient(135deg, #a855f7, #6366f1)',
                border: '1px solid rgba(216, 180, 254, 0.45)',
                color: '#ffffff',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                boxShadow: '0 2px 8px rgba(168, 85, 247, 0.25)',
                whiteSpace: 'nowrap',
              }}
              title="将当前正在编辑的画面图层与样式另存为一个新的个人自定义模板"
            >
              <Plus size={13} />
              <span>另存当前画布</span>
            </button>

            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="🔍 空格多词筛选..."
              style={{
                width: 140,
                height: 28,
                fontSize: 11.5,
                padding: '0 8px',
                background: '#0e0e20',
                border: '1px solid #36365e',
                borderRadius: 5,
                color: '#fff',
                outline: 'none',
              }}
            />

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              style={{
                height: 28,
                fontSize: 11,
                padding: '0 6px',
                background: '#0e0e20',
                border: '1px solid #36365e',
                borderRadius: 5,
                color: '#cbd5e1',
                outline: 'none',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              title="模板排序方式"
            >
              <option value="updated">⏱️ 最新修改</option>
              <option value="category">🏷️ 团队人员</option>
              <option value="layout">📐 适用布局</option>
              <option value="name">🔤 名称字母</option>
            </select>

            <button onClick={handleClose} className="ghost" style={{ padding: 4, color: '#94a3b8', cursor: 'pointer' }}>
              <X size={18} />
            </button>
          </div>
        </div>

        {/* 分类切换 Tab 栏：全部 / 全部自定义 / 自定义下拉选单 / 官方精选 / 爆款 / 引流 */}
        <div
          style={{
            height: 44,
            background: '#14142b',
            borderBottom: '1px solid #232345',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '0 20px',
            flexShrink: 0,
            overflowX: 'auto',
          }}
        >
          <button
            onClick={() => setCategoryFilter('all')}
            style={{
              padding: '4px 12px',
              fontSize: 12,
              fontWeight: 600,
              borderRadius: 6,
              border: 'none',
              background: categoryFilter === 'all' ? '#2563eb' : 'transparent',
              color: categoryFilter === 'all' ? '#fff' : '#94a3b8',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            全部 ({presets.length})
          </button>
          <button
            onClick={() => setCategoryFilter('custom')}
            style={{
              padding: '4px 12px',
              fontSize: 12,
              fontWeight: 700,
              borderRadius: 6,
              border: categoryFilter === 'custom' ? '1px solid #a855f7' : '1px solid rgba(168, 85, 247, 0.25)',
              background: categoryFilter === 'custom' ? 'rgba(168, 85, 247, 0.22)' : 'transparent',
              color: categoryFilter === 'custom' ? '#d8b4fe' : '#c084fc',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              whiteSpace: 'nowrap',
            }}
          >
            <span>⭐ 全部自定义 ({customPresets.length})</span>
          </button>

          {/* 自定义模板分组与单套直达下拉选单 */}
          {customPresets.length > 0 && (() => {
            const isCustomFilterActive =
              categoryFilter === 'custom' ||
              categoryFilter === '未分类' ||
              userCategories.includes(categoryFilter) ||
              categoryFilter.startsWith('preset:');
            return (
              <select
                value={isCustomFilterActive ? categoryFilter : ''}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v) setCategoryFilter(v);
                }}
                style={{
                  height: 28,
                  maxWidth: 230,
                  fontSize: 12,
                  fontWeight: isCustomFilterActive && categoryFilter !== 'custom' ? 700 : 600,
                  padding: '0 8px',
                  borderRadius: 6,
                  border:
                    isCustomFilterActive && categoryFilter !== 'custom'
                      ? '1px solid #38bdf8'
                      : '1px solid rgba(168, 85, 247, 0.35)',
                  background:
                    isCustomFilterActive && categoryFilter !== 'custom'
                      ? 'rgba(56, 189, 248, 0.16)'
                      : '#0e0e20',
                  color:
                    isCustomFilterActive && categoryFilter !== 'custom'
                      ? '#38bdf8'
                      : '#e2e8f0',
                  outline: 'none',
                  cursor: 'pointer',
                }}
                title="选择自定义模板分组或指定单套自定义模板"
              >
                <option value="">📂 自定义模板筛选 ({customPresets.length}套)…</option>
                <option value="custom">⭐ 全部自定义 ({customPresets.length})</option>
                {(userCategories.length > 0 || uncategorizedCustomCount > 0) && (
                  <optgroup label="🏷️ 按人员 / 分组筛选">
                    {userCategories.map((cat) => {
                      const count = customPresets.filter((p) => getPresetCategory(p) === cat).length;
                      return (
                        <option key={cat} value={cat}>
                          🏷️ {cat} ({count})
                        </option>
                      );
                    })}
                    {uncategorizedCustomCount > 0 && (
                      <option value="未分类">🏷️ 未分类 ({uncategorizedCustomCount})</option>
                    )}
                  </optgroup>
                )}
                <optgroup label="⭐ 单套自定义模板直达">
                  {customPresets.map((p) => (
                    <option key={p.id} value={`preset:${p.id}`}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            );
          })()}

          <button
            onClick={() => setCategoryFilter('system')}
            style={{
              padding: '4px 12px',
              fontSize: 12,
              fontWeight: 600,
              borderRadius: 6,
              border: categoryFilter === 'system' ? '1px solid #38bdf8' : 'none',
              background: categoryFilter === 'system' ? '#334155' : 'transparent',
              color: categoryFilter === 'system' ? '#38bdf8' : '#94a3b8',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            🏛️ 官方精选 ({systemPresets.length})
          </button>

          <div style={{ width: 1, height: 18, background: '#2d2d50', margin: '0 4px', flexShrink: 0 }} />

          <button
            onClick={() => setCategoryFilter('featured')}
            style={{
              padding: '4px 10px',
              fontSize: 11.5,
              fontWeight: 700,
              borderRadius: 6,
              border: categoryFilter === 'featured' ? '1px solid #f59e0b' : 'transparent',
              background: categoryFilter === 'featured' ? 'rgba(245, 158, 11, 0.18)' : 'transparent',
              color: categoryFilter === 'featured' ? '#fbbf24' : '#94a3b8',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            🔥 爆款 ({featuredPresets.length})
          </button>
          <button
            onClick={() => setCategoryFilter('contact')}
            style={{
              padding: '4px 10px',
              fontSize: 11.5,
              fontWeight: 700,
              borderRadius: 6,
              border: categoryFilter === 'contact' ? '1px solid #10b981' : 'transparent',
              background: categoryFilter === 'contact' ? 'rgba(16, 185, 129, 0.18)' : 'transparent',
              color: categoryFilter === 'contact' ? '#34d399' : '#94a3b8',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            💬 引流 ({contactPresets.length})
          </button>
        </div>

        {/* 适用布局快捷筛选行 */}
        <div
          style={{
            height: 36,
            background: '#0e101c',
            borderBottom: '1px solid #1c1d32',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '0 20px',
            flexShrink: 0,
            overflowX: 'auto',
          }}
        >
          <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            <LayoutGrid size={12} color="#38bdf8" />
            <span>适用布局：</span>
          </span>
          <button
            type="button"
            onClick={() => setLayoutFilter('all')}
            style={{
              padding: '2px 9px',
              fontSize: 11,
              fontWeight: layoutFilter === 'all' ? 700 : 500,
              borderRadius: 4,
              border: layoutFilter === 'all' ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.06)',
              background: layoutFilter === 'all' ? 'rgba(56, 189, 248, 0.2)' : 'transparent',
              color: layoutFilter === 'all' ? '#38bdf8' : '#94a3b8',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            全部 ({presets.length})
          </button>
          {Object.entries(PRESET_LAYOUT_TAGS).filter(([k]) => k !== 'all').map(([key, meta]) => {
            const count = presets.filter((p) => getPresetLayoutTag(p) === key).length;
            const isSelected = layoutFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setLayoutFilter(key)}
                style={{
                  padding: '2px 9px',
                  fontSize: 11,
                  fontWeight: isSelected ? 700 : 500,
                  borderRadius: 4,
                  border: isSelected ? `1px solid ${meta.badgeColor}` : `1px solid ${meta.badgeBorder}`,
                  background: isSelected ? meta.badgeBg : 'transparent',
                  color: isSelected ? meta.badgeColor : '#94a3b8',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  whiteSpace: 'nowrap',
                }}
              >
                <span>{meta.icon}</span>
                <span>{meta.label} ({count})</span>
              </button>
            );
          })}
        </div>

        {/* 预设卡片列表网格 (9:16 微缩手机屏幕 + 0-8s与30s交互切换) */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '20px 24px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))',
            gap: 20,
          }}
        >
          {sortedPresets.map((preset, idx) => {
            const lMeta = getPresetLayoutMeta(preset);
            const isCurrentRowPreset = activeRow?.presetId === preset.id || (!activeRow?.presetId && currentDefaultPresetId === preset.id);
            const isDefault = currentDefaultPresetId === preset.id;
            const isCustom = !isBuiltinPreset(preset);
            const isFeatured = FEATURED_IDS.includes(preset.id);
            const pCat = getPresetCategory(preset);
            const titleLayer = preset.layers.find((l) => l.type === 'textCard' && (l.slot === 'title' || l.name.includes('标题'))) as TextCardLayer | undefined;
            const waInvite = preset.layers.find((l) => l.type === 'waCard') as WaCardLayer | undefined;
            const inviteLayer = waInvite as any;
            const mediaLayer = preset.layers.find((l) => l.type === 'media') as any;

            const hasBoth = Boolean(titleLayer && (inviteLayer || mediaLayer));
            const inviteStartSec = inviteLayer?.start ?? mediaLayer?.start ?? 10;
            const currentMode = previewModes[preset.id] ?? (titleLayer ? 'title' : 'invite');

            return (
              <div
                key={preset.id}
                style={{
                  background: '#181832',
                  border: isCurrentRowPreset ? '2px solid #38bdf8' : isCustom ? '1px solid rgba(168, 85, 247, 0.4)' : isFeatured ? '1px solid rgba(56, 189, 248, 0.35)' : '1px solid #28284c',
                  borderRadius: 10,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  boxShadow: isCurrentRowPreset ? '0 0 16px rgba(56, 189, 248, 0.25)' : 'none',
                  transition: 'all 0.15s ease',
                  position: 'relative',
                  ...(idx >= 6
                    ? {
                        contentVisibility: 'auto' as const,
                        containIntrinsicSize: 'auto none auto 380px',
                      }
                    : {}),
                }}
              >
                {/* 顶栏：标题 + 另存为/编辑 (拆为上下两行，彻底解决挤压与重叠) */}
                {/* 第 1 行：预设名称 + 快捷操作栏 */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 26 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                    <span
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        color: isCurrentRowPreset ? '#38bdf8' : '#f1f5f9',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={preset.name}
                    >
                      {preset.name}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <button
                      onClick={(e) => handleOpenCloneModal(preset, e)}
                      className="ghost"
                      style={{
                        padding: '2px 7px',
                        fontSize: 10.5,
                        fontWeight: 600,
                        color: '#d8b4fe',
                        border: '1px solid rgba(168, 85, 247, 0.35)',
                        background: 'rgba(168, 85, 247, 0.12)',
                        borderRadius: 4,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        cursor: 'pointer',
                      }}
                      title="将此模板另存为一个新的个人自定义模板"
                    >
                      <Copy size={11} />
                      <span>克隆</span>
                    </button>
                    <button
                      onClick={(e) => handleExportSinglePreset(preset, e)}
                      className="ghost"
                      style={{
                        padding: '2px 6px',
                        fontSize: 10.5,
                        fontWeight: 600,
                        color: '#38bdf8',
                        border: '1px solid rgba(56, 189, 248, 0.35)',
                        background: 'rgba(56, 189, 248, 0.1)',
                        borderRadius: 4,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        cursor: 'pointer',
                      }}
                      title="导出此套模板为 .json 文件"
                    >
                      <Download size={11} />
                      <span>导出</span>
                    </button>
                    {isCustom && (
                      <>
                        <button
                          onClick={(e) => handleOpenEditModal(preset, e)}
                          className="ghost"
                          style={{ padding: '3px 5px', color: '#a78bfa', borderRadius: 4, cursor: 'pointer' }}
                          title="设置此预设：修改人员/布局归类或号码"
                        >
                          <Settings size={12} />
                        </button>
                        <button
                          onClick={(e) => handleRenamePreset(preset, e)}
                          className="ghost"
                          style={{ padding: '3px 5px', color: '#94a3b8', borderRadius: 4, cursor: 'pointer' }}
                          title="重命名此预设"
                        >
                          <Edit2 size={12} />
                        </button>
                        <button
                          onClick={(e) => handleDeletePreset(preset, e)}
                          className="ghost"
                          style={{ padding: '3px 5px', color: '#f87171', borderRadius: 4, cursor: 'pointer' }}
                          title="删除此预设"
                        >
                          <Trash2 size={12} />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* 第 2 行：人员分类徽标 + 适用布局徽标 + 爆款/默认标签 (自适应换行，间距宽适) */}
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, minHeight: 22 }}>
                  {/* 分类/作者标签 */}
                  <span
                    onClick={(e) => (isCustom ? handleChangePresetCategory(preset, e) : null)}
                    style={{
                      fontSize: 10,
                      color: isCustom ? '#c084fc' : '#38bdf8',
                      background: isCustom ? 'rgba(168, 85, 247, 0.16)' : 'rgba(56, 189, 248, 0.12)',
                      border: isCustom ? '1px solid rgba(168, 85, 247, 0.35)' : '1px solid rgba(56, 189, 248, 0.3)',
                      padding: '2px 7px',
                      borderRadius: 4,
                      whiteSpace: 'nowrap',
                      cursor: isCustom ? 'pointer' : 'default',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                    title={isCustom ? `分类: ${pCat}（点击修改归类）` : `官方预设: ${pCat}`}
                  >
                    <Tag size={9.5} />
                    <span>{pCat}</span>
                  </span>

                  {/* 适用布局标签徽标 */}
                  <span
                    onClick={(e) => (isCustom ? handleOpenEditModal(preset, e) : null)}
                    style={{
                      fontSize: 10,
                      color: lMeta.badgeColor,
                      background: lMeta.badgeBg,
                      border: `1px solid ${lMeta.badgeBorder}`,
                      padding: '2px 7px',
                      borderRadius: 4,
                      whiteSpace: 'nowrap',
                      cursor: isCustom ? 'pointer' : 'default',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                    title={isCustom ? `适用布局: ${lMeta.label}（点击修改设置）` : `适用布局: ${lMeta.label}`}
                  >
                    <span>{lMeta.icon}</span>
                    <span>{lMeta.label}</span>
                  </span>

                  {isFeatured && (
                    <span style={{ fontSize: 10, fontWeight: 600, color: '#38bdf8', background: 'rgba(56, 189, 248, 0.12)', border: '1px solid rgba(56, 189, 248, 0.3)', padding: '2px 6px', borderRadius: 4, whiteSpace: 'nowrap' }}>
                      🔥 爆款
                    </span>
                  )}
                  {isDefault && (
                    <span style={{ fontSize: 10, fontWeight: 600, color: '#fbbf24', background: 'rgba(251, 191, 36, 0.15)', border: '1px solid rgba(251, 191, 36, 0.3)', padding: '2px 6px', borderRadius: 4, whiteSpace: 'nowrap' }}>
                      ✨ 默认
                    </span>
                  )}
                  {isCurrentRowPreset && (
                    <span style={{ fontSize: 10, fontWeight: 600, color: '#34d399', background: 'rgba(52, 211, 153, 0.15)', border: '1px solid rgba(52, 211, 153, 0.3)', padding: '2px 6px', borderRadius: 4, whiteSpace: 'nowrap' }}>
                      当前使用
                    </span>
                  )}
                </div>

                {/* 时序预览切换药丸按钮（避免标题卡和30s邀约卡同时渲染堆叠撞车） */}
                {hasBoth ? (
                  <div style={{ display: 'flex', background: '#0e0e22', borderRadius: 5, padding: 2, border: '1px solid #232345' }}>
                    <button
                      type="button"
                      onClick={() => setPreviewModes((prev) => ({ ...prev, [preset.id]: 'title' }))}
                      style={{
                        flex: 1,
                        padding: '2px 6px',
                        fontSize: 10,
                        fontWeight: currentMode === 'title' ? 700 : 500,
                        borderRadius: 4,
                        background: currentMode === 'title' ? '#2563eb' : 'transparent',
                        color: currentMode === 'title' ? '#ffffff' : '#94a3b8',
                        border: 'none',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      🎬 0~8s 标题卡
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewModes((prev) => ({ ...prev, [preset.id]: 'invite' }))}
                      style={{
                        flex: 1,
                        padding: '2px 6px',
                        fontSize: 10,
                        fontWeight: currentMode === 'invite' ? 700 : 500,
                        borderRadius: 4,
                        background: currentMode === 'invite' ? '#059669' : 'transparent',
                        color: currentMode === 'invite' ? '#ffffff' : '#94a3b8',
                        border: 'none',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      📱 {inviteStartSec}s+ 互动邀约
                    </button>
                  </div>
                ) : (
                  <div style={{ fontSize: 10, color: '#94a3b8', textAlign: 'center', background: '#0e0e22', padding: '2px 6px', borderRadius: 4, border: '1px solid #232345' }}>
                    {titleLayer ? '🎬 开头标题展示 (0~8s)' : `📱 ${inviteStartSec}s+ 互动引流展示`}
                  </div>
                )}

                {/* 真实 9:16 手机微缩屏幕预览 */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    background: '#090918',
                    borderRadius: 8,
                    padding: '8px 0',
                    border: '1px solid #1c1c36',
                  }}
                >
                  <div
                    style={{
                      width: 120,
                      height: 213, // 120 * 16 / 9 = 213.33 (严谨 9:16 竖屏比例)
                      background: '#04040d',
                      borderRadius: 10,
                      overflow: 'hidden',
                      position: 'relative',
                      border: '2px solid #282848',
                      boxShadow: '0 4px 20px rgba(0,0,0,0.8)',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    {/* 上半部模拟分屏 (视频 1) */}
                    <div
                      style={{
                        flex: 1,
                        background: 'linear-gradient(180deg, #161632 0%, #101026 100%)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#555577',
                        fontSize: 9,
                        fontWeight: 600,
                        borderBottom: '1px dashed rgba(56, 189, 248, 0.4)',
                        position: 'relative',
                      }}
                    >
                      <span>🎬 上屏视频</span>
                    </div>

                    {/* 下半部模拟分屏 (视频 2) */}
                    <div
                      style={{
                        flex: 1,
                        background: 'linear-gradient(180deg, #0e0e22 0%, #080816 100%)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#444466',
                        fontSize: 9,
                        fontWeight: 600,
                        position: 'relative',
                      }}
                    >
                      <span>🎥 下屏视频</span>
                    </div>

                    {/* 画面中央分界线指示 */}
                    <div
                      style={{
                        position: 'absolute',
                        top: '50%',
                        left: 0,
                        right: 0,
                        height: 1,
                        background: 'rgba(56, 189, 248, 0.45)',
                        transform: 'translateY(-50%)',
                        pointerEvents: 'none',
                        zIndex: 5,
                      }}
                    />

                    {/* 标题卡片微缩预览 (当前为 title 模式时呈现) */}
                    {currentMode === 'title' && titleLayer && (() => {
                      const isInlineBar =
                        titleLayer.boxEnabled === false &&
                        (titleLayer.textBg?.mode === 'inline' || titleLayer.textBg?.mode === 'inline-joined');
                      const grad = titleLayer.bgGradient;
                      const titleBg = isInlineBar
                        ? 'transparent'
                        : grad && Array.isArray(grad.colors) && grad.colors.length >= 2
                        ? grad.type === 'radial'
                          ? `radial-gradient(circle, ${grad.colors.join(', ')})`
                          : `linear-gradient(${grad.angle ?? 90}deg, ${grad.colors.join(', ')})`
                        : titleLayer.bgColor || '#161887';
                      const inlineBarBg = titleLayer.textBg?.color || titleLayer.bgColor || '#FFFFFF';
                      const titleShadow = isInlineBar
                        ? 'none'
                        : titleLayer.boxShadows?.length
                        ? titleLayer.boxShadows.map((s) => `${Math.round(s.x * 0.15)}px ${Math.round(s.y * 0.15)}px ${Math.max(3, Math.round(s.blur * 0.25))}px ${s.color}`).join(', ')
                        : '0 2px 10px rgba(0,0,0,0.65)';
                      return (
                        <div
                          style={{
                            position: 'absolute',
                            left: `${(titleLayer.x / 1080) * 100}%`,
                            top: `${(resolveLayerY(titleLayer, 960, 960, 1920) / 1920) * 100}%`,
                            width: `${(titleLayer.w / 1080) * 100}%`,
                            background: titleBg,
                            opacity: isInlineBar ? 1 : (titleLayer.bgOpacity ?? 1),
                            borderRadius: isInlineBar ? 0 : `${Math.max(0, Math.round(titleLayer.radius * 0.111))}px`,
                            padding: isInlineBar ? '2px 4px' : '4px 6px',
                            boxSizing: 'border-box',
                            textAlign: titleLayer.font?.align || 'center',
                            color: titleLayer.font?.color || '#FFFFFF',
                            fontSize: 7.5,
                            lineHeight: isInlineBar ? 1.48 : 1.25,
                            fontWeight: titleLayer.font?.weight || 700,
                            fontFamily: titleLayer.font?.family || 'Roboto, sans-serif',
                            boxShadow: titleShadow,
                            border: !isInlineBar && titleLayer.stroke?.width ? `${Math.max(1, Math.round(titleLayer.stroke.width * 0.11))}px solid ${titleLayer.stroke.color}` : 'none',
                            zIndex: 10,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            wordBreak: 'break-word',
                          }}
                        >
                          <div style={{ maxHeight: isInlineBar ? undefined : 44, overflow: isInlineBar ? 'visible' : 'hidden', textOverflow: 'ellipsis' }}>
                            <span
                              style={
                                isInlineBar
                                  ? {
                                      background: inlineBarBg,
                                      padding: '1px 5px',
                                      borderRadius: 3,
                                      WebkitBoxDecorationBreak: 'clone',
                                      boxDecorationBreak: 'clone',
                                    }
                                  : undefined
                              }
                              dangerouslySetInnerHTML={{
                                __html: compileRichTextToHtml(titleLayer.defaultText || '标题文案展示区').replace(/\n/g, '<br/>'),
                              }}
                            />
                          </div>
                        </div>
                      );
                    })()}

                    {/* 互动邀约卡片微缩预览 (当前为 invite 模式时呈现) */}
                    {currentMode === 'invite' && (
                      inviteLayer ? (() => {
                        const variant = waInvite?.variant || 'phones-first';
                        const pillThemeObj = WA_PILL_THEMES.find((t) => t.id === waInvite?.pillTheme);
                        const resolvedPillBg = waInvite?.pillColor || pillThemeObj?.color || '#1d4ed8';
                        const resolvedPillPhoneColor = waInvite?.phoneColor || pillThemeObj?.phoneColor || '#FFFFFF';
                        const phonesList = (waInvite?.phones || '').split('\n').map((s) => s.trim()).filter(Boolean);
                        const firstPhone = phonesList[0] || '+44 7301 902 513';
                        const rawBody = (waInvite?.defaultText || '').trim();
                        const firstBodyLine = rawBody.split('\n')[0] || '💬 WhatsApp 邀约卡';
                        const isFull = waInvite?.sizing === 'fullWidth' || variant === 'sandwich';
                        const cardLeft = isFull ? '0%' : `${(inviteLayer.x / 1080) * 100}%`;
                        const cardWidth = isFull ? '100%' : `${(inviteLayer.w / 1080) * 100}%`;
                        const cardTop = `${(resolveLayerY(inviteLayer, 960, 960, 1920) / 1920) * 100}%`;
                        const cardRadiusPx = isFull ? 0 : Math.max(0, Math.round((waInvite?.cardRadius ?? 18) * 0.111));
                        const miniShadow = waInvite?.cardShadow && waInvite.cardShadow.includes('249, 115, 22')
                          ? '0 0 6px rgba(249, 115, 22, 0.92), 0 1px 10px rgba(234, 88, 12, 0.72)'
                          : '0 2px 10px rgba(0,0,0,0.65)';

                        if (variant === 'dual-pill') {
                          const secondPhone = phonesList[1] || '';
                          const pillId = waInvite?.pillTheme || 'royal-blue';
                          const pillTopBgMap: Record<string, string> = {
                            'minimal-white': 'linear-gradient(180deg, #FFFFFF 0%, #E2E8F0 100%)',
                            'white-royal': 'linear-gradient(180deg, #FFFFFF 0%, #DBEAFE 100%)',
                            'white-emerald': 'linear-gradient(180deg, #FFFFFF 0%, #D1FAE5 100%)',
                            'white-gold': 'linear-gradient(180deg, #FFFFFF 0%, #FEF3C7 100%)',
                          };
                          const pillRimMap: Record<string, string> = {
                            'minimal-white': '#94A3B8',
                            'white-royal': '#3B82F6',
                            'white-emerald': '#10B981',
                            'white-gold': '#F59E0B',
                          };
                          const miniTopBg =
                            !waInvite?.pillColor && pillTopBgMap[pillId]
                              ? pillTopBgMap[pillId]
                              : `linear-gradient(180deg, ${resolvedPillBg} 0%, #091e42 140%)`;
                          const miniBorderColor = !waInvite?.pillColor && pillRimMap[pillId] ? pillRimMap[pillId] : resolvedPillBg;
                          return (
                            <div
                              style={{
                                position: 'absolute',
                                left: cardLeft,
                                top: cardTop,
                                width: cardWidth,
                                zIndex: 10,
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                fontFamily: waInvite?.fontFamily || 'Roboto, sans-serif',
                              }}
                            >
                              <div
                                style={{
                                  position: 'relative',
                                  width: '86%',
                                  background: miniTopBg,
                                  color: resolvedPillPhoneColor,
                                  borderRadius: 9999,
                                  padding: '2.5px 6px',
                                  fontSize: 5.8,
                                  fontWeight: 900,
                                  lineHeight: 1.08,
                                  whiteSpace: 'nowrap',
                                  border: `1px solid ${!waInvite?.pillColor && pillRimMap[pillId] ? pillRimMap[pillId] : 'rgba(255,255,255,0.75)'}`,
                                  boxShadow: '0 2px 6px rgba(0,0,0,0.45), inset 0 1px 2px rgba(255,255,255,0.6)',
                                  marginBottom: rawBody ? -6 : 0,
                                  zIndex: 2,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: 3,
                                  boxSizing: 'border-box',
                                }}
                              >
                                <span
                                  style={{
                                    width: 11,
                                    height: 11,
                                    borderRadius: '50%',
                                    background: '#25D366',
                                    border: '1.2px solid #FFFFFF',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontSize: 6,
                                    color: '#FFFFFF',
                                    flexShrink: 0,
                                  }}
                                >
                                  ✆
                                </span>
                                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                  <span>{firstPhone}</span>
                                  {secondPhone && <span>{secondPhone}</span>}
                                </span>
                              </div>
                              {rawBody && (
                                <div
                                  style={{
                                    width: '100%',
                                    background: waInvite?.cardBg || '#FFFFFF',
                                    color: waInvite?.textColor || '#0B1F65',
                                    borderRadius: `${Math.max(4, cardRadiusPx)}px`,
                                    padding: '7.5px 4px 3px',
                                    boxSizing: 'border-box',
                                    fontSize: 4.8,
                                    fontWeight: 800,
                                    lineHeight: 1.22,
                                    textAlign: 'center',
                                    border: `1.2px solid ${miniBorderColor}`,
                                    boxShadow: `0 0 6px ${miniBorderColor}66, ${miniShadow}`,
                                  }}
                                  dangerouslySetInnerHTML={{
                                    __html: compileRichTextToHtml(rawBody).replace(/\n/g, '<br/>'),
                                  }}
                                />
                              )}
                            </div>
                          );
                        }

                        if (variant === 'sandwich') {
                          const { topText, bottomText } = splitSandwichText(rawBody);
                          return (
                            <div
                              style={{
                                position: 'absolute',
                                left: cardLeft,
                                top: cardTop,
                                width: cardWidth,
                                background: waInvite?.cardBg || '#082142',
                                borderRadius: 0,
                                padding: '3px 4px',
                                boxSizing: 'border-box',
                                textAlign: 'center',
                                fontFamily: waInvite?.fontFamily || 'Roboto, sans-serif',
                                boxShadow: miniShadow,
                                zIndex: 10,
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 1.5,
                              }}
                            >
                              {topText && (
                                <div style={{ fontSize: 5.2, fontWeight: 700, color: waInvite?.textColor || '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                                  {topText}
                                </div>
                              )}
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, flexWrap: 'wrap' }}>
                                {(phonesList.length > 0 ? phonesList.slice(0, 2) : [firstPhone]).map((num, idx) => (
                                  <span key={idx} style={{ fontSize: 5.2, fontWeight: 800, color: waInvite?.phoneColor || '#FACC15', whiteSpace: 'nowrap' }}>
                                    {num}
                                  </span>
                                ))}
                              </div>
                              {bottomText && (
                                <div style={{ fontSize: 5, fontWeight: 600, color: waInvite?.textColor || '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                                  {bottomText.split('\n')[0]}
                                </div>
                              )}
                            </div>
                          );
                        }

                        return (
                          <div
                            style={{
                              position: 'absolute',
                              left: cardLeft,
                              top: cardTop,
                              width: cardWidth,
                              background: waInvite?.cardBg || '#FFFFFF',
                              borderRadius: `${cardRadiusPx}px`,
                              padding: '4px 6px',
                              boxSizing: 'border-box',
                              textAlign: 'center',
                              color: waInvite?.textColor || '#161887',
                              fontSize: 7,
                              lineHeight: 1.25,
                              fontWeight: 700,
                              fontFamily: waInvite?.fontFamily || 'Roboto, sans-serif',
                              boxShadow: miniShadow,
                              border: waInvite?.cardBorderWidth ? `0.5px solid ${waInvite.cardBorderColor || 'rgba(255,255,255,0.25)'}` : 'none',
                              zIndex: 10,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 1.5,
                            }}
                          >
                            {variant === 'text-first' && (
                              <div style={{ fontSize: 5.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                                {firstBodyLine}
                              </div>
                            )}
                            <div style={{ fontSize: 6, color: waInvite?.phoneColor || '#16a34a', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 2, whiteSpace: 'nowrap' }}>
                              <span>📱</span>
                              <span>{firstPhone}</span>
                            </div>
                            {variant !== 'text-first' && (
                              <div style={{ fontSize: 5.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                                {firstBodyLine}
                              </div>
                            )}
                          </div>
                        );
                      })() : mediaLayer ? (
                        <div
                          style={{
                            position: 'absolute',
                            left: `${(mediaLayer.x / 1080) * 100}%`,
                            top: `${(resolveLayerY(mediaLayer, 960, 960, 1920) / 1920) * 100}%`,
                            width: `${(mediaLayer.w / 1080) * 100}%`,
                            height: `${(mediaLayer.h / 1920) * 100}%`,
                            zIndex: 10,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: 'transparent',
                            borderRadius: 4,
                            overflow: 'hidden',
                          }}
                        >
                          <img
                            src={mediaLayer.src.startsWith('http') || mediaLayer.src.startsWith('data:') ? mediaLayer.src : `/media?path=${encodeURIComponent(mediaLayer.src)}`}
                            alt="media"
                            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        </div>
                      ) : null
                    )}

                    {/* 手机底部时序标签 */}
                    <div
                      style={{
                        position: 'absolute',
                        bottom: 4,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        fontSize: 7.5,
                        color: currentMode === 'title' ? '#38bdf8' : '#34d399',
                        background: currentMode === 'title' ? 'rgba(56, 189, 248, 0.18)' : 'rgba(16, 185, 129, 0.18)',
                        border: currentMode === 'title' ? '1px solid rgba(56, 189, 248, 0.4)' : '1px solid rgba(16, 185, 129, 0.4)',
                        padding: '1px 6px',
                        borderRadius: 10,
                        whiteSpace: 'nowrap',
                        zIndex: 20,
                      }}
                    >
                      {currentMode === 'title' ? '⏱ 0s~8s 开头标题' : `⏱ ${inviteStartSec}s~片尾 渐入邀约`}
                    </div>
                  </div>
                </div>

                {/* 特征标签一览 (清晰明了标明宽度、吸附点、引流类型) */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {preset.layers.some((l) => (l as any).anchor === 'split') ? (
                    <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: 'rgba(56, 189, 248, 0.12)', color: '#38bdf8', border: '1px solid rgba(56, 189, 248, 0.3)' }}>
                      📍 跟随分界线居中
                    </span>
                  ) : (
                    <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: '#1c1c38', color: '#94a3b8', border: '1px solid #2a2a50' }}>
                      📌 固定位置
                    </span>
                  )}


                  {titleLayer && (
                    <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: 'rgba(168, 85, 247, 0.12)', color: '#d8b4fe', border: '1px solid rgba(168, 85, 247, 0.3)' }}>
                      {titleLayer.w >= 1070 && (titleLayer.radius ?? 0) === 0 ? '🎬 通栏封面' : '🎬 圆角封面'}
                    </span>
                  )}

                  {waInvite && (
                    <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: 'rgba(34, 197, 94, 0.12)', color: '#4ade80', border: '1px solid rgba(34, 197, 94, 0.3)' }}>
                      {waInvite.variant === 'dual-pill'
                        ? '💊 胶囊双号'
                        : waInvite.variant === 'text-first'
                        ? '💬 上文下号'
                        : waInvite.variant === 'sandwich'
                        ? '🥪 通栏并排双号'
                        : '📱 上号下文'}
                    </span>
                  )}

                  <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: '#181832', color: '#8b8bb0' }}>
                    ⏱ {hasBoth ? `0-8s标题 · ${inviteStartSec}s渐入` : `${inviteStartSec}s渐入至结尾`}
                  </span>
                </div>

                {/* 操作按钮组 */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 'auto', paddingTop: 4 }}>
                  <button
                    onClick={() => handleApplyToCurrent(preset)}
                    style={{
                      height: 28,
                      padding: '0 8px',
                      borderRadius: 4,
                      background: isCurrentRowPreset ? '#0284c7' : '#2563eb',
                      border: 'none',
                      color: '#ffffff',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                    }}
                    title={`应用到当前任务 #${activeRowIdx + 1}`}
                  >
                    {copiedId === preset.id ? <Check size={12} /> : <CheckCircle2 size={12} />}
                    <span>应用到当前</span>
                  </button>

                  <button
                    onClick={() => handleApplyToSelection(preset)}
                    className="ghost"
                    style={{
                      height: 28,
                      padding: '0 6px',
                      fontSize: 11,
                      color: '#38bdf8',
                      border: '1px solid rgba(56, 189, 248, 0.3)',
                      borderRadius: 4,
                    }}
                    title="应用到当前在批量表格勾选的所有行"
                  >
                    应用到勾选 ({selectedRowIds.length})
                  </button>

                  <button
                    onClick={() => handleApplyToAll(preset)}
                    className="ghost"
                    style={{
                      height: 26,
                      padding: '0 6px',
                      fontSize: 10,
                      color: '#c4b5fd',
                      border: '1px solid rgba(196, 181, 253, 0.25)',
                      borderRadius: 4,
                    }}
                    title="覆盖批次全部任务行"
                  >
                    应用到全部 ({currentTab.rows.length})
                  </button>

                  <button
                    onClick={() => handleSetDefault(preset)}
                    className="ghost"
                    style={{
                      height: 26,
                      padding: '0 6px',
                      fontSize: 10,
                      color: isDefault ? '#fbbf24' : '#94a3b8',
                      border: isDefault ? '1px solid rgba(251, 191, 36, 0.4)' : '1px solid rgba(255, 255, 255, 0.1)',
                      borderRadius: 4,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 3,
                    }}
                    title="设为工程新建任务时的默认预设"
                  >
                    <Star size={11} fill={isDefault ? '#fbbf24' : 'none'} />
                    <span>设为默认</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* 底部信息与快速关闭 */}
        <div
          style={{
            height: 44,
            background: '#16162e',
            borderTop: '1px solid #232345',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 20px',
            fontSize: 12,
            color: '#8b8bb0',
            flexShrink: 0,
          }}
        >
          <span>💡 提示：在右侧覆层检查器修改参数时，默认仅针对当前选中的任务单独生效，不会误改其他任务。</span>
          <button
            onClick={handleClose}
            style={{
              padding: '5px 16px',
              borderRadius: 5,
              background: '#334155',
              border: 'none',
              color: '#fff',
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            完成并关闭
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
            {/* 弹窗头部 */}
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
                    background: cloneModalState.mode === 'clone' ? 'linear-gradient(135deg, #a855f7, #38bdf8)' : '#38bdf8',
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
                      ? `基于标准模板「${cloneModalState.preset.name}」一键生成新团队成员的专属预设`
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

            {/* 表单内容 */}
            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* 1. 预设名称 */}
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

              {/* 2. 所属人员 / 分类标签 */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1' }}>
                    所属人员 / 团队标签：
                  </label>
                  <span style={{ fontSize: 10, color: '#94a3b8' }}>可点下方快捷标签或手动输入</span>
                </div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                  {['小夏', '文文', '李阳', '齐心', '郝娜', ...userCategories.filter((cat) => !['小夏', '文文', '李阳', '齐心', '郝娜'].includes(cat))].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        const newName = cloneModalState.mode === 'clone'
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
                        background: cloneModalState.category === cat ? 'rgba(168, 85, 247, 0.25)' : 'rgba(255, 255, 255, 0.03)',
                        color: cloneModalState.category === cat ? '#f3e8ff' : '#94a3b8',
                        cursor: 'pointer',
                      }}
                    >
                      🏷️ {cat}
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

              {/* 3. 适用布局标签 */}
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1', marginBottom: 4, display: 'block' }}>
                  适用布局标签：
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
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

              {/* 4. 号码快捷更换 */}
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
                    placeholder="+44 7301 902 513"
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
                  <div style={{ fontSize: 9.5, color: '#64748b', marginTop: 4 }}>
                    💡 提示：克隆或保存后，新模板中的号码卡片将自动替换为上述号码，无需去画布逐一修改。
                  </div>
                </div>
              )}
            </div>

            {/* 弹窗底部操作 */}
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
                  background: cloneModalState.mode === 'clone'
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
