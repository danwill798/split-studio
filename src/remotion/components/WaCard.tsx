import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { WaCardLayer } from '../../shared/types';
import {
  isLightColor,
  resolveWaContent,
  splitSandwichText,
  WA_DEFAULT_SHADOW,
  WA_FONT_FAMILY,
  WA_PILL_THEMES,
} from '../../shared/wa-card';
import { compileRichTextToHtml, stripRichTextTags } from './TextCard';

/**
 * WA 邀约卡渲染器（独立图层类型 waCard）。预览与导出 PNG 共用，保证所见即所得。
 *
 * 视觉规范（现代清爽扁平风）：
 * - 去除厚重 3D 塑料反光条、霓虹外发光与黑边描字，采用高对比现代色块 + 细腻微边框 + 柔和阴影
 * - 支持 iconStyle='none' 纯净号码模式与空文案纯号码徽章模式
 */
export interface WaCardProps {
  layer: WaCardLayer;
  text?: string;
  style?: React.CSSProperties;
  /** 内容实际尺寸回调（未旋转的布局尺寸，单位 px） */
  onMeasure?: (w: number, h: number) => void;
}

/** 自适应模式下内容的最大宽度（画面标准 1080 宽度） */
export const WA_MAX_AUTO_W = 1080;

const WA_OUTER_PATH =
  'M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157z';
const WA_INNER_PATH =
  'M223.9 438.7c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6z';
const WA_PHONE_PATH =
  'M325.1 300.5c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z';

const ICON_SHADOW = 'drop-shadow(0 2px 4px rgba(15, 23, 42, 0.22))';

