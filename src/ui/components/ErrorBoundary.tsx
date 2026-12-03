import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertCircle, RotateCcw, Home } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, errorInfo);
    this.setState({ error, errorInfo });

    // 自动自愈：若遇到因后端重新打包/升级部署引发的动态 chunk 404，按 8 秒冷却防循环自动刷新
    const msg = error?.message || String(error || '');
    const isChunkError =
      msg.includes('Failed to fetch dynamically imported module') ||
      msg.includes('Importing a module script failed') ||
      msg.includes('error loading dynamically imported module') ||
      msg.includes('Unable to preload CSS') ||
      msg.includes('ChunkLoadError') ||
      msg.includes('STALE_CHUNK_MODULE');
    if (isChunkError && typeof window !== 'undefined') {
      const key = 'vk_chunk_reload_ts';
      const now = Date.now();
      const last = Number(sessionStorage.getItem(key) || '0');
      if (now - last > 8000) {
        sessionStorage.setItem(key, String(now));
        setTimeout(() => {
          window.location.reload();
        }, 300);
      }
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  private handleReload = () => {
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      const msg = this.state.error?.message || String(this.state.error || '');
      const isChunkError =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('error loading dynamically imported module') ||
        msg.includes('Unable to preload CSS') ||
        msg.includes('ChunkLoadError') ||
        msg.includes('STALE_CHUNK_MODULE');

      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '100%',
            height: '100%',
            width: '100%',
            background: '#0a0a1a',
            color: '#f8fafc',
            padding: 32,
            boxSizing: 'border-box',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: 640,
              width: '100%',
              background: '#151528',
              border: isChunkError ? '1px solid #38bdf8' : '1px solid #333355',
              borderRadius: 12,
              padding: 24,
              boxShadow: '0 12px 36px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: isChunkError ? '#38bdf8' : '#ef4444' }}>
              <AlertCircle size={24} />
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                {isChunkError
                  ? '系统已完成升级部署（资源自动刷新中...）'
                  : this.props.fallbackTitle || '组件加载异常（已自动防护，防止黑屏）'}
              </h2>
            </div>

            <p style={{ margin: 0, fontSize: 13, color: '#94a3b8', lineHeight: 1.6 }}>
              {isChunkError
                ? '检测到后台已编译更新最新版本，浏览器正持有旧版缓存。工程数据均已保存在本地，点击下方按钮立即重载最新版本即可。'
                : '界面遭遇意外异常，我们已拦截此错误，工程数据已实时保存在本地，不会丢失。你可以点击下方按钮重置当前组件或刷新页面。'}
            </p>

            {this.state.error && (
              <div
                style={{
                  background: '#0d0d18',
                  padding: 12,
                  borderRadius: 6,
                  border: '1px solid #252540',
                  fontSize: 12,
                  color: '#f87171',
                  fontFamily: 'monospace',
                  maxHeight: 180,
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                <div style={{ fontWeight: 600 }}>{this.state.error.toString()}</div>
                {this.state.error.stack && (
                  <div style={{ marginTop: 6, fontSize: 11, color: '#94a3b8' }}>
                    {this.state.error.stack}
                  </div>
                )}
                {this.state.errorInfo?.componentStack && (
                  <div style={{ marginTop: 6, fontSize: 10, color: '#64748b' }}>
                    {this.state.errorInfo.componentStack}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
              <button
                onClick={this.handleReset}
                style={{
                  padding: '8px 16px',
                  borderRadius: 6,
                  background: '#3b82f6',
                  color: '#fff',
                  border: 'none',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <RotateCcw size={14} />
                <span>重试当前组件</span>
              </button>

              <button
                onClick={this.handleReload}
                style={{
                  padding: '8px 16px',
                  borderRadius: 6,
                  background: 'rgba(255,255,255,0.08)',
                  color: '#e2e8f0',
                  border: '1px solid rgba(255,255,255,0.15)',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Home size={14} />
                <span>刷新整页恢复</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
