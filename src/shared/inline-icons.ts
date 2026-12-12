/**
 * 标题卡片 / 富文本内嵌纯矢量 SVG 图标 ([icon=siren] / [icon=bang2] / [icon=warn] / [icon=arrow])
 * - 不依赖系统 Emoji 字体，Windows / 无头 Chrome / 网页预览 / 导出成片 100% 像素级一致
 * - 不使用 <defs id="...">，同一画面出现任意多个图标也绝无 SVG ID 冲突
 * - 尺寸采用 em 相对单位，随 TextCard 字号与自动缩字等比缩放
 */

export type InlineIconId = 'siren' | 'bang2' | 'warn' | 'arrow' | 'santa-hat' | 'santa-smile';

const WRAP_STYLE =
  'display:inline-block;width:1.08em;height:1.08em;vertical-align:-0.15em;margin:0 0.03em;overflow:visible;';

const BANG_WRAP_STYLE =
  'display:inline-block;width:0.86em;height:1.08em;vertical-align:-0.15em;margin:0 0.02em;overflow:visible;';

// 8-point white starburst centered at (256, 238)
const SIREN_STAR_PTS =
  '256.0,130.0 266.7,212.1 315.4,178.6 281.9,227.3 364.0,238.0 281.9,248.7 315.4,297.4 266.7,263.9 256.0,346.0 245.3,263.9 196.6,297.4 230.1,248.7 148.0,238.0 230.1,227.3 196.6,178.6 245.3,212.1';

