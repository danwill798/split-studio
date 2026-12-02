import React from 'react';
import { Film, ScanFace } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../../store/index.js';
import * as api from '../../../api/index.js';
import type { FaceSlotTarget } from '../../../ai/faceFraming.js';
import { describeFaceRun, runRowFaceFraming, useFaceFramingBusy } from '../../../ai/faceFramingRunner.js';
import { DEFAULT_GRID_LAYOUT, resolveGridTree } from '../../../../shared/layout.js';
import { SubVideoSlotKey } from '../../../../shared/batch-assign.js';
import { Framing, GridNode, GridSlotRole, Row, TabLayout } from '../../../../shared/types.js';
import {
  IxButton,
  IxCard,
  IxDisclosure,
  IxMenu,
  IxRow,
  IxSlider,
  IxTag,
} from '../ix.js';
import { IxTrimControl } from './IxTrimControl.js';

const basename = (p?: string | null) => (p ? p.split(/[\\/]/).pop() || p : '');

const dirname = (p?: string | null) => {
  if (!p) return '';
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  if (idx <= 0) return '';
  return idx === 2 && p[1] === ':' ? p.slice(0, 3) : p.slice(0, idx);
};

interface ExtraSlotSpec {
  slotKey: SubVideoSlotKey;
  title: string;
  posLabel: string;
  path: string;
  framing: Framing;
  framingKey: 'shortRightFraming' | 'short3Framing' | 'short4Framing' | 'short5Framing';
  vol: number;
  volKey: 'shortRightVolume' | 'short3Volume' | 'short4Volume' | 'short5Volume';
  trimStart: number | null | undefined;
  trimEnd: number | null | undefined;
  startKey: 'shortLoopRightStart' | 'shortLoop3Start' | 'shortLoop4Start' | 'shortLoop5Start';
  endKey: 'shortLoopRightEnd' | 'shortLoop3End' | 'shortLoop4End' | 'shortLoop5End';
}

export interface ExtraSubCardsProps {
  activeRow: Row;
  effectiveLayout: TabLayout;
  effectiveGridTree?: GridNode | null;
  onFlash?: (msg: string) => void;
}

