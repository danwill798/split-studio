import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

import { ErrorBoundary } from './components/ErrorBoundary';

// 捕获发版或重新构建后旧页面加载已失效 chunk 的异常，防循环冷却后自动刷新拉取最新资源。
// 注意：不要调用 event.preventDefault()，否则 Vite 的 __vitePreload 会吞掉异常并把 import() 解析为 undefined，
// 导致 React.lazy(.then(m => m.Xxx)) 抛出 "Cannot read properties of undefined" 触发红屏报错。
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    try {
      const now = Date.now();
      const last = Number(sessionStorage.getItem('vk_chunk_reload_ts') || '0');
      if (now - last > 8000) {
        sessionStorage.setItem('vk_chunk_reload_ts', String(now));
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="Split Studio 运行时防护">
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
