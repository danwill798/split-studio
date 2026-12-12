import React, { useState, useEffect, useRef } from 'react';
import {
  RefreshCw,
  Download,
  ExternalLink,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Package,
} from 'lucide-react';
import * as api from '../api/index.js';
import type { ResolvedReleaseInfo } from '../../shared/version.js';

function openExternalUrl(url: string) {
  if (!url) return;
  const elec = (window as any).electronAPI;
  if (elec && typeof elec.openExternal === 'function') {
    elec.openExternal(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export interface UpdatePanelCardProps {
  visible: boolean;
}

export const UpdatePanelCard: React.FC<UpdatePanelCardProps> = ({ visible }) => {
  const [version, setVersion] = useState('1.1.1');
  const [status, setStatus] = useState<api.AppUpdateStatus>({
    state: 'idle',
    message: '',
    percent: 0,
  });
  const [pendingUpdate, setPendingUpdate] = useState<ResolvedReleaseInfo | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPoll = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => {
    if (!visible) {
      stopPoll();
      return;
    }
    api
      .fetchUpdateInfo()
      .then((info) => {
        setVersion(info.version || '1.1.1');
        if (info.status) setStatus(info.status);
        setPendingUpdate(info.pendingUpdate || null);
      })
      .catch(() => {});
    return () => stopPoll();
  }, [visible]);

  const handleCheckUpdate = async () => {
    setIsBusy(true);
    setStatus({ state: 'checking', message: '正在检查更新...', percent: 0 });
    try {
      const res = await api.checkAppUpdates('stable');
      setVersion(res.currentVersion || version);
      setStatus(res.status);
      setPendingUpdate(res.update || null);
      window.dispatchEvent(new Event('split-studio-update-changed'));
    } catch (err) {
      setStatus({
        state: 'error',
        message: (err as Error).message || '检查更新失败',
        percent: 0,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleApplyUpdate = async () => {
    if (!pendingUpdate) return;
    if (!pendingUpdate.downloadUrl) {
      if (pendingUpdate.htmlUrl) openExternalUrl(pendingUpdate.htmlUrl);
      return;
    }
    setIsBusy(true);
    setStatus({
      state: 'downloading',
      message: `正在下载 v${pendingUpdate.version}... 0%`,
      percent: 0,
      targetVersion: pendingUpdate.version,
    });

    stopPoll();
    pollRef.current = setInterval(() => {
      api
        .fetchAppUpdateStatus()
        .then((st) => {
          setStatus(st);
          if (st.state === 'ready' || st.state === 'error' || st.state === 'idle') {
            stopPoll();
          }
        })
        .catch(() => {});
    }, 400);

    try {
      const res = await api.applyAppUpdate();
      stopPoll();
      if (res.status) setStatus(res.status);
      if (!res.ok && res.error) {
        setStatus({ state: 'error', message: res.error, percent: 0 });
      }
      window.dispatchEvent(new Event('split-studio-update-changed'));
    } catch (err) {
      stopPoll();
      setStatus({
        state: 'error',
        message: (err as Error).message || '下载更新失败',
        percent: 0,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleRelaunch = () => {
    const elec = (window as any).electronAPI;
    if (elec && typeof elec.relaunchApp === 'function') {
      elec.relaunchApp();
    } else {
      alert('更新文件已写入完成！请关闭当前后端窗口并重新启动 Split Studio 后刷新页面即可使用新版本。');
    }
  };

  const statusColor =
    status.state === 'up-to-date' || status.state === 'ready'
      ? '#34d399'
      : status.state === 'available' || status.state === 'downloading' || status.state === 'extracting'
      ? '#38bdf8'
      : status.state === 'error'
      ? '#f87171'
      : '#94a3b8';

  return (
    <div
      style={{
        background: '#0d0d1d',
        border: '1px solid #232346',
        borderRadius: 8,
        padding: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {/* 标题行：当前版本号 + 检查更新按钮 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Package size={15} color="#38bdf8" />
          <span style={{ fontSize: 13, fontWeight: 700, color: '#38bdf8' }}>
            6. 软件版本与更新
          </span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              fontFamily: 'monospace',
              padding: '1px 7px',
              borderRadius: 10,
              background: 'rgba(56, 189, 248, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              color: '#7dd3fc',
            }}
          >
            v{version}
          </span>
        </div>

        <button
          type="button"
          onClick={handleCheckUpdate}
          disabled={isBusy}
          className="ghost"
          style={{
            padding: '4px 10px',
            fontSize: 11.5,
            fontWeight: 600,
            color: '#38bdf8',
            background: 'rgba(56, 189, 248, 0.12)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            borderRadius: 5,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            cursor: isBusy ? 'not-allowed' : 'pointer',
          }}
        >
          <RefreshCw size={12} />
          <span>{status.state === 'checking' ? '检查中...' : '检查更新'}</span>
        </button>
      </div>

      {status.state === 'idle' && (
        <div style={{ fontSize: 11, color: '#64748b' }}>
          点击「检查更新」查看是否有新版本（更新仅替换程序文件，自动保留你的工程、预设与设置）。
        </div>
      )}

      {/* 实时状态与进度条 */}
      {status.state !== 'idle' && (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 6,
            background: 'rgba(15, 23, 42, 0.72)',
            border: `1px solid ${status.state === 'error' ? 'rgba(248, 113, 113, 0.35)' : 'rgba(56, 189, 248, 0.22)'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: statusColor, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              {(status.state === 'up-to-date' || status.state === 'ready') && <CheckCircle2 size={13} />}
              {status.state === 'error' && <AlertCircle size={13} />}
              <span>{status.message}</span>
            </span>

            {status.state === 'available' && pendingUpdate && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {pendingUpdate.downloadUrl ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleApplyUpdate}
                    style={{
                      padding: '3px 10px',
                      fontSize: 11.5,
                      fontWeight: 700,
                      borderRadius: 4,
                      cursor: 'pointer',
                      background: '#0284c7',
                      border: '1px solid #38bdf8',
                      color: '#fff',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Download size={12} />
                    <span>
                      立即更新
                      {pendingUpdate.assetSize > 0
                        ? ` (${(pendingUpdate.assetSize / 1024 / 1024).toFixed(1)} MB)`
                        : ''}
                    </span>
                  </button>
                ) : null}
                {pendingUpdate.htmlUrl && (
                  <button
                    type="button"
                    onClick={() => openExternalUrl(pendingUpdate.htmlUrl)}
                    className="ghost"
                    style={{
                      padding: '3px 8px',
                      fontSize: 11,
                      color: '#7dd3fc',
                      border: '1px solid rgba(56, 189, 248, 0.3)',
                      borderRadius: 4,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <ExternalLink size={11} />
                    <span>详情页</span>
                  </button>
                )}
              </div>
            )}

            {status.state === 'ready' && (
              <button
                type="button"
                onClick={handleRelaunch}
                style={{
                  padding: '3px 10px',
                  fontSize: 11.5,
                  fontWeight: 700,
                  borderRadius: 4,
                  cursor: 'pointer',
                  background: '#059669',
                  border: '1px solid #34d399',
                  color: '#fff',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <RotateCcw size={12} />
                <span>立即重启生效</span>
              </button>
            )}
          </div>

          {(status.state === 'downloading' || status.state === 'extracting') && (
            <div style={{ height: 5, borderRadius: 3, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${Math.max(4, Math.min(100, status.percent || 0))}%`,
                  background: 'linear-gradient(90deg, #0284c7, #38bdf8)',
                  transition: 'width 0.2s ease',
                }}
              />
            </div>
          )}

          {status.state === 'available' && pendingUpdate?.releaseNotes && (
            <pre
              style={{
                margin: 0,
                padding: '6px 8px',
                borderRadius: 4,
                background: '#090b14',
                border: '1px solid #1e2246',
                color: '#cbd5e1',
                fontSize: 10.5,
                whiteSpace: 'pre-wrap',
                maxHeight: 100,
                overflowY: 'auto',
                fontFamily: 'inherit',
                lineHeight: 1.5,
              }}
            >
              {pendingUpdate.releaseNotes}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
