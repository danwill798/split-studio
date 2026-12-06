import React, { useMemo, useState } from 'react';
import { CheckSquare, Link2, Square, X } from 'lucide-react';
import type { CanvasRatio, Preset } from '../../../shared/types.js';
import type { LayoutChoiceItem } from '../../../shared/batch-assign.js';
import {
  cleanLayoutChoiceName,
  getLayoutChoiceDisplayName,
  resolvePresetLayoutBinding,
} from '../../../shared/preset-layout-binding.js';

export interface PresetBindingSavePayload {
  name?: string;
  category?: string;
  boundLayoutIds?: string[];
  boundRatios?: CanvasRatio[];
  layoutBindingMode?: 'any';
}

export interface PresetLayoutBindingModalProps {
  mode: 'saveNew' | 'editBinding';
  preset?: Preset;
  defaultName?: string;
  defaultCategory?: string;
  currentLayoutChoiceId: string | null;
  currentRatio: CanvasRatio;
  layoutChoices: LayoutChoiceItem[];
  onConfirm: (payload: PresetBindingSavePayload) => Promise<void> | void;
  onClose: () => void;
}

const RATIO_OPTIONS: Array<{ value: CanvasRatio; label: string; desc: string }> = [
  { value: '9:16', label: '9:16 竖屏', desc: '1080×1920' },
  { value: '1:1', label: '1:1 方形', desc: '1080×1080' },
  { value: '4:5', label: '4:5 信息流', desc: '1080×1350' },
  { value: '16:9', label: '16:9 横屏', desc: '1920×1080' },
];

