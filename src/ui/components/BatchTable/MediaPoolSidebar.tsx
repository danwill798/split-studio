import React, { useState, useMemo } from 'react';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import {
  FolderOpen,
  FilePlus,
  RefreshCw,
  Trash2,
  Video,
  Music,
  Film,
  Sparkles,
  ChevronDown,
  Layers,
  X,
} from 'lucide-react';

export interface MediaPoolItem {
  id: string;
  name: string;
  path: string;
  role: 'longVideo' | 'shortLoop' | 'shortIntro' | 'bgm' | 'unknown';
  duration?: number;
  width?: number;
  height?: number;
  size?: number;
}

interface MediaPoolSidebarProps {
  onClose?: () => void;
}

export const MediaPoolSidebar: React.FC<MediaPoolSidebarProps> = ({ onClose }) => {
  const { probeMap, probePaths, applyColumnValues, selectedRowIds } = useStore();

  const [filterRole, setFilterRole] = useState<string>('all');
  const [boundDir, setBoundDir] = useState<string>('');
  const [localItems, setLocalItems] = useState<MediaPoolItem[]>([]);

  // 聚合 probeMap 与 localItems 中的素材
  const allItems = useMemo(() => {
    const list: MediaPoolItem[] = [...localItems];
    const seenPaths = new Set(list.map((i) => i.path));

    for (const [path, info] of Object.entries(probeMap)) {
      if (!seenPaths.has(path) && path) {
        const name = path.split(/[\\/]/).pop() || path;
        const ext = name.split('.').pop()?.toLowerCase() || '';
        const isAudio = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(ext);
        const role = isAudio
          ? 'bgm'
          : name.includes('loop') || name.includes('循环')
          ? 'shortLoop'
          : name.includes('hook') || name.includes('开头')
          ? 'shortIntro'
          : 'longVideo';

        list.push({
          id: path,
          name,
          path,
          role,
          duration: info.durationSec,
          width: info.width,
          height: info.height,
          size: info.size,
        });
      }
    }
    return list;
  }, [probeMap, localItems]);

  const filteredItems = useMemo(() => {
    if (filterRole === 'all') return allItems;
    return allItems.filter((i) => i.role === filterRole);
  }, [allItems, filterRole]);

  // 导入文件
  const handleImportFiles = async () => {
    const paths = await api.pickFiles({ kind: 'video', multiple: true });
    if (paths.length === 0) return;
    await probePaths(paths);
    const newItems: MediaPoolItem[] = paths.map((p) => {
      const name = p.split(/[\\/]/).pop() || p;
      const ext = name.split('.').pop()?.toLowerCase() || '';
      const isAudio = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(ext);
      return {
        id: p,
        name,
        path: p,
        role: isAudio ? 'bgm' : 'longVideo',
      };
    });
    setLocalItems((prev) => [...prev, ...newItems.filter((n) => !prev.some((o) => o.path === n.path))]);
  };

  // 导入文件夹
  const handleImportFolder = async () => {
    const dir = await api.pickFolder();
    if (!dir) return;
    setBoundDir(dir);
    try {
      const items = await api.listDirectory(dir);
      const paths = items.filter((i) => !i.isDir).map((i) => i.path);
      if (paths.length > 0) {
        await probePaths(paths);
        const newItems: MediaPoolItem[] = paths.map((p) => {
          const name = p.split(/[\\/]/).pop() || p;
          const ext = name.split('.').pop()?.toLowerCase() || '';
          const isAudio = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(ext);
          return {
            id: p,
            name,
            path: p,
            role: isAudio ? 'bgm' : 'longVideo',
          };
        });
        setLocalItems((prev) => [...prev, ...newItems.filter((n) => !prev.some((o) => o.path === n.path))]);
      }
    } catch (err) {
      alert(`导入目录失败: ${(err as Error).message}`);
    }
  };

  // 刷新绑定目录
  const handleRefreshBoundDir = async () => {
    if (!boundDir) return;
    try {
      const items = await api.listDirectory(boundDir);
      const paths = items.filter((i) => !i.isDir).map((i) => i.path);
      if (paths.length > 0) {
        await probePaths(paths);
      }
    } catch (err) {
      alert(`刷新失败: ${(err as Error).message}`);
    }
  };

  // 拖入素材到素材池
  const handleDropIntoPool = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
    if (paths.length > 0) {
      await probePaths(paths);
      const newItems: MediaPoolItem[] = paths.map((p) => {
        const name = p.split(/[\\/]/).pop() || p;
        const ext = name.split('.').pop()?.toLowerCase() || '';
        const isAudio = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(ext);
        return {
          id: p,
          name,
          path: p,
          role: isAudio ? 'bgm' : 'longVideo',
        };
      });
      setLocalItems((prev) => [...prev, ...newItems.filter((n) => !prev.some((o) => o.path === n.path))]);
    }
  };

  // 一键分配当前素材池到选中行或全部行
  const handleQuickAssign = (item: MediaPoolItem) => {
    applyColumnValues(item.role, [item.path], {
      mode: selectedRowIds.length > 0 ? 'overwrite' : 'sameForAll',
    });
  };

  return (
    <div className="rbt-media-sidebar" onDragOver={(e) => e.preventDefault()} onDrop={handleDropIntoPool}>
      {/* 头部 (VideoKit rbt-ms-header 风格) */}
      <div className="rbt-ms-header">
        <span>📦 素材池 (Media Pool)</span>
        {onClose && (
          <button
            onClick={onClose}
            className="rbt-btn"
            style={{ padding: '1px 6px', fontSize: 10, background: '#2e1a1a', borderColor: '#4a2a2a', color: '#f87171' }}
            title="收起素材池侧栏"
          >
            ✕
          </button>
        )}
      </div>

      {/* 顶部操作按钮 */}
      <div className="rbt-ms-actions">
        <button onClick={handleImportFiles} className="rbt-btn rbt-ms-btn" title="选择多个音视频文件导入素材池">
          📄 文件
        </button>
        <button onClick={handleImportFolder} className="rbt-btn rbt-ms-btn" title="选择文件夹批量载入素材">
          📁 目录
        </button>
      </div>

      {/* 绑定文件夹条 */}
      <div className="rbt-ms-linked-dir" style={{ padding: '6px 8px', borderBottom: '1px solid #1a1a3a', background: 'rgba(0,0,0,0.2)' }}>
        <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 'bold', marginBottom: 2 }}>
          🔗 绑定文件夹
        </div>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <span
            style={{ flex: 1, fontSize: 10, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            title={boundDir || '未绑定'}
          >
            {boundDir ? boundDir.split(/[\\/]/).pop() : '未绑定目录'}
          </span>
          <button onClick={handleImportFolder} className="rbt-btn" style={{ padding: '1px 5px', fontSize: 9 }}>
            浏览
          </button>
          <button
            onClick={handleRefreshBoundDir}
            disabled={!boundDir}
            className="rbt-btn"
            style={{ padding: '1px 5px', fontSize: 9, opacity: boundDir ? 1 : 0.4 }}
            title="刷新目录素材"
          >
            <RefreshCw size={10} />
          </button>
        </div>
      </div>

      {/* 角色与分类过滤 (VideoKit 视觉/音频分类) */}
      <div className="rbt-ms-filters">
        <div
          className={`rbt-ms-filter ${filterRole === 'all' ? 'active' : ''}`}
          onClick={() => setFilterRole('all')}
        >
          <span>📁 全部素材</span>
          <span style={{ fontSize: 10, opacity: 0.7 }}>({allItems.length})</span>
        </div>

        <div className="rbt-ms-section">[ 视觉层 ]</div>
        <div
          className={`rbt-ms-filter ${filterRole === 'longVideo' ? 'active' : ''}`}
          onClick={() => setFilterRole('longVideo')}
        >
          <span>📹 长视频母本</span>
          <span style={{ fontSize: 10, color: '#3b82f6' }}>({allItems.filter((i) => i.role === 'longVideo').length})</span>
        </div>
        <div
          className={`rbt-ms-filter ${filterRole === 'shortLoop' ? 'active' : ''}`}
          onClick={() => setFilterRole('shortLoop')}
        >
          <span>🔁 短视频循环</span>
          <span style={{ fontSize: 10, color: '#06b6d4' }}>({allItems.filter((i) => i.role === 'shortLoop').length})</span>
        </div>
        <div
          className={`rbt-ms-filter ${filterRole === 'shortIntro' ? 'active' : ''}`}
          onClick={() => setFilterRole('shortIntro')}
        >
          <span>🎬 前置Hook段</span>
          <span style={{ fontSize: 10, color: '#10b981' }}>({allItems.filter((i) => i.role === 'shortIntro').length})</span>
        </div>

        <div className="rbt-ms-section">[ 音频层 ]</div>
        <div
          className={`rbt-ms-filter ${filterRole === 'bgm' ? 'active' : ''}`}
          onClick={() => setFilterRole('bgm')}
        >
          <span>🎵 背景配乐</span>
          <span style={{ fontSize: 10, color: '#a855f7' }}>({allItems.filter((i) => i.role === 'bgm').length})</span>
        </div>
      </div>

      {/* 素材列表（支持直接拖入表格任何单元格） */}
      <div className="rbt-ms-pool">
        {filteredItems.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 11, textAlign: 'center', padding: '24px 8px', lineHeight: 1.6 }}>
            拖拽文件到此处<br />或点上方按钮导入素材
          </div>
        ) : (
          filteredItems.map((item) => (
            <div
              key={item.id}
              className="rbt-media-item"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-media-path', item.path);
                e.dataTransfer.setData('application/x-media-role', item.role);
                e.dataTransfer.setData('text/plain', item.path);
              }}
              title={`${item.path}\n可直接拖到右侧表格单元格`}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                <span
                  style={{
                    fontWeight: 600,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: '#e4e4e4',
                    flex: 1,
                  }}
                >
                  {item.name}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10, color: '#8888cc' }}>
                <span>
                  {item.duration ? `${item.duration.toFixed(1)}s` : ''}{' '}
                  {item.width ? `${item.width}×${item.height}` : ''}
                </span>
                <button
                  onClick={() => handleQuickAssign(item)}
                  className="ghost"
                  style={{ padding: '1px 4px', fontSize: 9, color: '#4c9eff' }}
                  title="填入当前选中行"
                >
                  填入
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* 底部清空 */}
      <div style={{ padding: 8, borderTop: '1px solid #1a1a3a' }}>
        <button
          onClick={() => setLocalItems([])}
          className="rbt-btn rbt-btn-danger"
          style={{ width: '100%', fontSize: 10 }}
        >
          <Trash2 size={11} style={{ marginRight: 4 }} />
          <span>清空素材池</span>
        </button>
      </div>
    </div>
  );
};
