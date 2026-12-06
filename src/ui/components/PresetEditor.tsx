import React, { useState } from 'react';
import { useStore } from '../store/index.js';
import { Preset, TextCardLayer, Layer } from '../../shared/types.js';
import { X, Plus, Trash2, Layers, Save, Copy } from 'lucide-react';
import { nanoid } from 'nanoid';
import { makeTextLayer } from '../../shared/text-layer.js';

export const PresetEditor: React.FC = () => {
  const { dialogs, closeDialog, presets, saveCurrentPreset, reloadPresets } = useStore();

  const [activePresetId, setActivePresetId] = useState<string>(presets[0]?.id || 'orange-default');
  const activePreset = presets.find((p) => p.id === activePresetId) || presets[0];

  const [selectedLayerId, setSelectedLayerId] = useState<string>(activePreset?.layers[0]?.id || '');
  const selectedLayer = activePreset?.layers.find((l) => l.id === selectedLayerId) as TextCardLayer | undefined;

  if (!dialogs.presetEditor) return null;

  const handleUpdateLayer = (patch: Partial<TextCardLayer>) => {
    if (!activePreset || !selectedLayer) return;
    const updatedLayers = activePreset.layers.map((l) =>
      l.id === selectedLayer.id ? ({ ...l, ...patch } as Layer) : l
    );
    const updatedPreset: Preset = { ...activePreset, layers: updatedLayers };
    saveCurrentPreset(updatedPreset).then((saved) => { if (saved.id !== activePresetId) setActivePresetId(saved.id); });
  };

  const handleAddCardLayer = () => {
    if (!activePreset) return;
    const newLayer: TextCardLayer = makeTextLayer(`layer-${nanoid(6)}`, {
      name: '新文字卡片',
      slot: 'custom',
      defaultText: '在此输入卡片文案内容',
      x: 60,
      y: 1200,
      w: 960,
      h: 180,
    });

    const updatedPreset: Preset = {
      ...activePreset,
      layers: [...activePreset.layers, newLayer],
    };
    saveCurrentPreset(updatedPreset).then((saved) => { if (saved.id !== activePresetId) setActivePresetId(saved.id); });
    setSelectedLayerId(newLayer.id);
  };

  const handleDeleteLayer = (id: string) => {
    if (!activePreset || activePreset.layers.length <= 1) return;
    const updatedPreset: Preset = {
      ...activePreset,
      layers: activePreset.layers.filter((l) => l.id !== id),
    };
    saveCurrentPreset(updatedPreset).then((saved) => { if (saved.id !== activePresetId) setActivePresetId(saved.id); });
    setSelectedLayerId(updatedPreset.layers[0]?.id || '');
  };

  const handleCreateNewPreset = () => {
    const id = `preset-${nanoid(6)}`;
    const newPreset: Preset = {
      id,
      name: `自定义预设 ${presets.length + 1}`,
      updatedAt: new Date().toISOString(),
      layers: structuredClone(activePreset.layers),
    };
    saveCurrentPreset(newPreset);
    setActivePresetId(id);
    setSelectedLayerId(newPreset.layers[0]?.id || '');
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('presetEditor')}>
      <div
        className="modal-content"
        style={{ width: 840, height: 600 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部 */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
            <Layers size={18} color="#f59e0b" />
            <span>预设与卡片图层样式编辑器</span>
          </div>
          <button onClick={() => closeDialog('presetEditor')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 主体左右分栏 */}
        <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          {/* 左侧：预设与图层导航 */}
          <div
            style={{
              width: 220,
              background: 'var(--bg-app)',
              borderRight: '1px solid var(--border-subtle)',
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>预设列表</span>
                <button onClick={handleCreateNewPreset} className="ghost" style={{ padding: '2px 6px', fontSize: 11 }}>
                  <Plus size={12} />
                  <span>新建</span>
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {presets.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      setActivePresetId(p.id);
                      setSelectedLayerId(p.layers[0]?.id || '');
                    }}
                    style={{
                      padding: '6px 8px',
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: p.id === activePresetId ? 700 : 500,
                      background: p.id === activePresetId ? 'var(--bg-card)' : 'transparent',
                      color: p.id === activePresetId ? '#38bdf8' : 'var(--text-muted)',
                      cursor: 'pointer',
                    }}
                  >
                    {p.name}
                  </div>
                ))}
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10, flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>卡片图层</span>
                <button onClick={handleAddCardLayer} className="ghost" style={{ padding: '2px 6px', fontSize: 11 }}>
                  <Plus size={12} />
                  <span>添加</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {activePreset?.layers.map((l) => (
                  <div
                    key={l.id}
                    onClick={() => setSelectedLayerId(l.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '5px 8px',
                      borderRadius: 6,
                      fontSize: 12,
                      background: l.id === selectedLayerId ? 'var(--bg-card)' : 'transparent',
                      color: l.id === selectedLayerId ? '#f59e0b' : 'var(--text-primary)',
                      cursor: 'pointer',
                    }}
                  >
                    <span>{l.name} ({l.type === 'textCard' ? l.slot : l.type})</span>
                    {activePreset.layers.length > 1 && (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteLayer(l.id);
                        }}
                        style={{ opacity: 0.5, cursor: 'pointer' }}
                      >
                        ×
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 右侧：图层详细参数 */}
          <div style={{ flex: 1, padding: 20, overflowY: 'auto' }}>
            {selectedLayer && selectedLayer.type === 'textCard' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#f59e0b', borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6 }}>
                  编辑图层: {selectedLayer.name}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>图层名称:</label>
                    <input
                      value={selectedLayer.name}
                      onChange={(e) => handleUpdateLayer({ name: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>文字槽位 Key (对应表格列名):</label>
                    <input
                      value={selectedLayer.slot}
                      onChange={(e) => handleUpdateLayer({ slot: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>默认文案 (未填写时使用):</label>
                  <input
                    value={selectedLayer.defaultText}
                    onChange={(e) => handleUpdateLayer({ defaultText: e.target.value })}
                    style={{ width: '100%' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>X 坐标 (px):</label>
                    <input
                      type="number"
                      value={selectedLayer.x}
                      onChange={(e) => handleUpdateLayer({ x: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>Y 坐标 (px):</label>
                    <input
                      type="number"
                      value={selectedLayer.y}
                      onChange={(e) => handleUpdateLayer({ y: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>宽度 (px):</label>
                    <input
                      type="number"
                      value={selectedLayer.w}
                      onChange={(e) => handleUpdateLayer({ w: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>最大高度 (px):</label>
                    <input
                      type="number"
                      value={selectedLayer.h}
                      onChange={(e) => handleUpdateLayer({ h: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>背景色:</label>
                    <input
                      type="color"
                      value={(selectedLayer.bgColor || '').startsWith('#') ? selectedLayer.bgColor : '#B5651D'}
                      onChange={(e) => handleUpdateLayer({ bgColor: e.target.value })}
                      style={{ width: '100%', height: 32, padding: 0 }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>背景不透明度 (0-1):</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      value={selectedLayer.bgOpacity}
                      onChange={(e) => handleUpdateLayer({ bgOpacity: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>圆角半径 (px):</label>
                    <input
                      type="number"
                      value={selectedLayer.radius}
                      onChange={(e) => handleUpdateLayer({ radius: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>字号 (px):</label>
                    <input
                      type="number"
                      value={selectedLayer.font.size}
                      onChange={(e) =>
                        handleUpdateLayer({ font: { ...selectedLayer.font, size: Number(e.target.value) } })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>最小字号 (px):</label>
                    <input
                      type="number"
                      value={selectedLayer.font.minSize}
                      onChange={(e) =>
                        handleUpdateLayer({ font: { ...selectedLayer.font, minSize: Number(e.target.value) } })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>文字颜色:</label>
                    <input
                      type="color"
                      value={selectedLayer.font.color.startsWith('#') ? selectedLayer.font.color : '#FFFFFF'}
                      onChange={(e) =>
                        handleUpdateLayer({ font: { ...selectedLayer.font, color: e.target.value } })
                      }
                      style={{ width: '100%', height: 32, padding: 0 }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>对齐:</label>
                    <select
                      value={selectedLayer.font.align}
                      onChange={(e) =>
                        handleUpdateLayer({ font: { ...selectedLayer.font, align: e.target.value as any } })
                      }
                      style={{ width: '100%' }}
                    >
                      <option value="center">居中</option>
                      <option value="left">左对齐</option>
                      <option value="right">右对齐</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 8 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>出现时间 (秒):</label>
                    <input
                      type="number"
                      step="0.5"
                      value={selectedLayer.start}
                      onChange={(e) => handleUpdateLayer({ start: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>消失时间 (留空=至结尾):</label>
                    <input
                      type="number"
                      step="0.5"
                      value={selectedLayer.end ?? ''}
                      placeholder="至片尾"
                      onChange={(e) =>
                        handleUpdateLayer({ end: e.target.value === '' ? null : Number(e.target.value) })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>淡入 (秒):</label>
                    <input
                      type="number"
                      step="0.1"
                      value={selectedLayer.fadeIn}
                      onChange={(e) => handleUpdateLayer({ fadeIn: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, marginBottom: 2 }}>淡出 (秒):</label>
                    <input
                      type="number"
                      step="0.1"
                      value={selectedLayer.fadeOut}
                      onChange={(e) => handleUpdateLayer({ fadeOut: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)' }}>请选择一个文字卡片图层</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
