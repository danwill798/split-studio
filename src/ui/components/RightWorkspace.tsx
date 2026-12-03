import './inspector/ix.css';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ChevronRight, X } from 'lucide-react';
import { useStore } from '../store/index.js';
import { IxButton, IxEmpty, IxTag } from './inspector/ix.js';

const LayoutTab = lazy(() =>
  import('./inspector/LayoutTab.js').then((m) => ({ default: m.LayoutTab }))
);
const MediaTab = lazy(() =>
  import('./inspector/MediaTab.js').then((m) => ({ default: m.MediaTab }))
);
const LayerPanel = lazy(() =>
  import('./LayerPanel.js').then((m) => ({ default: m.LayerPanel }))
);
const WatermarkPanel = lazy(() =>
  import('./WatermarkPanel.js').then((m) => ({ default: m.WatermarkPanel }))
);

export type RightTab = 'layout' | 'media' | 'layers' | 'watermark';

const TAB_STORAGE_KEY = 'vk_inspector_tab';
const WIDTH_STORAGE_KEY = 'vk_inspector_width';

function readInitialTab(): RightTab {
  try {
    const raw = localStorage.getItem(TAB_STORAGE_KEY);
    if (raw === 'params' || raw === 'layout') return 'layout';
    if (raw === 'subfx' || raw === 'media') return 'media';
    if (raw === 'layers' || raw === 'watermark') return raw;
  } catch {
    // ignore
  }
  return 'layers';
}

function readInitialWidth(): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 340 && raw <= 560) return Math.round(raw);
  } catch {
    // ignore
  }
  return 380;
}

const TABS: Array<{ id: RightTab; label: string }> = [
  { id: 'layout', label: '布局' },
  { id: 'media', label: '视频' },
  { id: 'layers', label: '图层' },
  { id: 'watermark', label: '水印' },
];

export const RightWorkspace: React.FC = () => {
  const { isPreviewCollapsed, togglePreview, project, activeTabId, activeRowId } =
    useStore(
      useShallow((s) => ({
        isPreviewCollapsed: s.isPreviewCollapsed,
        togglePreview: s.togglePreview,
        project: s.project,
        activeTabId: s.activeTabId,
        activeRowId: s.activeRowId,
      }))
    );

  const [activeTab, setActiveTabState] = useState<RightTab>(readInitialTab);
  const [panelWidth, setPanelWidth] = useState<number>(readInitialWidth);
  const [dragging, setDragging] = useState(false);

  const setActiveTab = (tab: RightTab) => {
    setActiveTabState(tab);
    try {
      localStorage.setItem(TAB_STORAGE_KEY, tab);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const onMode = (e: Event) => {
      const m = (e as CustomEvent).detail;
      if (m === 'subfx' || m === 'media') {
        if (useStore.getState().isPreviewCollapsed) useStore.getState().togglePreview();
        setActiveTab('media');
      } else if (m === 'layout' || m === 'params') {
        if (useStore.getState().isPreviewCollapsed) useStore.getState().togglePreview();
        setActiveTab('layout');
      }
    };
    window.addEventListener('vk:inspector-mode', onMode);
    return () => window.removeEventListener('vk:inspector-mode', onMode);
  }, []);

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = panelWidth;
    setDragging(true);

    const onMove = (ev: PointerEvent) => {
      const next = Math.max(340, Math.min(560, Math.round(startW + (startX - ev.clientX))));
      setPanelWidth(next);
    };
    const onUp = (ev: PointerEvent) => {
      const finalW = Math.max(340, Math.min(560, Math.round(startW + (startX - ev.clientX))));
      setPanelWidth(finalW);
      setDragging(false);
      try {
        localStorage.setItem(WIDTH_STORAGE_KEY, String(finalW));
      } catch {
        // ignore
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rowIndex = currentTab ? currentTab.rows.findIndex((r) => r.id === activeRowId) : -1;
  const activeRow =
    (rowIndex >= 0 ? currentTab?.rows[rowIndex] : currentTab?.rows[0]) || null;
  const displayIndex = rowIndex >= 0 ? rowIndex + 1 : 1;
  const isCustom = Boolean(
    activeRow && (activeRow.layout || activeRow.gridLayout || activeRow.canvasRatio != null)
  );

  if (isPreviewCollapsed) {
    return (
      <div
        onClick={togglePreview}
        style={{
          width: 32,
          height: '100%',
          background: '#0d0e22',
          borderLeft: '1px solid #1e2246',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          color: '#8b8bb0',
          fontSize: 11,
          gap: 8,
          userSelect: 'none',
          flexShrink: 0,
        }}
        title="点击展开右侧属性检查器"
      >
        <ChevronRight size={14} color="#38bdf8" style={{ transform: 'rotate(180deg)' }} />
        <span style={{ writingMode: 'vertical-rl', letterSpacing: 3, fontWeight: 600, color: '#38bdf8' }}>
          属性
        </span>
      </div>
    );
  }

  return (
    <div
      className="ix-root"
      style={{
        position: 'relative',
        width: panelWidth,
        height: '100%',
        borderLeft: '1px solid rgba(255,255,255,0.07)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      <div
        className={`ix-resize${dragging ? ' is-drag' : ''}`}
        onPointerDown={handleResizePointerDown}
        title="拖动调整右侧面板宽度"
      />

      {/* 顶部行信息 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 12px 4px',
          flexShrink: 0,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
          #{String(displayIndex).padStart(2, '0')}
        </span>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 12,
            color: 'var(--ix-tx2)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={activeRow?.exportName || undefined}
        >
          {activeRow?.exportName || '未命名任务'}
        </span>
        {activeRow && (
          <IxTag tone={isCustom ? 'warn' : undefined}>
            {isCustom ? '独立' : '跟随整表'}
          </IxTag>
        )}
        <IxButton variant="icon" onClick={togglePreview} title="收起右侧检查器">
          <X size={13} />
        </IxButton>
      </div>

      {/* 页签栏 */}
      <div className="ix-tabs">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`ix-tab${activeTab === tab.id ? ' is-on' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 主体内容 */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {!activeRow && activeTab !== 'watermark' ? (
          <IxEmpty>请在左侧选择一行任务</IxEmpty>
        ) : (
          <Suspense fallback={null}>
            {activeTab === 'layout' && <LayoutTab />}
            {activeTab === 'media' && <MediaTab />}
            {activeTab === 'layers' && (
              <LayerPanel onSwitchToParams={() => setActiveTab('layout')} />
            )}
            {activeTab === 'watermark' && <WatermarkPanel />}
          </Suspense>
        )}
      </div>
    </div>
  );
};
