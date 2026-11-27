import React, { useState, useMemo, useEffect, useRef } from 'react';
import { getRowLayers } from '../../shared/row-layers.js';
import {
  getTopDownDisplayLayers,
  isVideoMediaPath,
  moveLayerInStack,
} from '../../shared/media-layer.js';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import { Preset, TextCardLayer, MediaLayer, Layer, WaCardLayer } from '../../shared/types.js';
import { makeWaCardLayer } from '../../shared/wa-card.js';
import { isBuiltinPreset } from '../../shared/defaults.js';
import { makeTextLayer } from '../../shared/text-layer.js';
import {
  VIDEOKIT_SUBTITLE_STYLES,
  applyTextStyle,
  buildTemplateFile,
  getPresetCategory,
} from '../../shared/templates.js';
import {
  computeSplitAnchorOffset,
  detectSplitAnchorBias,
  getCanvasDimensions,
  layerAnchor,
  resolveLayerY,
  splitPxFor,
} from '../../shared/layout.js';
import { buildScalePatch } from './layer-editor/quickTransform.js';
import { StickerLibraryDrawer, StickerMediaPayload } from './StickerLibraryDrawer.js';
import { LayerInspector } from './VideoKit/LayerInspector.js';
import {
  IxButton,
  IxEmpty,
  IxMenu,
  IxMenuItem,
  IxPanel,
  IxSubLabel,
  IxTag,
} from './inspector/ix.js';
import * as api from '../api/index.js';
import { nanoid } from 'nanoid';
import {
  Eye,
  EyeOff,
  Save,
  ChevronUp,
  ChevronDown,
  X,
  Film,
} from 'lucide-react';

const COMMON_FONTS = [
  { label: '系统默认无衬线 (Arial)', value: 'Arial, Helvetica, sans-serif', category: 'sans' },
  { label: '微软雅黑 / PingFang', value: "'Microsoft YaHei', 'PingFang SC', sans-serif", category: 'chinese' },
  { label: '思源黑体 (Noto Sans SC)', value: "'Noto Sans SC', sans-serif", category: 'chinese' },
  { label: '思源宋体 (Noto Serif SC)', value: "'Noto Serif SC', serif", category: 'chinese' },
  { label: 'Impact 爆款粗黑', value: "'Impact', sans-serif", category: 'trend' },
  { label: 'Bebas Neue 紧凑潮流', value: "'Bebas Neue', sans-serif", category: 'trend' },
  { label: 'Montserrat 现代质感', value: "'Montserrat', sans-serif", category: 'trend' },
  { label: 'Inter 国际极简', value: "'Inter', sans-serif", category: 'sans' },
  { label: 'Playfair 典雅衬线', value: "'Playfair Display', serif", category: 'serif' },
];

export interface LayerPanelProps {
  onSwitchToParams?: () => void;
}

