import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import { normPathKey, pathBasename, pathDirname, RelinkPlan } from '../../shared/relink.js';
import {
  applyRelink,
  checkMissingMedia,
  loadRecentRelinkRoots,
  rememberRelinkRoots,
  searchRelinkPlan,
  useMediaHealth,
} from '../relink/mediaRelink.js';

const box: React.CSSProperties = {
  background: 'rgba(255,255,255,0.03)',
  border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: 8,
  padding: 10,
};

const btn = (tone: 'primary' | 'ghost' | 'ok' = 'ghost'): React.CSSProperties => ({
  height: 28,
  padding: '0 12px',
  borderRadius: 6,
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
  border:
    tone === 'primary'
      ? '1px solid rgba(96,165,250,0.6)'
      : tone === 'ok'
      ? '1px solid rgba(16,185,129,0.6)'
      : '1px solid rgba(255,255,255,0.14)',
  background:
    tone === 'primary'
      ? 'linear-gradient(135deg,#2563eb,#4f46e5)'
      : tone === 'ok'
      ? 'linear-gradient(135deg,#059669,#10b981)'
      : 'rgba(255,255,255,0.05)',
  color: '#f8fafc',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
});

const mono: React.CSSProperties = {
  fontFamily: 'Consolas, "Cascadia Mono", monospace',
  fontSize: 10.5,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export const RelinkMediaModal: React.FC = () => {
  const closeDialog = useStore((s) => s.closeDialog);
  const { missingFiles, missingFolders, missingRowFiles, checking } = useMediaHealth();

  const [roots, setRoots] = useState<string[]>([]);
  const [pathInput, setPathInput] = useState('');
  const [recent] = useState<string[]>(() => loadRecentRelinkRoots());
  const [searching, setSearching] = useState(false);
  const [plan, setPlan] = useState<RelinkPlan | null>(null);
  const [scanInfo, setScanInfo] = useState<{ dirs: number; truncated: boolean } | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [showAllHits, setShowAllHits] = useState(false);

  useEffect(() => {
    checkMissingMedia();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDialog('relinkMedia');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeDialog]);

  // 按旧目录分组，方便一眼看出「哪个文件夹搬家了」
  const groups = useMemo(() => {
    const map = new Map<string, { dir: string; n: number }>();
    for (const f of missingFiles) {
      const d = pathDirname(f);
      const k = normPathKey(d);
      const cur = map.get(k) || { dir: d, n: 0 };
      cur.n++;
      map.set(k, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.n - a.n);
  }, [missingFiles]);

  const addRoots = (list: string[]) => {
    setRoots((prev) => {
      const merged = [...prev, ...list.map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean)];
      return Array.from(new Map(merged.map((r) => [normPathKey(r), r])).values());
    });
    setPlan(null);
  };

  const handlePick = async () => {
    const picked = await api.pickFolders();
    if (picked.length > 0) addRoots(picked);
  };

  const handleSearch = async () => {
    if (roots.length === 0) {
      setMessage('请先添加至少一个「素材新位置」文件夹');
      return;
    }
    setSearching(true);
    setMessage(null);
    try {
      const res = await searchRelinkPlan(roots, missingFiles, missingFolders);
      setPlan(res.plan);
      setScanInfo({ dirs: res.scannedDirs, truncated: res.truncated });
      const init: Record<string, string> = {};
      for (const [o, list] of Object.entries(res.plan.ambiguous)) init[o] = list[0];
      setChoices(init);
      rememberRelinkRoots(roots);
    } catch (err) {
      setMessage(`查找失败：${(err as Error).message}`);
    } finally {
      setSearching(false);
    }
  };

  const hitEntries = plan ? Object.entries(plan.fileMap) : [];
  const folderEntries = plan ? Object.entries(plan.folderMap) : [];
  const ambiguousEntries = plan ? Object.entries(plan.ambiguous) : [];
  const chosenCount = ambiguousEntries.filter(([o]) => choices[o]).length;
  const applyTotal = hitEntries.length + folderEntries.length + chosenCount;

  const handleApply = async () => {
    if (!plan) return;
    const fileMap: Record<string, string> = { ...plan.fileMap };
    for (const [o] of ambiguousEntries) if (choices[o]) fileMap[o] = choices[o];
    const count = await applyRelink({ fileMap, folderMap: plan.folderMap }, missingFiles, missingFolders);
    setPlan(null);
    setMessage(
      count > 0
        ? `✅ 已重新关联 ${count} 处素材引用并自动保存（如有误可 Ctrl+Z 撤销）`
        : '没有可替换的引用'
    );
  };

  const missingTotal = missingFiles.length + missingFolders.length;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeDialog('relinkMedia');
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 3000,
        background: 'rgba(2, 6, 23, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          width: 760,
          maxWidth: '94vw',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#0f1126',
          border: '1px solid #283063',
          borderRadius: 12,
          boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
          color: '#e2e8f0',
          fontSize: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid #1e2246',
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 800 }}>🔗 素材重新关联</div>
          <button className="ghost" onClick={() => closeDialog('relinkMedia')} style={{ ...btn(), height: 24 }}>
            ✕
          </button>
        </div>

        <div style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* 1. 失效概况 */}
          <div style={{ ...box, borderColor: missingTotal > 0 ? 'rgba(239,68,68,0.45)' : 'rgba(16,185,129,0.45)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ fontWeight: 700 }}>
                {checking
                  ? '⏳ 正在检测素材路径…'
                  : missingTotal === 0
                  ? '✅ 当前工程所有素材路径均有效'
                  : `⚠ 失效：${missingFiles.length} 个素材文件（表格正在使用 ${missingRowFiles} 个，其余为素材池备选）· ${missingFolders.length} 个挂载文件夹`}
              </div>
              <button style={btn()} onClick={() => checkMissingMedia()} disabled={checking}>
                ↻ 重新检测
              </button>
            </div>
            {groups.length > 0 && (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ color: '#94a3b8', fontSize: 11 }}>原位置（按文件夹汇总）：</div>
                {groups.slice(0, 6).map((g) => (
                  <div key={g.dir} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ color: '#fca5a5', minWidth: 42, fontWeight: 700 }}>{g.n} 个</span>
                    <span style={{ ...mono, color: '#cbd5e1' }} title={g.dir}>
                      {g.dir}
                    </span>
                  </div>
                ))}
                {groups.length > 6 && <div style={{ color: '#64748b' }}>… 另有 {groups.length - 6} 个文件夹</div>}
                {missingFolders.slice(0, 4).map((f) => (
                  <div key={f} style={{ display: 'flex', gap: 8 }}>
                    <span style={{ color: '#fbbf24', minWidth: 42, fontWeight: 700 }}>📁 池</span>
                    <span style={{ ...mono, color: '#cbd5e1' }} title={f}>
                      {f}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. 挂载新位置 */}
          {missingTotal > 0 && (
            <div style={box}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>① 挂载素材现在所在的文件夹（可多个，会自动递归子文件夹）</div>
              <div style={{ color: '#94a3b8', fontSize: 11, marginBottom: 8 }}>
                按「文件名 + 上级文件夹名 + 同目录一致性」自动匹配；换盘符、整体搬家、改了上级目录名都能找回。直接选更上层的总目录也可以。
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <button style={btn('primary')} onClick={handlePick}>
                  📁 选择文件夹
                </button>
                <input
                  value={pathInput}
                  onChange={(e) => setPathInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && pathInput.trim()) {
                      addRoots([pathInput]);
                      setPathInput('');
                    }
                  }}
                  placeholder="或粘贴文件夹路径后回车，例如 E:\素材\副视频"
                  style={{
                    flex: 1,
                    minWidth: 220,
                    height: 28,
                    background: 'rgba(0,0,0,0.3)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: 6,
                    color: '#e2e8f0',
                    padding: '0 8px',
                    fontSize: 12,
                  }}
                />
              </div>
              {recent.length > 0 && (
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8, alignItems: 'center' }}>
                  <span style={{ color: '#64748b', fontSize: 11 }}>最近用过：</span>
                  {recent.map((r) => (
                    <button
                      key={r}
                      onClick={() => addRoots([r])}
                      style={{ ...btn(), height: 22, fontSize: 10.5, fontWeight: 500, maxWidth: 260 }}
                      title={r}
                    >
                      <span style={mono}>+ {r}</span>
                    </button>
                  ))}
                </div>
              )}
              {roots.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {roots.map((r) => (
                    <div
                      key={r}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        background: 'rgba(56,189,248,0.08)',
                        border: '1px solid rgba(56,189,248,0.3)',
                        borderRadius: 5,
                        padding: '3px 8px',
                      }}
                    >
                      <span style={{ ...mono, flex: 1, color: '#7dd3fc' }} title={r}>
                        📂 {r}
                      </span>
                      <button
                        className="ghost"
                        onClick={() => {
                          setRoots((prev) => prev.filter((x) => x !== r));
                          setPlan(null);
                        }}
                        style={{ color: '#94a3b8', cursor: 'pointer', background: 'none', border: 'none' }}
                        title="移除"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ marginTop: 10 }}>
                <button style={btn('primary')} onClick={handleSearch} disabled={searching || roots.length === 0}>
                  {searching ? '⏳ 正在查找…' : '🔍 ② 开始查找匹配'}
                </button>
              </div>
            </div>
          )}

          {/* 3. 匹配结果 */}
          {plan && (
            <div style={box}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>
                查找结果：✅ 命中 {hitEntries.length} · 📁 文件夹 {folderEntries.length} · ⚠ 同名待确认{' '}
                {ambiguousEntries.length} · ❌ 未找到 {plan.notFound.length}
                {scanInfo && (
                  <span style={{ color: '#64748b', fontWeight: 400, marginLeft: 8 }}>
                    （扫描 {scanInfo.dirs} 个文件夹{scanInfo.truncated ? '，已超时截断，可选更精确的文件夹' : ''}）
                  </span>
                )}
              </div>

              {hitEntries.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 8 }}>
                  {(showAllHits ? hitEntries : hitEntries.slice(0, 8)).map(([o, n]) => (
                    <div key={o} style={{ display: 'grid', gridTemplateColumns: '1fr 16px 1fr', gap: 6 }}>
                      <span style={{ ...mono, color: '#94a3b8' }} title={o}>
                        {o}
                      </span>
                      <span style={{ color: '#10b981' }}>→</span>
                      <span style={{ ...mono, color: '#6ee7b7' }} title={n}>
                        {n}
                      </span>
                    </div>
                  ))}
                  {hitEntries.length > 8 && (
                    <button
                      className="ghost"
                      onClick={() => setShowAllHits((v) => !v)}
                      style={{ color: '#38bdf8', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}
                    >
                      {showAllHits ? '收起' : `展开全部 ${hitEntries.length} 条`}
                    </button>
                  )}
                </div>
              )}

              {folderEntries.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 8 }}>
                  {folderEntries.map(([o, n]) => (
                    <div key={o} style={{ display: 'grid', gridTemplateColumns: '1fr 16px 1fr', gap: 6 }}>
                      <span style={{ ...mono, color: '#94a3b8' }} title={o}>
                        📁 {o}
                      </span>
                      <span style={{ color: '#fbbf24' }}>→</span>
                      <span style={{ ...mono, color: '#fde68a' }} title={n}>
                        {n}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {ambiguousEntries.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
                  <div style={{ color: '#fbbf24', fontSize: 11 }}>以下文件在新位置有多个同名文件，请选择正确的那个：</div>
                  {ambiguousEntries.map(([o, list]) => (
                    <div key={o} style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 6, alignItems: 'center' }}>
                      <span style={{ ...mono, color: '#fcd34d' }} title={o}>
                        {pathBasename(o)}
                      </span>
                      <select
                        value={choices[o] || ''}
                        onChange={(e) => setChoices((c) => ({ ...c, [o]: e.target.value }))}
                        style={{
                          height: 24,
                          background: '#0b0f24',
                          color: '#e2e8f0',
                          border: '1px solid rgba(255,255,255,0.15)',
                          borderRadius: 4,
                          fontSize: 11,
                        }}
                      >
                        <option value="">（跳过，不关联）</option>
                        {list.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}

              {plan.notFound.length > 0 && (
                <details>
                  <summary style={{ cursor: 'pointer', color: '#fca5a5' }}>
                    ❌ {plan.notFound.length} 个在所选文件夹中没找到（可再添加别的文件夹后重新查找）
                  </summary>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 4 }}>
                    {plan.notFound.slice(0, 60).map((f) => (
                      <span key={f} style={{ ...mono, color: '#94a3b8' }} title={f}>
                        {f}
                      </span>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}

          {message && (
            <div
              style={{
                ...box,
                borderColor: message.startsWith('✅') ? 'rgba(16,185,129,0.5)' : 'rgba(245,158,11,0.5)',
                color: message.startsWith('✅') ? '#a7f3d0' : '#fde68a',
              }}
            >
              {message}
            </div>
          )}

          <div style={{ color: '#64748b', fontSize: 11, lineHeight: 1.6 }}>
            💡 挂载即关联：以后只要在表格 / 素材池里挂载了新位置的文件夹，软件会自动在其中找回失效素材（只自动关联唯一确定的匹配），顶栏
            🔗 按钮变红时表示还有失效素材。
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '10px 16px',
            borderTop: '1px solid #1e2246',
          }}
        >
          <button style={btn()} onClick={() => closeDialog('relinkMedia')}>
            关闭
          </button>
          <button style={{ ...btn('ok'), opacity: plan && applyTotal > 0 ? 1 : 0.45 }} disabled={!plan || applyTotal === 0} onClick={handleApply}>
            ✔ ③ 应用关联（{applyTotal}）
          </button>
        </div>
      </div>
    </div>
  );
};
