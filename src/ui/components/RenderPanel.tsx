import React, { useState, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import { parseRangeString } from '../../shared/range.js';
import { resolveBaseName, type ExportNamingConfig } from '../../shared/naming.js';
import { ExportNamingControl } from './ExportNamingControl.js';
import {
  computeExportPreviewBaseNames,
  exportNamingConfigToServerPatch,
  loadExportNamingConfig,
  loadImportTitleRule,
  persistExportNamingConfig,
} from '../utils/namingPrefs.js';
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
  Gauge,
  Calendar,
  Settings,
  Trash2,
  ArrowUpToLine,
  ListPlus,
} from 'lucide-react';

export const RenderPanel: React.FC = () => {
  const {
    dialogs,
    openDialog,
    closeDialog,
    project,
    settings,
    presets,
    activeTabId,
    selectedRowIds,
    queueState,
    setOutputDir,
    updateProjectDefaults,
  } = useStore(
    useShallow((s) => ({
      dialogs: s.dialogs,
      openDialog: s.openDialog,
      closeDialog: s.closeDialog,
      project: s.project,
      settings: s.settings,
      presets: s.presets,
      activeTabId: s.activeTabId,
      selectedRowIds: s.selectedRowIds,
      queueState: s.queueState,
      setOutputDir: s.setOutputDir,
      updateProjectDefaults: s.updateProjectDefaults,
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
  const [queueFilter, setQueueFilter] = useState<'all' | 'active' | 'done' | 'failed'>('all');
  const [enqueueNotice, setEnqueueNotice] = useState('');

  // 导出文件命名与子目录归档配置（与全局设置中心 100% 同源）
  const [exportConfig, setExportConfig] = useState<ExportNamingConfig>(() =>
    loadExportNamingConfig(settings || undefined)
  );
  const autoDateFolder =
    exportConfig.subfolderMode === 'date' ||
    exportConfig.subfolderMode === 'date_tab' ||
    exportConfig.subfolderMode === 'date_layout';

  // 资源控制模式：'silent' (后台静默低占用，不卡顿电脑) vs 'full' (全力极速渲染)
  const [performanceMode, setPerformanceMode] = useState<'silent' | 'full'>(() => {
    const saved = localStorage.getItem('split_studio_perf_mode');
    return (saved as any) || 'silent';
  });

  // 视频画质档位：'ultra' (原画超清) | 'high' (高清标准 · 默认) | 'fast' (轻量极速 · 最小不糊体积)
  const [videoQuality, setVideoQuality] = useState<'ultra' | 'high' | 'fast'>(() => {
    const saved = localStorage.getItem('split_studio_video_quality');
    return saved === 'ultra' || saved === 'high' || saved === 'fast' ? saved : 'high';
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
      setExportConfig(loadExportNamingConfig(useStore.getState().settings || undefined));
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

  const namingSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingNamingPatchRef = useRef<Record<string, any>>({});

  React.useEffect(() => {
    return () => {
      if (namingSyncTimerRef.current) {
        clearTimeout(namingSyncTimerRef.current);
      }
    };
  }, []);

  const updateNamingOpt = (
    patch: Partial<ExportNamingConfig>,
    debounceSync = false
  ) => {
    const merged = persistExportNamingConfig(patch, exportConfig);
    setExportConfig(merged);

    const serverPatch = exportNamingConfigToServerPatch(patch);
    pendingNamingPatchRef.current = { ...pendingNamingPatchRef.current, ...serverPatch };

    const flushSave = () => {
      const payload = pendingNamingPatchRef.current;
      pendingNamingPatchRef.current = {};
      if (Object.keys(payload).length === 0) return;
      api
        .saveSettings(payload)
        .then((updated) => useStore.setState({ settings: updated }))
        .catch(() => {});
    };

    if (namingSyncTimerRef.current) {
      clearTimeout(namingSyncTimerRef.current);
      namingSyncTimerRef.current = null;
    }
    if (debounceSync) {
      namingSyncTimerRef.current = setTimeout(flushSave, 300);
    } else {
      flushSave();
    }
  };

  // 实时计算前 2 个任务的导出文件名预览（与后端 resolveBaseName + dedupeNames 100% 同源）
  const previewNames = useMemo(() => {
    if (!rows || rows.length === 0) return [];
    const importRule = loadImportTitleRule(settings || undefined);
    return computeExportPreviewBaseNames(
      rows.slice(0, 2),
      project,
      presets,
      currentTab,
      exportConfig,
      importRule
    ).map((base) => `${base}.mp4`);
  }, [rows, presets, project, currentTab, settings, exportConfig]);

  if (!dialogs.render) return null;

  const items = queueState?.items || [];
  const total = queueState?.total || 0;
  const completed = queueState?.completed || 0;
  const failed = queueState?.failed || 0;
  const skipped = queueState?.skipped || 0;
  const pendingCount =
    queueState?.pending ?? items.filter((i: any) => i.status === 'pending').length;
  const runningCount =
    queueState?.running ??
    items.filter(
      (i: any) => i.status === 'probing' || i.status === 'stills' || i.status === 'encoding'
    ).length;
  const finishedCount = completed + failed + skipped;
  const isRunning = Boolean(queueState?.isRunning) || runningCount > 0;

  const overallPercent = total > 0 ? Math.round(((completed + skipped) / total) * 100) : 0;

  const filteredItems = items.filter((i: any) => {
    if (queueFilter === 'active') {
      return (
        i.status === 'pending' ||
        i.status === 'probing' ||
        i.status === 'stills' ||
        i.status === 'encoding'
      );
    }
    if (queueFilter === 'done') return i.status === 'done' || i.status === 'skipped';
    if (queueFilter === 'failed') return i.status === 'failed';
    return true;
  });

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
    const showTip = (msg: string) => {
      setEnqueueNotice(msg);
      setTimeout(() => setEnqueueNotice(''), 3200);
    };
    const base = (outputDir || project.outputDir || '').trim();
    const joinSub = (root: string, sub: string) => {
      const sep = root.includes('\\') ? '\\' : '/';
      return `${root.replace(/[\\/]+$/, '')}${sep}${sub}`;
    };

    if (openBase) {
      if (!base) {
        showTip('请先设置导出根目录');
        return;
      }
      const ok = await api.openFolderInExplorer(base);
      if (!ok) showTip('打开根目录失败，请确认该路径存在或云盘已挂载');
      return;
    }

    // 1) 优先打开当前/最近批次的实际归档目录
    const activeDir = queueState?.outputDir?.trim();
    if (activeDir) {
      const ok = await api.openFolderInExplorer(activeDir);
      if (ok) return;
    }

    // 2) 其次尝试预期日期子目录（尚未开始渲染时可能还未创建）
    if (autoDateFolder && nextDateFolder && base) {
      const full = joinSub(base, nextDateFolder);
      const ok = await api.openFolderInExplorer(full);
      if (ok) return;
    }

    // 3) 若子目录尚未创建，自动回退打开导出根目录并提示，绝不静默无反应
    if (base) {
      const ok = await api.openFolderInExplorer(base);
      if (ok) {
        showTip('本次子目录尚未生成，已为您打开导出根目录');
      } else {
        showTip('打开目录失败，请确认导出路径存在或云盘已挂载');
      }
      return;
    }

    showTip('请先设置导出根目录');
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

      const wasRunning = isRunning || pendingCount > 0;
      await api.startRenderQueue({
        projectName: project.name,
        tabId: activeTabId,
        project,
        rowIds: ids,
        overwrite,
        concurrency,
        outputDir: outputDir || project.outputDir,
        includeIndex: exportConfig.includeIndex,
        indexFormat: exportConfig.indexFormat,
        startIndex: exportConfig.startIndex,
        nameSource: exportConfig.nameSource,
        customTemplate: exportConfig.customTemplate,
        customPrefix: exportConfig.customPrefix,
        customSuffix: exportConfig.customSuffix,
        includeLayoutTag: exportConfig.includeLayoutTag,
        dateFormat: exportConfig.dateFormat,
        scheduleStartDate: exportConfig.scheduleStartDate,
        schedulePerDay: exportConfig.schedulePerDay,
        maxTitleLength: exportConfig.maxTitleLength,
        illegalCharMode: exportConfig.illegalCharMode,
        subfolderMode: exportConfig.subfolderMode,
        performanceMode,
        videoQuality,
        maxFileSizeMB: null,
        autoDateFolder,
      });
      setEnqueueNotice(
        wasRunning
          ? `已追加 ${ids.length} 条任务进入渲染队列（来自「${currentTab?.name || '当前批次'}」）`
          : `已启动渲染队列（共 ${ids.length} 条）`
      );
      setTimeout(() => setEnqueueNotice(''), 3200);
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

  const handleRetryFailed = async (jobId?: string) => {
    try {
      await api.retryFailedQueue(jobId);
      setEnqueueNotice(jobId ? '已将该失败任务重新加入队列' : `已将 ${failed} 条失败任务重新加入队列`);
      setTimeout(() => setEnqueueNotice(''), 2600);
    } catch (err) {
      alert(`重试失败: ${(err as Error).message}`);
    }
  };

  const handleClearFinished = async () => {
    await api.clearFinishedQueue();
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
            <span>渲染与导出队列监控</span>
            {(() => {
              const forceCpu = settings?.encoder === 'libx264';
              const probed = Boolean(settings?.hardware?.probed);
              const nvencOk = Boolean(settings?.hardware?.nvencAvailable);
              const vtOk = Boolean(settings?.hardware?.videotoolboxAvailable);
              const useVt =
                !forceCpu && vtOk && !(settings?.encoder === 'h264_nvenc' && nvencOk);
              const useNvenc = !forceCpu && !useVt && nvencOk;
              const useGpu = useVt || useNvenc || (!forceCpu && !probed);
              const badgeText = useVt
                ? '⚡ Apple VideoToolbox 硬件加速'
                : useNvenc
                ? '⚡ NVENC 显卡加速'
                : !forceCpu && !probed
                ? '⚡ 硬件加速自动检测'
                : '🖥️ CPU 兼容模式 (libx264)';
              const badgeTitle = useVt
                ? '将优先使用 Apple VideoToolbox 硬件编码与硬解（异常时自动回退 CPU libx264）'
                : useNvenc
                ? '将优先使用 NVIDIA NVENC 显卡硬件加速（异常时自动回退 CPU）'
                : !forceCpu && !probed
                ? '将自动检测本机硬件加速（Windows NVENC / macOS Apple VideoToolbox）'
                : '本机无可用硬件编码器（NVENC / VideoToolbox）或已设为 CPU 编码，使用 libx264 稳定兼容导出';
              return (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 10,
                    background: useGpu ? 'rgba(16, 185, 129, 0.14)' : 'rgba(56, 189, 248, 0.14)',
                    border: useGpu ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(56, 189, 248, 0.35)',
                    color: useGpu ? '#34d399' : '#7dd3fc',
                  }}
                  title={badgeTitle}
                >
                  {badgeText}
                </span>
              );
            })()}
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
                disabled={isStarting}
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
                title="浏览并选择视频导出的自定义根文件夹（运行中修改仅对新追加排队批次生效）"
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

            {/* 本次归档目录提示（如有） */}
            {queueState?.outputDir && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', fontSize: 11, paddingLeft: 100 }}>
                <span
                  style={{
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
                    本次归档目标: <strong style={{ color: '#fff' }}>{queueState.outputDir.split(/[\\/]/).pop()}</strong>
                  </span>
                </span>
              </div>
            )}
          </div>

          {/* 2. 导出文件命名规则与子目录归档（大白话下拉 + 自由组合 + 实时预览） */}
          <ExportNamingControl
            config={exportConfig}
            onChange={updateNamingOpt}
            previewNames={previewNames}
            nextDateFolder={nextDateFolder}
            showSubfolderOption
            disabled={isStarting}
            compact
          />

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
                  disabled={isStarting}
                  style={{
                    padding: '3px 12px',
                    fontSize: 11,
                    fontWeight: performanceMode === 'silent' ? 700 : 500,
                    borderRadius: 4,
                    cursor: isStarting ? 'not-allowed' : 'pointer',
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
                  disabled={isStarting}
                  style={{
                    padding: '3px 12px',
                    fontSize: 11,
                    fontWeight: performanceMode === 'full' ? 700 : 500,
                    borderRadius: 4,
                    cursor: isStarting ? 'not-allowed' : 'pointer',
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
                      disabled={isStarting}
                      style={{
                        padding: '2px 8px',
                        fontSize: 11,
                        fontWeight: isSelected ? 700 : 500,
                        borderRadius: 3,
                        cursor: isStarting ? 'not-allowed' : 'pointer',
                        border: isSelected ? activeBorder : '1px solid var(--border-subtle)',
                        background: isSelected ? activeBg : 'rgba(255, 255, 255, 0.04)',
                        color: isSelected ? activeColor : 'var(--text-muted)',
                        transition: 'all 0.15s ease',
                      }}
                      title={
                        isSilent
                          ? `后台静默并行 ${t} 任务（${settings?.hardware?.platform === 'darwin' || (typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent)) ? 'macOS 低优先级后台' : 'Windows 空闲优先级'} + 智能保留核心，不影响日常操作）`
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
                ? `🛡️ ${settings?.hardware?.platform === 'darwin' || (typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent)) ? 'macOS 低优先级后台' : 'Windows 空闲优先级'} + ${concurrency} 任务并发 + 智能保留核心，不影响日常操作`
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
                      tip: '1080×1920 · CQ26 + 峰值 3.5Mbps + AQ 画质保护 + 128k 音频 — 约 15~22MB/分钟，体积最小且不糊画质',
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
                      disabled={isStarting}
                      style={{
                        padding: '3px 12px',
                        fontSize: 11,
                        fontWeight: isSel ? 700 : 500,
                        borderRadius: 4,
                        cursor: isStarting ? 'not-allowed' : 'pointer',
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
                ? '🚀 1080P 小体积保清晰度 · CQ26 + 峰值 3.5Mbps + 128k 音频 (约 15~22MB/分钟 · 省体积不发糊)'
                : '✨ 1080P Bicubic + CQ19 + 2s 关键帧 · 前瞻码率 (约 14~24MB/15s · 主力推荐)'}
            </span>
          </div>

          {/* 5. 时长控制开关（默认关闭：开启后仅对超过 3 分钟的主视频自动提速压至 2:59 内，副视频保持 1.0× 原速） */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, minWidth: 90, fontWeight: 600 }}>
                <Clock size={14} color="#34d399" />
                <span>时长控制:</span>
              </span>
              {(() => {
                const capOn = Boolean(project.defaults?.longAutoCapThreeMin ?? false);
                return (
                  <button
                    type="button"
                    disabled={isStarting}
                    onClick={() => updateProjectDefaults({ longAutoCapThreeMin: !capOn })}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '3px 12px',
                      fontSize: 11,
                      fontWeight: capOn ? 700 : 500,
                      borderRadius: 4,
                      cursor: isStarting ? 'not-allowed' : 'pointer',
                      border: capOn ? '1px solid #10b981' : '1px solid var(--border-subtle)',
                      background: capOn ? 'rgba(16, 185, 129, 0.20)' : 'rgba(255, 255, 255, 0.04)',
                      color: capOn ? '#34d399' : 'var(--text-muted)',
                      transition: 'all 0.15s ease',
                    }}
                    title="默认关闭；开启后仅对超过 3 分钟的主视频自动调速（不限 2 倍）压到 2:59 以内，反应副视频保持 1.0× 原速"
                  >
                    <span>{capOn ? '☑' : '☐'}</span>
                    <span>⏱️ 自动调速 / 不超过3分钟</span>
                  </button>
                );
              })()}
            </div>
            <span style={{ fontSize: 11, color: project.defaults?.longAutoCapThreeMin ? '#34d399' : 'var(--text-muted)' }}>
              {project.defaults?.longAutoCapThreeMin
                ? '⏱️ 已开启：仅超过 3 分钟的主视频自动提速压至 2:59 内（保音调），≤3 分钟与反应视频保持原速'
                : '默认关闭：所有主视频按原始或手动设定倍速导出'}
            </span>
          </div>
        </div>

        {/* 顶部控制与进度总览（支持运行中随时追加排队） */}
        <div
          style={{
            padding: '12px 20px',
            background: 'var(--bg-app)',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                onClick={() => handleStartRender()}
                className="primary"
                disabled={isStarting || rows.length === 0}
                style={{
                  padding: '7px 15px',
                  ...(isRunning
                    ? {
                        background: 'linear-gradient(135deg, #059669, #10b981)',
                        borderColor: '#34d399',
                      }
                    : {}),
                }}
                title={
                  isRunning
                    ? '当前队列正在渲染中：点击将本表/所选任务直接追加到队尾自动排队'
                    : '将当前选中的任务（或整个工作表）加入渲染队列并开始导出'
                }
              >
                {isRunning ? <ListPlus size={14} /> : <Play size={14} />}
                <span>
                  {isRunning
                    ? selectedRowIds.length > 0
                      ? `+ 加入队列 (已选 ${selectedRowIds.length} 行)`
                      : `+ 加入队列 (本表 ${rows.length} 行)`
                    : selectedRowIds.length > 0
                    ? `导出已选 ${selectedRowIds.length} 行`
                    : `导出本批次 (${rows.length} 行)`}
                </span>
              </button>

              {/* Canva 风格手动范围快速导出 / 追加排队 */}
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
                    width: 96,
                    height: 22,
                    fontSize: 11,
                    padding: '0 5px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 3,
                    color: '#fff',
                    outline: 'none',
                  }}
                  title="输入 1-10、149, 151 或 1-5, 8；运行中按回车也会自动追加到队尾排队"
                />
                <button
                  onClick={handleStartRangeRender}
                  className="ghost"
                  disabled={isStarting || !rangeInput.trim()}
                  style={{
                    height: 22,
                    padding: '0 8px',
                    fontSize: 11,
                    color: rangeInput.trim() ? (isRunning ? '#34d399' : '#38bdf8') : 'var(--text-muted)',
                    fontWeight: 600,
                    cursor: rangeInput.trim() ? 'pointer' : 'not-allowed',
                  }}
                  title={isRunning ? '将指定范围任务追加到当前渲染队列末尾' : '根据上方输入的范围立即启动导出'}
                >
                  {isRunning ? '+ 按范围排队' : '按范围导出'}
                </button>
              </div>

              {(isRunning || pendingCount > 0) && (
                <button onClick={handleCancelAll} className="danger" style={{ padding: '6px 12px', fontSize: 12 }}>
                  <Square size={13} />
                  <span>全部取消</span>
                </button>
              )}

              {failed > 0 && (
                <button
                  onClick={() => void handleRetryFailed()}
                  className="ghost"
                  style={{
                    color: '#f87171',
                    padding: '5px 10px',
                    fontSize: 12,
                    border: '1px solid rgba(248, 113, 113, 0.35)',
                    borderRadius: 5,
                  }}
                >
                  <RotateCcw size={13} />
                  <span>重试失败 ({failed})</span>
                </button>
              )}

              {finishedCount > 0 && (
                <button
                  onClick={() => void handleClearFinished()}
                  className="ghost"
                  style={{
                    color: '#94a3b8',
                    padding: '5px 10px',
                    fontSize: 12,
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 5,
                  }}
                  title="清理已完成/跳过/失败的列表记录（不影响正在渲染与排队中的任务）"
                >
                  <Trash2 size={13} />
                  <span>清理已结束 ({finishedCount})</span>
                </button>
              )}

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', marginLeft: 4 }}>
                <input
                  type="checkbox"
                  checked={overwrite}
                  onChange={(e) => setOverwrite(e.target.checked)}
                />
                <span>覆盖已存在视频</span>
              </label>
            </div>

            {/* 进度计数 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12 }}>
              <span style={{ color: 'var(--text-muted)' }}>总计: {total}</span>
              {runningCount > 0 && <span style={{ color: '#38bdf8', fontWeight: 600 }}>渲染中: {runningCount}</span>}
              {pendingCount > 0 && <span style={{ color: '#fbbf24', fontWeight: 600 }}>排队: {pendingCount}</span>}
              <span style={{ color: '#10b981', fontWeight: 600 }}>完成: {completed}</span>
              {skipped > 0 && <span style={{ color: '#94a3b8' }}>跳过: {skipped}</span>}
              {failed > 0 && <span style={{ color: '#ef4444', fontWeight: 600 }}>失败: {failed}</span>}
            </div>
          </div>

          {/* 队列状态与追加排队提示条 */}
          {(isRunning || enqueueNotice) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '5px 10px',
                borderRadius: 6,
                background: enqueueNotice
                  ? 'rgba(16, 185, 129, 0.14)'
                  : 'rgba(56, 189, 248, 0.1)',
                border: enqueueNotice
                  ? '1px solid rgba(52, 211, 153, 0.35)'
                  : '1px solid rgba(56, 189, 248, 0.25)',
                fontSize: 11.5,
                color: enqueueNotice ? '#6ee7b7' : '#bae6fd',
              }}
            >
              <span>
                {enqueueNotice ||
                  '⚡ 队列正在后台渲染：可随时关闭弹窗切换到其他工作表/工程，再打开点「+ 加入队列」继续追加排队，已排队批次会自动保存快照互不干扰。'}
              </span>
              {isRunning && (
                <span style={{ fontSize: 11, color: '#7dd3fc', flexShrink: 0, fontWeight: 600 }}>
                  当前表: {currentTab?.name || '默认批次'}
                </span>
              )}
            </div>
          )}

          {/* 队列状态筛选条 */}
          {items.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
              {(
                [
                  { key: 'all', label: `全部 (${total})` },
                  { key: 'active', label: `进行中与排队 (${runningCount + pendingCount})` },
                  { key: 'done', label: `已完成 (${completed + skipped})` },
                  { key: 'failed', label: `失败 (${failed})` },
                ] as const
              ).map((tab) => {
                const active = queueFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setQueueFilter(tab.key)}
                    style={{
                      padding: '2px 10px',
                      borderRadius: 12,
                      fontSize: 11,
                      fontWeight: active ? 700 : 500,
                      background: active ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                      border: active ? '1px solid #38bdf8' : '1px solid var(--border-subtle)',
                      color: active ? '#7dd3fc' : 'var(--text-muted)',
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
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
        <div style={{ flex: 1, padding: '14px 20px', overflowY: 'auto' }}>
          {filteredItems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-muted)' }}>
              {items.length === 0
                ? '队列为空，点击上方按钮开始导出或加入排队'
                : '当前筛选分类下暂无任务'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {filteredItems.map((item: any) => {
                const isPending = item.status === 'pending';
                const isActiveItem =
                  item.status === 'probing' || item.status === 'stills' || item.status === 'encoding';
                const folderTag = (item.targetOutputDir || '').split(/[\\/]/).filter(Boolean).pop();
                const batchTag = item.tabName
                  ? item.projectName && item.projectName !== project?.name
                    ? `${item.projectName} · ${item.tabName}`
                    : item.tabName
                  : '';

                const getStatusBadge = () => {
                  switch (item.status) {
                    case 'done':
                      return <span style={{ color: '#10b981', display: 'flex', alignItems: 'center', gap: 4 }}><CheckCircle2 size={13} />完成</span>;
                    case 'encoding':
                      return <span style={{ color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 4 }}><Play size={13} className="animate-pulse" />⚡ 编码中 {item.percent}%</span>;
                    case 'stills':
                      return <span style={{ color: '#fbbf24', display: 'flex', alignItems: 'center', gap: 4 }}><Layers size={13} />渲染卡片覆层...</span>;
                    case 'probing':
                      return <span style={{ color: '#c084fc', display: 'flex', alignItems: 'center', gap: 4 }}><Clock size={13} />探测素材中</span>;
                    case 'skipped':
                      return <span style={{ color: '#94a3b8' }}>已跳过 (已存在)</span>;
                    case 'failed':
                      return <span style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: 4 }}><AlertCircle size={13} />失败</span>;
                    default:
                      return <span style={{ color: '#fbbf24', display: 'flex', alignItems: 'center', gap: 4 }}><Clock size={12} />排队等待</span>;
                  }
                };

                return (
                  <div
                    key={item.id}
                    style={{
                      background: isActiveItem ? 'rgba(56, 189, 248, 0.08)' : 'var(--bg-input)',
                      border: isActiveItem
                        ? '1px solid rgba(56, 189, 248, 0.45)'
                        : '1px solid var(--border-subtle)',
                      borderRadius: 8,
                      padding: '10px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      contentVisibility: 'auto',
                      containIntrinsicSize: '0 64px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 13 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, minWidth: 0, flex: 1 }}>
                        <span style={{ color: 'var(--text-muted)', fontSize: 11, flexShrink: 0 }}>#{item.index}</span>
                        {batchTag && (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: 4,
                              background: 'rgba(99, 102, 241, 0.16)',
                              border: '1px solid rgba(129, 140, 248, 0.35)',
                              color: '#c7d2fe',
                              flexShrink: 0,
                              maxWidth: 150,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={`来源工作表：${batchTag}`}
                          >
                            {batchTag}
                          </span>
                        )}
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            minWidth: 0,
                          }}
                        >
                          {(() => {
                            if (item?.outputPath) {
                              return item.outputPath.split(/[\\/]/).pop()?.replace(/\.mp4$/i, '');
                            }
                            return resolveBaseName(
                              item?.row?.exportName || '',
                              project?.naming,
                              project?.defaults?.exportNamePattern || '{index}_{title}',
                              {
                                index: item?.index || 1,
                                id: item?.row?.id || item?.id || '1',
                                title: item?.row?.texts?.title || '',
                                longVideoPath: item?.row?.longVideo || '',
                                presetName: '默认',
                                layout: item?.row?.layout || item?.tabLayout || currentTab?.layout || 'split2',
                                canvasRatio:
                                  item?.row?.canvasRatio ||
                                  currentTab?.canvasRatio ||
                                  project?.defaults?.canvasRatio ||
                                  '9:16',
                                tabName: item?.tabName || currentTab?.name || '',
                              },
                              {
                                nameSource: exportConfig.nameSource,
                                customTemplate: exportConfig.customTemplate,
                                customPrefix: exportConfig.customPrefix,
                                customSuffix: exportConfig.customSuffix,
                                includeLayoutTag: exportConfig.includeLayoutTag,
                                includeIndex: exportConfig.includeIndex,
                                indexFormat: exportConfig.indexFormat,
                                startIndex: exportConfig.startIndex,
                                dateFormat: exportConfig.dateFormat,
                                scheduleStartDate: exportConfig.scheduleStartDate,
                                schedulePerDay: exportConfig.schedulePerDay,
                                maxTitleLength: exportConfig.maxTitleLength,
                                illegalCharMode: exportConfig.illegalCharMode,
                                subfolderMode: exportConfig.subfolderMode,
                                importTitleRule: loadImportTitleRule(settings || undefined),
                              }
                            );
                          })()}
                        </span>
                        {folderTag && (isPending || isActiveItem) && (
                          <span
                            style={{
                              fontSize: 10,
                              color: '#94a3b8',
                              background: 'rgba(255,255,255,0.05)',
                              padding: '1px 5px',
                              borderRadius: 4,
                              flexShrink: 0,
                            }}
                            title={`输出目录：${item.targetOutputDir}`}
                          >
                            📂 {folderTag}
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <div style={{ fontSize: 12 }}>{getStatusBadge()}</div>

                        {isPending && (
                          <>
                            <button
                              type="button"
                              onClick={() => void api.prioritizeQueueItem(item.id)}
                              className="ghost"
                              style={{
                                height: 22,
                                padding: '0 6px',
                                fontSize: 10.5,
                                color: '#7dd3fc',
                                border: '1px solid rgba(56, 189, 248, 0.35)',
                                borderRadius: 4,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                              }}
                              title="插队置顶：排到待渲染队列最前面优先导出"
                            >
                              <ArrowUpToLine size={11} />
                              <span>插队</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void api.removeQueueItem(item.id)}
                              className="ghost"
                              style={{
                                height: 22,
                                width: 22,
                                padding: 0,
                                color: '#fca5a5',
                                border: '1px solid rgba(239, 68, 68, 0.35)',
                                borderRadius: 4,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                              title="移出排队列表"
                            >
                              <X size={11} />
                            </button>
                          </>
                        )}

                        {isActiveItem && (
                          <button
                            type="button"
                            onClick={() => void api.cancelRenderQueue(item.id)}
                            className="ghost"
                            style={{
                              height: 22,
                              padding: '0 6px',
                              fontSize: 10.5,
                              color: '#fca5a5',
                              border: '1px solid rgba(239, 68, 68, 0.38)',
                              borderRadius: 4,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                            }}
                            title="仅取消当前正在渲染的这一条（其余排队继续）"
                          >
                            <Square size={10} />
                            <span>取消</span>
                          </button>
                        )}

                        {item.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => void handleRetryFailed(item.id)}
                            className="ghost"
                            style={{
                              height: 22,
                              padding: '0 6px',
                              fontSize: 10.5,
                              color: '#34d399',
                              border: '1px solid rgba(52, 211, 153, 0.38)',
                              borderRadius: 4,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                            }}
                            title="重新加入渲染队列"
                          >
                            <RotateCcw size={10.5} />
                            <span>重试</span>
                          </button>
                        )}
                      </div>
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
                        耗时: {item.elapsedMs != null ? (item.elapsedMs / 1000).toFixed(1) : 0}s
                        {item.encoderUsed
                          ? ` | 编码: ${item.encoderUsed === 'h264_nvenc' ? 'NVENC' : item.encoderUsed === 'h264_videotoolbox' ? 'VideoToolbox' : 'CPU'}`
                          : ''}
                        {' '}| 产物: {item.outputPath || ''}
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
