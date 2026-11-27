import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import { WatermarkItem, WatermarkPosition } from '../../shared/types.js';
import { ALL_FONTS } from '../../shared/fonts.js';
import { pickFiles } from '../api/index.js';
import {
  IxButton,
  IxCard,
  IxColor,
  IxDisclosure,
  IxEmpty,
  IxMenu,
  IxMenuItem,
  IxNote,
  IxPanel,
  IxRow,
  IxSegmented,
  IxSelect,
  IxSlider,
  IxSwitch,
  useFlashNote,
} from './inspector/ix.js';

const PRESETS_STORAGE_KEY = 'reels_watermark_presets';

const POSITION_OPTIONS: ReadonlyArray<{ value: WatermarkPosition; label: string }> = [
  { value: 'top-left', label: '左上' },
  { value: 'top-center', label: '上中' },
  { value: 'top-right', label: '右上' },
  { value: 'center-left', label: '左中' },
  { value: 'center', label: '居中' },
  { value: 'center-right', label: '右中' },
  { value: 'bottom-left', label: '左下' },
  { value: 'bottom-center', label: '下中' },
  { value: 'bottom-right', label: '右下' },
  { value: 'custom', label: '自定义坐标' },
];

const POSITION_LABELS: Record<WatermarkPosition, string> = {
  'top-left': '左上',
  'top-center': '上中',
  'top-right': '右上',
  'center-left': '左中',
  center: '居中',
  'center-right': '右中',
  'bottom-left': '左下',
  'bottom-center': '下中',
  'bottom-right': '右下',
  custom: '自定义',
};

const IMAGE_ANCHOR_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'top-left', label: '左上' },
  { value: 'top-right', label: '右上' },
  { value: 'bottom-left', label: '左下' },
  { value: 'bottom-right', label: '右下' },
  { value: 'center', label: '居中' },
];

const FONT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: '默认 (Arial)' },
  ...ALL_FONTS.map((f) => ({ value: f.value, label: f.label })),
];

function getWatermarkPresets(): Record<string, WatermarkItem[]> {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveWatermarkPresets(presets: Record<string, WatermarkItem[]>): void {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore
  }
}

function basename(filePath?: string): string {
  if (!filePath) return '';
  return filePath.split(/[\\/]/).pop() || filePath;
}

