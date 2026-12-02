import React from 'react';
import type { WaCardLayer, WaCardVariant, WaIconStyle } from '../../../shared/types.js';
import {
  WA_PILL_THEMES,
  WA_VARIANT_LABELS,
  WA_DEFAULT_SHADOW,
  getWaDefaultTextForVariant,
  getWaScalePct,
  buildWaVariantPatch,
  buildWaPillThemePatch,
  buildWaAbsoluteScalePatch,
  buildWaResetStylePatch,
  buildWaFullWidthPatch,
} from '../../../shared/wa-card.js';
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
  onPatch,
}) => {
  const isPill = layer.variant === 'dual-pill';
  const isFixed = layer.sizing === 'fixed';
  const hasBody = Boolean((layer.defaultText || '').trim());

  const scalePct = getWaScalePct(layer);
  const applyScale = (pct: number) => {
    onPatch(buildWaAbsoluteScalePatch(layer, pct));
  };

  const setFixedWidth = (w: number) => {
    const nw = Math.max(160, Math.min(1080, Math.round(w)));
    onPatch({ w: nw, x: Math.round(layer.x + layer.w / 2 - nw / 2) });
  };

  const rowOverride: string | undefined =
    !layer.fixedText && activeRow?.texts?.[layer.slot]
      ? String(activeRow.texts[layer.slot]).trim()
      : undefined;

  const phoneCount = layer.phones.split(/\r?\n/).filter((l) => l.trim()).length;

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
            onChange={(fixedText) => onPatch({ fixedText })}
          />
        </IxRow>

        <IxSubLabel right={<span className="ix-note">一行一个</span>}>联系号码</IxSubLabel>
        <RichTextEditor
          value={layer.phones}
          onChange={(phones) => onPatch({ phones })}
          placeholder="+00 0000 000 000"
          minRows={2}
          style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}
        />

        <IxSubLabel
          right={
            <IxButton
              onClick={() =>
                onPatch({
                  defaultText: hasBody ? '' : getWaDefaultTextForVariant(layer.variant),
                })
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
          value={layer.defaultText}
          onChange={(defaultText) => onPatch({ defaultText })}
          placeholder="留空则仅渲染紧凑号码条"
          minRows={2}
        />

        {rowOverride && (
          <IxNote>
            当前任务表格「{layer.slot}」列已填内容，预览与导出将自动优先采用表格内容（开启「固定内容」可忽略表格）。
          </IxNote>
        )}
      </IxSection>

      <IxSection
        id="lyr-wa-style"
        title="版式与配色"
        summary={WA_VARIANT_LABELS[layer.variant]}
        defaultOpen={true}
      >
        <IxRow label="版式">
          <IxSegmented<WaCardVariant>
            value={layer.variant}
            options={[
              { value: 'dual-pill', label: '胶囊' },
              { value: 'phones-first', label: '上号' },
              { value: 'text-first', label: '上文' },
              { value: 'sandwich', label: '三明治' },
            ]}
            onChange={(v) => onPatch(buildWaVariantPatch(layer, v))}
          />
        </IxRow>

        {!isPill && (
          <IxRow label="号码排列">
            <IxSegmented<'vertical' | 'horizontal'>
              value={
                layer.phoneLayout ||
                (layer.variant === 'sandwich' ? 'horizontal' : 'vertical')
              }
              options={[
                { value: 'vertical', label: '竖排' },
                { value: 'horizontal', label: '横排' },
              ]}
              onChange={(phoneLayout) => onPatch({ phoneLayout })}
            />
          </IxRow>
        )}

        <IxSubLabel>配色</IxSubLabel>
        {isPill ? (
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
            <IxRow label="胶囊主色">
              <IxColor
                value={
                  layer.pillColor ||
                  WA_PILL_THEMES.find((t) => t.id === layer.pillTheme)?.color ||
                  '#059669'
                }
                onChange={(hex) => onPatch({ pillColor: hex, cardBorderColor: undefined })}
              />
            </IxRow>
            {hasBody && (
              <IxRow label="说明卡底色" onReset={() => onPatch({ cardBg: '#FFFFFF' })}>
                <IxColor
                  value={layer.cardBg || '#FFFFFF'}
                  onChange={(cardBg) => onPatch({ cardBg })}
                />
              </IxRow>
            )}
          </>
        ) : (
          <IxRow label="卡片底色" onReset={() => onPatch({ cardBg: '#FFFFFF' })}>
            <IxColor
              value={layer.cardBg || '#FFFFFF'}
              onChange={(cardBg) => onPatch({ cardBg })}
            />
          </IxRow>
        )}

        <IxRow
          label="号码颜色"
          onReset={() => onPatch({ phoneColor: isPill ? '#FFFFFF' : '#0F172A' })}
        >
          <IxColor
            value={layer.phoneColor || (isPill ? '#FFFFFF' : '#0F172A')}
            onChange={(phoneColor) => onPatch({ phoneColor })}
          />
        </IxRow>

        {hasBody && (
          <IxRow label="文案颜色" onReset={() => onPatch({ textColor: '#1E293B' })}>
            <IxColor
              value={layer.textColor || '#1E293B'}
              onChange={(textColor) => onPatch({ textColor })}
            />
          </IxRow>
        )}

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
        title="尺寸与排版"
        summary={`${scalePct}% · ${
          layer.sizing === 'fullWidth'
            ? '通栏'
            : isFixed
            ? `定宽 ${Math.round(layer.w)}px`
            : '自适应'
        }`}
        defaultOpen={false}
      >
        <IxRow label="宽度模式">
          <IxSegmented<'fullWidth' | 'auto' | 'fixed'>
            value={layer.sizing || 'auto'}
            options={[
              { value: 'fullWidth', label: '通栏满宽' },
              { value: 'auto', label: '自适应' },
              { value: 'fixed', label: '定宽' },
            ]}
            onChange={(sizing) => {
              if (sizing === 'fullWidth') {
                onPatch(buildWaFullWidthPatch(layer));
              } else if (sizing === 'auto') {
                onPatch({
                  sizing: 'auto',
                  cardRadius: layer.cardRadius === 0 ? 16 : layer.cardRadius,
                });
              } else {
                onPatch({ sizing: 'fixed', w: layer.w || 880 });
              }
            }}
          />
        </IxRow>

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
              max={1080}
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

        <IxSubLabel>间距与边框</IxSubLabel>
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

        {!isPill && (layer.phoneLayout === 'horizontal' || layer.variant === 'sandwich') && (
          <IxSlider
            label="号码间距"
            value={layer.phoneInlineGap ?? 28}
            min={4}
            max={160}
            defaultValue={28}
            unit="px"
            onChange={(phoneInlineGap) => onPatch({ phoneInlineGap })}
          />
        )}

        <IxSlider
          label="号码行距"
          value={layer.phoneLineGap}
          min={0}
          max={60}
          defaultValue={isPill ? 4 : 6}
          unit="px"
          onChange={(phoneLineGap) => onPatch({ phoneLineGap })}
        />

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

        <IxSlider
          label="卡片圆角"
          value={layer.cardRadius}
          min={0}
          max={60}
          defaultValue={16}
          unit="px"
          onChange={(cardRadius) => onPatch({ cardRadius })}
        />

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

        <IxRow label="卡片阴影">
          <IxSwitch
            checked={Boolean(layer.cardShadow)}
            onChange={(on) =>
              onPatch({ cardShadow: on ? WA_DEFAULT_SHADOW : undefined })
            }
          />
        </IxRow>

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