export const WhatsAppInlineIcon: React.FC<{
  iconStyle?: string;
  customIconSrc?: string;
  size: number;
}> = ({ iconStyle = 'whatsapp-classic', customIconSrc, size }) => {
  if (iconStyle === 'none') return null;

  if (iconStyle === 'custom' && customIconSrc) {
    const isLocalHttp = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(customIconSrc);
    const isBlockedRemote = /^https?:\/\//i.test(customIconSrc) && !isLocalHttp;
    if (isBlockedRemote) return null;
    const imgUrl =
      isLocalHttp ||
      customIconSrc.startsWith('data:image/') ||
      customIconSrc.startsWith('/stickers/') ||
      customIconSrc.startsWith('/api/stickers/')
        ? customIconSrc
        : customIconSrc.startsWith('public/stickers/')
        ? customIconSrc.slice('public'.length)
        : `/media?path=${encodeURIComponent(customIconSrc)}`;
    return (
      <img
        src={imgUrl}
        alt="icon"
        style={{
          width: size,
          height: size,
          objectFit: 'contain',
          flexShrink: 0,
          filter: ICON_SHADOW,
        }}
      />
    );
  }
  if (iconStyle === 'whatsapp-badge') {
    const badgeW = Math.round(size * 2.4);
    const badgeH = Math.round(size * 0.82);
    return (
      <svg viewBox="0 0 680 220" width={badgeW} height={badgeH} style={{ flexShrink: 0, filter: ICON_SHADOW }}>
        <rect x="8" y="8" width="664" height="204" rx="102" fill="#25D366" stroke="#FFFFFF" strokeWidth="10" />
        <g transform="translate(46, 18) scale(0.36)">
          <path d={WA_OUTER_PATH} fill="#FFFFFF" />
          <path d={WA_INNER_PATH} fill="#25D366" />
          <path d={WA_PHONE_PATH} fill="#FFFFFF" />
        </g>
        <text
          x="230"
          y="138"
          fill="#FFFFFF"
          fontFamily="Arial, Helvetica, sans-serif"
          fontWeight="800"
          fontSize="82"
        >
          WhatsApp
        </text>
      </svg>
    );
  }
  if (iconStyle === 'telegram-classic') {
    return (
      <svg viewBox="0 0 512 512" width={size} height={size} style={{ flexShrink: 0, filter: ICON_SHADOW }}>
        <circle cx="256" cy="256" r="236" fill="#FFFFFF" />
        <circle cx="256" cy="256" r="208" fill="#2AABEE" />
        <path
          d="M133 251.5l202-78c9.3-3.4 17.5 2.2 14.5 16.3l-34.4 162.1c-2.5 11.5-9.4 14.3-19 8.9l-52.6-38.8-25.4 24.4c-2.8 2.8-5.2 5.2-10.6 5.2l3.8-53.5 97.4-88c4.2-3.8-.9-5.9-6.5-2.2l-120.4 75.8-51.9-16.2c-11.3-3.5-11.5-11.3 2.4-16.7z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }
  if (iconStyle === 'phone-call') {
    return (
      <svg viewBox="0 0 512 512" width={size} height={size} style={{ flexShrink: 0, filter: ICON_SHADOW }}>
        <circle cx="256" cy="256" r="236" fill="#FFFFFF" />
        <circle cx="256" cy="256" r="208" fill="#10B981" />
        <g transform="translate(32, 0)">
          <path d={WA_PHONE_PATH} fill="#FFFFFF" />
        </g>
      </svg>
    );
  }
  if (iconStyle === 'whatsapp-clean') {
    return (
      <svg viewBox="-16 16 480 480" width={size} height={size} style={{ flexShrink: 0, filter: ICON_SHADOW }}>
        <path d={WA_OUTER_PATH} fill="#25D366" />
        <path d={WA_PHONE_PATH} fill="#FFFFFF" />
      </svg>
    );
  }
  if (iconStyle === 'whatsapp-square') {
    return (
      <svg viewBox="0 0 512 512" width={size} height={size} style={{ flexShrink: 0, filter: ICON_SHADOW }}>
        <rect x="20" y="20" width="472" height="472" rx="110" fill="#25D366" />
        <g transform="translate(56, 40) scale(0.84)">
          <path d={WA_OUTER_PATH} fill="#FFFFFF" />
          <path d={WA_INNER_PATH} fill="#25D366" />
          <path d={WA_PHONE_PATH} fill="#FFFFFF" />
        </g>
      </svg>
    );
  }
  // Default: whatsapp-classic (3D glossy green speech bubble + thick crisp white ring + white handset)
  return (
    <svg viewBox="-16 16 480 480" width={size} height={size} style={{ flexShrink: 0, filter: 'drop-shadow(0 4px 8px rgba(2, 12, 36, 0.42))' }}>
      <defs>
        <linearGradient id="waClassicGreenGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#3BF07C" />
          <stop offset="52%" stopColor="#25D366" />
          <stop offset="100%" stopColor="#129646" />
        </linearGradient>
        <linearGradient id="waClassicGlossGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="rgba(255,255,255,0.46)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0)" />
        </linearGradient>
      </defs>
      <path d={WA_OUTER_PATH} fill="#FFFFFF" />
      <path d={WA_INNER_PATH} fill="url(#waClassicGreenGrad)" />
      <ellipse cx="224" cy="148" rx="126" ry="64" fill="url(#waClassicGlossGrad)" />
      <path d={WA_PHONE_PATH} fill="#FFFFFF" />
    </svg>
  );
};

/* ───────────────────────────── 双层胶囊立体高光 + 发光底座主题 ───────────────────────────── */
interface PillTheme {
  topBg: string;
  topRim: string;
  topShadow: string;
  botBg: string;
  botBorder: string;
  botShadow: string;
  chevronColor: string;
  isLight: boolean;
}

const PILL_THEMES: Record<string, PillTheme> = {
  'royal-blue': {
    topBg: 'linear-gradient(135deg, #2563EB 0%, #0EA5E9 56%, #06B6D4 100%)',
    topRim: '#E0F2FE',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(14, 165, 233, 0.44), 0 4px 12px rgba(37, 99, 235, 0.34), inset 0 1.5px 2px rgba(255, 255, 255, 0.58), inset 0 -2px 5px rgba(29, 78, 216, 0.26)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #F0F9FF 72%, #E0F2FE 100%)',
    botBorder: '#0EA5E9',
    botShadow:
      '0 12px 30px rgba(14, 165, 233, 0.24), 0 0 16px rgba(6, 182, 212, 0.28), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#BAE6FD',
    isLight: false,
  },
  'electric-cobalt': {
    topBg: 'linear-gradient(135deg, #2563EB 0%, #1D4ED8 52%, #3B82F6 100%)',
    topRim: '#DBEAFE',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(37, 99, 235, 0.44), 0 4px 12px rgba(29, 78, 216, 0.34), inset 0 1.5px 2px rgba(255, 255, 255, 0.58), inset 0 -2px 5px rgba(30, 58, 138, 0.28)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #F8FAFF 74%, #EFF6FF 100%)',
    botBorder: '#2563EB',
    botShadow:
      '0 14px 32px rgba(29, 78, 216, 0.24), 0 0 16px rgba(59, 130, 246, 0.28), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#BFDBFE',
    isLight: false,
  },
  'sunset-flame': {
    topBg: 'linear-gradient(135deg, #FF8A00 0%, #EA580C 52%, #F59E0B 100%)',
    topRim: '#FEF3C7',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(234, 88, 12, 0.44), 0 4px 12px rgba(249, 115, 22, 0.34), inset 0 1.5px 2px rgba(255, 255, 255, 0.55), inset 0 -2px 5px rgba(154, 52, 18, 0.28)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #FFFBF5 70%, #FFEDD5 100%)',
    botBorder: '#F97316',
    botShadow:
      '0 12px 30px rgba(234, 88, 12, 0.24), 0 0 16px rgba(251, 146, 60, 0.28), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#FEF3C7',
    isLight: false,
  },
  'amber-gold': {
    topBg: 'linear-gradient(180deg, #F59E0B 0%, #D97706 46%, #B5651D 100%)',
    topRim: '#FEF3C7',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(181, 101, 29, 0.44), 0 4px 12px rgba(217, 119, 6, 0.34), inset 0 1.5px 2px rgba(255, 255, 255, 0.55), inset 0 -2px 5px rgba(124, 45, 18, 0.28)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #FFFDF7 72%, #FEF3C7 100%)',
    botBorder: '#D97706',
    botShadow:
      '0 12px 28px rgba(181, 101, 29, 0.24), 0 0 14px rgba(245, 158, 11, 0.26), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#FEF3C7',
    isLight: false,
  },
  'vivid-coral': {
    topBg: 'linear-gradient(135deg, #FF6B4A 0%, #EA4C2B 52%, #C94A29 100%)',
    topRim: '#FFEDD5',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(234, 76, 43, 0.44), 0 4px 12px rgba(201, 74, 41, 0.34), inset 0 1.5px 2px rgba(255, 255, 255, 0.52), inset 0 -2px 5px rgba(154, 52, 18, 0.26)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #FFF7F5 72%, #FFE4DE 100%)',
    botBorder: '#EA4C2B',
    botShadow:
      '0 12px 28px rgba(201, 74, 41, 0.24), 0 0 14px rgba(255, 107, 74, 0.26), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#FFEDD5',
    isLight: false,
  },
  'crimson-red': {
    topBg: 'linear-gradient(135deg, #FF4D4D 0%, #F43F5E 52%, #E11D48 100%)',
    topRim: '#FFE4E6',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(244, 63, 94, 0.44), 0 4px 12px rgba(225, 29, 72, 0.32), inset 0 1.5px 2px rgba(255, 255, 255, 0.55), inset 0 -2px 5px rgba(159, 18, 57, 0.26)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #FFF5F6 72%, #FFE4E6 100%)',
    botBorder: '#F43F5E',
    botShadow:
      '0 12px 30px rgba(225, 29, 72, 0.24), 0 0 16px rgba(244, 63, 94, 0.28), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#FFE4E6',
    isLight: false,
  },
  'emerald-green': {
    topBg: 'linear-gradient(135deg, #059669 0%, #10B981 52%, #2DD4BF 100%)',
    topRim: '#D1FAE5',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(16, 185, 129, 0.44), 0 4px 12px rgba(5, 150, 105, 0.32), inset 0 1.5px 2px rgba(255, 255, 255, 0.55), inset 0 -2px 5px rgba(4, 120, 87, 0.25)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #ECFDF5 72%, #D1FAE5 100%)',
    botBorder: '#10B981',
    botShadow:
      '0 12px 30px rgba(16, 185, 129, 0.22), 0 0 16px rgba(20, 184, 166, 0.28), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#A7F3D0',
    isLight: false,
  },
  'fresh-whatsapp': {
    topBg: 'linear-gradient(135deg, #22C55E 0%, #10B981 52%, #06B6D4 100%)',
    topRim: '#ECFEFF',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(16, 185, 129, 0.42), 0 4px 12px rgba(6, 182, 212, 0.30), inset 0 1.5px 2px rgba(255, 255, 255, 0.58), inset 0 -2px 5px rgba(5, 150, 105, 0.24)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 76%, #ECFDF5 100%)',
    botBorder: '#10B981',
    botShadow:
      '0 14px 32px rgba(15, 23, 42, 0.26), 0 0 16px rgba(16, 185, 129, 0.24), inset 0 2px 5px rgba(255, 255, 255, 0.98)',
    chevronColor: '#D1FAE5',
    isLight: false,
  },
  'amethyst-purple': {
    topBg: 'linear-gradient(135deg, #7C3AED 0%, #A855F7 50%, #EC4899 100%)',
    topRim: '#F5D0FE',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(168, 85, 247, 0.45), 0 4px 12px rgba(236, 72, 153, 0.32), inset 0 1.5px 2px rgba(255, 255, 255, 0.55), inset 0 -2px 5px rgba(107, 33, 168, 0.28)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #FDF4FF 72%, #F3E8FF 100%)',
    botBorder: '#A855F7',
    botShadow:
      '0 12px 30px rgba(147, 51, 234, 0.24), 0 0 16px rgba(236, 72, 153, 0.26), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#F5D0FE',
    isLight: false,
  },
  'hot-pink': {
    topBg: 'linear-gradient(135deg, #F43F5E 0%, #EC4899 52%, #FB923C 100%)',
    topRim: '#FFE4E6',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(244, 63, 94, 0.44), 0 4px 12px rgba(236, 72, 153, 0.32), inset 0 1.5px 2px rgba(255, 255, 255, 0.55), inset 0 -2px 5px rgba(157, 23, 77, 0.24)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #FFF5F7 72%, #FFE4E6 100%)',
    botBorder: '#EC4899',
    botShadow:
      '0 12px 30px rgba(236, 72, 153, 0.24), 0 0 16px rgba(251, 146, 60, 0.24), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#FBCFE8',
    isLight: false,
  },
  'vivid-yellow-dark': {
    topBg: 'linear-gradient(180deg, #FEF08A 0%, #FACC15 55%, #EAB308 100%)',
    topRim: '#FFFFFF',
    topShadow:
      '0 0 0 2.5px rgba(9, 9, 11, 0.95), 0 12px 26px rgba(250, 204, 21, 0.42), 0 4px 12px rgba(234, 179, 8, 0.32), inset 0 1.5px 2px rgba(255, 255, 255, 0.78), inset 0 -2px 4px rgba(161, 98, 7, 0.24)',
    botBg: 'linear-gradient(180deg, #18181B 0%, #09090B 100%)',
    botBorder: '#FACC15',
    botShadow:
      '0 14px 32px rgba(0, 0, 0, 0.54), 0 0 16px rgba(250, 204, 21, 0.32), inset 0 1px 0 rgba(254, 240, 138, 0.22)',
    chevronColor: '#09090B',
    isLight: true,
  },
  'champagne-gold': {
    topBg: 'linear-gradient(135deg, #FCD34D 0%, #F59E0B 55%, #D97706 100%)',
    topRim: '#FFFBEB',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 10px 24px rgba(217, 119, 6, 0.38), 0 4px 12px rgba(245, 158, 11, 0.30), inset 0 1.5px 2px rgba(255, 255, 255, 0.68), inset 0 -2px 5px rgba(146, 64, 14, 0.24)',
    botBg: 'linear-gradient(180deg, #FFFDF7 0%, #FEF9E7 72%, #FEF3C7 100%)',
    botBorder: '#D97706',
    botShadow:
      '0 12px 30px rgba(120, 53, 15, 0.22), 0 0 14px rgba(245, 158, 11, 0.26), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#FFFBEB',
    isLight: false,
  },
  'obsidian-gold': {
    topBg: 'linear-gradient(135deg, #1E293B 0%, #0F172A 55%, #020617 100%)',
    topRim: '#FDE047',
    topShadow:
      '0 0 0 2.5px rgba(250, 204, 21, 0.92), 0 12px 26px rgba(2, 6, 23, 0.56), 0 4px 14px rgba(245, 158, 11, 0.36), inset 0 1.5px 2px rgba(254, 240, 138, 0.48), inset 0 -3px 6px rgba(0, 0, 0, 0.55)',
    botBg: 'linear-gradient(180deg, #111827 0%, #030712 100%)',
    botBorder: '#F59E0B',
    botShadow:
      '0 14px 34px rgba(2, 6, 23, 0.58), 0 0 18px rgba(245, 158, 11, 0.36), inset 0 1px 0 rgba(254, 240, 138, 0.24)',
    chevronColor: '#FDE047',
    isLight: false,
  },
  'burgundy-gold': {
    topBg: 'linear-gradient(135deg, #BE123C 0%, #9F1239 52%, #7F1D1D 100%)',
    topRim: '#FDE68A',
    topShadow:
      '0 0 0 2.5px rgba(253, 230, 138, 0.88), 0 12px 26px rgba(76, 5, 25, 0.52), 0 4px 12px rgba(245, 158, 11, 0.28), inset 0 1.5px 2px rgba(254, 243, 199, 0.45), inset 0 -3px 6px rgba(59, 7, 20, 0.45)',
    botBg: 'linear-gradient(180deg, #5B0D22 0%, #3B0714 100%)',
    botBorder: '#F59E0B',
    botShadow:
      '0 14px 32px rgba(59, 7, 20, 0.54), 0 0 16px rgba(245, 158, 11, 0.28), inset 0 1px 0 rgba(253, 230, 138, 0.22)',
    chevronColor: '#FDE047',
    isLight: false,
  },
  'cyan-teal': {
    topBg: 'linear-gradient(135deg, #0284C7 0%, #06B6D4 52%, #22D3EE 100%)',
    topRim: '#CFFAFE',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 12px 26px rgba(6, 182, 212, 0.42), 0 4px 12px rgba(2, 132, 199, 0.32), inset 0 1.5px 2px rgba(255, 255, 255, 0.58), inset 0 -2px 5px rgba(14, 116, 144, 0.26)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #ECFEFF 72%, #CFFAFE 100%)',
    botBorder: '#06B6D4',
    botShadow:
      '0 12px 30px rgba(8, 145, 178, 0.24), 0 0 16px rgba(34, 211, 238, 0.28), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#CFFAFE',
    isLight: false,
  },
  'minimal-white': {
    topBg: 'linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 58%, #E2E8F0 100%)',
    topRim: '#CBD5E1',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 8px 18px rgba(15, 23, 42, 0.16), inset 0 2px 3px rgba(255, 255, 255, 1), inset 0 -2px 4px rgba(148, 163, 184, 0.18)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%)',
    botBorder: '#CBD5E1',
    botShadow:
      '0 14px 32px rgba(15, 23, 42, 0.24), 0 0 0 1px rgba(255, 255, 255, 0.92), inset 0 2px 6px rgba(255, 255, 255, 1)',
    chevronColor: '#334155',
    isLight: true,
  },
  'white-royal': {
    topBg: 'linear-gradient(180deg, #FFFFFF 0%, #EFF6FF 58%, #DBEAFE 100%)',
    topRim: '#60A5FA',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 8px 18px rgba(30, 58, 138, 0.18), inset 0 2px 3px rgba(255, 255, 255, 1), inset 0 -2px 4px rgba(59, 130, 246, 0.14)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #F0F7FF 100%)',
    botBorder: '#3B82F6',
    botShadow:
      '0 14px 32px rgba(30, 58, 138, 0.24), 0 0 14px rgba(59, 130, 246, 0.28), inset 0 2px 6px rgba(255, 255, 255, 1)',
    chevronColor: '#1D4ED8',
    isLight: true,
  },
  'white-emerald': {
    topBg: 'linear-gradient(180deg, #FFFFFF 0%, #ECFDF5 58%, #D1FAE5 100%)',
    topRim: '#34D399',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 8px 18px rgba(6, 78, 59, 0.16), inset 0 2px 3px rgba(255, 255, 255, 1), inset 0 -2px 4px rgba(16, 185, 129, 0.14)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #F2FDF9 100%)',
    botBorder: '#10B981',
    botShadow:
      '0 14px 32px rgba(6, 78, 59, 0.22), 0 0 14px rgba(16, 185, 129, 0.26), inset 0 2px 6px rgba(255, 255, 255, 1)',
    chevronColor: '#047857',
    isLight: true,
  },
  'white-gold': {
    topBg: 'linear-gradient(180deg, #FFFFFF 0%, #FFFBEB 55%, #FEF3C7 100%)',
    topRim: '#F59E0B',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.96), 0 8px 18px rgba(120, 53, 15, 0.16), inset 0 2px 3px rgba(255, 255, 255, 1), inset 0 -2px 4px rgba(245, 158, 11, 0.16)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #FFFDF7 100%)',
    botBorder: '#F59E0B',
    botShadow:
      '0 14px 32px rgba(120, 53, 15, 0.22), 0 0 14px rgba(245, 158, 11, 0.26), inset 0 2px 6px rgba(255, 255, 255, 1)',
    chevronColor: '#B45309',
    isLight: true,
  },
  'slate-dark': {
    topBg: 'linear-gradient(180deg, #334155 0%, #1E293B 54%, #090D16 100%)',
    topRim: '#94A3B8',
    topShadow:
      '0 0 0 2.5px rgba(255, 255, 255, 0.92), 0 10px 22px rgba(2, 6, 23, 0.45), inset 0 1.5px 2px rgba(255, 255, 255, 0.38), inset 0 -3px 6px rgba(0, 0, 0, 0.5)',
    botBg: 'linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 72%, #E2E8F0 100%)',
    botBorder: '#1E293B',
    botShadow:
      '0 12px 30px rgba(2, 6, 23, 0.34), 0 0 12px rgba(15, 23, 42, 0.22), inset 0 2px 5px rgba(255, 255, 255, 0.96)',
    chevronColor: '#38BDF8',
    isLight: false,
  },
};