export const WatermarkPanel: React.FC = () => {
  const {
    watermarks,
    updateWatermark,
    addWatermark,
    removeWatermark,
    setWatermarks,
    showPrompt,
  } = useStore(
    useShallow((s) => ({
      watermarks: s.watermarks,
      updateWatermark: s.updateWatermark,
      addWatermark: s.addWatermark,
      removeWatermark: s.removeWatermark,
      setWatermarks: s.setWatermarks,
      showPrompt: s.showPrompt,
    }))
  );

  const [presets, setPresets] = useState<Record<string, WatermarkItem[]>>({});
  const [selectedPreset, setSelectedPreset] = useState<string>('');
  const [flashNote, flash] = useFlashNote(2500);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPresets(getWatermarkPresets());
  }, []);

  const handleSavePreset = async () => {
    if (!watermarks || watermarks.length === 0) {
      flash('当前没有水印，无法保存预设');
      return;
    }
    const name = await showPrompt({
      title: '保存水印组合预设',
      message: '将当前全部水印配置保存为预设，方便其他任务或批次一键加载。',
      defaultValue: `水印组合_${new Date().toISOString().slice(5, 10)}`,
      placeholder: '请输入预设名称...',
      confirmText: '保存预设',
    });
    if (!name || !name.trim()) return;
    const cleanName = name.trim();
    if (presets[cleanName]) {
      if (!window.confirm(`水印预设 "${cleanName}" 已存在，是否覆盖？`)) return;
    }
    const updated = {
      ...presets,
      [cleanName]: structuredClone(watermarks),
    };
    saveWatermarkPresets(updated);
    setPresets(updated);
    setSelectedPreset(cleanName);
    flash(`已保存预设「${cleanName}」`);
  };

  const handleLoadPreset = (name: string) => {
    setSelectedPreset(name);
    if (!name || !presets[name]) return;
    const loaded = structuredClone(presets[name]);
    setWatermarks(loaded);
    flash(`已加载预设「${name}」`);
  };

  const handleDeletePreset = () => {
    if (!selectedPreset) {
      flash('请先选择要删除的预设');
      return;
    }
    if (!window.confirm(`确定要删除水印预设 "${selectedPreset}" 吗？`)) return;
    const updated = { ...presets };
    delete updated[selectedPreset];
    saveWatermarkPresets(updated);
    setPresets(updated);
    setSelectedPreset('');
    flash('已删除预设');
  };

  const handleExportPresets = () => {
    const allPresets = getWatermarkPresets();
    if (Object.keys(allPresets).length === 0) {
      flash('当前没有可以导出的水印预设');
      return;
    }
    const blob = new Blob([JSON.stringify(allPresets, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `watermark_presets_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flash('已导出全部水印预设');
  };

  const handleImportPresets = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const imported = JSON.parse(ev.target?.result as string);
        if (!imported || typeof imported !== 'object') throw new Error('Invalid format');
        const current = getWatermarkPresets();
        let added = 0;
        let overwritten = 0;
        for (const k in imported) {
          if (Array.isArray(imported[k])) {
            if (current[k]) overwritten++;
            else added++;
            current[k] = imported[k];
          }
        }
        saveWatermarkPresets(current);
        setPresets({ ...current });
        flash(`导入成功：新增 ${added} 个，覆盖 ${overwritten} 个`);
      } catch {
        flash('导入失败：无效的 JSON 预设文件');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleChooseImage = async (index: number) => {
    try {
      const files = await pickFiles({
        kind: 'image',
        multiple: false,
        title: '选择水印图片',
      });
      if (files && files.length > 0) {
        updateWatermark(index, { imagePath: files[0] });
      }
    } catch (err) {
      console.error('Pick watermark image failed:', err);
    }
  };

  const presetMenuItems: IxMenuItem[] = [
    {
      key: 'save',
      label: '保存组合',
      onClick: handleSavePreset,
    },
    {
      key: 'delete',
      label: '删除当前预设',
      danger: true,
      disabled: !selectedPreset,
      onClick: handleDeletePreset,
    },
    {
      key: 'export',
      label: '导出全部预设',
      separatorBefore: true,
      onClick: handleExportPresets,
    },
    {
      key: 'import',
      label: '导入预设',
      onClick: () => fileInputRef.current?.click(),
    },
  ];

  return (
    <IxPanel>
      <input
        type="file"
        ref={fileInputRef}
        accept=".json"
        style={{ display: 'none' }}
        onChange={handleImportPresets}
      />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '8px 12px',
          borderBottom: '1px solid var(--ix-line)',
        }}
      >
        <IxSelect
          value={selectedPreset}
          options={[
            { value: '', label: '-- 选择水印预设 --' },
            ...Object.keys(presets).map((name) => ({ value: name, label: name })),
          ]}
          onChange={handleLoadPreset}
        />
        <IxMenu items={presetMenuItems} title="预设操作" />
      </div>

      {flashNote && (
        <div style={{ padding: '8px 12px 0' }}>
          <IxNote>{flashNote}</IxNote>
        </div>
      )}

      {watermarks.length === 0 ? (
        <IxEmpty>暂无水印，点击下方按钮添加</IxEmpty>
      ) : (
        watermarks.map((wm, idx) => {
          const isImage = wm.type === 'image';
          const wmId = wm.id || `wm-${idx}`;
          const posLabel = POSITION_LABELS[wm.position || 'top-right'] || '右上';
          const opacityPct = isImage
            ? Math.round((wm.opacity ?? 1.0) * 100)
            : Math.round((wm.textOpacity ?? 0.8) * 100);
          const title = isImage
            ? basename(wm.imagePath) || '未命名水印'
            : (wm.text || '').trim().split(/\r?\n/)[0] || '未命名水印';
          const subtitle = `${isImage ? '图片' : '文字'} · ${posLabel} · ${opacityPct}%`;

          return (
            <IxCard
              key={wmId}
              icon={isImage ? <ImageIcon size={14} /> : 'T'}
              title={title}
              subtitle={subtitle}
              actions={
                <>
                  <IxSwitch
                    checked={wm.enabled}
                    onChange={(v) => updateWatermark(idx, { enabled: v })}
                    title={wm.enabled ? '停用水印' : '启用水印'}
                  />
                  <IxMenu
                    items={[
                      {
                        key: 'delete',
                        label: '删除此水印',
                        danger: true,
                        onClick: () => removeWatermark(idx),
                      },
                    ]}
                    title="水印操作"
                  />
                </>
              }
            >
              <IxDisclosure id={`${wmId}-content`} title="内容" defaultOpen={true}>
                <IxRow label="类型">
                  <IxSegmented<'text' | 'image'>
                    value={wm.type}
                    options={[
                      { value: 'text', label: '文字' },
                      { value: 'image', label: '图片' },
                    ]}
                    onChange={(v) => updateWatermark(idx, { type: v })}
                  />
                </IxRow>

                {isImage ? (
                  <IxRow label="图片文件">
                    <span
                      className="ix-input"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        color: wm.imagePath ? 'var(--ix-tx)' : 'var(--ix-tx3)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={wm.imagePath || '未选择水印图片'}
                    >
                      {wm.imagePath ? basename(wm.imagePath) : '未选择水印图片'}
                    </span>
                    <IxButton onClick={() => handleChooseImage(idx)}>选择</IxButton>
                  </IxRow>
                ) : (
                  <>
                    <IxRow label="文字">
                      <input
                        type="text"
                        className="ix-input"
                        value={wm.text || ''}
                        placeholder="输入水印文字"
                        onChange={(e) => updateWatermark(idx, { text: e.target.value })}
                      />
                    </IxRow>
                    <IxRow label="字体">
                      <IxSelect
                        value={wm.fontFamily || ''}
                        options={FONT_OPTIONS}
                        onChange={(v) => updateWatermark(idx, { fontFamily: v })}
                      />
                    </IxRow>
                    <IxSlider
                      label="字号"
                      min={8}
                      max={80}
                      step={1}
                      unit="px"
                      value={wm.fontSize ?? 20}
                      defaultValue={20}
                      onChange={(v) => updateWatermark(idx, { fontSize: v })}
                    />
                  </>
                )}
              </IxDisclosure>

              <IxDisclosure id={`${wmId}-style`} title="样式">
                {isImage ? (
                  <>
                    <IxRow label="缩放中心">
                      <IxSelect
                        value={wm.imageAnchor || 'center'}
                        options={IMAGE_ANCHOR_OPTIONS}
                        onChange={(v) =>
                          updateWatermark(idx, {
                            imageAnchor: v as WatermarkItem['imageAnchor'],
                          })
                        }
                      />
                    </IxRow>
                    <IxSlider
                      label="缩放"
                      min={10}
                      max={500}
                      step={1}
                      unit="%"
                      value={wm.imageScale ?? 100}
                      defaultValue={100}
                      onChange={(v) => updateWatermark(idx, { imageScale: v })}
                    />
                    <IxSlider
                      label="不透明"
                      min={0}
                      max={100}
                      step={1}
                      unit="%"
                      value={Math.round((wm.opacity ?? 1.0) * 100)}
                      defaultValue={100}
                      onChange={(v) => updateWatermark(idx, { opacity: v / 100 })}
                    />
                    <IxRow label="水平翻转">
                      <IxSwitch
                        checked={Boolean(wm.flipH)}
                        onChange={(v) => updateWatermark(idx, { flipH: v })}
                      />
                    </IxRow>
                    <IxRow label="垂直翻转">
                      <IxSwitch
                        checked={Boolean(wm.flipV)}
                        onChange={(v) => updateWatermark(idx, { flipV: v })}
                      />
                    </IxRow>
                  </>
                ) : (
                  <>
                    <IxRow label="字色">
                      <IxColor
                        value={wm.color || '#FFFFFF'}
                        onChange={(v) => updateWatermark(idx, { color: v })}
                      />
                    </IxRow>
                    <IxSlider
                      label="字透明"
                      min={0}
                      max={100}
                      step={1}
                      unit="%"
                      value={Math.round((wm.textOpacity ?? 0.8) * 100)}
                      defaultValue={80}
                      onChange={(v) => updateWatermark(idx, { textOpacity: v / 100 })}
                    />
                    <IxRow label="底色">
                      <IxColor
                        value={wm.bgColor || '#000000'}
                        onChange={(v) => updateWatermark(idx, { bgColor: v })}
                      />
                    </IxRow>
                    <IxSlider
                      label="底透明"
                      min={0}
                      max={100}
                      step={1}
                      unit="%"
                      value={Math.round((wm.bgOpacity ?? 0.5) * 100)}
                      defaultValue={50}
                      onChange={(v) => updateWatermark(idx, { bgOpacity: v / 100 })}
                    />
                  </>
                )}
              </IxDisclosure>

              <IxDisclosure id={`${wmId}-pos`} title="位置">
                <IxRow label="位置">
                  <IxSelect
                    value={wm.position || 'top-right'}
                    options={POSITION_OPTIONS}
                    onChange={(v) =>
                      updateWatermark(idx, { position: v as WatermarkPosition })
                    }
                  />
                </IxRow>
                <IxSlider
                  label="偏移 X"
                  min={-500}
                  max={500}
                  step={1}
                  unit="px"
                  value={wm.x ?? 0}
                  defaultValue={0}
                  onChange={(v) => updateWatermark(idx, { x: v })}
                />
                <IxSlider
                  label="偏移 Y"
                  min={-500}
                  max={500}
                  step={1}
                  unit="px"
                  value={wm.y ?? 0}
                  defaultValue={0}
                  onChange={(v) => updateWatermark(idx, { y: v })}
                />
              </IxDisclosure>
            </IxCard>
          );
        })
      )}

      <div style={{ padding: '10px 12px', display: 'flex', gap: 6 }}>
        <IxButton style={{ flex: 1 }} onClick={() => addWatermark({ type: 'text' })}>
          ＋ 文字水印
        </IxButton>
        <IxButton style={{ flex: 1 }} onClick={() => addWatermark({ type: 'image' })}>
          ＋ 图片水印
        </IxButton>
      </div>
    </IxPanel>
  );
};
