import React, { useMemo, useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import type { Preset, TextCardLayer } from '../../../shared/types.js';
import {
  BUILTIN_TEXT_STYLES,
  applyTextStyle,
  buildTemplateFile,
  extractTextStyle,
  TextStyleTemplate,
} from '../../../shared/templates.js';
import { normalizeTextLayer } from '../../../shared/text-layer.js';

/* ------------------------------------------------------------------ */
/* 小型通用样式                                                         */
/* ------------------------------------------------------------------ */
const btn = (tone: 'blue' | 'green' | 'red' | 'gray' = 'gray'): React.CSSProperties => {
  const map = {
    blue: ['rgba(56,189,248,0.12)', 'rgba(56,189,248,0.35)', '#38bdf8'],
    green: ['rgba(34,197,94,0.12)', 'rgba(34,197,94,0.35)', '#4ade80'],
    red: ['rgba(239,68,68,0.12)', 'rgba(239,68,68,0.35)', '#f87171'],
    gray: ['rgba(255,255,255,0.05)', 'rgba(255,255,255,0.12)', '#cbd5e1'],
  }[tone];
  return {
    height: 24,
    padding: '0 8px',
    fontSize: 10.5,
    background: map[0],
    border: `1px solid ${map[1]}`,
    color: map[2],
    borderRadius: 3,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };
};

const selectCss: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  height: 24,
  background: '#141432',
  border: '1px solid #2a2a50',
  borderRadius: 4,
  color: '#e2e8f0',
  fontSize: 11,
  padding: '0 4px',
};

const sectionCss: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  padding: 8,
  borderRadius: 6,
  background: 'rgba(255,255,255,0.025)',
  border: '1px solid #1f1f42',
};