export const ExtraSubCards: React.FC<ExtraSubCardsProps> = ({
  activeRow,
  effectiveLayout,
  effectiveGridTree,
  onFlash,
}) => {
  const {
    project,
    probeMap,
    updateRow,
    quickShuffleSubVideos,
    excludeSubVideo,
    probePaths,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      probeMap: s.probeMap,
      updateRow: s.updateRow,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
      excludeSubVideo: s.excludeSubVideo,
      probePaths: s.probePaths,
    }))
  );
  const faceBusy = useFaceFramingBusy();

  const isSplit3 = effectiveLayout === 'split3';
  const isGrid = effectiveLayout === 'grid';
  if (!isSplit3 && !isGrid) return null;

  const defaults = project.defaults;
  const fallbackFraming = activeRow.shortFraming || defaults.shortFraming;
  const faceTargetOf = (key: SubVideoSlotKey): FaceSlotTarget =>
    key === 'shortLoopRight' ? 'shortRight' : key === 'shortLoop3' ? 'short3' : key === 'shortLoop4' ? 'short4' : 'short5';
  const effShortVol =
    activeRow.shortVolume !== null && activeRow.shortVolume !== undefined && activeRow.shortVolume >= 0
      ? activeRow.shortVolume
      : defaults.shortVolume ?? 0;

  const buildSpec = (role: Extract<GridSlotRole, 'short2' | 'short3' | 'short4' | 'short5'>): ExtraSlotSpec => {
    if (role === 'short2') {
      const vol =
        activeRow.shortRightVolume !== null &&
        activeRow.shortRightVolume !== undefined &&
        activeRow.shortRightVolume >= 0
          ? activeRow.shortRightVolume
          : effShortVol;
      return {
        slotKey: 'shortLoopRight',
        title: '副视频 2',
        posLabel: isSplit3 ? '下方右侧' : '多格',
        path: activeRow.shortLoopRight || '',
        framing: activeRow.shortRightFraming || fallbackFraming,
        framingKey: 'shortRightFraming',
        vol,
        volKey: 'shortRightVolume',
        trimStart: activeRow.shortLoopRightStart,
        trimEnd: activeRow.shortLoopRightEnd,
        startKey: 'shortLoopRightStart',
        endKey: 'shortLoopRightEnd',
      };
    }
    if (role === 'short3') {
      const vol = (activeRow.short3Volume ?? 0) >= 0 ? (activeRow.short3Volume ?? 0) : 0;
      return {
        slotKey: 'shortLoop3',
        title: '副视频 3',
        posLabel: '多格',
        path: activeRow.shortLoop3 || '',
        framing: activeRow.short3Framing || fallbackFraming,
        framingKey: 'short3Framing',
        vol,
        volKey: 'short3Volume',
        trimStart: activeRow.shortLoop3Start,
        trimEnd: activeRow.shortLoop3End,
        startKey: 'shortLoop3Start',
        endKey: 'shortLoop3End',
      };
    }
    if (role === 'short4') {
      const vol = (activeRow.short4Volume ?? 0) >= 0 ? (activeRow.short4Volume ?? 0) : 0;
      return {
        slotKey: 'shortLoop4',
        title: '副视频 4',
        posLabel: '多格',
        path: activeRow.shortLoop4 || '',
        framing: activeRow.short4Framing || fallbackFraming,
        framingKey: 'short4Framing',
        vol,
        volKey: 'short4Volume',
        trimStart: activeRow.shortLoop4Start,
        trimEnd: activeRow.shortLoop4End,
        startKey: 'shortLoop4Start',
        endKey: 'shortLoop4End',
      };
    }
    const vol = (activeRow.short5Volume ?? 0) >= 0 ? (activeRow.short5Volume ?? 0) : 0;
    return {
      slotKey: 'shortLoop5',
      title: '副视频 5',
      posLabel: '多格',
      path: activeRow.shortLoop5 || '',
      framing: activeRow.short5Framing || fallbackFraming,
      framingKey: 'short5Framing',
      vol,
      volKey: 'short5Volume',
      trimStart: activeRow.shortLoop5Start,
      trimEnd: activeRow.shortLoop5End,
      startKey: 'shortLoop5Start',
      endKey: 'shortLoop5End',
    };
  };

  let slots: ExtraSlotSpec[] = [];
  if (isSplit3) {
    slots = [buildSpec('short2')];
  } else if (isGrid) {
    const tree = effectiveGridTree || DEFAULT_GRID_LAYOUT;
    const { cells } = resolveGridTree(tree, 1080, 1920);
    const roles = new Set(cells.map((c) => c.role));
    const ordered: Array<'short2' | 'short3' | 'short4' | 'short5'> = [
      'short2',
      'short3',
      'short4',
      'short5',
    ];
    slots = ordered.filter((r) => roles.has(r)).map(buildSpec);
  }
  const slotsWithFace = slots.map((s) => ({ ...s, faceTarget: faceTargetOf(s.slotKey) }));

  return (
    <>
      {slotsWithFace.map((slot) => {
        const dur = slot.path ? probeMap[slot.path]?.durationSec : undefined;
        const durText = dur && dur > 0 ? `${dur.toFixed(1)}s` : slot.path ? '待探测' : '未选择';
        const fx = Math.round(slot.framing.focusX ?? 50);
        const fy = Math.round(slot.framing.focusY ?? 50);
        const zoom = Number((slot.framing.zoom ?? 1.0).toFixed(2));
        const volPct = Math.round(slot.vol * 100);
        const isTrimmed =
          (slot.trimStart != null && slot.trimStart > 0) ||
          (slot.trimEnd != null && slot.trimEnd > (slot.trimStart || 0));
        const trimSummary = isTrimmed
          ? `${slot.trimStart ?? 0}–${slot.trimEnd ?? (dur ? dur.toFixed(1) : '结尾')}s`
          : dur && dur > 0
          ? `完整 ${dur.toFixed(1)}s`
          : '完整原片';

        const updateSlotFraming = (patch: Partial<Framing>) => {
          updateRow(activeRow.id, {
            [slot.framingKey]: { ...slot.framing, ...patch },
          } as Partial<Row>);
        };

        const handlePick = async () => {
          const files = await api.pickFiles({
            kind: 'video',
            multiple: false,
            title: `选择${slot.title}文件`,
          });
          if (files.length > 0) {
            updateRow(activeRow.id, { [slot.slotKey]: files[0] } as Partial<Row>);
            probePaths([files[0]]);
          }
        };

        return (
          <IxCard
            key={slot.slotKey}
            icon={<Film size={14} />}
            title={slot.title}
            tag={<IxTag>{slot.posLabel}</IxTag>}
            subtitle={`${basename(slot.path) || '未选择'} · ${durText}`}
            actions={
              <>
                <IxButton
                  title={`换一个${slot.title}`}
                  onClick={() =>
                    void quickShuffleSubVideos({ rowId: activeRow.id, slotKey: slot.slotKey })
                  }
                >
                  换
                </IxButton>
                <IxButton
                  disabled={!slot.path}
                  title={`排除当前${slot.title}并换下一个`}
                  onClick={async () => {
                    const res = await excludeSubVideo({
                      rowId: activeRow.id,
                      slotKey: slot.slotKey,
                    });
                    if (res.ok && onFlash) {
                      onFlash(`已排除 ${res.fileName || slot.title}`);
                    }
                  }}
                >
                  排除
                </IxButton>
                <IxMenu
                  items={[
                    {
                      key: 'pick',
                      label: '选择文件…',
                      onClick: () => void handlePick(),
                    },
                    {
                      key: 'open-folder',
                      label: '打开所在文件夹',
                      disabled: !slot.path,
                      onClick: () => {
                        const dir = dirname(slot.path);
                        if (dir) void api.openFolderInExplorer(dir);
                      },
                    },
                    {
                      key: 'reset',
                      separatorBefore: true,
                      label: `重置${slot.title}参数`,
                      onClick: () => {
                        updateRow(activeRow.id, {
                          [slot.framingKey]: { focusX: 50, focusY: 50, zoom: 1.0 },
                          [slot.volKey]: 0,
                          [slot.startKey]: null,
                          [slot.endKey]: null,
                        } as Partial<Row>);
                        onFlash?.(`已重置${slot.title}参数`);
                      },
                    },
                  ]}
                />
              </>
            }
          >
            <IxDisclosure
              id={`extra-${slot.slotKey}-framing`}
              title="取景"
              summary={`X ${fx} · Y ${fy} · ${zoom.toFixed(2)}×`}
            >
              <IxSlider
                label="水平 X"
                value={fx}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={50}
                onChange={(v) => updateSlotFraming({ focusX: v })}
              />
              <IxSlider
                label="垂直 Y"
                value={fy}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={50}
                onChange={(v) => updateSlotFraming({ focusY: v })}
              />
              <IxSlider
                label="缩放"
                value={zoom}
                min={1}
                max={3}
                step={0.05}
                unit="×"
                defaultValue={1}
                onChange={(v) => updateSlotFraming({ zoom: v })}
              />
              <IxRow label="快速">
                <IxButton
                  onClick={() => updateSlotFraming({ focusX: 50, focusY: 50, zoom: 1.0 })}
                >
                  居中占满
                </IxButton>
                <IxButton
                  disabled={!slot.path || Boolean(faceBusy)}
                  onClick={async () => {
                    const res = await runRowFaceFraming(activeRow.id, [slot.faceTarget]);
                    if (res) onFlash?.(describeFaceRun(res));
                  }}
                  title={`只对${slot.title}：离线 AI 识别人脸并按当前构图风格缩放居正`}
                >
                  <ScanFace size={11} />
                  <span>{`追脸${slot.title.replace('副视频 ', '副')}`}</span>
                </IxButton>
              </IxRow>
            </IxDisclosure>

            <IxDisclosure
              id={`extra-${slot.slotKey}-trim`}
              title="截取"
              summary={trimSummary}
            >
              <IxTrimControl
                label={`${slot.title}片段截取`}
                src={slot.path || undefined}
                sourceDuration={dur}
                trimStart={slot.trimStart}
                trimEnd={slot.trimEnd}
                onChange={(start, end) =>
                  updateRow(activeRow.id, {
                    [slot.startKey]: start,
                    [slot.endKey]: end,
                  } as Partial<Row>)
                }
              />
            </IxDisclosure>

            <IxDisclosure
              id={`extra-${slot.slotKey}-vol`}
              title="音量"
              summary={`${volPct}%`}
            >
              <IxSlider
                label="音量"
                value={volPct}
                min={0}
                max={200}
                step={5}
                unit="%"
                defaultValue={0}
                onChange={(v) =>
                  updateRow(activeRow.id, { [slot.volKey]: v / 100 } as Partial<Row>)
                }
              />
            </IxDisclosure>
          </IxCard>
        );
      })}
    </>
  );
};