export const INLINE_ICON_SVGS: Record<InlineIconId, string> = {
  siren: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="${WRAP_STYLE}" aria-hidden="true">` +
    `<path d="M152 94 Q256 72 360 94 Q386 100 390 128 L410 384 L102 384 L122 128 Q126 100 152 94 Z" fill="#E31E19" stroke="#8F0A07" stroke-width="12" stroke-linejoin="round"/>` +
    `<path d="M156 122 Q172 114 188 120 L170 356 Q150 356 138 348 Z" fill="#FFFFFF" opacity="0.26"/>` +
    `<circle cx="256" cy="238" r="88" fill="#FFACA3" opacity="0.48"/>` +
    `<polygon points="${SIREN_STAR_PTS}" fill="#FFFFFF"/>` +
    `<rect x="84" y="366" width="344" height="40" rx="20" fill="#B6D5EA" stroke="#4D7796" stroke-width="8"/>` +
    `<rect x="68" y="392" width="376" height="64" rx="28" fill="#75A3C3" stroke="#446B88" stroke-width="10"/>` +
    `</svg>`,

  bang2: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="80 30 352 452" style="${BANG_WRAP_STYLE}" aria-hidden="true">` +
    `<g transform="translate(8,10)" fill="#4A0404" opacity="0.35">` +
    `<path d="M138 74 Q138 48 164 48 L188 48 Q214 48 214 74 L200 324 Q198 346 176 346 Q154 346 152 324 Z"/>` +
    `<circle cx="176" cy="424" r="38"/>` +
    `<path d="M298 74 Q298 48 324 48 L348 48 Q374 48 374 74 L360 324 Q358 346 336 346 Q314 346 312 324 Z"/>` +
    `<circle cx="336" cy="424" r="38"/>` +
    `</g>` +
    `<g fill="#F01616" stroke="#FFFFFF" stroke-width="14" paint-order="stroke fill" stroke-linejoin="round">` +
    `<path d="M138 74 Q138 48 164 48 L188 48 Q214 48 214 74 L200 324 Q198 346 176 346 Q154 346 152 324 Z"/>` +
    `<circle cx="176" cy="424" r="38"/>` +
    `<path d="M298 74 Q298 48 324 48 L348 48 Q374 48 374 74 L360 324 Q358 346 336 346 Q314 346 312 324 Z"/>` +
    `<circle cx="336" cy="424" r="38"/>` +
    `</g>` +
    `</svg>`,

  warn: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="16 12 480 456" style="${WRAP_STYLE}" aria-hidden="true">` +
    `<path d="M226 68 Q256 18 286 68 L466 392 Q494 444 434 444 L78 444 Q18 444 46 392 Z" fill="#141418" stroke="#FFFFFF" stroke-width="16" stroke-linejoin="round"/>` +
    `<path d="M234 94 Q256 56 278 94 L440 386 Q460 422 418 422 L94 422 Q52 422 72 386 Z" fill="#FFC800"/>` +
    `<path d="M232 184 Q232 164 256 164 Q280 164 280 184 L270 310 Q268 326 256 326 Q244 326 242 310 Z" fill="#141418"/>` +
    `<circle cx="256" cy="376" r="25" fill="#D90B0B"/>` +
    `</svg>`,

  arrow: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="32 32 448 448" style="${WRAP_STYLE}" aria-hidden="true">` +
    `<g transform="translate(262,258)">` +
    `<g transform="translate(-26,20) rotate(-38)">` +
    `<polygon points="0,-188 -124,-14 -46,-14 -46,174 46,174 46,-14 124,-14" fill="#060A42" stroke="#060A42" stroke-width="46" stroke-linejoin="miter" stroke-miterlimit="8"/>` +
    `</g>` +
    `<g transform="rotate(-38)">` +
    `<polygon points="0,-188 -124,-14 -46,-14 -46,174 46,174 46,-14 124,-14" fill="#FF0808" stroke="#FF0808" stroke-width="46" stroke-linejoin="miter" stroke-miterlimit="8"/>` +
    `<polygon points="0,-188 -124,-14 -46,-14 -46,174 46,174 46,-14 124,-14" fill="#FFFFFF"/>` +
    `</g>` +
    `</g>` +
    `</svg>`,

  // 红白圣诞帽（纯矢量立体高光，无 defs ID 冲突）
  'santa-hat': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="${WRAP_STYLE}" aria-hidden="true">` +
    `<path d="M92 346 C108 190 218 106 346 118 C402 124 436 168 446 238 C452 276 426 300 404 282 C384 264 388 214 352 204 C312 192 332 288 370 346 Z" fill="#DC2626" stroke="#991B1B" stroke-width="10" stroke-linejoin="round"/>` +
    `<path d="M132 324 C150 214 230 144 332 146 C318 164 256 178 218 228 C186 268 172 304 166 326 Z" fill="#F87171" opacity="0.45"/>` +
    `<circle cx="434" cy="274" r="46" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="8"/>` +
    `<circle cx="422" cy="260" r="16" fill="#FFFFFF" opacity="0.9"/>` +
    `<rect x="64" y="324" width="336" height="84" rx="42" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="8"/>` +
    `<rect x="86" y="338" width="292" height="22" rx="11" fill="#F1F5F9" opacity="0.7"/>` +
    `</svg>`,

  // 戴圣诞帽的开心笑脸（不含白胡子圣诞老人，与 Fluent Emoji 同高同光泽）
  'santa-smile': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="${WRAP_STYLE}" aria-hidden="true">` +
    `<circle cx="256" cy="296" r="186" fill="#F59E0B"/>` +
    `<circle cx="256" cy="288" r="180" fill="#FACC15"/>` +
    `<ellipse cx="222" cy="212" rx="96" ry="54" fill="#FEF08A" opacity="0.58"/>` +
    `<ellipse cx="146" cy="322" rx="34" ry="20" fill="#FB7185" opacity="0.42"/>` +
    `<ellipse cx="366" cy="322" rx="34" ry="20" fill="#FB7185" opacity="0.42"/>` +
    `<path d="M160 278 Q188 242 216 278" fill="none" stroke="#451A03" stroke-width="22" stroke-linecap="round"/>` +
    `<path d="M296 278 Q324 242 352 278" fill="none" stroke="#451A03" stroke-width="22" stroke-linecap="round"/>` +
    `<path d="M166 334 Q256 426 346 334 Z" fill="#7C2D12"/>` +
    `<path d="M180 340 Q256 356 332 340 L328 364 Q256 378 184 364 Z" fill="#FFFFFF"/>` +
    `<path d="M208 386 Q256 418 304 386 Q282 368 256 374 Q230 368 208 386 Z" fill="#F43F5E"/>` +
    `<path d="M104 176 C126 70 226 24 334 38 C392 46 436 92 454 160 C460 184 432 198 414 180 C392 158 382 114 342 108 C306 102 332 152 384 176 Z" fill="#DC2626" stroke="#991B1B" stroke-width="8" stroke-linejoin="round"/>` +
    `<path d="M144 162 C164 88 232 54 316 58 C272 78 214 106 184 162 Z" fill="#FCA5A5" opacity="0.4"/>` +
    `<circle cx="446" cy="186" r="36" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="6"/>` +
    `<rect x="86" y="152" width="328" height="54" rx="27" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="6"/>` +
    `</svg>`,
};

export function renderInlineIconHtml(rawName: string): string {
  const key = rawName.trim().toLowerCase() as InlineIconId;
  return INLINE_ICON_SVGS[key] || '';
}
