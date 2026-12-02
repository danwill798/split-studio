import React, { useState, useEffect } from 'react';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import {
  X,
  Settings as SettingsIcon,
  Check,
  Zap,
  FolderOpen,
  Leaf,
  Gauge,
  Calendar,
  Hash,
  Cpu,
  ChevronDown,
  ChevronRight,
  Plug,
  Copy,
} from 'lucide-react';

export const SettingsDialog: React.FC = () => {
  const { dialogs, closeDialog, settings, project, setOutputDir: setProjectOutputDir } = useStore();

  const [ffmpegPath, setFfmpegPath] = useState('');
  const [ffprobePath, setFfprobePath] = useState('');
  const [encoder, setEncoder] = useState<'h264_nvenc' | 'h264_videotoolbox' | 'libx264'>('h264_nvenc');
  const [videoQuality, setVideoQuality] = useState<'ultra' | 'high' | 'fast'>('high');
  const [concurrency, setConcurrency] = useState(2);
  const [performanceMode, setPerformanceMode] = useState<'silent' | 'full'>('silent');
  const [outputDir, setOutputDir] = useState('');
  const [syncToCurrentProject, setSyncToCurrentProject] = useState(true);
  const [autoDateFolder, setAutoDateFolder] = useState(true);
  const [includeIndex, setIncludeIndex] = useState(true);
  const [indexFormat, setIndexFormat] = useState<'pad3' | 'pad2' | 'num' | 'dot'>('pad3');
  const [mcpEnabled, setMcpEnabled] = useState(false);
  const [copiedMcpTip, setCopiedMcpTip] = useState('');
  const [showAdvancedToolchain, setShowAdvancedToolchain] = useState(false);

  const [checkResult, setCheckResult] = useState<any>(null);
  const [isChecking, setIsChecking] = useState(false);

  useEffect(() => {
    if (dialogs.settings) {
      const savedConc = localStorage.getItem('split_studio_concurrency');
      const savedPerf = localStorage.getItem('split_studio_perf_mode') as 'silent' | 'full' | null;
      const savedQual = localStorage.getItem('split_studio_video_quality') as 'ultra' | 'high' | 'fast' | null;
      const savedDate = localStorage.getItem('split_studio_auto_date_folder');
      const savedIdx = localStorage.getItem('split_studio_include_index');
      const savedFmt = localStorage.getItem('split_studio_index_format') as any;

      setFfmpegPath(settings?.ffmpegPath || '');
      setFfprobePath(settings?.ffprobePath || '');
      setEncoder(settings?.encoder || 'h264_nvenc');
      setVideoQuality(savedQual || settings?.videoQuality || 'high');
      setConcurrency(
        savedConc
          ? Math.max(1, Math.min(4, Number(savedConc)))
          : settings?.concurrency || 2
      );
      setPerformanceMode(savedPerf || settings?.performanceMode || 'silent');
      setOutputDir(project?.outputDir || settings?.outputDir || '');
      setAutoDateFolder(
        savedDate !== null ? savedDate === 'true' : (settings?.autoDateFolder ?? true)
      );
      setIncludeIndex(
        savedIdx !== null ? savedIdx === 'true' : (settings?.includeIndex ?? true)
      );
      setIndexFormat(savedFmt || settings?.indexFormat || 'pad3');
      setMcpEnabled(Boolean(settings?.mcpEnabled));
      setCopiedMcpTip('');
    }
  }, [dialogs.settings, settings, project?.outputDir]);

  if (!dialogs.settings) return null;

  const handlePickOutputDir = async () => {
    const picked = await api.pickFolder();
    if (picked) {
      setOutputDir(picked);
    }
  };

  const handleOpenOutputDir = async () => {
    if (outputDir) {
      await api.openFolderInExplorer(outputDir);
    }
  };

  const handleCheck = async () => {
    setIsChecking(true);
    try {
      const res = await api.checkSettings();
      setCheckResult(res);
    } catch (err) {
      alert(`检测失败: ${(err as Error).message}`);
    } finally {
      setIsChecking(false);
    }
  };

  const handleSave = async () => {
    try {
      const clampedConc = Math.max(1, Math.min(4, concurrency));
      const updated = await api.saveSettings({
        ffmpegPath,
        ffprobePath,
        encoder,
        videoQuality,
        concurrency: clampedConc,
        performanceMode,
        autoDateFolder,
        includeIndex,
        indexFormat,
        mcpEnabled,
        outputDir,
      });

      // 同步写入 localStorage，确保顶栏与导出面板即时联动
      localStorage.setItem('split_studio_concurrency', String(clampedConc));
      localStorage.setItem('split_studio_perf_mode', performanceMode);
      localStorage.setItem('split_studio_video_quality', videoQuality);
      localStorage.setItem('split_studio_auto_date_folder', String(autoDateFolder));
      localStorage.setItem('split_studio_include_index', String(includeIndex));
      localStorage.setItem('split_studio_index_format', indexFormat);
      window.dispatchEvent(new Event('split-studio-settings-changed'));

      useStore.setState({ settings: updated });
      if (syncToCurrentProject && outputDir.trim()) {
        setProjectOutputDir(outputDir.trim());
      }
      closeDialog('settings');
    } catch (err) {
      alert(`保存设置失败: ${(err as Error).message}`);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('settings')} style={{ zIndex: 100005 }}>
      <div
        className="modal-content"
        style={{
          width: 680,
          maxWidth: '94vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#121226',
          border: '1px solid #2a2a50',
          boxShadow: '0 24px 64px rgba(0,0,0,0.8)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部标题 */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid #222244',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'linear-gradient(90deg, rgba(56, 189, 248, 0.12), rgba(99, 102, 241, 0.12))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: '#f8fafc' }}>
            <SettingsIcon size={18} color="#38bdf8" />
            <span>⚙️ 全局设置中心（并发线程 · 静默/全速模式 · 默认下载导出路径）</span>
          </div>
          <button onClick={() => closeDialog('settings')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 内容区 */}
        <div style={{ padding: 20, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* ══════════ 1. 默认成片保存/下载路径与归档规则 ══════════ */}
          <div
            style={{
              background: '#0d0d1d',
              border: '1px solid #232346',
              borderRadius: 8,
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 6 }}>
                <FolderOpen size={15} color="#f59e0b" />
                <span>1. 成片下载 / 导出保存路径</span>
              </span>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#94a3b8', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={syncToCurrentProject}
                  onChange={(e) => setSyncToCurrentProject(e.target.checked)}
                />
                <span>同时应用到当前打开的工程</span>
              </label>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={outputDir}
                onChange={(e) => setOutputDir(e.target.value)}
                placeholder="例如: C:\Users\YourName\Videos\Split Studio"
                style={{
                  flex: 1,
                  fontFamily: 'monospace',
                  fontSize: 12,
                  background: '#16162e',
                  border: '1px solid #2e2e56',
                  color: '#e2e8f0',
                  padding: '6px 10px',
                  borderRadius: 5,
                }}
              />
              <button
                onClick={handlePickOutputDir}
                className="ghost"
                style={{
                  padding: '0 12px',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#38bdf8',
                  background: 'rgba(56, 189, 248, 0.12)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  borderRadius: 5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <FolderOpen size={14} />
                <span>浏览更改...</span>
              </button>
              <button
                onClick={handleOpenOutputDir}
                className="ghost"
                style={{
                  padding: '0 10px',
                  fontSize: 12,
                  color: '#cbd5e1',
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: 5,
                }}
                title="在 Windows 资源管理器中打开此目录"
              >
                📂 打开
              </button>
            </div>

            {/* 按日期归档 & 自动序号前缀 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2, paddingTop: 8, borderTop: '1px solid #1b1b38' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: autoDateFolder ? '#e2e8f0' : '#94a3b8', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={autoDateFolder}
                  onChange={(e) => setAutoDateFolder(e.target.checked)}
                />
                <Calendar size={13} color="#38bdf8" />
                <span>自动按当天日期新建子文件夹归档（如 <code style={{ color: '#38bdf8' }}>2026-10-17</code>，同一天多批自动顺延 <code style={{ color: '#38bdf8' }}>_02</code>, <code style={{ color: '#38bdf8' }}>_03</code>）</span>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: includeIndex ? '#e2e8f0' : '#94a3b8', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={includeIndex}
                    onChange={(e) => setIncludeIndex(e.target.checked)}
                  />
                  <Hash size={13} color="#a78bfa" />
                  <span>导出文件名自动加序号前缀（防重名、按顺序排列）</span>
                </label>

                {includeIndex && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ fontSize: 11, color: '#94a3b8' }}>序号格式:</span>
                    {(
                      [
                        { key: 'pad3', label: '001_' },
                        { key: 'pad2', label: '01_' },
                        { key: 'num', label: '1_' },
                        { key: 'dot', label: '1. ' },
                      ] as const
                    ).map((fmt) => (
                      <button
                        key={fmt.key}
                        type="button"
                        onClick={() => setIndexFormat(fmt.key)}
                        style={{
                          padding: '2px 8px',
                          fontSize: 11,
                          fontWeight: indexFormat === fmt.key ? 700 : 500,
                          borderRadius: 4,
                          border: indexFormat === fmt.key ? '1px solid #a78bfa' : '1px solid #2a2a4a',
                          background: indexFormat === fmt.key ? 'rgba(167, 139, 250, 0.22)' : '#16162e',
                          color: indexFormat === fmt.key ? '#c4b5fd' : '#94a3b8',
                          cursor: 'pointer',
                        }}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ══════════ 2. 默认运行模式（静默 vs 全速）与默认线程数 ══════════ */}
          <div
            style={{
              background: '#0d0d1d',
              border: '1px solid #232346',
              borderRadius: 8,
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 700, color: '#34d399', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Gauge size={15} color="#10b981" />
              <span>2. 默认导出运行模式 & 并发线程数</span>
            </span>

            {/* 静默 vs 全速 双卡片选择 */}
            <div>
              <div style={{ fontSize: 11.5, color: '#94a3b8', marginBottom: 6 }}>
                默认资源调度模式：
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setPerformanceMode('silent')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 7,
                    textAlign: 'left',
                    cursor: 'pointer',
                    background: performanceMode === 'silent' ? 'rgba(16, 185, 129, 0.16)' : '#15152b',
                    border: performanceMode === 'silent' ? '2px solid #10b981' : '1px solid #28284a',
                    color: '#e2e8f0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, color: performanceMode === 'silent' ? '#34d399' : '#cbd5e1' }}>
                    <Leaf size={14} color={performanceMode === 'silent' ? '#34d399' : '#64748b'} />
                    <span>🍃 后台静默模式 (推荐)</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.4 }}>
                    低进程优先级 + 限制单任务 CPU 核数，前台办公、剪辑、看网页完全不卡电脑
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPerformanceMode('full')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 7,
                    textAlign: 'left',
                    cursor: 'pointer',
                    background: performanceMode === 'full' ? 'rgba(245, 158, 11, 0.16)' : '#15152b',
                    border: performanceMode === 'full' ? '2px solid #f59e0b' : '1px solid #28284a',
                    color: '#e2e8f0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, color: performanceMode === 'full' ? '#fbbf24' : '#cbd5e1' }}>
                    <Zap size={14} color={performanceMode === 'full' ? '#fbbf24' : '#64748b'} />
                    <span>🚀 全力极速模式 (满血)</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.4 }}>
                    调动全核 CPU + GPU NVENC 满负荷并行渲染，适合挂机或追求最快出片速度
                  </div>
                </button>
              </div>
            </div>

            {/* 默认线程数 (1~4) */}
            <div>
              <div style={{ fontSize: 11.5, color: '#94a3b8', marginBottom: 6 }}>
                默认同时渲染线程数（同时导出几个视频任务）：
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                {[
                  { t: 1, title: '1 线程', desc: '最省显存与内存' },
                  { t: 2, title: '2 线程 (推荐)', desc: '速度与流畅度最佳平衡' },
                  { t: 3, title: '3 线程', desc: '高速并发合成' },
                  { t: 4, title: '4 线程 (极速)', desc: '大显存满载吞吐' },
                ].map((item) => {
                  const isSel = concurrency === item.t;
                  return (
                    <button
                      key={item.t}
                      type="button"
                      onClick={() => setConcurrency(item.t)}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        textAlign: 'center',
                        background: isSel ? 'rgba(56, 189, 248, 0.18)' : '#15152b',
                        border: isSel ? '2px solid #38bdf8' : '1px solid #28284a',
                        color: isSel ? '#38bdf8' : '#cbd5e1',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 2,
                      }}
                    >
                      <span style={{ fontSize: 12.5, fontWeight: 800 }}>{item.title}</span>
                      <span style={{ fontSize: 10, color: '#94a3b8' }}>{item.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ══════════ 3. 硬件加速与底层编码器 ══════════ */}
          <div
            style={{
              background: '#0d0d1d',
              border: '1px solid #232346',
              borderRadius: 8,
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#c084fc', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Cpu size={15} color="#c084fc" />
                <span>3. 视频编码器与显卡硬件加速</span>
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event('split-studio-open-ffmpeg-setup'))}
                  className="ghost"
                  style={{
                    fontSize: 11,
                    padding: '3px 10px',
                    color: '#34d399',
                    background: 'rgba(16, 185, 129, 0.1)',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    borderRadius: 4,
                  }}
                >
                  ⬇️ 一键安装/修复 FFmpeg
                </button>
                <button
                  type="button"
                  onClick={handleCheck}
                  disabled={isChecking}
                className="ghost"
                style={{
                  fontSize: 11,
                  padding: '3px 10px',
                  color: '#38bdf8',
                  background: 'rgba(56, 189, 248, 0.1)',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  borderRadius: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Zap size={12} />
                <span>{isChecking ? '正在检测显卡...' : '⚡ 测试硬件加速'}</span>
                </button>
              </div>
            </div>

            <select
              value={encoder}
              onChange={(e) => setEncoder(e.target.value as any)}
              style={{
                width: '100%',
                background: '#16162e',
                border: '1px solid #2e2e56',
                color: '#e2e8f0',
                padding: '6px 10px',
                borderRadius: 5,
                fontSize: 12,
              }}
            >
              <option value="h264_nvenc">⚡ NVIDIA NVENC 显卡硬件加速 (Windows 独显推荐)</option>
              <option value="h264_videotoolbox">🍎 Apple VideoToolbox 硬件加速 (macOS M 芯片推荐)</option>
              <option value="libx264">🐢 CPU libx264 纯软解编码 (无独显时兼容备用)</option>
            </select>

            {/* 默认成片画质档位 (3 档 1080×1920) */}
            <div style={{ marginTop: 4 }}>
              <div style={{ fontSize: 11.5, color: '#94a3b8', marginBottom: 6 }}>
                默认导出成片画质档位（三档均保持 1080×1920 满分辨率，文字与号码 100% 锐利不发虚）：
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {(
                  [
                    {
                      key: 'ultra',
                      title: '💎 原画超清 (Ultra)',
                      desc: 'Lanczos + CQ16 (28M) · 精品起号/欧美高清号',
                      color: '#c084fc',
                      border: '2px solid #a855f7',
                      bg: 'rgba(168, 85, 247, 0.16)',
                    },
                    {
                      key: 'high',
                      title: '✨ 高清标准 (默认)',
                      desc: 'Bicubic + CQ19 (18M) · 2s 关键帧 · 日常主力矩阵推荐',
                      color: '#38bdf8',
                      border: '2px solid #38bdf8',
                      bg: 'rgba(56, 189, 248, 0.16)',
                    },
                    {
                      key: 'fast',
                      title: '🚀 轻量极速 (Fast)',
                      desc: 'Bicubic + CQ21 (12M) · 2s 关键帧 · 提速且全程清晰',
                      color: '#34d399',
                      border: '2px solid #10b981',
                      bg: 'rgba(16, 185, 129, 0.16)',
                    },
                  ] as const
                ).map((q) => {
                  const isSel = videoQuality === q.key;
                  return (
                    <button
                      key={q.key}
                      type="button"
                      onClick={() => setVideoQuality(q.key)}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        textAlign: 'left',
                        background: isSel ? q.bg : '#15152b',
                        border: isSel ? q.border : '1px solid #28284a',
                        color: isSel ? q.color : '#cbd5e1',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 3,
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 800 }}>{q.title}</span>
                      <span style={{ fontSize: 10.5, color: '#94a3b8', lineHeight: 1.35 }}>{q.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {checkResult && (
              <div
                style={{
                  padding: '6px 10px',
                  borderRadius: 5,
                  background: checkResult.nvencAvailable ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                  border: checkResult.nvencAvailable ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(245, 158, 11, 0.35)',
                  fontSize: 11.5,
                  color: checkResult.nvencAvailable ? '#34d399' : '#fbbf24',
                }}
              >
                {checkResult.nvencAvailable
                  ? '✅ NVIDIA NVENC 硬件加速测试通过！已支持极速硬解硬编。'
                  : '⚠️ 当前环境未检测到可用 NVENC，导出时将自动回退至 CPU 编码。'}
              </div>
            )}

            {/* 折叠的高级工具链路径 */}
            <div>
              <button
                type="button"
                onClick={() => setShowAdvancedToolchain(!showAdvancedToolchain)}
                className="ghost"
                style={{ fontSize: 11, color: '#64748b', padding: '2px 0', display: 'flex', alignItems: 'center', gap: 4 }}
              >
                {showAdvancedToolchain ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span>高级：FFmpeg / FFprobe 引擎路径配置</span>
              </button>

              {showAdvancedToolchain && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 8 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>
                      FFmpeg 路径:
                    </label>
                    <input
                      value={ffmpegPath}
                      onChange={(e) => setFfmpegPath(e.target.value)}
                      style={{ width: '100%', fontFamily: 'monospace', fontSize: 11 }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>
                      FFprobe 路径:
                    </label>
                    <input
                      value={ffprobePath}
                      onChange={(e) => setFfprobePath(e.target.value)}
                      style={{ width: '100%', fontFamily: 'monospace', fontSize: 11 }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 区域 3：MCP 外部 AI 控制接口（按需开关，默认关闭） */}
          <div
            style={{
              background: '#181832',
              border: mcpEnabled ? '1px solid rgba(52, 211, 153, 0.35)' : '1px solid #26264a',
              borderRadius: 10,
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Plug size={15} color={mcpEnabled ? '#34d399' : '#94a3b8'} />
                <span style={{ fontWeight: 700, fontSize: 13.5, color: '#e2e8f0' }}>
                  4. MCP 外部 AI 控制接口（按需开关）
                </span>
              </div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: mcpEnabled ? 'rgba(16, 185, 129, 0.16)' : 'rgba(100, 116, 139, 0.18)',
                  color: mcpEnabled ? '#34d399' : '#94a3b8',
                  border: mcpEnabled ? '1px solid rgba(52, 211, 153, 0.35)' : '1px solid rgba(148, 163, 184, 0.25)',
                }}
              >
                {mcpEnabled ? '● 已开启 · 仅本机可连' : '○ 已关闭（默认）'}
              </span>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12.5,
                color: '#e2e8f0',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={mcpEnabled}
                onChange={(e) => setMcpEnabled(e.target.checked)}
                style={{ width: 15, height: 15, accentColor: '#10b981', cursor: 'pointer' }}
              />
              <span>启用本地 MCP 接口（允许外部 AI 精准读写工程/任务、渲染预览帧自检并实时同步到界面）</span>
            </label>

            <div style={{ fontSize: 11.5, color: '#94a3b8', lineHeight: 1.55 }}>
              默认关闭；关闭后后端会立即拒绝所有 <code style={{ color: '#cbd5e1' }}>/mcp</code> 与 Stdio 桥接调用，且前端不建立实时监听连接。
              开启后仅绑定本机 <code style={{ color: '#cbd5e1' }}>127.0.0.1</code>，支持 16 个结构化工具（读写任务/批量增删改贴纸与文字覆层、自动同步标题消失时间、离线 Fluent Emoji 库、去重省算力拼图审图、批量改文案与 WA 号码、启动导出队列）。
            </div>

            {mcpEnabled && (() => {
              const mcpPort =
                typeof window !== 'undefined' && window.location.port ? window.location.port : '5174';
              const httpEndpoint = `http://127.0.0.1:${mcpPort}/mcp`;
              const httpConfigSnippet = JSON.stringify(
                {
                  mcpServers: {
                    'split-studio': {
                      url: httpEndpoint,
                    },
                  },
                },
                null,
                2
              );
              const stdioConfigSnippet = JSON.stringify(
                {
                  mcpServers: {
                    'split-studio': {
                      command: 'npx',
                      args: ['tsx', 'src/server/mcp/stdio.ts'],
                      cwd: '<你的 Split Studio 源码目录>',
                    },
                  },
                },
                null,
                2
              );
              const copySnippet = async (text: string, label: string) => {
                try {
                  await navigator.clipboard.writeText(text);
                  setCopiedMcpTip(`已复制 ${label}`);
                  setTimeout(() => setCopiedMcpTip(''), 2000);
                } catch {
                  setCopiedMcpTip('复制失败，请手动选中复制');
                  setTimeout(() => setCopiedMcpTip(''), 2000);
                }
              };
              return (
                <div
                  style={{
                    background: '#101024',
                    border: '1px solid #26264a',
                    borderRadius: 8,
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ fontSize: 11.5, color: '#cbd5e1' }}>
                      HTTP 端点：<code style={{ color: '#38bdf8' }}>{httpEndpoint}</code>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => copySnippet(httpConfigSnippet, 'HTTP MCP 配置')}
                        style={{ fontSize: 11, padding: '3px 8px', display: 'flex', alignItems: 'center', gap: 4 }}
                      >
                        <Copy size={12} />
                        <span>复制 HTTP 配置</span>
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => copySnippet(stdioConfigSnippet, 'Stdio MCP 配置')}
                        style={{ fontSize: 11, padding: '3px 8px', display: 'flex', alignItems: 'center', gap: 4 }}
                      >
                        <Copy size={12} />
                        <span>复制 Stdio 配置</span>
                      </button>
                    </div>
                  </div>
                  {copiedMcpTip && (
                    <div style={{ fontSize: 11, color: '#34d399' }}>✅ {copiedMcpTip}</div>
                  )}
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    提示：点击底部「保存并应用设置」后生效；AI 改动工程后界面会自动实时刷新，且支持 Ctrl+Z 撤销。
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        {/* 底部按钮 */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid #222244',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            background: '#0f0f20',
          }}
        >
          <button onClick={() => closeDialog('settings')} className="ghost">
            取消
          </button>
          <button onClick={handleSave} className="primary" style={{ padding: '6px 18px', fontWeight: 700 }}>
            <Check size={14} />
            <span>保存并应用设置</span>
          </button>
        </div>
      </div>
    </div>
  );
};
