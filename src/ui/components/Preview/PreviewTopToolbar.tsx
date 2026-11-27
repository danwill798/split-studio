import React from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Eye,
  EyeOff,
  Frame,
  Grid,
  Lock,
  Shuffle,
  Smartphone,
  Unlock,
} from 'lucide-react';
import { GridNode, RenderSpec, Row } from '../../../shared/types.js';
import { flipGridTreeH, flipGridTreeV } from '../../../shared/layout.js';
import { SafeZoneMode, SAFE_ZONE_LABELS, nextSafeZoneMode } from './SafeZoneOverlay.js';

export interface PreviewTopToolbarProps {
  previewW: number;
  spec: RenderSpec;
  activeRow: Row;
  isSingle?: boolean;
  isGrid: boolean;
  isPip: boolean;
  isDuet: boolean;
  isSplit3: boolean;
  isCurrentlySwapped: boolean;
  isRowCustomGrid: boolean;
  effectiveGridTree: GridNode;
  previewLocked: boolean;
  layerClampToCanvas: boolean;
  showGuides: boolean;
  showLayers: boolean;
  safeZone?: SafeZoneMode;
  onCycleSafeZone?: () => void;
  onToggleCanvasRatio?: () => void;
  onConvertCurrentToGrid: () => void;
  onQuickShuffleSubVideos: () => void;
  onUpdateEffectiveGridTree: (next: GridNode) => void;
  onToggleRowCustomGrid: () => void;
  onSwapPositions: (e?: React.MouseEvent) => void;
  onSwapSplit3LeftRight: (e?: React.MouseEvent) => void;
  onTogglePreviewLock: () => void;
  onToggleLayerClamp: () => void;
  onToggleShowGuides: () => void;
  onToggleShowLayers: () => void;
}

