import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/index.js';
import {
  Film,
  Plus,
  Settings as SettingsIcon,
  PlaySquare,
  CheckCircle2,
  Clock,
  Edit2,
  Trash2,
} from 'lucide-react';

export const Navbar: React.FC = () => {
  const {
    project,
    activeTabId,
    setActiveTab,
    addTab,
    renameTab,
    deleteTab,
    openDialog,
    isSaving,
    lastSavedTime,
    updateProjectDefaults,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      addTab: s.addTab,
      renameTab: s.renameTab,
      deleteTab: s.deleteTab,
      openDialog: s.openDialog,
      isSaving: s.isSaving,
      lastSavedTime: s.lastSavedTime,
      updateProjectDefaults: s.updateProjectDefaults,
    }))
  );

  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [tabInputName, setTabInputName] = useState('');
  const [editingProjName, setEditingProjName] = useState(false);
  const [projNameInput, setProjNameInput] = useState('');

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];

  const handleStartRenameTab = (id: string, name: string) => {
    setEditingTabId(id);
    setTabInputName(name);
  };

  const handleFinishRenameTab = () => {
    if (editingTabId && tabInputName.trim()) {
      renameTab(editingTabId, tabInputName.trim());
    }
    setEditingTabId(null);
  };

  return (
    <header
      style={{
        height: 52,
        background: 'var(--bg-sidebar)',
        borderBottom: '1px solid var(--border-subtle)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 16px',
        gap: 16,
      }}
    >
      {/* 左侧：Logo 与工程名 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontWeight: 800,
            fontSize: 16,
            color: '#60a5fa',
            letterSpacing: -0.5,
          }}
        >
          <Film size={20} color="#3b82f6" />
          <span>Split Studio</span>
        </div>

        <div style={{ width: 1, height: 20, background: 'var(--border-subtle)' }} />

        {editingProjName ? (
          <input
            autoFocus
            value={projNameInput}
            onChange={(e) => setProjNameInput(e.target.value)}
            onBlur={() => {
              if (projNameInput.trim()) {
                useStore.setState((s) => {
                  s.project.name = projNameInput.trim();
                });
              }
              setEditingProjName(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                (e.target as HTMLInputElement).blur();
              }
            }}
            style={{ fontSize: 13, padding: '3px 8px', width: 140 }}
          />
        ) : (
          <div
            onClick={() => {
              setProjNameInput(project.name);
              setEditingProjName(true);
            }}
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '4px 8px',
              borderRadius: 'var(--radius-sm)',
            }}
            title="点击修改工程名"
          >
            <span>{project.name}</span>
            <Edit2 size={12} opacity={0.6} />
          </div>
        )}

        {/* 自动保存状态指示 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 11,
            color: isSaving ? 'var(--accent-amber)' : 'var(--text-muted)',
            marginLeft: 4,
          }}
        >
          {isSaving ? (
            <>
              <Clock size={12} className="animate-spin" />
              <span>保存中...</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={12} color="#10b981" />
              <span>已自动保存</span>
            </>
          )}
        </div>
      </div>

      {/* 中间：标签页 (批次) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          background: 'rgba(0, 0, 0, 0.25)',
          padding: 3,
          borderRadius: 8,
          border: '1px solid var(--border-subtle)',
          maxWidth: '50vw',
          overflowX: 'auto',
        }}
      >
        {project.tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const isEditing = editingTabId === tab.id;

          return (
            <div
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: isActive ? 700 : 500,
                background: isActive ? 'var(--bg-card)' : 'transparent',
                color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
                boxShadow: isActive ? 'var(--shadow-sm)' : 'none',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              }}
            >
              {isEditing ? (
                <input
                  autoFocus
                  value={tabInputName}
                  onChange={(e) => setTabInputName(e.target.value)}
                  onBlur={handleFinishRenameTab}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                      handleFinishRenameTab();
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    fontSize: 11,
                    padding: '2px 4px',
                    width: 70,
                    height: 20,
                  }}
                />
              ) : (
                <span
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    handleStartRenameTab(tab.id, tab.name);
                  }}
                  title="双击修改批次名称"
                >
                  {tab.name} ({tab.rows.length})
                </span>
              )}

              {project.tabs.length > 1 && (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    if (confirm(`确认删除标签页 "${tab.name}"？`)) {
                      deleteTab(tab.id);
                    }
                  }}
                  style={{
                    opacity: 0.5,
                    fontSize: 14,
                    lineHeight: 1,
                    cursor: 'pointer',
                  }}
                >
                  ×
                </span>
              )}
            </div>
          );
        })}

        <button
          onClick={() => addTab()}
          className="ghost"
          style={{ padding: '3px 8px', fontSize: 11 }}
          title="新增批次标签页"
        >
          <Plus size={14} />
        </button>
      </div>

      {/* 右侧：全局设置与导出队列入口 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          onClick={() => openDialog('presetEditor')}
          className="ghost"
          style={{ fontSize: 12, padding: '6px 10px' }}
        >
          🎨 预设样式
        </button>

        <button
          onClick={() => openDialog('render')}
          className="primary"
          style={{ fontSize: 12, padding: '6px 12px' }}
        >
          <PlaySquare size={14} />
          <span>渲染队列</span>
        </button>

        <button
          onClick={() => openDialog('settings')}
          className="ghost"
          style={{ padding: '6px 8px' }}
          title="环境设置"
        >
          <SettingsIcon size={16} />
        </button>
      </div>
    </header>
  );
};
