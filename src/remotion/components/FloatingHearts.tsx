import React from 'react';
import { FloatingHeartIcon } from '../../shared/icons/platformIcons';

export interface FloatingHeartsProps {
  count?: number;
  containerHeight?: number;
  position?: 'bottom-right' | 'bottom-left';
  style?: React.CSSProperties;
}

const ThumbsUpMiniIcon: React.FC<{ size?: number; color?: string }> = ({ size = 26, color = '#fbbf24' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    style={{ filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.5))' }}
  >
    <path
      d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"
      fill={color}
      stroke="#ffffff"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
  </svg>
);

const PARTICLE_CONFIGS = [
  { id: 1, type: 'heart', size: 30, color: '#FF2E93', delay: '0s', dur: '2.5s', sway: '20px', left: '12px' },
  { id: 2, type: 'thumbs', size: 26, color: '#FBBF24', delay: '0.5s', dur: '2.8s', sway: '-16px', left: '34px' },
  { id: 3, type: 'heart', size: 36, color: '#FF0055', delay: '1.0s', dur: '2.4s', sway: '24px', left: '4px' },
  { id: 4, type: 'thumbs', size: 28, color: '#F59E0B', delay: '1.6s', dur: '2.7s', sway: '-18px', left: '42px' },
  { id: 5, type: 'heart', size: 32, color: '#EC4899', delay: '2.1s', dur: '2.6s', sway: '16px', left: '22px' },
  { id: 6, type: 'heart', size: 28, color: '#FFAEC9', delay: '0.8s', dur: '3.0s', sway: '-14px', left: '16px' },
  { id: 7, type: 'thumbs', size: 24, color: '#FBBF24', delay: '1.3s', dur: '2.9s', sway: '18px', left: '28px' },
  { id: 8, type: 'heart', size: 34, color: '#E11D48', delay: '1.9s', dur: '2.5s', sway: '-22px', left: '8px' },
];

/**
 * 动态升空飘心与点赞粒子组件 (TikTok / Instagram / Shorts 风格升空点赞特效)
 * 支持左下角 (bottom-left) 或右下角 (bottom-right) 停靠
 * 纯 CSS 关键帧驱动，零额外运行时开销，Remotion 截帧与 Web 实时预览 100% 兼容。
 */
export const FloatingHearts: React.FC<FloatingHeartsProps> = ({
  count = 8,
  position = 'bottom-right',
  style,
}) => {
  const particles = PARTICLE_CONFIGS.slice(0, count);
  const isLeft = position === 'bottom-left';

  return (
    <div
      style={{
        position: 'absolute',
        ...(isLeft ? { left: 18 } : { right: 18 }),
        bottom: 12,
        width: 80,
        height: 240,
        pointerEvents: 'none',
        overflow: 'visible',
        zIndex: 50,
        ...style,
      }}
    >
      <style>{`
        @keyframes floatRise {
          0% {
            opacity: 0;
            transform: translate3d(0, 0, 0) scale(0.35);
          }
          15% {
            opacity: 0.98;
            transform: translate3d(var(--sway-half), -40px, 0) scale(1.12);
          }
          50% {
            opacity: 0.88;
            transform: translate3d(calc(var(--sway) * -1), -120px, 0) scale(1.0);
          }
          80% {
            opacity: 0.45;
            transform: translate3d(var(--sway), -190px, 0) scale(0.88);
          }
          100% {
            opacity: 0;
            transform: translate3d(0, -240px, 0) scale(0.65);
          }
        }
      `}</style>
      {particles.map((p) => (
        <div
          key={p.id}
          style={
            {
              position: 'absolute',
              bottom: 0,
              left: p.left,
              opacity: 0,
              animation: `floatRise ${p.dur} ease-in-out infinite`,
              animationDelay: p.delay,
              ['--sway' as any]: p.sway,
              ['--sway-half' as any]: `${parseFloat(p.sway) / 2}px`,
            } as React.CSSProperties
          }
        >
          {p.type === 'thumbs' ? (
            <ThumbsUpMiniIcon size={p.size} color={p.color} />
          ) : (
            <FloatingHeartIcon size={p.size} color={p.color} />
          )}
        </div>
      ))}
    </div>
  );
};
