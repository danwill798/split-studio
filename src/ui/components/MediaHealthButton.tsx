import React, { useEffect, useRef } from 'react';
import { Link2 } from 'lucide-react';
import { useStore } from '../store/index.js';
import { collectProjectMediaPaths, normPathKey, pathDirname } from '../../shared/relink.js';
import { autoRelinkFromFolders, checkMissingMedia, useMediaHealth } from '../relink/mediaRelink.js';

/**
 * 顶栏「素材健康」按钮 + 后台监听：
 * - 工程素材路径集合变化 / 窗口重新获得焦点时，自动检测失效素材
 * - 有失效时按钮变红并显示数量，点击打开「重新关联」窗口
 * - 挂载即关联：检测到新出现的有效素材文件夹时，自动在其中查找失效素材并唯一匹配关联
 */
export const MediaHealthButton: React.FC = () => {
  const project = useStore((s) => s.project);
  const openDialog = useStore((s) => s.openDialog);
  const { missingFiles, missingFolders, missingRowFiles, checking, autoNotice } = useMediaHealth();

  const knownDirsRef = useRef<Set<string> | null>(null);
  const lastSignatureRef = useRef<string>('');

  // 工程变化后防抖 1.2s 再计算路径签名（拖动等高频改动期间不做任何扫描），只有素材路径真正变化才检测
  useEffect(() => {
    const timer = setTimeout(async () => {
      const { files, folders } = collectProjectMediaPaths(useStore.getState().project);
      const signature = [...files, '|', ...folders].map(normPathKey).sort().join('\n');
      if (signature === lastSignatureRef.current) return;
      lastSignatureRef.current = signature;

      const dirMap = new Map<string, string>();
      for (const f of folders) dirMap.set(normPathKey(f), f);
      for (const f of files) {
        const d = pathDirname(f);
        dirMap.set(normPathKey(d), d);
      }
      const current = Array.from(dirMap.values());

      const prevKnown = knownDirsRef.current;
      const result = await checkMissingMedia();
      const missingDirKeys = new Set(result.missingFolders.map(normPathKey));
      const missingFileDirKeys = new Set(result.missingFiles.map((f) => normPathKey(pathDirname(f))));
      knownDirsRef.current = new Set(current.map(normPathKey));
      if (!prevKnown) return; // 首次检测只建立基线
      if (result.missingFiles.length === 0 && result.missingFolders.length === 0) return;
      const fresh = current.filter((d) => {
        const k = normPathKey(d);
        return !prevKnown.has(k) && !missingDirKeys.has(k) && !missingFileDirKeys.has(k);
      });
      if (fresh.length > 0) await autoRelinkFromFolders(fresh.slice(0, 12));
    }, 1200);
    return () => clearTimeout(timer);
  }, [project]);

  // 窗口切回时复查（用户可能在资源管理器里把文件挪回来了）
  useEffect(() => {
    let last = 0;
    const onFocus = () => {
      if (Date.now() - last < 8000) return;
      last = Date.now();
      checkMissingMedia();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    if (!autoNotice) return;
    const t = setTimeout(() => useMediaHealth.setState({ autoNotice: null }), 6000);
    return () => clearTimeout(t);
  }, [autoNotice]);

  const missingTotal = missingFiles.length + missingFolders.length;
  const bad = missingTotal > 0;

  return (
    <div style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        onClick={() => openDialog('relinkMedia')}
        className="tb-btn"
        style={{
          padding: '0 9px',
          color: bad ? '#fecaca' : '#cbd5e1',
          background: bad ? 'rgba(239, 68, 68, 0.2)' : 'rgba(255, 255, 255, 0.04)',
          borderColor: bad ? 'rgba(239, 68, 68, 0.55)' : 'rgba(255, 255, 255, 0.1)',
          fontWeight: bad ? 700 : 600,
          gap: 5,
        }}
        title={
          bad
            ? `⚠ ${missingFiles.length} 个素材文件 / ${missingFolders.length} 个挂载文件夹已失效（其中表格正在使用 ${missingRowFiles} 个）\n点击挂载新位置文件夹，一键重新关联`
            : checking
            ? '正在检测素材路径…'
            : '素材管理 · 全部素材路径有效，点击打开「素材重新关联」'
        }
      >
        <Link2 size={13} color={bad ? '#f87171' : '#94a3b8'} />
        <span>{bad ? `${missingRowFiles > 0 ? missingRowFiles : missingTotal} 失效` : '素材'}</span>
        {!bad && (
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              flexShrink: 0,
              background: checking ? '#f59e0b' : 'rgba(16, 185, 129, 0.75)',
            }}
          />
        )}
      </button>
      {autoNotice && (
        <div
          style={{
            position: 'absolute',
            top: 34,
            left: 0,
            zIndex: 9999,
            whiteSpace: 'nowrap',
            background: 'rgba(6, 78, 59, 0.96)',
            border: '1px solid rgba(16, 185, 129, 0.6)',
            color: '#d1fae5',
            fontSize: 11,
            padding: '5px 10px',
            borderRadius: 6,
            boxShadow: '0 6px 18px rgba(0,0,0,0.5)',
          }}
        >
          {autoNotice}
        </div>
      )}
    </div>
  );
};
