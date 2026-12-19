import React from 'react';
import type {
  GradientFill,
  LayerAnimType,
  TextCardLayer,
  WaCardLayer,
  WaCardVariant,
  WaFestiveDecorStyle,
  WaIconStyle,
} from '../../../shared/types.js';
import {
  WA_FESTIVE_DEFAULT_EYEBROW,
  WA_FESTIVE_THEMES,
  WA_PILL_THEMES,
  WA_VARIANT_LABELS,
  WA_CARD_SHADOW_PRESET,
  getWaDefaultTextForVariant,
  getWaScalePct,
  buildWaVariantPatch,
  buildWaFestiveThemePatch,
  buildWaPillThemePatch,
  buildWaAbsoluteScalePatch,
  buildWaResetStylePatch,
  buildWaFullWidthPatch,
  resolveWaContent,
  resolveWaFestiveTheme,
  WA_PHONE_LINE_RE,
} from '../../../shared/wa-card.js';
import {
  extractUniformRichColor,
  hasInlineColorTags,
  stripInlineColorTags,
} from '../../../shared/rich-runs.js';
import { reversePhoneLines } from '../../../shared/phone-groups.js';
import { stripRichTextTags } from '../../../remotion/components/TextCard.js';
import { ALL_FONTS } from '../../../shared/fonts.js';
import * as api from '../../api/index.js';
import { RichTextEditor } from './RichTextEditor.js';
import {
  IxButton,
  IxColor,
  IxNote,
  IxRow,
  IxSection,
  IxSegmented,
  IxSelect,
  IxSlider,
  IxSubLabel,
  IxSwitch,
} from '../inspector/ix.js';

interface WaCardInspectorProps {
  layer: WaCardLayer;
  activeRow: any;
  canvasW?: number;
  updateRow?: (rowId: string, patch: any) => void;
  onPatch: (patch: Partial<WaCardLayer>) => void;
}

const ICON_OPTIONS: Array<{ label: string; value: WaIconStyle }> = [
  { label: 'WhatsApp 经典圆标', value: 'whatsapp-classic' },
  { label: 'WhatsApp 纯绿无边', value: 'whatsapp-clean' },
  { label: 'WhatsApp 圆角方标', value: 'whatsapp-square' },
  { label: 'WhatsApp 胶囊角标', value: 'whatsapp-badge' },
  { label: 'Telegram 纸飞机', value: 'telegram-classic' },
  { label: '电话听筒', value: 'phone-call' },
  { label: '无图标（纯号码）', value: 'none' },
  { label: '本地自定义图片…', value: 'custom' },
];

const WEIGHT_OPTIONS = [
  { label: '常规 400', value: '400' },
  { label: '中等 500', value: '500' },
  { label: '半粗 600', value: '600' },
  { label: '粗体 700', value: '700' },
  { label: '特粗 800', value: '800' },
  { label: '黑体 900', value: '900' },
];

