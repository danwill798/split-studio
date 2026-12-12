import React, { useState, useMemo, useEffect } from 'react';
import { ALL_FONTS, FONT_CATEGORY_GROUPS, FontItem } from '../../../shared/fonts.js';
import { X, Search, Check, Sparkles, SlidersHorizontal, Type, RotateCcw } from 'lucide-react';

export interface FontPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentFamily: string;
  onSelect: (font: FontItem) => void;
  sampleText?: string;
}

export const FontPickerModal: React.FC<FontPickerModalProps> = ({
  isOpen,
  onClose,
  currentFamily,
  onSelect,
  sampleText,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [previewText, setPreviewText] = useState(sampleText || '4 Habits That Will Help You Draw Closer to God');
  const [previewSize, setPreviewSize] = useState(30);

  useEffect(() => {
    if (sampleText) {
      setPreviewText(sampleText);
    }
  }, [sampleText]);

  // 快捷键 Esc 关闭
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // 智能模糊过滤
  const filteredFonts = useMemo(() => {
    const s = search.trim().toLowerCase();
    return ALL_FONTS.filter((f) => {
      // 分类筛选
      if (category !== 'all' && f.category !== category) {
        return false;
      }
      // 搜索筛选
      if (!s) return true;
      return (
        f.family.toLowerCase().includes(s) ||
        f.label.toLowerCase().includes(s) ||
        f.value.toLowerCase().includes(s)
      );
    });
  }, [search, category]);

  if (!isOpen) return null;

  // 判断是否与当前字体匹配 (支持精准与别名模糊识别)
  const isFontActive = (f: FontItem) => {
    if (!currentFamily) return false;
    const cleanCur = currentFamily.replace(/['"]/g, '').toLowerCase();
    const cleanFam = f.family.toLowerCase();
    const cleanVal = f.value.replace(/['"]/g, '').toLowerCase();
    return cleanCur === cleanVal || cleanCur === cleanFam || cleanCur.includes(cleanFam);
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999999,
        background: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '95vw',
          maxWidth: 960,
          height: '88vh',
          maxHeight: 740,
          background: '#141424',
          border: '1px solid #28284e',
          borderRadius: 12,
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#e2e8f0',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部标题栏 */}
        <div
          style={{
            padding: '12px 18px',
            background: '#191932',
            borderBottom: '1px solid #222244',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 6,
                background: 'linear-gradient(135deg, #38bdf8, #818cf8)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              <Type size={16} />
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>
                🔤 字体库与排版字形 (VideoKit 级全量字体)
              </div>
              <div style={{ fontSize: 10, color: '#94a3b8' }}>
                点击任意字体卡片即刻应用 · 实时同步渲染预览与导出
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="ghost"
            style={{
              padding: '4px 8px',
              border: 'none',
              background: 'transparent',
              color: '#888',
              cursor: 'pointer',
              fontSize: 14,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* 搜索与实时预览设置栏 */}
        <div
          style={{
            padding: '12px 18px',
            background: '#16162c',
            borderBottom: '1px solid #222244',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {/* 搜索框 */}
            <div style={{ flex: 1, position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#64748b',
                }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="🔍 搜索字体名/风格，如：Impact、Anton、粗黑、电影、手写、思源..."
                style={{
                  width: '100%',
                  padding: '7px 30px 7px 32px',
                  fontSize: 12,
                  background: '#0e0e1a',
                  border: '1px solid #2d2d56',
                  borderRadius: 6,
                  color: '#fff',
                  boxSizing: 'border-box',
                  outline: 'none',
                }}
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: '#888',
                    cursor: 'pointer',
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* 实时预览文案输入框 */}
            <div style={{ flex: 1.2, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, color: '#94a3b8', whiteSpace: 'nowrap' }}>预览文案:</span>
              <input
                type="text"
                value={previewText}
                onChange={(e) => setPreviewText(e.target.value)}
                placeholder="输入想要预览的文案内容..."
                style={{
                  flex: 1,
                  padding: '7px 10px',
                  fontSize: 12,
                  background: '#0e0e1a',
                  border: '1px solid #2d2d56',
                  borderRadius: 6,
                  color: '#fcd34d',
                  boxSizing: 'border-box',
                  outline: 'none',
                }}
              />
              <button
                onClick={() => setPreviewText('4 Habits That Will Help You Draw Closer to God')}
                className="ghost"
                style={{ padding: '6px 8px', fontSize: 10, color: '#38bdf8' }}
                title="重置为默认爆款标题"
              >
                <RotateCcw size={12} />
              </button>
            </div>

            {/* 预览字号大小 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, color: '#94a3b8', whiteSpace: 'nowrap' }}>字号:</span>
              <input
                type="range"
                min={20}
                max={48}
                value={previewSize}
                onChange={(e) => setPreviewSize(Number(e.target.value))}
                style={{ width: 80, accentColor: '#38bdf8' }}
              />
              <span style={{ fontSize: 10, color: '#38bdf8', minWidth: 26 }}>{previewSize}px</span>
            </div>
          </div>

          {/* 分类标签切换栏 */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              onClick={() => setCategory('all')}
              style={{
                padding: '3px 10px',
                fontSize: 11,
                fontWeight: category === 'all' ? 700 : 500,
                borderRadius: 4,
                cursor: 'pointer',
                border: category === 'all' ? '1px solid #38bdf8' : '1px solid #26264c',
                background: category === 'all' ? 'rgba(56, 189, 248, 0.18)' : '#0e0e1c',
                color: category === 'all' ? '#38bdf8' : '#94a3b8',
                transition: 'all 0.15s ease',
              }}
            >
              🌟 全部字体 ({ALL_FONTS.length})
            </button>
            {FONT_CATEGORY_GROUPS.map((grp) => {
              const isActive = category === grp.id;
              const count = ALL_FONTS.filter((f) => f.category === grp.id).length;
              return (
                <button
                  key={grp.id}
                  onClick={() => setCategory(grp.id)}
                  style={{
                    padding: '3px 10px',
                    fontSize: 11,
                    fontWeight: isActive ? 700 : 500,
                    borderRadius: 4,
                    cursor: 'pointer',
                    border: isActive ? '1px solid #a855f7' : '1px solid #26264c',
                    background: isActive ? 'rgba(168, 85, 247, 0.18)' : '#0e0e1c',
                    color: isActive ? '#c084fc' : '#94a3b8',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {grp.title} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {/* 字体卡片预览滚动区 */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 16,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
            gap: 12,
            background: '#0f0f1c',
          }}
        >
          {filteredFonts.length === 0 ? (
            <div
              style={{
                gridColumn: '1 / -1',
                textAlign: 'center',
                padding: '60px 0',
                color: '#64748b',
                fontSize: 13,
              }}
            >
              🔍 未找到匹配「{search}」的字体，请尝试搜索其他英文/中文关键词
            </div>
          ) : (
            filteredFonts.map((font) => {
              const active = isFontActive(font);
              return (
                <div
                  key={font.family}
                  onClick={() => {
                    onSelect(font);
                    onClose();
                  }}
                  style={{
                    background: active ? '#1a1d36' : '#141426',
                    border: active ? '2px solid #38bdf8' : '1px solid #25254a',
                    borderRadius: 8,
                    padding: 12,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: 120,
                    boxShadow: active
                      ? '0 0 16px rgba(56, 189, 248, 0.35)'
                      : '0 4px 12px rgba(0,0,0,0.25)',
                    transition: 'all 0.15s ease',
                    position: 'relative',
                  }}
                  onMouseEnter={(e) => {
                    if (!active) {
                      e.currentTarget.style.borderColor = '#38bdf8';
                      e.currentTarget.style.transform = 'translateY(-2px)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!active) {
                      e.currentTarget.style.borderColor = '#25254a';
                      e.currentTarget.style.transform = 'translateY(0)';
                    }
                  }}
                >
                  {/* 字体顶部信息 */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                      borderBottom: '1px solid rgba(255,255,255,0.06)',
                      paddingBottom: 6,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: active ? '#38bdf8' : '#fff',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {font.label}
                      </span>
                    </div>

                    {active && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          padding: '1px 6px',
                          borderRadius: 4,
                          background: 'rgba(16, 185, 129, 0.2)',
                          color: '#34d399',
                          border: '1px solid rgba(16, 185, 129, 0.4)',
                          fontSize: 10,
                          fontWeight: 700,
                          flexShrink: 0,
                        }}
                      >
                        <Check size={11} />
                        <span>当前使用</span>
                      </span>
                    )}
                  </div>

                  {/* 核心排版视觉预览区 */}
                  <div
                    style={{
                      fontFamily: font.value,
                      fontSize: `${previewSize}px`,
                      fontWeight: 400,
                      fontSynthesis: 'style',
                      color: active ? '#fcd34d' : '#f1f5f9',
                      lineHeight: 1.25,
                      wordBreak: 'break-word',
                      margin: 'auto 0',
                      padding: '6px 0',
                      textAlign: 'center',
                      userSelect: 'none',
                    }}
                  >
                    {previewText}
                  </div>

                  {/* 底部代码标注 */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 9.5,
                      color: '#64748b',
                      marginTop: 6,
                      paddingTop: 6,
                      borderTop: '1px solid rgba(255,255,255,0.04)',
                    }}
                  >
                    <span>家族: {font.family}</span>
                    <span style={{ textTransform: 'uppercase', color: '#94a3b8' }}>{font.category}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 底部状态栏 */}
        <div
          style={{
            padding: '10px 18px',
            background: '#16162c',
            borderTop: '1px solid #222244',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11,
            color: '#94a3b8',
          }}
        >
          <span>共找到 {filteredFonts.length} 款匹配字体</span>
          <button
            onClick={onClose}
            className="ghost"
            style={{
              padding: '4px 14px',
              fontSize: 11,
              border: '1px solid #3b3b68',
              borderRadius: 4,
              color: '#e2e8f0',
              cursor: 'pointer',
            }}
          >
            完成关闭
          </button>
        </div>
      </div>
    </div>
  );
};
