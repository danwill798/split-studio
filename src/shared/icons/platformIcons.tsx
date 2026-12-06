import React, { useId } from 'react';
import { ContactPlatform } from '../types';

export interface IconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

/** 官方 WhatsApp 高清矢量图标 */
export const WhatsAppIcon: React.FC<IconProps> = ({ size = 28, style }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
  >
    <circle cx="24" cy="24" r="22" fill="#25D366" />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M34.8 13.2C31.9 10.3 28.1 8.7 24 8.7C15.6 8.7 8.8 15.5 8.8 23.9C8.8 26.6 9.5 29.2 10.8 31.5L8.7 39.3L16.7 37.2C18.9 38.4 21.4 39.1 24 39.1C32.4 39.1 39.2 32.3 39.2 23.9C39.2 19.8 37.6 16 34.8 13.2ZM24 36.5C21.7 36.5 19.5 35.9 17.5 34.7L17 34.4L12.3 35.6L13.6 31L13.3 30.5C12 28.4 11.3 26.2 11.3 23.9C11.3 16.9 17 11.2 24 11.2C27.4 11.2 30.6 12.5 33 14.9C35.4 17.3 36.7 20.5 36.7 23.9C36.7 30.9 31 36.5 24 36.5ZM30.9 27.2C30.5 27 28.7 26.1 28.4 26C28.1 25.9 27.8 25.8 27.6 26.2C27.3 26.6 26.7 27.3 26.5 27.5C26.3 27.7 26.1 27.7 25.8 27.5C25.4 27.3 24.3 26.9 23 25.8C22 24.9 21.3 23.8 21.1 23.4C20.9 23.1 21.1 22.9 21.3 22.7C21.4 22.5 21.7 22.2 21.9 22C22.1 21.8 22.1 21.6 22.3 21.3C22.4 21.1 22.3 20.8 22.2 20.6C22.1 20.4 21.4 18.7 21.1 18C20.8 17.3 20.5 17.4 20.3 17.4C20.1 17.4 19.8 17.4 19.6 17.4C19.3 17.4 18.9 17.5 18.6 17.8C18.2 18.2 17.3 19.1 17.3 20.9C17.3 22.7 18.6 24.4 18.8 24.7C19 25 21.4 28.7 25 30.2C25.9 30.6 26.5 30.8 27.1 31C28 31.3 28.8 31.2 29.5 31.1C30.2 31 31.7 30.2 32 29.3C32.4 28.4 32.4 27.6 32.2 27.5C32.1 27.3 31.4 27.4 30.9 27.2Z"
      fill="white"
    />
  </svg>
);

/** 官方 Telegram 纸飞机图标 */
export const TelegramIcon: React.FC<IconProps> = ({ size = 28, style }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
  >
    <circle cx="24" cy="24" r="22" fill="#229ED9" />
    <path
      d="M34.5 14.5L10.5 23.8C8.9 24.4 8.9 25.3 10.2 25.7L16.4 27.6L30.7 18.6C31.4 18.2 32 18.4 31.5 18.9L19.9 29.4L19.5 34.5C20.1 34.5 20.4 34.2 20.7 33.9L23.6 31.1L29.6 35.5C30.7 36.1 31.5 35.8 31.8 34.5L35.7 15.9C36.1 14.3 35.1 13.5 34.5 14.5Z"
      fill="white"
    />
  </svg>
);

/** 官方 LINE 绿色图标 */
export const LineIcon: React.FC<IconProps> = ({ size = 28, style }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
  >
    <rect width="48" height="48" rx="24" fill="#06C755" />
    <path
      d="M37.5 22.8C37.5 16.3 31.5 11 24 11C16.5 11 10.5 16.3 10.5 22.8C10.5 28.5 15.5 33.3 22.3 34.3C23.2 34.5 24.1 35 23.9 35.9C23.7 36.6 23.3 38.3 23.1 39.1C23 39.7 23.5 40 24 39.7C28.2 37.3 35.6 32.8 37.1 28.5C37.4 26.6 37.5 24.7 37.5 22.8Z"
      fill="white"
    />
  </svg>
);

/** 官方 Instagram 炫彩图标 */
export const InstagramIcon: React.FC<IconProps> = ({ size = 28, style }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `ig-grad-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
    >
      <defs>
        <radialGradient id={gradId} cx="15%" cy="100%" r="110%">
          <stop offset="0%" stopColor="#ffd600" />
          <stop offset="30%" stopColor="#ff0100" />
          <stop offset="60%" stopColor="#d800b9" />
          <stop offset="100%" stopColor="#405de6" />
        </radialGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill={`url(#${gradId})`} />
      <rect x="11" y="11" width="26" height="26" rx="7" stroke="white" strokeWidth="2.5" />
      <circle cx="24" cy="24" r="6.5" stroke="white" strokeWidth="2.5" />
      <circle cx="31.5" cy="16.5" r="1.5" fill="white" />
    </svg>
  );
};