export const WaCardInspector: React.FC<WaCardInspectorProps> = ({
  layer,
  activeRow,
  canvasW = 1080,
  updateRow,
  onPatch,
}) => {
  const isPill = layer.variant === 'dual-pill';
  const isFestive = layer.variant === 'festive-banner';
  const isFree = layer.variant === 'free';
  const isFixed = layer.sizing === 'fixed';
  const isFullWidth = layer.sizing === 'fullWidth';
  const isBoxOn = layer.boxEnabled !== false;
  const cw = Math.max(720, Math.round(canvasW));

  const scalePct = getWaScalePct(layer);
  const applyScale = (pct: number) => {
    onPatch(buildWaAbsoluteScalePatch(layer, pct, cw));
  };

  const setFixedWidth = (w: number) => {
    const nw = Math.max(160, Math.min(cw, Math.round(w)));
    onPatch({ w: nw, x: Math.round(layer.x + layer.w / 2 - nw / 2) });
  };

  const rowOverride: string | undefined =
    !layer.fixedText && activeRow?.texts?.[layer.slot]
      ? String(activeRow.texts[layer.slot]).trim()
      : undefined;

  const resolvedContent = React.useMemo(
    () => resolveWaContent(layer, rowOverride),
    [layer, rowOverride]
  );
  const effectivePhones = resolvedContent.phones.join('\n');
  const effectiveBody = resolvedContent.body;
  const freePhonesOnly = isFree && layer.freeOrder === 'phones-only';
  const hasBody = !freePhonesOnly && Boolean(effectiveBody.trim());
  const phoneCount = resolvedContent.phones.length;
  const effPhoneLayout =
    layer.phoneLayout || (layer.variant === 'sandwich' ? 'horizontal' : 'vertical');

  const syncRowSlotText = (nextPhones: string, nextBody: string) => {
    if (!updateRow || !activeRow?.id || !layer.slot || layer.fixedText || !rowOverride) return;
    const rawLines = rowOverride.split(/\r?\n/);
    const hadRowPhones = rawLines.some((l) => WA_PHONE_LINE_RE.test(stripRichTextTags(l).trim()));
    const hadRowBody = rawLines.some((l) => l.trim() && !WA_PHONE_LINE_RE.test(stripRichTextTags(l).trim()));
    const combined = [
      hadRowPhones ? nextPhones.trim() : '',
      hadRowBody ? nextBody.trim() : '',
    ]
      .filter(Boolean)
      .join('\n');
    if (combined !== rowOverride) {
      updateRow(activeRow.id, {
        texts: { ...(activeRow.texts || {}), [layer.slot]: combined },
      });
    }
  };

  const handleChangePhones = (nextPhones: string) => {
    const uniformColor = extractUniformRichColor(nextPhones);
    onPatch({
      phones: nextPhones,
      ...(uniformColor ? { phoneColor: uniformColor } : {}),
    });
    syncRowSlotText(nextPhones, effectiveBody);
  };

  const handleChangeDefaultText = (nextBody: string) => {
    const uniformColor = extractUniformRichColor(nextBody);
    onPatch({
      defaultText: nextBody,
      ...(uniformColor ? { textColor: uniformColor } : {}),
    });
    syncRowSlotText(effectivePhones, nextBody);
  };

  // 全局改色自动清理冲突的整段/局部行内 [color=...] 标签，彻底解决改色不生效的问题
  const handleChangePhoneColor = (hex: string) => {
    const patch: Partial<WaCardLayer> = { phoneColor: hex };
    if (hasInlineColorTags(effectivePhones)) {
      const cleaned = stripInlineColorTags(effectivePhones);
      patch.phones = cleaned;
      syncRowSlotText(cleaned, effectiveBody);
    }
    onPatch(patch);
  };

  const handleChangeTextColor = (hex: string) => {
    const patch: Partial<WaCardLayer> = { textColor: hex };
    if (hasInlineColorTags(effectiveBody)) {
      const cleaned = stripInlineColorTags(effectiveBody);
      patch.defaultText = cleaned;
      syncRowSlotText(effectivePhones, cleaned);
    }
    onPatch(patch);
  };

  const feather = layer.feather || { enabled: false, dir: 'left-right' as const, start: 55, end: 100 };
  const backdropBlur = layer.backdropBlur || { enabled: false, amount: 10 };
  const bgOpacityPct = Math.round((layer.bgOpacity ?? 1) * 100);
  const bgGradient: GradientFill | null =
    layer.bgGradient && Array.isArray(layer.bgGradient.colors) && layer.bgGradient.colors.length >= 2
      ? layer.bgGradient
      : null;

  const updateWidthMode = (sizing: 'fullWidth' | 'auto' | 'fixed') => {
    if (sizing === 'fullWidth') {
      onPatch(buildWaFullWidthPatch(layer, cw));
    } else if (sizing === 'auto') {
      onPatch({
        sizing: 'auto',
        cardRadius: layer.cardRadius === 0 ? 16 : layer.cardRadius,
      });
    } else {
      onPatch({ sizing: 'fixed', w: Math.min(cw, layer.w || 880) });
    }
  };

  const fontOptions = (() => {
    const list = ALL_FONTS.map((f: any) => ({
      label: f.label || f.name || f.value,
      value: f.value,
    }));
    if (!list.some((f) => f.value === layer.fontFamily)) {
      list.unshift({ label: '当前字体', value: layer.fontFamily });
    }
    return list;
  })();

  const pickCustomIcon = async () => {
    try {
      const files = await api.pickFiles({
        kind: 'image',
        multiple: false,
        title: '选择号码图标图片',
      });
      if (files && files[0]) onPatch({ iconStyle: 'custom', customIconSrc: files[0] });
    } catch (err) {
      console.error('pick icon failed', err);
    }
  };

  const pillThemeOptions = [
    ...WA_PILL_THEMES.map((t) => ({ value: t.id, label: t.label })),
    ...(layer.pillColor ? [{ value: '__custom__', label: '自定义颜色' }] : []),
  ];

  return (
    <>
      <IxSection
        id="lyr-wa-content"
        title="号码与文案"
        summary={`${phoneCount} 个号码${hasBody ? '' : ' · 仅号码'}`}
        defaultOpen={true}
      >
        <IxRow
          label="固定内容"
          title="开启后锁定当前号码和文案，不受批量表格覆盖"
        >
          <IxSwitch
            checked={Boolean(layer.fixedText)}
            onChange={(fixedText) =>
              onPatch(
                fixedText
                  ? { fixedText: true, phones: effectivePhones, defaultText: effectiveBody }
                  : { fixedText: false }
              )
            }
          />
        </IxRow>

        <IxSubLabel
          right={
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {phoneCount >= 2 && (
                <IxButton
                  onClick={() => handleChangePhones(reversePhoneLines(effectivePhones))}
                  title="上下对调双号显示顺序（保留各自颜色与样式）"
                  style={{ height: 20, padding: '0 6px', fontSize: 10 }}
                >
                  ⇅ 换位
                </IxButton>
              )}
              <span className="ix-note">一行一个</span>
            </div>
          }
        >
          联系号码
        </IxSubLabel>
        <RichTextEditor
          value={effectivePhones}
          onChange={handleChangePhones}
          defaultTextColor={layer.phoneColor}
          placeholder="+"
          minRows={2}
          style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}
        />

        <IxSubLabel
          right={
            <IxButton
              onClick={() =>
                handleChangeDefaultText(hasBody ? '' : getWaDefaultTextForVariant(layer.variant))
              }
              style={{ height: 20, padding: '0 6px', fontSize: 10 }}
            >
              {hasBody ? '清空文案' : '填入示例'}
            </IxButton>
          }
        >
          引导文案
        </IxSubLabel>
        <RichTextEditor
          value={effectiveBody}
          onChange={handleChangeDefaultText}
          defaultTextColor={layer.textColor}
          placeholder="留空则仅渲染紧凑号码条"
          minRows={2}
        />

        {rowOverride && (
          <IxNote>
            当前任务已关联表格「{layer.slot}」列内容；在此修改会同步更新表格与当前画布预览（开启「固定内容」可锁定不受表格影响）。
          </IxNote>
        )}
      </IxSection>

      <IxSection
        id="lyr-wa-style"
        title="版式与背景"
        summary={
          isFree
            ? `自由定制 · ${isBoxOn ? (feather.enabled ? '羽化底板' : '有底板') : '透明无框'}`
            : WA_VARIANT_LABELS[layer.variant]
        }
        defaultOpen={true}
      >
        <IxRow label="模式">
          <IxSegmented<WaCardVariant>
            value={layer.variant}
            options={[
              { value: 'dual-pill', label: '胶囊' },
              { value: 'festive-banner', label: '圣诞' },
              { value: 'phones-first', label: '上号' },
              { value: 'text-first', label: '上文' },
              { value: 'sandwich', label: '三明治' },
              { value: 'free', label: '自由' },
            ]}
            onChange={(v) => onPatch(buildWaVariantPatch(layer, v, cw))}
          />
        </IxRow>

        {isFestive && (() => {
          const activeFestive = resolveWaFestiveTheme(layer.pillTheme);
          return (
            <>
              <IxRow label="圣诞主题">
                <IxSelect
                  value={activeFestive.id}
                  options={WA_FESTIVE_THEMES.map((t) => ({ value: t.id, label: t.label }))}
                  onChange={(id) => onPatch(buildWaFestiveThemePatch(layer, id))}
                />
              </IxRow>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(5, 1fr)',
                  gap: 5,
                  padding: '2px 0 6px',
                }}
              >
                {WA_FESTIVE_THEMES.map((t) => {
                  const isAct = activeFestive.id === t.id && !layer.bannerBg;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={`一键套用「${t.label}」`}
                      onClick={() => onPatch(buildWaFestiveThemePatch(layer, t.id))}
                      style={{
                        height: 24,
                        borderRadius: 6,
                        padding: 0,
                        cursor: 'pointer',
                        overflow: 'hidden',
                        border: isAct ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.22)',
                        background: `linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 48%, ${t.bannerColor} 48%, ${t.bannerColor} 100%)`,
                        boxShadow: isAct ? '0 0 0 1px rgba(56,189,248,0.45)' : undefined,
                      }}
                    />
                  );
                })}
              </div>
              <IxRow label="圣诞挂件">
                <IxSelect
                  value={layer.festiveDecor || activeFestive.defaultDecor}
                  options={[
                    { value: 'xmas-classic', label: '红蝴蝶结 + 松枝双金铃' },
                    { value: 'xmas-gold-bow', label: '鎏金蝴蝶结 + 松枝双金铃' },
                    { value: 'xmas-snow-only', label: '仅雪花冰晶（简洁）' },
                    { value: 'none', label: '无节日挂件' },
                  ]}
                  onChange={(v) => onPatch({ festiveDecor: v as WaFestiveDecorStyle })}
                />
              </IxRow>
              <IxRow
                label="顶部提示"
                title="号码上方的小标题（如 Message me on WhatsApp），清空则隐藏"
              >
                <input
                  type="text"
                  className="ix-input"
                  value={
                    layer.eyebrowText !== undefined
                      ? layer.eyebrowText
                      : WA_FESTIVE_DEFAULT_EYEBROW
                  }
                  placeholder="留空隐藏顶部提示语"
                  onChange={(e) => onPatch({ eyebrowText: e.target.value })}
                />
              </IxRow>
              <IxRow
                label="底栏颜色"
                onReset={() => onPatch({ bannerBg: undefined })}
              >
                <IxColor
                  value={layer.bannerBg || activeFestive.bannerColor}
                  onChange={(bannerBg) => onPatch({ bannerBg })}
                />
              </IxRow>
              <IxRow
                label="外框颜色"
                onReset={() => onPatch({ cardBorderColor: activeFestive.borderColor })}
              >
                <IxColor
                  value={layer.cardBorderColor || activeFestive.borderColor}
                  onChange={(cardBorderColor) => onPatch({ cardBorderColor })}
                />
              </IxRow>
            </>
          );
        })()}

        {isFree && (
          <>
            <IxRow label="排布顺序">
              <IxSegmented<NonNullable<WaCardLayer['freeOrder']>>
                value={layer.freeOrder || 'phones-top'}
                options={[
                  { value: 'phones-top', label: '上号' },
                  { value: 'text-top', label: '上文' },
                  { value: 'sandwich', label: '夹心' },
                  { value: 'phones-only', label: '仅号码' },
                ]}
                onChange={(freeOrder) => onPatch({ freeOrder })}
              />
            </IxRow>
            <IxRow label="对齐方式">
              <IxSegmented<'left' | 'center' | 'right'>
                value={layer.contentAlign || 'center'}
                options={[
                  { value: 'left', label: '左对齐' },
                  { value: 'center', label: '居中' },
                  { value: 'right', label: '右对齐' },
                ]}
                onChange={(contentAlign) => onPatch({ contentAlign })}
              />
            </IxRow>
          </>
        )}

        <IxRow label="号码排列">
          <IxSegmented<'vertical' | 'horizontal'>
            value={effPhoneLayout}
            options={[
              { value: 'vertical', label: '竖排' },
              { value: 'horizontal', label: '横排' },
            ]}
            onChange={(phoneLayout) => onPatch({ phoneLayout })}
          />
        </IxRow>

        {!isPill && !isFestive && (
          <IxRow label="宽度模式">
            <IxSegmented<'fullWidth' | 'auto' | 'fixed'>
              value={layer.sizing || 'auto'}
              options={[
                { value: 'fullWidth', label: '通栏满宽' },
                { value: 'auto', label: '自适应' },
                { value: 'fixed', label: '定宽' },
              ]}
              onChange={updateWidthMode}
            />
          </IxRow>
        )}

        {!isFestive && (
          <>
        <IxSubLabel
          right={
            !isPill ? (
              <IxButton
                onClick={() =>
                  onPatch({
                    boxEnabled: true,
                    feather: { enabled: true, dir: 'left-right', start: 55, end: 100 },
                    cardBorderWidth: 0,
                    cardShadow: undefined,
                  })
                }
                title="一键设置为左右透明渐隐横向横幅（与标题卡一致）"
                style={{ height: 20, padding: '0 6px', fontSize: 10 }}
              >
                左右渐隐
              </IxButton>
            ) : undefined
          }
        >
          背景与透明渐变
        </IxSubLabel>

        {isPill && (
          <>
            <IxRow label="胶囊主题">
              <IxSelect
                value={layer.pillColor ? '__custom__' : layer.pillTheme || 'emerald-green'}
                options={pillThemeOptions}
                onChange={(id) => {
                  if (id !== '__custom__') onPatch(buildWaPillThemePatch(layer, id));
                }}
              />
            </IxRow>
            <IxRow label="胶囊主色" onReset={() => onPatch({ pillColor: undefined, cardBorderColor: undefined })}>
              <IxColor
                value={
                  layer.pillColor ||
                  WA_PILL_THEMES.find((t) => t.id === layer.pillTheme)?.color ||
                  '#059669'
                }
                onChange={(hex) => onPatch({ pillColor: hex, cardBorderColor: undefined })}
              />
            </IxRow>
          </>
        )}

        {(!isPill || hasBody) && (
          <IxRow label={isPill ? '托盘背景' : '启用背景'}>
            <IxSwitch
              checked={isBoxOn}
              onChange={(boxEnabled) => onPatch({ boxEnabled })}
            />
          </IxRow>
        )}

        {(!isPill || hasBody) && isBoxOn && (
          <>
            <IxRow label="填充方式">
              <IxSegmented<'solid' | 'gradient'>
                value={bgGradient ? 'gradient' : 'solid'}
                options={[
                  { value: 'solid', label: '纯色' },
                  { value: 'gradient', label: '渐变' },
                ]}
                onChange={(mode) => {
                  if (mode === 'solid') {
                    onPatch({ bgGradient: null });
                  } else {
                    const c1 = layer.cardBg || '#FFFFFF';
                    onPatch({
                      bgGradient: {
                        type: 'linear',
                        angle: 90,
                        colors: [c1, c1.toUpperCase() === '#FFFFFF' ? '#E2E8F0' : '#0F172A'],
                      },
                    });
                  }
                }}
              />
            </IxRow>

            {!bgGradient ? (
              <IxRow
                label={isPill ? '托盘底色' : '卡片底色'}
                onReset={() => onPatch({ cardBg: '#FFFFFF' })}
              >
                <IxColor
                  value={layer.cardBg || '#FFFFFF'}
                  onChange={(cardBg) => onPatch({ cardBg })}
                />
              </IxRow>
            ) : (
              <>
                <IxRow label="渐变方向">
                  <IxSegmented<'linear' | 'radial'>
                    value={bgGradient.type || 'linear'}
                    options={[
                      { value: 'linear', label: '线性' },
                      { value: 'radial', label: '径向' },
                    ]}
                    onChange={(type) => onPatch({ bgGradient: { ...bgGradient, type } })}
                  />
                </IxRow>
                <IxRow label="起始色">
                  <IxColor
                    value={bgGradient.colors[0] || '#FFFFFF'}
                    onChange={(c) =>
                      onPatch({
                        bgGradient: { ...bgGradient, colors: [c, bgGradient.colors[1] || '#CBD5E1'] },
                      })
                    }
                  />
                </IxRow>
                <IxRow label="结束色">
                  <IxColor
                    value={bgGradient.colors[1] || '#CBD5E1'}
                    onChange={(c) =>
                      onPatch({
                        bgGradient: { ...bgGradient, colors: [bgGradient.colors[0] || '#FFFFFF', c] },
                      })
                    }
                  />
                </IxRow>
                {bgGradient.type !== 'radial' && (
                  <IxSlider
                    label="渐变角度"
                    value={bgGradient.angle ?? 90}
                    min={0}
                    max={360}
                    step={5}
                    defaultValue={90}
                    unit="°"
                    onChange={(angle) => onPatch({ bgGradient: { ...bgGradient, angle } })}
                  />
                )}
              </>
            )}

            <IxSlider
              label="背景透明"
              value={bgOpacityPct}
              min={0}
              max={100}
              defaultValue={100}
              unit="%"
              onChange={(val) => onPatch({ bgOpacity: Number((val / 100).toFixed(2)) })}
            />

            <IxRow label="边缘羽化">
              <IxSwitch
                checked={Boolean(feather.enabled)}
                onChange={(enabled) =>
                  onPatch({
                    feather: { ...feather, dir: feather.dir || 'left-right', enabled },
                    ...(enabled ? { cardBorderWidth: 0, cardShadow: undefined } : {}),
                  })
                }
              />
            </IxRow>
            {feather.enabled && (
              <>
                <IxRow label="羽化方向">
                  <IxSelect
                    value={feather.dir || 'left-right'}
                    options={[
                      { label: '左右双向', value: 'left-right' },
                      { label: '上下双向', value: 'top-bottom' },
                      { label: '底部透明', value: 'bottom' },
                      { label: '顶部透明', value: 'top' },
                      { label: '左侧透明', value: 'left' },
                      { label: '右侧透明', value: 'right' },
                      { label: '四周边缘', value: 'radial' },
                    ]}
                    onChange={(dir) =>
                      onPatch({ feather: { ...feather, dir: dir as NonNullable<TextCardLayer['feather']>['dir'] } })
                    }
                  />
                </IxRow>
                <IxSlider
                  label="实体边界"
                  value={feather.start ?? 55}
                  min={0}
                  max={100}
                  defaultValue={55}
                  unit="%"
                  onChange={(start) => onPatch({ feather: { ...feather, start } })}
                />
                <IxSlider
                  label="全透边界"
                  value={feather.end ?? 100}
                  min={0}
                  max={100}
                  defaultValue={100}
                  unit="%"
                  onChange={(end) => onPatch({ feather: { ...feather, end } })}
                />
              </>
            )}

            <IxRow label="磨砂模糊">
              <IxSwitch
                checked={Boolean(backdropBlur.enabled)}
                onChange={(enabled) => onPatch({ backdropBlur: { ...backdropBlur, enabled } })}
              />
            </IxRow>
            {backdropBlur.enabled && (
              <IxSlider
                label="模糊强度"
                value={backdropBlur.amount ?? 10}
                min={1}
                max={40}
                defaultValue={10}
                unit="px"
                onChange={(amount) => onPatch({ backdropBlur: { ...backdropBlur, amount } })}
              />
            )}

            {!isFullWidth && (
              <IxSlider
                label="卡片圆角"
                value={layer.cardRadius}
                min={0}
                max={60}
                defaultValue={16}
                unit="px"
                onChange={(cardRadius) => onPatch({ cardRadius })}
              />
            )}

            <IxSlider
              label="边框粗细"
              value={layer.cardBorderWidth}
              min={0}
              max={10}
              defaultValue={1}
              unit="px"
              onChange={(cardBorderWidth) => onPatch({ cardBorderWidth })}
            />
            {layer.cardBorderWidth > 0 && (
              <IxRow label="边框颜色" onReset={() => onPatch({ cardBorderColor: '#CBD5E1' })}>
                <IxColor
                  value={layer.cardBorderColor || '#CBD5E1'}
                  onChange={(cardBorderColor) => onPatch({ cardBorderColor })}
                />
              </IxRow>
            )}

            {!feather.enabled && (
              <IxRow label="卡片阴影">
                <IxSwitch
                  checked={Boolean(layer.cardShadow)}
                  onChange={(on) =>
                    onPatch({ cardShadow: on ? WA_CARD_SHADOW_PRESET : undefined })
                  }
                />
              </IxRow>
            )}
          </>
        )}
          </>
        )}

        <IxSubLabel>文字配色与描边</IxSubLabel>
        <IxRow
          label="号码颜色"
          onReset={() => handleChangePhoneColor(isPill ? '#FFFFFF' : '#0F172A')}
        >
          <IxColor
            value={layer.phoneColor || (isPill ? '#FFFFFF' : '#0F172A')}
            onChange={handleChangePhoneColor}
          />
        </IxRow>

        {hasBody && (
          <IxRow label="文案颜色" onReset={() => handleChangeTextColor('#1E293B')}>
            <IxColor
              value={layer.textColor || '#1E293B'}
              onChange={handleChangeTextColor}
            />
          </IxRow>
        )}

        <IxRow label="号码描边">
          <IxSwitch
            checked={Boolean(layer.phoneStroke && layer.phoneStroke.width > 0)}
            onChange={(on) =>
              onPatch({
                phoneStroke: on
                  ? { color: layer.phoneStroke?.color || '#000000', width: layer.phoneStroke?.width || 3 }
                  : null,
              })
            }
          />
        </IxRow>
        {layer.phoneStroke && layer.phoneStroke.width > 0 && (
          <>
            <IxRow label="描边颜色">
              <IxColor
                value={layer.phoneStroke.color || '#000000'}
                onChange={(color) =>
                  onPatch({ phoneStroke: { ...layer.phoneStroke!, color } })
                }
              />
            </IxRow>
            <IxSlider
              label="描边粗细"
              value={layer.phoneStroke.width}
              min={1}
              max={12}
              defaultValue={3}
              unit="px"
              onChange={(width) =>
                onPatch({ phoneStroke: { ...layer.phoneStroke!, width } })
              }
            />
          </>
        )}

        {hasBody && (
          <>
            <IxRow label="文案描边">
              <IxSwitch
                checked={Boolean(layer.textStroke && layer.textStroke.width > 0)}
                onChange={(on) =>
                  onPatch({
                    textStroke: on
                      ? { color: layer.textStroke?.color || '#000000', width: layer.textStroke?.width || 2 }
                      : null,
                  })
                }
              />
            </IxRow>
            {layer.textStroke && layer.textStroke.width > 0 && (
              <>
                <IxRow label="描边颜色">
                  <IxColor
                    value={layer.textStroke.color || '#000000'}
                    onChange={(color) =>
                      onPatch({ textStroke: { ...layer.textStroke!, color } })
                    }
                  />
                </IxRow>
                <IxSlider
                  label="描边粗细"
                  value={layer.textStroke.width}
                  min={1}
                  max={10}
                  defaultValue={2}
                  unit="px"
                  onChange={(width) =>
                    onPatch({ textStroke: { ...layer.textStroke!, width } })
                  }
                />
              </>
            )}
          </>
        )}

        <IxRow label="文字投影" title="为号码和引导文案添加柔和投影，透明或无背景时更清晰">
          <IxSwitch
            checked={Boolean(layer.textDropShadow)}
            onChange={(textDropShadow) => onPatch({ textDropShadow })}
          />
        </IxRow>

        <IxSubLabel>图标与装饰</IxSubLabel>
        <IxRow label="图标样式">
          <IxSelect
            value={layer.iconStyle}
            options={ICON_OPTIONS}
            onChange={(v) => {
              if (v === 'custom' && !layer.customIconSrc) {
                pickCustomIcon();
                return;
              }
              onPatch({ iconStyle: v as WaIconStyle });
            }}
          />
        </IxRow>
        {layer.iconStyle === 'custom' && (
          <IxRow label="图标文件">
            <IxButton onClick={pickCustomIcon}>选择本地图标…</IxButton>
          </IxRow>
        )}
        {layer.iconStyle !== 'none' && (
          <IxRow label="图标竖线">
            <IxSwitch
              checked={layer.showDivider}
              onChange={(showDivider) => onPatch({ showDivider })}
            />
          </IxRow>
        )}
        <IxRow label="尾部箭头">
          <IxSwitch
            checked={layer.showChevrons}
            onChange={(showChevrons) => onPatch({ showChevrons })}
          />
        </IxRow>
        {layer.showChevrons && (
          <IxRow label="箭头颜色" onReset={() => onPatch({ chevronColor: '#10b981' })}>
            <IxColor
              value={layer.chevronColor || '#10b981'}
              onChange={(chevronColor) => onPatch({ chevronColor })}
            />
          </IxRow>
        )}
      </IxSection>

      <IxSection
        id="lyr-wa-size"
        title="字号与间距"
        summary={`${scalePct}% · ${
          isFullWidth ? '通栏' : isFixed ? `定宽 ${Math.round(layer.w)}px` : '自适应'
        }`}
        defaultOpen={false}
      >
        {isPill && (
          <IxRow label="宽度模式">
            <IxSegmented<'auto' | 'fixed'>
              value={isFixed ? 'fixed' : 'auto'}
              options={[
                { value: 'auto', label: '自适应' },
                { value: 'fixed', label: '定宽' },
              ]}
              onChange={(sizing) => updateWidthMode(sizing)}
            />
          </IxRow>
        )}

        <IxSlider
          label="整体缩放"
          value={scalePct}
          min={30}
          max={350}
          defaultValue={100}
          unit="%"
          title="以 50px 号码字号为 100%，同步缩放字号、图标、圆角和边距"
          onChange={applyScale}
        />

        <IxSlider
          label="号码字号"
          value={layer.phoneSize}
          min={12}
          max={220}
          defaultValue={50}
          unit="px"
          onChange={(phoneSize) => onPatch({ phoneSize })}
        />

        {hasBody && (
          <IxSlider
            label="文案字号"
            value={layer.textSize}
            min={10}
            max={160}
            defaultValue={28}
            unit="px"
            onChange={(textSize) => onPatch({ textSize })}
          />
        )}

        <IxRow label="字体">
          <IxSelect
            value={layer.fontFamily}
            options={fontOptions}
            onChange={(fontFamily) => onPatch({ fontFamily })}
          />
        </IxRow>

        <IxRow label="号码粗细">
          <IxSelect
            value={String(layer.phoneWeight)}
            options={WEIGHT_OPTIONS}
            onChange={(v) => onPatch({ phoneWeight: Number(v) })}
          />
        </IxRow>

        {hasBody && (
          <IxRow label="文案粗细">
            <IxSelect
              value={String(layer.textWeight)}
              options={WEIGHT_OPTIONS}
              onChange={(v) => onPatch({ textWeight: Number(v) })}
            />
          </IxRow>
        )}

        {isFixed && (
          <>
            <IxSlider
              label="锁定宽度"
              value={Math.round(layer.w)}
              min={160}
              max={cw}
              step={2}
              defaultValue={880}
              unit="px"
              onChange={setFixedWidth}
            />
            <IxSlider
              label="缩字下限"
              value={layer.minFontSize}
              min={8}
              max={Math.max(20, Math.min(80, layer.phoneSize - 2))}
              defaultValue={16}
              unit="px"
              onChange={(minFontSize) => onPatch({ minFontSize })}
            />
          </>
        )}

        <IxSubLabel>间距排版</IxSubLabel>
        {layer.iconStyle !== 'none' && (
          <>
            <IxSlider
              label="图标大小"
              value={layer.iconSize}
              min={0}
              max={220}
              defaultValue={0}
              unit="px"
              title="0 = 跟随号码字号自动缩放"
              onChange={(iconSize) => onPatch({ iconSize })}
            />
            <IxSlider
              label="图标间距"
              value={layer.iconGap}
              min={0}
              max={80}
              defaultValue={14}
              unit="px"
              onChange={(iconGap) => onPatch({ iconGap })}
            />
          </>
        )}

        {effPhoneLayout === 'horizontal' ? (
          <IxSlider
            label="号码横距"
            value={layer.phoneInlineGap ?? 28}
            min={4}
            max={160}
            defaultValue={28}
            unit="px"
            onChange={(phoneInlineGap) => onPatch({ phoneInlineGap })}
          />
        ) : (
          <IxSlider
            label="号码行距"
            value={layer.phoneLineGap}
            min={0}
            max={60}
            defaultValue={isPill ? 4 : 6}
            unit="px"
            onChange={(phoneLineGap) => onPatch({ phoneLineGap })}
          />
        )}

        <IxSlider
          label="号码字距"
          value={layer.phoneLetterSpacing}
          min={-4}
          max={12}
          step={0.2}
          defaultValue={0.4}
          unit="px"
          onChange={(phoneLetterSpacing) => onPatch({ phoneLetterSpacing })}
        />

        {hasBody && (
          <IxSlider
            label="文案行高"
            value={Number(layer.textLineHeight.toFixed(2))}
            min={0.8}
            max={2.4}
            step={0.02}
            defaultValue={1.28}
            onChange={(textLineHeight) => onPatch({ textLineHeight })}
          />
        )}

        {!isPill && (
          <>
            <IxSlider
              label="左右内距"
              value={layer.padX}
              min={0}
              max={120}
              defaultValue={28}
              unit="px"
              onChange={(padX) => onPatch({ padX })}
            />
            <IxSlider
              label="上下内距"
              value={layer.padY}
              min={0}
              max={120}
              defaultValue={16}
              unit="px"
              onChange={(padY) => onPatch({ padY })}
            />
            {hasBody && (
              <IxSlider
                label="号文间距"
                value={layer.sectionGap}
                min={0}
                max={80}
                defaultValue={10}
                unit="px"
                onChange={(sectionGap) => onPatch({ sectionGap })}
              />
            )}
          </>
        )}

        <div style={{ paddingTop: 4 }}>
          <IxButton
            block
            onClick={() => onPatch(buildWaResetStylePatch())}
            title="恢复默认字号、间距与圆角（保留号码、文案、版式与配色）"
          >
            恢复默认尺寸与间距
          </IxButton>
        </div>
      </IxSection>
    </>
  );
};