function resolvePillTheme(themeId?: string, customHex?: string): PillTheme {
  const hex = customHex?.trim();
  if (hex && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) {
    const clean = hex.slice(1);
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    const light = isLightColor(`#${full}`);
    const adj = (f: number) =>
      '#' +
      [r, g, b]
        .map((v) => Math.min(255, Math.max(0, Math.round(v * f))).toString(16).padStart(2, '0'))
        .join('');
    return {
      topBg: light
        ? `linear-gradient(180deg, #FFFFFF 0%, #${full} 100%)`
        : `linear-gradient(180deg, ${adj(1.25)} 0%, #${full} 54%, ${adj(0.66)} 100%)`,
      topRim: light ? 'rgba(15, 23, 42, 0.22)' : `rgba(${Math.min(255, r + 90)}, ${Math.min(255, g + 90)}, ${Math.min(255, b + 90)}, 0.85)`,
      topShadow: `0 0 0 2.5px rgba(255, 255, 255, 0.92), 0 10px 22px rgba(2, 6, 23, ${light ? 0.18 : 0.38}), 0 4px 12px rgba(${r}, ${g}, ${b}, 0.28), inset 0 1.5px 2px rgba(255, 255, 255, 0.65), inset 0 -3px 6px rgba(0, 0, 0, ${light ? 0.08 : 0.38})`,
      botBg: `linear-gradient(180deg, #FFFFFF 0%, rgba(${Math.min(255, r + 225)}, ${Math.min(255, g + 225)}, ${Math.min(255, b + 225)}, 1) 100%)`,
      botBorder: `#${full}`,
      botShadow: `0 12px 30px rgba(15, 23, 42, 0.28), 0 0 14px rgba(${r}, ${g}, ${b}, 0.28), inset 0 2px 5px rgba(255, 255, 255, 0.96)`,
      chevronColor: light ? '#0F172A' : '#E2E8F0',
      isLight: light,
    };
  }
  return PILL_THEMES[themeId || 'royal-blue'] || PILL_THEMES['royal-blue'];
}

