import React, { useState } from 'react';
import { FileUp, X, Ban } from 'lucide-react';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';

interface MediaCellProps {
  rowId: string;
  colKey: 'longVideo' | 'shortIntro' | 'shortLoop' | 'bgm';
  value: string;
  placeholder: string;
  required?: boolean;
  color: string;
}

const basename = (p: string) => p.split(/[\\/]/).pop() || p;

/**
 * 素材单元格：显示文件名（悬停看完整路径），📄 选单个文件，✕ 清空，双击改原始路径。
 * Electron 下支持把文件拖到格子上：1 个文件填本格，多个文件从本行往下填。
 */
export const MediaCell: React.FC<MediaCellProps> = ({ rowId, colKey, value, placeholder, required, color }) => {
  const updateRow = useStore((s) => s.updateRow);
  const openDialog = useStore((s) => s.openDialog);
  const excludeSubVideo = useStore((s) => s.excludeSubVideo);
  const info = useStore((s) => (value ? s.probeMap[value] : undefined));
  const [editing, setEditing] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const pick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const paths = await api.pickFiles({ kind: api.fileKindForColumn(colKey), multiple: false });
    if (paths[0]) updateRow(rowId, { [colKey]: paths[0] } as any);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);

    // 1. 从素材池 (Media Pool) 拖入
    const poolPath = e.dataTransfer.getData('application/x-media-path');
    if (poolPath) {
      updateRow(rowId, { [colKey]: poolPath } as any);
      return;
    }

    // 2. 从系统资源管理器拖入
    const paths = api.pathsFromDroppedFiles(e.dataTransfer.files);
    if (paths.length === 0) return;
    if (paths.length === 1) {
      updateRow(rowId, { [colKey]: paths[0] } as any);
    } else {
      // 拖入多个素材时，弹出分配对话框，让用户自由选择目标列和填充规则
      openDialog('assign', colKey, paths);
    }
  };

  if (editing) {
    return (
      <input
        autoFocus
        defaultValue={value}
        onClick={(e) => e.stopPropagation()}
        onBlur={(e) => {
          setEditing(false);
          const v = e.target.value.trim().replace(/^"(.*)"$/, '$1');
          if (v !== value) updateRow(rowId, { [colKey]: v } as any);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'Escape') setEditing(false);
        }}
        style={{ width: '100%', padding: '3px 6px', fontSize: 11 }}
      />
    );
  }

  const missing = !!value && !info;
  const tip = value
    ? `${value}${info ? `\n${info.isImage ? '图片' : `${info.durationSec.toFixed(1)}s`} · ${info.width}×${info.height}` : '\n⚠ 文件不存在或无法识别'}\n双击可直接编辑路径`
    : '点 📄 选择文件，或双击输入路径';

  return (
    <div
      title={tip}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        width: '100%',
        padding: '2px 4px',
        borderRadius: 4,
        border: dragOver ? '1px dashed #3b82f6' : '1px solid transparent',
        background: dragOver ? 'rgba(59,130,246,0.15)' : 'var(--bg-input)',
        cursor: 'default',
      }}
    >
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontSize: 11,
          color: !value ? (required ? '#ef4444' : 'var(--text-muted)') : missing ? '#f59e0b' : color,
        }}
      >
        {value ? `${missing ? '⚠ ' : ''}${basename(value)}` : placeholder}
      </span>
      {value && (
        <>
          {(colKey === 'shortLoop' || colKey === 'shortIntro') && (
            <button
              className="ghost"
              style={{ padding: 1, color: '#f87171' }}
              title="🚫 排除此视频：移动到当前目录下的「已排除」文件夹，永久从素材池移除，并自动换入新素材"
              onClick={(e) => {
                e.stopPropagation();
                excludeSubVideo({ rowId, slotKey: colKey, filePath: value });
              }}
            >
              <Ban size={11} />
            </button>
          )}
        <button
          className="ghost"
          style={{ padding: 1 }}
          title="清空"
          onClick={(e) => {
            e.stopPropagation();
            updateRow(rowId, { [colKey]: '' } as any);
          }}
        >
          <X size={11} />
        </button>
        </>
      )}
      <button className="ghost" style={{ padding: 1 }} title="选择文件" onClick={pick}>
        <FileUp size={12} />
      </button>
    </div>
  );
};
