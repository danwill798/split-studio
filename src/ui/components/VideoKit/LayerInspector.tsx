import React, { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import { Layer, LayerAnimType, TextCardLayer, MediaLayer, WaCardLayer } from '../../../shared/types.js';
import {
  DEFAULT_ENTER_ANIM_DUR,
  DEFAULT_EXIT_ANIM_DUR,
  LAYER_ANIM_OPTIONS,
} from '../../../shared/layer-anim.js';
import { buildWaFullWidthPatch } from '../../../shared/wa-card.js';
import {
  buildSplitBiasPatch,
  computeSplitAnchorOffset,
  detectSplitAnchorBias,
  layerAnchor,
  SplitAnchorBias,
} from '../../../shared/layout.js';
import { measureLiveTextCardHeight } from '../layer-editor/quickTransform.js';
import { Eye, EyeOff, Copy, Trash2 } from 'lucide-react';
import {
  GRADIENT_PRESETS,
  TextContentInspector,
  TextDecoInspector,
  TextFxInspector,
  VIRAL_SOLID_THEMES,
} from './inspector/TextContentInspector.js';
import { MaskBoxInspector } from './inspector/MaskBoxInspector.js';
import { MediaLayerInspector, TimingInspector } from './inspector/MediaAndTimingInspector.js';
import { AutoShrinkPreview } from './inspector/AutoShrinkPreview.js';
import {
  IxButton,
  IxNote,
  IxRow,
  IxSection,
  IxSegmented,
  IxSelect,
  IxSlider,
  IxSubLabel,
  IxSwitch,
} from '../inspector/ix.js';
import { setTextGuidePref, useTextGuidePrefs } from '../Preview/textGuidePrefs.js';

export { VIRAL_SOLID_THEMES, GRADIENT_PRESETS };

export const VIRAL_PILL_THEMES: Array<{ id: string; label: string; color: string }> = [
  { id: 'royal-blue', label: '皇家宝蓝', color: '#2563eb' },
  { id: 'amber-gold', label: '琥珀暖金', color: '#d97706' },
  { id: 'emerald-green', label: '翡翠森绿', color: '#059669' },
  { id: 'crimson-red', label: '珊瑚亮红', color: '#dc2626' },
  { id: 'obsidian-gold', label: '黑金高奢', color: '#eab308' },
  { id: 'amethyst-purple', label: '紫晶高贵', color: '#7c3aed' },
  { id: 'hot-pink', label: '玫粉甜心', color: '#db2777' },
  { id: 'cyan-teal', label: '天青冰蓝', color: '#0891b2' },
];

// WaCardInspector imported after exports to keep bundle order clear
import { WaCardInspector } from './WaCardInspector.js';

interface LayerInspectorProps {
  selectedLayer: Layer;
  activeRow: any;
  textLayer: TextCardLayer | null;
  mediaLayer: MediaLayer | null;
  isLockedMedia: boolean;
  naturalRatio: number;
  posCenterX: number;
  posCenterY: number;
  currentBoxW: number;
  currentBoxH: number;
  canvasW?: number;
  canvasH?: number;
  commonFonts: Array<{ label: string; value: string }>;
  handleUpdateSelected: (patch: Partial<TextCardLayer> | Partial<MediaLayer> | Partial<WaCardLayer>) => void;
  handleUpdatePosCenterX: (newPosCenterX: number) => void;
  handleUpdatePosCenterY: (newPosCenterY: number) => void;
  handleUpdateWidth: (w: number) => void;
  handleUpdateHeight: (h: number) => void;
  handleResetTransform: () => void;
  handleFullScreenFill: () => void;
  handleCenterScale: (targetW: number) => void;
  updateRow: (rowId: string, patch: any) => void;
  tabRowCount?: number;
  selectedRowCount?: number;
  batchMediaReplaceTip?: string;
  onBatchReplaceMedia?: (scope: 'all' | 'selected') => void;
  onDeleteLayer?: (id: string, e?: React.MouseEvent) => void;
  onDuplicateLayer?: (id: string, e?: React.MouseEvent) => void;
}

export const LayerInspector: React.FC<LayerInspectorProps> = ({
  selectedLayer,
  activeRow,
  textLayer,
  mediaLayer,
  posCenterX,
  posCenterY,
  currentBoxW,
  currentBoxH,
  canvasW = 1080,
  canvasH = 1920,
  handleUpdateSelected,
  handleUpdatePosCenterX,
  handleUpdatePosCenterY,
  handleUpdateWidth,
  handleUpdateHeight,
  handleResetTransform,
  handleFullScreenFill,
  handleCenterScale,
  updateRow,
  tabRowCount = 0,
  selectedRowCount = 0,
  batchMediaReplaceTip = '',
  onBatchReplaceMedia,
  onDeleteLayer,
  onDuplicateLayer,
}) => {
  const waLayer = selectedLayer.type === 'waCard' ? (selectedLayer as WaCardLayer) : null;
  const textGuidePrefs = useTextGuidePrefs();
  const { project, activeTabId } = useStore(
    useShallow((s) => ({ project: s.project, activeTabId: s.activeTabId }))
  );
  const cw = canvasW || 1080;
  const ch = canvasH || 1920;
  const halfW = Math.round(cw / 2);
  const halfH = Math.round(ch / 2);

  const rotation = Math.round((selectedLayer as any).rotation ?? 0);
  const opacityPct = Math.round((selectedLayer.opacity ?? 1) * 100);
  const baseScaleW = mediaLayer?.naturalWidth || (textLayer ? 910 : waLayer ? 620 : cw);
  const scalePct = Math.round((currentBoxW / baseScaleW) * 100);

  const isSplitAnchored = layerAnchor(selectedLayer as any) === 'split';
  const currentAnchorOffset = Math.round(
    selectedLayer.anchorOffsetY ??
      (selectedLayer.anchorBias === 'above'
        ? computeSplitAnchorOffset('above', currentBoxH)
        : selectedLayer.anchorBias === 'below'
        ? computeSplitAnchorOffset('below', currentBoxH)
        : 0)
  );
  const currentBias: SplitAnchorBias =
    (selectedLayer.anchorBias as SplitAnchorBias) || detectSplitAnchorBias(currentAnchorOffset);

  const isBoxActive = Boolean(
    textLayer && textLayer.boxEnabled !== false && (textLayer.bgOpacity ?? 1) > 0
  );

  const isShrinkOn = Boolean(
    textLayer && (textLayer.overflow === 'shrink' || textLayer.autoShrink)
  );
  const textFont = textLayer?.font;
  const textSize = textFont?.size ?? 52;
  const textMinSize = textFont?.minSize ?? 20;

  const textContentForWarn: string = textLayer
    ? textLayer.fixedText
      ? textLayer.defaultText || ''
      : (textLayer.slot && activeRow?.texts?.[textLayer.slot]) || textLayer.defaultText || ''
    : '';
  const hardLinesCount = textContentForWarn
    .split('\n')
    .filter((line: string) => line.trim().length > 0).length;

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const maxHardLines = useMemo(() => {
    if (!textLayer) return 1;
    const slotKey = textLayer.slot || 'title';
    let maxLines = (textContentForWarn || '').split(/\r?\n/).length;
    for (const row of currentTab?.rows || []) {
      const raw = textLayer.fixedText
        ? textLayer.defaultText || ''
        : row.texts?.[slotKey] || textLayer.defaultText || '';
      const count = raw.split(/\r?\n/).length;
      if (count > maxLines) maxLines = count;
    }
    return Math.min(4, Math.max(1, maxLines));
  }, [textLayer, textContentForWarn, currentTab?.rows]);

  const rulesSummary = textLayer
    ? `${isSplitAnchored ? '跟随分界线' : '画布固定'}${isShrinkOn ? ' · 自动缩放' : ''}`
    : '';

  const renderSplitAnchorRows = () => (
    <>
      <IxRow label="纵向定位">
        <IxSegmented<'split' | 'canvas'>
          value={isSplitAnchored ? 'split' : 'canvas'}
          options={[
            { value: 'split', label: '跟随分界线' },
            { value: 'canvas', label: '画布固定' },
          ]}
          onChange={(val) => {
            if (val === 'split') {
              handleUpdateSelected({
                anchor: 'split',
                anchorBias: 'center',
                anchorOffsetY: 0,
              });
            } else {
              const resolvedY = Math.round(halfH + posCenterY - currentBoxH / 2);
              handleUpdateSelected({
                y: resolvedY,
                anchor: 'canvas',
                anchorBias: undefined,
                anchorOffsetY: undefined,
              });
            }
          }}
        />
      </IxRow>
      {isSplitAnchored && (
        <>
          <IxRow label="中缝偏向">
            <IxSegmented<SplitAnchorBias>
              value={currentBias}
              options={[
                { value: 'above', label: '偏上' },
                { value: 'center', label: '居中' },
                { value: 'below', label: '偏下' },
              ]}
              onChange={(bias) => {
                handleUpdateSelected(
                  buildSplitBiasPatch(selectedLayer as any, bias, measureLiveTextCardHeight(selectedLayer as any))
                );
              }}
            />
          </IxRow>
          <IxSlider
            label="中缝偏移"
            value={currentAnchorOffset}
            min={-400}
            max={400}
            step={2}
            defaultValue={0}
            unit="px"
            title="负值向上压上屏，正值向下压下屏，0 为正跨中缝"
            onChange={(val) =>
              handleUpdateSelected({
                anchor: 'split',
                anchorBias: detectSplitAnchorBias(val),
                anchorOffsetY: val,
              })
            }
          />
        </>
      )}
    </>
  );

  const renderTransformSection = () => (
    <IxSection
      id="lyr-transform"
      title="位置与尺寸"
      summary={`(${posCenterX}, ${posCenterY}) · ${currentBoxW}×${currentBoxH}`}
      defaultOpen={false}
    >
      <IxSlider
        label="X"
        value={posCenterX}
        min={-halfW}
        max={halfW}
        step={1}
        defaultValue={0}
        unit="px"
        onChange={handleUpdatePosCenterX}
      />
      <IxSlider
        label="Y"
        value={posCenterY}
        min={-halfH}
        max={halfH}
        step={1}
        defaultValue={0}
        unit="px"
        onChange={handleUpdatePosCenterY}
      />

      {!textLayer && renderSplitAnchorRows()}

      {!waLayer && (
        <>
          <IxSlider
            label="宽"
            value={currentBoxW}
            min={50}
            max={2160}
            step={2}
            defaultValue={textLayer ? 1080 : 540}
            unit="px"
            onChange={handleUpdateWidth}
          />
          <IxSlider
            label="高"
            value={currentBoxH}
            min={20}
            max={3840}
            step={2}
            defaultValue={textLayer ? 320 : 540}
            unit="px"
            onChange={handleUpdateHeight}
          />
        </>
      )}

      {mediaLayer && (
        <IxRow label="锁定比例">
          <IxSwitch
            checked={mediaLayer.lockRatio !== false}
            onChange={(lockRatio) => handleUpdateSelected({ lockRatio })}
          />
        </IxRow>
      )}

      {!waLayer && (
        <IxSlider
          label="缩放"
          value={scalePct}
          min={10}
          max={500}
          step={1}
          defaultValue={100}
          unit="%"
          onChange={(pct) => handleCenterScale(Math.round((baseScaleW * pct) / 100))}
        />
      )}

      <IxSlider
        label="不透明度"
        value={opacityPct}
        min={0}
        max={100}
        step={1}
        defaultValue={100}
        unit="%"
        onChange={(val) => handleUpdateSelected({ opacity: val / 100 })}
      />

      <IxRow label="对齐">
        <IxButton
          onClick={() => handleUpdatePosCenterX(0)}
          title="水平居中对齐 (X=0)"
          style={{ flex: 1, padding: '0 4px' }}
        >
          水平居中
        </IxButton>
        <IxButton
          onClick={() => handleUpdatePosCenterY(0)}
          title="垂直居中对齐 (Y=0)"
          style={{ flex: 1, padding: '0 4px' }}
        >
          垂直居中
        </IxButton>
        <IxButton
          onClick={handleResetTransform}
          title="重置到画面正中心"
          style={{ flex: 1, padding: '0 4px' }}
        >
          归零
        </IxButton>
        <IxButton
          onClick={() => {
            if (waLayer) {
              handleUpdateSelected(buildWaFullWidthPatch(waLayer));
            } else {
              handleFullScreenFill();
            }
          }}
          title={waLayer ? '左右通栏铺满' : '铺满整个画布'}
          style={{ flex: 1, padding: '0 4px' }}
        >
          铺满
        </IxButton>
      </IxRow>
    </IxSection>
  );

  const renderAdvancedSection = () => {
    const fadeIn = Number((selectedLayer.fadeIn ?? 0).toFixed(1));
    const fadeOut = Number((selectedLayer.fadeOut ?? 0).toFixed(1));
    const letterSpacing = textLayer?.font?.letterSpacing ?? 0;
    const hasCustomLineScales = Boolean(
      textLayer?.lineScales && textLayer.lineScales.some((s) => Math.abs((s ?? 1) - 1) > 0.01)
    );
    const blendMode = mediaLayer?.blendMode || 'source-over';
    const blendLabelMap: Record<string, string> = {
      'source-over': '正常',
      screen: '滤色',
      multiply: '正片叠底',
      overlay: '叠加',
    };

    const activeParts: string[] = [];
    if (hasCustomLineScales) activeParts.push('分行字号');
    if (textLayer && letterSpacing !== 0) activeParts.push(`字距 ${letterSpacing}px`);
    if (rotation !== 0) activeParts.push(`旋转 ${rotation}°`);
    if (fadeIn > 0 || fadeOut > 0) activeParts.push(`淡入${fadeIn}/淡出${fadeOut}s`);
    if (mediaLayer && blendMode !== 'source-over') activeParts.push(blendLabelMap[blendMode] || blendMode);

    const defaultSummary = textLayer
      ? '分行字号 · 字距 · 旋转 · 淡入'
      : mediaLayer
      ? '旋转 · 淡入淡出 · 混合模式'
      : '旋转 · 淡入淡出';

    return (
      <IxSection
        id="lyr-advanced"
        title="高级"
        summary={activeParts.length > 0 ? activeParts.join(' · ') : defaultSummary}
        defaultOpen={false}
      >
        {textLayer && (
          <>
            <IxSubLabel>分行字号</IxSubLabel>
            {maxHardLines <= 1 ? (
              <IxNote>文案用回车分成多行后，可分别设置每行字号（对整批生效）</IxNote>
            ) : (
              <>
                {Array.from({ length: maxHardLines }, (_, i) => (
                  <IxSlider
                    key={i}
                    label={`第 ${i + 1} 行`}
                    value={Math.round((textLayer.lineScales?.[i] ?? 1) * 100)}
                    min={50}
                    max={200}
                    step={5}
                    defaultValue={100}
                    unit="%"
                    onChange={(val) => {
                      const next = Array.from(
                        { length: maxHardLines },
                        (_, idx) => textLayer.lineScales?.[idx] ?? 1
                      );
                      next[i] = Number((val / 100).toFixed(2));
                      handleUpdateSelected({ lineScales: next });
                    }}
                  />
                ))}
                <IxNote>自动缩放会按比例同时缩小各行</IxNote>
              </>
            )}

            <IxSlider
              label="字间距"
              value={letterSpacing}
              min={-20}
              max={20}
              step={0.5}
              defaultValue={0}
              unit="px"
              onChange={(val) =>
                handleUpdateSelected({
                  font: { ...(textLayer.font || {}), letterSpacing: val } as TextCardLayer['font'],
                })
              }
            />
          </>
        )}

        <IxSlider
          label="旋转"
          value={rotation}
          min={-180}
          max={180}
          step={1}
          defaultValue={0}
          unit="°"
          onChange={(val) => handleUpdateSelected({ rotation: val } as any)}
        />

        {(!selectedLayer.enterAnim || selectedLayer.enterAnim === 'none') && (
          <IxSlider
            label="传统淡入"
            value={fadeIn}
            min={0}
            max={3}
            step={0.1}
            defaultValue={0}
            unit="s"
            onChange={(val) => handleUpdateSelected({ fadeIn: Math.max(0, val) })}
          />
        )}

        {(!selectedLayer.exitAnim || selectedLayer.exitAnim === 'none') && (
          <IxSlider
            label="传统淡出"
            value={fadeOut}
            min={0}
            max={3}
            step={0.1}
            defaultValue={0}
            unit="s"
            onChange={(val) => handleUpdateSelected({ fadeOut: Math.max(0, val) })}
          />
        )}

        {mediaLayer && (
          <IxRow label="混合模式">
            <IxSelect
              value={blendMode}
              options={[
                { label: '正常', value: 'source-over' },
                { label: '滤色 (去黑底)', value: 'screen' },
                { label: '正片叠底 (去白底)', value: 'multiply' },
                { label: '叠加', value: 'overlay' },
              ]}
              onChange={(val) =>
                handleUpdateSelected({ blendMode: val as MediaLayer['blendMode'] })
              }
            />
          </IxRow>
        )}
      </IxSection>
    );
  };

  const renderAnimSection = () => {
    const enterAnim = selectedLayer.enterAnim || 'none';
    const exitAnim = selectedLayer.exitAnim || 'none';
    const enterDur = selectedLayer.enterAnimDur ?? DEFAULT_ENTER_ANIM_DUR;
    const exitDur = selectedLayer.exitAnimDur ?? DEFAULT_EXIT_ANIM_DUR;
    const enterOpt = LAYER_ANIM_OPTIONS.find((o) => o.value === enterAnim);
    const exitOpt = LAYER_ANIM_OPTIONS.find((o) => o.value === exitAnim);
    const parts: string[] = [];
    if (enterAnim !== 'none' && enterOpt) parts.push(`${enterOpt.enterLabel} ${enterDur}s`);
    if (exitAnim !== 'none' && exitOpt) parts.push(`${exitOpt.exitLabel} ${exitDur}s`);
    const summary = parts.length > 0 ? parts.join(' · ') : '无（默认）';

    return (
      <IxSection
        id="lyr-anim"
        title="入场与出场动画"
        summary={summary}
        defaultOpen={false}
      >
        <IxRow label="入场动画">
          <IxSelect
            value={enterAnim}
            options={LAYER_ANIM_OPTIONS.map((o) => ({ label: o.enterLabel, value: o.value }))}
            onChange={(val) => {
              const next = val as LayerAnimType;
              handleUpdateSelected({
                enterAnim: next,
                ...(next !== 'none' && selectedLayer.enterAnimDur === undefined
                  ? { enterAnimDur: DEFAULT_ENTER_ANIM_DUR }
                  : {}),
              });
            }}
          />
        </IxRow>
        {enterAnim !== 'none' && (
          <IxSlider
            label="入场时长"
            value={Number(enterDur.toFixed(2))}
            min={0.1}
            max={2}
            step={0.05}
            defaultValue={DEFAULT_ENTER_ANIM_DUR}
            unit="s"
            onChange={(val) => handleUpdateSelected({ enterAnimDur: Number(val.toFixed(2)) })}
          />
        )}

        <IxRow label="出场动画">
          <IxSelect
            value={exitAnim}
            options={LAYER_ANIM_OPTIONS.map((o) => ({ label: o.exitLabel, value: o.value }))}
            onChange={(val) => {
              const next = val as LayerAnimType;
              handleUpdateSelected({
                exitAnim: next,
                ...(next !== 'none' && selectedLayer.exitAnimDur === undefined
                  ? { exitAnimDur: DEFAULT_EXIT_ANIM_DUR }
                  : {}),
              });
            }}
          />
        </IxRow>
        {exitAnim !== 'none' && (
          <IxSlider
            label="出场时长"
            value={Number(exitDur.toFixed(2))}
            min={0.1}
            max={2}
            step={0.05}
            defaultValue={DEFAULT_EXIT_ANIM_DUR}
            unit="s"
            onChange={(val) => handleUpdateSelected({ exitAnimDur: Number(val.toFixed(2)) })}
          />
        )}
        <IxNote>支持文字、邀约卡、图片与贴纸，预览与导出完全一致</IxNote>
      </IxSection>
    );
  };

  const typeBadge =
    selectedLayer.type === 'waCard'
      ? { label: '邀约', color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.16)' }
      : selectedLayer.type === 'media'
      ? { label: '媒体', color: '#34d399', bg: 'rgba(16, 185, 129, 0.16)' }
      : { label: '文字', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.16)' };

  return (
    <div className="lp-inspector-body">
      {/* 选中图层身份栏：类型徽章 + 名称输入 + 显隐 + 复制 + 删除 */}
      <div className="lp-inspector-head">
        <span
          style={{
            padding: '2px 6px',
            borderRadius: 4,
            fontSize: 10,
            fontWeight: 700,
            color: typeBadge.color,
            background: typeBadge.bg,
            flexShrink: 0,
          }}
        >
          {typeBadge.label}
        </span>
        <input
          type="text"
          className="ix-input"
          value={selectedLayer.name}
          placeholder="图层名称"
          onChange={(e) => handleUpdateSelected({ name: e.target.value })}
          style={{ fontWeight: 600 }}
        />
        <IxButton
          variant="icon"
          onClick={() =>
            handleUpdateSelected({ enabled: selectedLayer.enabled === false ? true : false })
          }
          title={selectedLayer.enabled !== false ? '显示中（点击隐藏图层）' : '已隐藏（点击显示图层）'}
          style={{
            color: selectedLayer.enabled !== false ? 'var(--ix-ac)' : 'var(--ix-tx3)',
          }}
        >
          {selectedLayer.enabled !== false ? <Eye size={13} /> : <EyeOff size={13} />}
        </IxButton>
        {onDuplicateLayer && (
          <IxButton
            variant="icon"
            onClick={(e) => onDuplicateLayer(selectedLayer.id, e)}
            title="复制此图层"
          >
            <Copy size={13} />
          </IxButton>
        )}
        {onDeleteLayer && (
          <IxButton
            variant="icon"
            className="is-danger"
            onClick={(e) => onDeleteLayer(selectedLayer.id, e)}
            title="删除此图层"
          >
            <Trash2 size={13} />
          </IxButton>
        )}
      </div>

      {/* 文字卡：固定 7 个折叠区顺序 */}
      {textLayer && (
        <>
          <TextContentInspector
            textLayer={textLayer}
            activeRow={activeRow}
            currentBoxW={currentBoxW}
            onUpdate={(patch) => handleUpdateSelected(patch)}
            updateRow={updateRow}
          />

          <IxSection
            id="lyr-rules"
            title="模板规则（批量自适应）"
            summary={rulesSummary}
            defaultOpen={true}
          >
            <IxNote>
              以下规则随模板保存，批量套用时按每一行的文案和分界线自动适配
            </IxNote>

            {renderSplitAnchorRows()}

            <IxRow label="尺寸模式">
              <IxSegmented<'autoHeight' | 'hug' | 'fixed'>
                value={
                  textLayer.sizing ??
                  (textLayer.heightMode === 'auto' ? 'autoHeight' : 'fixed')
                }
                options={[
                  { value: 'autoHeight', label: '宽固定·高自适应' },
                  { value: 'hug', label: '全自适应' },
                  { value: 'fixed', label: '固定大小' },
                ]}
                onChange={(val) =>
                  handleUpdateSelected({
                    sizing: val,
                    heightMode: val === 'fixed' ? 'fixed' : 'auto',
                  })
                }
              />
            </IxRow>

            <IxRow label="伸缩基准">
              <IxSegmented<'top' | 'center' | 'bottom'>
                value={textLayer.growFrom || 'center'}
                options={[
                  { value: 'top', label: '上' },
                  { value: 'center', label: '中' },
                  { value: 'bottom', label: '下' },
                ]}
                onChange={(growFrom) => handleUpdateSelected({ growFrom })}
              />
            </IxRow>

            <IxRow label="自动缩放">
              <IxSwitch
                checked={isShrinkOn}
                onChange={(checked) =>
                  handleUpdateSelected({
                    overflow: checked ? 'shrink' : 'visible',
                    autoShrink: checked,
                  })
                }
              />
            </IxRow>

            {isShrinkOn && (() => {
              const effectiveSizing =
                textLayer.sizing ??
                (textLayer.heightMode === 'auto' ? 'autoHeight' : 'fixed');
              const isFixedSizing = effectiveSizing === 'fixed';
              return (
                <>
                  {isFixedSizing ? (
                    <>
                      <IxSlider
                        label="最大高度"
                        value={currentBoxH}
                        min={100}
                        max={Math.round(ch * 0.6)}
                        step={10}
                        defaultValue={320}
                        unit="px"
                        onChange={(maxH) => handleUpdateSelected({ h: Math.round(maxH) })}
                      />
                      {currentBoxH > ch * 0.5 && (
                        <IxNote tone="warn">
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 6,
                            }}
                          >
                            <span>
                              最大高度 {currentBoxH}px 超过半屏，卡片会盖住其他图层，建议 200–500px
                            </span>
                            <IxButton
                              onClick={() => handleUpdateSelected({ h: 320 })}
                              style={{ flexShrink: 0 }}
                            >
                              改为 320px
                            </IxButton>
                          </div>
                        </IxNote>
                      )}
                    </>
                  ) : (
                    <IxNote>
                      当前为高度自适应，按「最多行数」缩放；需要限制高度请把尺寸模式改为固定大小
                    </IxNote>
                  )}
                  <IxSlider
                    label="最多行数"
                    value={textLayer.maxLines ?? 0}
                    min={0}
                    max={10}
                    step={1}
                    defaultValue={0}
                    title="0 = 不限"
                    onChange={(maxLines) => handleUpdateSelected({ maxLines })}
                  />
                  <IxSlider
                    label="最小字号"
                    value={textMinSize}
                    min={8}
                    max={Math.max(20, Math.min(60, textSize - 2))}
                    step={1}
                    defaultValue={20}
                    unit="px"
                    onChange={(minSize) =>
                      handleUpdateSelected({
                        font: { ...(textLayer.font || {}), minSize } as TextCardLayer['font'],
                      })
                    }
                  />

                  {textMinSize >= textSize && (
                    <IxNote tone="warn">
                      最小字号 ({textMinSize}px) ≥ 当前字号 ({textSize}px)，会导致字号无法缩小，建议设为 20–28px。
                    </IxNote>
                  )}

                  {Boolean(textLayer.maxLines && textLayer.maxLines > 0 && hardLinesCount > textLayer.maxLines) && (
                    <IxNote tone="warn">
                      当前文案包含 {hardLinesCount} 个回车换行（硬换行），无法通过缩小字号合并为 {textLayer.maxLines} 行；若需限制行数请去除多余回车，
                      {isFixedSizing ? `当前将按最大高度 (${currentBoxH}px) 缩放。` : '当前将按最多行数尽量缩放。'}
                    </IxNote>
                  )}

                  <AutoShrinkPreview
                    textLayer={textLayer}
                    onPatch={(patch) => handleUpdateSelected(patch)}
                  />
                </>
              );
            })()}

            <IxSubLabel>画面参考线</IxSubLabel>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '6px 12px',
                padding: '2px 0',
              }}
            >
              {(
                [
                  ['card', '卡片框'],
                  ['text', '文字区'],
                  ['maxHeight', '最大高度'],
                  ['split', '分界线'],
                ] as const
              ).map(([key, label]) => (
                <div
                  key={key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 11, color: 'var(--ix-tx2)' }}>{label}</span>
                  <IxSwitch
                    checked={textGuidePrefs[key]}
                    onChange={(val) => setTextGuidePref(key, val)}
                  />
                </div>
              ))}
            </div>
            <IxNote>
              参考线只在预览中显示，不会导出；需开启预览上方的辅助线(#)
            </IxNote>
          </IxSection>

          {renderTransformSection()}

          <MaskBoxInspector
            textLayer={textLayer}
            isBoxActive={isBoxActive}
            onUpdate={(patch) => handleUpdateSelected(patch)}
          />

          <TextFxInspector
            textLayer={textLayer}
            onUpdate={(patch) => handleUpdateSelected(patch)}
          />

          <TextDecoInspector
            textLayer={textLayer}
            onUpdate={(patch) => handleUpdateSelected(patch)}
          />

          <TimingInspector
            selectedLayer={selectedLayer}
            onUpdate={(patch) => handleUpdateSelected(patch)}
          />

          {renderAnimSection()}

          {renderAdvancedSection()}
        </>
      )}

      {/* 图片/视频图层 */}
      {mediaLayer && (
        <>
          <MediaLayerInspector
            mediaLayer={mediaLayer}
            onUpdate={(patch) => handleUpdateSelected(patch)}
            tabRowCount={tabRowCount}
            selectedRowCount={selectedRowCount}
            batchMediaReplaceTip={batchMediaReplaceTip}
            onBatchReplaceMedia={onBatchReplaceMedia}
          />
          {renderTransformSection()}
          <TimingInspector
            selectedLayer={selectedLayer}
            onUpdate={(patch) => handleUpdateSelected(patch)}
          />
          {renderAnimSection()}
          {renderAdvancedSection()}
        </>
      )}

      {/* WA 邀约卡图层 */}
      {waLayer && (
        <>
          <WaCardInspector
            layer={waLayer}
            activeRow={activeRow}
            canvasW={canvasW}
            updateRow={updateRow}
            onPatch={(patch) => handleUpdateSelected(patch)}
          />
          {renderTransformSection()}
          <TimingInspector
            selectedLayer={selectedLayer}
            onUpdate={(patch) => handleUpdateSelected(patch)}
          />
          {renderAnimSection()}
          {renderAdvancedSection()}
        </>
      )}
    </div>
  );
};
