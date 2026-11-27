import React, { useEffect, useRef, useState } from 'react';
import { Download, FolderSearch, RefreshCw, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';

interface InstallStatus {
  state: 'idle' | 'downloading' | 'extracting' | 'verifying' | 'done' | 'error';
  percent: number;
  downloadedMB: number;
  totalMB: number;
  message: string;
  error?: string;
}

export const FfmpegSetupModal: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<InstallStatus>({
    state: 'idle',
    percent: 0,
    downloadedMB: 0,
    totalMB: 0,
    message: '',
  });
  const [busyManual, setBusyManual] = useState(false);
  const [manualError, setManualError] = useState('');
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    let active = true;
    api
      .checkSettings()
      .then((res) => {
        if (active && !res.ok) {
          setOpen(true);
        }
      })
      .catch(() => {
        // ignore startup check error
      });

    const handleOpen = () => {
      setManualError('');
      setStatus({
        state: 'idle',
        percent: 0,
        downloadedMB: 0,
        totalMB: 0,
        message: '',
      });
      setOpen(true);
    };
    window.addEventListener('split-studio-open-ffmpeg-setup', handleOpen);

    return () => {
      active = false;
      stopPolling();
      window.removeEventListener('split-studio-open-ffmpeg-setup', handleOpen);
    };
  }, []);

  if (!open) return null;

  const isInstalling =
    status.state === 'downloading' ||
    status.state === 'extracting' ||
    status.state === 'verifying';

  const startPolling = () => {
    stopPolling();
    pollTimerRef.current = window.setInterval(async () => {
      try {
        const res = await fetch('/api/settings/install-ffmpeg/status');
        if (!res.ok) return;
        const data = (await res.json()) as InstallStatus;
        setStatus(data);
        if (data.state === 'done') {
          stopPolling();
          try {
            const latest = await api.fetchSettings();
            useStore.setState({ settings: latest });
          } catch {}
          window.setTimeout(() => setOpen(false), 1100);
        } else if (data.state === 'error') {
          stopPolling();
        }
      } catch {
        // retry on next tick
      }
    }, 450);
  };

  const handleAutoInstall = async () => {
    setManualError('');
    setStatus({
      state: 'downloading',
      percent: 0,
      downloadedMB: 0,
      totalMB: 0,
      message: '正在准备下载 FFmpeg...',
    });
    try {
      const res = await fetch('/api/settings/install-ffmpeg', { method: 'POST' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as InstallStatus;
      setStatus(data);
      startPolling();
    } catch (err) {
      setStatus({
        state: 'error',
        percent: 0,
        downloadedMB: 0,
        totalMB: 0,
        message: (err as Error).message || '启动下载失败',
        error: (err as Error).message || '启动下载失败',
      });
    }
  };

  const handleCancelInstall = async () => {
    try {
      await fetch('/api/settings/install-ffmpeg/cancel', { method: 'POST' });
    } catch {}
  };

  const handleManualPick = async () => {
    setManualError('');
    setBusyManual(true);
    try {
      const electronAPI = (window as any).electronAPI;
      const picked: string[] = electronAPI?.pickFiles
        ? await electronAPI.pickFiles({
            kind: 'executable',
            multiple: false,
            title: '选择 ffmpeg 可执行文件 (ffmpeg.exe 或 ffmpeg)',
          })
        : [];
      const ffmpegPath = picked?.[0];
      if (!ffmpegPath) return;

      const dirSep = ffmpegPath.includes('\\') ? '\\' : '/';
      const dir = ffmpegPath.slice(0, ffmpegPath.lastIndexOf(dirSep));
      const isExe = ffmpegPath.toLowerCase().endsWith('.exe');
      const siblingProbe = `${dir}${dirSep}${isExe ? 'ffprobe.exe' : 'ffprobe'}`;

      const updated = await api.saveSettings({
        ffmpegPath,
        ffprobePath: siblingProbe,
      });
      useStore.setState({ settings: updated });
      const check = await api.checkSettings();
      if (check.ok) {
        setStatus({
          state: 'done',
          percent: 100,
          downloadedMB: 0,
          totalMB: 0,
          message: '已成功绑定本地 FFmpeg！',
        });
        window.setTimeout(() => setOpen(false), 900);
      } else {
        setManualError('选中的目录下未找到可用的 ffprobe，请确认它们在同一文件夹内');
      }
    } catch (err) {
      setManualError((err as Error).message || '绑定失败');
    } finally {
      setBusyManual(false);
    }
  };

  const handleRedetect = async () => {
    setManualError('');
    setBusyManual(true);
    try {
      await fetch('/api/settings/detect-ffmpeg', { method: 'POST' });
      const check = await api.checkSettings();
      useStore.setState({ settings: check.settings });
      if (check.ok) {
        setStatus({
          state: 'done',
          percent: 100,
          downloadedMB: 0,
          totalMB: 0,
          message: '已自动检测到本机 FFmpeg！',
        });
        window.setTimeout(() => setOpen(false), 900);
      } else {
        setManualError('未在常见目录检测到 FFmpeg，建议直接点击上方「一键自动下载并安装」');
      }
    } catch (err) {
      setManualError((err as Error).message || '检测失败');
    } finally {
      setBusyManual(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      style={{ zIndex: 100020 }}
      onClick={() => {
        if (!isInstalling) setOpen(false);
      }}
    >
      <div
        className="modal-content"
        style={{
          width: 520,
          maxWidth: '92vw',
          background: '#121226',
          border: '1px solid #2b2b55',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.85)',
          padding: 0,
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid #222244',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'linear-gradient(90deg, rgba(16, 185, 129, 0.14), rgba(56, 189, 248, 0.14))',
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 15, color: '#f8fafc' }}>
            🎬 首次使用准备：安装视频合成引擎 (FFmpeg)
          </div>
          {!isInstalling && (
            <button onClick={() => setOpen(false)} className="ghost" style={{ padding: 4 }}>
              <X size={16} />
            </button>
          )}
        </div>

        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.6 }}>
            为保持安装包轻巧，软件未内置体积较大的 FFmpeg 视频编码组件。
            <br />
            点击下方按钮即可<b>全自动下载并配置好</b>，之后即可直接导出视频（只需配置一次）。
          </div>

          {status.state !== 'idle' && (
            <div
              style={{
                background: '#0b0b1a',
                border:
                  status.state === 'error'
                    ? '1px solid rgba(239, 68, 68, 0.45)'
                    : status.state === 'done'
                    ? '1px solid rgba(16, 185, 129, 0.45)'
                    : '1px solid #28284a',
                borderRadius: 8,
                padding: 12,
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
                  fontSize: 12.5,
                  color:
                    status.state === 'error'
                      ? '#f87171'
                      : status.state === 'done'
                      ? '#34d399'
                      : '#e2e8f0',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {status.state === 'done' && <CheckCircle2 size={15} color="#34d399" />}
                  {status.state === 'error' && <AlertTriangle size={15} color="#f87171" />}
                  <span>{status.message}</span>
                </span>
                {isInstalling && <span style={{ fontWeight: 700 }}>{status.percent}%</span>}
              </div>

              {(isInstalling || status.state === 'done') && (
                <div
                  style={{
                    width: '100%',
                    height: 8,
                    background: '#1e1e3f',
                    borderRadius: 999,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${Math.max(4, status.percent)}%`,
                      height: '100%',
                      background:
                        status.state === 'done'
                          ? '#10b981'
                          : 'linear-gradient(90deg, #38bdf8, #10b981)',
                      transition: 'width 0.25s ease',
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {manualError && (
            <div
              style={{
                fontSize: 12,
                color: '#fbbf24',
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                padding: '8px 10px',
                borderRadius: 6,
              }}
            >
              {manualError}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {!isInstalling ? (
              <button
                type="button"
                onClick={handleAutoInstall}
                className="primary"
                style={{
                  padding: '10px 16px',
                  fontSize: 13.5,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Download size={16} />
                <span>一键自动下载并安装 FFmpeg（推荐）</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCancelInstall}
                className="ghost"
                style={{
                  padding: '9px 14px',
                  fontSize: 12.5,
                  border: '1px solid #3f3f6e',
                  color: '#cbd5e1',
                }}
              >
                取消下载
              </button>
            )}

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={handleManualPick}
                disabled={isInstalling || busyManual}
                className="ghost"
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  fontSize: 12,
                  border: '1px solid #2b2b50',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <FolderSearch size={14} />
                <span>我电脑里已有，手动选择</span>
              </button>
              <button
                type="button"
                onClick={handleRedetect}
                disabled={isInstalling || busyManual}
                className="ghost"
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  fontSize: 12,
                  border: '1px solid #2b2b50',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <RefreshCw size={14} />
                <span>重新检测本机</span>
              </button>
            </div>
          </div>

          {!isInstalling && (
            <div style={{ textAlign: 'right' }}>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="ghost"
                style={{ fontSize: 11.5, color: '#94a3b8' }}
              >
                稍后再说（先预览排版）
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