/* ───────────────────────────── 测量与拟合 ───────────────────────────── */
let measureCtx: CanvasRenderingContext2D | null | undefined;
function textWidth(lines: string[], weight: number, size: number, family: string, letterSpacing = 0): number {
  if (typeof document === 'undefined') return 0;
  if (measureCtx === undefined) {
    try {
      measureCtx = document.createElement('canvas').getContext('2d');
    } catch {
      measureCtx = null;
    }
  }
  if (!measureCtx) return 0;
  const fam = family.includes(',') ? family : `"${family}", sans-serif`;
  measureCtx.font = `${weight} ${size}px ${fam}`;
  return lines.reduce((m, line) => {
    const plain = stripRichTextTags(line);
    return Math.max(m, measureCtx!.measureText(plain).width + Math.max(0, plain.length - 1) * letterSpacing);
  }, 0);
}

function useFontsReadyTick(family: string): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready.then(() => alive && setTick((t) => t + 1)).catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [family]);
  return tick;
}

interface PhoneRowGeom {
  phoneSize: number;
  iconSize: number;
  gap: number;
}

function phoneRowGeom(layer: WaCardLayer, phoneSize: number, phoneCount: number): PhoneRowGeom {
  if (layer.iconStyle === 'none') {
    return { phoneSize, iconSize: 0, gap: 0 };
  }
  const ratio = phoneSize / Math.max(1, layer.phoneSize);
  const isPill = layer.variant === 'dual-pill';
  const defaultMult = isPill
    ? phoneCount >= 2
      ? 1.88
      : 1.42
    : phoneCount >= 2
    ? 1.55
    : 1.28;
  const iconSize =
    layer.iconSize > 0
      ? Math.round(layer.iconSize * ratio)
      : Math.round(phoneSize * defaultMult);
  const gap = Math.max(4, Math.round(layer.iconGap * ratio));
  return { phoneSize, iconSize, gap };
}

