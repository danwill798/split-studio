import React, { useState, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import { parseRangeString } from '../../shared/range.js';
import { applyIndexPrefix, IndexFormat } from '../../shared/naming.js';
import {
  X,
  Play,
  Square,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Clock,
  Layers,
  FileVideo,
  FolderOpen,
  Folder,
  Zap,
  Leaf,
  Hash,
  Gauge,
  Calendar,
  Settings,
} from 'lucide-react';

export const RenderPanel: React.FC = () => {
  const {
    dialogs,
    openDialog,
    closeDialog,
    project,
    activeTabId,
    selectedRowIds,
    queueState,
    setOutputDir,
  } = useStore(
    useShallow((s) => ({
      dialogs: s.dialogs,
      openDialog: s.openDialog,
      closeDialog: s.closeDialog,
      project: s.project,
      activeTabId: s.activeTabId,
      selectedRowIds: s.selectedRowIds,
      queueState: s.queueState,
      setOutputDir: s.setOutputDir,
    }))
  );

  const [overwrite, setOverwrite] = useState(true);
  const [concurrency, setConcurrency] = useState<number>(() => {
    const saved = localStorage.getItem('split_studio_concurrency');
    return saved ? Math.max(1, Math.min(4, Number(saved))) : 2;
  });
  const [outputDir, setLocalOutputDir] = useState<string>(project.outputDir || '');
  const [isStarting, setIsStarting] = useState(false);
  const [rangeInput, setRangeInput] = useState('');

  // 序号设置（默认开启，彻底解决导出无顺序问题）
  const [includeIndex, setIncludeIndex] = useState<boolean>(() => {
    const saved = localStorage.getItem('split_studio_include_index');
    return saved !== null ? saved === 'true' : true;
  });
  const [indexFormat, setIndexFormat] = useState<IndexFormat>(() => {
    const saved = localStorage.getItem('split_studio_index_format');
    return (saved as IndexFormat) || 'pad3';
  });

  // 资源控制模式：'silent' (后台静默低占用，不卡顿电脑) vs 'full' (全力极速渲染)
  const [performanceMode, setPerformanceMode] = useState<'silent' | 'full'>(() => {
    const saved = localStorage.getItem('split_studio_perf_mode');
    return (saved as any) || 'silent';
  });

  // 视频画质档位：'ultra' (原画超清) | 'high' (高清标准 · 默认) | 'fast' (轻量极速)
  const [videoQuality, setVideoQuality] = useState<'ultra' | 'high' | 'fast'>(() => {
    const saved = localStorage.getItem('split_studio_video_quality');
    return saved === 'ultra' || saved === 'high' || saved === 'fast' ? saved : 'high';
  });

  // 日期归档设置（默认开启，如 2026-10-09，同一天自动顺延 _02, _03...）
  const [autoDateFolder, setAutoDateFolder] = useState<boolean>(() => {
    const saved = localStorage.getItem('split_studio_auto_date_folder');
    return saved !== null ? saved === 'true' : true;
  });
  const [nextDateFolder, setNextDateFolder] = useState<string>('');

  // 监听全局设置或顶部栏的实时变更并同步
  React.useEffect(() => {
    const syncFromLocalStorage = () => {
      const savedConc = localStorage.getItem('split_studio_concurrency');
      if (savedConc) setConcurrency(Math.max(1, Math.min(4, Number(savedConc))));
      const savedMode = localStorage.getItem('split_studio_perf_mode');
      if (savedMode === 'silent' || savedMode === 'full') setPerformanceMode(savedMode);
      const savedQual = localStorage.getItem('split_studio_video_quality');
      if (savedQual === 'ultra' || savedQual === 'high' || savedQual === 'fast') setVideoQuality(savedQual);
      const savedDate = localStorage.getItem('split_studio_auto_date_folder');
      if (savedDate !== null) setAutoDateFolder(savedDate === 'true');
      const savedIdx = localStorage.getItem('split_studio_include_index');
      if (savedIdx !== null) setIncludeIndex(savedIdx === 'true');
      const savedFmt = localStorage.getItem('split_studio_index_format') as IndexFormat | null;
      if (savedFmt) setIndexFormat(savedFmt);
    };
    if (dialogs.render) {
      syncFromLocalStorage();
    }
    window.addEventListener('split-studio-settings-changed', syncFromLocalStorage);
    return () => window.removeEventListener('split-studio-settings-changed', syncFromLocalStorage);
  }, [dialogs.render]);

  // 异步获取下次导出的日期子文件夹名称
  React.useEffect(() => {
    const base = outputDir || project.outputDir;
    api.getNextDateFolder(base).then((res) => {
      if (res?.folderName) setNextDateFolder(res.folderName);
    });
  }, [outputDir, project.outputDir, queueState?.total, queueState?.completed, queueState?.isRunning]);

  // 同步外部 project.outputDir
  React.useEffect(() => {
    if (project.outputDir && project.outputDir !== outputDir) {
      setLocalOutputDir(project.outputDir);
    }
  }, [project.outputDir]);

  const currentTab = project?.tabs?.find((t) => t.id === activeTabId) || project?.tabs?.[0];
  const rows = currentTab?.rows || [];

  // 实时计算前 2 个任务的导出文件名预览（所有 Hook 必须无条件在最顶层调用）
  const previewNames = useMemo(() => {
    if (!rows || rows.length === 0) return [];
    return rows.slice(0, 2).map((r, i) => {
      const idx = i + 1;
      const rawName =
        r?.exportName ||
        r?.texts?.title ||
        (typeof r?.longVideo === 'string' && r.longVideo
          ? r.longVideo.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '')
          : `视频_${idx}`);
      const base = includeIndex ? applyIndexPrefix(rawName || `视频_${idx}`, idx, indexFormat) : rawName;
      return `${base}.mp4`;
    });
  }, [rows, includeIndex, indexFormat]);

  if (!dialogs.render) return null;

  const items = queueState?.items || [];
  const total = queueState?.total || 0;
  const completed = queueState?.completed || 0;
  const failed = queueState?.failed || 0;
  const skipped = queueState?.skipped || 0;
  const isRunning = queueState?.isRunning || false;

  const overallPercent = total > 0 ? Math.round(((completed + skipped) / total) * 100) : 0;

  const handlePickFolder = async () => {
    try {
      const chosen = await api.pickFolder();
      if (chosen) {
        setLocalOutputDir(chosen);
        setOutputDir(chosen);
      }
    } catch (err) {
      console.error('Pick folder failed:', err);
    }
  };

  const handleOpenFolder = async (openBase = false) => {
    if (openBase) {
      const base = outputDir || project.outputDir;
      if (base) await api.openFolderInExplorer(base);
      return;
    }
    // 优先打开当前批次的实际归档目录
    const activeDir = queueState?.outputDir;
    if (activeDir) {
      await api.openFolderInExplorer(activeDir);
      return;
    }
    // 若尚未开始渲染且开启了日期归档，打开预期的日期目录
    if (autoDateFolder && nextDateFolder) {
      const base = outputDir || project.outputDir;
      if (base) {
        const full = `${base.replace(/[\\/]$/, '')}/${nextDateFolder}`;
        await api.openFolderInExplorer(full);
        return;
      }
    }
    const target = outputDir || project.outputDir;
    if (target) await api.openFolderInExplorer(target);
  };

  const handleSetConcurrency = (c: number) => {
    const clamped = Math.max(1, Math.min(4, c));
    setConcurrency(clamped);
    localStorage.setItem('split_studio_concurrency', String(clamped));
    window.dispatchEvent(new Event('split-studio-settings-changed'));
  };

  const handleStartRender = async (rowIdsToRender?: string[]) => {
    setIsStarting(true);
    try {
      // 先保存工程确保后端读取最新数据
      await useStore.getState().saveProjectNow();

      const ids = rowIdsToRender || (selectedRowIds.length > 0 ? selectedRowIds : rows.map((r) => r.id));

      await api.startRenderQueue({
        projectName: project.name,
        tabId: activeTabId,
        project,
        rowIds: ids,
        overwrite,
        concurrency,
        outputDir: outputDir || project.outputDir,
        includeIndex,
        indexFormat,
        performanceMode,
        videoQuality,
        autoDateFolder,
      });
    } catch (err) {
      alert(`启动渲染失败: ${(err as Error).message}`);
    } finally {
      setIsStarting(false);
    }
  };

  const handleStartRangeRender = () => {
    if (!rangeInput.trim()) return;
    const indices = parseRangeString(rangeInput, rows.length);
    if (indices.length === 0) {
      alert(`未解析到有效范围！请输入如 1-10 或 1,3,5 (任务编号 1~${rows.length})`);
      return;
    }
    const matchedIds = indices
      .map((idx) => rows[idx - 1]?.id)
      .filter(Boolean) as string[];
    handleStartRender(matchedIds);
  };

  const handleCancelAll = async () => {
    if (confirm('确认取消所有正在进行和排队的任务？')) {
      await api.cancelRenderQueue();
    }
  };

  const handleRetryFailed = async () => {
    const failedIds = items.filter((i: any) => i.status === 'failed').map((i: any) => i.id);
    if (failedIds.length === 0) return;
    handleStartRender(failedIds);
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('render')}>
      <div
        className="modal-content"
        style={{ width: 880, height: 700 }}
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
            <FileVideo size={18} color="#3b82f6" />
            <span>渲染与导出队列监控 (NVENC 硬件加速)</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={() => openDialog('settings')}
              className="ghost"
              style={{
                padding: '4px 10px',
                fontSize: 12,
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                border: '1px solid rgba(56, 189, 248, 0.35)',
                background: 'rgba(56, 189, 248, 0.1)',
                color: '#38bdf8',
                borderRadius: 6,
                fontWeight: 600,
              }}
              title="打开全局默认设置（默认下载路径、默认线程数、静默/全速模式、编码器配置）"
            >
              <Settings size={14} />
              <span>全局设置</span>
            </button>
            <button onClick={() => closeDialog('render')} className="ghost" style={{ padding: 4 }}>
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 导出配置栏：目录选择、资源占用模式与文件序号设置 (深度适配电脑流畅度与有序导出) */}
        <div
          style={{
            padding: '12px 20px',
            background: 'rgba(0, 0, 0, 0.22)',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {/* 1. 导出目录选择与日期归档 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12 }}>
              <span style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, minWidth: 90, fontWeight: 600 }}>
                <FolderOpen size={15} color="#38bdf8" />
                <span>导出根路径:</span>
              </span>
              <input
                type="text"
                readOnly
                value={outputDir || project.outputDir || '默认 output 目录'}
                title={outputDir || project.outputDir}
                style={{
                  flex: 1,
                  height: 28,
                  padding: '0 10px',
                  fontSize: 12,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 4,
                  color: '#e2e8f0',
                  textOverflow: 'ellipsis',
                }}
              />
              <button
                onClick={handlePickFolder}
                className="ghost"
                disabled={isRunning || isStarting}
                style={{
                  padding: '4px 12px',
                  fontSize: 12,
                  fontWeight: 600,
                  border: '1px solid rgba(56, 189, 248, 0.4)',
                  background: 'rgba(56, 189, 248, 0.1)',
                  color: '#38bdf8',
                  borderRadius: 4,
                  cursor: 'pointer',
                }}
                title="浏览并选择视频导出的自定义根文件夹"
              >
                <Folder size={13} style={{ marginRight: 4 }} />
                <span>更改根目录...</span>
              </button>
              <button
                onClick={() => handleOpenFolder(false)}
                className="ghost"
                style={{
                  padding: '4px 10px',
                  fontSize: 12,
                  border: '1px solid #38bdf8',
                  background: 'rgba(56, 189, 248, 0.12)',
                  color: '#38bdf8',
                  borderRadius: 4,
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
                title="在文件管理器中打开本次导出的日期子目录"
              >
                <span>📂 打开本次目录</span>
              </button>
              <button
                onClick={() => handleOpenFolder(true)}
                className="ghost"
                style={{
                  padding: '4px 8px',
                  fontSize: 11,
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 4,
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                }}
                title="打开最外层根目录"
              >
                <span>根目录</span>
              </button>
            </div>

            {/* 日期子文件夹归档设置 */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, paddingLeft: 100 }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: isRunning ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                  color: autoDateFolder ? '#38bdf8' : 'var(--text-muted)',
                }}
              >
                <input
                  type="checkbox"
                  checked={autoDateFolder}
                  disabled={isRunning || isStarting}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAutoDateFolder(checked);
                    localStorage.setItem('split_studio_auto_date_folder', String(checked));
                  }}
                />
                <span>按日期新建文件夹归档 (如 2026-10-09，同一天自动顺延 _02, _03...)</span>
              </label>

              {autoDateFolder && (nextDateFolder || queueState?.outputDir) && (
                <span
                  style={{
                    fontSize: 11,
                    color: '#38bdf8',
                    background: 'rgba(56, 189, 248, 0.12)',
                    padding: '2px 10px',
                    borderRadius: 4,
                    border: '1px solid rgba(56, 189, 248, 0.25)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Calendar size={12} color="#38bdf8" />
                  <span>
                    本次归档目标: <strong style={{ color: '#fff' }}>{queueState?.outputDir ? queueState.outputDir.split(/[\\/]/).pop() : nextDateFolder}</strong>
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* 2. 导出序号设置 (带序号选项，保证导出后按顺序排列) */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, minWidth: 90, fontWeight: 600 }}>
                <Hash size={14} color="#a78bfa" />
                <span>任务序号:</span>
              </span>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: isRunning ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                  color: includeIndex ? '#c4b5fd' : 'var(--text-muted)',
                }}
              >
                <input
                  type="checkbox"
                  checked={includeIndex}
                  disabled={isRunning || isStarting}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeIndex(checked);
                    localStorage.setItem('split_studio_include_index', String(checked));
                  }}
                />
                <span>文件名添加序号前缀 (导出后按顺序排列)</span>
              </label>

              {includeIndex && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 8 }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>格式:</span>
                  {(
                    [
                      { key: 'pad3', label: '001_' },
                      { key: 'pad2', label: '01_' },
                      { key: 'num', label: '1_' },
                      { key: 'dot', label: '1. ' },
                    ] as const
                  ).map((fmt) => {
                    const isSel = indexFormat === fmt.key;
                    return (
                      <button
                        key={fmt.key}
                        onClick={() => {
                          setIndexFormat(fmt.key);
                          localStorage.setItem('split_studio_index_format', fmt.key);
                        }}
                        disabled={isRunning || isStarting}
                        style={{
                          padding: '2px 8px',
                          fontSize: 11,
                          fontWeight: isSel ? 700 : 500,
                          borderRadius: 3,
                          cursor: isRunning ? 'not-allowed' : 'pointer',
                          border: isSel ? '1px solid #a78bfa' : '1px solid var(--border-subtle)',
                          background: isSel ? 'rgba(167, 139, 250, 0.25)' : 'rgba(255, 255, 255, 0.04)',
                          color: isSel ? '#c4b5fd' : 'var(--text-muted)',
                        }}
                      >
                        {fmt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 实时预览前 2 个文件名 */}
            {previewNames.length > 0 && (
              <span
                style={{
                  fontSize: 11,
                  color: '#94a3b8',
                  maxWidth: 360,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={previewNames.join(' | ')}
              >
                👀 预览: <code style={{ color: '#38bdf8' }}>{previewNames[0]}</code>
                {previewNames[1] ? `, ${previewNames[1]}` : ''}
              </span>
            )}
          </div>

          {/* 3. 渲染性能与资源占用控制 (全力渲染 vs 后台静默低占用渲染) */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, minWidth: 90, fontWeight: 600 }}>
                <Gauge size={14} color="#10b981" />
                <span>资源控制:</span>
              </span>

              {/* 模式选择按钮组 */}
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  onClick={() => {
                    setPerformanceMode('silent');
                    localStorage.setItem('split_studio_perf_mode', 'silent');
                    window.dispatchEvent(new Event('split-studio-settings-changed'));
                  }}
                  disabled={isRunning || isStarting}
                  style={{
                    padding: '3px 12px',
                    fontSize: 11,
                    fontWeight: performanceMode === 'silent' ? 700 : 500,
                    borderRadius: 4,
                    cursor: isRunning ? 'not-allowed' : 'pointer',
                    border: performanceMode === 'silent' ? '1px solid #10b981' : '1px solid var(--border-subtle)',
                    background: performanceMode === 'silent' ? 'rgba(16, 185, 129, 0.22)' : 'rgba(255, 255, 255, 0.04)',
                    color: performanceMode === 'silent' ? '#34d399' : 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    transition: 'all 0.15s ease',
                  }}
                  title="后台静默渲染：单任务低优先级运行，限制 FFmpeg 占用 2 核，内存暴降 70%，不卡顿日常办公、看视频、游戏"
                >
                  <Leaf size={12} color={performanceMode === 'silent' ? '#34d399' : '#888'} />
                  <span>🍃 后台静默 (推荐 · 不卡电脑)</span>
                </button>

                <button
                  onClick={() => {
                    setPerformanceMode('full');
                    localStorage.setItem('split_studio_perf_mode', 'full');
                    window.dispatchEvent(new Event('split-studio-settings-changed'));
                  }}
                  disabled={isRunning || isStarting}
                  style={{
                    padding: '3px 12px',
                    fontSize: 11,
                    fontWeight: performanceMode === 'full' ? 700 : 500,
                    borderRadius: 4,
                    cursor: isRunning ? 'not-allowed' : 'pointer',
                    border: performanceMode === 'full' ? '1px solid #f59e0b' : '1px solid var(--border-subtle)',
                    background: performanceMode === 'full' ? 'rgba(245, 158, 11, 0.22)' : 'rgba(255, 255, 255, 0.04)',
                    color: performanceMode === 'full' ? '#fbbf24' : 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    transition: 'all 0.15s ease',
                  }}
                  title="全力极速渲染：调动全核 CPU 与 GPU NVENC 引擎，多线程并行渲染，适合人离开电脑或追求最快出片"
                >
                  <Zap size={12} color={performanceMode === 'full' ? '#fbbf24' : '#888'} />
                  <span>🚀 全力极速 (性能拉满)</span>
                </button>
              </div>

              {/* 并发任务数设置 (静默模式与全力极速模式均支持 1~4 并发) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>并发:</span>
                {[1, 2, 3, 4].map((t) => {
                  const isSelected = concurrency === t;
                  const isSilent = performanceMode === 'silent';
                  const activeColor = isSilent ? '#34d399' : '#fbbf24';
                  const activeBorder = isSilent ? '1px solid #10b981' : '1px solid #f59e0b';
                  const activeBg = isSilent ? 'rgba(16, 185, 129, 0.25)' : 'rgba(245, 158, 11, 0.25)';

                  return (
                    <button
                      key={t}
                      onClick={() => handleSetConcurrency(t)}
                      disabled={isRunning || isStarting}
                      style={{
                        padding: '2px 8px',
                        fontSize: 11,
                        fontWeight: isSelected ? 700 : 500,
                        borderRadius: 3,
                        cursor: isRunning ? 'not-allowed' : 'pointer',
                        border: isSelected ? activeBorder : '1px solid var(--border-subtle)',
                        background: isSelected ? activeBg : 'rgba(255, 255, 255, 0.04)',
                        color: isSelected ? activeColor : 'var(--text-muted)',
                        transition: 'all 0.15s ease',
                      }}
                      title={
                        isSilent
                          ? `后台静默并行 ${t} 任务（Windows 空闲优先级 + 智能保留核心，不影响日常操作）`
                          : `全力极速并行 ${t} 任务（全核性能拉满，高速导出）`
                      }
                    >
                      {t} 任务
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 说明标签 */}
            <span style={{ fontSize: 11, color: performanceMode === 'silent' ? '#34d399' : '#fbbf24' }}>
              {performanceMode === 'silent'
                ? `🛡️ Windows 空闲优先级 + ${concurrency} 任务并发 + 智能保留核心，不影响日常操作`
                : `⚡ 已开启 ${concurrency} 任务全核全速并发加速`}
            </span>
          </div>

          {/* 4. 成片画质档位选择 (原画超清 / 高清标准 / 轻量极速，全档位保持 1080×1920 锐利文字) */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, minWidth: 90, fontWeight: 600 }}>
                <FileVideo size={14} color="#38bdf8" />
                <span>导出画质:</span>
              </span>

              <div style={{ display: 'flex', gap: 6 }}>
                {(
                  [
                    {
                      key: 'ultra',
                      label: '💎 原画超清 (Ultra)',
                      color: '#c084fc',
                      border: '1px solid #a855f7',
                      bg: 'rgba(168, 85, 247, 0.22)',
                      tip: '1080×1920 · Lanczos 锐利重采样 · CQ16/CRF17 (最高 28Mbps) + Spatial AQ · 音频 256kbps — 适合精品起号/欧美高清号，抗平台二次压缩能力极强',
                    },
                    {
                      key: 'high',
                      label: '✨ 高清标准 (High · 默认)',
                      color: '#38bdf8',
                      border: '1px solid #38bdf8',
                      bg: 'rgba(56, 189, 248, 0.22)',
                      tip: '1080×1920 · Bicubic 采样 · CQ19/CRF19 (最高 18Mbps) + 2s 关键帧 + 前瞻码率 · 音频 192kbps — 日常主力账号黄金平衡档，画面清晰稳定',
                    },
                    {
                      key: 'fast',
                      label: '🚀 轻量极速 (Fast · 小体积)',
                      color: '#34d399',
                      border: '1px solid #10b981',
                      bg: 'rgba(16, 185, 129, 0.22)',
                      tip: '1080×1920 · Bicubic 采样 · CQ21/CRF21 (最高 12Mbps) + 2s 关键帧 + 两遍前瞻 · 音频 160kbps — 提速且全程清晰，适合矩阵批量极速上传',
                    },
                  ] as const
                ).map((q) => {
                  const isSel = videoQuality === q.key;
                  return (
                    <button
                      key={q.key}
                      onClick={() => {
                        setVideoQuality(q.key);
                        localStorage.setItem('split_studio_video_quality', q.key);
                        window.dispatchEvent(new Event('split-studio-settings-changed'));
                      }}
                      disabled={isRunning || isStarting}
                      style={{
                        padding: '3px 12px',
                        fontSize: 11,
                        fontWeight: isSel ? 700 : 500,
                        borderRadius: 4,
                        cursor: isRunning ? 'not-allowed' : 'pointer',
                        border: isSel ? q.border : '1px solid var(--border-subtle)',
                        background: isSel ? q.bg : 'rgba(255, 255, 255, 0.04)',
                        color: isSel ? q.color : 'var(--text-muted)',
                        transition: 'all 0.15s ease',
                      }}
                      title={q.tip}
                    >
                      {q.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <span
              style={{
                fontSize: 11,
                color:
                  videoQuality === 'ultra'
                    ? '#c084fc'
                    : videoQuality === 'fast'
                    ? '#34d399'
                    : '#38bdf8',
              }}
            >
              {videoQuality === 'ultra'
                ? '💎 1080P Lanczos + CQ16 全前瞻超高码率 (约 25~45MB/15s · 抗平台二压)'
                : videoQuality === 'fast'
                ? '🚀 1080P Bicubic + CQ21 + 2s 关键帧 · 两遍前瞻 (约 8~14MB/15s · 提速且全程清晰)'
                : '✨ 1080P Bicubic + CQ19 + 2s 关键帧 · 前瞻码率 (约 14~24MB/15s · 主力推荐)'}
            </span>
          </div>
        </div>

        {/* 顶部控制与进度总览 */}
        <div
          style={{
            padding: '14px 20px',
            background: 'var(--bg-app)',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              onClick={() => handleStartRender()}
              className="primary"
              disabled={isRunning || isStarting}
              style={{ padding: '7px 16px' }}
            >
              <Play size={14} />
              <span>
                {selectedRowIds.length > 0
                  ? `导出已选 ${selectedRowIds.length} 行`
                  : `导出本批次 (${rows.length} 行)`}
              </span>
            </button>

            {/* Canva 风格手动范围快速导出 */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                background: 'rgba(255, 255, 255, 0.05)',
                padding: '3px 8px',
                borderRadius: 5,
                border: '1px solid var(--border-subtle)',
              }}
            >
              <span style={{ fontSize: 11, color: '#818cf8', fontWeight: 600 }}>🎯 范围:</span>
              <input
                type="text"
                value={rangeInput}
                onChange={(e) => setRangeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    handleStartRangeRender();
                  }
                }}
                placeholder="如 1-10 或 1,3,5"
                style={{
                  width: 90,
                  height: 22,
                  fontSize: 11,
                  padding: '0 4px',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 3,
                  color: '#fff',
                  outline: 'none',
                }}
                title="Canva 风格手动范围导出：输入 1-10、149, 151, 153 或 1-5, 8。按回车即刻触发导出"
              />
              <button
                onClick={handleStartRangeRender}
                className="ghost"
                disabled={isRunning || isStarting || !rangeInput.trim()}
                style={{
                  height: 22,
                  padding: '0 8px',
                  fontSize: 11,
                  color: rangeInput.trim() ? '#38bdf8' : 'var(--text-muted)',
                  fontWeight: 600,
                  cursor: rangeInput.trim() ? 'pointer' : 'not-allowed',
                }}
                title="根据上方输入的范围立即启动导出"
              >
                按范围导出
              </button>
            </div>

            {isRunning && (
              <button onClick={handleCancelAll} className="danger" style={{ padding: '7px 14px' }}>
                <Square size={14} />
                <span>全部取消</span>
              </button>
            )}

            {failed > 0 && !isRunning && (
              <button onClick={handleRetryFailed} className="ghost" style={{ color: '#f87171' }}>
                <RotateCcw size={14} />
                <span>重试失败 ({failed})</span>
              </button>
            )}

            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', marginLeft: 8 }}>
              <input
                type="checkbox"
                checked={overwrite}
                onChange={(e) => setOverwrite(e.target.checked)}
              />
              <span>覆盖已存在视频</span>
            </label>
          </div>

          {/* 进度计数 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12 }}>
            <span style={{ color: 'var(--text-muted)' }}>总计: {total}</span>
            <span style={{ color: '#10b981', fontWeight: 600 }}>完成: {completed}</span>
            {skipped > 0 && <span style={{ color: '#94a3b8' }}>跳过: {skipped}</span>}
            {failed > 0 && <span style={{ color: '#ef4444', fontWeight: 600 }}>失败: {failed}</span>}
          </div>
        </div>

        {/* 总进度条 */}
        {total > 0 && (
          <div style={{ height: 4, background: 'rgba(255,255,255,0.06)', width: '100%', position: 'relative' }}>
            <div
              style={{
                height: '100%',
                width: `${overallPercent}%`,
                background: 'linear-gradient(90deg, #3b82f6, #10b981)',
                transition: 'width 0.2s ease',
              }}
            />
          </div>
        )}

        {/* 任务列表 */}
        <div style={{ flex: 1, padding: 20, overflowY: 'auto' }}>
          {items.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-muted)' }}>
              队列为空，点击上方按钮开始导出
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {items.map((item: any) => {
                const getStatusBadge = () => {
                  switch (item.status) {
                    case 'done':
                      return <span style={{ color: '#10b981', display: 'flex', alignItems: 'center', gap: 4 }}><CheckCircle2 size={13} />完成</span>;
                    case 'encoding':
                      return <span style={{ color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 4 }}><Play size={13} className="animate-pulse" />⚡ GPU加速编码 {item.percent}%</span>;
                    case 'stills':
                      return <span style={{ color: '#fbbf24', display: 'flex', alignItems: 'center', gap: 4 }}><Layers size={13} />渲染卡片覆层...</span>;
                    case 'probing':
                      return <span style={{ color: '#c084fc', display: 'flex', alignItems: 'center', gap: 4 }}><Clock size={13} />探测素材中</span>;
                    case 'skipped':
                      return <span style={{ color: '#94a3b8' }}>已跳过 (已存在)</span>;
                    case 'failed':
                      return <span style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: 4 }}><AlertCircle size={13} />失败</span>;
                    default:
                      return <span style={{ color: 'var(--text-muted)' }}>等待中</span>;
                  }
                };

                return (
                  <div
                    key={item.id}
                    style={{
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 8,
                      padding: '10px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      contentVisibility: 'auto',
                      containIntrinsicSize: '0 64px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>#{item.index}</span>
                        <span>
                          {(() => {
                            const rawTitle =
                              item?.row?.exportName ||
                              item?.row?.texts?.title ||
                              (typeof item?.row?.longVideo === 'string' && item.row.longVideo
                                ? item.row.longVideo.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '')
                                : `任务_${item?.index || item?.id || '1'}`);
                            return item?.outputPath
                              ? item.outputPath.split(/[\\/]/).pop()?.replace(/\.mp4$/i, '')
                              : includeIndex
                              ? applyIndexPrefix(rawTitle, item?.index || 1, indexFormat)
                              : rawTitle;
                          })()}
                        </span>
                      </div>
                      <div style={{ fontSize: 12 }}>{getStatusBadge()}</div>
                    </div>

                    {/* 单行进度条 */}
                    {item.status === 'encoding' && (
                      <div>
                        <div style={{ height: 4, background: 'rgba(255,255,255,0.08)', borderRadius: 2, overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${item.percent || 0}%`,
                              background: '#38bdf8',
                              transition: 'width 0.15s ease',
                            }}
                          />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                          <span>帧率: {item.fps || 0} fps</span>
                          <span style={{ color: '#38bdf8' }}>速度: {item.speed ? `${item.speed.trim()} 实时倍速` : '计算中...'}</span>
                        </div>
                      </div>
                    )}

                    {item.error && (
                      <div style={{ fontSize: 11, color: '#f87171' }}>
                        错误原因: {item.error}
                      </div>
                    )}

                    {item.status === 'done' && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        耗时: {item.elapsedMs != null ? (item.elapsedMs / 1000).toFixed(1) : 0}s | 产物: {item.outputPath || ''}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
