import React from 'react';

/** 平台安全区参考叠层模式（仅预览可见，不参与导出） */
export type SafeZoneMode = 'off' | 'reels' | 'tiktok';

export const SAFE_ZONE_STORAGE_KEY = 'vk_safe_zone';

export const SAFE_ZONE_LABELS: Record<SafeZoneMode, string> = {
  off: '关闭',
  reels: 'FB/Reels',
  tiktok: 'TikTok',
};

export function readSafeZoneMode(): SafeZoneMode {
  try {
    const v = localStorage.getItem(SAFE_ZONE_STORAGE_KEY);
    return v === 'reels' || v === 'tiktok' ? v : 'off';
  } catch {
    return 'off';
  }
}

export function nextSafeZoneMode(cur: SafeZoneMode): SafeZoneMode {
  return cur === 'off' ? 'reels' : cur === 'reels' ? 'tiktok' : 'off';
}

/** 各平台遮挡区（画布百分比，兼容 9:16 / 4:5 / 1:1） */
interface SafeZoneSpec {
  top: number;
  bottom: number;
  rightW: number;
  /** 右侧按钮列自画布底部起覆盖的高度百分比 */
  rightH: number;
}

const SAFE_ZONE_SPECS: Record<Exclude<SafeZoneMode, 'off'>, SafeZoneSpec> = {
  reels: { top: 7, bottom: 20, rightW: 13, rightH: 45 },
  tiktok: { top: 8, bottom: 22, rightW: 15, rightH: 50 },
};

const zoneStyle: React.CSSProperties = {
  position: 'absolute',
  boxSizing: 'border-box',
  background:
    'repeating-linear-gradient(135deg, rgba(239, 68, 68, 0.18) 0px, rgba(239, 68, 68, 0.18) 6px, rgba(239, 68, 68, 0.08) 6px, rgba(239, 68, 68, 0.08) 12px)',
  border: '1px dashed rgba(248, 113, 113, 0.75)',
};

const tagStyle: React.CSSProperties = {
  position: 'absolute',
  padding: '1px 4px',
  borderRadius: 3,
  background: 'rgba(127, 29, 29, 0.72)',
  color: '#fecaca',
  fontSize: 8.5,
  fontWeight: 700,
  lineHeight: 1.3,
  whiteSpace: 'nowrap',
  letterSpacing: 0.2,
};

export const SafeZoneOverlay: React.FC<{ mode: SafeZoneMode }> = ({ mode }) => {
  if (mode === 'off') return null;
  const z = SAFE_ZONE_SPECS[mode];
  return (
    <div
      aria-hidden
      data-preview-only="safe-zone"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 80,
      }}
    >
      {/* 顶部：账号头部 / 静音等图标 */}
      <div style={{ ...zoneStyle, top: 0, left: 0, right: 0, height: `${z.top}%`, borderTop: 'none' }} />

      {/* 右侧：点赞 / 评论 / 分享按钮列（止于底部区上沿，避免叠色） */}
      <div
        style={{
          ...zoneStyle,
          right: 0,
          width: `${z.rightW}%`,
          top: `${100 - z.rightH}%`,
          bottom: `${z.bottom}%`,
          borderRight: 'none',
          borderBottom: 'none',
        }}
      />

      {/* 底部：文案 / 账号 / 链接区 */}
      <div
        style={{
          ...zoneStyle,
          left: 0,
          right: 0,
          bottom: 0,
          height: `${z.bottom}%`,
          borderBottom: 'none',
        }}
      >
        <span style={{ ...tagStyle, left: 4, top: 4 }}>平台遮挡区 · {SAFE_ZONE_LABELS[mode]}</span>
      </div>
    </div>
  );
};