/** 号码行（不含外层内边距）的宽度 */
function phoneRowWidth(layer: WaCardLayer, phones: string[], g: PhoneRowGeom): number {
  const family = layer.fontFamily || WA_FONT_FAMILY;
  const isHorizontal = layer.phoneLayout === 'horizontal' || layer.variant === 'sandwich';
  let pw = 0;
  if (isHorizontal && phones.length > 1) {
    const inlineGap = layer.phoneInlineGap ?? 28;
    const totalPhoneTextW = phones.reduce(
      (acc, p) => acc + textWidth([p], layer.phoneWeight, g.phoneSize, family, layer.phoneLetterSpacing),
      0
    );
    pw = totalPhoneTextW + (phones.length - 1) * inlineGap;
  } else {
    pw = textWidth(phones, layer.phoneWeight, g.phoneSize, family, layer.phoneLetterSpacing);
  }
  const hasIcon = layer.iconStyle !== 'none';
  const iconW = !hasIcon ? 0 : layer.iconStyle === 'whatsapp-badge' ? Math.round(g.iconSize * 2.4) : g.iconSize;
  const divW = !hasIcon ? 0 : layer.showDivider ? g.gap * 2 + 2 : g.gap;
  const chevW = layer.showChevrons ? Math.round(g.phoneSize * 0.68) + Math.max(6, Math.round(g.gap * 0.7)) : 0;
  return iconW + divW + pw + chevW;
}

