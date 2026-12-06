import React from 'react';
import { Crosshair, FolderOpen, Play, Shuffle, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../../store/index.js';
import * as api from '../../../api/index.js';
import { Framing, ProjectDefaults, Row, TabLayout } from '../../../../shared/types.js';
import { isRowIntroEnabled, isRowOutroEnabled } from '../../../../shared/resolve.js';
import { isStageLayoutSupported } from '../../../../shared/stage-segments.js';
import {
  IxButton,
  IxNote,
  IxRow,
  IxSegmented,
  IxSlider,
  IxSubLabel,
  IxSwitch,
} from '../ix.js';
import { IxTrimControl } from './IxTrimControl.js';

type StageMode = 'slot' | 'fullscreen';
type SegmentState = 'fullscreen' | 'slot' | 'off';
type StageTransition = 'zoom' | 'fade' | 'cut';

/** 时序分段相关字段（供面板批量应用；不含布局字段以防止覆盖目标行排版） */
export const stageMediaPatchOfRow = (row: Row): Partial<Row> => ({
  enableIntro: row.enableIntro,
  enableOutro: row.enableOutro,
  enableIntroOutro: row.enableIntroOutro,
  introStage: row.introStage ?? null,
  outroStage: row.outroStage ?? null,
  stageFramingSync: row.stageFramingSync ?? null,
  stageTransition: row.stageTransition ?? null,
  stageTransDuration: row.stageTransDuration ?? null,
  introFraming: row.introFraming,
  outroFraming: row.outroFraming,
});

const FLOW_MODES: Array<{ id: string; label: string; desc: string; patch: Partial<Row> }> = [
  {
    id: 'fs-pip',
    label: '全屏开场 → 小窗',
    desc: '开场全屏播放，结束后平滑缩进画中画小窗',
    patch: { layout: 'pip', pipSwapVideos: false, enableIntro: true, introStage: 'fullscreen', outroStage: 'slot' },
  },
  {
    id: 'fs-top',
    label: '全屏开场 → 上分屏',
    desc: '开场全屏播放，结束后平滑转入上下分屏上方',
    patch: { layout: 'split2', longPosition: 'bottom', enableIntro: true, introStage: 'fullscreen', outroStage: 'slot' },
  },
  {
    id: 'fs-bottom',
    label: '全屏开场 → 下分屏',
    desc: '开场全屏播放，结束后平滑转入上下分屏下方',
    patch: { layout: 'split2', longPosition: 'top', enableIntro: true, introStage: 'fullscreen', outroStage: 'slot' },
  },
  {
    id: 'plain',
    label: '全程原位播放',
    desc: '开场、正文、收尾均在小窗或分屏内原位播放',
    patch: { introStage: 'slot', outroStage: 'slot' },
  },
];

const fileName = (p?: string | null) => (p ? p.split(/[\\/]/).pop() || p : '');

export function getStageSummary(
  row: Row,
  effectiveLayout: TabLayout,
  defaults: ProjectDefaults
): string {
  const supported = isStageLayoutSupported(effectiveLayout) && !(effectiveLayout === 'pip' && row.pipSwapVideos);
  if (!supported) return '原位播放';
  const introMode = (row.introStage ?? defaults.introStage ?? 'slot') as StageMode;
  const outroMode = (row.outroStage ?? defaults.outroStage ?? 'slot') as StageMode;
  const introOn = Boolean(row.shortIntro) && isRowIntroEnabled(row, defaults);
  const outroOn = Boolean(row.shortOutro) && isRowOutroEnabled(row, defaults);

  const slotLabel =
    effectiveLayout === 'pip'
      ? '小窗'
      : effectiveLayout === 'split2'
      ? (row.longPosition ?? defaults.longPosition) === 'bottom'
        ? '上分屏'
        : '下分屏'
      : '原位';

  if (introOn && introMode === 'fullscreen') {
    return `全屏开场 → ${slotLabel}`;
  }
  if (outroOn && outroMode === 'fullscreen') {
    return `${slotLabel} → 全屏收尾`;
  }
  if (introOn || outroOn) {
    return `${slotLabel} · 分段`;
  }
  return '全程原位播放';
}

export interface StageSegmentsBlockProps {
  activeRow: Row;
  effectiveLayout: TabLayout;
}

export const StageSegmentsBlock: React.FC<StageSegmentsBlockProps> = ({
  activeRow,
  effectiveLayout,
}) => {
  const { project, probeMap, probePaths, updateRow, setPreviewTime, quickShuffleSubVideos } = useStore(
    useShallow((s) => ({
      project: s.project,
      probeMap: s.probeMap,
      probePaths: s.probePaths,
      updateRow: s.updateRow,
      setPreviewTime: s.setPreviewTime,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
    }))
  );

  const defaults = project.defaults;
  const supported = isStageLayoutSupported(effectiveLayout) && !(effectiveLayout === 'pip' && activeRow.pipSwapVideos);

  const introMode: StageMode = (activeRow.introStage ?? defaults.introStage ?? 'slot') as StageMode;
  const outroMode: StageMode = (activeRow.outroStage ?? defaults.outroStage ?? 'slot') as StageMode;
  const sync = (activeRow.stageFramingSync ?? defaults.stageFramingSync ?? true) !== false;
  const transition: StageTransition = (activeRow.stageTransition ?? defaults.stageTransition ?? 'zoom') as StageTransition;
  const transDur = Number(activeRow.stageTransDuration ?? defaults.stageTransDuration ?? 0.5);

  const hasIntro = Boolean(activeRow.shortIntro);
  const hasOutro = Boolean(activeRow.shortOutro);
  const introEnabled = isRowIntroEnabled(activeRow, defaults);
  const outroEnabled = isRowOutroEnabled(activeRow, defaults);

  const introStartNum = Number(activeRow.shortIntroStart ?? defaults.shortIntroStart ?? 0);
  const introRawEnd =
    activeRow.shortIntroEnd ??
    defaults.shortIntroEnd ??
    (activeRow.shortIntro ? probeMap[activeRow.shortIntro]?.durationSec : undefined) ??
    3;
  const introPlayEst = hasIntro && introEnabled ? Math.max(0.1, Number(introRawEnd) - introStartNum) : 0;

  const longDurEst = activeRow.longVideo ? (probeMap[activeRow.longVideo]?.durationSec ?? 15) : 15;
  const longStartNum = Number(activeRow.longVideoStart ?? 0);
  const longEndNum =
    activeRow.longVideoEnd != null && activeRow.longVideoEnd > longStartNum
      ? activeRow.longVideoEnd
      : longDurEst;
  const mainPlayEst = Math.max(0.5, longEndNum - longStartNum);
  const outroStartEst = introPlayEst + mainPlayEst;

  const slotName =
    effectiveLayout === 'pip'
      ? '小窗'
      : effectiveLayout === 'split2'
      ? (activeRow.longPosition ?? defaults.longPosition) === 'bottom'
        ? '上分屏'
        : '下分屏'
      : '原位';

  const shortF = {
    focusX: activeRow.shortFraming?.focusX ?? defaults.shortFraming.focusX,
    focusY: activeRow.shortFraming?.focusY ?? defaults.shortFraming.focusY,
    zoom: activeRow.shortFraming?.zoom ?? defaults.shortFraming.zoom,
  };

  const applyTemplate = (patch: Partial<Row>) => {
    updateRow(activeRow.id, { ...patch, enableIntroOutro: true });
  };

  const handlePickSegmentFile = async (
    field: 'shortIntro' | 'shortLoop' | 'shortOutro',
    title: string
  ) => {
    try {
      const files = await api.pickFiles({ kind: 'video', multiple: false, title });
      if (files.length > 0) {
        const patch: Partial<Row> = { [field]: files[0] };
        if (field === 'shortIntro') {
          patch.enableIntro = true;
          patch.enableIntroOutro = true;
          if (files[0] !== activeRow.shortIntro) {
            patch.shortIntroStart = null;
            patch.shortIntroEnd = null;
          }
        } else if (field === 'shortOutro') {
          patch.enableOutro = true;
          patch.enableIntroOutro = true;
          if (files[0] !== activeRow.shortOutro) {
            patch.shortOutroStart = null;
            patch.shortOutroEnd = null;
          }
        }
        updateRow(activeRow.id, patch);
        probePaths([files[0]]);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const renderFramingEditor = (key: 'introFraming' | 'outroFraming') => {
    if (sync) return null;
    const f = activeRow[key];
    const cur = {
      focusX: f?.focusX ?? shortF.focusX,
      focusY: f?.focusY ?? shortF.focusY,
      zoom: f?.zoom ?? shortF.zoom,
    };
    const set = (patch: Partial<Framing>) =>
      updateRow(activeRow.id, { [key]: { ...cur, ...patch } } as Partial<Row>);

    return (
      <>
        <IxSlider
          label="水平 X"
          value={Math.round(cur.focusX)}
          min={0}
          max={100}
          step={1}
          unit="%"
          defaultValue={50}
          onChange={(v) => set({ focusX: v })}
        />
        <IxSlider
          label="垂直 Y"
          value={Math.round(cur.focusY)}
          min={0}
          max={100}
          step={1}
          unit="%"
          defaultValue={50}
          onChange={(v) => set({ focusY: v })}
        />
        <IxSlider
          label="缩放"
          value={Number(cur.zoom.toFixed(2))}
          min={1}
          max={3}
          step={0.05}
          unit="×"
          defaultValue={1}
          onChange={(v) => set({ zoom: v })}
        />
      </>
    );
  };

  const renderSegment = (kind: 'intro' | 'outro') => {
    const isIntro = kind === 'intro';
    const has = isIntro ? hasIntro : hasOutro;
    const enabled = isIntro ? introEnabled : outroEnabled;
    const mode = isIntro ? introMode : outroMode;
    const segState: SegmentState = !enabled ? 'off' : mode;
    const path = isIntro ? activeRow.shortIntro : activeRow.shortOutro;
    const field = isIntro ? 'shortIntro' : 'shortOutro';
    const startKey = isIntro ? 'shortIntroStart' : 'shortOutroStart';
    const endKey = isIntro ? 'shortIntroEnd' : 'shortOutroEnd';
    const framingKey = isIntro ? 'introFraming' : 'outroFraming';
    const segDur = path ? probeMap[path]?.durationSec : undefined;
    const segTrimStart = isIntro
      ? activeRow.shortIntroStart ?? defaults.shortIntroStart ?? null
      : activeRow.shortOutroStart ?? null;
    const segTrimEnd = isIntro
      ? activeRow.shortIntroEnd ?? defaults.shortIntroEnd ?? null
      : activeRow.shortOutroEnd ?? null;
    const isSegTrimmed =
      (segTrimStart != null && segTrimStart > 0) ||
      (segTrimEnd != null && segTrimEnd > (segTrimStart || 0));
    const segDurTag = !has
      ? ''
      : isSegTrimmed
      ? ` · ${Number((segTrimStart ?? 0).toFixed(1))}–${
          segTrimEnd != null
            ? Number(segTrimEnd.toFixed(1))
            : segDur && segDur > 0
            ? Number(segDur.toFixed(1))
            : '尾'
        }s`
      : segDur && segDur > 0
      ? ` · ${Number(segDur.toFixed(1))}s`
      : '';

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <IxSubLabel
          right={
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <IxButton
                onClick={() =>
                  handlePickSegmentFile(field, isIntro ? '选择前置开场视频' : '选择后置收尾视频')
                }
                title={path || `选择${isIntro ? '前置开场' : '后置收尾'}视频`}
                style={{ maxWidth: 150, overflow: 'hidden' }}
              >
                <FolderOpen size={11} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {has ? fileName(path) : `选择${isIntro ? '开场' : '收尾'}…`}
                </span>
              </IxButton>
              {has && (
                <IxButton
                  variant="icon"
                  onClick={() =>
                    updateRow(activeRow.id, {
                      [field]: '',
                      [startKey]: null,
                      [endKey]: null,
                    } as Partial<Row>)
                  }
                  title="移除此片段"
                >
                  <X size={12} />
                </IxButton>
              )}
            </div>
          }
        >
          {`${isIntro ? '开场段' : '收尾段'}${segDurTag}`}
        </IxSubLabel>

        {has && (
          <>
            <IxRow label="显示位置">
              <IxSegmented<SegmentState>
                value={segState}
                options={[
                  { value: 'fullscreen', label: '全屏' },
                  { value: 'slot', label: slotName },
                  { value: 'off', label: '跳过' },
                ]}
                onChange={(v) => {
                  if (v === 'off') {
                    updateRow(activeRow.id, {
                      [isIntro ? 'enableIntro' : 'enableOutro']: false,
                    } as Partial<Row>);
                  } else {
                    updateRow(activeRow.id, {
                      [isIntro ? 'enableIntro' : 'enableOutro']: true,
                      [isIntro ? 'introStage' : 'outroStage']: v,
                    } as Partial<Row>);
                  }
                }}
              />
            </IxRow>

            {segState !== 'off' && (
              <>
                <IxRow label="定位">
                  <IxButton
                    onClick={() =>
                      setPreviewTime(isIntro ? 0 : Number((outroStartEst + 0.05).toFixed(2)))
                    }
                    title="跳到此段画面并在预览区直接拖动人物"
                  >
                    <Play size={11} />
                    <span>预览</span>
                  </IxButton>
                  <IxButton
                    onClick={() => {
                      if (segState === 'fullscreen' && !sync) {
                        const cur = activeRow[framingKey] || shortF;
                        updateRow(activeRow.id, {
                          [framingKey]: { ...cur, focusX: 50, focusY: 50 },
                        } as Partial<Row>);
                      } else {
                        updateRow(activeRow.id, {
                          shortFraming: { ...shortF, focusX: 50, focusY: 50 },
                        });
                      }
                    }}
                    title="将此段人物恢复水平垂直居中"
                  >
                    <Crosshair size={11} />
                    <span>居中</span>
                  </IxButton>
                </IxRow>

                <IxTrimControl
                  label={isIntro ? '前置开场段截取' : '后置收尾段截取'}
                  src={path || undefined}
                  sourceDuration={segDur && segDur > 0 ? segDur : undefined}
                  trimStart={segTrimStart}
                  trimEnd={segTrimEnd}
                  onChange={(start, end) =>
                    updateRow(activeRow.id, {
                      [startKey]: start,
                      [endKey]: end,
                    } as Partial<Row>)
                  }
                />
              </>
            )}

            {segState === 'fullscreen' && renderFramingEditor(framingKey)}
          </>
        )}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <IxSubLabel>编排模式</IxSubLabel>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
        {FLOW_MODES.map((tpl) => {
          const cur: Record<string, unknown> = {
            layout: effectiveLayout,
            longPosition: activeRow.longPosition ?? defaults.longPosition,
            pipSwapVideos: Boolean(activeRow.pipSwapVideos),
            enableIntro: introEnabled,
            introStage: introMode,
            outroStage: outroMode,
          };
          const active = Object.entries(tpl.patch).every(([k, v]) => cur[k] === v);
          return (
            <IxButton
              key={tpl.id}
              variant={active ? 'active' : undefined}
              title={tpl.desc}
              onClick={() => applyTemplate(tpl.patch)}
              style={{ justifyContent: 'center', fontSize: 11, padding: '0 6px' }}
            >
              {tpl.label}
            </IxButton>
          );
        })}
      </div>

      {!supported ? (
        <IxNote tone="warn">
          当前排版不支持全屏分段。选择上方全屏开场模式即可切换为画中画或上下分屏。
        </IxNote>
      ) : (
        <>
          {renderSegment('intro')}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <IxSubLabel
              right={
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <IxButton
                    onClick={() => handlePickSegmentFile('shortLoop', '选择正文副视频')}
                    title={activeRow.shortLoop || '选择正文副视频'}
                    style={{ maxWidth: 136, overflow: 'hidden' }}
                  >
                    <FolderOpen size={11} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {activeRow.shortLoop ? fileName(activeRow.shortLoop) : '选择正文…'}
                    </span>
                  </IxButton>
                  <IxButton
                    variant="icon"
                    onClick={() => void quickShuffleSubVideos({ rowId: activeRow.id, slotKey: 'shortLoop' })}
                    title="随机换一个正文副视频"
                  >
                    <Shuffle size={12} />
                  </IxButton>
                </div>
              }
            >
              {`正文段 (${slotName})`}
            </IxSubLabel>
            <IxRow label="定位">
              <IxButton
                onClick={() => setPreviewTime(Number(introPlayEst.toFixed(2)))}
                title="跳到正文段开头并在预览区调整人物位置"
              >
                <Play size={11} />
                <span>预览</span>
              </IxButton>
              <IxButton
                onClick={() =>
                  updateRow(activeRow.id, { shortFraming: { ...shortF, focusX: 50, focusY: 50 } })
                }
                title="将正文人物恢复居中"
              >
                <Crosshair size={11} />
                <span>居中</span>
              </IxButton>
            </IxRow>
          </div>

          {renderSegment('outro')}

          <IxSubLabel>转场与同步</IxSubLabel>
          <IxRow label="转场类型">
            <IxSegmented<StageTransition>
              value={transition}
              options={[
                { value: 'zoom', label: '平滑缩入' },
                { value: 'fade', label: '柔和叠化' },
                { value: 'cut', label: '直接硬切' },
              ]}
              onChange={(v) => updateRow(activeRow.id, { stageTransition: v })}
            />
          </IxRow>
          {transition !== 'cut' && (
            <IxSlider
              label="转场时长"
              value={transDur}
              min={0.1}
              max={2.0}
              step={0.1}
              unit="s"
              defaultValue={0.5}
              onChange={(v) => updateRow(activeRow.id, { stageTransDuration: v })}
            />
          )}
          <IxRow
            label="共用取景"
            title="关闭后，全屏开场/收尾与正文槽位可分别设置独立人物坐标"
          >
            <IxSwitch
              checked={sync}
              onChange={(v) => updateRow(activeRow.id, { stageFramingSync: v })}
            />
            <IxNote>全屏与正文共用人物取景</IxNote>
          </IxRow>
        </>
      )}
    </div>
  );
};
