import React, { useId } from 'react';
import type { WaFestiveDecorStyle } from '../../shared/types';

/**
 * 圣诞双段邀约卡专属高精矢量装饰套件：
 * - 零外链图片加载竞态（浏览器预览、多卡审核、Remotion 无头 PNG 导出 100% 同步锐利）
 * - 每个实例使用独立 useId() 渐变 ID，多卡同屏渲染绝不串色
 * - 1:1 复刻爆款圣诞卡片：顶中 3D 丝绒蝴蝶结松枝 + 四角积雪松针红果 + 右上立体双金铃 + 内卡雪花星芒
 */

/** 顶中：3D 立体丝带蝴蝶结 + 积雪常青松针 */
export const XmasTopBowOrnament: React.FC<{
  scale: number;
  goldBow?: boolean;
}> = ({ scale, goldBow = false }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const w = Math.round(240 * scale);
  const h = Math.round(106 * scale);
  const bowLight = goldBow ? '#FFF0A8' : '#FF5B5B';
  const bowMid = goldBow ? '#E5A825' : '#DC1E28';
  const bowDark = goldBow ? '#8C5808' : '#7E0D14';
  const bowEdge = goldBow ? '#FEF9C3' : '#FF9999';

  return (
    <svg
      viewBox="0 0 240 106"
      width={w}
      height={h}
      style={{
        position: 'absolute',
        top: Math.round(-44 * scale),
        left: '50%',
        transform: 'translateX(-50%)',
        pointerEvents: 'none',
        zIndex: 8,
        filter: 'drop-shadow(0 5px 7px rgba(0, 0, 0, 0.36))',
        overflow: 'visible',
      }}
    >
      <defs>
        <linearGradient id={`bow-main-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={bowLight} />
          <stop offset="48%" stopColor={bowMid} />
          <stop offset="100%" stopColor={bowDark} />
        </linearGradient>
        <linearGradient id={`bow-tail-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={bowMid} />
          <stop offset="100%" stopColor={bowDark} />
        </linearGradient>
        <linearGradient id={`pine-g-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#1E5631" />
          <stop offset="50%" stopColor="#2F7D42" />
          <stop offset="100%" stopColor="#143D22" />
        </linearGradient>
      </defs>

      {/* 左侧松针束 */}
      <g stroke={`url(#pine-g-${uid})`} strokeLinecap="round">
        <path d="M108 46 Q68 38 22 46" strokeWidth="5.5" fill="none" />
        {[
          [94, 44, 72, 24],
          [82, 43, 56, 22],
          [68, 43, 42, 24],
          [54, 44, 30, 29],
          [40, 45, 18, 36],
          [92, 46, 68, 62],
          [76, 46, 48, 63],
          [60, 46, 32, 60],
          [44, 46, 20, 56],
        ].map(([x1, y1, x2, y2], idx) => (
          <line
            key={`pl-${idx}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={idx % 2 === 0 ? '#2D6E3B' : '#184A27'}
            strokeWidth="4.2"
          />
        ))}
        {/* 轻微松针雪霜高光 */}
        <path d="M56 30 L42 26 M38 35 L24 33 M74 30 L62 24" stroke="rgba(255,255,255,0.58)" strokeWidth="2.2" />
      </g>

      {/* 右侧松针束（镜像） */}
      <g transform="translate(240 0) scale(-1 1)" stroke={`url(#pine-g-${uid})`} strokeLinecap="round">
        <path d="M108 46 Q68 38 22 46" strokeWidth="5.5" fill="none" />
        {[
          [94, 44, 72, 24],
          [82, 43, 56, 22],
          [68, 43, 42, 24],
          [54, 44, 30, 29],
          [40, 45, 18, 36],
          [92, 46, 68, 62],
          [76, 46, 48, 63],
          [60, 46, 32, 60],
          [44, 46, 20, 56],
        ].map(([x1, y1, x2, y2], idx) => (
          <line
            key={`pr-${idx}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={idx % 2 === 0 ? '#2D6E3B' : '#184A27'}
            strokeWidth="4.2"
          />
        ))}
        <path d="M56 30 L42 26 M38 35 L24 33 M74 30 L62 24" stroke="rgba(255,255,255,0.58)" strokeWidth="2.2" />
      </g>

      {/* 飘带尾翼（左右燕尾） */}
      <path
        d="M114 48 L72 95 L93 88 L101 101 L122 54 Z"
        fill={`url(#bow-tail-${uid})`}
        stroke={bowDark}
        strokeWidth="1.2"
      />
      <path
        d="M126 48 L168 95 L147 88 L139 101 L118 54 Z"
        fill={`url(#bow-tail-${uid})`}
        stroke={bowDark}
        strokeWidth="1.2"
      />
      {/* 尾翼丝绸高光条 */}
      <path d="M115 54 L88 86" stroke={bowEdge} strokeWidth="2" strokeOpacity="0.45" strokeLinecap="round" />
      <path d="M125 54 L152 86" stroke={bowEdge} strokeWidth="2" strokeOpacity="0.45" strokeLinecap="round" />

      {/* 左蝴蝶结立体耳 */}
      <path
        d="M116 44 C94 12, 54 12, 52 38 C50 62, 86 64, 116 49 Z"
        fill={`url(#bow-main-${uid})`}
        stroke={bowDark}
        strokeWidth="1.5"
      />
      <path
        d="M112 45 C92 27, 68 27, 65 40 C63 51, 86 53, 112 47 Z"
        fill={bowDark}
        fillOpacity="0.34"
      />
      <path
        d="M106 34 C90 20, 66 20, 60 32"
        fill="none"
        stroke={bowEdge}
        strokeWidth="2.6"
        strokeOpacity="0.62"
        strokeLinecap="round"
      />

      {/* 右蝴蝶结立体耳 */}
      <path
        d="M124 44 C146 12, 186 12, 188 38 C190 62, 154 64, 124 49 Z"
        fill={`url(#bow-main-${uid})`}
        stroke={bowDark}
        strokeWidth="1.5"
      />
      <path
        d="M128 45 C148 27, 172 27, 175 40 C177 51, 154 53, 128 47 Z"
        fill={bowDark}
        fillOpacity="0.34"
      />
      <path
        d="M134 34 C150 20, 174 20, 180 32"
        fill="none"
        stroke={bowEdge}
        strokeWidth="2.6"
        strokeOpacity="0.62"
        strokeLinecap="round"
      />

      {/* 蝴蝶结中心结扣 */}
      <rect
        x="108"
        y="34"
        width="24"
        height="24"
        rx="8"
        fill={`url(#bow-main-${uid})`}
        stroke={bowDark}
        strokeWidth="1.5"
      />
      <ellipse cx="120" cy="40" rx="7" ry="3.2" fill="#FFFFFF" fillOpacity="0.35" />
    </svg>
  );
};

/** 四角：积雪常青松枝 + 3D 光泽红冬青浆果（支持 tl / tr / bl / br 四角镜像） */
export const XmasCornerPineOrnament: React.FC<{
  corner: 'tl' | 'tr' | 'bl' | 'br';
  scale: number;
  withBells?: boolean;
}> = ({ corner, scale, withBells = false }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const w = Math.round(156 * scale);
  const h = Math.round(126 * scale);

  const flipX = corner === 'tr' || corner === 'br';
  const flipY = corner === 'bl' || corner === 'br';
  const pos: React.CSSProperties = {
    position: 'absolute',
    pointerEvents: 'none',
    zIndex: 7,
    filter: 'drop-shadow(0 4px 6px rgba(0, 0, 0, 0.34))',
    overflow: 'visible',
  };
  if (corner === 'tl') {
    pos.top = Math.round(-26 * scale);
    pos.left = Math.round(-24 * scale);
  } else if (corner === 'tr') {
    pos.top = Math.round(-26 * scale);
    pos.right = Math.round(-24 * scale);
  } else if (corner === 'bl') {
    pos.bottom = Math.round(-26 * scale);
    pos.left = Math.round(-24 * scale);
  } else {
    pos.bottom = Math.round(-26 * scale);
    pos.right = Math.round(-24 * scale);
  }

  return (
    <div style={{ ...pos, width: w, height: h }}>
      <svg
        viewBox="0 0 156 126"
        width={w}
        height={h}
        style={{
          display: 'block',
          transform: `${flipX ? 'scaleX(-1)' : ''} ${flipY ? 'scaleY(-1)' : ''}`.trim() || undefined,
          overflow: 'visible',
        }}
      >
        <defs>
          <radialGradient id={`berry-${uid}`} cx="34%" cy="30%" r="65%">
            <stop offset="0%" stopColor="#FF7A7A" />
            <stop offset="40%" stopColor="#E11D25" />
            <stop offset="100%" stopColor="#7A0B12" />
          </radialGradient>
          <linearGradient id={`snow-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#DCEBFF" />
          </linearGradient>
        </defs>

        {/* 松枝主干与向外散开的松针 */}
        <g strokeLinecap="round" fill="none">
          <path d="M20 98 Q46 52 132 22" stroke="#184224" strokeWidth="6" />
          <path d="M24 94 Q28 48 64 14" stroke="#1E512D" strokeWidth="5.2" />
          {[
            [24, 90, 8, 66],
            [30, 82, 10, 52],
            [38, 72, 16, 40],
            [48, 62, 26, 28],
            [62, 50, 42, 16],
            [78, 40, 64, 10],
            [96, 32, 88, 8],
            [114, 26, 112, 8],
            [126, 24, 146, 18],
            [34, 86, 56, 86],
            [48, 74, 74, 72],
            [66, 58, 96, 54],
            [86, 44, 120, 42],
            [108, 34, 142, 34],
          ].map(([x1, y1, x2, y2], idx) => (
            <line
              key={idx}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={idx % 3 === 0 ? '#2F7A41' : idx % 3 === 1 ? '#1E5A2F' : '#133B1F'}
              strokeWidth="4.4"
            />
          ))}
        </g>

        {/* 柔白积雪团（落于松枝上方） */}
        <path
          d="M36 32 C42 20, 62 18, 70 28 C78 24, 94 26, 96 36 C82 40, 56 42, 36 36 Z"
          fill={`url(#snow-${uid})`}
          fillOpacity="0.92"
        />
        <ellipse cx="114" cy="23" rx="14" ry="5.5" transform="rotate(-14 114 23)" fill="#FFFFFF" fillOpacity="0.86" />
        <ellipse cx="28" cy="68" rx="11" ry="5" transform="rotate(-55 28 68)" fill="#FFFFFF" fillOpacity="0.82" />

        {/* 三颗 3D 光泽红冬青果 */}
        <circle cx="52" cy="48" r="10.5" fill={`url(#berry-${uid})`} />
        <circle cx="48.5" cy="44" r="3" fill="#FFFFFF" fillOpacity="0.72" />

        <circle cx="71" cy="41" r="10" fill={`url(#berry-${uid})`} />
        <circle cx="67.5" cy="37.5" r="2.8" fill="#FFFFFF" fillOpacity="0.72" />

        <circle cx="63" cy="58" r="9.5" fill={`url(#berry-${uid})`} />
        <circle cx="59.8" cy="54.5" r="2.6" fill="#FFFFFF" fillOpacity="0.72" />
      </svg>

      {/* 右上角专属：垂挂双金圣诞铃铛（1:1 复刻截图右上角质感） */}
      {withBells && corner === 'tr' && (
        <svg
          viewBox="0 0 112 96"
          width={Math.round(92 * scale)}
          height={Math.round(78 * scale)}
          style={{
            position: 'absolute',
            top: Math.round(42 * scale),
            right: Math.round(32 * scale),
            pointerEvents: 'none',
            filter: 'drop-shadow(0 5px 6px rgba(0, 0, 0, 0.34))',
            overflow: 'visible',
          }}
        >
          <defs>
            <linearGradient id={`bell-g-${uid}`} x1="15%" y1="0%" x2="88%" y2="100%">
              <stop offset="0%" stopColor="#FFF7B8" />
              <stop offset="28%" stopColor="#F5C33B" />
              <stop offset="68%" stopColor="#C88212" />
              <stop offset="100%" stopColor="#7C4A05" />
            </linearGradient>
            <radialGradient id={`bell-rim-${uid}`} cx="50%" cy="50%" r="55%">
              <stop offset="0%" stopColor="#6B3C04" />
              <stop offset="100%" stopColor="#A6650A" />
            </radialGradient>
          </defs>

          {/* 左铃铛 */}
          <g transform="rotate(20 38 42)">
            <path
              d="M38 10 C22 10, 17 24, 15 40 C13 52, 6 58, 4 62 L72 62 C70 58, 63 52, 61 40 C59 24, 54 10, 38 10 Z"
              fill={`url(#bell-g-${uid})`}
              stroke="#8C5308"
              strokeWidth="1.5"
            />
            <ellipse cx="38" cy="63" rx="34" ry="8.5" fill={`url(#bell-rim-${uid})`} stroke="#FDE68A" strokeWidth="1.4" />
            <circle cx="38" cy="66" r="7.5" fill={`url(#bell-g-${uid})`} stroke="#7C4A05" strokeWidth="1.2" />
            <path d="M27 22 C24 32, 22 44, 18 52" stroke="#FFFBEB" strokeWidth="3.2" strokeOpacity="0.68" strokeLinecap="round" fill="none" />
          </g>

          {/* 右铃铛 */}
          <g transform="translate(36 8) rotate(-18 38 42)">
            <path
              d="M38 10 C22 10, 17 24, 15 40 C13 52, 6 58, 4 62 L72 62 C70 58, 63 52, 61 40 C59 24, 54 10, 38 10 Z"
              fill={`url(#bell-g-${uid})`}
              stroke="#8C5308"
              strokeWidth="1.5"
            />
            <ellipse cx="38" cy="63" rx="34" ry="8.5" fill={`url(#bell-rim-${uid})`} stroke="#FDE68A" strokeWidth="1.4" />
            <circle cx="38" cy="66" r="7.5" fill={`url(#bell-g-${uid})`} stroke="#7C4A05" strokeWidth="1.2" />
            <path d="M27 22 C24 32, 22 44, 18 52" stroke="#FFFBEB" strokeWidth="3.2" strokeOpacity="0.68" strokeLinecap="round" fill="none" />
          </g>
        </svg>
      )}
    </div>
  );
};

/** 卡片内部左右淡雅冰晶雪花与星芒（背景装饰，绝不干扰号码清晰度） */
export const XmasSnowflakesBg: React.FC<{ color: string; scale: number }> = ({ color, scale }) => {
  const flakePath =
    'M0 -14 L0 14 M-12 -7 L12 7 M-12 7 L12 -7 M-4 -11 L0 -7 L4 -11 M-4 11 L0 7 L4 11 M-10 -3 L-6 -3 L-8 -7 M10 3 L6 3 L8 7 M-10 3 L-6 3 L-8 7 M10 -3 L6 -3 L8 -7';
  const starPath = 'M0 -10 Q1.5 -1.5 10 0 Q1.5 1.5 0 10 Q-1.5 1.5 -10 0 Q-1.5 -1.5 0 -10 Z';
  return (
    <svg
      viewBox="0 0 880 180"
      preserveAspectRatio="none"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    >
      {/* 左侧雪花与星芒 */}
      <g transform={`translate(${Math.round(36 * scale)}, ${Math.round(132 * scale)}) scale(0.9)`} opacity="0.28">
        <path d={flakePath} stroke={color} strokeWidth="2.1" strokeLinecap="round" fill="none" />
      </g>
      <g transform={`translate(${Math.round(52 * scale)}, ${Math.round(88 * scale)}) scale(0.75)`} opacity="0.32">
        <path d={starPath} fill={color} />
      </g>
      <g transform={`translate(${Math.round(145 * scale)}, ${Math.round(28 * scale)}) scale(0.72)`} opacity="0.22">
        <path d={flakePath} stroke={color} strokeWidth="2.1" strokeLinecap="round" fill="none" />
      </g>

      {/* 右侧雪花与星芒 */}
      <g transform={`translate(${Math.round(840 - 34 * scale)}, ${Math.round(134 * scale)}) scale(0.92)`} opacity="0.28">
        <path d={flakePath} stroke={color} strokeWidth="2.1" strokeLinecap="round" fill="none" />
      </g>
      <g transform={`translate(${Math.round(840 - 10 * scale)}, ${Math.round(92 * scale)}) scale(0.8)`} opacity="0.32">
        <path d={starPath} fill={color} />
      </g>
      <g transform={`translate(${Math.round(840 - 140 * scale)}, ${Math.round(30 * scale)}) scale(0.82)`} opacity="0.25">
        <path d={flakePath} stroke={color} strokeWidth="2.1" strokeLinecap="round" fill="none" />
      </g>
    </svg>
  );
};

/** 渲染整套圣诞贺卡外围角饰（顶中蝴蝶结 + 四角松枝红果 + 右上双金铃） */
export const XmasFestiveFrameOrnaments: React.FC<{
  decor: WaFestiveDecorStyle;
  scale: number;
}> = ({ decor, scale }) => {
  if (decor === 'none' || decor === 'xmas-snow-only') return null;
  const goldBow = decor === 'xmas-gold-bow';
  return (
    <>
      <XmasTopBowOrnament scale={scale} goldBow={goldBow} />
      <XmasCornerPineOrnament corner="tl" scale={scale} />
      <XmasCornerPineOrnament corner="tr" scale={scale} withBells />
      <XmasCornerPineOrnament corner="bl" scale={scale} />
      <XmasCornerPineOrnament corner="br" scale={scale} />
    </>
  );
};
