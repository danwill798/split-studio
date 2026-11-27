import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../../store/index.js';
import { Row, TextCardLayer } from '../../../../shared/types.js';
import {
  NormalizedTextLayer,
  normalizeTextLayer,
  gradientToCss,
} from '../../../../shared/text-layer.js';
import {
  colorWithAlpha,
  measureTextFit,
  stripRichTextTags,
  TextFitResult,
} from '../../../../remotion/components/TextCard.js';
import {
  IxButton,
  IxDisclosure,
  IxNote,
  IxSegmented,
  IxTag,
  useFlashNote,
} from '../../inspector/ix.js';

export interface AutoShrinkPreviewProps {
  textLayer: TextCardLayer;
  onPatch?: (patch: Partial<TextCardLayer>) => void;
}

type SampleMode = 'current' | 'longest' | 'shortest';

interface RowShrinkStats {
  row: Row;
  index: number;
  rawText: string;
  plainText: string;
  charLen: number;
  norm: NormalizedTextLayer;
  fit: TextFitResult;
}

function resolveRowText(textLayer: TextCardLayer, r: Row): string {
  if (textLayer.fixedText) return textLayer.defaultText || '';
  return (textLayer.slot && r.texts?.[textLayer.slot]) || textLayer.defaultText || '';
}