export const PreviewTopToolbar: React.FC<PreviewTopToolbarProps> = ({
  previewW,
  spec,
  isSingle,
  isGrid,
  isPip,
  isDuet,
  isSplit3,
  isCurrentlySwapped,
  isRowCustomGrid,
  effectiveGridTree,
  previewLocked,
  layerClampToCanvas,
  showGuides,
  showLayers,
  safeZone = 'off',
  onCycleSafeZone,
  onToggleCanvasRatio,
  onConvertCurrentToGrid,
  onQuickShuffleSubVideos,
  onUpdateEffectiveGridTree,
  onToggleRowCustomGrid,
  onSwapPositions,
  onSwapSplit3LeftRight,
  onTogglePreviewLock,
  onToggleLayerClamp,
  onToggleShowGuides,
  onToggleShowLayers,
}) => {
  return (
    <div
      style={{
        width: previewW,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
        gap: 4,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 3,
          minWidth: 0,
          overflowX: 'auto',
          scrollbarWidth: 'none',
        }}
      >
        <button
          type="button"
          onClick={() => {
            if (!isGrid) {
              onConvertCurrentToGrid();
            }
          }}
          style={{
            height: 21,
            padding: '0 5px',
            borderRadius: 4,
            border: isGrid
              ? '1px solid rgba(56, 189, 248, 0.45)'
              : '1px solid rgba(56, 189, 248, 0.28)',
            background: isGrid ? 'rgba(56, 189, 248, 0.16)' : 'rgba(255, 255, 255, 0.06)',
            fontSize: 10.5,
            fontWeight: 700,
            color: '#f1f5f9',
            whiteSpace: 'nowrap',
            cursor: isGrid ? 'default' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
          }}
          title={
            isGrid
              ? `当前排版：自由切割多格 (${spec.gridCells?.length || 5}格) — 可自由拖动裁切线或对任意格横/竖切割`
              : `当前排版：${
                  isSingle
                    ? '极简单屏纯享 (不分屏)'
                    : isPip
                    ? '悬浮小窗'
                    : isDuet
                    ? '左右对播'
                    : isSplit3
                    ? 'T型三分屏 (1主+2副)'
                    : '上下双分屏'
                }\n点击可一键转为「✂️ 自由多格」模式（解锁自由裁切线与多格拆分）`
          }
        >
          <span>
            {isSingle
              ? '◻单屏'
              : isGrid
              ? `✂️${spec.gridCells?.length || 5}格`
              : isPip
              ? '🖼️小窗'
              : isDuet
              ? '👥对播'
              : isSplit3
              ? '🔱三屏'
              : '📱双屏'}
          </span>
          {!isGrid && <span style={{ fontSize: 9, color: '#38bdf8', marginLeft: 1 }}>✂️</span>}
        </button>

        {onToggleCanvasRatio && (() => {
          const w = spec?.width || 1080;
          const h = spec?.height || 1920;
          const cur = w === h ? '1:1' : w > h ? '16:9' : Math.abs(w / h - 0.8) < 0.02 ? '4:5' : '9:16';
          const next = cur === '9:16' ? '4:5' : cur === '4:5' ? '1:1' : '9:16';
          const tone =
            cur === '1:1'
              ? { b: '1px solid #10b981', bg: 'rgba(16, 185, 129, 0.18)', c: '#34d399' }
              : cur === '4:5'
              ? { b: '1px solid #f59e0b', bg: 'rgba(245, 158, 11, 0.18)', c: '#fbbf24' }
              : { b: '1px solid rgba(56, 189, 248, 0.3)', bg: 'rgba(56, 189, 248, 0.1)', c: '#38bdf8' };
          return (
          <button
            type="button"
            onClick={onToggleCanvasRatio}
            style={{
              height: 21,
              padding: '0 5px',
              borderRadius: 4,
              border: tone.b,
              background: tone.bg,
              color: tone.c,
              fontSize: 9.5,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 2,
              whiteSpace: 'nowrap',
            }}
            title={`当前画幅 ${cur}（${w}×${h}）— 点击切换为 ${next}（快捷键 R）\n快捷循环：9:16 竖屏 → 4:5 信息流 → 1:1 方形`}
          >
            <span>{cur}</span>
          </button>
          );
        })()}

        {!isSingle && (
          <button
            type="button"
            onClick={onQuickShuffleSubVideos}
            style={{
              height: 21,
              padding: '0 5px',
              borderRadius: 4,
              border: '1px solid rgba(192, 132, 252, 0.45)',
              background: 'rgba(168, 85, 247, 0.16)',
              color: '#e9d5ff',
              fontSize: 9.5,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 2,
              whiteSpace: 'nowrap',
            }}
            title="一键随机换一遍本任务的所有副视频（自动保持同行各格不重复，快捷键 S）"
          >
            <Shuffle size={10} />
            <span>换副</span>
          </button>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
        {isGrid ? (
          <>
            <button
              type="button"
              onClick={() => onUpdateEffectiveGridTree(flipGridTreeH(effectiveGridTree))}
              className="ghost"
              style={{
                width: 22,
                height: 22,
                padding: 0,
                borderRadius: 5,
                border: '1px solid rgba(56, 189, 248, 0.45)',
                background: 'rgba(56, 189, 248, 0.14)',
                color: '#38bdf8',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="左右镜像翻转多格排版（右上主讲 ↔ 左上主讲、右下主讲 ↔ 左下主讲）"
            >
              <ArrowLeftRight size={12} />
            </button>
            <button
              type="button"
              onClick={() => onUpdateEffectiveGridTree(flipGridTreeV(effectiveGridTree))}
              className="ghost"
              style={{
                width: 22,
                height: 22,
                padding: 0,
                borderRadius: 5,
                border: '1px solid rgba(168, 85, 247, 0.45)',
                background: 'rgba(168, 85, 247, 0.14)',
                color: '#c084fc',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="上下翻转多格排版（右上主讲 ↔ 右下主讲、左上主讲 ↔ 左下主讲）"
            >
              <ArrowUpDown size={12} />
            </button>
            <button
              type="button"
              onClick={onToggleRowCustomGrid}
              className="ghost"
              style={{
                width: 22,
                height: 22,
                padding: 0,
                fontSize: 10,
                borderRadius: 5,
                border: isRowCustomGrid
                  ? '1px solid #f59e0b'
                  : '1px solid rgba(56, 189, 248, 0.45)',
                background: isRowCustomGrid
                  ? 'rgba(245, 158, 11, 0.22)'
                  : 'rgba(56, 189, 248, 0.14)',
                color: isRowCustomGrid ? '#fbbf24' : '#38bdf8',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title={
                isRowCustomGrid
                  ? '📌 本任务的多格切割已单独修改（只影响本任务）\n点击：恢复为标签页默认切割'
                  : '🌐 本任务使用标签页默认切割\n拖动分界线或拆分格子时会自动变为本任务独立，不影响其他任务'
              }
            >
              {isRowCustomGrid ? '📌' : '🌐'}
            </button>
          </>
        ) : isSingle ? null : (
          <button
            type="button"
            onClick={onSwapPositions}
            className="ghost"
            style={{
              width: 22,
              height: 22,
              padding: 0,
              borderRadius: 5,
              border: isCurrentlySwapped
                ? '1px solid #f59e0b'
                : '1px solid rgba(56, 189, 248, 0.45)',
              background: isCurrentlySwapped
                ? 'rgba(245, 158, 11, 0.2)'
                : 'rgba(56, 189, 248, 0.14)',
              color: isCurrentlySwapped ? '#fbbf24' : '#38bdf8',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title={
              isPip
                ? '互换全屏背景与悬浮小窗视频位置（快捷键 W）'
                : isDuet
                ? '左右互换视频位置（含前置/后置与取景，快捷键 W）'
                : '上下互换主副视频位置（含前置/后置与取景，快捷键 W）'
            }
          >
            {isDuet ? <ArrowLeftRight size={12} /> : <ArrowUpDown size={12} />}
          </button>
        )}

        {isSplit3 && (
          <button
            type="button"
            onClick={onSwapSplit3LeftRight}
            className="ghost"
            style={{
              width: 22,
              height: 22,
              padding: 0,
              borderRadius: 5,
              border: '1px solid rgba(168, 85, 247, 0.45)',
              background: 'rgba(168, 85, 247, 0.15)',
              color: '#c084fc',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title="左右互换三分屏的左副屏与右副屏视频"
          >
            <ArrowLeftRight size={12} />
          </button>
        )}

        <button
          type="button"
          onClick={onTogglePreviewLock}
          className="ghost"
          style={{
            width: 22,
            height: 22,
            padding: 0,
            borderRadius: 5,
            border: previewLocked
              ? '1px solid rgba(239, 68, 68, 0.6)'
              : '1px solid rgba(255, 255, 255, 0.15)',
            background: previewLocked
              ? 'rgba(239, 68, 68, 0.22)'
              : 'rgba(255, 255, 255, 0.05)',
            color: previewLocked ? '#f87171' : '#94a3b8',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          title={
            previewLocked
              ? '画布已锁定：禁止拖动图层与分割线防误触（点击解锁自由移动，快捷键 L）'
              : '自由移动模式：可拖拽画面与图层（点击锁定画布防误触，快捷键 L）'
          }
        >
          {previewLocked ? <Lock size={12} color="#f87171" /> : <Unlock size={12} color="#94a3b8" />}
        </button>

        <button
          type="button"
          onClick={onToggleLayerClamp}
          className="ghost"
          style={{
            width: 22,
            height: 22,
            padding: 0,
            borderRadius: 5,
            border: layerClampToCanvas
              ? '1px solid rgba(16, 185, 129, 0.55)'
              : '1px solid rgba(245, 158, 11, 0.55)',
            background: layerClampToCanvas
              ? 'rgba(16, 185, 129, 0.16)'
              : 'rgba(245, 158, 11, 0.16)',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          title={
            layerClampToCanvas
              ? '边界限制：开启 — 图层拖动/缩放不会超出画面（点击允许超出边界，快捷键 B）\n\n缩放快捷键：Shift = 等比缩放 · Alt = 以中心缩放 · 移动时 Shift = 锁定水平/垂直'
              : '边界限制：关闭 — 图层可自由拖出画面（点击限制在画面内，快捷键 B）\n\n缩放快捷键：Shift = 等比缩放 · Alt = 以中心缩放 · 移动时 Shift = 锁定水平/垂直'
          }
        >
          <Frame size={12} color={layerClampToCanvas ? '#34d399' : '#fbbf24'} />
        </button>

        <button
          type="button"
          onClick={onToggleShowGuides}
          className="ghost"
          style={{
            width: 22,
            height: 22,
            padding: 0,
            borderRadius: 5,
            border: showGuides
              ? '1px solid rgba(56, 189, 248, 0.45)'
              : '1px solid rgba(255, 255, 255, 0.12)',
            background: showGuides
              ? 'rgba(56, 189, 248, 0.15)'
              : 'rgba(255, 255, 255, 0.04)',
            color: showGuides ? '#38bdf8' : '#94a3b8',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          title={
            showGuides
              ? '参考线与控制器：显示中（点击切换纯净画面，快捷键 H）'
              : '纯净画面：已隐藏参考线与控制器（点击恢复显示，快捷键 H）'
          }
        >
          <Grid size={12} color={showGuides ? '#38bdf8' : '#94a3b8'} />
        </button>

        <button
          type="button"
          onClick={onToggleShowLayers}
          className="ghost"
          style={{
            width: 22,
            height: 22,
            padding: 0,
            borderRadius: 5,
            border: showLayers
              ? '1px solid rgba(56, 189, 248, 0.45)'
              : '1px solid rgba(255, 255, 255, 0.12)',
            background: showLayers
              ? 'rgba(56, 189, 248, 0.15)'
              : 'rgba(255, 255, 255, 0.04)',
            color: showLayers ? '#38bdf8' : '#94a3b8',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          title={
            showLayers
              ? '覆层文字/组件：显示中（点击一键隐藏所有覆层）'
              : '覆层文字/组件：已隐藏（点击恢复显示所有覆层）'
          }
        >
          {showLayers ? <Eye size={12} color="#38bdf8" /> : <EyeOff size={12} color="#94a3b8" />}
        </button>

        {onCycleSafeZone && (
          <button
            type="button"
            onClick={onCycleSafeZone}
            className="ghost"
            style={{
              minWidth: 22,
              height: 22,
              padding: safeZone === 'off' ? 0 : '0 5px',
              borderRadius: 5,
              border:
                safeZone !== 'off'
                  ? '1px solid rgba(239, 68, 68, 0.6)'
                  : '1px solid rgba(255, 255, 255, 0.12)',
              background: safeZone !== 'off' ? 'rgba(239, 68, 68, 0.18)' : 'rgba(255, 255, 255, 0.04)',
              color: safeZone !== 'off' ? '#fca5a5' : '#94a3b8',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              fontSize: 9.5,
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
            title={`平台安全区参考：${SAFE_ZONE_LABELS[safeZone]}（点击切换为 ${
              SAFE_ZONE_LABELS[nextSafeZoneMode(safeZone)]
            }）\n循环：关闭 → FB/Reels → TikTok → 关闭\n红色斜纹区域会被平台按钮/文案遮挡，仅预览显示，不会导出`}
          >
            <Smartphone size={12} color={safeZone !== 'off' ? '#f87171' : '#94a3b8'} />
            {safeZone !== 'off' && <span>{safeZone === 'reels' ? 'Reels' : 'TT'}</span>}
          </button>
        )}
      </div>
    </div>
  );
};
