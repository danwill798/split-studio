import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

import { ErrorBoundary } from './components/ErrorBoundary';

// 捕获发版后旧页面加载已失效 chunk 的异常，自动拦截并刷新加载最新构建资源
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    window.location.reload();
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="Split Studio 运行时防护">
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