export const AutoShrinkPreview: React.FC<AutoShrinkPreviewProps> = ({
  textLayer,
  onPatch,
}) => {
  const { project, activeTabId, activeRowId, setActiveRow } = useStore(
    useShallow((s) => ({
      project: s.project,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      setActiveRow: s.setActiveRow,
    }))
  );

  const [flashNote, flash] = useFlashNote(2500);

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const rows = currentTab?.rows || [];
  const activeIdx = Math.max(
    0,
    rows.findIndex((r) => r.id === activeRowId)
  );

  const baseNorm = useMemo(() => normalizeTextLayer(textLayer), [textLayer]);
  const origSize = baseNorm.text.size;

  const rowStats: RowShrinkStats[] = useMemo(() => {
    return rows.map((row, index) => {
      const rawText = resolveRowText(textLayer, row);
      const plainText = stripRichTextTags(rawText);
      const norm = normalizeTextLayer({ ...textLayer, defaultText: rawText });
      const fit = measureTextFit(rawText, norm);
      return {
        row,
        index,
        rawText,
        plainText,
        charLen: plainText.trim().length,
        norm,
        fit,
      };
    });
  }, [rows, textLayer]);

  const longestIdx = useMemo(() => {
    if (rowStats.length === 0) return 0;
    let best = 0;
    for (let i = 1; i < rowStats.length; i++) {
      if (rowStats[i].charLen > rowStats[best].charLen) best = i;
    }
    return best;
  }, [rowStats]);

  const shortestIdx = useMemo(() => {
    if (rowStats.length === 0) return 0;
    let best = -1;
    for (let i = 0; i < rowStats.length; i++) {
      if (rowStats[i].charLen === 0) continue;
      if (best === -1 || rowStats[i].charLen < rowStats[best].charLen) best = i;
    }
    return best === -1 ? 0 : best;
  }, [rowStats]);

  const [sampleMode, setSampleMode] = useState<SampleMode>('current');
  const [previewIdx, setPreviewIdx] = useState<number>(activeIdx);

  useEffect(() => {
    if (sampleMode === 'current') {
      setPreviewIdx(activeIdx);
    } else if (sampleMode === 'longest') {
      setPreviewIdx(longestIdx);
    } else if (sampleMode === 'shortest') {
      setPreviewIdx(shortestIdx);
    }
  }, [sampleMode, activeIdx, longestIdx, shortestIdx]);

  const safeIdx =
    rowStats.length > 0 ? Math.max(0, Math.min(rowStats.length - 1, previewIdx)) : 0;
  const activeStat = rowStats[safeIdx];

  const [containerW, setContainerW] = useState<number>(330);
  const roRef = useRef<ResizeObserver | null>(null);
  const boxWrapRef = useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    roRef.current = null;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 40) setContainerW(w);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      roRef.current = ro;
    }
  }, []);

  useEffect(() => {
    return () => {
      roRef.current?.disconnect();
    };
  }, []);

  if (rowStats.length === 0 || !activeStat) {
    return null;
  }

  const sizing = baseNorm.sizing;
  const isFixed = sizing === 'fixed';
  const isHug = sizing === 'hug';

  const layerW = Math.max(100, textLayer.w || 910);
  const layerH = Math.max(40, textLayer.h || 240);
  const boxPixelW = Math.max(160, containerW);
  const scale = isFixed
    ? Math.min(boxPixelW / layerW, 220 / layerH)
    : boxPixelW / layerW;

  const fixedBoxW = Math.max(60, Math.round(layerW * scale));
  const fixedBoxH = Math.max(24, Math.round(layerH * scale));
  const previewText = activeStat.plainText.trim()
    ? activeStat.plainText
    : '（空文案）';
  const paragraphs = previewText.split('\n');

  const handleModeChange = (mode: SampleMode) => {
    setSampleMode(mode);
    if (mode === 'current') setPreviewIdx(activeIdx);
    else if (mode === 'longest') setPreviewIdx(longestIdx);
    else setPreviewIdx(shortestIdx);
  };

  const pad = baseNorm.box.padding;
  const boxBg =
    textLayer.boxEnabled !== false
      ? baseNorm.box.gradient
        ? gradientToCss(baseNorm.box.gradient)
        : colorWithAlpha(baseNorm.box.color, baseNorm.box.opacity)
      : 'rgba(255, 255, 255, 0.03)';

  const usedSizes = rowStats.map((s) => s.fit.size);
  const minUsed = Math.min(...usedSizes);
  const maxUsed = Math.max(...usedSizes);
  const failRows = rowStats.filter((s) => !s.fit.fits);
  const fitCount = rowStats.length - failRows.length;
  const currentEffectiveMin = activeStat.fit.minSize;

  // 一键修复建议计算
  let lowerMinFix: number | null = null;
  let canIncreaseMaxLines = false;
  let tallerHFix: number | null = null;
  let tallerHHasMaxLinesWarn = false;

  if (failRows.length > 0 && onPatch) {
    const min8Results = failRows.map((s) => measureTextFit(s.rawText, s.norm, 8));
    if (min8Results.every((r) => r.fits)) {
      const k = Math.min(...min8Results.map((r) => r.size));
      if (k >= 8 && k < currentEffectiveMin) {
        lowerMinFix = k;
      }
    }

    if (!isFixed && baseNorm.maxLines > 0) {
      canIncreaseMaxLines = true;
    }

    if (isFixed) {
      const rawNeededH = Math.ceil(
        Math.max(...failRows.map((s) => s.fit.contentH)) + pad.top + pad.bottom
      );
      const roundedH = Math.min(1920, Math.ceil(rawNeededH / 10) * 10);
      if (rawNeededH <= 1920 && roundedH > textLayer.h) {
        tallerHFix = roundedH;
        if (baseNorm.maxLines > 0) {
          tallerHHasMaxLinesWarn = failRows.some((s) => {
            const hardCount = s.rawText.split('\n').length;
            if (hardCount > baseNorm.maxLines) return true;
            return !measureTextFit(s.rawText, { ...s.norm, h: roundedH }).fits;
          });
        }
      }
    }
  }

  const hasActionableFix =
    lowerMinFix !== null || canIncreaseMaxLines || tallerHFix !== null;

  const vAlign = baseNorm.text.vAlign;
  const justifyContent =
    vAlign === 'top' ? 'flex-start' : vAlign === 'bottom' ? 'flex-end' : 'center';

  const textMaxW =
    baseNorm.text.width !== null
      ? Math.max(20, Math.round(baseNorm.text.width * scale))
      : undefined;

  const padTopPx = Math.round(pad.top * scale);
  const padRightPx = Math.round(pad.right * scale);
  const padBottomPx = Math.round(pad.bottom * scale);
  const padLeftPx = Math.round(pad.left * scale);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        marginTop: 6,
        padding: 8,
        borderRadius: 6,
        background: 'rgba(0, 0, 0, 0.22)',
        border: '1px solid var(--ix-line)',
      }}
    >
      {/* (a) 汇总行 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            fontSize: 11,
            color: 'var(--ix-tx2)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          全表 {rows.length} 行：✓ {fitCount} 行适配 · ✗ {failRows.length} 行放不下 · 字号{' '}
          {minUsed}–{maxUsed}px
        </span>
        <IxTag tone={failRows.length > 0 ? 'warn' : 'ac'}>
          {failRows.length > 0 ? `${failRows.length} 行放不下` : '全部适配'}
        </IxTag>
      </div>

      {/* (b) 放不下的行号按钮 */}
      {failRows.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          {failRows.slice(0, 12).map((s) => (
            <IxButton
              key={s.row.id}
              variant={s.index === safeIdx ? 'active' : undefined}
              onClick={() => {
                setPreviewIdx(s.index);
                setActiveRow(s.row.id);
              }}
              style={{ height: 20, padding: '0 6px', fontSize: 10 }}
              title={`跳转到第 ${s.index + 1} 行（${s.fit.size}px · ${s.fit.lines} 行）`}
            >
              #{s.index + 1}
            </IxButton>
          ))}
          {failRows.length > 12 && (
            <span style={{ fontSize: 10, color: 'var(--ix-tx3)' }}>
              +{failRows.length - 12}
            </span>
          )}
        </div>
      )}

      {/* (c) 一键修复建议 */}
      {failRows.length > 0 && onPatch && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {hasActionableFix ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {lowerMinFix !== null && (
                <IxButton
                  onClick={() => {
                    onPatch({
                      font: {
                        ...(textLayer.font || {}),
                        minSize: lowerMinFix,
                      } as TextCardLayer['font'],
                    });
                    flash(`已应用：最小字号降到 ${lowerMinFix}px`);
                  }}
                >
                  最小字号降到 {lowerMinFix}px 可全部放下
                </IxButton>
              )}
              {canIncreaseMaxLines && (
                <IxButton
                  onClick={() => {
                    const nextLines = baseNorm.maxLines + 1;
                    onPatch({ maxLines: nextLines });
                    flash(`已应用：最多行数调整为 ${nextLines} 行`);
                  }}
                >
                  最多行数 +1（→ {baseNorm.maxLines + 1} 行）
                </IxButton>
              )}
              {tallerHFix !== null && (
                <IxButton
                  onClick={() => {
                    onPatch({ h: tallerHFix });
                    flash(`已应用：最大高度加到 ${tallerHFix}px`);
                  }}
                >
                  最大高度加到 {tallerHFix}px
                </IxButton>
              )}
            </div>
          ) : (
            <IxNote tone="warn">
              这些行文案过长，建议精简或手动回车分行
            </IxNote>
          )}
          {tallerHHasMaxLinesWarn && (
            <IxNote tone="warn">
              部分行同时受限于最多行数（{baseNorm.maxLines} 行），仅增高可能仍放不下
            </IxNote>
          )}
        </div>
      )}

      {flashNote && <IxNote>{flashNote}</IxNote>}

      {/* (d) 折叠示意预览 */}
      <IxDisclosure
        id="asp-mini"
        title="示意预览"
        summary={`第 ${safeIdx + 1} 行 · ${activeStat.fit.size}px`}
        defaultOpen={false}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
          <IxSegmented<SampleMode>
            value={sampleMode}
            options={[
              { value: 'current', label: '当前行' },
              { value: 'longest', label: '最长文案' },
              { value: 'shortest', label: '最短文案' },
            ]}
            onChange={handleModeChange}
          />
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
            <IxButton
              variant="icon"
              disabled={safeIdx <= 0}
              title="上一行样本"
              onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
              style={{ width: 22, height: 22 }}
            >
              <ChevronLeft size={12} />
            </IxButton>
            <span
              style={{
                fontSize: 11,
                color: 'var(--ix-tx2)',
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
                minWidth: 58,
                textAlign: 'center',
              }}
            >
              第 {safeIdx + 1} / {rowStats.length} 行
            </span>
            <IxButton
              variant="icon"
              disabled={safeIdx >= rowStats.length - 1}
              title="下一行样本"
              onClick={() => setPreviewIdx((i) => Math.min(rowStats.length - 1, i + 1))}
              style={{ width: 22, height: 22 }}
            >
              <ChevronRight size={12} />
            </IxButton>
          </div>
        </div>

        <div
          ref={boxWrapRef}
          style={{
            width: '100%',
            paddingBottom: isFixed ? 40 : 4,
            display: 'flex',
            justifyContent: isFixed || isHug ? 'center' : 'flex-start',
          }}
        >
          <div
            style={{
              position: 'relative',
              display: isHug ? 'inline-flex' : 'flex',
              flexDirection: 'column',
              justifyContent: isFixed ? justifyContent : 'center',
              width: isFixed ? fixedBoxW : isHug ? 'auto' : boxPixelW,
              maxWidth: isHug ? boxPixelW : undefined,
              height: isFixed ? fixedBoxH : 'auto',
              boxSizing: 'border-box',
              background: boxBg,
              borderRadius: baseNorm.box.radii
                .map((r) => `${Math.round(r * scale)}px`)
                .join(' '),
              border: isFixed
                ? '1px dashed rgba(56, 189, 248, 0.55)'
                : '1px solid rgba(255, 255, 255, 0.14)',
              paddingTop: padTopPx,
              paddingRight: padRightPx,
              paddingBottom: padBottomPx,
              paddingLeft: padLeftPx,
              overflow: 'visible',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: padTopPx,
                right: padRightPx,
                bottom: padBottomPx,
                left: padLeftPx,
                border: '1px dashed rgba(255, 255, 255, 0.2)',
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                position: 'relative',
                width: isHug ? 'auto' : textMaxW ? `${textMaxW}px` : '100%',
                maxWidth: isHug && textMaxW ? `${textMaxW}px` : undefined,
                margin: !isHug && textMaxW ? '0 auto' : undefined,
                fontFamily: baseNorm.text.family,
                fontWeight: baseNorm.text.weight,
                fontStyle: baseNorm.text.italic ? 'italic' : 'normal',
                lineHeight: baseNorm.text.lineHeight,
                letterSpacing: `${baseNorm.text.letterSpacing * scale}px`,
                textAlign: baseNorm.text.align,
                textTransform: baseNorm.text.transform,
                color: activeStat.plainText.trim() ? baseNorm.text.color : 'var(--ix-tx3)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                overflow: 'visible',
                transform:
                  baseNorm.text.offsetX || baseNorm.text.offsetY
                    ? `translate(${Math.round(baseNorm.text.offsetX * scale)}px, ${Math.round(baseNorm.text.offsetY * scale)}px)`
                    : undefined,
              }}
            >
              {paragraphs.map((para, idx) => (
                <div
                  key={idx}
                  style={{
                    fontSize: Math.max(
                      5,
                      activeStat.fit.size * (baseNorm.text.lineScales[idx] ?? 1) * scale
                    ),
                  }}
                >
                  {para || '\u00A0'}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              fontSize: 11,
              color: 'var(--ix-tx2)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            字号 {activeStat.fit.size}px（原 {origSize}px） · {activeStat.fit.lines} 行
            {baseNorm.maxLines > 0 ? ` / 上限 ${baseNorm.maxLines} 行` : ''}
          </span>
          <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
            {!activeStat.fit.fits ? (
              <IxTag tone="warn">放不下</IxTag>
            ) : (
              <IxTag tone="ac">适配</IxTag>
            )}
          </div>
        </div>
      </IxDisclosure>
    </div>
  );
};