export const PresetLayoutBindingModal: React.FC<PresetLayoutBindingModalProps> = ({
  mode,
  preset,
  defaultName = '',
  defaultCategory = '',
  currentLayoutChoiceId,
  currentRatio,
  layoutChoices,
  onConfirm,
  onClose,
}) => {
  const initialBinding = useMemo(() => {
    if (mode === 'editBinding' && preset) {
      return resolvePresetLayoutBinding(preset, layoutChoices);
    }
    if (currentLayoutChoiceId && layoutChoices.some((c) => c.id === currentLayoutChoiceId)) {
      return {
        mode: 'layouts' as const,
        layoutIds: [currentLayoutChoiceId],
        ratios: [] as CanvasRatio[],
      };
    }
    return {
      mode: 'ratios' as const,
      layoutIds: [] as string[],
      ratios: [currentRatio],
    };
  }, [mode, preset, layoutChoices, currentLayoutChoiceId, currentRatio]);

  const [name, setName] = useState(defaultName);
  const [category, setCategory] = useState(defaultCategory);
  const [bindMode, setBindMode] = useState<'layouts' | 'ratios' | 'any'>(initialBinding.mode);
  const [selectedLayoutIds, setSelectedLayoutIds] = useState<string[]>(initialBinding.layoutIds);
  const [selectedRatios, setSelectedRatios] = useState<CanvasRatio[]>(
    initialBinding.ratios.length > 0 ? initialBinding.ratios : [currentRatio]
  );
  const [busy, setBusy] = useState(false);

  const customChoices = useMemo(
    () => layoutChoices.filter((c) => c.category === 'custom_grid'),
    [layoutChoices]
  );
  const basicChoices = useMemo(
    () => layoutChoices.filter((c) => c.category === 'basic'),
    [layoutChoices]
  );
  const builtinGridChoices = useMemo(
    () => layoutChoices.filter((c) => c.category === 'builtin_grid'),
    [layoutChoices]
  );

  const currentLayoutName = getLayoutChoiceDisplayName(currentLayoutChoiceId, layoutChoices);

  const toggleLayout = (id: string) => {
    setSelectedLayoutIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleRatio = (r: CanvasRatio) => {
    setSelectedRatios((prev) =>
      prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]
    );
  };

  const handleSubmit = async () => {
    if (mode === 'saveNew' && !name.trim()) {
      alert('请输入模板名称！');
      return;
    }
    if (bindMode === 'layouts' && selectedLayoutIds.length === 0) {
      alert('请至少勾选 1 个适用布局，或切换到「仅按画幅通用」/「不限布局」！');
      return;
    }
    if (bindMode === 'ratios' && selectedRatios.length === 0) {
      alert('请至少勾选 1 个适用画幅比例！');
      return;
    }

    const payload: PresetBindingSavePayload =
      mode === 'saveNew'
        ? {
            name: name.trim(),
            category: category.trim() || '未分类',
          }
        : {};

    if (bindMode === 'any') {
      payload.boundLayoutIds = undefined;
      payload.boundRatios = undefined;
      payload.layoutBindingMode = 'any';
    } else if (bindMode === 'layouts') {
      payload.boundLayoutIds = selectedLayoutIds;
      payload.boundRatios = undefined;
      payload.layoutBindingMode = undefined;
    } else {
      payload.boundLayoutIds = undefined;
      payload.boundRatios = selectedRatios;
      payload.layoutBindingMode = undefined;
    }

    setBusy(true);
    try {
      await onConfirm(payload);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const renderChoiceChips = (title: string, items: LayoutChoiceItem[]) => {
    if (items.length === 0) return null;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ fontSize: 10.5, fontWeight: 600, color: '#94a3b8' }}>{title}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {items.map((c) => {
            const checked = selectedLayoutIds.includes(c.id);
            const isCurrent = c.id === currentLayoutChoiceId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => toggleLayout(c.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 8px',
                  borderRadius: 5,
                  fontSize: 11,
                  cursor: 'pointer',
                  border: checked ? '1px solid #38bdf8' : '1px solid #26314a',
                  background: checked ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255,255,255,0.03)',
                  color: checked ? '#e0f2fe' : '#cbd5e1',
                }}
              >
                {checked ? <CheckSquare size={12} color="#38bdf8" /> : <Square size={12} color="#64748b" />}
                <span>{cleanLayoutChoiceName(c.name)}</span>
                {c.boundCanvasRatio && (
                  <span style={{ fontSize: 9.5, color: '#94a3b8' }}>{c.boundCanvasRatio}</span>
                )}
                {isCurrent && (
                  <span
                    style={{
                      fontSize: 9,
                      padding: '0 4px',
                      borderRadius: 3,
                      background: 'rgba(245, 158, 11, 0.2)',
                      color: '#fbbf24',
                    }}
                  >
                    当前
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 480,
          maxWidth: '94vw',
          maxHeight: '88vh',
          background: '#111525',
          border: '1px solid #2a3450',
          borderRadius: 10,
          boxShadow: '0 24px 60px rgba(0,0,0,0.75)',
          color: '#e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid #1e263d',
            background: '#151a2e',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 700, color: '#f8fafc' }}>
            <Link2 size={15} color="#38bdf8" />
            <span>
              {mode === 'saveNew'
                ? '另存为新图层模板（含布局绑定）'
                : `设置模板适用布局：${preset?.name || ''}`}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 3 }}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
          {mode === 'saveNew' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 10 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1', marginBottom: 4 }}>
                  模板名称
                </div>
                <input
                  type="text"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleSubmit();
                  }}
                  placeholder="例如：琥珀暖金-双卡"
                  style={{
                    width: '100%',
                    height: 30,
                    padding: '0 8px',
                    fontSize: 12,
                    background: '#090d16',
                    border: '1px solid #2b3856',
                    borderRadius: 5,
                    color: '#fff',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1', marginBottom: 4 }}>
                  归类分组
                </div>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleSubmit();
                  }}
                  placeholder="如：9:16 / 1:1左3右1"
                  style={{
                    width: '100%',
                    height: 30,
                    padding: '0 8px',
                    fontSize: 12,
                    background: '#090d16',
                    border: '1px solid #2b3856',
                    borderRadius: 5,
                    color: '#fff',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>
          )}

          {/* 适用布局绑定模式 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1' }}>
                适用布局 / 画幅绑定（批量混排自动匹配防错位）
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr',
                gap: 4,
                padding: 3,
                background: '#090d16',
                border: '1px solid #1f2a42',
                borderRadius: 6,
              }}
            >
              {[
                { id: 'layouts' as const, label: '🎯 绑定具体布局' },
                { id: 'ratios' as const, label: '📐 按画幅通用' },
                { id: 'any' as const, label: '🌐 不限布局' },
              ].map((opt) => {
                const active = bindMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBindMode(opt.id)}
                    style={{
                      padding: '5px 6px',
                      fontSize: 11,
                      fontWeight: active ? 700 : 500,
                      borderRadius: 4,
                      border: 'none',
                      cursor: 'pointer',
                      background: active ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                      color: active ? '#7dd3fc' : '#94a3b8',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {bindMode === 'layouts' && (
              <div
                style={{
                  padding: 10,
                  background: '#0b0f1c',
                  border: '1px solid #1e2942',
                  borderRadius: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  maxHeight: 250,
                  overflowY: 'auto',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                    已选 <strong style={{ color: '#38bdf8' }}>{selectedLayoutIds.length}</strong> 款布局（支持多选）
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {currentLayoutChoiceId && layoutChoices.some((c) => c.id === currentLayoutChoiceId) && (
                      <button
                        type="button"
                        onClick={() => setSelectedLayoutIds([currentLayoutChoiceId])}
                        style={{
                          padding: '2px 7px',
                          fontSize: 10,
                          borderRadius: 4,
                          border: '1px solid rgba(56, 189, 248, 0.45)',
                          background: 'rgba(56, 189, 248, 0.14)',
                          color: '#7dd3fc',
                          cursor: 'pointer',
                        }}
                      >
                        ⚡ 仅选当前（{currentLayoutName}）
                      </button>
                    )}
                    {selectedLayoutIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedLayoutIds([])}
                        className="ghost"
                        style={{ padding: '2px 6px', fontSize: 10, color: '#94a3b8' }}
                      >
                        清空
                      </button>
                    )}
                  </div>
                </div>

                {renderChoiceChips('⭐ 自定义多宫格布局', customChoices)}
                {renderChoiceChips('基础分屏布局', basicChoices)}
                {renderChoiceChips('内置多宫格布局', builtinGridChoices)}
              </div>
            )}

            {bindMode === 'ratios' && (
              <div
                style={{
                  padding: 10,
                  background: '#0b0f1c',
                  border: '1px solid #1e2942',
                  borderRadius: 6,
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 6,
                }}
              >
                {RATIO_OPTIONS.map((opt) => {
                  const checked = selectedRatios.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleRatio(opt.value)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '7px 10px',
                        borderRadius: 5,
                        fontSize: 11.5,
                        cursor: 'pointer',
                        border: checked ? '1px solid #38bdf8' : '1px solid #26314a',
                        background: checked ? 'rgba(56, 189, 248, 0.16)' : 'rgba(255,255,255,0.02)',
                        color: checked ? '#e0f2fe' : '#cbd5e1',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        {checked ? <CheckSquare size={13} color="#38bdf8" /> : <Square size={13} color="#64748b" />}
                        <strong>{opt.label}</strong>
                      </span>
                      <span style={{ fontSize: 10, color: '#94a3b8' }}>{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {bindMode === 'any' && (
              <div
                style={{
                  padding: '9px 11px',
                  background: 'rgba(148, 163, 184, 0.08)',
                  border: '1px dashed rgba(148, 163, 184, 0.3)',
                  borderRadius: 6,
                  fontSize: 11,
                  color: '#94a3b8',
                  lineHeight: 1.5,
                }}
              >
                设为「不限布局（通用）」后，此模板将作为全画幅兜底模板参与混排，不再按分组名自动归属某个布局。
              </div>
            )}
          </div>
        </div>

        <div
          style={{
            padding: '10px 16px',
            borderTop: '1px solid #1e263d',
            background: '#0d1120',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="ghost"
            style={{ padding: '6px 14px', fontSize: 11.5, color: '#94a3b8' }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit()}
            style={{
              padding: '6px 16px',
              fontSize: 12,
              fontWeight: 700,
              borderRadius: 5,
              border: 'none',
              background: '#0284c7',
              color: '#fff',
              cursor: busy ? 'wait' : 'pointer',
            }}
          >
            {busy ? '保存中...' : mode === 'saveNew' ? '确认保存模板' : '保存绑定设置'}
          </button>
        </div>
      </div>
    </div>
  );
};