/** 经典高光电话机图标 */
export const PhoneCallIcon: React.FC<IconProps> = ({ size = 28, style }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
  >
    <circle cx="24" cy="24" r="22" fill="#10B981" />
    <path
      d="M17.5 15.5L20.2 15C20.8 14.9 21.4 15.2 21.7 15.8L23 18.8C23.2 19.3 23.1 20 22.6 20.4L20.9 21.8C22.1 24.3 24.1 26.3 26.6 27.5L28 25.8C28.4 25.3 29.1 25.2 29.6 25.4L32.6 26.7C33.2 27 33.5 27.6 33.4 28.2L32.9 30.9C32.8 31.8 32 32.5 31.1 32.5C22.2 32.5 15 25.3 15 16.4C15 15.5 15.7 14.7 16.6 14.6L17.5 15.5Z"
      fill="white"
    />
  </svg>
);

/** 微信官方绿色图标 */
export const WeChatIcon: React.FC<IconProps> = ({ size = 28, style }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
  >
    <circle cx="24" cy="24" r="22" fill="#07C160" />
    <path
      d="M21 14C15.5 14 11 17.8 11 22.5C11 25.1 12.4 27.5 14.7 29.1L13.8 32.2L17.2 30.5C18.4 30.8 19.7 31 21 31C26.5 31 31 27.2 31 22.5C31 17.8 26.5 14 21 14ZM18 19.5C18.8 19.5 19.5 20.2 19.5 21C19.5 21.8 18.8 22.5 18 22.5C17.2 22.5 16.5 21.8 16.5 21C16.5 20.2 17.2 19.5 18 19.5ZM24 19.5C24.8 19.5 25.5 20.2 25.5 21C25.5 21.8 24.8 22.5 24 22.5C23.2 22.5 22.5 21.8 22.5 21C22.5 20.2 23.2 19.5 24 19.5Z"
      fill="white"
    />
  </svg>
);

/** 圣经/福音金色打开书本与发光十字架图标 (截图 1:1 同款) */
export const BibleBookIcon: React.FC<IconProps> = ({ size = 64, style }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const goldGradId = `bible-gold-${uid}`;
  const glowId = `bible-glow-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 72 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, overflow: 'visible', ...style }}
    >
      <defs>
        <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff8b8" />
          <stop offset="40%" stopColor="#ffd700" />
          <stop offset="80%" stopColor="#d4a017" />
          <stop offset="100%" stopColor="#8a6308" />
        </linearGradient>
        <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="0" stdDeviation="2.5" floodColor="#ffd700" floodOpacity="0.85" />
        </filter>
      </defs>
      {/* 放射金光光芒 (十字架顶部与两侧辐射金光) */}
      <g stroke={`url(#${goldGradId})`} strokeWidth="1.8" strokeLinecap="round" filter={`url(#${glowId})`}>
        <line x1="36" y1="9" x2="36" y2="3" />
        <line x1="28" y1="11" x2="23" y2="6" />
        <line x1="44" y1="11" x2="49" y2="6" />
        <line x1="21" y1="17" x2="15" y2="14" />
        <line x1="51" y1="17" x2="57" y2="14" />
        <line x1="17" y1="25" x2="11" y2="25" />
        <line x1="55" y1="25" x2="61" y2="25" />
      </g>
      {/* 打开的圣经书页底板 */}
      <path
        d="M 36 30 C 29 24, 15 24, 8 28 L 8 52 C 16 49, 28 49, 36 54 C 44 49, 56 49, 64 52 L 64 28 C 57 24, 43 24, 36 30 Z"
        fill="#3a0404"
        stroke={`url(#${goldGradId})`}
        strokeWidth="2.8"
        strokeLinejoin="round"
        filter={`url(#${glowId})`}
      />
      {/* 书脊中缝与书页纹理 */}
      <path d="M 36 30 L 36 54" stroke={`url(#${goldGradId})`} strokeWidth="2.8" />
      <path d="M 12 36 C 18 34, 28 34, 33 37" stroke={`url(#${goldGradId})`} strokeWidth="1.4" opacity="0.75" />
      <path d="M 12 43 C 18 41, 28 41, 33 44" stroke={`url(#${goldGradId})`} strokeWidth="1.4" opacity="0.75" />
      <path d="M 60 36 C 54 34, 44 34, 39 37" stroke={`url(#${goldGradId})`} strokeWidth="1.4" opacity="0.75" />
      <path d="M 60 43 C 54 41, 44 41, 39 44" stroke={`url(#${goldGradId})`} strokeWidth="1.4" opacity="0.75" />
      {/* 竖立的金色拉丁十字架 */}
      <path
        d="M 33.5 12 H 38.5 V 34 H 33.5 Z M 27.5 18 H 44.5 V 22.5 H 27.5 Z"
        fill={`url(#${goldGradId})`}
        stroke="#ffffff"
        strokeWidth="0.8"
        filter={`url(#${glowId})`}
      />
    </svg>
  );
};

