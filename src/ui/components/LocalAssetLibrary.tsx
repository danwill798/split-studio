import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FilePlus2, FolderOpen, FolderPlus, Loader2, Pin, RefreshCw, Upload, X } from 'lucide-react';
import * as api from '../api/index.js';
import type { StickerMediaPayload } from './StickerLibraryDrawer.js';

/**
 * 「我的素材库」：支持挂载本地文件夹，也支持直接拖拽或点击添加单个/多个本地文件
 * （全局保存在 settings.json，跨项目共享），点击缩略图即可作为覆层素材添加到当前画布。
 */

const IMG_EXTS = ['.png', '.apng', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'];
const VID_EXTS = ['.mp4', '.mov', '.webm', '.m4v', '.mkv'];
const ALL_EXTS = [...IMG_EXTS, ...VID_EXTS];
const PAGE_SIZE = 80;
const PINNED_TAB = '__files__';

interface AssetItem {
  path: string;
  name: string;
  /** 所属挂载目录；仅单文件收藏时为空字符串 */
  root: string;
  rel: string;
  isVideo: boolean;
  isGif: boolean;
  isPinned: boolean;
}

const extOf = (p: string) => {
  const m = /\.[^.\\/]+$/.exec(p);
  return m ? m[0].toLowerCase() : '';
};
const baseNameOf = (p: string) => p.split(/[\\/]/).pop() || p;
const mediaUrl = (p: string) => `/media?path=${encodeURIComponent(p)}`;
const normalizePath = (p: string) => p.trim().replace(/[\\/]+$/, '');
const pathKey = (p: string) => normalizePath(p).replace(/\//g, '\\').toLowerCase();

/** 进入可视区域才加载的缩略图（视频悬停预览播放） */
const AssetThumb: React.FC<{ item: AssetItem }> = ({ item }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  return (
    <div
      ref={hostRef}
      onMouseEnter={() => videoRef.current?.play().catch(() => {})}
      onMouseLeave={() => {
        const v = videoRef.current;
        if (v) {
          v.pause();
          v.currentTime = 0.3;
        }
      }}
      style={{
        width: '100%',
        aspectRatio: '1 / 1',
        borderRadius: 4,
        overflow: 'hidden',
        // 棋盘格底，透明素材一眼可辨
        background:
          'repeating-conic-gradient(rgba(255,255,255,0.06) 0% 25%, rgba(255,255,255,0.02) 0% 50%) 50% / 12px 12px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'auto',
      }}
    >
      {visible &&
        (item.isVideo ? (
          <video
            ref={videoRef}
            src={`${mediaUrl(item.path)}#t=0.3`}
            muted
            loop
            playsInline
            preload="metadata"
            style={{ width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }}
          />
        ) : (
          <img
            src={mediaUrl(item.path)}
            alt={item.name}
            loading="lazy"
            draggable={false}
            style={{ width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }}
          />
        ))}
    </div>
  );
};

export interface LocalAssetLibraryProps {
  query: string;
  onAddSticker: (payload: StickerMediaPayload) => void;
}

export const LocalAssetLibrary: React.FC<LocalAssetLibraryProps> = ({ query, onAddSticker }) => {
  const [folders, setFolders] = useState<string[]>([]);
  const [pinnedFiles, setPinnedFiles] = useState<string[]>([]);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [folderItems, setFolderItems] = useState<AssetItem[]>([]);
  const [activeRoot, setActiveRoot] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'image' | 'video'>('all');
  const [loading, setLoading] = useState(false);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusTip, setStatusTip] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [scanTick, setScanTick] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const dragCounterRef = useRef(0);
  const tipTimerRef = useRef<number | null>(null);

  const flashTip = (msg: string) => {
    setStatusTip(msg);
    if (tipTimerRef.current) window.clearTimeout(tipTimerRef.current);
    tipTimerRef.current = window.setTimeout(() => setStatusTip(''), 3000);
  };

  useEffect(() => {
    return () => {
      if (tipTimerRef.current) window.clearTimeout(tipTimerRef.current);
    };
  }, []);

  // 读取已挂载的文件夹与单独收藏的文件
  useEffect(() => {
    let cancelled = false;
    api
      .fetchSettings()
      .then((s) => {
        if (!cancelled) {
          setFolders(Array.isArray(s.assetLibraryFolders) ? s.assetLibraryFolders : []);
          setPinnedFiles(Array.isArray(s.assetLibraryFiles) ? s.assetLibraryFiles : []);
        }
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(`读取素材库配置失败：${(err as Error).message}`);
      })
      .finally(() => {
        if (!cancelled) setSettingsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 扫描所有挂载目录（递归子文件夹）
  useEffect(() => {
    if (!settingsLoaded) return;
    if (folders.length === 0) {
      setFolderItems([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    (async () => {
      const next: AssetItem[] = [];
      const seen = new Set<string>();
      for (const root of folders) {
        try {
          const res = await api.scanPaths([root], ALL_EXTS, true);
          const rootNorm = normalizePath(root);
          for (const p of res.allFiles) {
            const ext = extOf(p);
            const k = pathKey(p);
            if (!ALL_EXTS.includes(ext) || seen.has(k)) continue;
            seen.add(k);
            const rel = p.startsWith(rootNorm) ? p.slice(rootNorm.length).replace(/^[\\/]+/, '') : baseNameOf(p);
            next.push({
              path: p,
              name: baseNameOf(p),
              root,
              rel,
              isVideo: VID_EXTS.includes(ext),
              isGif: ext === '.gif' || ext === '.apng',
              isPinned: false,
            });
          }
        } catch {
          // 单个目录失败不影响其它目录
        }
      }
      if (!cancelled) {
        next.sort((a, b) => a.rel.localeCompare(b.rel, 'zh-CN', { numeric: true }));
        setFolderItems(next);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [folders, settingsLoaded, scanTick]);

  // 合并单文件收藏 + 文件夹扫描素材（单文件优先展示，按路径去重）
  const items = useMemo<AssetItem[]>(() => {
    const pinnedSet = new Set(pinnedFiles.map(pathKey));
    const folderByKey = new Map<string, AssetItem>();
    for (const it of folderItems) {
      folderByKey.set(pathKey(it.path), it);
    }

    const merged: AssetItem[] = [];
    const emitted = new Set<string>();

    for (const p of pinnedFiles) {
      const ext = extOf(p);
      const k = pathKey(p);
      if (!ALL_EXTS.includes(ext) || emitted.has(k)) continue;
      emitted.add(k);
      const fromFolder = folderByKey.get(k);
      merged.push({
        path: p,
        name: baseNameOf(p),
        root: fromFolder ? fromFolder.root : '',
        rel: fromFolder ? fromFolder.rel : baseNameOf(p),
        isVideo: VID_EXTS.includes(ext),
        isGif: ext === '.gif' || ext === '.apng',
        isPinned: true,
      });
    }

    for (const it of folderItems) {
      const k = pathKey(it.path);
      if (emitted.has(k)) continue;
      emitted.add(k);
      merged.push({ ...it, isPinned: pinnedSet.has(k) });
    }

    return merged;
  }, [pinnedFiles, folderItems]);

  useEffect(() => {
    setLimit(PAGE_SIZE);
  }, [query, activeRoot, typeFilter]);

  const persistLibrary = async (nextFolders: string[], nextFiles: string[]) => {
    setFolders(nextFolders);
    setPinnedFiles(nextFiles);
    try {
      await api.saveSettings({
        assetLibraryFolders: nextFolders,
        assetLibraryFiles: nextFiles,
      });
    } catch (err) {
      setErrorMsg(`保存素材库配置失败：${(err as Error).message}`);
    }
  };

  const mergeUniquePaths = (existing: string[], incoming: string[]) => {
    const out = [...existing];
    const seen = new Set(existing.map(pathKey));
    let added = 0;
    for (const raw of incoming) {
      const clean = normalizePath(raw);
      if (!clean) continue;
      const k = pathKey(clean);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(clean);
        added++;
      }
    }
    return { list: out, added };
  };

  const handleMount = async () => {
    setErrorMsg('');
    try {
      const picked = await api.pickFolders();
      if (!picked || picked.length === 0) return;
      const { list, added } = mergeUniquePaths(folders, picked);
      await persistLibrary(list, pinnedFiles);
      if (picked.length === 1) setActiveRoot(normalizePath(picked[0]));
      if (added > 0) flashTip(`已挂载 ${added} 个文件夹`);
    } catch (err) {
      setErrorMsg(`选择文件夹失败：${(err as Error).message}`);
    }
  };

  const handleAddFiles = async () => {
    setErrorMsg('');
    try {
      const picked = await api.pickFiles({
        kind: 'media',
        multiple: true,
        title: '添加图片 / GIF / 视频到我的素材库',
      });
      if (!picked || picked.length === 0) return;
      const valid = picked.filter((p) => ALL_EXTS.includes(extOf(p)));
      if (valid.length === 0) {
        setErrorMsg('所选文件不是支持的图片 / GIF / 视频格式');
        return;
      }
      const { list, added } = mergeUniquePaths(pinnedFiles, valid);
      await persistLibrary(folders, list);
      if (added > 0) {
        flashTip(`已添加 ${added} 个单文件素材`);
      } else {
        flashTip('所选素材已在素材库中');
      }
    } catch (err) {
      setErrorMsg(`选择文件失败：${(err as Error).message}`);
    }
  };

  const handleUnmount = async (root: string) => {
    if (activeRoot === root) setActiveRoot('all');
    await persistLibrary(
      folders.filter((f) => pathKey(f) !== pathKey(root)),
      pinnedFiles
    );
  };

  const handleRemovePinnedFile = async (filePath: string) => {
    const next = pinnedFiles.filter((f) => pathKey(f) !== pathKey(filePath));
    if (next.length === 0 && activeRoot === PINNED_TAB) setActiveRoot('all');
    await persistLibrary(folders, next);
  };

  // 支持直接拖拽单个/多个文件或文件夹到面板内
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setIsDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragOver(false);
    setErrorMsg('');

    try {
      const res = await api.extractDroppedMedia(e.dataTransfer, {
        exts: ALL_EXTS,
        hintDirs: folders,
      });

      // 优先使用后端精确区分的 mountedDirs / looseFiles；兼容旧版后端返回格式
      let droppedDirs: string[] = [];
      let droppedFiles: string[] = [];
      const hasExplicitSplit =
        (Array.isArray(res.mountedDirs) && res.mountedDirs.length > 0) ||
        (Array.isArray(res.looseFiles) && res.looseFiles.length > 0);

      if (hasExplicitSplit) {
        droppedDirs = res.mountedDirs || [];
        droppedFiles = (res.looseFiles || []).filter((p) => ALL_EXTS.includes(extOf(p)));
      } else {
        for (const fg of res.folders || []) {
          if (/\(选定\d+个\)$/.test(fg.folderName)) {
            droppedFiles.push(...fg.files.filter((p) => ALL_EXTS.includes(extOf(p))));
          } else if (fg.folderPath) {
            droppedDirs.push(fg.folderPath);
          }
        }
        if (droppedDirs.length === 0 && droppedFiles.length === 0 && res.allFiles.length > 0) {
          droppedFiles = res.allFiles.filter((p) => ALL_EXTS.includes(extOf(p)));
        }
      }

      if (droppedDirs.length === 0 && droppedFiles.length === 0) {
        setErrorMsg('未识别到支持的图片 / GIF / 视频或文件夹（网页版可点击「添加文件 / 挂载文件夹」）');
        return;
      }

      const dirRes = mergeUniquePaths(folders, droppedDirs);
      const fileRes = mergeUniquePaths(pinnedFiles, droppedFiles);
      await persistLibrary(dirRes.list, fileRes.list);

      const parts: string[] = [];
      if (dirRes.added > 0) parts.push(`${dirRes.added} 个文件夹`);
      if (fileRes.added > 0) parts.push(`${fileRes.added} 个素材文件`);
      if (parts.length > 0) {
        flashTip(`已添加 ${parts.join('、')}`);
      } else {
        flashTip('拖入的素材已在库中');
      }
    } catch (err) {
      setErrorMsg(`拖入素材失败：${(err as Error).message}`);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (activeRoot === PINNED_TAB) {
        if (!it.isPinned) return false;
      } else if (activeRoot !== 'all' && pathKey(it.root) !== pathKey(activeRoot)) {
        return false;
      }
      if (typeFilter === 'image' && it.isVideo) return false;
      if (typeFilter === 'video' && !it.isVideo) return false;
      if (q && !it.rel.toLowerCase().includes(q) && !it.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, activeRoot, typeFilter, query]);

  const handlePick = async (it: AssetItem) => {
    if (busyPath) return;
    setBusyPath(it.path);
    setErrorMsg('');
    try {
      let nw = 0;
      let nh = 0;
      if (it.isVideo) {
        try {
          const map = await api.probeMediaPaths([it.path]);
          nw = map[it.path]?.width || 0;
          nh = map[it.path]?.height || 0;
        } catch {
          // 探测失败使用默认尺寸
        }
      } else {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            nw = img.naturalWidth;
            nh = img.naturalHeight;
            resolve();
          };
          img.onerror = () => resolve();
          img.src = mediaUrl(it.path);
        });
      }
      if (!nw || !nh) {
        nw = 400;
        nh = 400;
      }
      const maxSide = 420;
      const scale = Math.min(1, maxSide / Math.max(nw, nh));
      const w = Math.max(80, Math.round(nw * scale));
      const h = Math.max(40, Math.round((w * nh) / nw));
      onAddSticker({
        name: it.name.replace(/\.[^.]+$/, ''),
        src: it.path,
        naturalWidth: nw,
        naturalHeight: nh,
        defaultW: w,
        defaultH: h,
        isAnimated: it.isVideo || it.isGif,
      });
    } catch (err) {
      setErrorMsg(`添加素材失败：${(err as Error).message}`);
    } finally {
      setBusyPath(null);
    }
  };

  const chipStyle = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 3,
    padding: '2px 6px',
    fontSize: 10,
    fontWeight: active ? 600 : 400,
    borderRadius: 4,
    border: active ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.08)',
    background: active ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.03)',
    color: active ? '#e0f2fe' : '#94a3b8',
    cursor: 'pointer',
    maxWidth: 150,
  });

  const hasAnySource = folders.length > 0 || pinnedFiles.length > 0;
  const pinnedCount = useMemo(() => items.filter((it) => it.isPinned).length, [items]);

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        borderRadius: 6,
      }}
    >
      {/* 拖拽投放高亮覆层 */}
      {isDragOver && (
        <div
          style={{
            position: 'absolute',
            inset: -4,
            zIndex: 20,
            borderRadius: 7,
            border: '2px dashed #38bdf8',
            background: 'rgba(14, 165, 233, 0.16)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            color: '#e0f2fe',
            fontSize: 11.5,
            fontWeight: 700,
            pointerEvents: 'none',
            textAlign: 'center',
            padding: 12,
          }}
        >
          <Upload size={20} color="#38bdf8" />
          <span>松开即可添加到「我的素材」</span>
          <span style={{ fontSize: 10, fontWeight: 400, color: '#bae6fd' }}>
            支持单个/多个图片、GIF、视频，或直接拖入整个文件夹
          </span>
        </div>
      )}

      {/* 挂载目录 & 单文件管理条 */}
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" style={chipStyle(activeRoot === 'all')} onClick={() => setActiveRoot('all')}>
          全部 ({items.length})
        </button>
        {pinnedCount > 0 && (
          <button
            type="button"
            style={chipStyle(activeRoot === PINNED_TAB)}
            onClick={() => setActiveRoot(PINNED_TAB)}
            title="单独拖入或挑选收藏的单个文件"
          >
            <Pin size={10} style={{ flexShrink: 0 }} />
            单文件 ({pinnedCount})
          </button>
        )}
        {folders.map((root) => {
          const active = activeRoot !== 'all' && activeRoot !== PINNED_TAB && pathKey(activeRoot) === pathKey(root);
          const count = folderItems.filter((it) => pathKey(it.root) === pathKey(root)).length;
          return (
            <span key={root} style={chipStyle(active)} title={root} onClick={() => setActiveRoot(root)}>
              <FolderOpen size={10} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {baseNameOf(root)}
              </span>
              <span style={{ opacity: 0.7 }}>{count}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleUnmount(root);
                }}
                title="取消挂载（不会删除文件）"
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  marginLeft: 1,
                  color: '#64748b',
                  cursor: 'pointer',
                  display: 'inline-flex',
                }}
              >
                <X size={10} />
              </button>
            </span>
          );
        })}
        <button
          type="button"
          onClick={handleMount}
          style={{ ...chipStyle(false), color: '#86efac', border: '1px dashed rgba(74, 222, 128, 0.5)' }}
          title="挂载一个或多个本地文件夹（递归扫描子文件夹中的图片 / GIF / 视频）"
        >
          <FolderPlus size={10} /> 挂载文件夹
        </button>
        <button
          type="button"
          onClick={handleAddFiles}
          style={{ ...chipStyle(false), color: '#7dd3fc', border: '1px dashed rgba(56, 189, 248, 0.5)' }}
          title="选择单个或多个图片 / GIF / 视频直接收藏到我的素材库（也可直接拖入面板）"
        >
          <FilePlus2 size={10} /> 添加文件
        </button>
        {folders.length > 0 && (
          <button
            type="button"
            onClick={() => setScanTick((t) => t + 1)}
            style={chipStyle(false)}
            title="重新扫描（文件夹里新增 / 删除素材后点一下）"
          >
            <RefreshCw size={10} />
          </button>
        )}
        {activeRoot !== 'all' && activeRoot !== PINNED_TAB && (
          <button
            type="button"
            onClick={() => api.openFolderInExplorer(activeRoot)}
            style={chipStyle(false)}
            title="在资源管理器中打开此文件夹"
          >
            打开
          </button>
        )}
      </div>

      {hasAnySource && (
        <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 4 }}>
            {(
              [
                { key: 'all', label: '全部类型' },
                { key: 'image', label: '🖼 图片/GIF' },
                { key: 'video', label: '🎞 视频' },
              ] as const
            ).map((t) => (
              <button key={t.key} type="button" style={chipStyle(typeFilter === t.key)} onClick={() => setTypeFilter(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
          <span style={{ fontSize: 9.5, color: '#64748b' }}>支持拖入文件/文件夹</span>
        </div>
      )}

      {statusTip && (
        <div style={{ fontSize: 10.5, color: '#86efac', padding: '3px 6px', borderRadius: 4, background: 'rgba(34, 197, 94, 0.14)' }}>
          {statusTip}
        </div>
      )}

      {errorMsg && (
        <div style={{ fontSize: 10.5, color: '#fca5a5', padding: '4px 6px', borderRadius: 4, background: 'rgba(239, 68, 68, 0.15)' }}>
          {errorMsg}
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: 6,
          maxHeight: 300,
          overflowY: 'auto',
          paddingRight: 2,
        }}
      >
        {(loading || !settingsLoaded) && (
          <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '18px 0', color: '#94a3b8', fontSize: 11 }}>
            <Loader2 size={15} className="spin" style={{ verticalAlign: 'middle', marginRight: 5 }} />
            正在扫描本地素材...
          </div>
        )}

        {settingsLoaded && !loading && !hasAnySource && (
          <div
            style={{
              gridColumn: '1 / -1',
              textAlign: 'center',
              padding: '20px 10px',
              color: '#94a3b8',
              fontSize: 11,
              lineHeight: 1.7,
              border: '1px dashed rgba(255,255,255,0.12)',
              borderRadius: 6,
              background: 'rgba(255,255,255,0.015)',
            }}
          >
            可直接将<strong style={{ color: '#e2e8f0' }}>单个/多个文件</strong>或<strong style={{ color: '#e2e8f0' }}>文件夹</strong>拖到这里
            <br />
            或点上方「挂载文件夹 / 添加文件」挑选常用贴纸、角标、透明视频
            <br />
            <span style={{ fontSize: 10, color: '#64748b' }}>全局保存，所有项目共享，点击缩略图即添加到画布</span>
          </div>
        )}

        {!loading &&
          filtered.slice(0, limit).map((it) => {
            const isBusy = busyPath === it.path;
            const isHovered = hoveredPath === it.path;
            return (
              <div
                key={it.path}
                role="button"
                tabIndex={0}
                onClick={() => !busyPath && handlePick(it)}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !busyPath) {
                    e.preventDefault();
                    handlePick(it);
                  }
                }}
                onMouseEnter={() => setHoveredPath(it.path)}
                onMouseLeave={() => setHoveredPath((cur) => (cur === it.path ? null : cur))}
                title={`点击添加到画布：${it.rel}`}
                style={{
                  position: 'relative',
                  minWidth: 0,
                  padding: 4,
                  background: isBusy
                    ? 'rgba(56, 189, 248, 0.18)'
                    : isHovered
                    ? 'rgba(255, 255, 255, 0.06)'
                    : 'rgba(255, 255, 255, 0.03)',
                  border: isBusy ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.07)',
                  borderRadius: 6,
                  cursor: busyPath ? 'wait' : 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
                  userSelect: 'none',
                }}
              >
                {it.isPinned && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemovePinnedFile(it.path);
                    }}
                    title="从素材库移除此单文件（不会删除磁盘原文件）"
                    style={{
                      position: 'absolute',
                      top: 3,
                      left: 3,
                      zIndex: 2,
                      width: 15,
                      height: 15,
                      padding: 0,
                      borderRadius: '50%',
                      border: 'none',
                      background: isHovered ? 'rgba(239, 68, 68, 0.85)' : 'rgba(15, 23, 42, 0.72)',
                      color: '#fff',
                      opacity: isHovered ? 1 : 0.45,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={9} />
                  </button>
                )}
                {(it.isVideo || it.isGif) && (
                  <span
                    style={{
                      position: 'absolute',
                      top: 3,
                      right: 3,
                      zIndex: 1,
                      fontSize: 8,
                      padding: '1px 3px',
                      borderRadius: 3,
                      background: it.isVideo ? 'rgba(168, 85, 247, 0.4)' : 'rgba(56, 189, 248, 0.3)',
                      color: '#fff',
                      fontWeight: 700,
                      pointerEvents: 'none',
                    }}
                  >
                    {it.isVideo ? '视频' : extOf(it.path) === '.apng' ? 'APNG' : 'GIF'}
                  </span>
                )}
                <AssetThumb item={it} />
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
                  {it.name}
                </span>
              </div>
            );
          })}

        {!loading && hasAnySource && filtered.length === 0 && (
          <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '18px 0', color: '#64748b', fontSize: 11 }}>
            {items.length === 0 ? '未找到支持的图片 / GIF / 视频素材' : '没有匹配的素材，换个文件名关键词试试'}
          </div>
        )}

        {!loading && filtered.length > limit && (
          <button
            type="button"
            onClick={() => setLimit((l) => l + PAGE_SIZE)}
            style={{
              gridColumn: '1 / -1',
              padding: '5px 0',
              fontSize: 10.5,
              borderRadius: 4,
              border: '1px solid rgba(255,255,255,0.1)',
              background: 'rgba(255,255,255,0.04)',
              color: '#94a3b8',
              cursor: 'pointer',
            }}
          >
            加载更多（还有 {filtered.length - limit} 个）
          </button>
        )}
      </div>
    </div>
  );
};