const titleCss: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: '#94a3b8' };

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div style={{ display: 'flex', gap: 3, flex: 1 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            title={o.title}
            onClick={() => onChange(o.value)}
            style={{
              flex: 1,
              height: 24,
              fontSize: 10.5,
              borderRadius: 3,
              cursor: 'pointer',
              background: on ? 'rgba(56,189,248,0.22)' : '#161630',
              border: on ? '1px solid #38bdf8' : '1px solid #28284e',
              color: on ? '#38bdf8' : '#94a3b8',
              fontWeight: on ? 700 : 500,
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------------ */
/* 模板导入 / 导出                                                       */
/* ------------------------------------------------------------------ */
export const TemplateFileBar: React.FC<{ currentPreset?: Preset; currentLayers: Preset['layers'] }> = ({
  currentPreset,
  currentLayers,
}) => {
  const { presets, textStyles, importTemplates } = useStore(
    useShallow((s) => ({ presets: s.presets, textStyles: s.textStyles, importTemplates: s.importTemplates }))
  );
  const fileRef = useRef<HTMLInputElement>(null);

  const handleExport = () => {
    const mine = presets.filter((p) => !p.isBuiltin);
    // 没有「我的模板」时，导出当前正在编辑的版式，方便直接分享
    const list =
      mine.length > 0
        ? mine
        : [{ id: 'current', name: currentPreset?.name || '当前版式', layers: currentLayers, updatedAt: '' } as Preset];
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    downloadJson(`split-studio-模板-${stamp}.json`, buildTemplateFile(list, textStyles));
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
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

  return (
    <div style={{ display: 'inline-flex', gap: 4, flexShrink: 0 }}>
      <button
        style={{
          ...btn('gray'),
          width: 26,
          height: 26,
          padding: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 12,
        }}
        onClick={() => fileRef.current?.click()}
        title="导入 .json 模板文件（图层组模板 + 文字样式）"
      >
        📥
      </button>
      <button
        style={{
          ...btn('gray'),
          width: 26,
          height: 26,
          padding: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 12,
        }}
        onClick={handleExport}
        title="导出我的模板与文字样式为 .json 文件"
      >
        📤
      </button>
      <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleImport} />
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 文字样式模板：一键套用外观（不改位置 / 文案 / 时间）                     */
/* ------------------------------------------------------------------ */
export const TextStylePicker: React.FC<{
  layer: TextCardLayer;
  onChange: (next: TextCardLayer) => void;
}> = ({ layer, onChange }) => {
  const { textStyles, saveTextStyle, deleteTextStyle, showPrompt, openDialog } = useStore(
    useShallow((s) => ({
      textStyles: s.textStyles,
      saveTextStyle: s.saveTextStyle,
      deleteTextStyle: s.deleteTextStyle,
      showPrompt: s.showPrompt,
      openDialog: s.openDialog,
    }))
  );
  const [selectedId, setSelectedId] = useState('');
  const all = useMemo<TextStyleTemplate[]>(() => [...textStyles, ...BUILTIN_TEXT_STYLES], [textStyles]);
  const selected = all.find((s) => s.id === selectedId);

  const handleApply = (id: string) => {
    setSelectedId(id);
    const tpl = all.find((s) => s.id === id);
    if (tpl) onChange(applyTextStyle(layer, tpl.style));
  };

  const handleSave = async () => {
    const name = await showPrompt({
      title: '保存为文字外观样式',
      message: '仅保存字号、字体、颜色、背景蒙版与特效，不改变文案、位置和时长。',
      defaultValue: layer.name || '我的样式',
      placeholder: '请输入样式名称...',
      confirmText: '保存样式',
    });
    if (!name || !name.trim()) return;
    try {
      const saved = await saveTextStyle({
        id: `style-${nanoid(6)}`,
        name: name.trim(),
        style: extractTextStyle(layer),
        updatedAt: new Date().toISOString(),
      });
      setSelectedId(saved.id);
    } catch (err) {
      alert(`保存失败：${(err as Error).message}`);
    }
  };

  const handleUpdate = async () => {
    if (!selected || selected.isBuiltin) return;
    await saveTextStyle({ ...selected, style: extractTextStyle(layer) });
  };

  const handleDelete = async () => {
    if (!selected || selected.isBuiltin) return;
    if (!confirm(`删除文字样式【${selected.name}】？`)) return;
    await deleteTextStyle(selected.id);
    setSelectedId('');
  };

  return (
    <div style={sectionCss}>
      <span style={titleCss}>🎨 文字样式模板（只换外观，不动位置和文案）</span>
      <div style={{ display: 'flex', gap: 4 }}>
        <select value={selectedId} onChange={(e) => handleApply(e.target.value)} style={selectCss}>
          <option value="">— 选择样式即套用 —</option>
          {textStyles.length > 0 && (
            <optgroup label={`⭐ 我的样式 (${textStyles.length})`}>
              {textStyles.map((s) => (
                <option key={s.id} value={s.id}>
                  ⭐ {s.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={`🏛️ 内置样式 (${BUILTIN_TEXT_STYLES.length})`}>
            {BUILTIN_TEXT_STYLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        <button
          type="button"
          style={{ ...btn('blue'), flex: 1 }}
          onClick={() => {
            openDialog('presetGallery');
            setTimeout(() => window.dispatchEvent(new Event('split-studio-open-style-gallery')), 0);
          }}
          title="打开可视化样式画廊，按 2~3 行真实示例挑选外观"
        >
          🎨 视觉挑选
        </button>
        <button type="button" style={{ ...btn('gray'), flex: 1 }} onClick={handleSave} title="把当前图层的外观存为新样式">
          💾 存为样式
        </button>
        {selected && !selected.isBuiltin && (
          <>
            <button style={btn('gray')} onClick={handleUpdate} title="用当前图层外观覆盖此样式">
              更新
            </button>
            <button style={btn('red')} onClick={handleDelete} title="删除此样式">
              删除
            </button>
          </>
        )}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 尺寸行为 & 文字超出处理                                                */
/* ------------------------------------------------------------------ */
export const TextSizingControls: React.FC<{
  layer: TextCardLayer;
  onPatch: (patch: Partial<TextCardLayer>) => void;
}> = ({ layer, onPatch }) => {
  const n = normalizeTextLayer(layer);
  const numCss: React.CSSProperties = {
    width: 56,
    height: 24,
    background: '#14142e',
    border: '1px solid #2a2a50',
    borderRadius: 4,
    color: '#fff',
    fontSize: 11,
    padding: '0 4px',
  };
  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6 };
  const label: React.CSSProperties = { fontSize: 10.5, color: '#94a3b8', width: 52, flexShrink: 0 };

  return (
    <div style={sectionCss}>
      <span style={titleCss}>📐 尺寸与文字超出（默认不限制字号和行数）</span>
      <div style={row}>
        <span style={label}>框尺寸</span>
        <Segmented
          value={n.sizing}
          onChange={(v) => onPatch({ sizing: v, heightMode: v === 'fixed' ? 'fixed' : 'auto' })}
          options={[
            { value: 'autoHeight', label: '高度随文字', title: '宽度固定，蒙版高度随文字行数自动增减' },
            { value: 'hug', label: '贴合文字', title: '宽高都贴合文字，宽度 W 作为最大宽度' },
            { value: 'fixed', label: '固定框', title: '蒙版固定为 W×H，文字在框内对齐' },
          ]}
        />
      </div>
      {n.sizing !== 'fixed' && (
        <div style={row}>
          <span style={label}>生长方向</span>
          <Segmented
            value={n.growFrom}
            onChange={(v) => onPatch({ growFrom: v })}
            options={[
              { value: 'top', label: '↓ 向下', title: '顶边固定，文字增多时向下长' },
              { value: 'center', label: '↕ 居中', title: '中心固定，上下同时长' },
              { value: 'bottom', label: '↑ 向上', title: '底边固定，文字增多时向上长' },
            ]}
          />
        </div>
      )}
      <div style={row}>
        <span style={label}>文字超出</span>
        <Segmented
          value={n.overflow}
          onChange={(v) => onPatch({ overflow: v, autoShrink: v === 'shrink' })}
          options={[
            { value: 'visible', label: '完整显示', title: '不缩字号、不裁切（推荐）' },
            { value: 'shrink', label: '自动缩小', title: '放不下时自动缩小字号' },
            { value: 'clip', label: '裁切', title: '超出框的部分隐藏' },
          ]}
        />
      </div>
      {n.overflow === 'shrink' && (
        <div style={row}>
          <span style={label}>最小字号</span>
          <input
            type="number"
            min={6}
            max={n.text.size}
            value={n.minSize}
            onChange={(e) => onPatch({ font: { ...layer.font, minSize: Math.max(6, Number(e.target.value) || 6) } })}
            style={numCss}
          />
          <span style={{ ...label, width: 'auto' }}>最多行数</span>
          <input
            type="number"
            min={0}
            max={20}
            value={n.maxLines}
            onChange={(e) => onPatch({ maxLines: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
            style={numCss}
            title="0 = 不限行数"
          />
          <span style={{ fontSize: 10, color: '#64748b' }}>0=不限</span>
        </div>
      )}
    </div>
  );
};
