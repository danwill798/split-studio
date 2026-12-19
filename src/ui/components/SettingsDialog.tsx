import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import {
  BUILTIN_NAMING_PROFILES,
  DEFAULT_EXPORT_NAMING_CONFIG,
  DEFAULT_IMPORT_TITLE_RULE,
  normalizeNamingConfigBundle,
  type ExportNamingConfig,
  type ImportTitleRule,
  type NamingConfigBundle,
} from '../../shared/naming.js';
import { ExportNamingControl } from './ExportNamingControl.js';
import { ImportTitleRuleControl } from './ImportTitleRuleControl.js';
import { UpdatePanelCard } from './UpdatePanelCard.js';
import {
  computeExportPreviewBaseNames,
  exportNamingConfigToServerPatch,
  loadExportNamingConfig,
  loadImportTitleRule,
  persistExportNamingConfig,
  persistImportTitleRule,
} from '../utils/namingPrefs.js';
import { downloadJsonFile } from '../utils/download.js';
import {
  X,
  Settings as SettingsIcon,
  Check,
  Zap,
  FolderOpen,
  Leaf,
  Gauge,
  Cpu,
  ChevronDown,
  ChevronRight,
  Plug,
  Copy,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Sparkles,
  Download,
  Upload,
} from 'lucide-react';

