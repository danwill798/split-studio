import React, { useState, useEffect } from 'react';
import { useStore } from '../store/index.js';
import * as api from '../api/index.js';
import { loadImportTitleRule, persistImportTitleRule } from '../utils/namingPrefs.js';
import {
  FolderOpen,
  Inbox,
  PenTool,
  PlusCircle,
  Repeat,
  Film,
  Music,
  X,
  FileVideo,
  Settings,
} from 'lucide-react';

export const BatchDropDialog: React.FC = () => {
  const { dialogs, dropFilesData, closeDropDialog, executeDropRoute, settings, openDialog } = useStore();
  const [importRule, setImportRule] = useState(() => loadImportTitleRule(settings || undefined));

  useEffect(() => {
    if (dialogs.batchDrop) {
      setImportRule(loadImportTitleRule(settings || undefined));
    }
  }, [dialogs.batchDrop, settings]);

  if (!dialogs.batchDrop || !dropFilesData || dropFilesData.files.length === 0) {
    return null;
  }

  const toggleAutoTitle = (checked: boolean) => {
    const next = { ...importRule, enabled: checked };
    setImportRule(next);
    persistImportTitleRule(next);
    api
      .saveSettings({ importTitleRule: next })
      .then((updated) => useStore.setState({ settings: updated }))
      .catch(() => {});
  };

  const modeLabel =
    importRule.mode === 'split'
      ? `分段截取(${importRule.splitDelimiter})`
      : importRule.mode === 'raw'
      ? '原样保留'
      : '智能清理';

  const files = dropFilesData.files;
  const isSingle = files.length === 1;
  const isAudio = dropFilesData.kind === 'audio';
  const label = isAudio ? '音频/配乐' : '背景与视频素材';

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        background: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDropDialog();
      }}
    >
      <div
        style={{
          background: '#161628',
          border: '1px solid #363654',
          borderRadius: 12,
          padding: '20px 24px',
          width: 440,
          maxWidth: '92vw',
          color: '#e2e8f0',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.7)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        {/* 弹窗标题 */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 700, color: '#f3f4f6' }}>
            <FolderOpen size={18} color="#f59e0b" />
            <span>📁 批量{label} · {files.length} 个文件</span>
          </div>
          <button onClick={closeDropDialog} className="ghost" style={{ padding: 2, color: '#8888aa' }}>
            <X size={16} />
          </button>
        </div>

        {/* 快捷封面识别开关（仅视频拖入时显示） */}
        {!isAudio && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '6px 10px',
              borderRadius: 6,
              background: 'rgba(56, 189, 248, 0.08)',
              border: '1px solid rgba(56, 189, 248, 0.2)',
              fontSize: 11.5,
            }}
          >
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: importRule.enabled ? '#e0f2fe' : '#94a3b8' }}>
              <input
                type="checkbox"
                checked={importRule.enabled}
                onChange={(e) => toggleAutoTitle(e.target.checked)}
              />
              <span>自动把主视频文件名填作封面</span>
              {importRule.enabled && (
                <span style={{ fontSize: 10.5, color: '#7dd3fc' }}>({modeLabel})</span>
              )}
            </label>
            <button
              type="button"
              onClick={() => openDialog('settings')}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#38bdf8',
                fontSize: 11,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                padding: 0,
              }}
              title="打开全局设置调整提取规则、分隔符与忽略词"
            >
              <Settings size={11} />
              <span>规则设置</span>
            </button>
          </div>
        )}

        {/* 模式选择按钮列表 (参考 VideoKit _showBatchModeDialog) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {/* 1. 补全 */}
          <button
            onClick={() => executeDropRoute('fill')}
            style={{
              padding: '10px 14px',
              borderRadius: 8,
              background: '#1e2e3e',
              border: '1px solid #36506a',
              color: '#cce6ff',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              transition: 'background 0.15s ease',
            }}
          >
            <Inbox size={16} color="#38bdf8" />
            <div>
              <span style={{ fontWeight: 700 }}>📥 补全</span>
              <span style={{ color: '#94a3b8', fontSize: 11, marginLeft: 6 }}>—— 填入空位，多余的添加新行</span>
            </div>
          </button>

          {/* 2. 覆盖 */}
          <button
            onClick={() => executeDropRoute('overwrite')}
            style={{
              padding: '10px 14px',
              borderRadius: 8,
              background: '#3e2020',
              border: '1px solid #663232',
              color: '#ffd0d0',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              transition: 'background 0.15s ease',
            }}
          >
            <PenTool size={16} color="#f87171" />
            <div>
              <span style={{ fontWeight: 700 }}>✏️ 覆盖</span>
              <span style={{ color: '#d1a0a0', fontSize: 11, marginLeft: 6 }}>—— 从第 1 行开始按顺序覆盖</span>
            </div>
          </button>

          {/* 3. 添加新行 */}
          <button
            onClick={() => executeDropRoute('append')}
            style={{
              padding: '10px 14px',
              borderRadius: 8,
              background: '#203a20',
              border: '1px solid #326632',
              color: '#d0ffd0',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              transition: 'background 0.15s ease',
            }}
          >
            <PlusCircle size={16} color="#4ade80" />
            <div>
              <span style={{ fontWeight: 700 }}>➕ 添加新行</span>
              <span style={{ color: '#a0d1a0', fontSize: 11, marginLeft: 6 }}>—— 全部作为新行追加</span>
            </div>
          </button>

          {/* 4. 单文件时显示：应用到全部行 */}
          {isSingle && (
            <button
              onClick={() => executeDropRoute('applyall')}
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                background: '#34224e',
                border: '1px solid #5d368e',
                color: '#e4ccff',
                cursor: 'pointer',
                textAlign: 'left',
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Repeat size={16} color="#c084fc" />
              <div>
                <span style={{ fontWeight: 700 }}>🔄 应用到全部行</span>
                <span style={{ color: '#c4a8ea', fontSize: 11, marginLeft: 6 }}>—— 所有行统一复用此素材</span>
              </div>
            </button>
          )}

          {/* 5. 循环填充 / 短视频片段 */}
          {!isAudio && (
            <button
              onClick={() => executeDropRoute('loop_pool')}
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                background: '#1c2642',
                border: '1px solid #2e4474',
                color: '#aed0ee',
                cursor: 'pointer',
                textAlign: 'left',
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Film size={16} color="#60a5fa" />
              <div>
                <span style={{ fontWeight: 700 }}>🎬 循环填充 (下方视频)</span>
                <span style={{ color: '#88a6cc', fontSize: 11, marginLeft: 6 }}>—— 轮流填入下方视频 (下半屏循环素材)</span>
              </div>
            </button>
          )}

          {/* 6. 填入上方视频 */}
          {!isAudio && (
            <button
              onClick={() => executeDropRoute('as_long')}
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                background: '#2f2c1c',
                border: '1px solid #58502d',
                color: '#faecc4',
                cursor: 'pointer',
                textAlign: 'left',
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <FileVideo size={16} color="#fbbf24" />
              <div>
                <span style={{ fontWeight: 700 }}>📹 填充为上方视频 (上半屏)</span>
                <span style={{ color: '#cfbe8c', fontSize: 11, marginLeft: 6 }}>—— 依次填入上方视频列作为主视频</span>
              </div>
            </button>
          )}

          {/* 7. 填入音频配乐 */}
          <button
            onClick={() => executeDropRoute('as_audio')}
            style={{
              padding: '10px 14px',
              borderRadius: 8,
              background: '#1a3328',
              border: '1px solid #2a5a44',
              color: '#c4fae0',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Music size={16} color="#34d399" />
            <div>
              <span style={{ fontWeight: 700 }}>🎙 填充到音频 / 配乐</span>
              <span style={{ color: '#8ccfb0', fontSize: 11, marginLeft: 6 }}>—— 依次填入背景配乐列</span>
            </div>
          </button>
        </div>

        {/* 取消按钮 */}
        <button
          onClick={closeDropDialog}
          className="ghost"
          style={{
            marginTop: 4,
            padding: '8px 16px',
            borderRadius: 6,
            background: 'rgba(255, 255, 255, 0.05)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            color: '#94a3b8',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          取消
        </button>
      </div>
    </div>
  );
};
