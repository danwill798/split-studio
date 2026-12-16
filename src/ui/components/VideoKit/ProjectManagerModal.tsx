import React, { useState, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { downloadJsonFile, readLocalJsonFile } from '../../utils/download.js';
import { sanitizeAndMigrateProject } from '../../../shared/migrate.js';
import { createDefaultProject } from '../../../shared/defaults.js';
import { X, FolderArchive, Check, Plus, FolderOpen, Download, Upload, Save, Trash2, RefreshCw } from 'lucide-react';

export const ProjectManagerModal: React.FC = () => {
  const { dialogs, closeDialog, project, setProject, saveProjectNow, showPrompt } = useStore(
    useShallow((s) => ({
      dialogs: s.dialogs,
      closeDialog: s.closeDialog,
      project: s.project,
      setProject: s.setProject,
      saveProjectNow: s.saveProjectNow,
      showPrompt: s.showPrompt,
    }))
  );
  const [projectsList, setProjectsList] = useState<Array<{ id: string; name: string; tabCount: number; rowCount: number; updatedAt: string }>>([]);
  const [projName, setProjName] = useState('');
  const [saveTip, setSaveTip] = useState(false);
  const [showArchiveBox, setShowArchiveBox] = useState(false);
  const [archiveSelectedIds, setArchiveSelectedIds] = useState<string[]>([]);
  const [isArchiving, setIsArchiving] = useState(false);
  const [archiveMsg, setArchiveMsg] = useState('');

  const loadProjectsList = async () => {
    try {
      const list = await api.fetchProjects();
      setProjectsList(list);
    } catch (err) {
      console.error('Fetch projects error:', err);
    }
  };

  useEffect(() => {
    if (dialogs.projectManager) {
      setProjName(project.name || '');
      setShowArchiveBox(false);
      setArchiveSelectedIds([]);
      setArchiveMsg('');
      loadProjectsList();
    }
  }, [dialogs.projectManager, project.name]);

  if (!dialogs.projectManager) return null;

  // 更新当前工程名称
  const handleRename = async () => {
    if (!projName.trim()) return;
    const updated = { ...project, name: projName.trim() };
    setProject(updated);
    await saveProjectNow();
    await loadProjectsList();
    setSaveTip(true);
    setTimeout(() => setSaveTip(false), 2000);
  };

  // 立即保存当前工程
  const handleSaveCurrent = async () => {
    await saveProjectNow();
    await loadProjectsList();
    setSaveTip(true);
    setTimeout(() => setSaveTip(false), 2000);
  };

  // 导出当前工程为本地 .json 文件
  const handleExportCurrentJson = () => {
    const safeName = (project.name || 'SplitStudio工程').replace(/[\\/:*?"<>|]/g, '_');
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const filename = `${safeName}_${dateStr}.json`;
    downloadJsonFile(filename, project);
  };

  // 从本地导入 .json 配置文件
  const handleImportLocalJson = async () => {
    try {
      const { filename, content } = await readLocalJsonFile();
      const sanitized = sanitizeAndMigrateProject(content);
      // 如果文件包含名称则保留，否则以文件名作为工程名
      if (!sanitized.name || sanitized.name === '未命名工程') {
        sanitized.name = filename.replace(/\.json$/i, '');
      }
      setProject(sanitized);
      await saveProjectNow();
      await loadProjectsList();
      alert(`已成功从本地导入并兼容恢复工程「${sanitized.name}」！\n共载入 ${sanitized.tabs.length} 个批次，${sanitized.tabs.reduce((sum, t) => sum + t.rows.length, 0)} 行任务。`);
      closeDialog('projectManager');
    } catch (err) {
      alert(`导入配置文件失败: ${(err as Error).message}`);
    }
  };

  // 载入已有项目
  const handleLoadProject = async (id: string) => {
    try {
      const raw = await api.fetchProject(id);
      const migrated = sanitizeAndMigrateProject(raw);
      setProject(migrated);
      closeDialog('projectManager');
      alert(`已载入工程「${migrated.name}」！`);
    } catch (err) {
      alert(`载入工程失败: ${(err as Error).message}`);
    }
  };

  // 导出列表中某个已存工程的 JSON
  const handleExportSavedProject = async (id: string, name: string) => {
    try {
      const raw = await api.fetchProject(id);
      const migrated = sanitizeAndMigrateProject(raw);
      const filename = `${name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
      downloadJsonFile(filename, migrated);
    } catch (err) {
      alert(`导出工程失败: ${(err as Error).message}`);
    }
  };

  // 删除已存工程
  const handleDeleteProject = async (id: string, name: string) => {
    if (!confirm(`确定要永久删除已保存的工程「${name}」吗？此操作无法撤销。`)) return;
    try {
      await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadProjectsList();
    } catch (err) {
      alert(`删除工程失败: ${(err as Error).message}`);
    }
  };

  // 新建空白工程
  const handleCreateNewProject = async () => {
    const name = await showPrompt({
      title: '新建分屏工程',
      defaultValue: '新视频分屏工程',
      placeholder: '请输入新工程名称...',
      confirmText: '立即创建',
    });
    if (!name || !name.trim()) return;
    const newProj = createDefaultProject(name.trim(), project.outputDir);
    setProject(newProj);
    await saveProjectNow();
    await loadProjectsList();
    alert(`已创建并切换至新工程「${newProj.name}」！`);
    closeDialog('projectManager');
  };

  const tabsList = project.tabs || [];
  const selectKeepRecent = (keepCount: number) => {
    if (tabsList.length <= keepCount) {
      setArchiveSelectedIds([]);
      return;
    }
    setArchiveSelectedIds(tabsList.slice(0, tabsList.length - keepCount).map((t) => t.id));
  };

  const toggleArchiveTabId = (id: string) => {
    setArchiveSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= tabsList.length - 1) return prev; // 至少保留 1 个活跃批次
      return [...prev, id];
    });
  };

  const handleConfirmArchive = async () => {
    if (archiveSelectedIds.length === 0) return;
    const archiveTarget = `${(project.name || '默认工程').replace(/_归档$/, '')}_归档`;
    if (
      !confirm(
        `确定将选中的 ${archiveSelectedIds.length} 个旧批次无损移入「${archiveTarget}」吗？\n（不会删除任何任务数据，随时可在工程列表里打开「${archiveTarget}」查看或复用。）`
      )
    ) {
      return;
    }
    setIsArchiving(true);
    setArchiveMsg('');
    try {
      await saveProjectNow();
      const res = await api.archiveProjectTabs(project.name || 'default', archiveSelectedIds, archiveTarget);
      setProject(res.project);
      setArchiveSelectedIds([]);
      setShowArchiveBox(false);
      setArchiveMsg(
        `已归档 ${res.archivedCount} 个批次（${res.archivedRows} 条任务）到「${res.archiveProjectName}」，当前主工程仅剩 ${res.remainingTabCount} 个批次，秒开提速！`
      );
      await loadProjectsList();
    } catch (err) {
      alert(`归档失败: ${(err as Error).message}`);
    } finally {
      setIsArchiving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => closeDialog('projectManager')}>
      <div className="modal-content" style={{ width: 620 }} onClick={(e) => e.stopPropagation()}>
        {/* 头部 */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: '#4c9eff' }}>
            <FolderArchive size={18} />
            <span>工程与配置文件管理</span>
          </div>
          <button onClick={() => closeDialog('projectManager')} className="ghost" style={{ padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* 内容 */}
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* 当前工程状态与快捷操作 */}
          <div
            style={{
              padding: '12px 14px',
              background: 'rgba(56, 189, 248, 0.08)',
              borderRadius: 8,
              border: '1px solid rgba(56, 189, 248, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#38bdf8' }}>
                当前工作工程: {project.name}
              </span>
              <span style={{ fontSize: 11, color: saveTip ? '#10b981' : 'var(--text-muted)', fontWeight: 600 }}>
                {saveTip ? '✔ 已成功保存到系统！' : `${project.tabs?.length || 1} 批次 · ${project.tabs?.reduce((acc, t) => acc + t.rows.length, 0) || 0} 行任务`}
              </span>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="修改工程名称"
                style={{ flex: 1, fontSize: 12, padding: '4px 8px' }}
              />
              <button onClick={handleRename} className="ghost" style={{ padding: '0 10px', fontSize: 11, color: '#38bdf8' }}>
                <Check size={13} style={{ marginRight: 3 }} />
                <span>改名</span>
              </button>
              <button onClick={handleSaveCurrent} className="primary" style={{ padding: '0 12px', fontSize: 11 }}>
                <Save size={13} style={{ marginRight: 3 }} />
                <span>立即保存</span>
              </button>
            </div>

            {/* 本地 JSON 配置文件导出与导入 */}
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                onClick={handleExportCurrentJson}
                style={{
                  flex: 1,
                  height: 30,
                  borderRadius: 4,
                  background: 'rgba(16, 185, 129, 0.18)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  color: '#10b981',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  cursor: 'pointer',
                }}
                title="将当前工程完整导出为本地 .json 配置文件，方便备份或换电脑迁移"
              >
                <Download size={13} />
                <span>导出配置文件 (.json)</span>
              </button>

              <button
                onClick={handleImportLocalJson}
                style={{
                  flex: 1,
                  height: 30,
                  borderRadius: 4,
                  background: 'rgba(99, 102, 241, 0.18)',
                  border: '1px solid rgba(99, 102, 241, 0.35)',
                  color: '#818cf8',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  cursor: 'pointer',
                }}
                title="从电脑中选取任意历史导出的 .json 配置文件载入（自动执行向前兼容与字段清洗）"
              >
                <Upload size={13} />
                <span>导入本地配置文件 (.json)</span>
              </button>

              {tabsList.length > 1 && (
                <button
                  onClick={() => {
                    const next = !showArchiveBox;
                    setShowArchiveBox(next);
                    if (next && archiveSelectedIds.length === 0 && tabsList.length > 5) {
                      selectKeepRecent(5);
                    }
                  }}
                  style={{
                    height: 30,
                    padding: '0 10px',
                    borderRadius: 4,
                    background: showArchiveBox ? 'rgba(245, 158, 11, 0.25)' : 'rgba(245, 158, 11, 0.14)',
                    border: '1px solid rgba(245, 158, 11, 0.45)',
                    color: '#fbbf24',
                    fontSize: 11.5,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                  title="把已经导出完的历史批次无损移入「xxx_归档」工程，大幅缩小主工程体积实现秒开"
                >
                  <FolderArchive size={13} />
                  <span>📦 归档旧批次</span>
                </button>
              )}
            </div>

            {archiveMsg && (
              <div style={{ fontSize: 11.5, color: '#34d399', fontWeight: 600, marginTop: 4 }}>
                ✅ {archiveMsg}
              </div>
            )}

            {showArchiveBox && tabsList.length > 1 && (
              <div
                style={{
                  marginTop: 6,
                  padding: '10px 12px',
                  borderRadius: 6,
                  background: '#0c1020',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fde68a' }}>
                    选择要归档的历史批次（无损移至「{(project.name || '默认工程').replace(/_归档$/, '')}_归档」）
                  </span>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {tabsList.length > 5 && (
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => selectKeepRecent(5)}
                        style={{ fontSize: 10.5, padding: '2px 7px', color: '#fbbf24' }}
                      >
                        保留最近5批
                      </button>
                    )}
                    {tabsList.length > 10 && (
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => selectKeepRecent(10)}
                        style={{ fontSize: 10.5, padding: '2px 7px', color: '#38bdf8' }}
                      >
                        保留最近10批
                      </button>
                    )}
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setArchiveSelectedIds([])}
                      style={{ fontSize: 10.5, padding: '2px 7px', color: '#94a3b8' }}
                    >
                      全不选
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    maxHeight: 170,
                    overflowY: 'auto',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: 4,
                    paddingRight: 4,
                  }}
                >
                  {tabsList.map((t, idx) => {
                    const checked = archiveSelectedIds.includes(t.id);
                    const isLastUnlocked = !checked && archiveSelectedIds.length >= tabsList.length - 1;
                    return (
                      <label
                        key={t.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '4px 7px',
                          borderRadius: 4,
                          background: checked ? 'rgba(245, 158, 11, 0.14)' : 'rgba(255,255,255,0.03)',
                          border: checked ? '1px solid rgba(245, 158, 11, 0.45)' : '1px solid rgba(255,255,255,0.06)',
                          fontSize: 11,
                          color: isLastUnlocked ? '#475569' : '#e2e8f0',
                          cursor: isLastUnlocked ? 'not-allowed' : 'pointer',
                          overflow: 'hidden',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isLastUnlocked}
                          onChange={() => toggleArchiveTabId(t.id)}
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                          #{idx + 1} {t.name}
                        </span>
                        <span style={{ fontSize: 10, color: '#94a3b8', flexShrink: 0 }}>
                          {t.rows.length}条
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>
                    已选 <strong style={{ color: '#fbbf24' }}>{archiveSelectedIds.length}</strong> 批归档 · 保留{' '}
                    <strong style={{ color: '#34d399' }}>{tabsList.length - archiveSelectedIds.length}</strong> 批在主工程
                  </span>
                  <button
                    type="button"
                    disabled={archiveSelectedIds.length === 0 || isArchiving}
                    onClick={() => void handleConfirmArchive()}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 5,
                      border: 'none',
                      background: archiveSelectedIds.length > 0 ? '#f59e0b' : '#334155',
                      color: archiveSelectedIds.length > 0 ? '#0b0d17' : '#94a3b8',
                      fontSize: 11.5,
                      fontWeight: 800,
                      cursor: archiveSelectedIds.length > 0 ? 'pointer' : 'not-allowed',
                    }}
                  >
                    {isArchiving ? '正在归档...' : `确认归档 (${archiveSelectedIds.length} 批)`}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 切换已有工程列表 */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                本地已存工程库 ({projectsList.length}):
              </div>
              <button
                onClick={handleCreateNewProject}
                className="ghost"
                style={{ padding: '2px 8px', fontSize: 11, color: '#10b981', fontWeight: 600 }}
              >
                <Plus size={12} style={{ marginRight: 3 }} />
                <span>新建空白工程</span>
              </button>
            </div>

            <div
              style={{
                maxHeight: 180,
                overflowY: 'auto',
                background: 'var(--bg-input)',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                padding: '4px 6px',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {projectsList.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0', fontSize: 12 }}>
                  暂无其他保存的工程
                </div>
              ) : (
                projectsList.map((p) => {
                  const isCurrent = p.name === project.name || p.id === project.name;
                  return (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 8px',
                        borderRadius: 4,
                        background: isCurrent ? 'rgba(56, 189, 248, 0.12)' : 'rgba(255,255,255,0.02)',
                        border: isCurrent ? '1px solid rgba(56, 189, 248, 0.3)' : '1px solid transparent',
                        fontSize: 12,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                        <span style={{ fontWeight: isCurrent ? 700 : 500, color: isCurrent ? '#38bdf8' : '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {p.name}
                        </span>
                        {isCurrent && (
                          <span style={{ fontSize: 10, color: '#38bdf8', background: 'rgba(56, 189, 248, 0.2)', padding: '1px 4px', borderRadius: 3 }}>
                            当前
                          </span>
                        )}
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          ({p.rowCount} 行 · {new Date(p.updatedAt).toLocaleDateString()})
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {!isCurrent && (
                          <button
                            onClick={() => handleLoadProject(p.id)}
                            className="ghost"
                            style={{ padding: '2px 6px', fontSize: 11, color: '#38bdf8' }}
                            title="载入此工程"
                          >
                            <FolderOpen size={12} style={{ marginRight: 3 }} />
                            <span>载入</span>
                          </button>
                        )}
                        <button
                          onClick={() => handleExportSavedProject(p.id, p.name)}
                          className="ghost"
                          style={{ padding: '2px 6px', fontSize: 11, color: '#10b981' }}
                          title="导出为此工程的 .json 备份文件"
                        >
                          <Download size={12} />
                        </button>
                        {!isCurrent && (
                          <button
                            onClick={() => handleDeleteProject(p.id, p.name)}
                            className="ghost"
                            style={{ padding: '2px 6px', fontSize: 11, color: '#ef4444' }}
                            title="删除此工程"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* 底部 */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button onClick={() => closeDialog('projectManager')} className="ghost">
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