/* ───────────────────────────── 子组件 ───────────────────────────── */
const Chevrons: React.FC<{ size: number; color: string; marginLeft: number }> = ({
  size,
  color,
  marginLeft,
}) => (
  <div
    style={{
      position: 'relative',
      zIndex: 1,
      marginLeft,
      display: 'flex',
      alignItems: 'center',
      flexShrink: 0,
    }}
  >
    <svg viewBox="0 0 44 36" width={Math.round(size * 0.68)} height={Math.round(size * 0.54)}>
      <path
        d="M4 6 L17 18 L4 30 M22 6 L35 18 L22 30"
        fill="none"
        stroke={color}
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);

/* ───────────────────────────── 主组件 ───────────────────────────── */
export const WaCard: React.FC<WaCardProps> = ({ layer, text, style, onMeasure }) => {
  const fontsTick = useFontsReadyTick(layer.fontFamily);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef(onMeasure);
  measureRef.current = onMeasure;

  const { phones, body } = useMemo(() => resolveWaContent(layer, text), [layer, text]);
  const hasBody = body.trim().length > 0;
  const hasIcon = layer.iconStyle !== 'none';
  const isFullWidth = layer.sizing === 'fullWidth';
  const isFixed = layer.sizing === 'fixed';
  const isPill = layer.variant === 'dual-pill';
  const isSandwich = layer.variant === 'sandwich';
  const isHorizontalPhones = layer.phoneLayout === 'horizontal' || isSandwich;
  const family = layer.fontFamily || WA_FONT_FAMILY;
  const availW = isFullWidth
    ? Math.max(300, Math.round(layer.w || 1080))
    : isFixed
    ? Math.max(160, Math.round(layer.w))
    : WA_MAX_AUTO_W;
  const minFont = Math.max(8, layer.minFontSize || 16);

  // ---- 拟合：号码行与文案分别计算，超出可用宽度时缩小字号 ----
  const fit = useMemo(() => {
    // 胶囊模式按精致比例微调视觉字号（同时保持 layer.phoneSize=50 对应 100% 缩放）
    const pillPhoneBoost = isPill ? 1.08 : 1;
    const pillTextBoost = isPill ? 1.04 : 1;
    const baseP = Math.max(8, Math.round(layer.phoneSize * pillPhoneBoost));
    const baseT = Math.max(8, Math.round(layer.textSize * pillTextBoost));
    const maxW = !isFixed && !isFullWidth ? Math.min(availW, WA_MAX_AUTO_W - 40) : availW;
    const pillU = (size: number) => size / 50;
    const rowPad = (size: number) =>
      isPill
        ? Math.round((hasIcon ? 18 : 26) * pillU(size)) +
          Math.round(28 * pillU(size)) +
          (hasBody ? 2 * Math.round(32 * pillU(size)) : 0) +
          8
        : 2 * layer.padX + 2 * layer.cardBorderWidth;
    let p = baseP;
    for (; p > minFont; p -= 1) {
      const g = phoneRowGeom(layer, p, phones.length);
      if (phoneRowWidth(layer, phones, g) + rowPad(p) <= maxW) break;
    }
    let t = baseT;
    if (hasBody) {
      const paragraphs = stripRichTextTags(body).split(/\r?\n/).filter(Boolean);
      const bodyPad = isPill
        ? 2 * Math.round(24 * pillU(p)) + 2 * Math.max(2, layer.cardBorderWidth)
        : 2 * layer.padX + 2 * layer.cardBorderWidth;
      for (; t > minFont; t -= 1) {
        if (textWidth(paragraphs, layer.textWeight, t, family, 0) + bodyPad <= maxW) break;
      }
    }
    return { phoneSize: Math.max(Math.min(minFont, baseP), p), textSize: Math.max(Math.min(minFont, baseT), t) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer, phones, body, hasBody, hasIcon, availW, minFont, isPill, isFixed, isFullWidth, family, fontsTick]);

  // ---- 尺寸回写（预览端）：每次渲染上报一次 + 尺寸变化时上报（字体加载完成等异步变化）----
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (el && measureRef.current) measureRef.current(el.offsetWidth, el.offsetHeight);
  });
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureRef.current?.(el.offsetWidth, el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const g = phoneRowGeom(layer, fit.phoneSize, phones.length);
  const u = fit.phoneSize / 50;
  const phoneLs = `${layer.phoneLetterSpacing ?? 0}px`;
  const isDarkCardBase = !isLightColor(layer.cardBg || '#FFFFFF');
  const adaptedBody = useMemo(
    () =>
      isDarkCardBase
        ? body.replace(/\[color=#(?:8B3A0E|9A3412)\]/gi, '[color=#FACC15]')
        : body,
    [body, isDarkCardBase]
  );
  const bodyHtml = useMemo(
    () => (hasBody ? compileRichTextToHtml(adaptedBody) : ''),
    [adaptedBody, hasBody]
  );
  const { topText, bottomText } = useMemo(
    () => (isSandwich ? splitSandwichText(body) : { topText: '', bottomText: '' }),
    [body, isSandwich]
  );
  const topHtml = useMemo(() => (topText ? compileRichTextToHtml(topText) : ''), [topText]);
  const bottomHtml = useMemo(() => (bottomText ? compileRichTextToHtml(bottomText) : ''), [bottomText]);

  const renderRichBlock = (html: string, color: string) => {
    if (!html) return null;
    return (
      <div
        style={{
          color,
          fontFamily: family,
          fontSize: `${fit.textSize}px`,
          fontWeight: layer.textWeight,
          lineHeight: layer.textLineHeight,
          whiteSpace: 'pre-line',
          textAlign: 'center',
          overflowWrap: 'anywhere',
          letterSpacing: '-0.1px',
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  };

  const bodyText = (color: string) => renderRichBlock(bodyHtml, color);

  const phoneColumn = (color: string, subtleDarkShadow: boolean) => (
    <div
      style={{
        position: 'relative',
        zIndex: 1,
        display: 'flex',
        flexDirection: isHorizontalPhones ? 'row' : 'column',
        alignItems: 'center',
        justifyContent: 'center',
        flexWrap: isHorizontalPhones ? 'wrap' : 'nowrap',
        columnGap: isHorizontalPhones ? `${layer.phoneInlineGap ?? 28}px` : undefined,
        rowGap: `${layer.phoneLineGap}px`,
      }}
    >
      {phones.map((num, idx) => (
        <div
          key={idx}
          style={{
            color,
            fontSize: `${fit.phoneSize}px`,
            fontWeight: layer.phoneWeight,
            fontFamily: family,
            letterSpacing: phoneLs,
            whiteSpace: 'nowrap',
            lineHeight: isPill ? 1.05 : 1.08,
            textShadow: subtleDarkShadow
              ? isPill
                ? '0 1px 3px rgba(2, 8, 28, 0.42)'
                : '0 1px 3px rgba(15, 23, 42, 0.28)'
              : isPill
              ? '0 1px 1px rgba(15, 23, 42, 0.08)'
              : undefined,
          }}
          dangerouslySetInnerHTML={{ __html: compileRichTextToHtml(num) }}
        />
      ))}
    </div>
  );

  const divider = (color: string) => {
    if (!hasIcon) return null;
    if (!layer.showDivider) {
      return <div style={{ width: g.gap, flexShrink: 0 }} />;
    }
    return (
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: Math.max(1.5, Math.round(2 * u)),
          height: `${Math.max(20, Math.round(g.iconSize * 0.72))}px`,
          background: color,
          margin: `0 ${g.gap}px`,
          borderRadius: 2,
          flexShrink: 0,
        }}
      />
    );
  };

  let content: React.ReactNode;

  if (isPill) {
    const theme = resolvePillTheme(layer.pillTheme, layer.pillColor);
    const chevronColor = layer.chevronColor || theme.chevronColor;
    const borderColor = layer.cardBorderColor || theme.botBorder;
    // 若选择了纯白等浅色胶囊且号码颜色仍为纯白，自动切换为深色字保证清晰可读
    const rawPhoneColor = layer.phoneColor || '#FFFFFF';
    const effectivePhoneColor =
      theme.isLight && rawPhoneColor.trim().toUpperCase() === '#FFFFFF' ? '#0f172a' : rawPhoneColor;
    const padL = Math.round((hasIcon ? 18 : 26) * u);
    const padR = Math.round(28 * u);
    const padY = Math.round(13 * u);
    // 上窄下宽精致托盘结构：上层胶囊左右微收 sideWing，确保下层底座稳稳托住胶囊
    const sideWing = hasBody ? Math.round(32 * u) : 0;
    // 利落嵌合比例：上层胶囊向下嵌合约 32% 高度，同时保留洁白/金边外圈清晰区隔
    const overlapY = hasBody ? Math.round(38 * u) : 0;
    const presetThemeDef = WA_PILL_THEMES.find((t) => t.id === layer.pillTheme);
    const curBg = (layer.cardBg || '').trim().toUpperCase();
    const isThemeManagedBg =
      !layer.pillColor &&
      (!curBg ||
        curBg === '#FFFFFF' ||
        (presetThemeDef !== undefined && curBg === presetThemeDef.cardBg.toUpperCase()));
    const botRadius = Math.max(20, Math.round(Math.min(28, Math.max(20, layer.cardRadius || 24)) * u));
    const botBorderW = Math.max(2, Math.round(Math.min(3, Math.max(2, layer.cardBorderWidth || 2.5)) * u));
    const isDarkManagedPill =
      layer.pillTheme === 'obsidian-gold' ||
      layer.pillTheme === 'vivid-yellow-dark' ||
      layer.pillTheme === 'burgundy-gold';
    const bodyBaseColor =
      isThemeManagedBg && isDarkManagedPill && (layer.textColor || '').toUpperCase() === '#0B1F65'
        ? '#F8FAFC'
        : layer.textColor;

    content = (
      <>
        {/* 上层：精致珐琅双圈高光胶囊徽章（利落嵌合于下层底座顶部中央） */}
        <div
          style={{
            position: 'relative',
            zIndex: 3,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: `${padY}px ${padR}px ${padY}px ${padL}px`,
            marginLeft: sideWing,
            marginRight: sideWing,
            maxWidth: isFixed ? `calc(100% - ${sideWing * 2}px)` : '100%',
            boxSizing: 'border-box',
            borderRadius: 9999,
            background: theme.topBg,
            border: `${Math.max(1.5, Math.round(2 * u))}px solid ${theme.topRim}`,
            boxShadow: theme.topShadow,
            marginBottom: hasBody ? -overlapY : 0,
          }}
        >
          {/* 顶部清透弧形玻璃反光层 */}
          <div
            style={{
              position: 'absolute',
              top: Math.max(2, Math.round(2.5 * u)),
              left: '4.5%',
              right: '4.5%',
              height: '40%',
              borderRadius: 9999,
              background:
                'linear-gradient(180deg, rgba(255,255,255,0.40) 0%, rgba(255,255,255,0.06) 68%, rgba(255,255,255,0) 100%)',
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />
          {hasIcon && (
            <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
              <WhatsAppInlineIcon iconStyle={layer.iconStyle} customIconSrc={layer.customIconSrc} size={g.iconSize} />
            </div>
          )}
          {divider(theme.isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.32)')}
          {phoneColumn(effectivePhoneColor, !theme.isLight)}
          {layer.showChevrons && (
            <Chevrons size={fit.phoneSize} color={chevronColor} marginLeft={Math.max(6, Math.round(g.gap * 0.7))} />
          )}
        </div>

        {/* 下层：宽幅圆角同色轻柔描边底座 */}
        {hasBody && (
          <div
            style={{
              position: 'relative',
              zIndex: 2,
              width: isFixed ? '98%' : '100%',
              maxWidth: '100%',
              background: isThemeManagedBg ? theme.botBg : layer.cardBg,
              borderRadius: `${botRadius}px`,
              padding: `${overlapY + Math.round(14 * u)}px ${Math.round(24 * u)}px ${Math.round(18 * u)}px`,
              boxShadow: theme.botShadow,
              border: `${botBorderW}px solid ${borderColor}`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              boxSizing: 'border-box',
            }}
          >
            {bodyText(bodyBaseColor)}
          </div>
        )}
      </>
    );
  } else {
    // 单卡：上号下文 / 上文下号（文案为空时自动收缩为紧凑号码条）
    const cardIsLight = isLightColor(layer.cardBg || '#FFFFFF');
    const phoneRow = (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', maxWidth: '100%' }}>
        {hasIcon && (
          <WhatsAppInlineIcon iconStyle={layer.iconStyle} customIconSrc={layer.customIconSrc} size={g.iconSize} />
        )}
        {divider(cardIsLight ? 'rgba(15, 23, 42, 0.18)' : 'rgba(255, 255, 255, 0.28)')}
        {phoneColumn(layer.phoneColor, !cardIsLight)}
        {layer.showChevrons && (
          <Chevrons
            size={fit.phoneSize}
            color={layer.chevronColor || '#10b981'}
            marginLeft={Math.max(6, Math.round(g.gap * 0.7))}
          />
        )}
      </div>
    );
    content = (
      <div
        style={{
          boxSizing: 'border-box',
          width: isFullWidth ? '100%' : isFixed ? '100%' : 'max-content',
          maxWidth: '100%',
          background: layer.cardBg,
          borderRadius: isFullWidth ? 0 : `${layer.cardRadius}px`,
          padding: `${layer.padY}px ${layer.padX}px`,
          border:
            layer.cardBorderWidth > 0
              ? `${layer.cardBorderWidth}px solid ${
                  layer.cardBorderColor || (cardIsLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.16)')
                }`
              : undefined,
          boxShadow: layer.cardShadow,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: `${layer.sectionGap}px`,
        }}
      >
        {isSandwich ? (
          <>
            {topHtml && renderRichBlock(topHtml, layer.textColor)}
            {phoneRow}
            {bottomHtml && renderRichBlock(bottomHtml, layer.textColor)}
          </>
        ) : (
          <>
            {layer.variant === 'text-first' && bodyText(layer.textColor)}
            {phoneRow}
            {layer.variant === 'phones-first' && bodyText(layer.textColor)}
          </>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'relative',
        width: isFullWidth ? '100%' : layer.w,
        height: layer.h,
        boxSizing: 'border-box',
        transform: layer.rotation ? `rotate(${layer.rotation}deg)` : undefined,
        transformOrigin: 'center center',
        userSelect: 'none',
        textRendering: 'geometricPrecision',
        WebkitFontSmoothing: 'antialiased',
        ...style,
      }}
    >
      <div
        ref={contentRef}
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%)',
          width: isFullWidth ? '100%' : isFixed ? availW : 'max-content',
          maxWidth: isFullWidth ? '100%' : availW,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          boxSizing: 'border-box',
        }}
      >
        {content}
      </div>
    </div>
  );
};
