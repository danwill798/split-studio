import React, { useState } from 'react';
import { nanoid } from 'nanoid';
import { Plus, Search, Trash2 } from 'lucide-react';
import { TextCardLayer, TextShadowSpec } from '../../../../shared/types.js';
import { ALL_FONTS, isSingleWeightFontFamily } from '../../../../shared/fonts.js';
import { FontPickerModal } from '../FontPickerModal.js';
import { RichTextEditor } from '../RichTextEditor.js';
import { shortColorLabel } from '../../layer-editor/editScope.js';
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
} from '../../inspector/ix.js';

export const VIRAL_SOLID_THEMES: Array<{ label: string; bg: string; fg: string; phoneFg: string }> = [
  // 高对比浅底深字
  { label: '纯白深蓝', bg: '#FFFFFF', fg: '#0B257A', phoneFg: '#0B257A' },
  { label: '暖米深咖', bg: '#FFFBEB', fg: '#292524', phoneFg: '#9A3412' },
  { label: '亮黄黑字', bg: '#FACC15', fg: '#09090B', phoneFg: '#FACC15' },
  { label: '冰蓝藏青', bg: '#EFF6FF', fg: '#1E3A8A', phoneFg: '#1E3A8A' },
  { label: '薄荷森绿', bg: '#ECFDF5', fg: '#064E3B', phoneFg: '#065F46' },
  { label: '柔粉酒红', bg: '#FFF1F2', fg: '#881337', phoneFg: '#9F1239' },
  // 暗黑鎏金高奢
  { label: '曜石黑金', bg: '#0F172A', fg: '#FDE047', phoneFg: '#FACC15' },
  { label: '藏青金字', bg: '#1E3A8A', fg: '#FEF08A', phoneFg: '#FACC15' },
  // 经典高饱和彩卡
  { label: '琥珀棕', bg: '#B5651D', fg: '#FFFFFF', phoneFg: '#FEF08A' },
  { label: '珊瑚红', bg: '#C94A29', fg: '#FFFFFF', phoneFg: '#FEF08A' },
  { label: '皇家蓝', bg: '#161887', fg: '#FFFFFF', phoneFg: '#FACC15' },
  { label: '红宝石', bg: '#8B1E24', fg: '#FFFFFF', phoneFg: '#FDE68A' },
  { label: '翡翠绿', bg: '#0B6E4F', fg: '#FFFFFF', phoneFg: '#FCD34D' },
  { label: '孔雀青', bg: '#006D77', fg: '#FFFFFF', phoneFg: '#FEF08A' },
  { label: '紫水晶', bg: '#5A189A', fg: '#FFFFFF', phoneFg: '#FDE68A' },
];

export const GRADIENT_PRESETS: Array<{ label: string; c1: string; c2: string; angle: number }> = [
  { label: '玫瑰粉→天蓝', c1: '#E889BD', c2: '#55B9E5', angle: 90 },
  { label: '香芋紫→天蓝', c1: '#A76CE5', c2: '#43B8E5', angle: 90 },
  { label: '宝石蓝→青绿', c1: '#477EDC', c2: '#39B8AD', angle: 90 },
  { label: '玫红→紫罗兰', c1: '#E54C9C', c2: '#8147D5', angle: 90 },
  { label: '蜜桃粉→暖橙', c1: '#FF6B8B', c2: '#FF8E53', angle: 90 },
  { label: '暖阳橙→珊瑚', c1: '#FF8008', c2: '#FF416C', angle: 90 },
  { label: '深海蓝→皇室紫', c1: '#396AFC', c2: '#2948FF', angle: 90 },
  { label: '翡翠绿→薄荷', c1: '#11998E', c2: '#38EF7D', angle: 90 },
  { label: '流光金→琥珀', c1: '#F7971E', c2: '#FFD200', angle: 90 },
  { label: '暗夜蓝→深空', c1: '#141E30', c2: '#243B55', angle: 90 },
];

const DEFAULT_FONT: TextCardLayer['font'] = {
  family: "'Roboto', 'Noto Sans SC', sans-serif",
  size: 52,
  minSize: 20,
  weight: 700,
  color: '#ffffff',
  lineHeight: 1.25,
  letterSpacing: 0,
  align: 'center',
};

