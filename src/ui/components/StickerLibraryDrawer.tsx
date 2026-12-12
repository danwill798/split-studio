import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, Sparkles } from 'lucide-react';
import { BUILTIN_STICKERS } from '../../shared/stickers.js';
import * as api from '../api/index.js';
import { LocalAssetLibrary } from './LocalAssetLibrary.js';

export interface StickerMediaPayload {
  name: string;
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  defaultW: number;
  defaultH: number;
  defaultX?: number;
  defaultY?: number;
  defaultEnd?: number | null;
  defaultFadeOut?: number;
  isAnimated?: boolean;
}

export interface StickerLibraryDrawerProps {
  addedStickerTip: string;
  onAddSticker: (payload: StickerMediaPayload) => void;
  onClose: () => void;
}

type LibraryTab = 'local' | 'fluent' | 'fluent-anim' | 'iconify' | 'builtin';

const SOURCE_TABS: Array<{ id: LibraryTab; label: string; title: string }> = [
  { id: 'local', label: '📁 我的素材', title: '挂载本地文件夹，常用贴纸 / 角标 / 透明视频一键调用（所有项目共享）' },
  { id: 'fluent', label: '😀 Fluent', title: '微软 Fluent Emoji（MIT 协议 · 免署名商用 · 离线可用 · 3100+ 款）' },
  { id: 'fluent-anim', label: '✨ 动态表情', title: '微软 Fluent 官方 3D 透明动态表情（MIT 协议 · 免费商用免署名）' },
  { id: 'iconify', label: '🎨 开源图标', title: 'Iconify 开源白名单图标搜索（仅限 MIT / ISC / Apache-2.0 免署名集合）' },
  { id: 'builtin', label: '🏹 内置动效', title: '内置 3D 箭头 / 爆闪警报 / 点赞 / 社交贴纸（自研零版权）' },
];

const TAB_STORAGE_KEY = 'split-studio:sticker-drawer-tab';

const FLUENT_ANIM_CATEGORIES = [
  { key: 'all', label: '全部' },
  { key: 'emotion', label: '😭 情绪' },
  { key: 'faith', label: '🙏 祈祷爱心' },
  { key: 'gesture', label: '👏 手势' },
  { key: 'alert', label: '🔥 警示热点' },
] as const;

const ICONIFY_PREFIX_FILTERS = [
  { key: 'all', label: '全部白名单' },
  { key: 'fluent-emoji', label: 'Fluent' },
  { key: 'fluent-emoji-flat', label: 'Fluent扁平' },
  { key: 'noto', label: 'Noto' },
  { key: 'lucide', label: 'Lucide' },
  { key: 'ph', label: 'Phosphor' },
  { key: 'tabler', label: 'Tabler' },
] as const;

const BUILTIN_CATEGORIES = [
  { key: 'all', label: '全部' },
  { key: 'christmas', label: '🎄 圣诞信仰' },
  { key: 'arrow', label: '🏹 动态与3D箭头' },
  { key: 'alert', label: '🚨 爆闪警示' },
  { key: 'reaction', label: '❤️ 互动点赞' },
  { key: 'social', label: '📱 社交号码' },
] as const;

