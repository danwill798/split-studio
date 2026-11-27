import React, { useState } from 'react';
import { useStore } from '../store/index.js';
import { SlidersHorizontal, Check } from 'lucide-react';
import { Row } from '../../shared/types.js';

export const BulkApplyBar: React.FC = () => {
  const { selectedRowIds, batchApplyToSelected, presets } = useStore();

  const [position, setPosition] = useState<string>('');
  const [longFocusY, setLongFocusY] = useState<string>('');
  const [shortFocusY, setShortFocusY] = useState<string>('');
  const [longVolume, setLongVolume] = useState<string>('');
  const [shortVolume, setShortVolume] = useState<string>('');
  const [shortIntroVolume, setShortIntroVolume] = useState<string>('');
  const [shortLoopMode, setShortLoopMode] = useState<string>('');
  const [presetId, setPresetId] = useState<string>('');

  if (selectedRowIds.length === 0) {
    return null;
  }

  const handleApply = () => {
    const patch: Partial<Row> = {};

    if (position === 'top' || position === 'bottom') {
      patch.longPosition = position;
    }

    if (longFocusY.trim() !== '') {
      const val = Math.max(0, Math.min(100, parseFloat(longFocusY)));
      if (!isNaN(val)) patch.longFraming = { focusX: null, focusY: val, zoom: null };
    }

    if (shortFocusY.trim() !== '') {
      const val = Math.max(0, Math.min(100, parseFloat(shortFocusY)));
      if (!isNaN(val)) patch.shortFraming = { focusX: null, focusY: val, zoom: null };
    }

    if (longVolume.trim() !== '') {
      const val = Math.max(0, Math.min(2, parseFloat(longVolume)));
      if (!isNaN(val)) patch.longVolume = val;
    }

    if (shortVolume.trim() !== '') {
      const val = Math.max(0, Math.min(2, parseFloat(shortVolume)));
      if (!isNaN(val)) patch.shortVolume = val;
    }

    if (shortLoopMode === 'forward' || shortLoopMode === 'pingpong') {
      patch.shortLoopMode = shortLoopMode;
    }

    if (shortIntroVolume.trim() !== '') {
      const val = Math.max(0, Math.min(2, parseFloat(shortIntroVolume)));
      if (!isNaN(val)) patch.shortIntroOutroVolume = val;
    }

    if (presetId.trim() !== '') {
      patch.presetId = presetId;
    }

    batchApplyToSelected(patch);

    // 清空输入框
    setPosition('');
    setLongFocusY('');
    setShortFocusY('');
    setLongVolume('');
    setShortVolume('');
    setShortIntroVolume('');
    setShortLoopMode('');
    setPresetId('');
  };

  return (
    <div
      style={{
        height: 38,
        background: 'linear-gradient(90deg, #1e1b4b, #172554)',
        borderBottom: '1px solid rgba(99, 102, 241, 0.3)',
        display: 'flex',
        alignItems: 'center',
        padding: '0 16px',
        gap: 12,
        fontSize: 12,
        color: '#c7d2fe',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#e0e7ff' }}>
        <SlidersHorizontal size={14} color="#818cf8" />
        <span>批量应用 (已选 {selectedRowIds.length} 行，留空=不改):</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>位置:</span>
        <select
          value={position}
          onChange={(e) => setPosition(e.target.value)}
          style={{ fontSize: 11, padding: '2px 6px', height: 26 }}
        >
          <option value="">不改</option>
          <option value="top">长视频在上</option>
          <option value="bottom">长视频在下</option>
        </select>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span>长取景Y%:</span>
        <input
          placeholder="0-100"
          value={longFocusY}
          onChange={(e) => setLongFocusY(e.target.value)}
          style={{ width: 50, fontSize: 11, padding: '2px 6px', height: 24 }}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span>短取景Y%:</span>
        <input
          placeholder="0-100"
          value={shortFocusY}
          onChange={(e) => setShortFocusY(e.target.value)}
          style={{ width: 50, fontSize: 11, padding: '2px 6px', height: 24 }}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span>长音量:</span>
        <input
          placeholder="1=100%"
          value={longVolume}
          onChange={(e) => setLongVolume(e.target.value)}
          style={{ width: 50, fontSize: 11, padding: '2px 6px', height: 24 }}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span>开场音量:</span>
        <input
          placeholder="1=100%"
          value={shortIntroVolume}
          onChange={(e) => setShortIntroVolume(e.target.value)}
          style={{ width: 50, fontSize: 11, padding: '2px 6px', height: 24 }}
          title="前置开场口播原声音量 (默认 1.0=100% 有声音)"
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span>正片副音量:</span>
        <input
          placeholder="0=静音"
          value={shortVolume}
          onChange={(e) => setShortVolume(e.target.value)}
          style={{ width: 50, fontSize: 11, padding: '2px 6px', height: 24 }}
          title="正片循环/后续副视频音量 (默认 0=静音)"
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span>循环:</span>
        <select
          value={shortLoopMode}
          onChange={(e) => setShortLoopMode(e.target.value)}
          style={{ fontSize: 11, padding: '2px 6px', height: 26, maxWidth: 135 }}
          title="批量修改所选行的副视频循环模式"
        >
          <option value="">不改</option>
          <option value="forward">▶️ 常规正向</option>
          <option value="pingpong">🪃 往返乒乓(0跳帧)</option>
        </select>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span>预设:</span>
        <select
          value={presetId}
          onChange={(e) => setPresetId(e.target.value)}
          style={{ fontSize: 11, padding: '2px 6px', height: 26, maxWidth: 120 }}
        >
          <option value="">不改</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <button
        onClick={handleApply}
        className="primary"
        style={{ padding: '3px 10px', fontSize: 11, height: 26 }}
      >
        <Check size={13} />
        <span>应用到勾选行</span>
      </button>
    </div>
  );
};
