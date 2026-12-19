import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import { WatermarkItem, WatermarkPosition, WatermarkTraceConfig } from '../../shared/types.js';
import { ALL_FONTS } from '../../shared/fonts.js';
import {
  DEFAULT_WATERMARK_TRACE_CONFIG,
  hasWatermarkTraceVariables,
  isWatermarkTraceEnabled,
  normalizeWatermarkTraceConfig,
  parseTracePrefixes,
  resolveWatermarkTraceForRow,
  stripTraceVariables,
} from '../../shared/watermark-trace.js';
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
    project,
    settings,
    activeTabId,
    activeRowId,
    updateWatermark,
    addWatermark,
    removeWatermark,
    setWatermarks,
    setSyncWatermarksGlobally,
    cleanCurrentTabTitlesByTracePrefixes,
    showPrompt,
  } = useStore(
    useShallow((s) => ({
      watermarks: s.watermarks,
      project: s.project,
      settings: s.settings,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      updateWatermark: s.updateWatermark,
      addWatermark: s.addWatermark,
      removeWatermark: s.removeWatermark,
      setWatermarks: s.setWatermarks,
      setSyncWatermarksGlobally: s.setSyncWatermarksGlobally,
      cleanCurrentTabTitlesByTracePrefixes: s.cleanCurrentTabTitlesByTracePrefixes,
      showPrompt: s.showPrompt,
    }))
  );
  const syncGlobally = settings?.syncWatermarksGlobally !== false;

  const currentTab =
    project?.tabs?.find((t) => t.id === activeTabId) || project?.tabs?.[0];
  const activeRow =
    currentTab?.rows?.find((r) => r.id === activeRowId) || currentTab?.rows?.[0] || null;
  const traceRowCtx = {
    layout: currentTab?.layout,
    gridLayout: currentTab?.gridLayout,
    defaults: project?.defaults,
  };

  const [presets, setPresets] = useState<Record<string, WatermarkItem[]>>({});
  const [selectedPreset, setSelectedPreset] = useState<string>('');
  const [flashNote, flash] = useFlashNote(2500);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const insertTraceToken = (idx: number, wmId: string, wm: WatermarkItem, token: string) => {
    const current = wm.text || '';
    const sep = normalizeWatermarkTraceConfig(wm.trace).separator;
    const input = textInputRefs.current[wmId];
    let nextText: string;
    let nextCursor: number;

    if (input && typeof input.selectionStart === 'number' && typeof input.selectionEnd === 'number') {
      const start = input.selectionStart;
      const end = input.selectionEnd;
      const before = current.slice(0, start);
      const after = current.slice(end);
      const needLeadingSep = before.length > 0 && before.endsWith('}') && !before.endsWith(sep);
      const needTrailingSep = after.length > 0 && after.startsWith('{') && !after.startsWith(sep);
      const inserted = `${needLeadingSep ? sep : ''}${token}${needTrailingSep ? sep : ''}`;
      nextText = `${before}${inserted}${after}`;
      nextCursor = start + inserted.length;
    } else {
      const needSep = current.length > 0 && !current.endsWith(sep) && !/\s$/.test(current);
      nextText = `${current}${needSep ? sep : ''}${token}`;
      nextCursor = nextText.length;
    }

    updateWatermark(idx, { text: nextText });
    requestAnimationFrame(() => {
      const el = textInputRefs.current[wmId];
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const applyDefaultTraceTemplate = (idx: number, wm: WatermarkItem) => {
    const sep = normalizeWatermarkTraceConfig(wm.trace).separator;
    const current = (wm.text || '').trim();
    const nextText = current
      ? `{主}${sep}{副}${sep}${current}`
      : `{主}${sep}{副}${sep}`;
    updateWatermark(idx, {
      text: nextText,
      trace: { ...DEFAULT_WATERMARK_TRACE_CONFIG, ...(wm.trace || {}), enabled: true },
    });
  };

  const patchWatermarkTrace = (
    idx: number,
    wm: WatermarkItem,
    patch: Partial<WatermarkTraceConfig>
  ) => {
    updateWatermark(idx, {
      trace: {
        ...(wm.trace || {}),
        ...patch,
      },
    });
  };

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

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '6px 12px',
          borderBottom: '1px solid var(--ix-line)',
          background: syncGlobally ? 'rgba(56,189,248,0.06)' : 'transparent',
        }}
        title="开启后，右侧全部水印与动态溯源前缀将全局共享，切换或新建配置文件/工程时保持一致，不再退回旧配置"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ix-tx)' }}>
            水印配置全局同步
          </span>
          <span style={{ fontSize: 10, color: 'var(--ix-tx3)' }}>
            {syncGlobally ? '切换工程/配置文件自动保持一致' : '当前为单工程独立水印模式'}
          </span>
        </div>
        <IxSwitch
          checked={syncGlobally}
          onChange={async (v) => {
            await setSyncWatermarksGlobally(v);
            flash(v ? '已开启全局同步：切换工程将保持当前水印与溯源规则' : '已切换为单工程独立水印');
          }}
        />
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
          const traceEnabled = !isImage && isWatermarkTraceEnabled(wm);
          const rawHasVars = !isImage && hasWatermarkTraceVariables(wm.text);
          const hasVars = traceEnabled && rawHasVars;
          const traceCfg = normalizeWatermarkTraceConfig(wm.trace);
          const parsedPrefixes = parseTracePrefixes(
            wm.trace?.prefixes ?? DEFAULT_WATERMARK_TRACE_CONFIG.prefixes
          );
          const traceRes = traceEnabled
            ? resolveWatermarkTraceForRow(wm, activeRow, traceRowCtx)
            : null;
          const staticDisplayText =
            !isImage && !traceEnabled && rawHasVars
              ? stripTraceVariables(wm.text || '', traceCfg.separator)
              : wm.text || '';
          const title = isImage
            ? basename(wm.imagePath) || '未命名水印'
            : hasVars
              ? (traceRes?.resolvedText || wm.text || '').trim().split(/\r?\n/)[0] || '动态溯源水印'
              : staticDisplayText.trim().split(/\r?\n/)[0] ||
                (rawHasVars ? '（已关闭溯源）' : '未命名水印');
          const subtitle = `${isImage ? '图片' : traceEnabled ? '动态溯源' : '文字'} · ${posLabel} · ${opacityPct}%`;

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
                        ref={(el) => {
                          textInputRefs.current[wmId] = el;
                        }}
                        type="text"
                        className="ix-input"
                        value={wm.text || ''}
                        placeholder={
                          traceEnabled ? '如 {主}-{副}-JD001，可自由编排顺序' : '输入水印文字'
                        }
                        onChange={(e) => updateWatermark(idx, { text: e.target.value })}
                      />
                    </IxRow>
                    {!traceEnabled && rawHasVars && (
                      <div
                        style={{
                          padding: '4px 8px',
                          marginBottom: 6,
                          borderRadius: 5,
                          background: 'rgba(255,255,255,0.03)',
                          border: '1px dashed var(--ix-line)',
                          fontSize: 10.5,
                          color: 'var(--ix-tx3)',
                          wordBreak: 'break-all',
                        }}
                      >
                        溯源已关闭，实际显示：{staticDisplayText || '（空：将隐藏）'}（模板已保留）
                      </div>
                    )}
                    {traceEnabled && (
                      <>
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            gap: 4,
                            paddingLeft: 2,
                            marginTop: -2,
                            marginBottom: 4,
                          }}
                        >
                          <span style={{ fontSize: 10.5, color: 'var(--ix-tx3)', marginRight: 2 }}>
                            变量:
                          </span>
                          {(
                            [
                              { token: '{主}', tip: '插入当前任务主视频提取的溯源编号' },
                              { token: '{副}', tip: '插入当前任务启用中副视频提取的编号（自动去重累加）' },
                              { token: '{全部}', tip: '插入主+副全部去重后的编号' },
                            ] as const
                          ).map((item) => (
                            <button
                              key={item.token}
                              type="button"
                              title={item.tip}
                              onClick={() => insertTraceToken(idx, wmId, wm, item.token)}
                              style={{
                                fontSize: 10.5,
                                lineHeight: '18px',
                                padding: '0 6px',
                                borderRadius: 4,
                                border: '1px solid var(--ix-line)',
                                background: 'rgba(255,255,255,0.04)',
                                color: 'var(--ix-tx2)',
                                cursor: 'pointer',
                              }}
                            >
                              +{item.token}
                            </button>
                          ))}
                          {!hasVars && (
                            <button
                              type="button"
                              title="将当前水印自动包裹为 {主}-{副}-本批次水印 模板"
                              onClick={() => applyDefaultTraceTemplate(idx, wm)}
                              style={{
                                fontSize: 10.5,
                                lineHeight: '18px',
                                padding: '0 6px',
                                borderRadius: 4,
                                border: '1px solid rgba(56,189,248,0.45)',
                                background: 'rgba(56,189,248,0.12)',
                                color: '#7dd3fc',
                                cursor: 'pointer',
                                marginLeft: 'auto',
                              }}
                            >
                              套用模板
                            </button>
                          )}
                        </div>
                        {hasVars && traceRes ? (
                          <div
                            style={{
                              padding: '6px 8px',
                              marginBottom: 6,
                              borderRadius: 6,
                              border: '1px solid rgba(56,189,248,0.28)',
                              background: 'rgba(56,189,248,0.07)',
                              fontSize: 11,
                              lineHeight: 1.45,
                            }}
                          >
                            <div
                              style={{
                                color: 'var(--ix-tx)',
                                fontFamily:
                                  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                                wordBreak: 'break-all',
                              }}
                              title={traceRes.resolvedText || '（当前任务解析结果为空）'}
                            >
                              <span style={{ color: 'var(--ix-tx3)', fontFamily: 'inherit' }}>
                                当前任务：
                              </span>
                              {traceRes.resolvedText || '（空：将隐藏）'}
                            </div>
                            <div style={{ fontSize: 10.5, color: 'var(--ix-tx3)', marginTop: 2 }}>
                              主：
                              {traceRes.mainTags.length > 0
                                ? traceRes.mainTags.join(traceCfg.separator)
                                : '无'}
                              {' · '}
                              副：
                              {traceRes.subTags.length > 0
                                ? traceRes.subTags.join(traceCfg.separator)
                                : '无'}
                            </div>
                          </div>
                        ) : traceRes ? (
                          <div
                            style={{
                              padding: '4px 8px',
                              marginBottom: 6,
                              borderRadius: 5,
                              background: 'rgba(255,255,255,0.03)',
                              border: '1px dashed var(--ix-line)',
                              fontSize: 10.5,
                              color: 'var(--ix-tx3)',
                              wordBreak: 'break-all',
                            }}
                          >
                            {traceRes.allTags.length > 0
                              ? `已识别当前素材编号：${traceRes.allTags.join(traceCfg.separator)}（点上方变量即可插入）`
                              : '已开启溯源，点击上方 +{主} / +{副} 或「套用模板」即可动态拼接'}
                          </div>
                        ) : null}
                      </>
                    )}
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
                    <IxRow
                      label="单行缩字"
                      title="水印文字超宽时自动缩小字号，始终保持单行不换行、不溢出画布"
                    >
                      <IxSwitch
                        checked={traceCfg.singleLineAutoShrink}
                        onChange={(v) => patchWatermarkTrace(idx, wm, { singleLineAutoShrink: v })}
                      />
                    </IxRow>
                    {traceCfg.singleLineAutoShrink && (
                      <IxSlider
                        label="最小字号"
                        min={6}
                        max={32}
                        step={1}
                        unit="px"
                        value={traceCfg.minFontSize}
                        defaultValue={DEFAULT_WATERMARK_TRACE_CONFIG.minFontSize}
                        onChange={(v) => patchWatermarkTrace(idx, wm, { minFontSize: v })}
                      />
                    )}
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

              {!isImage && (
                <IxDisclosure
                  id={`${wmId}-trace`}
                  title="动态溯源"
                  summary={traceEnabled ? `已开启 · ${parsedPrefixes.join(' / ')}` : '关闭'}
                  defaultOpen={false}
                >
                  <IxRow
                    label="启用溯源"
                    title="开启后仅对该水印生效：自动提取主/副素材编号并按 {主}/{副} 变量动态拼接；关闭则作为普通静态文字水印"
                  >
                    <IxSwitch
                      checked={traceEnabled}
                      onChange={(v) => {
                        patchWatermarkTrace(idx, wm, { enabled: v });
                        if (v) {
                          const cleaned = cleanCurrentTabTitlesByTracePrefixes({ allTabs: true });
                          if (cleaned > 0) {
                            flash(`已同步清洗 ${cleaned} 条封面标题中的溯源前缀`);
                          }
                        }
                      }}
                    />
                  </IxRow>
                  {traceEnabled && (
                    <>
                      <IxRow
                        label="识别前缀"
                        title="多个前缀用逗号或空格分开，支持多字符词组（如 #, @, &, JD 或 `#` `@` `&` `JD`）"
                      >
                        <input
                          type="text"
                          className="ix-input"
                          value={wm.trace?.prefixes ?? DEFAULT_WATERMARK_TRACE_CONFIG.prefixes}
                          placeholder="#, @, &, JD"
                          onChange={(e) =>
                            patchWatermarkTrace(idx, wm, { prefixes: e.target.value })
                          }
                          onBlur={() => {
                            const cleaned = cleanCurrentTabTitlesByTracePrefixes({ allTabs: true });
                            if (cleaned > 0) {
                              flash(`已按新前缀自动清洗 ${cleaned} 条封面标题`);
                            }
                          }}
                        />
                      </IxRow>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          gap: 4,
                          padding: '2px 2px 4px',
                        }}
                      >
                        <span style={{ fontSize: 10, color: 'var(--ix-tx3)' }}>已拆为：</span>
                        {parsedPrefixes.map((tok) => (
                          <span
                            key={tok}
                            style={{
                              fontSize: 10.5,
                              lineHeight: '16px',
                              padding: '0 6px',
                              borderRadius: 4,
                              background: 'rgba(56,189,248,0.14)',
                              border: '1px solid rgba(56,189,248,0.32)',
                              color: '#7dd3fc',
                              fontFamily:
                                'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                            }}
                          >
                            {tok}
                          </span>
                        ))}
                        <span style={{ fontSize: 10, color: 'var(--ix-tx3)', width: '100%' }}>
                          用逗号、空格或引号隔开（如 #, @, &, JD）；封面导入时会自动按此处前缀首尾剥离
                        </span>
                        <IxButton
                          style={{ width: '100%', marginTop: 2 }}
                          title="按上方已识别的溯源前缀，清洗当前工程全部批次已有封面标题首尾残留的编号（不影响正文）"
                          onClick={() => {
                            const cleaned = cleanCurrentTabTitlesByTracePrefixes({ allTabs: true });
                            flash(
                              cleaned > 0
                                ? `已按溯源前缀清洗 ${cleaned} 条封面标题`
                                : '当前工程封面标题均已干净，无需清洗'
                            );
                          }}
                        >
                          同步清洗当前工程封面中的溯源前缀
                        </IxButton>
                      </div>
                      <IxRow
                        label="连接符"
                        title="同一变量内多个不同编号之间的拼接分隔符"
                      >
                        <input
                          type="text"
                          className="ix-input"
                          value={wm.trace?.separator ?? DEFAULT_WATERMARK_TRACE_CONFIG.separator}
                          placeholder="-"
                          onChange={(e) =>
                            patchWatermarkTrace(idx, wm, { separator: e.target.value })
                          }
                        />
                      </IxRow>
                      <IxRow label="扫文件名" title="从视频文件名中提取带识别前缀的编号">
                        <IxSwitch
                          checked={traceCfg.fromFilename}
                          onChange={(v) => patchWatermarkTrace(idx, wm, { fromFilename: v })}
                        />
                      </IxRow>
                      <IxRow label="扫父目录" title="从素材所在的上级文件夹名称中提取带识别前缀的编号">
                        <IxSwitch
                          checked={traceCfg.fromParentDir}
                          onChange={(v) => patchWatermarkTrace(idx, wm, { fromParentDir: v })}
                        />
                      </IxRow>
                      <IxRow
                        label="主副去重"
                        title="若副视频编号与主视频已出现的编号相同，自动跳过不重复叠加"
                      >
                        <IxSwitch
                          checked={traceCfg.dedupeAcrossRoles}
                          onChange={(v) => patchWatermarkTrace(idx, wm, { dedupeAcrossRoles: v })}
                        />
                      </IxRow>
                    </>
                  )}
                </IxDisclosure>
              )}
            </IxCard>
          );
        })
      )}

      <div style={{ padding: '10px 12px', display: 'flex', gap: 6 }}>
        <IxButton
          style={{ flex: 1, padding: '0 6px' }}
          onClick={() => addWatermark({ type: 'text', trace: { enabled: false } })}
        >
          ＋ 文字
        </IxButton>
        <IxButton
          style={{ flex: 1, padding: '0 6px' }}
          title="新增带 {主}-{副}- 动态变量的多工序溯源水印"
          onClick={() =>
            addWatermark({
              type: 'text',
              text: '{主}-{副}-',
              trace: { ...DEFAULT_WATERMARK_TRACE_CONFIG, enabled: true },
            })
          }
        >
          ＋ 溯源水印
        </IxButton>
        <IxButton style={{ flex: 1, padding: '0 6px' }} onClick={() => addWatermark({ type: 'image' })}>
          ＋ 图片
        </IxButton>
      </div>
    </IxPanel>
  );
};