export const LayerPanel: React.FC<LayerPanelProps> = ({ onSwitchToParams }) => {
  const {
    project,
    activeTabId,
    activeRowId,
    selectedLayerId,
    setSelectedLayerId,
    presets,
    saveCurrentPreset,
    updateRow,
    batchApplyToSelected,
    batchReplaceOverlayMedia,
    selectedRowIds,
    openDialog,
    showPrompt,
    textStyles,
    importTemplates,
    setPreviewTime,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      selectedLayerId: s.selectedLayerId,
      setSelectedLayerId: s.setSelectedLayerId,
      presets: s.presets,
      saveCurrentPreset: s.saveCurrentPreset,
      updateRow: s.updateRow,
      batchApplyToSelected: s.batchApplyToSelected,
      batchReplaceOverlayMedia: s.batchReplaceOverlayMedia,
      selectedRowIds: s.selectedRowIds,
      openDialog: s.openDialog,
      showPrompt: s.showPrompt,
      textStyles: s.textStyles,
      importTemplates: s.importTemplates,
      setPreviewTime: s.setPreviewTime,
    }))
  );

  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const [batchMediaReplaceTip, setBatchMediaReplaceTip] = useState<string>('');

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow = currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];
  const { width: activeCanvasW, height: activeCanvasH } = getCanvasDimensions(
    activeRow?.canvasRatio || currentTab?.canvasRatio || project.defaults?.canvasRatio || '9:16',
    activeRow?.canvasWidth ?? currentTab?.width ?? null,
    activeRow?.canvasHeight ?? currentTab?.height ?? null
  );
  const halfCanvasW = activeCanvasW / 2;
  const halfCanvasH = activeCanvasH / 2;

  const activePresetId =
    activeRow?.presetId || project.defaults.presetId || presets[0]?.id || 'orange-default';
  const activePreset = presets.find((p) => p.id === activePresetId) || presets[0];

  const [presetQuery, setPresetQuery] = useState('');
  const customPresets = useMemo(() => {
    const list = presets.filter((p) => !isBuiltinPreset(p));
    if (!presetQuery.trim()) return list;
    const q = presetQuery.trim().toLowerCase();
    return list.filter((p) => p.name.toLowerCase().includes(q));
  }, [presets, presetQuery]);
  const systemPresets = useMemo(() => {
    const list = presets.filter((p) => isBuiltinPreset(p));
    if (!presetQuery.trim()) return list;
    const q = presetQuery.trim().toLowerCase();
    return list.filter((p) => p.name.toLowerCase().includes(q));
  }, [presets, presetQuery]);
  const isCurrentCustom = Boolean(activePreset && !isBuiltinPreset(activePreset));

  const customPresetsByCategory = useMemo(() => {
    return (
      (Object.groupBy(customPresets, (p) => getPresetCategory(p)) as Record<string, Preset[]>) ||
      {}
    );
  }, [customPresets]);

  const isCurrentInList = useMemo(() => {
    if (!activePreset) return true;
    return (
      customPresets.some((p) => p.id === activePreset.id) ||
      systemPresets.some((p) => p.id === activePreset.id)
    );
  }, [customPresets, systemPresets, activePreset]);

  const currentLayers: Layer[] = useMemo(() => {
    return getRowLayers(activeRow, activePreset?.layers);
  }, [activeRow?.customLayers, activePreset?.layers]);

  const [saveTip, setSaveTip] = useState(false);
  const [applyTip, setApplyTip] = useState('');
  const [showSaveScopeModal, setShowSaveScopeModal] = useState(false);
  const [showSubtitleMenu, setShowSubtitleMenu] = useState(false);
  const [showStickerLibrary, setShowStickerLibrary] = useState(false);
  const [addedStickerTip, setAddedStickerTip] = useState('');

  useEffect(() => {
    if (currentLayers.length > 0) {
      if (!selectedLayerId || !currentLayers.some((l) => l.id === selectedLayerId)) {
        setSelectedLayerId(currentLayers[0].id);
      }
    } else {
      setSelectedLayerId(null);
    }
  }, [currentLayers, selectedLayerId]);

  const selectedLayer = useMemo(() => {
    return currentLayers.find((l) => l.id === selectedLayerId) || null;
  }, [currentLayers, selectedLayerId]);

  const updateTaskLayers = (newLayers: Layer[]) => {
    if (!activeRow) return;
    updateRow(activeRow.id, { customLayers: newLayers });
  };

  const handleUpdateSelected = (
    patch: Partial<TextCardLayer> | Partial<MediaLayer> | Partial<WaCardLayer>
  ) => {
    if (!selectedLayer) return;
    const updated = currentLayers.map((l) => {
      if (l.id === selectedLayer.id) {
        return { ...l, ...patch } as Layer;
      }
      return l;
    });
    updateTaskLayers(updated);
  };

  const handleBatchReplaceMedia = async (
    targetMediaLayer: MediaLayer,
    scope: 'all' | 'selected' = 'all'
  ) => {
    try {
      const files = await api.pickFiles({
        kind: 'media',
        multiple: true,
        title:
          scope === 'selected'
            ? `选择新媒体替换勾选的 ${selectedRowIds.length} 行（单选统换 / 多选轮换，保持尺寸位置）`
            : `选择新媒体批量替换当前表格全部 ${currentTab?.rows.length || 0} 行（单选统换 / 多选轮换，保持尺寸位置）`,
      });
      if (!files || files.length === 0) return;
      const count = await batchReplaceOverlayMedia({
        templateLayer: targetMediaLayer,
        newFiles: files,
        scope,
      });
      if (count > 0) {
        const tipText = files.length > 1 ? `已轮换替换 ${count} 行` : `已替换 ${count} 行`;
        setBatchMediaReplaceTip(tipText);
        setTimeout(() => setBatchMediaReplaceTip(''), 2400);
      }
    } catch (err) {
      console.error('Batch replace overlay media failed:', err);
    }
  };

  const handleExportTemplates = () => {
    const mine = presets.filter((p) => !p.isBuiltin);
    const list =
      mine.length > 0
        ? mine
        : [
            {
              id: 'current',
              name: activePreset?.name || '当前版式',
              layers: currentLayers,
              updatedAt: '',
            } as Preset,
          ];
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const blob = new Blob([JSON.stringify(buildTemplateFile(list, textStyles), null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `split-studio-模板-${stamp}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportTemplateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const r = await importTemplates(json);
      alert(
        `导入完成：${r.presets} 个图层组模板，${r.textStyles} 个文字样式` +
          (r.skipped ? `（跳过 ${r.skipped} 个无效项）` : '') +
          '\n已全部加入「我的模板」。'
      );
    } catch (err) {
      alert(`导入失败：${(err as Error).message}`);
    }
  };

  const addTextLayer = (layer: TextCardLayer) => {
    updateTaskLayers([...currentLayers, layer]);
    setSelectedLayerId(layer.id);
  };

  const handleAddText = () => {
    addTextLayer(
      makeTextLayer(`layer-${nanoid(6)}`, {
        name: `文本图层 ${currentLayers.length + 1}`,
        slot: `text_${nanoid(4)}`,
        fixedText: true,
        defaultText: '在此输入文字内容',
        x: 90,
        y: 880,
        w: 900,
        h: 160,
        boxEnabled: false,
        bgOpacity: 0,
        font: { shadows: [{ color: 'rgba(0,0,0,0.8)', blur: 10, x: 0, y: 0 }] },
      })
    );
  };

  const handleAddWhatsAppCard = (overrides: Partial<WaCardLayer> = {}) => {
    const count = currentLayers.filter((l) => l.type === 'waCard').length;
    const layer = makeWaCardLayer(`layer-${nanoid(6)}`, {
      name: count > 0 ? `WhatsApp 邀约卡 ${count + 1}` : 'WhatsApp 邀约卡',
      ...overrides,
    });
    updateTaskLayers([...currentLayers, layer]);
    setSelectedLayerId(layer.id);
  };

  const handleAddSubtitle = (styleTpl: any) => {
    if (selectedLayer && selectedLayer.type === 'textCard') {
      const nextLayer = applyTextStyle(selectedLayer, styleTpl.style || {});
      updateTaskLayers(currentLayers.map((l) => (l.id === selectedLayer.id ? nextLayer : l)));
      return;
    }
    const newId = `layer-${nanoid(6)}`;
    const newLayer = makeTextLayer(newId, {
      name: `${styleTpl.name?.split(' ')[0] || '字幕'} ${currentLayers.length + 1}`,
      slot: `sub_${nanoid(4)}`,
      fixedText: true,
      defaultText: '在此输入字幕文案',
      x: 60,
      y: 1620,
      w: 960,
      h: 140,
      ...(styleTpl.style || {}),
    });
    addTextLayer(newLayer);
  };

  const handleAddMedia = async () => {
    try {
      const files = await api.pickFiles({
        kind: 'media',
        multiple: false,
        title: '选择图片或视频素材',
      });
      if (!files || files.length === 0) return;
      const filePath = files[0];
      const isVideo = isVideoMediaPath(filePath);
      const newId = `layer-${nanoid(6)}`;
      const baseName = filePath.split(/[\\/]/).pop() || `媒体素材 ${currentLayers.length + 1}`;

      const commitWithSize = (nw: number, nh: number) => {
        const aspect = nw > 0 && nh > 0 ? nw / nh : 1;
        const initialW = Math.min(540, Math.max(120, nw || 540));
        const initialH = Math.max(60, Math.round(initialW / aspect));
        const initialX = Math.round((1080 - initialW) / 2);
        const initialY = Math.round((1920 - initialH) / 2);

        const newLayer: MediaLayer = {
          id: newId,
          name: baseName,
          type: 'media',
          src: filePath,
          enabled: true,
          x: initialX,
          y: initialY,
          w: initialW,
          h: initialH,
          naturalWidth: nw || undefined,
          naturalHeight: nh || undefined,
          lockRatio: true,
          opacity: 1,
          start: 0,
          end: null,
          fadeIn: 0,
          fadeOut: 0,
          loop: true,
          fit: 'contain',
          blendMode: 'source-over',
        };
        updateTaskLayers([...currentLayers, newLayer]);
        setSelectedLayerId(newId);
      };

      if (isVideo) {
        try {
          const map = await api.probeMediaPaths([filePath]);
          const info = map[filePath];
          commitWithSize(info?.width || 540, info?.height || 540);
        } catch {
          commitWithSize(540, 540);
        }
        return;
      }

      const img = new Image();
      img.onload = () => commitWithSize(img.naturalWidth || 540, img.naturalHeight || 540);
      img.onerror = () => commitWithSize(540, 540);
      img.src =
        filePath.startsWith('http') || filePath.startsWith('data:')
          ? filePath
          : `/media?path=${encodeURIComponent(filePath)}`;
    } catch (err) {
      console.error('Pick media failed:', err);
    }
  };

  const handleAddStickerMedia = (sticker: StickerMediaPayload) => {
    const newId = `layer-${nanoid(6)}`;
    const mediaCount = currentLayers.filter((l) => l.type === 'media').length;
    const offset = (mediaCount % 5) * 16;
    const initialW = sticker.defaultW;
    const initialH = sticker.defaultH;
    let initialX = Math.max(
      0,
      Math.min(activeCanvasW - initialW, Math.round((activeCanvasW - initialW) / 2) + offset)
    );
    let initialY = Math.max(
      0,
      Math.min(activeCanvasH - initialH, Math.round((activeCanvasH - initialH) / 2) + offset)
    );

    if (typeof sticker.defaultX === 'number') {
      initialX = Math.max(0, Math.min(activeCanvasW - initialW, sticker.defaultX));
    }
    if (typeof sticker.defaultY === 'number') {
      const scaledY =
        activeCanvasH === 1920
          ? sticker.defaultY
          : Math.round((sticker.defaultY / 1920) * activeCanvasH);
      initialY = Math.max(0, Math.min(activeCanvasH - initialH, scaledY));
    }

    const newLayer: MediaLayer = {
      id: newId,
      name: sticker.name,
      type: 'media',
      src: sticker.src,
      enabled: true,
      x: initialX,
      y: initialY,
      w: initialW,
      h: initialH,
      naturalWidth: sticker.naturalWidth,
      naturalHeight: sticker.naturalHeight,
      lockRatio: true,
      opacity: 1,
      start: 0,
      end: typeof sticker.defaultEnd === 'number' ? sticker.defaultEnd : null,
      fadeIn: 0,
      fadeOut: typeof sticker.defaultFadeOut === 'number' ? sticker.defaultFadeOut : 0,
      loop: sticker.isAnimated ? true : false,
      fit: 'contain',
      blendMode: 'source-over',
    };
    updateTaskLayers([...currentLayers, newLayer]);
    setSelectedLayerId(newId);
    if (typeof sticker.defaultEnd === 'number' && useStore.getState().previewTime >= sticker.defaultEnd) {
      setPreviewTime(0);
    }
    setAddedStickerTip(`已添加「${sticker.name}」`);
    setTimeout(() => setAddedStickerTip(''), 2200);
  };

  const handleDeleteLayer = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = currentLayers.filter((l) => l.id !== id);
    updateTaskLayers(updated);
    if (selectedLayerId === id) {
      setSelectedLayerId(updated[updated.length - 1]?.id || null);
    }
  };

  const handleDuplicateLayer = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const target = currentLayers.find((l) => l.id === id);
    if (!target) return;
    const newId = `layer-${nanoid(6)}`;
    const cloned = structuredClone(target);
    cloned.id = newId;
    cloned.name = `${target.name} (副本)`;
    cloned.y = Math.min(activeCanvasH - 60, (cloned.y ?? 0) + 40);
    if (layerAnchor(cloned) === 'split') {
      cloned.anchor = 'split';
      const curOff =
        typeof cloned.anchorOffsetY === 'number'
          ? cloned.anchorOffsetY
          : cloned.anchorBias === 'above'
          ? -Math.round((cloned.h ?? 100) / 2 + 12)
          : cloned.anchorBias === 'below'
          ? Math.round((cloned.h ?? 100) / 2 + 12)
          : 0;
      cloned.anchorOffsetY = curOff + 40;
      cloned.anchorBias = detectSplitAnchorBias(cloned.anchorOffsetY);
    }
    updateTaskLayers([...currentLayers, cloned]);
    setSelectedLayerId(newId);
  };

  const handleMoveLayer = (id: string, direction: 'up' | 'down', e?: React.MouseEvent) => {
    e?.stopPropagation();
    const next = moveLayerInStack(currentLayers, id, direction);
    if (next !== currentLayers) {
      updateTaskLayers(next);
    }
  };

  const handleToggleVisible = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = currentLayers.map((l) => {
      if (l.id === id) {
        const currentlyVisible = l.enabled !== false;
        return { ...l, enabled: !currentlyVisible } as Layer;
      }
      return l;
    });
    updateTaskLayers(updated);
  };

  const otherRowsUsingActivePreset = useMemo(() => {
    if (!activePreset || !currentTab?.rows) return [];
    const defaultPid = project.defaults.presetId || presets[0]?.id || 'orange-default';
    return currentTab.rows.filter((r) => {
      if (r.id === activeRow?.id) return false;
      const rowPid = r.presetId || defaultPid;
      return rowPid === activePreset.id;
    });
  }, [activePreset, currentTab?.rows, activeRow?.id, project.defaults.presetId, presets]);

  const executeSaveCustomPreset = async (mode: 'isolateOthers' | 'syncAll') => {
    if (!activePreset || !activeRow) return;
    try {
      const oldLayersSnapshot: Layer[] = structuredClone(activePreset.layers || []);
      const newLayersSnapshot: Layer[] = structuredClone(currentLayers);

      if (mode === 'isolateOthers' && otherRowsUsingActivePreset.length > 0) {
        for (const r of otherRowsUsingActivePreset) {
          if (!Array.isArray(r.customLayers)) {
            updateRow(r.id, { customLayers: structuredClone(oldLayersSnapshot) });
          }
        }
      } else if (mode === 'syncAll' && otherRowsUsingActivePreset.length > 0) {
        for (const r of otherRowsUsingActivePreset) {
          if (Array.isArray(r.customLayers)) {
            updateRow(r.id, { customLayers: undefined });
          }
        }
      }

      const updated: Preset = {
        ...activePreset,
        layers: newLayersSnapshot,
        updatedAt: new Date().toISOString(),
      };
      await saveCurrentPreset(updated);
      updateRow(activeRow.id, { customLayers: undefined });
      setShowSaveScopeModal(false);
      setSaveTip(true);
      setTimeout(() => setSaveTip(false), 2000);
    } catch (err: any) {
      alert(`保存预设失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleSavePreset = async () => {
    if (!activePreset) return;
    if (isCurrentCustom) {
      if (otherRowsUsingActivePreset.length > 0) {
        setShowSaveScopeModal(true);
      } else {
        await executeSaveCustomPreset('syncAll');
      }
    } else {
      await handleSaveAsNew();
    }
  };

  const handleSaveAsNew = async () => {
    const name = await showPrompt({
      title: '另存为新覆层模板 (1/2 命名)',
      message: '保存当前画布所有文字卡片、背景蒙版、样式和动效，可在后续视频中一键重复套用。',
      defaultValue: `${activePreset?.name || '新覆层'} (我的)`,
      placeholder: '请输入模板名称...',
      confirmText: '下一步：指定分类',
    });
    if (!name || !name.trim()) return;

    const baseCat = activePreset ? getPresetCategory(activePreset) : '';
    const cat = await showPrompt({
      title: '指定模板归类分组 (2/2 分组)',
      message: `为新模板「${name.trim()}」指定归类或作者分组：`,
      defaultValue: baseCat && baseCat !== '官方精选' && baseCat !== '未分类' ? baseCat : '',
      placeholder: '请输入分组名称，例如：李阳 / 文文 / 小夏 / 齐心...',
      confirmText: '确认保存模板',
    });

    try {
      const newId = `preset-${nanoid(6)}`;
      const savedCategory = (cat || '').trim() || '未分类';
      const newPreset: Preset = {
        id: newId,
        name: name.trim(),
        category: savedCategory,
        layers: structuredClone(currentLayers),
        updatedAt: new Date().toISOString(),
      };
      await saveCurrentPreset(newPreset);
      updateRow(activeRow.id, { presetId: newId, customLayers: undefined });
      setSaveTip(true);
      setTimeout(() => setSaveTip(false), 2000);
    } catch (err: any) {
      alert(`另存新模板失败: ${err?.message || '未知错误'}`);
    }
  };

  const handleDeletePreset = async () => {
    if (!isCurrentCustom) {
      alert('官方系统预设不可删除');
      return;
    }
    if (!confirm(`确定删除自定义预设【${activePreset.name}】吗？`)) return;
    try {
      await api.deletePreset(activePreset.id);
      updateRow(activeRow.id, { presetId: 'orange-default' });
      alert('预设已删除');
    } catch (err) {
      alert(`删除失败: ${(err as Error).message}`);
    }
  };

  const handleApplyPresetToCurrent = (targetPreset?: Preset) => {
    const p = targetPreset || activePreset;
    if (!p || !activeRow) return;
    updateRow(activeRow.id, {
      presetId: p.id,
      customLayers: undefined,
    });
    setApplyTip('已套用');
    setTimeout(() => setApplyTip(''), 2000);
  };

  const handleApplyPresetToSelected = () => {
    if (!activePreset || !activeRow) return;
    if (selectedRowIds.length === 0) {
      handleApplyPresetToCurrent();
      return;
    }
    batchApplyToSelected({
      presetId: activePreset.id,
      customLayers: undefined,
    });
    setApplyTip('已批量套用');
    setTimeout(() => setApplyTip(''), 2000);
  };

  const handleSyncCustomLayersToSelected = () => {
    if (selectedRowIds.length === 0) return;
    batchApplyToSelected({
      presetId: activePreset.id,
      customLayers: structuredClone(currentLayers),
    });
    setApplyTip('已同步');
    setTimeout(() => setApplyTip(''), 2000);
  };

  const textLayer = selectedLayer?.type === 'textCard' ? (selectedLayer as TextCardLayer) : null;
  const mediaLayer = selectedLayer?.type === 'media' ? (selectedLayer as MediaLayer) : null;

  const naturalRatio = useMemo(() => {
    if (!selectedLayer) return 1;
    if (mediaLayer?.naturalWidth && mediaLayer?.naturalHeight && mediaLayer.naturalHeight > 0) {
      return mediaLayer.naturalWidth / mediaLayer.naturalHeight;
    }
    return selectedLayer.w > 0 && selectedLayer.h > 0 ? selectedLayer.w / selectedLayer.h : 1;
  }, [selectedLayer?.w, selectedLayer?.h, mediaLayer?.naturalWidth, mediaLayer?.naturalHeight]);

  const isLockedMedia = Boolean(mediaLayer && mediaLayer.lockRatio !== false);

  const activeSplitRatio = activeRow?.splitY ?? (project.defaults as any)?.splitY ?? 0.5;
  const defaultSplitRatio = (project.defaults as any)?.splitY ?? 0.5;
  const activeSplitPx = splitPxFor(activeSplitRatio, activeCanvasH);
  const defaultSplitPx = splitPxFor(defaultSplitRatio, activeCanvasH);

  const handleCenterScale = (targetW: number) => {
    if (!selectedLayer) return;
    if (!mediaLayer) {
      const factor = targetW / Math.max(1, selectedLayer.w || 1);
      handleUpdateSelected(buildScalePatch(selectedLayer as any, factor, activeSplitPx) as any);
      return;
    }
    const cx = selectedLayer.x + selectedLayer.w / 2;
    const cy = selectedLayer.y + selectedLayer.h / 2;
    const newW = Math.max(10, Math.round(targetW));
    const newH = Math.max(10, Math.round(newW / naturalRatio));
    const newX = Math.round(cx - newW / 2);
    const newY = Math.round(cy - newH / 2);
    const patch: Record<string, any> = {
      w: newW,
      h: newH,
      x: newX,
      y: newY,
      lockRatio: true,
    };
    if (layerAnchor(selectedLayer as any) === 'split') {
      const bias = selectedLayer.anchorBias;
      const oldOffset =
        typeof selectedLayer.anchorOffsetY === 'number'
          ? selectedLayer.anchorOffsetY
          : Math.round(cy - activeSplitPx);
      const nextOffset =
        bias === 'above' || bias === 'below'
          ? computeSplitAnchorOffset(
              bias,
              newH,
              oldOffset - computeSplitAnchorOffset(bias, selectedLayer.h)
            )
          : oldOffset;
      patch.anchor = 'split';
      patch.anchorBias = bias || detectSplitAnchorBias(nextOffset);
      patch.anchorOffsetY = nextOffset;
    }
    handleUpdateSelected(patch as any);
  };

  const handleUpdateWidth = (newW: number) => {
    if (!selectedLayer) return;
    if (isLockedMedia) {
      handleCenterScale(newW);
      return;
    }
    const targetW = Math.max(10, Math.round(newW));
    const cx = selectedLayer.x + selectedLayer.w / 2;
    const newX = Math.round(cx - targetW / 2);
    handleUpdateSelected({ w: targetW, x: newX } as any);
  };

  const handleUpdateHeight = (newH: number) => {
    if (!selectedLayer) return;
    if (isLockedMedia) {
      handleCenterScale(newH * naturalRatio);
      return;
    }
    const targetH = Math.max(10, Math.round(newH));
    const cy = selectedLayer.y + selectedLayer.h / 2;
    const newY = Math.round(cy - targetH / 2);
    const patch: Record<string, any> = {
      h: targetH,
      y: newY,
      ...(textLayer ? { heightMode: 'fixed', sizing: 'fixed' } : {}),
    };
    if (layerAnchor(selectedLayer as any) === 'split') {
      const bias = selectedLayer.anchorBias;
      const oldOffset =
        typeof selectedLayer.anchorOffsetY === 'number'
          ? selectedLayer.anchorOffsetY
          : Math.round(cy - activeSplitPx);
      const nextOffset =
        bias === 'above' || bias === 'below'
          ? computeSplitAnchorOffset(
              bias,
              targetH,
              oldOffset - computeSplitAnchorOffset(bias, selectedLayer.h)
            )
          : oldOffset;
      patch.anchor = 'split';
      patch.anchorBias = bias || detectSplitAnchorBias(nextOffset);
      patch.anchorOffsetY = nextOffset;
    } else {
      patch.anchor = 'canvas';
      patch.anchorOffsetY = undefined;
    }
    handleUpdateSelected(patch as any);
  };

  const currentBoxW = Math.round(selectedLayer?.w || 100);
  const currentBoxH = Math.round(selectedLayer?.h || 100);
  const posCenterX = Math.round((selectedLayer?.x ?? 0) + currentBoxW / 2 - halfCanvasW);
  const effectiveLayerY = selectedLayer
    ? resolveLayerY(selectedLayer as any, activeSplitPx, defaultSplitPx, activeCanvasH)
    : 0;
  const posCenterY = Math.round(effectiveLayerY + currentBoxH / 2 - halfCanvasH);

  const handleUpdatePosCenterX = (newPosCenterX: number) => {
    if (!selectedLayer) return;
    const newX = Math.round(halfCanvasW + newPosCenterX - currentBoxW / 2);
    handleUpdateSelected({ x: newX });
  };

  const handleUpdatePosCenterY = (newPosCenterY: number) => {
    if (!selectedLayer) return;
    const newY = Math.round(halfCanvasH + newPosCenterY - currentBoxH / 2);
    if (layerAnchor(selectedLayer as any) === 'split') {
      const newOffset = Math.round(newY + currentBoxH / 2 - activeSplitPx);
      handleUpdateSelected({
        y: newY,
        anchor: 'split',
        anchorBias: detectSplitAnchorBias(newOffset),
        anchorOffsetY: newOffset,
      } as any);
    } else {
      handleUpdateSelected({ y: newY, anchor: 'canvas', anchorOffsetY: undefined } as any);
    }
  };

  const handleResetTransform = () => {
    if (!selectedLayer) return;
    if (mediaLayer) {
      const nw = mediaLayer.naturalWidth || 600;
      const nh = mediaLayer.naturalHeight || 600;
      const aspect = nw / nh;
      const defaultW = Math.min(600, nw);
      const defaultH = Math.round(defaultW / aspect);
      const x = Math.round((activeCanvasW - defaultW) / 2);
      const y = Math.round((activeCanvasH - defaultH) / 2);
      handleUpdateSelected({
        x,
        y,
        w: defaultW,
        h: defaultH,
        rotation: 0,
        opacity: 1,
      } as any);
    } else {
      const w = selectedLayer.w || 900;
      const h = selectedLayer.h || 240;
      const x = Math.round((activeCanvasW - w) / 2);
      const y = Math.round((activeCanvasH - h) / 2);
      handleUpdateSelected({
        x,
        y,
        rotation: 0,
        opacity: 1,
        textOffsetX: 0,
        textOffsetY: 0,
        anchor: 'canvas',
        anchorOffsetY: undefined,
      } as any);
    }
  };

  const handleFullScreenFill = () => {
    if (!selectedLayer) return;
    handleUpdateSelected({
      x: 0,
      y: 0,
      w: activeCanvasW,
      h: activeCanvasH,
      radius: 0,
      rotation: 0,
      opacity: 1,
      ...(textLayer ? { heightMode: 'fixed', sizing: 'fixed' } : {}),
      anchor: 'canvas',
      anchorOffsetY: undefined,
    } as any);
  };

  useEffect(() => {
    if (!mediaLayer || !mediaLayer.src) return;
    const mediaSrc =
      mediaLayer.src.startsWith('http') || mediaLayer.src.startsWith('data:')
        ? mediaLayer.src
        : `/media?path=${encodeURIComponent(mediaLayer.src)}`;

    let active = true;

    const applyProbed = (nw: number, nh: number) => {
      if (!active || nw <= 0 || nh <= 0) return;
      const trueRatio = nw / nh;
      const curRatio = mediaLayer.w / mediaLayer.h;
      const isRatioMismatched = Math.abs(curRatio - trueRatio) > 0.02;
      const isSizeUnset = !mediaLayer.naturalWidth || !mediaLayer.naturalHeight;

      if (mediaLayer.lockRatio === false) {
        if (isSizeUnset) {
          handleUpdateSelected({ naturalWidth: nw, naturalHeight: nh });
        }
        return;
      }

      if (isRatioMismatched || isSizeUnset) {
        const cx = mediaLayer.x + mediaLayer.w / 2;
        const cy = mediaLayer.y + mediaLayer.h / 2;
        const newW = mediaLayer.w;
        const newH = Math.max(10, Math.round(newW / trueRatio));
        const newX = Math.round(cx - newW / 2);
        const newY = Math.round(cy - newH / 2);

        handleUpdateSelected({
          naturalWidth: nw,
          naturalHeight: nh,
          w: newW,
          h: newH,
          x: newX,
          y: newY,
          lockRatio: true,
        });
      }
    };

    const img = new Image();
    img.onload = () => applyProbed(img.naturalWidth, img.naturalHeight);
    img.onerror = async () => {
      try {
        const map = await api.probeMediaPaths([mediaLayer.src]);
        const info = map[mediaLayer.src];
        if (info && info.width && info.height) {
          applyProbed(info.width, info.height);
        }
      } catch (err) {
        console.warn('Probe fallback failed:', err);
      }
    };
    img.src = mediaSrc;

    if (img.complete && img.naturalWidth > 0) {
      applyProbed(img.naturalWidth, img.naturalHeight);
    }

    return () => {
      active = false;
    };
  }, [mediaLayer?.id, mediaLayer?.src]);

  const applyMenuItems: IxMenuItem[] = [
    {
      key: 'applyCurrent',
      label: '套用到当前行',
      onClick: () => handleApplyPresetToCurrent(),
    },
    {
      key: 'applySelected',
      label: `套用到勾选行 (${selectedRowIds.length})`,
      disabled: selectedRowIds.length === 0,
      onClick: handleApplyPresetToSelected,
    },
    {
      key: 'applyAll',
      label: `套用到全部行 (${currentTab?.rows.length || 0})`,
      separatorBefore: true,
      onClick: () => {
        if (!activePreset || !currentTab?.rows) return;
        if (
          !confirm(
            `确认将模板「${activePreset.name}」套用到当前批次的全部 ${currentTab.rows.length} 行任务？`
          )
        ) {
          return;
        }
        currentTab.rows.forEach((r) => {
          updateRow(r.id, {
            presetId: activePreset.id,
            customLayers: undefined,
          });
        });
        setApplyTip('已套用全部');
        setTimeout(() => setApplyTip(''), 2000);
      },
    },
    {
      key: 'syncCustomToSelected',
      label: `同步当前图层到勾选行 (${selectedRowIds.length})`,
      disabled: selectedRowIds.length === 0,
      onClick: handleSyncCustomLayersToSelected,
    },
  ];

  const moreTemplateMenuItems: IxMenuItem[] = [
    {
      key: 'save',
      label: saveTip ? '已保存 ✔' : '保存当前模板',
      onClick: handleSavePreset,
    },
    {
      key: 'saveAsNew',
      label: '另存为新模板',
      onClick: handleSaveAsNew,
    },
    ...(isCurrentCustom
      ? [
          {
            key: 'rename',
            label: '重命名模板',
            onClick: async () => {
              const newName = await showPrompt({
                title: '重命名自定义模板',
                defaultValue: activePreset.name,
                placeholder: '请输入模板新名称...',
                confirmText: '保存名称',
              });
              if (!newName || !newName.trim() || newName.trim() === activePreset.name) return;
              await saveCurrentPreset({
                ...activePreset,
                name: newName.trim(),
                updatedAt: new Date().toISOString(),
              });
            },
          },
        ]
      : []),
    {
      key: 'gallery',
      label: '打开预设画廊',
      onClick: () => openDialog('presetGallery'),
    },
    {
      key: 'import',
      label: '导入模板',
      onClick: () => importFileInputRef.current?.click(),
    },
    {
      key: 'export',
      label: '导出当前模板',
      onClick: handleExportTemplates,
    },
    {
      key: 'reset',
      label: '重置当前行覆层为模板原样',
      separatorBefore: true,
      onClick: () => {
        if (activeRow && confirm('确定将当前行覆层重置为预设默认状态？')) {
          updateRow(activeRow.id, { customLayers: undefined });
        }
      },
    },
    ...(isCurrentCustom
      ? [
          {
            key: 'delete',
            label: '删除当前自定义模板',
            danger: true,
            separatorBefore: true,
            onClick: handleDeletePreset,
          },
        ]
      : []),
  ];

  const moreLayerMenuItems: IxMenuItem[] = [
    {
      key: 'wa',
      label: '＋ 邀约卡',
      onClick: () => handleAddWhatsAppCard(),
    },
    {
      key: 'subtitles',
      label: '＋ 动态字幕',
      onClick: () => {
        setShowSubtitleMenu((v) => !v);
        setShowStickerLibrary(false);
      },
    },
    {
      key: 'stickers',
      label: '贴纸库...',
      onClick: () => {
        setShowStickerLibrary((v) => !v);
        setShowSubtitleMenu(false);
      },
    },
  ];

  const effLayout = activeRow?.layout || currentTab?.layout || 'split2';
  const layoutText =
    effLayout === 'single'
      ? '单屏全画幅'
      : effLayout === 'split3'
      ? 'T型三分屏'
      : effLayout === 'grid'
      ? '自由多格'
      : effLayout === 'duet'
      ? '左右对播'
      : effLayout === 'pip'
      ? '画中画'
      : '上下双分屏';

  return (
    <IxPanel>
      <input
        ref={importFileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleImportTemplateFile}
      />

      {/* 1. 顶部模板选择与操作栏 */}
      <div
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid var(--ix-line)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          flexShrink: 0,
        }}
      >
        {presets.length > 12 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input
              type="text"
              className="ix-input"
              placeholder="检索模板关键词（按回车套用）..."
              value={presetQuery}
              onChange={(e) => setPresetQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  const firstMatch = customPresets[0] || systemPresets[0];
                  if (firstMatch && activeRow) {
                    updateRow(activeRow.id, { presetId: firstMatch.id, customLayers: undefined });
                    setApplyTip('已套用');
                    setTimeout(() => setApplyTip(''), 2000);
                  }
                }
              }}
            />
            {presetQuery && (
              <IxButton variant="icon" onClick={() => setPresetQuery('')} title="清空搜索">
                <X size={12} />
              </IxButton>
            )}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <select
            value={activePreset?.id || ''}
            onChange={(e) => {
              const newPid = e.target.value;
              if (!newPid || !activeRow) return;
              updateRow(activeRow.id, { presetId: newPid, customLayers: undefined });
              setApplyTip('已切换');
              setTimeout(() => setApplyTip(''), 2000);
            }}
            className="ix-select"
            style={{ flex: 1, minWidth: 0, fontWeight: 600 }}
            title="切换当前行使用的覆层模板预设"
          >
            {!isCurrentInList && activePreset && (
              <option key={activePreset.id} value={activePreset.id}>
                当前生效：{activePreset.name}
              </option>
            )}
            {Object.keys(customPresetsByCategory).length > 0 &&
              Object.entries(customPresetsByCategory).map(([cat, list]) => (
                <optgroup key={cat} label={`${cat} (${list.length})`}>
                  {list.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            <optgroup label="官方内置模板">
              {systemPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          </select>

          <IxMenu label={applyTip || '套用 ▾'} title="套用模板" items={applyMenuItems} />
          <IxMenu title="模板管理" items={moreTemplateMenuItems} />
        </div>
      </div>

      {/* 2. 图层列表 */}
      <div
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid var(--ix-line)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          flexShrink: 0,
        }}
      >
        <IxSubLabel
          right={
            <>
              <IxButton
                variant="primary"
                onClick={handleAddText}
                style={{ height: 22, padding: '0 7px' }}
                title="添加文字图层"
              >
                ＋ 文字
              </IxButton>
              <IxButton
                onClick={handleAddMedia}
                style={{ height: 22, padding: '0 7px' }}
                title="添加图片或视频素材"
              >
                ＋ 素材
              </IxButton>
              <IxButton
                variant={showStickerLibrary ? 'active' : undefined}
                onClick={() => {
                  setShowStickerLibrary((v) => !v);
                  setShowSubtitleMenu(false);
                }}
                style={{ height: 22, padding: '0 7px' }}
                title="打开贴纸库"
              >
                贴纸
              </IxButton>
              <IxMenu title="更多覆层类型" items={moreLayerMenuItems} />
            </>
          }
        >
          图层 {currentLayers.length}
        </IxSubLabel>

        {showSubtitleMenu && (
          <div
            style={{
              padding: 8,
              background: 'var(--ix-bg2)',
              border: '1px solid var(--ix-line2)',
              borderRadius: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>动态字幕样式</span>
              <IxButton
                variant="icon"
                onClick={() => setShowSubtitleMenu(false)}
                style={{ width: 20, height: 20 }}
                title="关闭"
              >
                <X size={11} />
              </IxButton>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              {VIDEOKIT_SUBTITLE_STYLES.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => {
                    handleAddSubtitle(sub);
                    setShowSubtitleMenu(false);
                  }}
                  style={{
                    padding: '5px 7px',
                    textAlign: 'left',
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid var(--ix-line)',
                    borderRadius: 4,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                  }}
                >
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--ix-tx)' }}>
                    {sub.name}
                  </span>
                  <span style={{ fontSize: 10, color: 'var(--ix-tx3)' }}>
                    {sub.style.font?.family?.split(',')[0].replace(/['"]/g, '')}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {showStickerLibrary && (
          <StickerLibraryDrawer
            addedStickerTip={addedStickerTip}
            onAddSticker={handleAddStickerMedia}
            onClose={() => setShowStickerLibrary(false)}
          />
        )}

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            maxHeight: 180,
            overflowY: 'auto',
          }}
        >
          {currentLayers.length === 0 ? (
            <div className="ix-note" style={{ textAlign: 'center', padding: '6px 0' }}>
              暂无覆层，点击上方「＋ 文字」或「＋ 素材」添加
            </div>
          ) : (
            getTopDownDisplayLayers(currentLayers).map((item) => {
              const { layer, arrayIndex, isTopmost, isBottommost, stackLabel } = item;
              const isSelected = layer.id === selectedLayerId;
              const isMedia = layer.type === 'media';
              const isWa = layer.type === 'waCard';
              const typeIcon = isWa ? '💬' : isMedia ? '🖼' : 'T';
              const timeStr =
                layer.end != null
                  ? `${layer.start ?? 0}–${layer.end}s`
                  : `${layer.start ?? 0}s→结尾`;

              const baseName = layer.name || `图层 #${arrayIndex + 1}`;
              const sameBefore = currentLayers
                .slice(0, arrayIndex)
                .filter((l) => (l.name || '') === (layer.name || '')).length;
              const sameTotal = currentLayers.filter(
                (l) => (l.name || '') === (layer.name || '')
              ).length;
              const displayName = sameTotal > 1 ? `${baseName} ${sameBefore + 1}` : baseName;

              return (
                <div
                  key={layer.id}
                  onClick={() => setSelectedLayerId(layer.id)}
                  title={`${displayName}（${stackLabel}）`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    minHeight: 28,
                    padding: '0 6px',
                    borderRadius: 5,
                    cursor: 'pointer',
                    background: isSelected ? 'var(--ix-ac-bg)' : 'transparent',
                    opacity: layer.enabled !== false ? 1 : 0.48,
                  }}
                >
                  <span
                    style={{
                      width: 16,
                      textAlign: 'center',
                      fontSize: isWa || isMedia ? 11 : 12,
                      fontWeight: 700,
                      color: isSelected ? 'var(--ix-ac-tx)' : 'var(--ix-tx2)',
                      flexShrink: 0,
                    }}
                  >
                    {typeIcon}
                  </span>

                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 12,
                      fontWeight: isSelected ? 600 : 400,
                      color: isSelected ? 'var(--ix-tx)' : 'var(--ix-tx2)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {displayName}
                  </span>

                  <IxTag>{timeStr}</IxTag>

                  {currentLayers.length > 1 && (
                    <div style={{ display: 'inline-flex', gap: 1, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={(e) => handleMoveLayer(layer.id, 'up', e)}
                        disabled={isTopmost}
                        title="上移一层"
                        style={{
                          width: 18,
                          height: 18,
                          padding: 0,
                          border: 'none',
                          background: 'none',
                          color: 'var(--ix-tx3)',
                          cursor: isTopmost ? 'default' : 'pointer',
                          opacity: isTopmost ? 0.25 : 0.85,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <ChevronUp size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleMoveLayer(layer.id, 'down', e)}
                        disabled={isBottommost}
                        title="下移一层"
                        style={{
                          width: 18,
                          height: 18,
                          padding: 0,
                          border: 'none',
                          background: 'none',
                          color: 'var(--ix-tx3)',
                          cursor: isBottommost ? 'default' : 'pointer',
                          opacity: isBottommost ? 0.25 : 0.85,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <ChevronDown size={12} />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={(e) => handleToggleVisible(layer.id, e)}
                    title={layer.enabled !== false ? '点击隐藏图层' : '点击显示图层'}
                    style={{
                      width: 22,
                      height: 22,
                      padding: 0,
                      border: 'none',
                      background: 'none',
                      color: layer.enabled !== false ? 'var(--ix-ac)' : 'var(--ix-tx3)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {layer.enabled !== false ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* 固定底层基准行：分屏底片 */}
        <div
          onClick={() => {
            if (onSwitchToParams) onSwitchToParams();
          }}
          style={{
            height: 26,
            padding: '0 8px',
            borderRadius: 5,
            background: 'rgba(255, 255, 255, 0.025)',
            border: '1px dashed var(--ix-line2)',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            cursor: onSwitchToParams ? 'pointer' : 'default',
          }}
          title="底层视频画面：点击跳转至排版调节"
        >
          <Film size={12} color="var(--ix-ac)" style={{ flexShrink: 0 }} />
          <span
            style={{
              flex: 1,
              fontSize: 11,
              color: 'var(--ix-tx2)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            底层视频 · {layoutText}
          </span>
          {onSwitchToParams && (
            <span style={{ fontSize: 10, color: 'var(--ix-tx3)', flexShrink: 0 }}>
              调分屏 ›
            </span>
          )}
        </div>
      </div>

      {/* 3. 选中图层的属性检查器 */}
      {!selectedLayer ? (
        <IxEmpty>请在上方选择或添加一个图层进行属性编辑</IxEmpty>
      ) : (
        <LayerInspector
          selectedLayer={selectedLayer}
          activeRow={activeRow}
          textLayer={textLayer}
          mediaLayer={mediaLayer}
          isLockedMedia={isLockedMedia}
          naturalRatio={naturalRatio}
          posCenterX={posCenterX}
          posCenterY={posCenterY}
          currentBoxW={currentBoxW}
          currentBoxH={currentBoxH}
          canvasW={activeCanvasW}
          canvasH={activeCanvasH}
          commonFonts={COMMON_FONTS.map((f) => ({ label: f.label, value: f.value }))}
          handleUpdateSelected={handleUpdateSelected}
          handleUpdatePosCenterX={handleUpdatePosCenterX}
          handleUpdatePosCenterY={handleUpdatePosCenterY}
          handleUpdateWidth={handleUpdateWidth}
          handleUpdateHeight={handleUpdateHeight}
          handleResetTransform={handleResetTransform}
          handleFullScreenFill={handleFullScreenFill}
          handleCenterScale={handleCenterScale}
          updateRow={updateRow}
          tabRowCount={currentTab?.rows.length || 0}
          selectedRowCount={selectedRowIds.length}
          batchMediaReplaceTip={batchMediaReplaceTip}
          onBatchReplaceMedia={
            mediaLayer ? (scope) => handleBatchReplaceMedia(mediaLayer, scope) : undefined
          }
          onDeleteLayer={handleDeleteLayer}
          onDuplicateLayer={handleDuplicateLayer}
        />
      )}

      {/* 保存修改自定义模板时，检测到其他任务行也在使用该模板的范围选择弹窗 */}
      {showSaveScopeModal && activePreset && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100000,
            background: 'rgba(0, 0, 0, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            userSelect: 'none',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSaveScopeModal(false);
          }}
        >
          <div
            style={{
              width: 440,
              maxWidth: '92vw',
              background: '#151626',
              border: '1px solid #2e3252',
              borderRadius: 12,
              padding: '18px 20px',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.8)',
              color: '#e2e8f0',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 15,
                  fontWeight: 700,
                  color: '#f8fafc',
                }}
              >
                <Save size={17} color="#38bdf8" />
                <span>保存模板「{activePreset.name}」</span>
              </div>
              <button
                type="button"
                onClick={() => setShowSaveScopeModal(false)}
                className="ghost"
                style={{ padding: 4, color: '#94a3b8' }}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>
              检测到当前批次表格中还有另外{' '}
              <b style={{ color: '#38bdf8' }}>{otherRowsUsingActivePreset.length} 条任务</b>{' '}
              正在使用此模板，请选择更新范围：
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                onClick={() => executeSaveCustomPreset('isolateOthers')}
                style={{
                  padding: '11px 14px',
                  borderRadius: 8,
                  background: 'linear-gradient(135deg, #064e3b 0%, #065f46 100%)',
                  border: '1px solid #10b981',
                  color: '#d1fae5',
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: '#ffffff' }}>
                  🔒 仅更新模板库 + 当前行（推荐 · 保护其他行不变）
                </div>
                <div style={{ fontSize: 11, color: '#a7f3d0' }}>
                  更新此模板供后续使用，但表格中已配好的其余 {otherRowsUsingActivePreset.length}{' '}
                  条任务保持原样不被改动
                </div>
              </button>

              <button
                type="button"
                onClick={() => executeSaveCustomPreset('syncAll')}
                style={{
                  padding: '11px 14px',
                  borderRadius: 8,
                  background: 'linear-gradient(135deg, #1e3a5f 0%, #172554 100%)',
                  border: '1px solid #3b82f6',
                  color: '#dbeafe',
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: '#ffffff' }}>
                  🔄 保存并同步更新全部 {otherRowsUsingActivePreset.length + 1} 条同模板任务
                </div>
                <div style={{ fontSize: 11, color: '#93c5fd' }}>
                  将表格中所有正在使用「{activePreset.name}」的任务行一并同步为最新样式
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowSaveScopeModal(false);
                  handleSaveAsNew();
                }}
                style={{
                  padding: '10px 14px',
                  borderRadius: 8,
                  background: '#1e1b38',
                  border: '1px solid #4c3d8f',
                  color: '#ddd6fe',
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f3e8ff' }}>
                  ➕ 不覆盖原模板，直接另存为新模板…
                </div>
                <div style={{ fontSize: 11, color: '#c4b5fd' }}>
                  保留原模板「{activePreset.name}」不动，将当前画布保存为一个新名称的模板
                </div>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowSaveScopeModal(false)}
              className="ghost"
              style={{
                marginTop: 2,
                padding: '7px 12px',
                borderRadius: 6,
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.1)',
                color: '#94a3b8',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              取消
            </button>
          </div>
        </div>
      )}
    </IxPanel>
  );
};