export const SettingsDialog: React.FC = () => {
  const { dialogs, closeDialog, settings, project, presets, activeTabId, setOutputDir: setProjectOutputDir } = useStore(
    useShallow((s) => ({
      dialogs: s.dialogs,
      closeDialog: s.closeDialog,
      settings: s.settings,
      project: s.project,
      presets: s.presets,
      activeTabId: s.activeTabId,
      setOutputDir: s.setOutputDir,
    }))
  );

  const [ffmpegPath, setFfmpegPath] = useState('');
  const [ffprobePath, setFfprobePath] = useState('');
  const [encoder, setEncoder] = useState<'auto' | 'h264_nvenc' | 'h264_videotoolbox' | 'libx264'>('auto');
  const [videoQuality, setVideoQuality] = useState<'ultra' | 'high' | 'fast'>('high');
  const [concurrency, setConcurrency] = useState(2);
  const [performanceMode, setPerformanceMode] = useState<'silent' | 'full'>('silent');
  const [outputDir, setOutputDir] = useState('');
  const [syncToCurrentProject, setSyncToCurrentProject] = useState(true);
  const [exportConfig, setExportConfig] = useState<ExportNamingConfig>({
    ...DEFAULT_EXPORT_NAMING_CONFIG,
  });
  const [importRule, setImportRule] = useState<ImportTitleRule>({
    ...DEFAULT_IMPORT_TITLE_RULE,
    ignoreWords: [],
  });
  const [namingBundleTip, setNamingBundleTip] = useState('');
  const importConfigFileRef = useRef<HTMLInputElement | null>(null);
  const [mcpEnabled, setMcpEnabled] = useState(false);
  const [mcpServerName, setMcpServerName] = useState('split-studio');
  const [mcpStatus, setMcpStatus] = useState<api.McpStatusInfo | null>(null);
  const [mcpTestResult, setMcpTestResult] = useState<api.McpTestResult | null>(null);
  const [isTestingMcp, setIsTestingMcp] = useState(false);
  const [showMcpSnippet, setShowMcpSnippet] = useState(false);
  const [copiedMcpTip, setCopiedMcpTip] = useState('');
  const [showAdvancedToolchain, setShowAdvancedToolchain] = useState(false);

  // 语音字幕识别配置（Gladia API / 外部独立 Whisper，绝不内置）
  const [asrProvider, setAsrProvider] = useState<'gladia' | 'external_whisper'>('gladia');
  const [gladiaKeysText, setGladiaKeysText] = useState('');
  const [showGladiaKeys, setShowGladiaKeys] = useState(false);
  const [externalWhisperPath, setExternalWhisperPath] = useState('');
  const [externalWhisperModelPath, setExternalWhisperModelPath] = useState('');
  const [isTestingGladia, setIsTestingGladia] = useState(false);
  const [gladiaTestResult, setGladiaTestResult] = useState<{ ok: boolean; latencyMs?: number; error?: string } | null>(null);

  const [checkResult, setCheckResult] = useState<any>(null);
  const [isChecking, setIsChecking] = useState(false);

  useEffect(() => {
    if (dialogs.settings) {
      const savedConc = localStorage.getItem('split_studio_concurrency');
      const savedPerf = localStorage.getItem('split_studio_perf_mode') as 'silent' | 'full' | null;
      const savedQual = localStorage.getItem('split_studio_video_quality') as 'ultra' | 'high' | 'fast' | null;
      const loadedExportCfg = loadExportNamingConfig(settings || undefined);
      const loadedImportRule = loadImportTitleRule(settings || undefined);

      setFfmpegPath(settings?.ffmpegPath || '');
      setFfprobePath(settings?.ffprobePath || '');
      setEncoder(settings?.encoder || 'auto');
      setVideoQuality(savedQual || settings?.videoQuality || 'high');
      setConcurrency(
        savedConc
          ? Math.max(1, Math.min(4, Number(savedConc)))
          : settings?.concurrency || 2
      );
      setPerformanceMode(savedPerf || settings?.performanceMode || 'silent');
      setOutputDir(project?.outputDir || settings?.outputDir || '');
      setExportConfig(loadedExportCfg);
      setImportRule(loadedImportRule);
      setNamingBundleTip('');
      setMcpEnabled(Boolean(settings?.mcpEnabled));
      setMcpServerName(settings?.mcpServerName || 'split-studio');
      setMcpTestResult(null);
      setCopiedMcpTip('');
      setAsrProvider(settings?.asrProvider === 'external_whisper' ? 'external_whisper' : 'gladia');
      setGladiaKeysText((settings?.gladiaApiKeys || []).join('\n'));
      setShowGladiaKeys(false);
      setExternalWhisperPath(settings?.externalWhisperPath || '');
      setExternalWhisperModelPath(settings?.externalWhisperModelPath || '');
      setGladiaTestResult(null);
      api
        .fetchMcpStatus()
        .then((st) => {
          setMcpStatus(st);
          if (!settings?.mcpServerName && st.serverName) {
            setMcpServerName(st.serverName);
          }
        })
        .catch(() => {
          setMcpStatus(null);
        });
    }
  }, [dialogs.settings, settings, project?.outputDir]);

  const currentTab = project?.tabs?.find((t) => t.id === activeTabId) || project?.tabs?.[0];

  const sampleMainVideo = useMemo(() => {
    const firstWithVideo = currentTab?.rows?.find((r) => Boolean(r?.longVideo?.trim()));
    if (!firstWithVideo?.longVideo) return undefined;
    return firstWithVideo.longVideo.split(/[\\/]/).pop() || firstWithVideo.longVideo;
  }, [currentTab?.rows]);

  const previewNames = useMemo(() => {
    const rows = currentTab?.rows || [];
    if (rows.length === 0) return [];
    return computeExportPreviewBaseNames(
      rows.slice(0, 2),
      project,
      presets,
      currentTab,
      exportConfig,
      importRule
    ).map((base) => `${base}.mp4`);
  }, [project, presets, currentTab, exportConfig, importRule]);

  const handleApplyNamingProfile = (bundle: NamingConfigBundle, label: string) => {
    setImportRule({ ...bundle.importTitleRule, ignoreWords: [...bundle.importTitleRule.ignoreWords] });
    setExportConfig({ ...bundle.exportNaming });
    setNamingBundleTip(`已套用「${label}」，点底部「保存并应用设置」生效`);
  };

  const handleExportNamingJson = () => {
    const bundle: NamingConfigBundle = {
      version: 1,
      name: 'Split Studio 命名配置',
      importTitleRule: importRule,
      exportNaming: exportConfig,
    };
    downloadJsonFile('split-studio-naming-config.json', bundle);
    setNamingBundleTip('已导出命名配置 JSON，可直接发给同事导入');
  };

  const handleImportNamingJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const bundle = normalizeNamingConfigBundle(parsed);
        if (!bundle) {
          alert('文件格式无效：请选择由 Split Studio 导出的命名配置 JSON 文件。');
          return;
        }
        setImportRule(bundle.importTitleRule);
        setExportConfig(bundle.exportNaming);
        setNamingBundleTip(`已导入配置「${bundle.name || file.name}」，点底部保存生效`);
      } catch {
        alert('解析 JSON 失败，请确认文件内容完整。');
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  if (!dialogs.settings) return null;

  const handlePickOutputDir = async () => {
    const picked = await api.pickFolder();
    if (picked) {
      setOutputDir(picked);
    }
  };

  const handleOpenOutputDir = async () => {
    if (!outputDir) {
      alert('请先设置导出目录');
      return;
    }
    const ok = await api.openFolderInExplorer(outputDir);
    if (!ok) {
      alert('打开目录失败，请确认导出路径存在或云盘已挂载');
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

  const handleTestMcp = async () => {
    setIsTestingMcp(true);
    setMcpTestResult(null);
    try {
      const cleanName =
        mcpServerName
          .trim()
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'split-studio';
      // 若已在界面勾选启用或修改了服务名，测试前先同步写入后端，避免“勾了但未点底部保存导致误报关闭”
      if (
        mcpEnabled &&
        (!mcpStatus?.enabled || cleanName !== (mcpStatus?.serverName || 'split-studio'))
      ) {
        const updated = await api.saveSettings({
          mcpEnabled: true,
          mcpServerName: cleanName,
        });
        useStore.setState({ settings: updated });
      }
      const freshStatus = await api.fetchMcpStatus().catch(() => null);
      if (freshStatus) setMcpStatus(freshStatus);
      const res = await api.testMcpConnection();
      setMcpTestResult(res);
    } catch (err) {
      setMcpTestResult({
        ok: false,
        latencyMs: 0,
        toolsCount: 0,
        error: (err as Error).message || '测试失败',
      });
    } finally {
      setIsTestingMcp(false);
    }
  };

  const handleTestGladia = async () => {
    const keys = gladiaKeysText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (keys.length === 0) {
      setGladiaTestResult({ ok: false, error: '请先输入至少一个 Gladia API Key' });
      return;
    }
    setIsTestingGladia(true);
    setGladiaTestResult(null);
    try {
      const res = await api.testGladiaApiKey(keys[0]);
      setGladiaTestResult(res);
    } catch (err) {
      setGladiaTestResult({ ok: false, error: (err as Error).message || '测试失败' });
    } finally {
      setIsTestingGladia(false);
    }
  };

  const handleSave = async () => {
    try {
      const clampedConc = Math.max(1, Math.min(4, concurrency));
      const cleanMcpName =
        mcpServerName
          .trim()
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'split-studio';
      const serverNamingPatch = exportNamingConfigToServerPatch(exportConfig);
      const parsedGladiaKeys = gladiaKeysText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const updated = await api.saveSettings({
        ffmpegPath,
        ffprobePath,
        encoder,
        videoQuality,
        concurrency: clampedConc,
        performanceMode,
        ...serverNamingPatch,
        importTitleRule: importRule,
        mcpEnabled,
        mcpServerName: cleanMcpName,
        asrProvider,
        gladiaApiKeys: parsedGladiaKeys,
        externalWhisperPath: externalWhisperPath.trim(),
        externalWhisperModelPath: externalWhisperModelPath.trim(),
        outputDir,
      });

      // 同步写入 localStorage，确保顶栏、批量表与导出面板即时联动
      localStorage.setItem('split_studio_concurrency', String(clampedConc));
      localStorage.setItem('split_studio_perf_mode', performanceMode);
      localStorage.setItem('split_studio_video_quality', videoQuality);
      persistExportNamingConfig(exportConfig);
      persistImportTitleRule(importRule);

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
          width: 720,
          maxWidth: '94vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#121226',
          border: '1px solid #2a2a50',
          boxShadow: '0 24px 64px rgba(0,0,0,0.8)',
          overflow: 'hidden',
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: '#f8fafc', minWidth: 0 }}>
            <SettingsIcon size={18} color="#38bdf8" style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>全局设置中心</span>
          </div>
          <button onClick={() => closeDialog('settings')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 内容区 */}
        <div style={{ padding: 20, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: 16 }}>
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

            {/* 导出命名与子目录归档（支持一键套用/导入导出配置） */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginTop: 2, paddingTop: 8, borderTop: '1px solid #1b1b38' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>一键套用习惯:</span>
                  {BUILTIN_NAMING_PROFILES.map((prof) => (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => handleApplyNamingProfile(prof.bundle, prof.label)}
                      title={prof.desc}
                      style={{
                        padding: '2px 8px',
                        fontSize: 11,
                        borderRadius: 4,
                        cursor: 'pointer',
                        background: 'rgba(56, 189, 248, 0.1)',
                        border: '1px solid rgba(56, 189, 248, 0.28)',
                        color: '#7dd3fc',
                      }}
                    >
                      {prof.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <button
                    type="button"
                    onClick={handleExportNamingJson}
                    title="导出当前的导入识别与导出命名配置 JSON，发给同事一键同步"
                    style={{
                      padding: '2px 8px',
                      fontSize: 11,
                      borderRadius: 4,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      background: 'rgba(255,255,255,0.05)',
                      border: '1px solid rgba(255,255,255,0.14)',
                      color: '#cbd5e1',
                    }}
                  >
                    <Download size={11} />
                    <span>导出命名配置</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => importConfigFileRef.current?.click()}
                    title="导入同事分享的命名配置 JSON 文件"
                    style={{
                      padding: '2px 8px',
                      fontSize: 11,
                      borderRadius: 4,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      background: 'rgba(255,255,255,0.05)',
                      border: '1px solid rgba(255,255,255,0.14)',
                      color: '#cbd5e1',
                    }}
                  >
                    <Upload size={11} />
                    <span>导入命名配置</span>
                  </button>
                  <input
                    ref={importConfigFileRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportNamingJson}
                    style={{ display: 'none' }}
                  />
                </div>
              </div>

              {namingBundleTip && (
                <div style={{ fontSize: 11, color: '#34d399' }}>✓ {namingBundleTip}</div>
              )}

              <ExportNamingControl
                config={exportConfig}
                onChange={(patch) => setExportConfig((prev) => ({ ...prev, ...patch }))}
                previewNames={previewNames}
                showSubfolderOption
              />
            </div>
          </div>

          {/* ══════════ 2. 导入主视频 → 自动填封面标题 ══════════ */}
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
            <span style={{ fontSize: 13, fontWeight: 700, color: '#fbbf24', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={15} color="#fbbf24" />
              <span>2. 导入主视频 → 自动填封面标题</span>
            </span>

            <ImportTitleRuleControl
              rule={importRule}
              onChange={setImportRule}
              sampleFilename={sampleMainVideo}
            />
          </div>

          {/* ══════════ 3. 默认运行模式（静默 vs 全速）与默认线程数 ══════════ */}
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
              <span>3. 默认导出运行模式 & 并发线程数</span>
            </span>

            {/* 静默 vs 全速 双卡片选择 */}
            <div>
              <div style={{ fontSize: 11.5, color: '#94a3b8', marginBottom: 6 }}>
                默认资源调度模式：
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setPerformanceMode('silent')}
                  style={{
                    minWidth: 0,
                    width: '100%',
                    boxSizing: 'border-box',
                    whiteSpace: 'normal',
                    padding: '10px 12px',
                    borderRadius: 7,
                    textAlign: 'left',
                    cursor: 'pointer',
                    background: performanceMode === 'silent' ? 'rgba(16, 185, 129, 0.16)' : '#15152b',
                    border: performanceMode === 'silent' ? '2px solid #10b981' : '1px solid #28284a',
                    color: '#e2e8f0',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, lineHeight: 1.3, color: performanceMode === 'silent' ? '#34d399' : '#cbd5e1' }}>
                    <Leaf size={14} color={performanceMode === 'silent' ? '#34d399' : '#64748b'} style={{ flexShrink: 0 }} />
                    <span>后台静默模式 (推荐)</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.45, fontWeight: 400 }}>
                    低进程优先级 + 限制单任务 CPU 核数，前台办公、剪辑、看网页完全不卡电脑
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPerformanceMode('full')}
                  style={{
                    minWidth: 0,
                    width: '100%',
                    boxSizing: 'border-box',
                    whiteSpace: 'normal',
                    padding: '10px 12px',
                    borderRadius: 7,
                    textAlign: 'left',
                    cursor: 'pointer',
                    background: performanceMode === 'full' ? 'rgba(245, 158, 11, 0.16)' : '#15152b',
                    border: performanceMode === 'full' ? '2px solid #f59e0b' : '1px solid #28284a',
                    color: '#e2e8f0',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, lineHeight: 1.3, color: performanceMode === 'full' ? '#fbbf24' : '#cbd5e1' }}>
                    <Zap size={14} color={performanceMode === 'full' ? '#fbbf24' : '#64748b'} style={{ flexShrink: 0 }} />
                    <span>全力极速模式 (满血)</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.45, fontWeight: 400 }}>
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
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                {[
                  { t: 1, title: '1 线程', desc: '最省显存与内存' },
                  { t: 2, title: '2 线程 (推荐)', desc: '速度与流畅度平衡' },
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
                        minWidth: 0,
                        width: '100%',
                        boxSizing: 'border-box',
                        whiteSpace: 'normal',
                        padding: '8px 8px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        textAlign: 'center',
                        background: isSel ? 'rgba(56, 189, 248, 0.18)' : '#15152b',
                        border: isSel ? '2px solid #38bdf8' : '1px solid #28284a',
                        color: isSel ? '#38bdf8' : '#cbd5e1',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 3,
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 800, lineHeight: 1.3 }}>{item.title}</span>
                      <span style={{ fontSize: 10.5, color: '#94a3b8', lineHeight: 1.35, fontWeight: 400 }}>{item.desc}</span>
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
                <span>4. 视频编码器与显卡硬件加速</span>
              </span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event('split-studio-open-ffmpeg-setup'))}
                  className="ghost"
                  style={{
                    fontSize: 11,
                    padding: '3px 10px',
                    color: '#34d399',
                    background: 'rgba(16, 185, 129, 0.12)',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    borderRadius: 4,
                    cursor: 'pointer',
                  }}
                >
                  ⚡ 一键下载配置 FFmpeg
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
                  <span>{isChecking ? '正在检测硬件...' : '⚡ 检测硬件加速'}</span>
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
              <option value="auto">✨ 智能自动选择（强烈推荐：Windows 优先 NVENC，Mac 优先 Apple VideoToolbox，无硬编自动走 CPU）</option>
              <option value="h264_nvenc">⚡ 优先 NVIDIA NVENC 显卡硬件加速（无 N 卡时自动尝试 VideoToolbox / 回退 CPU）</option>
              <option value="h264_videotoolbox">🍎 优先 Apple VideoToolbox 硬件加速（Mac 媒体引擎 · 异常自动回退 CPU）</option>
              <option value="libx264">🖥️ 强制 CPU libx264 软编（核显 / 无独显 / 排查硬件加速问题时使用）</option>
            </select>

            {/* 默认成片画质档位 (3 档 1080×1920) */}
            <div style={{ marginTop: 4 }}>
              <div style={{ fontSize: 11.5, color: '#94a3b8', marginBottom: 6 }}>
                默认导出成片画质档位（三档均保持 1080×1920 满分辨率，文字与号码 100% 锐利不发虚）：
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                {(
                  [
                    {
                      key: 'ultra',
                      title: '💎 原画超清 (Ultra)',
                      desc: 'Lanczos + CQ16 (28M) · 精品起号 / 欧美高清号',
                      color: '#c084fc',
                      border: '2px solid #a855f7',
                      bg: 'rgba(168, 85, 247, 0.16)',
                    },
                    {
                      key: 'high',
                      title: '✨ 高清标准 (默认)',
                      desc: 'Bicubic + CQ19 (18M) · 2s 关键帧 · 日常主力推荐',
                      color: '#38bdf8',
                      border: '2px solid #38bdf8',
                      bg: 'rgba(56, 189, 248, 0.16)',
                    },
                    {
                      key: 'fast',
                      title: '🚀 轻量极速 (Fast)',
                      desc: 'Bicubic + CQ21 (12M) · 2s 关键帧 · 提速且清晰',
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
                        minWidth: 0,
                        width: '100%',
                        boxSizing: 'border-box',
                        whiteSpace: 'normal',
                        padding: '9px 10px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        textAlign: 'left',
                        background: isSel ? q.bg : '#15152b',
                        border: isSel ? q.border : '1px solid #28284a',
                        color: isSel ? q.color : '#cbd5e1',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 4,
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 800, lineHeight: 1.3 }}>{q.title}</span>
                      <span style={{ fontSize: 10.5, color: '#94a3b8', lineHeight: 1.4, fontWeight: 400 }}>{q.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {(checkResult || settings?.hardware?.probed) && (() => {
              const nvencOk = checkResult ? Boolean(checkResult.nvencAvailable) : Boolean(settings?.hardware?.nvencAvailable);
              const bRefOk = checkResult ? Boolean(checkResult.nvencBRefSupported) : Boolean(settings?.hardware?.nvencBRefSupported);
              const vtOk = checkResult ? Boolean(checkResult.videotoolboxAvailable) : Boolean(settings?.hardware?.videotoolboxAvailable);
              const vtQOk = checkResult ? Boolean(checkResult.videotoolboxQSupported) : Boolean(settings?.hardware?.videotoolboxQSupported);
              const hwOk = vtOk || nvencOk;
              return (
                <div
                  style={{
                    padding: '6px 10px',
                    borderRadius: 5,
                    background: hwOk ? 'rgba(16, 185, 129, 0.12)' : 'rgba(56, 189, 248, 0.1)',
                    border: hwOk ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(56, 189, 248, 0.3)',
                    fontSize: 11.5,
                    color: hwOk ? '#34d399' : '#7dd3fc',
                  }}
                >
                  {vtOk
                    ? `✅ 已检测到 Apple VideoToolbox 硬件加速（Mac 媒体引擎硬编硬解就绪 · ${vtQOk ? '支持恒定画质模式' : '已自动开启码率兼容模式'}）。`
                    : nvencOk
                    ? bRefOk
                      ? '✅ 已检测到 NVIDIA 显卡（NVENC 硬件加速就绪，支持极速硬解硬编）。'
                      : '✅ 已检测到 NVIDIA 显卡（NVENC 硬件加速就绪 · 已自动开启老款 N 卡兼容参数）。'
                    : '🖥️ 本机未检测到可用硬件加速（NVIDIA NVENC / Apple VideoToolbox）：软件已自动切换为 CPU (libx264) 兼容编码并智能控制并发，无需手动设置，可直接正常导出。'}
                </div>
              );
            })()}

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
                  5. MCP 外部 AI 控制接口（按需开关）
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
              开启后仅绑定本机 <code style={{ color: '#cbd5e1' }}>127.0.0.1</code>，支持 {mcpStatus?.toolsCount || 16} 个结构化工具，并启用<strong style={{ color: '#cbd5e1' }}>目录指纹防串号</strong>（多软件或多副本并行绝不串端口）。
            </div>

            {(() => {
              const effectivePort =
                mcpStatus?.port ||
                Number(typeof window !== 'undefined' && window.location.port ? window.location.port : 5174);
              const effectiveHost = mcpStatus?.host || '127.0.0.1';
              const effectiveRoot = mcpStatus?.rootDir || '（未获取到后端目录，请确认服务已重启）';
              const effectiveInstanceId = mcpStatus?.instanceId || '—';
              const cleanServerName =
                mcpServerName
                  .trim()
                  .replace(/[^a-zA-Z0-9_-]+/g, '-')
                  .replace(/^-+|-+$/g, '') || 'split-studio';
              const httpEndpoint = mcpStatus?.httpEndpoint || `http://${effectiveHost}:${effectivePort}/mcp`;
              const stdioCommand = mcpStatus?.stdioCommand || 'node';
              const stdioArgs = mcpStatus?.stdioArgs || [
                `${effectiveRoot}\\node_modules\\tsx\\dist\\cli.mjs`,
                `${effectiveRoot}\\src\\server\\mcp\\stdio.ts`,
              ];

              const stdioConfigSnippet = JSON.stringify(
                {
                  mcpServers: {
                    [cleanServerName]: {
                      command: stdioCommand,
                      args: stdioArgs,
                    },
                  },
                },
                null,
                2
              );
              const httpConfigSnippet = JSON.stringify(
                {
                  mcpServers: {
                    [cleanServerName]: {
                      url: httpEndpoint,
                    },
                  },
                },
                null,
                2
              );
              const agentPromptSnippet = [
                `请帮我把当前本地软件「${cleanServerName}」接入 Antigravity 的 MCP 配置（~/.gemini/config/mcp_config.json），保留我已有的其他 MCP 配置不要覆盖，仅新增/更新 "${cleanServerName}" 这一项：`,
                '```json',
                stdioConfigSnippet,
                '```',
                `（安装目录：${effectiveRoot} · 实例指纹：${effectiveInstanceId} · 端口：${effectivePort}）`,
              ].join('\n');

              const copySnippet = async (text: string, label: string) => {
                try {
                  await navigator.clipboard.writeText(text);
                  setCopiedMcpTip(`已复制 ${label}`);
                  setTimeout(() => setCopiedMcpTip(''), 2500);
                } catch {
                  setCopiedMcpTip('复制失败，请展开下方 JSON 手动复制');
                  setShowMcpSnippet(true);
                  setTimeout(() => setCopiedMcpTip(''), 2500);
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
                    gap: 9,
                  }}
                >
                  {/* 实例身份卡片：一眼确认当前运行的真实目录、端口与防串号指纹 */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: 'rgba(15, 23, 42, 0.7)',
                      border: '1px solid rgba(56, 189, 248, 0.22)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#e2e8f0', fontWeight: 600 }}>
                        <ShieldCheck size={13} color="#38bdf8" />
                        <span>当前运行实例身份（防串号校验）</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, fontFamily: 'monospace' }}>
                        <span style={{ padding: '1px 6px', borderRadius: 4, background: 'rgba(56, 189, 248, 0.14)', color: '#7dd3fc' }}>
                          指纹 #{effectiveInstanceId}
                        </span>
                        <span style={{ padding: '1px 6px', borderRadius: 4, background: 'rgba(16, 185, 129, 0.14)', color: '#6ee7b7' }}>
                          {effectiveHost}:{effectivePort}
                        </span>
                        {mcpStatus?.pid && (
                          <span style={{ color: '#94a3b8' }}>PID {mcpStatus.pid}</span>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: 11, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span>运行目录：</span>
                      <code style={{ color: '#f8fafc', background: '#0b0c18', padding: '1px 6px', borderRadius: 4, wordBreak: 'break-all' }}>
                        {effectiveRoot}
                      </code>
                    </div>
                  </div>

                  {mcpEnabled && (
                    <>
                      {/* 服务名设置 + 一键测试连通 */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#cbd5e1' }}>
                          <span>MCP 服务名：</span>
                          <input
                            type="text"
                            value={mcpServerName}
                            onChange={(e) => setMcpServerName(e.target.value)}
                            placeholder="split-studio"
                            style={{
                              width: 150,
                              fontFamily: 'monospace',
                              fontSize: 11.5,
                              padding: '3px 7px',
                            }}
                            title="写入 mcp_config.json 时的键名；多开副本时可改为 split-studio-dev 等避免重名"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleTestMcp}
                          disabled={isTestingMcp}
                          style={{
                            fontSize: 11.5,
                            padding: '4px 10px',
                            borderRadius: 6,
                            border: '1px solid rgba(52, 211, 153, 0.45)',
                            background: 'rgba(16, 185, 129, 0.16)',
                            color: '#6ee7b7',
                            cursor: isTestingMcp ? 'wait' : 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontWeight: 600,
                          }}
                        >
                          <RefreshCw size={12} className={isTestingMcp ? 'animate-spin' : undefined} />
                          <span>{isTestingMcp ? '正在测试握手...' : '⚡ 一键测试连通'}</span>
                        </button>
                      </div>

                      {mcpTestResult && (
                        <div
                          style={{
                            fontSize: 11.5,
                            padding: '6px 10px',
                            borderRadius: 6,
                            background: mcpTestResult.ok ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                            border: mcpTestResult.ok
                              ? '1px solid rgba(52, 211, 153, 0.35)'
                              : '1px solid rgba(248, 113, 113, 0.35)',
                            color: mcpTestResult.ok ? '#6ee7b7' : '#fca5a5',
                            lineHeight: 1.5,
                          }}
                        >
                          {mcpTestResult.ok
                            ? `✅ MCP 握手通过（${mcpTestResult.latencyMs}ms · 实例指纹 #${mcpTestResult.instanceId} 匹配 · ${mcpTestResult.toolsCount} 个工具就绪 · 目录 ${mcpTestResult.rootDir}）`
                            : `❌ 测试未通过：${mcpTestResult.error}`}
                        </div>
                      )}

                      {/* 3 种快捷接入按钮 */}
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => copySnippet(stdioConfigSnippet, 'Stdio MCP 配置（推荐 · 防串号）')}
                          style={{
                            fontSize: 11,
                            padding: '4px 9px',
                            borderRadius: 5,
                            border: '1px solid rgba(56, 189, 248, 0.45)',
                            background: 'rgba(56, 189, 248, 0.14)',
                            color: '#7dd3fc',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontWeight: 600,
                          }}
                          title="推荐：直接用 node 绝对路径启动，0 端口冲突、不依赖 npx、未开界面也能连"
                        >
                          <Copy size={12} />
                          <span>复制 Stdio 配置（推荐·防串号）</span>
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => copySnippet(httpConfigSnippet, 'HTTP MCP 配置')}
                          style={{ fontSize: 11, padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          title={`复制本机 HTTP 端点 ${httpEndpoint}`}
                        >
                          <Copy size={12} />
                          <span>复制 HTTP 配置</span>
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => copySnippet(agentPromptSnippet, '给 Agent 的一键接入指令')}
                          style={{ fontSize: 11, padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: 4, color: '#c4b5fd' }}
                          title="复制一段完整接入指令，直接发给 Antigravity 即可自动写入 mcp_config.json 且不覆盖其他软件"
                        >
                          <Terminal size={12} />
                          <span>复制给 Agent 一键配置</span>
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => setShowMcpSnippet((v) => !v)}
                          style={{ fontSize: 11, padding: '4px 8px', color: '#94a3b8', marginLeft: 'auto' }}
                        >
                          {showMcpSnippet ? '收起 JSON' : '查看 JSON'}
                        </button>
                      </div>

                      {copiedMcpTip && (
                        <div style={{ fontSize: 11, color: '#34d399' }}>✅ {copiedMcpTip}</div>
                      )}

                      {showMcpSnippet && (
                        <pre
                          style={{
                            margin: 0,
                            padding: '8px 10px',
                            borderRadius: 6,
                            background: '#090b14',
                            border: '1px solid #1e2246',
                            color: '#cbd5e1',
                            fontSize: 10.5,
                            fontFamily: 'monospace',
                            overflowX: 'auto',
                            lineHeight: 1.45,
                          }}
                        >
                          {stdioConfigSnippet}
                        </pre>
                      )}

                      <div style={{ fontSize: 11, color: '#64748b', lineHeight: 1.5 }}>
                        多软件建议均用 <strong style={{ color: '#94a3b8' }}>Stdio 配置</strong>（每款软件保持「MCP 服务名」唯一）：启动时通过同目录 <code style={{ color: '#94a3b8' }}>data/runtime.json</code> 与实例指纹自动匹配本目录界面，绝不串到其他软件或副本。
                      </div>
                    </>
                  )}
                </div>
              );
            })()}
          </div>

          {/* ══════════ 4.5 语音字幕识别 (Gladia API / 外部独立 Whisper) ══════════ */}
          <div
            style={{
              background: '#171730',
              border: '1px solid #26264a',
              borderRadius: 10,
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Sparkles size={15} color="#facc15" />
                <span style={{ fontWeight: 700, fontSize: 13.5, color: '#f8fafc' }}>
                  动态英文字幕语音识别（Gladia / 外部 Whisper）
                </span>
              </div>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>
                识别结果按主视频永久缓存 · 重复合拍 0 消耗
              </span>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() => setAsrProvider('gladia')}
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  borderRadius: 7,
                  border: asrProvider === 'gladia' ? '1px solid #facc15' : '1px solid #2a2a50',
                  background: asrProvider === 'gladia' ? 'rgba(250, 204, 21, 0.14)' : '#101024',
                  color: asrProvider === 'gladia' ? '#fde047' : '#cbd5e1',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                ☁️ Gladia 云端 API（推荐 · 逐词精准）
              </button>
              <button
                type="button"
                onClick={() => setAsrProvider('external_whisper')}
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  borderRadius: 7,
                  border: asrProvider === 'external_whisper' ? '1px solid #38bdf8' : '1px solid #2a2a50',
                  background: asrProvider === 'external_whisper' ? 'rgba(56, 189, 248, 0.14)' : '#101024',
                  color: asrProvider === 'external_whisper' ? '#7dd3fc' : '#cbd5e1',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                💻 外部独立 Whisper（不内置到软件）
              </button>
            </div>

            {asrProvider === 'gladia' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 11.5, color: '#cbd5e1' }}>
                    Gladia API Keys（每行一个，支持多 Key 自动轮询防限额，仅存本机 settings.json）
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setShowGladiaKeys((v) => !v)}
                      style={{ fontSize: 11, padding: '2px 8px' }}
                    >
                      {showGladiaKeys ? '隐藏明文' : '显示明文'}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      disabled={isTestingGladia}
                      onClick={() => void handleTestGladia()}
                      style={{
                        fontSize: 11,
                        padding: '3px 9px',
                        border: '1px solid rgba(250, 204, 21, 0.4)',
                        color: '#fde047',
                      }}
                    >
                      {isTestingGladia ? '测试中...' : '测试第 1 个 Key'}
                    </button>
                  </div>
                </div>
                {showGladiaKeys ? (
                  <textarea
                    rows={3}
                    value={gladiaKeysText}
                    onChange={(e) => setGladiaKeysText(e.target.value)}
                    placeholder="每行粘贴一个 Gladia API Key..."
                    style={{
                      width: '100%',
                      background: '#0b0d18',
                      border: '1px solid #2b2d56',
                      borderRadius: 6,
                      color: '#f8fafc',
                      padding: '8px 10px',
                      fontSize: 12,
                      fontFamily: 'monospace',
                      resize: 'vertical',
                    }}
                  />
                ) : (
                  <input
                    type="password"
                    value={gladiaKeysText.split(/\r?\n/)[0] || ''}
                    onChange={(e) => {
                      const rest = gladiaKeysText.split(/\r?\n/).slice(1);
                      setGladiaKeysText([e.target.value, ...rest].filter((x, i) => i === 0 || x.trim()).join('\n'));
                    }}
                    placeholder="粘贴 Gladia API Key（多 Key 请点右上角「显示明文」按行粘贴）"
                    style={{
                      width: '100%',
                      background: '#0b0d18',
                      border: '1px solid #2b2d56',
                      borderRadius: 6,
                      color: '#f8fafc',
                      padding: '7px 10px',
                      fontSize: 12,
                      fontFamily: 'monospace',
                    }}
                  />
                )}
                {gladiaTestResult && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: gladiaTestResult.ok ? '#34d399' : '#f87171',
                    }}
                  >
                    {gladiaTestResult.ok
                      ? `✅ Gladia Key 验证通过（耗时 ${gladiaTestResult.latencyMs ?? 0}ms）`
                      : `❌ ${gladiaTestResult.error || '验证失败'}`}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 11.5, color: '#94a3b8', lineHeight: 1.5 }}>
                  Whisper 仅指向你电脑外部已安装的程序与模型，<strong style={{ color: '#e2e8f0' }}>绝不内置或拷贝到本软件目录</strong>。若主视频同目录已有同名 <code style={{ color: '#cbd5e1' }}>.srt</code> 也会优先直接复用。
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 11.5, color: '#cbd5e1' }}>外部 Whisper 可执行文件路径（如 whisper-cli.exe 或 whisper.exe）</span>
                  <input
                    type="text"
                    value={externalWhisperPath}
                    onChange={(e) => setExternalWhisperPath(e.target.value)}
                    placeholder="例如：D:\Tools\whisper\whisper-cli.exe"
                    style={{
                      width: '100%',
                      background: '#0b0d18',
                      border: '1px solid #2b2d56',
                      borderRadius: 6,
                      color: '#f8fafc',
                      padding: '7px 10px',
                      fontSize: 12,
                      fontFamily: 'monospace',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 11.5, color: '#cbd5e1' }}>外部模型文件路径（whisper-cli.exe 必填，如 ggml-base.en.bin）</span>
                  <input
                    type="text"
                    value={externalWhisperModelPath}
                    onChange={(e) => setExternalWhisperModelPath(e.target.value)}
                    placeholder="例如：D:\Tools\whisper\models\ggml-base.en.bin"
                    style={{
                      width: '100%',
                      background: '#0b0d18',
                      border: '1px solid #2b2d56',
                      borderRadius: 6,
                      color: '#f8fafc',
                      padding: '7px 10px',
                      fontSize: 12,
                      fontFamily: 'monospace',
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* ══════════ 5. 软件版本与更新通道（VideoKit 同款双通道） ══════════ */}
          <UpdatePanelCard visible={Boolean(dialogs.settings)} />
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
