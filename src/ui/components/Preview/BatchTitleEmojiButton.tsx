import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Smile, Sparkles, Eraser } from 'lucide-react';
import { useStore } from '../../store/index.js';
import type { Row } from '../../../shared/types.js';
import type { TitleEmojiDensity, TitleEmojiPosition } from '../../../shared/title-emoji.js';

const PANEL_WIDTH = 304;

export interface BatchTitleEmojiButtonProps {
  rows: Row[];
  selectedRowIds: string[];
}

/**
 * 多卡审核顶栏「✨ 批量配 Emoji」智能语义控制器（方案 A）：
 * - 按标题情绪与话题关键词（感动/哭泣、警示/禁止、祷告/祝福、争议/疑问、喝酒/婚姻/教会等）自动匹配欧美爆款多表情叠加
 * - 同类多套随机轮换，再次点击自动替换旧表情不堆叠
 * - 支持 1~2个 / 2~3个 叠加密度、仅结尾 / 开头+结尾、🎄 圣诞模式开关、一键清空标题 Emoji
 */
export const BatchTitleEmojiButton: React.FC<BatchTitleEmojiButtonProps> = ({ rows, selectedRowIds }) => {
  const batchApplyTitleEmojis = useStore((s) => s.batchApplyTitleEmojis);
  const batchStripTitleEmojis = useStore((s) => s.batchStripTitleEmojis);

  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<TitleEmojiPosition>('end');
  const [density, setDensity] = useState<TitleEmojiDensity>('compact');
  const [christmasMode, setChristmasMode] = useState<boolean>(false);
  const [tip, setTip] = useState<string>('');
  const [panelPos, setPanelPos] = useState<{ left: number; top: number }>({ left: 12, top: 64 });

  const hostRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const tipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePanelPosition = useCallback(() => {
    const el = hostRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 10;
    const left = Math.max(pad, Math.min(vw - PANEL_WIDTH - pad, rect.left));
    const top = Math.max(pad, Math.min(vh - 280, rect.bottom + 6));
    setPanelPos({ left, top });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePanelPosition();
  }, [open, updatePanelPosition]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (hostRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => updatePanelPosition();
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('resize', onResize);
    };
  }, [open, updatePanelPosition]);

  useEffect(() => {
    return () => {
      if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    };
  }, []);

  const targetCount = selectedRowIds.length > 0 ? selectedRowIds.length : rows.length;
  const scopeLabel = selectedRowIds.length > 0 ? `已选 ${selectedRowIds.length} 条` : `本批全部 ${rows.length} 条`;

  const flashTip = (msg: string) => {
    setTip(msg);
    if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    tipTimerRef.current = setTimeout(() => setTip(''), 3500);
  };

  const handleApply = () => {
    const res = batchApplyTitleEmojis({
      position,
      density,
      christmasMode,
      rowIds: selectedRowIds.length > 0 ? selectedRowIds : undefined,
    });
    const suffix = res.skippedLocked > 0 ? `（跳过${res.skippedLocked}锁定）` : '';
    flashTip(res.updatedRows > 0 ? `已配 ${res.updatedRows} 条 Emoji${suffix}` : `无可更新标题${suffix}`);
    setOpen(false);
  };

  const handleStrip = () => {
    const res = batchStripTitleEmojis(selectedRowIds.length > 0 ? selectedRowIds : undefined);
    const suffix = res.skippedLocked > 0 ? `（跳过${res.skippedLocked}锁定）` : '';
    flashTip(res.updatedRows > 0 ? `已清除 ${res.updatedRows} 条 Emoji${suffix}` : `未检测到标题 Emoji${suffix}`);
    setOpen(false);
  };

  return (
    <div ref={hostRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="ghost"
        style={{
          height: 24,
          padding: '0 8px',
          borderRadius: 4,
          background: open ? 'rgba(245, 158, 11, 0.28)' : 'rgba(245, 158, 11, 0.14)',
          border: '1px solid rgba(245, 158, 11, 0.4)',
          color: '#fbbf24',
          fontSize: 10.5,
          fontWeight: 700,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
        title="按标题情绪与话题自动批量匹配欧美爆款多 Emoji 叠加（如 😭💔 / 🙏🔥 / ⚠️😳）"
      >
        <Smile size={11} />
        <span>{tip || '批量配Emoji'}</span>
        <ChevronDown size={10} style={{ opacity: 0.75 }} />
      </button>

      {open && (
        <div
          ref={popoverRef}
          style={{
            position: 'fixed',
            left: panelPos.left,
            top: panelPos.top,
            width: PANEL_WIDTH,
            zIndex: 1200,
            background: '#0f1629',
            border: '1px solid rgba(245, 158, 11, 0.45)',
            borderRadius: 10,
            boxShadow: '0 14px 36px rgba(0, 0, 0, 0.65)',
            padding: 12,
            color: '#e2e8f0',
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontWeight: 700, color: '#fbbf24', fontSize: 12 }}>✨ 智能语义批量配 Emoji</span>
            <span style={{ fontSize: 10.5, color: '#94a3b8' }}>{scopeLabel}</span>
          </div>

          <div
            style={{
              fontSize: 10.5,
              color: '#94a3b8',
              lineHeight: 1.45,
              background: '#0a0f1f',
              border: '1px solid #1e2845',
              borderRadius: 6,
              padding: '6px 8px',
              marginBottom: 10,
            }}
          >
            自动识别标题情绪并轮换匹配：流泪/感动 <b style={{ color: '#e2e8f0' }}>😭💔</b>、警示/禁止{' '}
            <b style={{ color: '#e2e8f0' }}>⚠️😳</b>、祷告/祝福 <b style={{ color: '#e2e8f0' }}>🙏✨</b>、揭秘/疑问{' '}
            <b style={{ color: '#e2e8f0' }}>🤯📖</b>、喝酒/婚姻等话题专属表情。
          </div>

          {/* 叠加密度 */}
          <div style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 4 }}>表情叠加数量</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button
                type="button"
                onClick={() => setDensity('compact')}
                style={{
                  height: 28,
                  borderRadius: 5,
                  border: density === 'compact' ? '1px solid #fbbf24' : '1px solid #263150',
                  background: density === 'compact' ? 'rgba(245, 158, 11, 0.22)' : '#141c33',
                  color: density === 'compact' ? '#fef3c7' : '#cbd5e1',
                  fontSize: 11,
                  fontWeight: density === 'compact' ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                克制双叠 (😭💔)
              </button>
              <button
                type="button"
                onClick={() => setDensity('viral')}
                style={{
                  height: 28,
                  borderRadius: 5,
                  border: density === 'viral' ? '1px solid #fbbf24' : '1px solid #263150',
                  background: density === 'viral' ? 'rgba(245, 158, 11, 0.22)' : '#141c33',
                  color: density === 'viral' ? '#fef3c7' : '#cbd5e1',
                  fontSize: 11,
                  fontWeight: density === 'viral' ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                爆款三叠 (😭💔🙏)
              </button>
            </div>
          </div>

          {/* 放置位置 */}
          <div style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 4 }}>放置位置</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button
                type="button"
                onClick={() => setPosition('end')}
                style={{
                  height: 28,
                  borderRadius: 5,
                  border: position === 'end' ? '1px solid #38bdf8' : '1px solid #263150',
                  background: position === 'end' ? 'rgba(56, 189, 248, 0.2)' : '#141c33',
                  color: position === 'end' ? '#e0f2fe' : '#cbd5e1',
                  fontSize: 11,
                  fontWeight: position === 'end' ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                仅标题末尾（推荐）
              </button>
              <button
                type="button"
                onClick={() => setPosition('both')}
                style={{
                  height: 28,
                  borderRadius: 5,
                  border: position === 'both' ? '1px solid #38bdf8' : '1px solid #263150',
                  background: position === 'both' ? 'rgba(56, 189, 248, 0.2)' : '#141c33',
                  color: position === 'both' ? '#e0f2fe' : '#cbd5e1',
                  fontSize: 11,
                  fontWeight: position === 'both' ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                开头 + 结尾呼应
              </button>
            </div>
          </div>

          {/* 圣诞氛围开关 */}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              cursor: 'pointer',
              padding: '6px 8px',
              borderRadius: 6,
              background: christmasMode ? 'rgba(220, 38, 38, 0.14)' : '#121a30',
              border: christmasMode ? '1px solid rgba(248, 113, 113, 0.45)' : '1px solid #232f50',
              marginBottom: 10,
              fontSize: 11,
              color: christmasMode ? '#fecaca' : '#cbd5e1',
            }}
          >
            <input
              type="checkbox"
              checked={christmasMode}
              onChange={(e) => setChristmasMode(e.target.checked)}
            />
            <span>🎄 融入圣诞氛围（混入 🎄✨🎁，不含圣诞老人）</span>
          </label>

          {/* 操作按钮 */}
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              disabled={targetCount === 0}
              onClick={handleApply}
              style={{
                flex: 1,
                height: 30,
                borderRadius: 6,
                border: '1px solid rgba(251, 191, 36, 0.55)',
                background: 'linear-gradient(135deg, #d97706, #f59e0b)',
                color: '#111827',
                fontSize: 12,
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                cursor: targetCount > 0 ? 'pointer' : 'not-allowed',
                opacity: targetCount > 0 ? 1 : 0.5,
              }}
            >
              <Sparkles size={12} />
              <span>一键配好 ({scopeLabel})</span>
            </button>
            <button
              type="button"
              disabled={targetCount === 0}
              onClick={handleStrip}
              title="清除目标范围内所有标题首尾的 Emoji"
              style={{
                height: 30,
                padding: '0 10px',
                borderRadius: 6,
                border: '1px solid #334155',
                background: '#131b30',
                color: '#fca5a5',
                fontSize: 11,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: targetCount > 0 ? 'pointer' : 'not-allowed',
              }}
            >
              <Eraser size={11} />
              <span>清空</span>
            </button>
          </div>

          <div style={{ marginTop: 6, fontSize: 10, color: '#64748b' }}>
            再次点击会自动替换旧表情不堆叠；自动跳过已锁定 🔒 任务，支持 Ctrl+Z 撤销。
          </div>
        </div>
      )}
    </div>
  );
};