function resolveFont(textLayer: TextCardLayer): TextCardLayer['font'] {
  return textLayer.font ? { ...DEFAULT_FONT, ...textLayer.font } : DEFAULT_FONT;
}

export interface TextContentInspectorProps {
  textLayer: TextCardLayer;
  activeRow: any;
  currentBoxW: number;
  onUpdate: (patch: Partial<TextCardLayer>) => void;
  updateRow: (rowId: string, patch: any) => void;
}

export const TextContentInspector: React.FC<TextContentInspectorProps> = ({
  textLayer,
  activeRow,
  currentBoxW,
  onUpdate,
  updateRow,
}) => {
  const [showFontModal, setShowFontModal] = useState(false);

  const pLeft = textLayer.padLeft ?? textLayer.paddingX ?? 40;
  const pRight = textLayer.padRight ?? textLayer.paddingX ?? 40;
  const font = resolveFont(textLayer);

  const lineSpacingOffset = Math.round(((font.lineHeight ?? 1.25) - 1.25) * 40);
  const handleUpdateLineSpacing = (offset: number) => {
    const nextLh = Math.max(0.6, Math.min(3.0, Number((1.25 + offset / 40).toFixed(3))));
    onUpdate({ font: { ...font, lineHeight: nextLh } });
  };

  const slotKey = textLayer.slot || 'title';
  const rowSlotText = !textLayer.fixedText && activeRow?.texts?.[slotKey];
  const currentTextVal =
    rowSlotText && rowSlotText.trim() !== '' ? rowSlotText : textLayer.defaultText || '';

  // 兼容已存在的旧复制图层：检测本行是否有多个未固定文字层共用了同一个槽位（如 title）
  const rowCustomLayers = Array.isArray(activeRow?.customLayers) ? activeRow.customLayers : [];
  const sameSlotNonFixed = !textLayer.fixedText
    ? rowCustomLayers.filter(
        (l: any) => l?.type === 'textCard' && !l.fixedText && (l.slot || 'title') === slotKey
      )
    : [];
  const hasSharedSlotConflict = sameSlotNonFixed.length >= 2;
  const isSecondarySharedSlot =
    hasSharedSlotConflict && sameSlotNonFixed[0]?.id !== textLayer.id;

  const detachCurrentLayerText = (nextText = currentTextVal) => {
    onUpdate({
      fixedText: true,
      slot: `text_${nanoid(6)}`,
      defaultText: nextText,
    });
  };

  const updateTextContent = (nextText: string) => {
    // 若当前层是旧版复制产生的同槽位副层，编辑文案/富文本样式时自动解绑为独立文案，防止误改原图层
    if (isSecondarySharedSlot) {
      detachCurrentLayerText(nextText);
      return;
    }
    if (!textLayer.fixedText && activeRow) {
      updateRow(activeRow.id, {
        texts: { ...(activeRow.texts || { title: '', invite: '' }), [slotKey]: nextText },
      });
      if (Array.isArray(activeRow.customLayers)) {
        onUpdate({ defaultText: nextText });
      }
    } else {
      onUpdate({ defaultText: nextText });
    }
  };

  const fontShort = (font.family || 'Arial').split(',')[0].replace(/['"]/g, '').trim() || 'Arial';
  const summary = `${fontShort} · ${font.size ?? 52}px · ${shortColorLabel(font.color)}`;

  return (
    <>
      <IxSection id="lyr-text" title="文字" summary={summary} defaultOpen={true}>
        {hasSharedSlotConflict && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              padding: '5px 8px',
              borderRadius: 6,
              background: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              fontSize: 10.5,
              color: '#fde68a',
            }}
          >
            <span>检测到本行有多个文字层共用「{slotKey}」槽位</span>
            <IxButton
              onClick={() => detachCurrentLayerText(currentTextVal)}
              style={{ height: 20, padding: '0 6px', fontSize: 10 }}
              title="将当前图层解绑为独立文字层，与原图层互不干扰"
            >
              独立此层
            </IxButton>
          </div>
        )}
        <RichTextEditor
          value={currentTextVal}
          onChange={updateTextContent}
          placeholder="输入文字内容，选中文字可点上方工具栏加粗、调色或加底色..."
          minRows={3}
          defaultTextColor={font.color}
          showQuestionPunctuation
        />

        <IxRow label="固定文字" title="开启后本图层文案独立保存，批量表格不会覆盖，也不与其他图层联动">
          <IxSwitch
            checked={Boolean(textLayer.fixedText)}
            onChange={(fixedText) =>
              onUpdate(
                fixedText
                  ? { fixedText: true, defaultText: currentTextVal }
                  : { fixedText: false }
              )
            }
          />
        </IxRow>

        <IxRow label="字体">
          <select
            className="ix-select"
            value={font.family || 'Arial'}
            onChange={(e) => onUpdate({ font: { ...font, family: e.target.value } })}
            title={font.family}
          >
            <optgroup label="常用推荐字体">
              {ALL_FONTS.filter((f) => f.category === 'trend').map((f) => (
                <option key={f.family} value={f.value}>
                  {f.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="中文字体">
              {ALL_FONTS.filter((f) => f.category === 'chinese').map((f) => (
                <option key={f.family} value={f.value}>
                  {f.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="欧美艺术 / 粗黑大字">
              {ALL_FONTS.filter((f) => f.category === 'display').map((f) => (
                <option key={f.family} value={f.value}>
                  {f.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="手写花体 / 签名体">
              {ALL_FONTS.filter((f) => f.category === 'handwriting').map((f) => (
                <option key={f.family} value={f.value}>
                  {f.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="典雅衬线">
              {ALL_FONTS.filter((f) => f.category === 'serif').map((f) => (
                <option key={f.family} value={f.value}>
                  {f.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="现代无衬线">
              {ALL_FONTS.filter((f) => f.category === 'sans').map((f) => (
                <option key={f.family} value={f.value}>
                  {f.label}
                </option>
              ))}
            </optgroup>
          </select>
          <IxButton
            onClick={() => setShowFontModal(true)}
            title="打开全功能字体库，支持中英文名/拼音搜索与预览"
          >
            <Search size={11} />
            <span>搜索</span>
          </IxButton>
        </IxRow>

        <IxSlider
          label="字号"
          value={font.size || 52}
          min={12}
          max={200}
          defaultValue={52}
          unit="px"
          onChange={(size) => onUpdate({ font: { ...font, size } })}
        />

        <IxRow
          label="颜色"
          onReset={() => onUpdate({ font: { ...font, color: '#ffffff' } })}
        >
          <IxColor
            value={font.color || '#ffffff'}
            onChange={(color) => onUpdate({ font: { ...font, color } })}
          />
        </IxRow>

        <IxRow label="字重">
          <IxSelect
            value={String(font.weight || 700)}
            options={[
              { label: 'Thin (100)', value: '100' },
              { label: 'ExtraLight (200)', value: '200' },
              { label: 'Light (300)', value: '300' },
              { label: 'Regular (400)', value: '400' },
              { label: 'Medium (500)', value: '500' },
              { label: 'SemiBold (600)', value: '600' },
              { label: 'Bold (700)', value: '700' },
              { label: 'ExtraBold (800)', value: '800' },
              { label: 'Black (900)', value: '900' },
            ]}
            onChange={(w) => onUpdate({ font: { ...font, weight: Number(w) } })}
          />
        </IxRow>
        {isSingleWeightFontFamily(font.family) && (
          <IxNote>该字体为原生单字重，已自动以清晰原生字重渲染，避免浏览器伪粗体发糊粘连。</IxNote>
        )}

        <IxRow label="样式">
          <IxButton
            variant={Boolean(font.weight && font.weight >= 700) ? 'active' : undefined}
            onClick={() =>
              onUpdate({
                font: {
                  ...font,
                  weight: font.weight && font.weight >= 700 ? 400 : 700,
                },
              })
            }
          >
            粗体
          </IxButton>
          <IxButton
            variant={Boolean(font.italic) ? 'active' : undefined}
            onClick={() => onUpdate({ font: { ...font, italic: !font.italic } })}
          >
            斜体
          </IxButton>
          <IxButton
            variant={font.transform === 'uppercase' ? 'active' : undefined}
            onClick={() =>
              onUpdate({
                font: {
                  ...font,
                  transform: font.transform === 'uppercase' ? 'none' : 'uppercase',
                },
              })
            }
          >
            大写
          </IxButton>
        </IxRow>

        <IxRow label="对齐">
          <IxSegmented<'left' | 'center' | 'right' | 'justify'>
            value={font.align || 'center'}
            options={[
              { value: 'left', label: '左' },
              { value: 'center', label: '中' },
              { value: 'right', label: '右' },
              { value: 'justify', label: '两端' },
            ]}
            onChange={(align) => onUpdate({ font: { ...font, align } })}
          />
        </IxRow>

        <IxRow label="垂直对齐">
          <IxSegmented<'top' | 'center' | 'bottom'>
            value={textLayer.verticalAlign || 'center'}
            options={[
              { value: 'top', label: '顶' },
              { value: 'center', label: '中' },
              { value: 'bottom', label: '底' },
            ]}
            onChange={(verticalAlign) => onUpdate({ verticalAlign })}
          />
        </IxRow>

        <IxSlider
          label="行距"
          value={lineSpacingOffset}
          min={-50}
          max={50}
          step={1}
          defaultValue={0}
          title="以 0 为标准行距 (1.25倍)"
          onChange={handleUpdateLineSpacing}
        />

        <IxSlider
          label="文字宽度"
          value={textLayer.textWidth ?? Math.max(50, currentBoxW - pLeft - pRight)}
          min={50}
          max={1080}
          step={2}
          defaultValue={Math.min(830, Math.max(50, currentBoxW - pLeft - pRight))}
          unit="px"
          title="独立于背景宽度的文字排版折行宽度"
          onChange={(tw) => onUpdate({ textWidth: Math.max(20, tw) })}
        />

        <IxSlider
          label="文字位置 X"
          value={textLayer.textOffsetX ?? 0}
          min={-540}
          max={540}
          step={1}
          defaultValue={0}
          unit="px"
          onChange={(textOffsetX) => onUpdate({ textOffsetX })}
        />

        <IxSlider
          label="文字位置 Y"
          value={textLayer.textOffsetY ?? 0}
          min={-960}
          max={960}
          step={1}
          defaultValue={0}
          unit="px"
          onChange={(textOffsetY) => onUpdate({ textOffsetY })}
        />

        <IxSlider
          label="独立边界高"
          value={textLayer.textBoundHeight ?? 0}
          min={0}
          max={1920}
          step={10}
          defaultValue={0}
          unit="px"
          title="0 = 无限制"
          onChange={(bh) => onUpdate({ textBoundHeight: bh > 0 ? bh : undefined })}
        />

        <IxRow label="独立自动缩放">
          <IxSwitch
            checked={textLayer.overflow === 'shrink' || Boolean(textLayer.autoShrink)}
            onChange={(shrink) =>
              onUpdate({
                overflow: shrink ? 'shrink' : 'visible',
                autoShrink: shrink,
              })
            }
          />
        </IxRow>
      </IxSection>

      <FontPickerModal
        isOpen={showFontModal}
        onClose={() => setShowFontModal(false)}
        currentFamily={font.family || "'Roboto', 'Noto Sans SC', sans-serif"}
        onSelect={(f) => {
          onUpdate({ font: { ...font, family: f.value } });
          setShowFontModal(false);
        }}
        sampleText={currentTextVal || '在此输入文字'}
      />
    </>
  );
};

export interface TextSubInspectorProps {
  textLayer: TextCardLayer;
  onUpdate: (patch: Partial<TextCardLayer>) => void;
}

export const TextFxInspector: React.FC<TextSubInspectorProps> = ({ textLayer, onUpdate }) => {
  const font = resolveFont(textLayer);
  const textStroke = font.stroke || { color: '#000000', width: 0 };

  const shadows: TextShadowSpec[] =
    font.shadows && font.shadows.length > 0
      ? font.shadows
      : font.shadow && ((font.shadow.blur ?? 0) > 0 || (font.shadow.x ?? 0) !== 0 || (font.shadow.y ?? 0) !== 0)
      ? [font.shadow]
      : [];

  const activeShadowCount = shadows.filter(
    (s) => (s.blur ?? 0) > 0 || (s.x ?? 0) !== 0 || (s.y ?? 0) !== 0
  ).length;

  const commitShadows = (nextList: TextShadowSpec[]) => {
    const anyActive = nextList.some(
      (s) => (s.blur ?? 0) > 0 || (s.x ?? 0) !== 0 || (s.y ?? 0) !== 0
    );
    onUpdate({
      font: {
        ...font,
        shadow: anyActive ? nextList[0] : undefined,
        shadows: nextList.length > 0 ? nextList : [],
      },
    });
  };

  const updateShadowAt = (idx: number, patch: Partial<TextShadowSpec>) => {
    const next = shadows.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    commitShadows(next);
  };

  const addShadowLayer = () => {
    // 默认 0 偏移，由用户按需手调偏移量
    commitShadows([...shadows, { color: '#000000', blur: 8, x: 0, y: 0 }]);
  };

  const removeShadowAt = (idx: number) => {
    const next = shadows.filter((_, i) => i !== idx);
    commitShadows(next);
  };

  const summaryParts: string[] = [];
  if ((textStroke.width ?? 0) > 0) summaryParts.push(`描边 ${textStroke.width}px`);
  if (activeShadowCount > 0) summaryParts.push(`阴影 ${activeShadowCount}层`);
  const summary = summaryParts.length > 0 ? summaryParts.join(' · ') : '无';

  return (
    <IxSection id="lyr-fx" title="描边与阴影" summary={summary} defaultOpen={false}>
      <IxSubLabel>文字描边</IxSubLabel>
      <IxRow
        label="描边颜色"
        onReset={() => onUpdate({ font: { ...font, stroke: { ...textStroke, color: '#000000' } } })}
      >
        <IxColor
          value={textStroke.color || '#000000'}
          onChange={(color) => onUpdate({ font: { ...font, stroke: { ...textStroke, color } } })}
        />
      </IxRow>
      <IxSlider
        label="描边宽度"
        value={textStroke.width ?? 0}
        min={0}
        max={20}
        step={0.5}
        defaultValue={0}
        unit="px"
        onChange={(width) =>
          onUpdate({
            font: { ...font, stroke: { color: textStroke.color || '#000000', width } },
          })
        }
      />

      <IxSubLabel
        right={
          <IxButton
            onClick={addShadowLayer}
            style={{ height: 20, padding: '0 6px', fontSize: 10 }}
          >
            <Plus size={10} />
            <span>添加阴影</span>
          </IxButton>
        }
      >
        文字阴影
      </IxSubLabel>
      {shadows.length === 0 ? (
        <div style={{ fontSize: 11, color: 'var(--ix-tx3)', padding: '2px 0' }}>
          默认关闭（无阴影与偏移），有需要时点击右侧「添加阴影」开启
        </div>
      ) : (
        shadows.map((sh, idx) => (
          <div
            key={idx}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              paddingTop: idx > 0 ? 6 : 0,
              borderTop: idx > 0 ? '1px dashed var(--ix-line)' : undefined,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11, color: 'var(--ix-tx3)' }}>阴影 #{idx + 1}</span>
              <IxButton
                variant="icon"
                className="is-danger"
                onClick={() => removeShadowAt(idx)}
                style={{ width: 20, height: 20 }}
                title="移除此阴影"
              >
                <Trash2 size={11} />
              </IxButton>
            </div>
            <IxRow
              label="阴影颜色"
              onReset={() => updateShadowAt(idx, { color: '#000000' })}
            >
              <IxColor
                value={sh.color || '#000000'}
                onChange={(color) => updateShadowAt(idx, { color })}
              />
            </IxRow>
            <IxSlider
              label="阴影模糊"
              value={sh.blur ?? 0}
              min={0}
              max={50}
              step={1}
              defaultValue={0}
              unit="px"
              onChange={(blur) => updateShadowAt(idx, { blur })}
            />
            <IxSlider
              label="阴影偏移 X"
              value={sh.x ?? 0}
              min={-20}
              max={20}
              step={1}
              defaultValue={0}
              unit="px"
              onChange={(x) => updateShadowAt(idx, { x })}
            />
            <IxSlider
              label="阴影偏移 Y"
              value={sh.y ?? 0}
              min={-20}
              max={20}
              step={1}
              defaultValue={0}
              unit="px"
              onChange={(y) => updateShadowAt(idx, { y })}
            />
          </div>
        ))
      )}
    </IxSection>
  );
};

export const TextDecoInspector: React.FC<TextSubInspectorProps> = ({ textLayer, onUpdate }) => {
  const deco = textLayer.deco || {
    enabled: false,
    position: 'bottom' as const,
    style: 'solid' as const,
    align: 'center' as const,
    color: '#FFD700',
    color2: '#FF6B35',
    thickness: 3,
    length: 0,
    gap: 12,
    opacity: 1,
  };

  const posLabelMap = { top: '上方', bottom: '下方', left: '左侧', right: '右侧' } as const;
  const summary = deco.enabled
    ? `${posLabelMap[deco.position || 'bottom']} · ${deco.thickness ?? 3}px`
    : '已关闭';

  return (
    <IxSection id="lyr-deco" title="装饰线" summary={summary} defaultOpen={false}>
      <IxRow label="开启装饰线">
        <IxSwitch
          checked={Boolean(deco.enabled)}
          onChange={(enabled) => onUpdate({ deco: { ...deco, enabled } })}
        />
      </IxRow>

      {deco.enabled && (
        <>
          <IxRow label="位置">
            <IxSegmented<'top' | 'bottom' | 'left' | 'right'>
              value={deco.position || 'bottom'}
              options={[
                { value: 'top', label: '上' },
                { value: 'bottom', label: '下' },
                { value: 'left', label: '左' },
                { value: 'right', label: '右' },
              ]}
              onChange={(position) => onUpdate({ deco: { ...deco, position } })}
            />
          </IxRow>

          <IxRow label="样式">
            <IxSelect
              value={deco.style || 'solid'}
              options={[
                { label: '实线', value: 'solid' },
                { label: '虚线', value: 'dashed' },
                { label: '点线', value: 'dotted' },
                { label: '双线', value: 'double' },
                { label: '渐变线', value: 'gradient' },
              ]}
              onChange={(style) =>
                onUpdate({ deco: { ...deco, style: style as typeof deco.style } })
              }
            />
          </IxRow>

          <IxRow label="对齐">
            <IxSegmented<'left' | 'center' | 'right'>
              value={deco.align || 'center'}
              options={[
                { value: 'left', label: '左' },
                { value: 'center', label: '中' },
                { value: 'right', label: '右' },
              ]}
              onChange={(align) => onUpdate({ deco: { ...deco, align } })}
            />
          </IxRow>

          <IxRow
            label="主色"
            onReset={() => onUpdate({ deco: { ...deco, color: '#FFD700' } })}
          >
            <IxColor
              value={deco.color || '#FFD700'}
              onChange={(color) => onUpdate({ deco: { ...deco, color } })}
            />
          </IxRow>

          {deco.style === 'gradient' && (
            <IxRow
              label="副色"
              onReset={() => onUpdate({ deco: { ...deco, color2: '#FF6B35' } })}
            >
              <IxColor
                value={deco.color2 || '#FF6B35'}
                onChange={(color2) => onUpdate({ deco: { ...deco, color2 } })}
              />
            </IxRow>
          )}

          <IxSlider
            label="粗细"
            value={deco.thickness ?? 3}
            min={1}
            max={20}
            step={0.5}
            defaultValue={3}
            unit="px"
            onChange={(thickness) => onUpdate({ deco: { ...deco, thickness } })}
          />

          <IxSlider
            label="长度"
            value={deco.length ?? 0}
            min={0}
            max={1000}
            step={4}
            defaultValue={0}
            unit="px"
            title="0 = 自动绑定文字宽度"
            onChange={(length) => onUpdate({ deco: { ...deco, length } })}
          />

          <IxSlider
            label="距离"
            value={deco.gap ?? 12}
            min={-50}
            max={50}
            step={1}
            defaultValue={12}
            unit="px"
            onChange={(gap) => onUpdate({ deco: { ...deco, gap } })}
          />

          <IxSlider
            label="透明度"
            value={Math.round((deco.opacity ?? 1) * 100)}
            min={0}
            max={100}
            step={1}
            defaultValue={100}
            unit="%"
            onChange={(pct) => onUpdate({ deco: { ...deco, opacity: pct / 100 } })}
          />
        </>
      )}
    </IxSection>
  );
};