/**
 * 官方 WhatsApp 气泡带尖角 3D 重金属金边大勋章 (截图 1:1 像素级复刻)
 * 具备 WhatsApp 经典的 7 点钟尖嘴气泡轮廓 + 3D 重金属多段渐变金边 + 翡翠绿底色 + 倾斜白色听筒
 */
export const WhatsAppEmbossedBadge: React.FC<{ size?: number }> = ({ size = 84 }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const rimGradId = `wa-badge-rim-${uid}`;
  const greenGradId = `wa-badge-green-${uid}`;
  const glowGradId = `wa-badge-glow-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 84 84"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{
        filter: 'drop-shadow(0 10px 18px rgba(0, 0, 0, 0.85)) drop-shadow(0 2px 4px rgba(0,0,0,0.6))',
        display: 'inline-block',
        overflow: 'visible',
      }}
    >
      <defs>
        {/* 3D 浮雕重金属拉丝金边渐变 */}
        <linearGradient id={rimGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="20%" stopColor="#fff3a8" />
          <stop offset="40%" stopColor="#ffd700" />
          <stop offset="65%" stopColor="#b8860b" />
          <stop offset="85%" stopColor="#ffd700" />
          <stop offset="100%" stopColor="#543d02" />
        </linearGradient>
        {/* 翡翠绿渐变气泡底板 */}
        <linearGradient id={greenGradId} x1="20%" y1="10%" x2="80%" y2="90%">
          <stop offset="0%" stopColor="#3bf77e" />
          <stop offset="35%" stopColor="#25d366" />
          <stop offset="85%" stopColor="#128c7e" />
          <stop offset="100%" stopColor="#075e54" />
        </linearGradient>
        {/* 内部圆形月牙高光 */}
        <radialGradient id={glowGradId} cx="42" cy="30" r="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.4" />
          <stop offset="60%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* 1. 外部 3D 粗金边 WhatsApp 对话气泡 (带 7 点钟尖角) */}
      <path
        d="
          M 42 8
          C 23.2 8, 8 23.2, 8 42
          C 8 48.2, 9.7 54.1, 12.6 59.2
          L 8.5 75.5
          L 25.5 71.1
          C 30.4 73.8, 36.1 75.4, 42 75.4
          C 60.8 75.4, 76 60.2, 76 42
          C 76 23.2, 60.8 8, 42 8
          Z
        "
        fill={`url(#${greenGradId})`}
        stroke={`url(#${rimGradId})`}
        strokeWidth="5.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />

      {/* 2. 内部白色高光晕染 */}
      <ellipse cx="42" cy="26" rx="24" ry="12" fill={`url(#${glowGradId})`} />

      {/* 3. 经典纯白电话听筒 (旋转倾斜微偏 45 度) */}
      <path
        d="
          M 48.6 44.5
          C 48.0 43.6, 46.5 42.8, 44.2 41.7
          C 42.0 40.6, 40.7 40.5, 39.8 41.8
          C 38.9 43.1, 36.6 46.1, 35.8 46.9
          C 35.1 47.7, 34.3 47.8, 33.0 47.1
          C 31.8 46.5, 27.9 45.2, 23.2 41.0
          C 19.6 37.8, 17.2 33.8, 16.5 32.5
          C 15.7 31.3, 16.4 30.6, 17.0 29.9
          C 17.5 29.3, 18.2 28.4, 18.9 27.6
          C 19.5 26.8, 19.8 26.1, 20.3 25.1
          C 20.7 24.0, 20.5 23.1, 20.1 22.4
          C 19.7 21.6, 16.2 13.0, 14.8 9.5
          C 13.4 6.1, 11.9 6.6, 10.9 6.5
          C 9.9 6.5, 8.8 6.5, 7.8 6.5
          C 6.7 6.5, 5.0 6.9, 3.6 8.4
          C 2.2 10.0, -1.8 13.9, -1.8 22.1
          C -1.8 30.2, 4.1 38.0, 5.0 39.1
          C 5.8 40.2, 16.8 57.0, 33.5 64.2
          C 47.4 70.2, 50.2 68.1, 53.2 67.8
          C 56.2 67.5, 62.9 63.8, 64.3 59.9
          C 65.7 56.0, 65.7 52.7, 65.3 52.0
          C 64.8 51.2, 63.5 50.8, 61.3 49.7
          L 48.6 44.5
          Z
        "
        fill="#ffffff"
        transform="scale(0.48) translate(40, 34)"
        style={{ filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.4))' }}
      />
    </svg>
  );
};

