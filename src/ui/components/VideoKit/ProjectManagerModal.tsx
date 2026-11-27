import React, { useState, useEffect } from 'react';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import { downloadJsonFile, readLocalJsonFile } from '../../utils/download.js';
import { sanitizeAndMigrateProject } from '../../../shared/migrate.js';
import { createDefaultProject } from '../../../shared/defaults.js';
import { X, FolderArchive, Check, Plus, FolderOpen, Download, Upload, Save, Trash2, RefreshCw } from 'lucide-react';

export const ProjectManagerModal: React.FC = () => {
  const { dialogs, closeDialog, project, setProject, saveProjectNow, showPrompt } = useStore();
  const [projectsList, setProjectsList] = useState<Array<{ id: string; name: string; tabCount: number; rowCount: number; updatedAt: string }>>([]);
  const [projName, setProjName] = useState('');
  const [saveTip, setSaveTip] = useState(false);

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
            </div>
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
