import React, { useState } from 'react';
import { TextCardLayer } from '../../../../shared/types.js';
import {
  IxColor,
  IxRow,
  IxSection,
  IxSegmented,
  IxSelect,
  IxSlider,
  IxSubLabel,
  IxSwitch,
} from '../../inspector/ix.js';

export interface MaskBoxInspectorProps {
  textLayer: TextCardLayer;
  isBoxActive: boolean;
  onUpdate: (patch: Partial<TextCardLayer>) => void;
}

export const MaskBoxInspector: React.FC<MaskBoxInspectorProps> = ({
  textLayer,
  isBoxActive,
  onUpdate,
}) => {
  const pTop = textLayer.padTop ?? textLayer.paddingY ?? 40;
  const pBottom = textLayer.padBottom ?? textLayer.paddingY ?? 40;
  const pLeft = textLayer.padLeft ?? textLayer.paddingX ?? 40;
  const pRight = textLayer.padRight ?? textLayer.paddingX ?? 40;

  const [independentPad, setIndependentPad] = useState(
    () => pTop !== pBottom || pLeft !== pRight
  );

  const feather = textLayer.feather || {
    enabled: false,
    dir: 'bottom' as const,
    start: 50,
    end: 100,
  };
  const stroke = textLayer.stroke || { color: '#FFD700', width: 0 };
  const backdropBlur = textLayer.backdropBlur || { enabled: false, amount: 10 };
  const brush = textLayer.brush || {
    enabled: false,
    style: 'acrylic' as const,
    width: 0,
    height: 0,
    solidity: 100,
    offsetX: 0,
    offsetY: 0,
  };

  const activeBgMode: 'block' | 'inline' | 'inline-joined' =
    textLayer.textBg?.mode === 'inline' || textLayer.textBgMode === 'inline'
      ? 'inline'
      : textLayer.textBg?.mode === 'inline-joined' || textLayer.textBgMode === 'inline-joined'
      ? 'inline-joined'
      : 'block';

  const isTextBgEnabled = Boolean(
    textLayer.textBg?.mode === 'inline' ||
      textLayer.textBg?.mode === 'inline-joined' ||
      textLayer.textBg?.mode === 'block' ||
      isBoxActive
  );

  const effBgColor =
    activeBgMode !== 'block'
      ? textLayer.textBg?.color || textLayer.bgColor || '#000000'
      : textLayer.bgColor || textLayer.textBg?.color || '#000000';

  const effBgOpacityPct = Math.round(
    (activeBgMode !== 'block'
      ? textLayer.textBg?.opacity ?? textLayer.bgOpacity ?? 1
      : textLayer.bgOpacity ?? textLayer.textBg?.opacity ?? 1) * 100
  );

  const effBgRadius =
    activeBgMode !== 'block'
      ? textLayer.textBg?.radius ?? textLayer.radius ?? 12
      : textLayer.radius ?? textLayer.textBg?.radius ?? 12;

  const effBgPadH =
    activeBgMode !== 'block'
      ? textLayer.textBg?.padX ?? 18
      : textLayer.padLeft ?? textLayer.paddingX ?? 40;

  const effBgPadTop =
    activeBgMode !== 'block'
      ? textLayer.textBg?.padTop ?? textLayer.textBg?.padY ?? 8
      : pTop;

  const effBgPadBottom =
    activeBgMode !== 'block'
      ? textLayer.textBg?.padBottom ?? textLayer.textBg?.padY ?? 8
      : pBottom;

  const handleToggleTextBg = (enabled: boolean) => {
    if (!enabled) {
      onUpdate({
        boxEnabled: false,
        bgOpacity: 0,
        textBg: textLayer.textBg ? { ...textLayer.textBg, mode: 'none' } : null,
      });
    } else {
      const restoreOp =
        (textLayer.bgOpacity && textLayer.bgOpacity > 0 ? textLayer.bgOpacity : undefined) ??
        textLayer.textBg?.opacity ??
        1;
      if (activeBgMode === 'inline' || activeBgMode === 'inline-joined') {
        onUpdate({
          boxEnabled: false,
          textBg: {
            mode: activeBgMode,
            color: effBgColor,
            opacity: restoreOp,
            radius: effBgRadius,
            padX: effBgPadH,
            padY: effBgPadTop,
            padTop: effBgPadTop,
            padBottom: effBgPadBottom,
          },
        });
      } else {
        onUpdate({
          boxEnabled: true,
          bgOpacity: restoreOp,
          bgColor: effBgColor,
          textBg: textLayer.textBg ? { ...textLayer.textBg, mode: 'none' } : null,
        });
      }
    }
  };

  const handleChangeBgMode = (mode: 'block' | 'inline' | 'inline-joined') => {
    const color = effBgColor;
    const opacity = Math.max(0.1, effBgOpacityPct / 100);
    if (mode === 'block') {
      onUpdate({
        boxEnabled: true,
        bgColor: color,
        bgOpacity: opacity,
        radius: effBgRadius,
        textBgMode: 'block',
        textBg: {
          mode: 'none',
          color,
          opacity,
          radius: effBgRadius,
          padX: textLayer.textBg?.padX ?? 18,
          padY: textLayer.textBg?.padY ?? 8,
          padTop: textLayer.textBg?.padTop ?? 8,
          padBottom: textLayer.textBg?.padBottom ?? 8,
        },
      });
    } else {
      const isJoined = mode === 'inline-joined';
      onUpdate({
        boxEnabled: false,
        textBgMode: mode,
        textBg: {
          mode,
          color,
          opacity,
          radius: textLayer.textBg?.radius ?? (isJoined ? 16 : Math.min(32, textLayer.radius || 12)),
          padX: textLayer.textBg?.padX ?? (isJoined ? 28 : 18),
          padY: textLayer.textBg?.padY ?? (isJoined ? 12 : 8),
          padTop: textLayer.textBg?.padTop ?? (isJoined ? 12 : 8),
          padBottom: textLayer.textBg?.padBottom ?? (isJoined ? 12 : 8),
        },
      });
    }
  };

  const parseGlowColor = (raw?: string): { hex: string; alphaPercent: number } => {
    if (!raw) return { hex: '#F97316', alphaPercent: 90 };
    const m = raw.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (m) {
      const r = Math.min(255, Number(m[1])).toString(16).padStart(2, '0');
      const g = Math.min(255, Number(m[2])).toString(16).padStart(2, '0');
      const b = Math.min(255, Number(m[3])).toString(16).padStart(2, '0');
      const a = m[4] !== undefined ? Math.round(Number(m[4]) * 100) : 90;
      return { hex: `#${r}${g}${b}`.toUpperCase(), alphaPercent: Math.max(10, Math.min(100, a)) };
    }
    if (raw.startsWith('#') && (raw.length === 7 || raw.length === 4)) {
      return { hex: raw.toUpperCase(), alphaPercent: 90 };
    }
    return { hex: '#F97316', alphaPercent: 90 };
  };

  const hexToRgbaStr = (hex: string, alpha: number): string => {
    const clean = hex.replace('#', '');
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean.padEnd(6, '0');
    const r = parseInt(full.slice(0, 2), 16) || 249;
    const g = parseInt(full.slice(2, 4), 16) || 115;
    const b = parseInt(full.slice(4, 6), 16) || 22;
    return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(2))})`;
  };

  const firstBoxShadow = textLayer.boxShadows?.[0];
  const boxGlowEnabled = Boolean(firstBoxShadow && firstBoxShadow.blur > 0);
  const parsedGlow = parseGlowColor(firstBoxShadow?.color);
  const boxGlowColor = parsedGlow.hex;
  const boxGlowAlpha = parsedGlow.alphaPercent;
  const boxGlowBlur = firstBoxShadow?.blur ?? 22;

  const updateBoxGlow = (patch: {
    enabled?: boolean;
    hex?: string;
    blur?: number;
    alphaPercent?: number;
  }) => {
    const nextEnabled = patch.enabled ?? boxGlowEnabled;
    if (!nextEnabled) {
      onUpdate({ boxShadows: undefined, shadow: undefined });
      return;
    }
    const hex = patch.hex ?? boxGlowColor;
    const coreBlur = Math.max(4, Math.min(80, patch.blur ?? boxGlowBlur));
    const outerBlur = Math.round(coreBlur * 2.1);
    const alphaPct = Math.max(10, Math.min(100, patch.alphaPercent ?? boxGlowAlpha));
    const a1 = alphaPct / 100;
    const a2 = Math.max(0.08, a1 * 0.78);
    onUpdate({
      boxShadows: [
        { x: 0, y: 0, blur: coreBlur, color: hexToRgbaStr(hex, a1) },
        { x: 0, y: 4, blur: outerBlur, color: hexToRgbaStr(hex, a2) },
      ],
    });
  };

  const modeLabel =
    activeBgMode === 'block' ? '整块' : activeBgMode === 'inline' ? '逐行' : '连体';
  const summary = isTextBgEnabled
    ? `${modeLabel} · ${effBgOpacityPct}% · 圆角 ${effBgRadius}px`
    : '已关闭';

  const hasGradientBg = Boolean(textLayer.bgGradient && textLayer.bgGradient.colors?.length >= 2);
  const hasGradientBorder = Boolean(
    textLayer.borderGradient && textLayer.borderGradient.colors?.length >= 2
  );

  return (
    <IxSection id="lyr-box" title="背景" summary={summary} defaultOpen={false}>
      <IxSubLabel>开关与模式</IxSubLabel>
      <IxRow label="启用背景">
        <IxSwitch checked={isTextBgEnabled} onChange={handleToggleTextBg} />
      </IxRow>
      <IxRow label="背景模式">
        <IxSegmented<'block' | 'inline' | 'inline-joined'>
          value={activeBgMode}
          options={[
            { value: 'block', label: '整块' },
            { value: 'inline', label: '逐行包裹' },
            { value: 'inline-joined', label: '连体包裹' },
          ]}
          onChange={handleChangeBgMode}
        />
      </IxRow>

      <IxSubLabel>填充</IxSubLabel>
      <IxRow label="渐变填充" disabled={!isTextBgEnabled}>
        <IxSwitch
          checked={hasGradientBg}
          disabled={!isTextBgEnabled}
          onChange={(enabled) => {
            if (enabled) {
              const c1 = textLayer.bgGradient?.colors?.[0] || effBgColor || '#E889BD';
              const c2 = textLayer.bgGradient?.colors?.[1] || '#55B9E5';
              onUpdate({
                boxEnabled: activeBgMode === 'block' ? true : textLayer.boxEnabled,
                bgOpacity:
                  textLayer.bgOpacity && textLayer.bgOpacity > 0 ? textLayer.bgOpacity : 1,
                bgGradient: {
                  type: textLayer.bgGradient?.type || 'linear',
                  angle: textLayer.bgGradient?.angle ?? 90,
                  colors: [c1, c2],
                },
                ...(activeBgMode !== 'block' && textLayer.textBg
                  ? {
                      textBg: {
                        ...textLayer.textBg,
                        opacity: textLayer.textBg.opacity > 0 ? textLayer.textBg.opacity : 1,
                      },
                    }
                  : {}),
              });
            } else {
              onUpdate({ bgGradient: null });
            }
          }}
        />
      </IxRow>

      {hasGradientBg && textLayer.bgGradient ? (
        <>
          <IxRow
            label="渐变起色"
            disabled={!isTextBgEnabled}
            onReset={() =>
              onUpdate({
                bgColor: '#E889BD',
                bgGradient: {
                  type: textLayer.bgGradient?.type || 'linear',
                  angle: textLayer.bgGradient?.angle ?? 90,
                  colors: ['#E889BD', textLayer.bgGradient?.colors?.[1] || '#55B9E5'],
                },
              })
            }
          >
            <IxColor
              value={textLayer.bgGradient.colors[0] || '#E889BD'}
              disabled={!isTextBgEnabled}
              onChange={(c1) =>
                onUpdate({
                  bgColor: c1,
                  bgGradient: {
                    type: textLayer.bgGradient?.type || 'linear',
                    angle: textLayer.bgGradient?.angle ?? 90,
                    colors: [c1, textLayer.bgGradient?.colors?.[1] || '#55B9E5'],
                  },
                })
              }
            />
          </IxRow>
          <IxRow
            label="渐变终色"
            disabled={!isTextBgEnabled}
            onReset={() =>
              onUpdate({
                bgGradient: {
                  type: textLayer.bgGradient?.type || 'linear',
                  angle: textLayer.bgGradient?.angle ?? 90,
                  colors: [textLayer.bgGradient?.colors?.[0] || '#E889BD', '#55B9E5'],
                },
              })
            }
          >
            <IxColor
              value={textLayer.bgGradient.colors[1] || '#55B9E5'}
              disabled={!isTextBgEnabled}
              onChange={(c2) =>
                onUpdate({
                  bgGradient: {
                    type: textLayer.bgGradient?.type || 'linear',
                    angle: textLayer.bgGradient?.angle ?? 90,
                    colors: [textLayer.bgGradient?.colors?.[0] || '#E889BD', c2],
                  },
                })
              }
            />
          </IxRow>
          <IxSlider
            label="渐变角度"
            value={textLayer.bgGradient.angle ?? 90}
            min={0}
            max={360}
            step={5}
            defaultValue={90}
            unit="°"
            disabled={!isTextBgEnabled}
            onChange={(angle) =>
              onUpdate({
                bgGradient: {
                  type: textLayer.bgGradient?.type || 'linear',
                  angle,
                  colors: textLayer.bgGradient?.colors || ['#E889BD', '#55B9E5'],
                },
              })
            }
          />
        </>
      ) : (
        <IxRow
          label="背景颜色"
          disabled={!isTextBgEnabled}
          onReset={() =>
            onUpdate({
              bgColor: '#000000',
              bgGradient: null,
              ...(activeBgMode !== 'block'
                ? {
                    textBg: {
                      mode: activeBgMode,
                      color: '#000000',
                      opacity: effBgOpacityPct / 100,
                      radius: effBgRadius,
                      padX: effBgPadH,
                      padY: effBgPadTop,
                      padTop: effBgPadTop,
                      padBottom: effBgPadBottom,
                    },
                  }
                : {}),
            })
          }
        >
          <IxColor
            value={effBgColor}
            disabled={!isTextBgEnabled}
            onChange={(color) => {
              if (activeBgMode === 'block') {
                onUpdate({
                  bgColor: color,
                  bgGradient: null,
                  textBg: textLayer.textBg ? { ...textLayer.textBg, color } : undefined,
                });
              } else {
                onUpdate({
                  bgColor: color,
                  bgGradient: null,
                  textBg: {
                    mode: activeBgMode,
                    color,
                    opacity: effBgOpacityPct / 100,
                    radius: effBgRadius,
                    padX: effBgPadH,
                    padY: effBgPadTop,
                    padTop: effBgPadTop,
                    padBottom: effBgPadBottom,
                  },
                });
              }
            }}
          />
        </IxRow>
      )}

      <IxSlider
        label="不透明度"
        value={effBgOpacityPct}
        min={0}
        max={100}
        step={1}
        defaultValue={100}
        unit="%"
        disabled={!isTextBgEnabled}
        onChange={(pct) => {
          const opacity = pct / 100;
          if (activeBgMode === 'block') {
            onUpdate({
              bgOpacity: opacity,
              boxEnabled: opacity > 0,
              textBg: textLayer.textBg ? { ...textLayer.textBg, opacity } : undefined,
            });
          } else {
            onUpdate({
              bgOpacity: opacity,
              textBg: {
                mode: activeBgMode,
                color: effBgColor,
                opacity,
                radius: effBgRadius,
                padX: effBgPadH,
                padY: effBgPadTop,
                padTop: effBgPadTop,
                padBottom: effBgPadBottom,
              },
            });
          }
        }}
      />

      <IxSubLabel>圆角与内边距</IxSubLabel>
      <IxSlider
        label="圆角"
        value={effBgRadius}
        min={0}
        max={200}
        step={1}
        defaultValue={activeBgMode === 'block' ? 33 : 12}
        unit="px"
        disabled={!isTextBgEnabled}
        onChange={(radius) => {
          if (activeBgMode === 'block') {
            onUpdate({
              radius,
              textBg: textLayer.textBg ? { ...textLayer.textBg, radius } : undefined,
            });
          } else {
            onUpdate({
              textBg: {
                mode: activeBgMode,
                color: effBgColor,
                opacity: effBgOpacityPct / 100,
                radius,
                padX: effBgPadH,
                padY: effBgPadTop,
                padTop: effBgPadTop,
                padBottom: effBgPadBottom,
              },
            });
          }
        }}
      />

      {activeBgMode === 'block' ? (
        <>
          <IxRow label="四边独立">
            <IxSwitch checked={independentPad} onChange={setIndependentPad} />
          </IxRow>
          {!independentPad ? (
            <>
              <IxSlider
                label="水平边距"
                value={pLeft}
                min={0}
                max={200}
                step={1}
                defaultValue={40}
                unit="px"
                onChange={(val) => onUpdate({ padLeft: val, padRight: val, paddingX: val })}
              />
              <IxSlider
                label="垂直边距"
                value={pTop}
                min={0}
                max={200}
                step={1}
                defaultValue={28}
                unit="px"
                onChange={(val) => onUpdate({ padTop: val, padBottom: val, paddingY: val })}
              />
            </>
          ) : (
            <>
              <IxSlider
                label="上边距"
                value={pTop}
                min={0}
                max={200}
                step={1}
                defaultValue={40}
                unit="px"
                onChange={(padTop) => onUpdate({ padTop })}
              />
              <IxSlider
                label="下边距"
                value={pBottom}
                min={0}
                max={200}
                step={1}
                defaultValue={40}
                unit="px"
                onChange={(padBottom) => onUpdate({ padBottom })}
              />
              <IxSlider
                label="左边距"
                value={pLeft}
                min={0}
                max={200}
                step={1}
                defaultValue={40}
                unit="px"
                onChange={(padLeft) => onUpdate({ padLeft })}
              />
              <IxSlider
                label="右边距"
                value={pRight}
                min={0}
                max={200}
                step={1}
                defaultValue={40}
                unit="px"
                onChange={(padRight) => onUpdate({ padRight })}
              />
            </>
          )}
        </>
      ) : (
        <>
          <IxSlider
            label="水平边距"
            value={effBgPadH}
            min={0}
            max={100}
            step={1}
            defaultValue={18}
            unit="px"
            disabled={!isTextBgEnabled}
            onChange={(padX) =>
              onUpdate({
                textBg: {
                  mode: activeBgMode,
                  color: effBgColor,
                  opacity: effBgOpacityPct / 100,
                  radius: effBgRadius,
                  padX,
                  padY: effBgPadTop,
                  padTop: effBgPadTop,
                  padBottom: effBgPadBottom,
                },
              })
            }
          />
          <IxSlider
            label="上边距"
            value={effBgPadTop}
            min={0}
            max={100}
            step={1}
            defaultValue={8}
            unit="px"
            disabled={!isTextBgEnabled}
            onChange={(padTop) =>
              onUpdate({
                textBg: {
                  mode: activeBgMode,
                  color: effBgColor,
                  opacity: effBgOpacityPct / 100,
                  radius: effBgRadius,
                  padX: effBgPadH,
                  padY: padTop,
                  padTop,
                  padBottom: effBgPadBottom,
                },
              })
            }
          />
          <IxSlider
            label="下边距"
            value={effBgPadBottom}
            min={0}
            max={100}
            step={1}
            defaultValue={8}
            unit="px"
            disabled={!isTextBgEnabled}
            onChange={(padBottom) =>
              onUpdate({
                textBg: {
                  mode: activeBgMode,
                  color: effBgColor,
                  opacity: effBgOpacityPct / 100,
                  radius: effBgRadius,
                  padX: effBgPadH,
                  padY: effBgPadTop,
                  padTop: effBgPadTop,
                  padBottom,
                },
              })
            }
          />
        </>
      )}

      <IxSubLabel>边框</IxSubLabel>
      <IxRow label="启用边框" disabled={!isBoxActive}>
        <IxSwitch
          checked={Boolean(stroke.width > 0)}
          disabled={!isBoxActive}
          onChange={(enabled) =>
            onUpdate({
              stroke: {
                color: stroke.color || '#00F2FE',
                width: enabled ? (stroke.width > 0 ? stroke.width : 5) : 0,
              },
            })
          }
        />
      </IxRow>

      {isBoxActive && stroke.width > 0 && (
        <>
          <IxSlider
            label="边框宽度"
            value={stroke.width || 0}
            min={0}
            max={24}
            defaultValue={5}
            unit="px"
            onChange={(width) => onUpdate({ stroke: { ...stroke, width } })}
          />
          <IxRow label="渐变边框">
            <IxSwitch
              checked={hasGradientBorder}
              onChange={(enabled) => {
                if (enabled) {
                  onUpdate({
                    stroke: {
                      color: stroke.color || '#00F2FE',
                      width: stroke.width > 0 ? stroke.width : 5,
                    },
                    borderGradient: {
                      type: 'linear',
                      angle: 135,
                      colors: ['#00F2FE', '#EC4899'],
                    },
                    borderGlow: false,
                  });
                } else {
                  onUpdate({ borderGradient: null, borderGlow: false, borderAnim: 'none' });
                }
              }}
            />
          </IxRow>

          {hasGradientBorder && textLayer.borderGradient ? (
            <>
              <IxRow
                label="渐变起色"
                onReset={() =>
                  onUpdate({
                    borderGradient: {
                      type: 'linear',
                      angle: textLayer.borderGradient?.angle ?? 135,
                      colors: ['#00F2FE', textLayer.borderGradient?.colors?.[1] || '#EC4899'],
                    },
                  })
                }
              >
                <IxColor
                  value={textLayer.borderGradient.colors[0] || '#00F2FE'}
                  onChange={(c1) =>
                    onUpdate({
                      borderGradient: {
                        type: 'linear',
                        angle: textLayer.borderGradient?.angle ?? 135,
                        colors: [c1, textLayer.borderGradient?.colors?.[1] || '#EC4899'],
                      },
                    })
                  }
                />
              </IxRow>
              <IxRow
                label="渐变终色"
                onReset={() =>
                  onUpdate({
                    borderGradient: {
                      type: 'linear',
                      angle: textLayer.borderGradient?.angle ?? 135,
                      colors: [textLayer.borderGradient?.colors?.[0] || '#00F2FE', '#EC4899'],
                    },
                  })
                }
              >
                <IxColor
                  value={textLayer.borderGradient.colors[1] || '#EC4899'}
                  onChange={(c2) =>
                    onUpdate({
                      borderGradient: {
                        type: 'linear',
                        angle: textLayer.borderGradient?.angle ?? 135,
                        colors: [textLayer.borderGradient?.colors?.[0] || '#00F2FE', c2],
                      },
                    })
                  }
                />
              </IxRow>
              <IxSlider
                label="渐变角度"
                value={textLayer.borderGradient.angle ?? 135}
                min={0}
                max={360}
                step={5}
                defaultValue={135}
                unit="°"
                onChange={(angle) =>
                  onUpdate({
                    borderGradient: {
                      type: 'linear',
                      angle,
                      colors: textLayer.borderGradient?.colors || ['#00F2FE', '#EC4899'],
                    },
                  })
                }
              />
              <IxRow label="双色发光">
                <IxSwitch
                  checked={textLayer.borderGlow === true}
                  onChange={(borderGlow) => onUpdate({ borderGlow })}
                />
              </IxRow>
            </>
          ) : (
            <>
              <IxRow
                label="边框颜色"
                onReset={() => onUpdate({ stroke: { ...stroke, color: '#FFD700' } })}
              >
                <IxColor
                  value={stroke.color || '#FFD700'}
                  onChange={(color) => onUpdate({ stroke: { ...stroke, color } })}
                />
              </IxRow>
              <IxRow label="边框样式">
                <IxSegmented<'solid' | 'dashed' | 'dotted' | 'double'>
                  value={textLayer.borderStyle || 'solid'}
                  options={[
                    { value: 'solid', label: '实线' },
                    { value: 'dashed', label: '虚线' },
                    { value: 'dotted', label: '点线' },
                    { value: 'double', label: '双线' },
                  ]}
                  onChange={(borderStyle) => onUpdate({ borderStyle })}
                />
              </IxRow>
              <IxRow label="生效位置">
                <IxSelect
                  value={textLayer.borderSides || 'all'}
                  options={[
                    { label: '四周全包', value: 'all' },
                    { label: '仅上方', value: 'top' },
                    { label: '仅下方', value: 'bottom' },
                    { label: '仅左侧', value: 'left' },
                    { label: '仅右侧', value: 'right' },
                    { label: '上下边', value: 'top-bottom' },
                    { label: '左右边', value: 'left-right' },
                  ]}
                  onChange={(borderSides) =>
                    onUpdate({ borderSides: borderSides as TextCardLayer['borderSides'] })
                  }
                />
              </IxRow>
            </>
          )}

          <IxSlider
            label="边框透明"
            value={Math.round((textLayer.borderOpacity ?? 1) * 100)}
            min={0}
            max={100}
            defaultValue={100}
            unit="%"
            onChange={(val) => onUpdate({ borderOpacity: val / 100 })}
          />

          <IxRow label="边框动效">
            <IxSelect
              value={textLayer.borderAnim || 'none'}
              options={[
                { label: '静止', value: 'none' },
                { label: '流光跑马灯', value: 'marquee' },
                { label: '霓虹呼吸脉冲', value: 'pulse' },
              ]}
              onChange={(anim) => {
                const borderAnim = anim as NonNullable<TextCardLayer['borderAnim']>;
                const patch: Partial<TextCardLayer> = { borderAnim };
                if (
                  borderAnim !== 'none' &&
                  (!textLayer.borderGradient || (textLayer.borderGradient.colors?.length || 0) < 2)
                ) {
                  patch.borderGradient = {
                    type: 'linear',
                    angle: 135,
                    colors: [stroke.color || '#00F2FE', '#EC4899'],
                  };
                  if (!(stroke.width > 0)) {
                    patch.stroke = { color: stroke.color || '#00F2FE', width: 5 };
                  }
                }
                onUpdate(patch);
              }}
            />
          </IxRow>

          {textLayer.borderAnim && textLayer.borderAnim !== 'none' && (
            <IxSlider
              label="动效转速"
              value={textLayer.borderAnimSpeed ?? 3.5}
              min={0.8}
              max={10}
              step={0.2}
              defaultValue={3.5}
              unit="s"
              onChange={(borderAnimSpeed) => onUpdate({ borderAnimSpeed })}
            />
          )}
        </>
      )}

      <IxSubLabel>特效</IxSubLabel>
      <IxRow label="边缘羽化" disabled={!isBoxActive}>
        <IxSwitch
          checked={Boolean(feather.enabled)}
          disabled={!isBoxActive}
          onChange={(enabled) => onUpdate({ feather: { ...feather, enabled } })}
        />
      </IxRow>
      {isBoxActive && feather.enabled && (
        <>
          <IxRow label="羽化方向">
            <IxSelect
              value={feather.dir || 'bottom'}
              options={[
                { label: '底部透明', value: 'bottom' },
                { label: '顶部透明', value: 'top' },
                { label: '左侧透明', value: 'left' },
                { label: '右侧透明', value: 'right' },
                { label: '左右双向', value: 'left-right' },
                { label: '上下双向', value: 'top-bottom' },
                { label: '四周边缘', value: 'radial' },
              ]}
              onChange={(dir) =>
                onUpdate({ feather: { ...feather, dir: dir as typeof feather.dir } })
              }
            />
          </IxRow>
          <IxSlider
            label="实体边界"
            value={feather.start ?? 50}
            min={0}
            max={100}
            defaultValue={50}
            unit="%"
            onChange={(start) => onUpdate({ feather: { ...feather, start } })}
          />
          <IxSlider
            label="全透边界"
            value={feather.end ?? 100}
            min={0}
            max={100}
            defaultValue={100}
            unit="%"
            onChange={(end) => onUpdate({ feather: { ...feather, end } })}
          />
        </>
      )}

      <IxRow label="磨砂模糊" disabled={!isBoxActive}>
        <IxSwitch
          checked={Boolean(backdropBlur.enabled)}
          disabled={!isBoxActive}
          onChange={(enabled) => onUpdate({ backdropBlur: { ...backdropBlur, enabled } })}
        />
      </IxRow>
      {isBoxActive && backdropBlur.enabled && (
        <IxSlider
          label="模糊强度"
          value={backdropBlur.amount ?? 10}
          min={1}
          max={40}
          defaultValue={10}
          unit="px"
          onChange={(amount) => onUpdate({ backdropBlur: { ...backdropBlur, amount } })}
        />
      )}

      <IxRow label="背景发光" disabled={!isBoxActive}>
        <IxSwitch
          checked={boxGlowEnabled}
          disabled={!isBoxActive}
          onChange={(enabled) => updateBoxGlow({ enabled })}
        />
      </IxRow>
      {isBoxActive && boxGlowEnabled && (
        <>
          <IxRow
            label="发光颜色"
            onReset={() => updateBoxGlow({ enabled: true, hex: '#F97316' })}
          >
            <IxColor
              value={boxGlowColor}
              onChange={(hex) => updateBoxGlow({ enabled: true, hex })}
            />
          </IxRow>
          <IxSlider
            label="光晕范围"
            value={boxGlowBlur}
            min={4}
            max={64}
            defaultValue={22}
            unit="px"
            onChange={(blur) => updateBoxGlow({ enabled: true, blur })}
          />
          <IxSlider
            label="发光强度"
            value={boxGlowAlpha}
            min={15}
            max={100}
            defaultValue={90}
            unit="%"
            onChange={(alphaPercent) => updateBoxGlow({ enabled: true, alphaPercent })}
          />
        </>
      )}

      <IxRow label="艺术笔刷">
        <IxSwitch
          checked={Boolean(brush.enabled)}
          onChange={(enabled) => onUpdate({ brush: { ...brush, enabled } })}
        />
      </IxRow>
      {brush.enabled && (
        <>
          <IxRow label="笔刷风格">
            <IxSelect
              value={brush.style || 'acrylic'}
              options={[
                { label: '丙烯干画拉丝', value: 'acrylic' },
                { label: '水彩通透水痕', value: 'watercolor' },
                { label: '粗砺宣纸飞白', value: 'drybrush' },
                { label: '复古手撕纸边', value: 'tornpaper' },
              ]}
              onChange={(style) =>
                onUpdate({
                  brush: { ...brush, enabled: true, style: style as typeof brush.style },
                })
              }
            />
          </IxRow>
          <IxSlider
            label="笔刷宽度"
            value={brush.width ?? 0}
            min={0}
            max={1080}
            step={2}
            defaultValue={0}
            unit="px"
            title="0 = 自动适配文字宽度"
            onChange={(width) => onUpdate({ brush: { ...brush, width } })}
          />
          <IxSlider
            label="笔刷高度"
            value={brush.height ?? 0}
            min={0}
            max={600}
            step={2}
            defaultValue={0}
            unit="px"
            title="0 = 自动适配文字高度"
            onChange={(height) => onUpdate({ brush: { ...brush, height } })}
          />
          <IxSlider
            label="实心度"
            value={brush.solidity ?? 100}
            min={0}
            max={100}
            step={1}
            defaultValue={100}
            unit="%"
            onChange={(solidity) => onUpdate({ brush: { ...brush, solidity } })}
          />
          <IxSlider
            label="笔刷 X"
            value={brush.offsetX ?? 0}
            min={-500}
            max={500}
            step={1}
            defaultValue={0}
            unit="px"
            onChange={(offsetX) => onUpdate({ brush: { ...brush, offsetX } })}
          />
          <IxSlider
            label="笔刷 Y"
            value={brush.offsetY ?? 0}
            min={-500}
            max={500}
            step={1}
            defaultValue={0}
            unit="px"
            onChange={(offsetY) => onUpdate({ brush: { ...brush, offsetY } })}
          />
        </>
      )}
    </IxSection>
  );
};