function formatIconShortName(rawName: string): string {
  return rawName
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export const StickerLibraryDrawer: React.FC<StickerLibraryDrawerProps> = ({
  addedStickerTip,
  onAddSticker,
  onClose,
}) => {
  const [activeTab, setActiveTabRaw] = useState<LibraryTab>(() => {
    try {
      const saved = localStorage.getItem(TAB_STORAGE_KEY);
      if (saved === 'noto-anim') return 'fluent-anim';
      if (saved && SOURCE_TABS.some((t) => t.id === saved)) return saved as LibraryTab;
    } catch {
      // ignore
    }
    return 'fluent';
  });
  // 记住上次停留的页签：常用「我的素材」的用户下次打开直接就是自己的素材
  const setActiveTab = (tab: LibraryTab) => {
    setActiveTabRaw(tab);
    try {
      localStorage.setItem(TAB_STORAGE_KEY, tab);
    } catch {
      // ignore
    }
  };
  const [query, setQuery] = useState('');
  const [fluentAnimCategory, setFluentAnimCategory] = useState<string>('all');
  const [iconifyPrefix, setIconifyPrefix] = useState<string>('all');
  const [builtinCategory, setBuiltinCategory] = useState<string>('all');

  const [fluentItems, setFluentItems] = useState<api.FluentEmojiSearchItem[]>([]);
  const [fluentTotal, setFluentTotal] = useState(0);
  const [fluentAnimItems, setFluentAnimItems] = useState<api.FluentAnimatedSearchItem[]>([]);
  const [hoveredAnimId, setHoveredAnimId] = useState<string | null>(null);
  const [animFailedIds, setAnimFailedIds] = useState<Record<string, boolean>>({});
  const hoverTimerRef = useRef<number | null>(null);
  const [iconifyItems, setIconifyItems] = useState<api.IconifySearchItem[]>([]);
  const [iconifyOffline, setIconifyOffline] = useState(false);

  const [loadingList, setLoadingList] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  // 拉取 Fluent Emoji（纯本地离线 JSON）
  useEffect(() => {
    if (activeTab !== 'fluent') return;
    let cancelled = false;
    setLoadingList(true);
    setErrorMsg('');
    const timer = setTimeout(async () => {
      try {
        const res = await api.searchFluentEmojis(query, 64);
        if (!cancelled) {
          setFluentItems(res.items);
          setFluentTotal(res.total);
        }
      } catch (err) {
        if (!cancelled) setErrorMsg(`加载 Fluent 表情失败：${(err as Error).message}`);
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }, query ? 120 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeTab, query]);

  // 拉取微软 Fluent Animated Emoji 列表（MIT 协议）
  useEffect(() => {
    if (activeTab !== 'fluent-anim') return;
    let cancelled = false;
    setLoadingList(true);
    setErrorMsg('');
    const timer = setTimeout(async () => {
      try {
        const res = await api.listFluentAnimatedEmojis(query, fluentAnimCategory);
        if (!cancelled) {
          setFluentAnimItems(res.items);
        }
      } catch (err) {
        if (!cancelled) setErrorMsg(`加载动态表情列表失败：${(err as Error).message}`);
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }, query ? 120 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeTab, query, fluentAnimCategory]);

  // 拉取 Iconify 白名单图标（防抖 + 离线自动降级 Fluent）
  useEffect(() => {
    if (activeTab !== 'iconify') return;
    let cancelled = false;
    setLoadingList(true);
    setErrorMsg('');
    const timer = setTimeout(async () => {
      try {
        const res = await api.searchIconifyIcons(query, iconifyPrefix, 48);
        if (!cancelled) {
          setIconifyItems(res.items);
          setIconifyOffline(res.offlineFallback);
        }
      } catch (err) {
        if (!cancelled) setErrorMsg(`搜索开源图标失败：${(err as Error).message}`);
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }, query ? 260 : 50);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeTab, query, iconifyPrefix]);

  // 过滤内置动效贴纸
  const filteredBuiltin = useMemo(() => {
    return BUILTIN_STICKERS.filter((s) => {
      if (builtinCategory !== 'all' && s.category !== builtinCategory) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.shortName.toLowerCase().includes(q) ||
          Boolean(s.badge && s.badge.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [builtinCategory, query]);

  const handlePickFluent = async (name: string) => {
    if (busyKey) return;
    setBusyKey(`fluent:${name}`);
    setErrorMsg('');
    try {
      const mat = await api.materializeFluentEmoji(name);
      onAddSticker({
        name: formatIconShortName(name),
        src: mat.src,
        naturalWidth: mat.width,
        naturalHeight: mat.height,
        defaultW: 220,
        defaultH: 220,
      });
    } catch (err) {
      setErrorMsg(`添加表情失败：${(err as Error).message}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handlePickFluentAnim = async (item: api.FluentAnimatedSearchItem) => {
    if (busyKey) return;
    setBusyKey(`fluent-anim:${item.id}`);
    setErrorMsg('');
    try {
      const mat = await api.materializeFluentAnimatedEmoji(item.id);
      setFluentAnimItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, cached: true } : it))
      );
      setAnimFailedIds((prev) => {
        if (!prev[item.id]) return prev;
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      onAddSticker({
        name: `${item.zhName} ${item.emoji}`,
        src: mat.src,
        naturalWidth: mat.width,
        naturalHeight: mat.height,
        defaultW: 240,
        defaultH: 240,
        isAnimated: true,
      });
    } catch (err) {
      setErrorMsg(`下载/缓存动图失败（请检查网络）：${(err as Error).message}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handlePickIconify = async (item: api.IconifySearchItem) => {
    if (busyKey) return;
    setBusyKey(`iconify:${item.id}`);
    setErrorMsg('');
    try {
      const mat = await api.materializeIconifyIcon(item.id);
      onAddSticker({
        name: formatIconShortName(item.name),
        src: mat.src,
        naturalWidth: mat.width,
        naturalHeight: mat.height,
        defaultW: 200,
        defaultH: 200,
      });
    } catch (err) {
      setErrorMsg(`缓存开源图标失败：${(err as Error).message}`);
    } finally {
      setBusyKey(null);
    }
  };

  const countLabel =
    activeTab === 'local'
      ? '本地挂载 · 全项目共享'
      : activeTab === 'fluent'
      ? query.trim()
        ? `匹配 ${fluentTotal} 款`
        : `${fluentTotal} 款可离线使用`
      : activeTab === 'fluent-anim'
      ? `${fluentAnimItems.length} 款 MIT 透明动图`
      : activeTab === 'iconify'
      ? `${iconifyItems.length} 款结果`
      : `${filteredBuiltin.length} 款内置`;

  return (
    <div
      style={{
        padding: '10px 12px',
        background: '#0d0d1e',
        border: '1px solid rgba(249, 115, 22, 0.35)',
        borderRadius: 8,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
      }}
    >
      {/* 标题栏 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#ffedd5', display: 'flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={13} color="#f97316" />
            <span>免版权表情与素材库</span>
          </span>
          <span style={{ fontSize: 10, color: '#94a3b8', whiteSpace: 'nowrap' }}>({countLabel})</span>
          {addedStickerTip && (
            <span style={{ fontSize: 10, color: '#4ade80', fontWeight: 600, whiteSpace: 'nowrap' }}>
              {addedStickerTip}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="vk-layer-act-btn"
          title="关闭素材库"
          style={{ color: '#94a3b8', fontSize: 12 }}
        >
          ✕
        </button>
      </div>

      {/* 4 大素材源页签 */}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${SOURCE_TABS.length}, 1fr)`, gap: 4 }}>
        {SOURCE_TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              title={t.title}
              style={{
                padding: '4px 3px',
                fontSize: 10,
                fontWeight: active ? 700 : 500,
                borderRadius: 5,
                border: active ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.08)',
                background: active ? 'rgba(56, 189, 248, 0.16)' : 'rgba(255,255,255,0.03)',
                color: active ? '#e0f2fe' : '#94a3b8',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 子分类/合集筛选条 */}
      {activeTab === 'fluent-anim' && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {FLUENT_ANIM_CATEGORIES.map((c) => {
            const isActive = fluentAnimCategory === c.key;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => setFluentAnimCategory(c.key)}
                style={{
                  padding: '2px 7px',
                  fontSize: 10,
                  fontWeight: isActive ? 600 : 400,
                  borderRadius: 4,
                  border: isActive ? '1px solid #f97316' : '1px solid rgba(255,255,255,0.08)',
                  background: isActive ? 'rgba(249, 115, 22, 0.22)' : 'rgba(255,255,255,0.03)',
                  color: isActive ? '#ffedd5' : '#94a3b8',
                  cursor: 'pointer',
                }}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      )}

      {activeTab === 'iconify' && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {ICONIFY_PREFIX_FILTERS.map((p) => {
            const isActive = iconifyPrefix === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setIconifyPrefix(p.key)}
                style={{
                  padding: '2px 7px',
                  fontSize: 10,
                  fontWeight: isActive ? 600 : 400,
                  borderRadius: 4,
                  border: isActive ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.08)',
                  background: isActive ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.03)',
                  color: isActive ? '#e0f2fe' : '#94a3b8',
                  cursor: 'pointer',
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      )}

      {activeTab === 'builtin' && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {BUILTIN_CATEGORIES.map((cat) => {
            const isActive = builtinCategory === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setBuiltinCategory(cat.key)}
                style={{
                  padding: '3px 8px',
                  fontSize: 10.5,
                  fontWeight: isActive ? 600 : 400,
                  borderRadius: 4,
                  border: isActive ? '1px solid #f97316' : '1px solid rgba(255,255,255,0.08)',
                  background: isActive ? 'rgba(249, 115, 22, 0.22)' : 'rgba(255,255,255,0.03)',
                  color: isActive ? '#ffedd5' : '#94a3b8',
                  cursor: 'pointer',
                }}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      )}

      {/* 中英文搜索框 */}
      <div style={{ position: 'relative' }}>
        <Search size={12} color="#64748b" style={{ position: 'absolute', left: 7, top: 6 }} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            activeTab === 'builtin'
              ? '搜索箭头、手势、警示、点赞...'
              : activeTab === 'local'
              ? '搜文件名或子文件夹名...'
              : '搜中英文关键词（如：哭、祈祷、爱心、火、赞、箭头）...'
          }
          style={{
            width: '100%',
            height: 24,
            padding: '0 22px 0 24px',
            fontSize: 11,
            background: 'rgba(0,0,0,0.3)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 4,
            color: '#e2e8f0',
            outline: 'none',
            boxSizing: 'border-box',
          }}
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            style={{
              position: 'absolute',
              right: 6,
              top: 4,
              background: 'none',
              border: 'none',
              color: '#64748b',
              cursor: 'pointer',
              fontSize: 11,
            }}
          >
            ✕
          </button>
        )}
      </div>

      {iconifyOffline && activeTab === 'iconify' && (
        <div style={{ fontSize: 10, color: '#fbbf24', padding: '3px 6px', borderRadius: 4, background: 'rgba(245, 158, 11, 0.12)' }}>
          当前无法访问 Iconify 在线接口，已自动切换为离线 Fluent 表情检索。
        </div>
      )}

      {errorMsg && (
        <div style={{ fontSize: 10.5, color: '#fca5a5', padding: '4px 6px', borderRadius: 4, background: 'rgba(239, 68, 68, 0.15)' }}>
          {errorMsg}
        </div>
      )}

      {/* 我的素材库（本地挂载） */}
      {activeTab === 'local' && <LocalAssetLibrary query={query} onAddSticker={onAddSticker} />}

      {/* 素材展示网格 */}
      {activeTab !== 'local' && (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: activeTab === 'builtin' ? 'repeat(3, 1fr)' : 'repeat(4, 1fr)',
          gap: 6,
          maxHeight: 280,
          overflowY: 'auto',
          paddingRight: 2,
        }}
      >
        {loadingList && (
          <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '18px 0', color: '#94a3b8', fontSize: 11 }}>
            <Loader2 size={15} className="spin" style={{ verticalAlign: 'middle', marginRight: 5 }} />
            正在检索素材...
          </div>
        )}

        {!loadingList && activeTab === 'fluent' && fluentItems.map((item) => {
          const isBusy = busyKey === `fluent:${item.name}`;
          return (
            <button
              key={item.name}
              type="button"
              disabled={Boolean(busyKey)}
              onClick={() => handlePickFluent(item.name)}
              title={`点击添加到画布：${formatIconShortName(item.name)} (MIT)`}
              style={{
                position: 'relative',
                minWidth: 0,
                padding: '6px 4px',
                background: isBusy ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255, 255, 255, 0.03)',
                border: isBusy ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.07)',
                borderRadius: 6,
                cursor: busyKey ? 'wait' : 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <img
                src={item.svgUrl}
                alt={item.name}
                loading="lazy"
                style={{ width: 40, height: 40, objectFit: 'contain', pointerEvents: 'none' }}
              />
              <span
                style={{
                  fontSize: 9.5,
                  color: '#cbd5e1',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '100%',
                }}
              >
                {item.name.replace(/-/g, ' ')}
              </span>
            </button>
          );
        })}

        {!loadingList && activeTab === 'fluent-anim' && fluentAnimItems.map((item) => {
          const isBusy = busyKey === `fluent-anim:${item.id}`;
          const showLiveAnim =
            !animFailedIds[item.id] && (item.cached || hoveredAnimId === item.id || isBusy);
          const imgSrc = showLiveAnim ? item.animPreviewUrl : item.staticPreviewUrl;
          return (
            <button
              key={item.id}
              type="button"
              disabled={Boolean(busyKey)}
              onClick={() => handlePickFluentAnim(item)}
              onMouseEnter={() => {
                if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
                hoverTimerRef.current = window.setTimeout(() => {
                  setHoveredAnimId(item.id);
                }, 220);
              }}
              onMouseLeave={() => {
                if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
                setHoveredAnimId((prev) => (prev === item.id ? null : prev));
              }}
              title={`点击缓存并添加到画布：${item.zhName} (${item.name} · 微软 Fluent MIT 透明动图，悬停可预览动画)`}
              style={{
                position: 'relative',
                minWidth: 0,
                padding: '6px 4px',
                background: isBusy ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255, 255, 255, 0.03)',
                border: isBusy ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.07)',
                borderRadius: 6,
                cursor: busyKey ? 'wait' : 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: 2,
                  right: 2,
                  fontSize: 8,
                  padding: '1px 3px',
                  borderRadius: 3,
                  background: item.cached ? 'rgba(16, 185, 129, 0.25)' : 'rgba(56, 189, 248, 0.22)',
                  color: item.cached ? '#6ee7b7' : '#bae6fd',
                  fontWeight: 700,
                }}
              >
                {item.cached ? '已存' : '动图'}
              </span>
              <img
                src={imgSrc}
                alt={item.zhName}
                loading="lazy"
                onLoad={() => {
                  if (showLiveAnim && !item.cached) {
                    setFluentAnimItems((prev) =>
                      prev.map((it) => (it.id === item.id ? { ...it, cached: true } : it))
                    );
                  }
                }}
                onError={() => {
                  if (showLiveAnim) {
                    setAnimFailedIds((prev) => ({ ...prev, [item.id]: true }));
                  }
                }}
                style={{ width: 42, height: 42, objectFit: 'contain', pointerEvents: 'none' }}
              />
              <span
                style={{
                  fontSize: 9.5,
                  color: '#cbd5e1',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '100%',
                }}
              >
                {item.zhName}
              </span>
            </button>
          );
        })}

        {!loadingList && activeTab === 'iconify' && iconifyItems.map((item) => {
          const isBusy = busyKey === `iconify:${item.id}`;
          return (
            <button
              key={item.id}
              type="button"
              disabled={Boolean(busyKey)}
              onClick={() => handlePickIconify(item)}
              title={`点击缓存并添加到画布：${item.id}`}
              style={{
                position: 'relative',
                minWidth: 0,
                padding: '6px 4px',
                background: isBusy ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255, 255, 255, 0.03)',
                border: isBusy ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.07)',
                borderRadius: 6,
                cursor: busyKey ? 'wait' : 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <img
                src={item.previewUrl}
                alt={item.name}
                loading="lazy"
                style={{ width: 40, height: 40, objectFit: 'contain', pointerEvents: 'none' }}
              />
              <span
                style={{
                  fontSize: 9.5,
                  color: '#cbd5e1',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '100%',
                }}
              >
                {item.name.replace(/-/g, ' ')}
              </span>
            </button>
          );
        })}

        {!loadingList && activeTab === 'builtin' && filteredBuiltin.map((sticker) => {
          const imgSrc = sticker.previewUrl || `/media?path=${encodeURIComponent(sticker.src)}`;
          return (
            <button
              key={sticker.id}
              type="button"
              onClick={() =>
                onAddSticker({
                  name: sticker.shortName,
                  src: sticker.src,
                  naturalWidth: sticker.naturalWidth,
                  naturalHeight: sticker.naturalHeight,
                  defaultW: sticker.defaultW,
                  defaultH: sticker.defaultH,
                  defaultX: sticker.defaultX,
                  defaultY: sticker.defaultY,
                  defaultEnd: sticker.defaultEnd,
                  defaultFadeOut: sticker.defaultFadeOut,
                  isAnimated: sticker.isAnimated,
                })
              }
              style={{
                position: 'relative',
                minWidth: 0,
                padding: '6px 4px 5px',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.07)',
                borderRadius: 6,
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
              }}
              title={`点击添加到画布：${sticker.name}`}
            >
              {sticker.badge && (
                <span
                  style={{
                    position: 'absolute',
                    top: 2,
                    right: 2,
                    fontSize: 8,
                    padding: '1px 3px',
                    borderRadius: 3,
                    background:
                      sticker.badge.includes('爆') || sticker.badge.includes('🔥')
                        ? 'linear-gradient(135deg, #ef4444, #f97316)'
                        : 'rgba(56, 189, 248, 0.25)',
                    color: '#ffffff',
                    fontWeight: 700,
                    lineHeight: 1,
                    pointerEvents: 'none',
                  }}
                >
                  {sticker.badge}
                </span>
              )}
              <img
                src={imgSrc}
                alt={sticker.shortName}
                style={{ width: 44, height: 44, objectFit: 'contain', pointerEvents: 'none' }}
                loading="lazy"
              />
              <span
                style={{
                  fontSize: 10,
                  color: '#cbd5e1',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '100%',
                  textAlign: 'center',
                }}
              >
                {sticker.shortName}
              </span>
            </button>
          );
        })}

        {!loadingList &&
          ((activeTab === 'fluent' && fluentItems.length === 0) ||
            (activeTab === 'fluent-anim' && fluentAnimItems.length === 0) ||
            (activeTab === 'iconify' && iconifyItems.length === 0) ||
            (activeTab === 'builtin' && filteredBuiltin.length === 0)) && (
            <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '18px 0', color: '#64748b', fontSize: 11 }}>
              未找到匹配的表情或图标，可换个中/英文关键词试试
            </div>
          )}
      </div>
      )}

      {/* 开源许可说明 */}
      <div style={{ fontSize: 9.5, color: '#64748b', lineHeight: 1.4, borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 5 }}>
        Fluent 静/动态表情 (MIT) · Iconify 白名单 (MIT/ISC/Apache-2.0) · 免费商用免署名 · 选用后自动缓存至本地
      </div>
    </div>
  );
};