/** 尊贵金色皇冠图标 (黑金 VIP 款) */
export const CrownIcon: React.FC<IconProps> = ({ size = 24, style }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `crown-grad-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
    >
      <path
        d="M8 36H40L38 18L29 26L24 12L19 26L10 18L8 36Z"
        fill={`url(#${gradId})`}
        stroke="#FFD700"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <defs>
        <linearGradient id={gradId} x1="8" y1="12" x2="40" y2="36" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFE082" />
          <stop offset="0.5" stopColor="#FFD54F" />
          <stop offset="1" stopColor="#FFA000" />
        </linearGradient>
      </defs>
    </svg>
  );
};

/** 链接锚点图标 */
export const LinkBadgeIcon: React.FC<IconProps> = ({ size = 16, style }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="#540000"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
  >
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
);

/**
 * TikTok / Instagram Live 直播同款高光 3D 浮空爱心气泡徽标 (截图 1:1 同款)
 * 采用果冻红渐变底盘 + 纯白爱心 + 水滴高光弧光
 */
export const TikTokHeartBubbleIcon: React.FC<{ size?: number }> = ({ size = 32 }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `heart-bubble-grad-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 44 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{
        filter: 'drop-shadow(0 4px 10px rgba(255, 46, 147, 0.45)) drop-shadow(0 2px 4px rgba(0,0,0,0.3))',
        display: 'inline-block',
        overflow: 'visible',
      }}
    >
      <defs>
        <linearGradient id={gradId} x1="10%" y1="0%" x2="90%" y2="100%">
          <stop offset="0%" stopColor="#ff4b72" />
          <stop offset="45%" stopColor="#ff1744" />
          <stop offset="100%" stopColor="#d50032" />
        </linearGradient>
      </defs>
      {/* 糖果红立体外圆 */}
      <circle cx="22" cy="22" r="20" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="2.5" />
      {/* 顶部白色月牙高光 */}
      <ellipse cx="22" cy="7" rx="8" ry="2.5" fill="#ffffff" opacity="0.45" />
      {/* 中心配套高亮纯白爱心 */}
      <path
        d="M22 30.5 L20.3 28.9 C13.5 22.8 9 18.7 9 13.6 C9 9.5 12.2 6.3 16.3 6.3 C18.6 6.3 20.8 7.4 22 9.1 C23.2 7.4 25.4 6.3 27.7 6.3 C31.8 6.3 35 9.5 35 13.6 C35 18.7 30.5 22.8 23.7 28.9 L22 30.5 Z"
        fill="#ffffff"
        transform="scale(0.85) translate(4, 5)"
      />
    </svg>
  );
};

/** 升空爱心粒子图标 (向下兼容) */
export const FloatingHeartIcon: React.FC<{ size?: number; color?: string }> = ({ size = 26 }) => (
  <TikTokHeartBubbleIcon size={size} />
);

/** 官方立体金边 WhatsApp 大勋章组件 (带 3D 倒角金币外圈) */
export const WhatsAppMedallion: React.FC<{ size?: number }> = ({ size = 70 }) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: '50%',
      background: 'linear-gradient(135deg, #fff3a8 0%, #ffd700 35%, #b8860b 70%, #fff8c4 100%)',
      padding: 3.5,
      boxShadow:
        '0 8px 20px rgba(0, 0, 0, 0.65), inset 0 2px 4px rgba(255,255,255,0.8), inset 0 -2px 4px rgba(0,0,0,0.5)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      boxSizing: 'border-box',
    }}
  >
    <div
      style={{
        width: '100%',
        height: '100%',
        borderRadius: '50%',
        background: 'linear-gradient(145deg, #25D366 0%, #128C7E 100%)',
        border: '1.5px solid rgba(255, 255, 255, 0.4)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: 'inset 0 2px 6px rgba(255,255,255,0.4), inset 0 -3px 6px rgba(0,0,0,0.3)',
      }}
    >
      <WhatsAppIcon size={Math.round(size * 0.62)} />
    </div>
  </div>
);

/** 根据平台名称快速获取对应图标组件 */
export function getPlatformIcon(platform: ContactPlatform = 'whatsapp', size = 28) {
  switch (platform) {
    case 'whatsapp':
      return <WhatsAppIcon size={size} />;
    case 'telegram':
      return <TelegramIcon size={size} />;
    case 'line':
      return <LineIcon size={size} />;
    case 'instagram':
      return <InstagramIcon size={size} />;
    case 'phone':
      return <PhoneCallIcon size={size} />;
    case 'wechat':
      return <WeChatIcon size={size} />;
    default:
      return <WhatsAppIcon size={size} />;
  }
}
