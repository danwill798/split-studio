import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Film, FolderOpen, Music, ScanFace, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/index.js';
import * as api from '../../api/index.js';
import {
  FACE_FRAMING_PRESETS,
  FaceFramingPreset,
  FaceSlotTarget,
  listRowSubFaceTargets,
} from '../../ai/faceFraming.js';
import {
  describeFaceRun,
  faceSlotLabel,
  formatFaceAxesShort,
  runBatchFaceFraming,
  runRowFaceFraming,
  useFaceFramingAxes,
  useFaceFramingBusy,
  useFaceFramingPreset,
  useFocusedFaceSlot,
} from '../../ai/faceFramingRunner.js';
import { PINGPONG_MAX_SNIPPET_SEC } from '../../../shared/loop-mode.js';
import { findRowIdsByMainVideo } from '../../../shared/main-video-selection.js';
import { resolveEffectiveLongSpeed } from '../../../shared/resolve.js';
import { DynamicSubtitleConfig, DynamicSubtitleStyle, Framing, Row, ShortMultiMode, TabLayout, VideoEnhanceOptions } from '../../../shared/types.js';
import { SUBTITLES_UPDATED_EVENT } from '../Preview/DynamicSubtitleOverlay.js';
import {
  IxButton,
  IxCard,
  IxDisclosure,
  IxEmpty,
  IxMenu,
  IxNote,
  IxPanel,
  IxRow,
  IxSegmented,
  IxSlider,
  IxSubLabel,
  IxTag,
  useFlashNote,
} from './ix.js';
import { IxClipPlayDuration, IxTrimControl } from './media/IxTrimControl.js';
import { EnhanceControls, enhanceModeLabel } from './media/EnhanceControls.js';
import {
  StageSegmentsBlock,
  getStageSummary,
  stageMediaPatchOfRow,
} from './media/StageSegmentsBlock.js';
import { ExtraSubCards } from './media/ExtraSubCards.js';

const basename = (p?: string | null) => (p ? p.split(/[\\/]/).pop() || p : '');

const dirname = (p?: string | null) => {
  if (!p) return '';
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  if (idx <= 0) return '';
  return idx === 2 && p[1] === ':' ? p.slice(0, 3) : p.slice(0, idx);
};

export const MediaTab: React.FC = () => {
  const {
    project,
    presets,
    activeTabId,
    activeRowId,
    selectedRowIds,
    probeMap,
    updateRow,
    quickShuffleSubVideos,
    excludeSubVideo,
    batchApplyToSelected,
    applyPatchToTabRows,
    updateProjectDefaults,
    probePaths,
    openDialog,
  } = useStore(
    useShallow((s) => ({
      project: s.project,
      presets: s.presets,
      activeTabId: s.activeTabId,
      activeRowId: s.activeRowId,
      selectedRowIds: s.selectedRowIds,
      probeMap: s.probeMap,
      updateRow: s.updateRow,
      quickShuffleSubVideos: s.quickShuffleSubVideos,
      excludeSubVideo: s.excludeSubVideo,
      batchApplyToSelected: s.batchApplyToSelected,
      applyPatchToTabRows: s.applyPatchToTabRows,
      updateProjectDefaults: s.updateProjectDefaults,
      probePaths: s.probePaths,
      openDialog: s.openDialog,
    }))
  );

  const [flashNote, flash] = useFlashNote(2500);
  const [subBusy, setSubBusy] = useState(false);
  const [subStatusText, setSubStatusText] = useState('');
  const [facePreset, handleChangeFacePreset] = useFaceFramingPreset();
  const [faceAxes, setFaceAxes] = useFaceFramingAxes();
  const faceAxesLabel = formatFaceAxesShort(faceAxes);
  const toggleFaceAxis = (key: 'adjustX' | 'adjustY' | 'adjustZoom') => {
    const next = { ...faceAxes, [key]: !faceAxes[key] };
    if (!next.adjustX && !next.adjustY && !next.adjustZoom) return;
    setFaceAxes(next);
  };
  const faceBusy = useFaceFramingBusy();
  const focusedFaceSlot = useFocusedFaceSlot(activeRowId || undefined);

  const currentTab = project.tabs.find((t) => t.id === activeTabId) || project.tabs[0];
  const activeRow =
    currentTab?.rows.find((r) => r.id === activeRowId) || currentTab?.rows[0];
  const activeRowIdx = currentTab?.rows.findIndex((r) => r.id === activeRow?.id) ?? 0;

  if (!activeRow || !currentTab) {
    return <IxEmpty>请在左侧选择一行任务</IxEmpty>;
  }

  const defaults = project.defaults;
  const effectiveLayout: TabLayout = activeRow.layout || currentTab.layout || 'split2';
  // 当前任务里「有素材且在当前排版中可见」的副视频，供「本任务全部副视频」追脸
  const taskSubTargets = listRowSubFaceTargets(activeRow, Math.max(0, activeRowIdx), project, presets, probeMap);
  const effectiveGridTree = activeRow.gridLayout || currentTab.gridLayout || null;
  const longPos = activeRow.longPosition || defaults.longPosition || 'top';
  const pipSwap = Boolean(activeRow.pipSwapVideos);
  const duetSwap = Boolean(activeRow.duetSwapVideos);

  /* ---------------- 主视频 ---------------- */
  const mainPosLabel =
    effectiveLayout === 'single'
      ? '单屏全幅'
      : effectiveLayout === 'pip'
      ? pipSwap
        ? '小窗'
        : '全屏底片'
      : effectiveLayout === 'duet'
      ? duetSwap
        ? '右侧'
        : '左侧'
      : effectiveLayout === 'grid'
      ? '多格'
      : longPos === 'bottom'
      ? '下方'
      : '上方';

  const longDur = activeRow.longVideo ? probeMap[activeRow.longVideo]?.durationSec : undefined;
  const longDurText =
    longDur && longDur > 0 ? `${longDur.toFixed(1)}s` : activeRow.longVideo ? '待探测' : '空';
  const longFraming = activeRow.longFraming || defaults.longFraming;
  const longFx = Math.round(longFraming.focusX ?? defaults.longFraming.focusX ?? 50);
  const longFy = Math.round(longFraming.focusY ?? defaults.longFraming.focusY ?? 30);
  const longZoom = Number((longFraming.zoom ?? defaults.longFraming.zoom ?? 1.0).toFixed(2));
  const effLongVol =
    activeRow.longVolume !== null && activeRow.longVolume !== undefined && activeRow.longVolume >= 0
      ? activeRow.longVolume
      : defaults.longVolume ?? 1.0;
  const longVolPct = Math.round(effLongVol * 100);
  const manualLongSpeed = activeRow.longSpeed ?? defaults.longSpeed ?? 1;
  const autoCapThreeMin = Boolean(defaults.longAutoCapThreeMin ?? false);
  const longTrimRawSpan = (() => {
    const full = longDur || 0;
    if (full <= 0) return 0;
    const st = Math.max(0, activeRow.longVideoStart ?? 0);
    const ed =
      activeRow.longVideoEnd != null && activeRow.longVideoEnd > st
        ? Math.min(full, activeRow.longVideoEnd)
        : full;
    return Math.max(0.1, ed - st);
  })();
  const { speed: effectiveLongSpeed, autoCappedThreeMin } = resolveEffectiveLongSpeed({
    baseLongDur: longTrimRawSpan,
    manualSpeed: manualLongSpeed,
    autoCapThreeMin,
    hasCustomDuration: Boolean(activeRow.duration && activeRow.duration > 0),
  });
  const fmtClock = (sec: number) => {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  };
  const longSpeedSummary = autoCappedThreeMin
    ? `${effectiveLongSpeed.toFixed(2)}× (自动≤3分)`
    : autoCapThreeMin
    ? `${effectiveLongSpeed.toFixed(2)}× · ≤3分开`
    : `${Number(manualLongSpeed).toFixed(2).replace(/\.00$/, '.0')}×`;
  const longEnhance: VideoEnhanceOptions =
    activeRow.longEnhance ?? defaults.longEnhance ?? { mode: 'none' };
  const longExtraClips = Array.isArray(activeRow.longExtraClips) ? activeRow.longExtraClips : [];
  const hasLongExtraClips = longExtraClips.length > 0;
  const isLongTrimmed =
    (activeRow.longVideoStart != null && activeRow.longVideoStart > 0) ||
    (activeRow.longVideoEnd != null &&
      activeRow.longVideoEnd > (activeRow.longVideoStart || 0));
  const longSnipStart = activeRow.longVideoStart ?? 0;
  const longSnipEnd =
    activeRow.longVideoEnd != null && activeRow.longVideoEnd > longSnipStart
      ? activeRow.longVideoEnd
      : longDur;
  const longSnipDur = longSnipEnd !== undefined ? longSnipEnd - longSnipStart : undefined;
  const longTrimSummary = (() => {
    const base = isLongTrimmed
      ? `${activeRow.longVideoStart ?? 0}–${
          activeRow.longVideoEnd ?? (longDur ? longDur.toFixed(1) : '结尾')
        }s`
      : longDur && longDur > 0
      ? `${longDur.toFixed(1)}s`
      : '完整原片';
    return `${base}${hasLongExtraClips ? ` · 共${longExtraClips.length + 1}段` : ''}`;
  })();

  const updateLongFraming = (patch: Partial<Framing>) => {
    updateRow(activeRow.id, { longFraming: { ...longFraming, ...patch } });
  };

  /* ---------------- 副视频 1 ---------------- */
  const sub1PosLabel =
    effectiveLayout === 'pip'
      ? pipSwap
        ? '全屏底片'
        : '小窗'
      : effectiveLayout === 'duet'
      ? duetSwap
        ? '左侧'
        : '右侧'
      : effectiveLayout === 'split3'
      ? '下方左'
      : effectiveLayout === 'grid'
      ? '多格'
      : longPos === 'bottom'
      ? '上方'
      : '下方';

  const shortLoopMode = (activeRow.shortLoopMode || defaults.shortLoopMode || 'forward') as
    | 'forward'
    | 'pingpong';
  const loopModeText = shortLoopMode === 'pingpong' ? '往返乒乓' : '常规正向';
  const shortDur = activeRow.shortLoop ? probeMap[activeRow.shortLoop]?.durationSec : undefined;
  const shortFraming = activeRow.shortFraming || defaults.shortFraming;
  const shortFx = Math.round(shortFraming.focusX ?? defaults.shortFraming.focusX ?? 50);
  const shortFy = Math.round(shortFraming.focusY ?? defaults.shortFraming.focusY ?? 50);
  const shortZoom = Number((shortFraming.zoom ?? defaults.shortFraming.zoom ?? 1.0).toFixed(2));
  const effShortVol =
    activeRow.shortVolume !== null && activeRow.shortVolume !== undefined && activeRow.shortVolume >= 0
      ? activeRow.shortVolume
      : defaults.shortVolume ?? 0;
  const shortVolPct = Math.round(effShortVol * 100);
  const effIntroOutroVol =
    activeRow.shortIntroOutroVolume !== null &&
    activeRow.shortIntroOutroVolume !== undefined &&
    activeRow.shortIntroOutroVolume >= 0
      ? activeRow.shortIntroOutroVolume
      : defaults.shortIntroOutroVolume ?? 1.0;
  const introOutroVolPct = Math.round(effIntroOutroVol * 100);
  const shortEnhance: VideoEnhanceOptions =
    activeRow.shortEnhance ?? defaults.shortEnhance ?? { mode: 'none' };
  const extraClips = Array.isArray(activeRow.shortExtraClips) ? activeRow.shortExtraClips : [];
  const hasExtraClips = extraClips.length > 0;
  const isShortTrimmed =
    (activeRow.shortLoopStart != null && activeRow.shortLoopStart > 0) ||
    (activeRow.shortLoopEnd != null &&
      activeRow.shortLoopEnd > (activeRow.shortLoopStart || 0));

  const shortSnipStart = activeRow.shortLoopStart ?? 0;
  const shortSnipEnd =
    activeRow.shortLoopEnd != null && activeRow.shortLoopEnd > shortSnipStart
      ? activeRow.shortLoopEnd
      : shortDur;
  const shortSnipDur = shortSnipEnd !== undefined ? shortSnipEnd - shortSnipStart : undefined;

  const shortTrimSummary = (() => {
    const base = isShortTrimmed
      ? `${activeRow.shortLoopStart ?? 0}–${
          activeRow.shortLoopEnd ?? (shortDur ? shortDur.toFixed(1) : '结尾')
        }s`
      : shortDur && shortDur > 0
      ? `${shortDur.toFixed(1)}s`
      : '全片';
    return `${loopModeText} · ${base}${hasExtraClips ? ` · +${extraClips.length}段` : ''}`;
  })();

  const updateShortFraming = (patch: Partial<Framing>) => {
    updateRow(activeRow.id, { shortFraming: { ...shortFraming, ...patch } });
  };

  /* ---------------- 背景音乐 ---------------- */
  const effBgmVol =
    activeRow.bgmVolume !== null && activeRow.bgmVolume !== undefined && activeRow.bgmVolume >= 0
      ? activeRow.bgmVolume
      : defaults.bgmVolume ?? 0.3;
  const bgmVolPct = Math.round(effBgmVol * 100);

  /* ---------------- 批量同步 ---------------- */
  const mediaPatch = (): Partial<Row> => ({
    longFraming,
    longVolume: activeRow.longVolume,
    longEnhance: activeRow.longEnhance,
    longVideoStart: activeRow.longVideoStart,
    longVideoEnd: activeRow.longVideoEnd,
    shortFraming,
    shortVolume: activeRow.shortVolume,
    shortEnhance: activeRow.shortEnhance,
    shortLoopMode: activeRow.shortLoopMode,
    shortRightFraming: activeRow.shortRightFraming,
    shortRightVolume: activeRow.shortRightVolume,
    shortLoopRightStart: activeRow.shortLoopRightStart,
    shortLoopRightEnd: activeRow.shortLoopRightEnd,
    short3Framing: activeRow.short3Framing,
    short3Volume: activeRow.short3Volume,
    shortLoop3Start: activeRow.shortLoop3Start,
    shortLoop3End: activeRow.shortLoop3End,
    short4Framing: activeRow.short4Framing,
    short4Volume: activeRow.short4Volume,
    shortLoop4Start: activeRow.shortLoop4Start,
    shortLoop4End: activeRow.shortLoop4End,
    short5Framing: activeRow.short5Framing,
    short5Volume: activeRow.short5Volume,
    shortLoop5Start: activeRow.shortLoop5Start,
    shortLoop5End: activeRow.shortLoop5End,
    short6Framing: activeRow.short6Framing,
    short6Volume: activeRow.short6Volume,
    shortLoop6Start: activeRow.shortLoop6Start,
    shortLoop6End: activeRow.shortLoop6End,
    short7Framing: activeRow.short7Framing,
    short7Volume: activeRow.short7Volume,
    shortLoop7Start: activeRow.shortLoop7Start,
    shortLoop7End: activeRow.shortLoop7End,
    short8Framing: activeRow.short8Framing,
    short8Volume: activeRow.short8Volume,
    shortLoop8Start: activeRow.shortLoop8Start,
    shortLoop8End: activeRow.shortLoop8End,
    short9Framing: activeRow.short9Framing,
    short9Volume: activeRow.short9Volume,
    shortLoop9Start: activeRow.shortLoop9Start,
    shortLoop9End: activeRow.shortLoop9End,
    shortIntro: activeRow.shortIntro,
    shortIntroStart: activeRow.shortIntroStart,
    shortIntroEnd: activeRow.shortIntroEnd,
    shortOutro: activeRow.shortOutro,
    shortOutroStart: activeRow.shortOutroStart,
    shortOutroEnd: activeRow.shortOutroEnd,
    shortIntroOutroVolume: activeRow.shortIntroOutroVolume,
    shortTransitionType: activeRow.shortTransitionType,
    shortTransitionDuration: activeRow.shortTransitionDuration,
    shortLoopStart: activeRow.shortLoopStart,
    shortLoopEnd: activeRow.shortLoopEnd,
    bgm: activeRow.bgm,
    bgmVolume: activeRow.bgmVolume,
    ...stageMediaPatchOfRow(activeRow),
  });

  const handleSyncSelected = () => {
    if (selectedRowIds.length === 0) {
      flash('请先勾选行');
      return;
    }
    batchApplyToSelected(mediaPatch());
    flash(`已同步到勾选的 ${selectedRowIds.length} 行`);
  };

  const handleSyncTab = () => {
    if (
      !window.confirm(
        `确认将当前媒体参数（取景、截取、音量、调色、时序分段与配乐）同步到本表全部 ${currentTab.rows.length} 行？`
      )
    ) {
      return;
    }
    applyPatchToTabRows(mediaPatch());
    flash(`已同步到全表 ${currentTab.rows.length} 行`);
  };

  const saveAsDefaults = () => {
    const splitYRatio = activeRow.splitY ?? defaults.splitY ?? 0.5;
    const splitFeatherVal = Math.max(
      0,
      Math.min(240, activeRow.splitFeather ?? defaults.splitFeather ?? 0)
    );
    const activePresetId = activeRow.presetId || defaults.presetId || 'orange-default';
    updateProjectDefaults({
      splitY: splitYRatio,
      splitFeather: splitFeatherVal,
      longPosition: longPos,
      longFraming: {
        focusX: longFraming.focusX ?? 50,
        focusY: longFraming.focusY ?? 30,
        zoom: longFraming.zoom ?? 1.0,
      },
      shortFraming: {
        focusX: shortFraming.focusX ?? 50,
        focusY: shortFraming.focusY ?? 50,
        zoom: shortFraming.zoom ?? 1.0,
      },
      longVolume: activeRow.longVolume ?? 1.0,
      shortVolume: activeRow.shortVolume ?? 1.0,
      bgmVolume: activeRow.bgmVolume ?? 0.3,
      presetId: activePresetId,
    });
    flash('已设为全工程默认');
  };

  const handlePickMain = async () => {
    const files = await api.pickFiles({
      kind: 'video',
      multiple: false,
      title: '选择主视频文件',
    });
    if (files.length > 0) {
      updateRow(activeRow.id, { longVideo: files[0] });
      probePaths([files[0]]);
    }
  };

  const handlePickSub1 = async () => {
    const files = await api.pickFiles({
      kind: 'video',
      multiple: false,
      title: '选择副视频 1 文件',
    });
    if (files.length > 0) {
      updateRow(activeRow.id, { shortLoop: files[0] });
      probePaths([files[0]]);
    }
  };

  const handlePickBgm = async () => {
    try {
      const files = await api.pickFiles({
        kind: 'audio',
        multiple: false,
        title: '选择背景配乐音频',
      });
      if (files.length > 0) {
        updateRow(activeRow.id, { bgm: files[0] });
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleAddLongExtraClips = async () => {
    const picked = await api.pickFiles({ kind: 'video', multiple: true });
    if (!picked || picked.length === 0) return;
    const added = picked.map((p, idx) => ({
      id: `lc-${Date.now()}-${idx}`,
      path: p,
      trimStart: null,
      trimEnd: null,
    }));
    updateRow(activeRow.id, {
      longExtraClips: [...longExtraClips, ...added],
    });
    probePaths(picked);
  };

  const handleAddExtraClips = async () => {
    const picked = await api.pickFiles({ kind: 'video', multiple: true });
    if (!picked || picked.length === 0) return;
    const added = picked.map((p, idx) => ({
      id: `sc-${Date.now()}-${idx}`,
      path: p,
      trimStart: null,
      trimEnd: null,
    }));
    updateRow(activeRow.id, {
      shortExtraClips: [...extraClips, ...added],
    });
    probePaths(picked);
  };

  const handleAutoFaceFrame = async (target: FaceSlotTarget) => {
    const res = await runRowFaceFraming(activeRow.id, [target]);
    if (res) flash(describeFaceRun(res));
  };

  /** 本任务全部副视频（副1~副5 中当前排版可见且有素材的格子） */
  const handleTaskAllSubFaceFrame = async () => {
    const res = await runRowFaceFraming(activeRow.id, 'all-subs');
    if (res) flash(describeFaceRun(res));
  };

  /** 预览里点选的视频 */
  const handleFocusedFaceFrame = async () => {
    if (!focusedFaceSlot) return;
    const res = await runRowFaceFraming(activeRow.id, [focusedFaceSlot]);
    if (res) flash(describeFaceRun(res));
  };

  const handleBatchAutoFaceFrame = async () => {
    const selectedSet = new Set(selectedRowIds);
    const targetRows =
      selectedRowIds.length > 0
        ? currentTab.rows.filter((r) => selectedSet.has(r.id))
        : currentTab.rows;
    const res = await runBatchFaceFraming(targetRows, currentTab.rows);
    if (res) {
      flash(`批量追脸完成：${res.rowsOk}/${res.rowsTotal} 行 · ${res.slotsOk}/${res.slotsTotal} 个副视频`);
    }
  };

  return (
    <IxPanel
      footer={
        <>
          <span className="ix-footer-note">{flashNote || '改动只作用于当前行'}</span>
          <IxButton variant="primary" onClick={handleSyncSelected}>
            {`同步到勾选 (${selectedRowIds.length})`}
          </IxButton>
          <IxButton onClick={handleSyncTab}>同步到全表</IxButton>
          <IxMenu
            up={true}
            items={[
              {
                key: 'save-defaults',
                label: '设为全工程默认规格',
                onClick: saveAsDefaults,
              },
            ]}
          />
        </>
      }
    >
      {/* 1. 主视频卡 */}
      <IxCard
        icon={<Film size={14} />}
        title="主视频"
        tag={<IxTag tone="ac">{mainPosLabel}</IxTag>}
        subtitle={`${basename(activeRow.longVideo) || '未选择'} · ${longDurText}`}
        actions={
          <>
            <IxButton
              title="换一个主视频"
              onClick={() =>
                void quickShuffleSubVideos({ rowId: activeRow.id, slotKey: 'longVideo' })
              }
            >
              换
            </IxButton>
            <IxButton
              disabled={!activeRow.longVideo}
              title="排除当前主视频并换下一个"
              onClick={async () => {
                const res = await excludeSubVideo({
                  rowId: activeRow.id,
                  slotKey: 'longVideo',
                });
                if (res.ok) {
                  flash(`已排除 ${res.fileName || '主视频'}`);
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
                  onClick: () => void handlePickMain(),
                },
                {
                  key: 'open-folder',
                  label: '打开所在文件夹',
                  disabled: !activeRow.longVideo,
                  onClick: () => {
                    const dir = dirname(activeRow.longVideo);
                    if (dir) void api.openFolderInExplorer(dir);
                  },
                },
                {
                  key: 'select-same-main',
                  label: (() => {
                    const cnt = activeRow.longVideo
                      ? findRowIdsByMainVideo(currentTab.rows, activeRow.longVideo).length
                      : 0;
                    return cnt > 0 ? `勾选本表同主视频 (${cnt}条)` : '勾选本表同主视频';
                  })(),
                  disabled: !activeRow.longVideo,
                  onClick: () => {
                    if (!activeRow.longVideo) return;
                    const cnt = useStore.getState().selectRowsByMainVideo(activeRow.longVideo, 'replace');
                    flash(cnt > 0 ? `已勾选本表同主视频 ${cnt} 条任务` : '未找到同主视频任务');
                  },
                },
                {
                  key: 'reset',
                  separatorBefore: true,
                  label: '重置主视频参数',
                  onClick: () => {
                    updateRow(activeRow.id, {
                      longFraming: { focusX: 50, focusY: 50, zoom: 1.0 },
                      longVolume: 1.0,
                      longSpeed: null,
                      longEnhance: { mode: 'none' },
                      longVideoStart: null,
                      longVideoEnd: null,
                      longPlayDuration: null,
                      longExtraClips: [],
                      longMultiMode: null,
                      longTransitionType: null,
                      longTransitionDuration: null,
                    });
                    flash('已重置主视频参数');
                  },
                },
              ]}
            />
          </>
        }
      >
        <IxDisclosure
          id="main-framing"
          title="取景"
          summary={`X ${longFx} · Y ${longFy} · ${longZoom.toFixed(2)}×`}
        >
          <IxSlider
            label="水平 X"
            value={longFx}
            min={0}
            max={100}
            step={1}
            unit="%"
            defaultValue={50}
            onChange={(v) => updateLongFraming({ focusX: v })}
          />
          <IxSlider
            label="垂直 Y"
            value={longFy}
            min={0}
            max={100}
            step={1}
            unit="%"
            defaultValue={30}
            onChange={(v) => updateLongFraming({ focusY: v })}
          />
          <IxSlider
            label="缩放"
            value={longZoom}
            min={1}
            max={3}
            step={0.05}
            unit="×"
            defaultValue={1}
            onChange={(v) => updateLongFraming({ zoom: v })}
          />
          <IxRow
            label="追脸维度"
            title="控制 AI 追脸允许修改的项（与批量追脸共享设置；不勾选「缩放」则保持原尺寸）"
          >
            <IxButton
              variant={faceAxes.adjustX ? 'active' : undefined}
              style={{ flex: 1, padding: '0 4px' }}
              onClick={() => toggleFaceAxis('adjustX')}
            >
              {faceAxes.adjustX ? '✓ X' : 'X'}
            </IxButton>
            <IxButton
              variant={faceAxes.adjustY ? 'active' : undefined}
              style={{ flex: 1, padding: '0 4px' }}
              onClick={() => toggleFaceAxis('adjustY')}
            >
              {faceAxes.adjustY ? '✓ Y' : 'Y'}
            </IxButton>
            <IxButton
              variant={faceAxes.adjustZoom ? 'active' : undefined}
              style={{ flex: 1, padding: '0 4px' }}
              onClick={() => toggleFaceAxis('adjustZoom')}
            >
              {faceAxes.adjustZoom ? '✓ 缩放' : '缩放'}
            </IxButton>
          </IxRow>
          <IxRow label="快速">
            <IxButton
              onClick={() => updateLongFraming({ focusX: 50, focusY: 50, zoom: 1.0 })}
              title="高度占满视窗高度，两侧自然居中裁切"
            >
              居中占满
            </IxButton>
            <IxButton
              disabled={!activeRow.longVideo || Boolean(faceBusy)}
              onClick={() => void handleAutoFaceFrame('long')}
              title={`只对主视频执行 AI 追脸（当前维度：${faceAxesLabel}）`}
            >
              <ScanFace size={11} />
              <span>{`AI 追脸 (${faceAxesLabel})`}</span>
            </IxButton>
          </IxRow>
        </IxDisclosure>

        <IxDisclosure id="main-trim" title="截取与拼接" summary={longTrimSummary}>
          <IxTrimControl
            label={hasLongExtraClips ? '片段 1 截取' : '主视频片段截取'}
            src={activeRow.longVideo || undefined}
            sourceDuration={longDur}
            trimStart={activeRow.longVideoStart}
            trimEnd={activeRow.longVideoEnd}
            onChange={(start, end) =>
              updateRow(activeRow.id, { longVideoStart: start, longVideoEnd: end })
            }
          />

          {hasLongExtraClips && (
            <IxClipPlayDuration
              clipIndex={1}
              isLast={false}
              multiMode={(activeRow.longMultiMode || 'all-loop') as ShortMultiMode}
              snippetDuration={Number((longSnipDur ?? 5).toFixed(1))}
              playDuration={activeRow.longPlayDuration}
              onChange={(val) => updateRow(activeRow.id, { longPlayDuration: val })}
            />
          )}

          <IxSubLabel
            right={
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                {hasLongExtraClips && (
                  <IxButton
                    variant="danger"
                    onClick={() =>
                      updateRow(activeRow.id, {
                        longExtraClips: [],
                        longPlayDuration: null,
                      })
                    }
                  >
                    清空延续
                  </IxButton>
                )}
                <IxButton onClick={() => void handleAddLongExtraClips()}>
                  ＋ 添加延续片段
                </IxButton>
              </div>
            }
          >
            {hasLongExtraClips
              ? `主视频多片段拼接 (共 ${longExtraClips.length + 1} 段)`
              : '多片段拼接'}
          </IxSubLabel>

          {hasLongExtraClips && (
            <>
              <IxRow label="超长循环">
                <IxSegmented<ShortMultiMode>
                  value={(activeRow.longMultiMode || 'all-loop') as ShortMultiMode}
                  options={[
                    { value: 'all-loop', label: '整组大循环' },
                    { value: 'last-loop', label: '顺序末段到底' },
                  ]}
                  onChange={(v) => updateRow(activeRow.id, { longMultiMode: v })}
                />
              </IxRow>

              <IxRow label="交界过渡">
                <IxSegmented<'none' | 'fade'>
                  value={(activeRow.longTransitionType || 'none') === 'fade' ? 'fade' : 'none'}
                  options={[
                    { value: 'none', label: '直接硬切' },
                    { value: 'fade', label: '柔和叠化' },
                  ]}
                  onChange={(v) => updateRow(activeRow.id, { longTransitionType: v })}
                />
              </IxRow>

              {(activeRow.longTransitionType || 'none') === 'fade' && (
                <IxSlider
                  label="过渡时长"
                  value={Number((activeRow.longTransitionDuration ?? 0.3).toFixed(2))}
                  min={0.05}
                  max={0.8}
                  step={0.05}
                  unit="s"
                  defaultValue={0.3}
                  onChange={(v) => updateRow(activeRow.id, { longTransitionDuration: v })}
                />
              )}

              {longExtraClips.map((clip, idx) => {
                const isLastClip = idx === longExtraClips.length - 1;
                const clipDur = clip.path ? probeMap[clip.path]?.durationSec : undefined;
                const mode = (activeRow.longMultiMode || 'all-loop') as ShortMultiMode;
                const clipSnip = clip.trimEnd
                  ? Number((clip.trimEnd - (clip.trimStart || 0)).toFixed(1))
                  : Number((clipDur || 5).toFixed(1));

                const updateThisClip = (patch: Partial<typeof clip>) => {
                  const next = longExtraClips.map((item, i) =>
                    i === idx ? { ...item, ...patch } : item
                  );
                  updateRow(activeRow.id, { longExtraClips: next });
                };

                const moveClip = (dir: -1 | 1) => {
                  const targetIdx = idx + dir;
                  if (targetIdx < 0 || targetIdx >= longExtraClips.length) return;
                  const next = [...longExtraClips];
                  const [moved] = next.splice(idx, 1);
                  next.splice(targetIdx, 0, moved);
                  updateRow(activeRow.id, { longExtraClips: next });
                };

                const removeClip = () => {
                  const next = longExtraClips.filter((_, i) => i !== idx);
                  updateRow(activeRow.id, { longExtraClips: next });
                };

                return (
                  <div
                    key={clip.id || idx}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const dropped = api.pathsFromDroppedFiles(e.dataTransfer.files);
                      if (dropped.length > 0) {
                        updateThisClip({ path: dropped[0] });
                        probePaths([dropped[0]]);
                      }
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      paddingTop: 6,
                      borderTop: '1px solid var(--ix-line)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 4,
                      }}
                    >
                      <IxButton
                        onClick={async () => {
                          const picked = await api.pickFiles({
                            kind: 'video',
                            multiple: false,
                          });
                          if (picked && picked[0]) {
                            updateThisClip({ path: picked[0] });
                            probePaths([picked[0]]);
                          }
                        }}
                        title={clip.path || '选择主视频延续文件'}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          justifyContent: 'flex-start',
                          overflow: 'hidden',
                        }}
                      >
                        <FolderOpen size={11} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {`片段 ${idx + 2}: ${
                            clip.path ? basename(clip.path) : '点击选择视频…'
                          }`}
                        </span>
                      </IxButton>
                      <IxButton
                        variant="icon"
                        disabled={idx === 0}
                        onClick={() => moveClip(-1)}
                        title="上移"
                      >
                        <ArrowUp size={12} />
                      </IxButton>
                      <IxButton
                        variant="icon"
                        disabled={isLastClip}
                        onClick={() => moveClip(1)}
                        title="下移"
                      >
                        <ArrowDown size={12} />
                      </IxButton>
                      <IxButton
                        variant="icon"
                        onClick={removeClip}
                        title="移除此片段"
                      >
                        <X size={12} />
                      </IxButton>
                    </div>

                    <IxTrimControl
                      label={`片段 ${idx + 2} 截取`}
                      src={clip.path || undefined}
                      sourceDuration={clipDur && clipDur > 0 ? clipDur : undefined}
                      trimStart={clip.trimStart}
                      trimEnd={clip.trimEnd}
                      onChange={(start, end) =>
                        updateThisClip({ trimStart: start, trimEnd: end })
                      }
                    />

                    <IxClipPlayDuration
                      clipIndex={idx + 2}
                      isLast={isLastClip}
                      multiMode={mode}
                      snippetDuration={clipSnip}
                      playDuration={clip.playDuration}
                      onChange={(val) => updateThisClip({ playDuration: val })}
                    />
                  </div>
                );
              })}
            </>
          )}
        </IxDisclosure>

        <IxDisclosure
          id="main-speed"
          title="主视频倍速"
          summary={longSpeedSummary}
          defaultOpen
        >
          <IxRow label="快捷倍速" title="仅调整主视频画面与原声倍速（自动保音调不变声），反应副视频始终保持 1.0× 原速">
            {[1, 1.1, 1.2, 1.5, 2].map((spd) => {
              const active = Math.abs(manualLongSpeed - spd) < 0.005;
              return (
                <IxButton
                  key={spd}
                  variant={active ? 'active' : undefined}
                  style={{ flex: 1, padding: '0 3px', fontSize: 10.5 }}
                  onClick={() => updateRow(activeRow.id, { longSpeed: spd === 1 ? null : spd })}
                >
                  {spd}×
                </IxButton>
              );
            })}
          </IxRow>
          <IxSlider
            label="精细倍速"
            value={Number(Math.min(4, manualLongSpeed).toFixed(2))}
            min={0.5}
            max={4.0}
            step={0.05}
            unit="×"
            defaultValue={1.0}
            onChange={(v) => updateRow(activeRow.id, { longSpeed: Math.abs(v - 1) < 0.005 ? null : v })}
          />
          <IxRow label="自定义倍速" title="支持任意正数倍速（不限 2×），如 2.5、3.0">
            <input
              type="number"
              min={0.25}
              max={16}
              step={0.05}
              value={Number(manualLongSpeed.toFixed(2))}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n >= 0.25 && n <= 100) {
                  updateRow(activeRow.id, { longSpeed: Math.abs(n - 1) < 0.005 ? null : Number(n.toFixed(2)) });
                }
              }}
              style={{
                width: 64,
                height: 24,
                padding: '0 6px',
                borderRadius: 4,
                border: '1px solid var(--border-subtle)',
                background: 'rgba(15, 23, 42, 0.55)',
                color: 'var(--text-primary)',
                fontSize: 11,
                fontWeight: 600,
              }}
            />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>×（不限上限）</span>
            <IxButton
              style={{ marginLeft: 'auto' }}
              onClick={() => {
                applyPatchToTabRows({
                  longSpeed: Math.abs(manualLongSpeed - 1) < 0.005 ? null : manualLongSpeed,
                });
                flash(`已将本表所有任务的主视频倍速设为 ${manualLongSpeed.toFixed(2)}×`);
              }}
            >
              应用到本表全部
            </IxButton>
          </IxRow>
          {longTrimRawSpan > 0 && (
            <IxNote>
              {autoCappedThreeMin
                ? `导出已开「≤3分钟」：自动提速至 ${effectiveLongSpeed.toFixed(2)}×（${fmtClock(longTrimRawSpan)} → ${fmtClock(longTrimRawSpan / effectiveLongSpeed)}，副视频保持 1.0×）`
                : Math.abs(effectiveLongSpeed - 1) >= 0.005
                ? `主视频 ${effectiveLongSpeed.toFixed(2)}×（${fmtClock(longTrimRawSpan)} → ${fmtClock(longTrimRawSpan / effectiveLongSpeed)}，反应视频保持 1.0×）`
                : '仅对主视频生效，反应副视频始终保持 1.0× 原速'}
            </IxNote>
          )}
        </IxDisclosure>

        <IxDisclosure id="main-vol" title="音量" summary={`${longVolPct}%`}>
          <IxSlider
            label="音量"
            value={longVolPct}
            min={0}
            max={200}
            step={5}
            unit="%"
            defaultValue={100}
            onChange={(v) => updateRow(activeRow.id, { longVolume: v / 100 })}
          />
        </IxDisclosure>

        <IxDisclosure
          id="main-enhance"
          title="调色"
          summary={enhanceModeLabel(longEnhance.mode)}
        >
          <EnhanceControls
            variant="main"
            value={longEnhance}
            onChange={(next) => updateRow(activeRow.id, { longEnhance: next })}
          />
        </IxDisclosure>

        {(() => {
          const curSub: DynamicSubtitleConfig = {
            enabled: false,
            style: 'yellow',
            posYPercent: 36,
            fontSize: 48,
            maxWordsPerLine: 4,
            ...(defaults.dynamicSubtitles || {}),
            ...(activeRow.dynamicSubtitles || {}),
          };
          const styleLabel =
            curSub.style === 'pill'
              ? '绿胶囊'
              : curSub.style === 'serif'
              ? '暖金衬线'
              : '白字黄高亮';
          const patchSub = (partial: Partial<DynamicSubtitleConfig>) => {
            updateRow(activeRow.id, {
              dynamicSubtitles: { ...curSub, ...partial },
            });
          };
          const handleTranscribeNow = async () => {
            if (!activeRow.longVideo) return;
            setSubBusy(true);
            setSubStatusText('正在识别主视频语音（首次识别后永久缓存）...');
            try {
              const res = await api.transcribeVideoSubtitles(activeRow.longVideo);
              if (!curSub.enabled) {
                patchSub({ enabled: true });
              }
              window.dispatchEvent(
                new CustomEvent(SUBTITLES_UPDATED_EVENT, {
                  detail: { path: activeRow.longVideo },
                })
              );
              setSubStatusText(
                `已就绪：${res.words.length} 词（来源：${res.provider || 'cache'}）`
              );
              flash(`字幕已就绪（${res.words.length} 词），播放即可实时预览`);
            } catch (err) {
              setSubStatusText(`识别失败：${(err as Error).message}`);
            } finally {
              setSubBusy(false);
            }
          };

          return (
            <IxDisclosure
              id="main-subtitles"
              title="动态字幕"
              summary={curSub.enabled ? `已开 · ${styleLabel}` : '关闭'}
            >
              <IxRow label="开关">
                <IxButton
                  variant={curSub.enabled ? 'active' : undefined}
                  style={{ flex: 1 }}
                  onClick={() => patchSub({ enabled: !curSub.enabled })}
                >
                  {curSub.enabled ? '✓ 已开启逐词高亮字幕' : '开启逐词高亮英文字幕'}
                </IxButton>
              </IxRow>
              <IxRow label="样式">
                {(
                  [
                    ['yellow', '白字黄高亮'],
                    ['pill', '绿胶囊'],
                    ['serif', '暖金衬线'],
                  ] as Array<[DynamicSubtitleStyle, string]>
                ).map(([st, label]) => (
                  <IxButton
                    key={st}
                    variant={curSub.style === st ? 'active' : undefined}
                    style={{ flex: 1, padding: '0 4px', fontSize: 10.5 }}
                    onClick={() => patchSub({ style: st, enabled: true })}
                  >
                    {label}
                  </IxButton>
                ))}
              </IxRow>
              <IxSlider
                label="垂直位置"
                value={curSub.posYPercent ?? 36}
                min={10}
                max={90}
                step={1}
                unit="%"
                defaultValue={36}
                onChange={(v) => patchSub({ posYPercent: v })}
              />
              <IxSlider
                label="字号"
                value={curSub.fontSize ?? 48}
                min={28}
                max={76}
                step={2}
                unit="px"
                defaultValue={48}
                onChange={(v) => patchSub({ fontSize: v })}
              />
              <IxRow label="识别">
                <IxButton
                  variant="primary"
                  disabled={!activeRow.longVideo || subBusy}
                  style={{ flex: 1 }}
                  onClick={() => void handleTranscribeNow()}
                  title="调用 Gladia API 或外部 Whisper 识别当前主视频语音并永久缓存"
                >
                  {subBusy ? '识别中...' : '一键识别并预览'}
                </IxButton>
                <IxButton
                  onClick={() => {
                    applyPatchToTabRows({ dynamicSubtitles: { ...curSub } });
                    flash(
                      curSub.enabled
                        ? `已为本表全部任务开启动态字幕（${styleLabel}）`
                        : '已关闭本表全部任务的动态字幕'
                    );
                  }}
                >
                  应用全表
                </IxButton>
                <IxButton
                  onClick={() => openDialog('settings')}
                  title="打开设置中心配置 Gladia API Key 或外部 Whisper 路径"
                >
                  配置Key
                </IxButton>
              </IxRow>
              {subStatusText && <IxNote>{subStatusText}</IxNote>}
            </IxDisclosure>
          );
        })()}
      </IxCard>

      {/* 2. 副视频 1 卡 */}
      {effectiveLayout === 'single' ? (
        <div style={{ padding: '10px 12px' }}>
          <IxNote>单屏排版没有副视频</IxNote>
        </div>
      ) : (
        <IxCard
          icon={<Film size={14} />}
          title="副视频 1"
          tag={<IxTag>{sub1PosLabel}</IxTag>}
          subtitle={`${basename(activeRow.shortLoop) || '未选择'} · ${loopModeText}`}
          actions={
            <>
              <IxButton
                title="换一个副视频 1"
                onClick={() =>
                  void quickShuffleSubVideos({ rowId: activeRow.id, slotKey: 'shortLoop' })
                }
              >
                换
              </IxButton>
              <IxButton
                disabled={!activeRow.shortLoop}
                title="排除当前副视频 1 并换下一个"
                onClick={async () => {
                  const res = await excludeSubVideo({
                    rowId: activeRow.id,
                    slotKey: 'shortLoop',
                  });
                  if (res.ok) {
                    flash(`已排除 ${res.fileName || '副视频 1'}`);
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
                    onClick: () => void handlePickSub1(),
                  },
                  {
                    key: 'open-folder',
                    label: '打开所在文件夹',
                    disabled: !activeRow.shortLoop,
                    onClick: () => {
                      const dir = dirname(activeRow.shortLoop);
                      if (dir) void api.openFolderInExplorer(dir);
                    },
                  },
                  {
                    key: 'reset',
                    separatorBefore: true,
                    label: '重置副1参数',
                    onClick: () => {
                      updateRow(activeRow.id, {
                        shortFraming: { focusX: 50, focusY: 50, zoom: 1.0 },
                        shortVolume: defaults.shortVolume ?? 0,
                        shortEnhance: { mode: 'none' },
                        shortLoopStart: null,
                        shortLoopEnd: null,
                        shortLoopMode: 'forward',
                      });
                      flash('已重置副视频 1 参数');
                    },
                  },
                ]}
              />
            </>
          }
        >
          <IxDisclosure
            id="sub1-stage"
            title="时序"
            summary={getStageSummary(activeRow, effectiveLayout, defaults)}
          >
            <StageSegmentsBlock activeRow={activeRow} effectiveLayout={effectiveLayout} />
          </IxDisclosure>

          <IxDisclosure
            id="sub1-framing"
            title="取景"
            summary={`X ${shortFx} · Y ${shortFy} · ${shortZoom.toFixed(2)}×`}
          >
            <IxSlider
              label="水平 X"
              value={shortFx}
              min={0}
              max={100}
              step={1}
              unit="%"
              defaultValue={50}
              onChange={(v) => updateShortFraming({ focusX: v })}
            />
            <IxSlider
              label="垂直 Y"
              value={shortFy}
              min={0}
              max={100}
              step={1}
              unit="%"
              defaultValue={50}
              onChange={(v) => updateShortFraming({ focusY: v })}
            />
            <IxSlider
              label="缩放"
              value={shortZoom}
              min={1}
              max={3}
              step={0.05}
              unit="×"
              defaultValue={1}
              onChange={(v) => updateShortFraming({ zoom: v })}
            />
            <IxRow label="构图风格" title={FACE_FRAMING_PRESETS[facePreset].desc}>
              <IxSegmented<FaceFramingPreset>
                value={facePreset}
                options={[
                  { value: 'closeup', label: '大头特写' },
                  { value: 'extreme', label: '超近特写' },
                  { value: 'medium', label: '标准头肩' },
                ]}
                onChange={handleChangeFacePreset}
              />
            </IxRow>
            <IxRow
              label="追脸维度"
              title="控制 AI 追脸允许修改的项（与批量追脸共享设置；不勾选「缩放」则保持原尺寸）"
            >
              <IxButton
                variant={faceAxes.adjustX ? 'active' : undefined}
                style={{ flex: 1, padding: '0 4px' }}
                onClick={() => toggleFaceAxis('adjustX')}
              >
                {faceAxes.adjustX ? '✓ X' : 'X'}
              </IxButton>
              <IxButton
                variant={faceAxes.adjustY ? 'active' : undefined}
                style={{ flex: 1, padding: '0 4px' }}
                onClick={() => toggleFaceAxis('adjustY')}
              >
                {faceAxes.adjustY ? '✓ Y' : 'Y'}
              </IxButton>
              <IxButton
                variant={faceAxes.adjustZoom ? 'active' : undefined}
                style={{ flex: 1, padding: '0 4px' }}
                onClick={() => toggleFaceAxis('adjustZoom')}
              >
                {faceAxes.adjustZoom ? '✓ 缩放' : '缩放'}
              </IxButton>
            </IxRow>
            <IxRow label="快速">
              <IxButton
                onClick={() => updateShortFraming({ focusX: 50, focusY: 50, zoom: 1.0 })}
                title="将人物居中对准窗口正中央"
              >
                人物居中
              </IxButton>
              <IxButton
                disabled={!activeRow.shortLoop || Boolean(faceBusy)}
                onClick={() => void handleAutoFaceFrame('short')}
                title={`只对副视频 1：按「${FACE_FRAMING_PRESETS[facePreset].label}」自动识别人脸并缩放居正`}
              >
                <ScanFace size={11} />
                <span>追脸副1</span>
              </IxButton>
            </IxRow>
            <IxRow label="AI 追脸" title="构图风格对以下所有追脸操作生效">
              <IxButton
                variant="primary"
                disabled={Boolean(faceBusy) || taskSubTargets.length === 0}
                onClick={() => void handleTaskAllSubFaceFrame()}
                title={
                  taskSubTargets.length > 0
                    ? `当前任务的全部副视频：${taskSubTargets.map(faceSlotLabel).join('、')}`
                    : '当前任务没有已选素材的副视频'
                }
              >
                <ScanFace size={11} />
                <span>{`本任务全部副视频${taskSubTargets.length > 1 ? ` (${taskSubTargets.length})` : ''}`}</span>
              </IxButton>
              <IxButton
                disabled={Boolean(faceBusy) || currentTab.rows.length === 0}
                onClick={() => void handleBatchAutoFaceFrame()}
                title={
                  selectedRowIds.length > 0
                    ? `为已勾选的 ${selectedRowIds.length} 个任务的全部副视频追脸（同素材秒缓存）`
                    : '为当前表格全部任务的全部副视频追脸（同素材秒缓存）'
                }
              >
                <span>{selectedRowIds.length > 0 ? `勾选 ${selectedRowIds.length} 行` : '全表批量'}</span>
              </IxButton>
            </IxRow>
            {focusedFaceSlot && (
              <IxRow label="选中视频">
                <IxButton
                  disabled={Boolean(faceBusy)}
                  onClick={() => void handleFocusedFaceFrame()}
                  title="对预览画面中刚点选 / 拖动过取景的那个视频追脸"
                >
                  <ScanFace size={11} />
                  <span>{`追脸预览选中的「${faceSlotLabel(focusedFaceSlot)}」`}</span>
                </IxButton>
              </IxRow>
            )}
            {faceBusy && <IxNote>{faceBusy}</IxNote>}
          </IxDisclosure>

          <IxDisclosure id="sub1-trim" title="截取与循环" summary={shortTrimSummary}>
            <IxRow
              label="循环模式"
              title="往返乒乓模式：播放到出点后平滑倒放回入点，消除循环跳帧"
            >
              <IxSegmented<'forward' | 'pingpong'>
                value={shortLoopMode}
                options={[
                  { value: 'forward', label: '常规正向' },
                  { value: 'pingpong', label: '往返乒乓' },
                ]}
                onChange={(v) => updateRow(activeRow.id, { shortLoopMode: v })}
              />
            </IxRow>

            {shortLoopMode === 'pingpong' &&
              shortSnipDur !== undefined &&
              shortSnipDur > PINGPONG_MAX_SNIPPET_SEC && (
                <IxNote tone="warn">
                  {`当前片段 ${shortSnipDur.toFixed(1)}s 超过 ${PINGPONG_MAX_SNIPPET_SEC}s，将自动按正向循环`}
                </IxNote>
              )}

            <IxTrimControl
              label={hasExtraClips ? '片段 1 截取' : '正文循环片段截取'}
              src={activeRow.shortLoop || undefined}
              sourceDuration={shortDur}
              trimStart={activeRow.shortLoopStart}
              trimEnd={activeRow.shortLoopEnd}
              onChange={(start, end) =>
                updateRow(activeRow.id, { shortLoopStart: start, shortLoopEnd: end })
              }
            />

            {hasExtraClips && (
              <IxClipPlayDuration
                clipIndex={1}
                isLast={false}
                multiMode={(activeRow.shortMultiMode || 'last-loop') as ShortMultiMode}
                snippetDuration={Number((shortSnipDur ?? 5).toFixed(1))}
                playDuration={activeRow.shortLoopPlayDuration}
                onChange={(val) =>
                  updateRow(activeRow.id, { shortLoopPlayDuration: val })
                }
              />
            )}

            <IxSubLabel
              right={
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {hasExtraClips && (
                    <IxButton
                      variant="danger"
                      onClick={() =>
                        updateRow(activeRow.id, {
                          shortExtraClips: [],
                          shortLoopPlayDuration: null,
                        })
                      }
                    >
                      清空延续
                    </IxButton>
                  )}
                  <IxButton onClick={() => void handleAddExtraClips()}>
                    ＋ 添加延续片段
                  </IxButton>
                </div>
              }
            >
              {hasExtraClips ? `多片段拼接 (共 ${extraClips.length + 1} 段)` : '多片段拼接'}
            </IxSubLabel>

            {hasExtraClips && (
              <>
                <IxRow label="接力模式">
                  <IxSegmented<ShortMultiMode>
                    value={(activeRow.shortMultiMode || 'last-loop') as ShortMultiMode}
                    options={[
                      { value: 'all-loop', label: '整组大循环' },
                      { value: 'last-loop', label: '顺序末段到底' },
                    ]}
                    onChange={(v) => updateRow(activeRow.id, { shortMultiMode: v })}
                  />
                </IxRow>

                <IxRow label="交界过渡">
                  <IxSegmented<'fade' | 'none'>
                    value={
                      (activeRow.shortTransitionType || 'fade') === 'none' ? 'none' : 'fade'
                    }
                    options={[
                      { value: 'fade', label: '柔和叠化' },
                      { value: 'none', label: '直接硬切' },
                    ]}
                    onChange={(v) => updateRow(activeRow.id, { shortTransitionType: v })}
                  />
                </IxRow>

                {(activeRow.shortTransitionType || 'fade') !== 'none' && (
                  <IxSlider
                    label="过渡时长"
                    value={Number(
                      (
                        activeRow.shortTransitionDuration ??
                        defaults.shortTransitionDuration ??
                        0.35
                      ).toFixed(2)
                    )}
                    min={0.05}
                    max={1.5}
                    step={0.05}
                    unit="s"
                    defaultValue={0.35}
                    onChange={(v) =>
                      updateRow(activeRow.id, { shortTransitionDuration: v })
                    }
                  />
                )}

                {extraClips.map((clip, idx) => {
                  const isLastClip = idx === extraClips.length - 1;
                  const clipDur = clip.path ? probeMap[clip.path]?.durationSec : undefined;
                  const mode = (activeRow.shortMultiMode || 'last-loop') as ShortMultiMode;
                  const clipSnip = clip.trimEnd
                    ? Number((clip.trimEnd - (clip.trimStart || 0)).toFixed(1))
                    : Number((clipDur || 5).toFixed(1));

                  const updateThisClip = (patch: Partial<typeof clip>) => {
                    const next = extraClips.map((item, i) =>
                      i === idx ? { ...item, ...patch } : item
                    );
                    updateRow(activeRow.id, { shortExtraClips: next });
                  };

                  const moveClip = (dir: -1 | 1) => {
                    const targetIdx = idx + dir;
                    if (targetIdx < 0 || targetIdx >= extraClips.length) return;
                    const next = [...extraClips];
                    const [moved] = next.splice(idx, 1);
                    next.splice(targetIdx, 0, moved);
                    updateRow(activeRow.id, { shortExtraClips: next });
                  };

                  const removeClip = () => {
                    const next = extraClips.filter((_, i) => i !== idx);
                    updateRow(activeRow.id, { shortExtraClips: next });
                  };

                  return (
                    <div
                      key={clip.id || idx}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const dropped = api.pathsFromDroppedFiles(e.dataTransfer.files);
                        if (dropped.length > 0) {
                          updateThisClip({ path: dropped[0] });
                          probePaths([dropped[0]]);
                        }
                      }}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        paddingTop: 6,
                        borderTop: '1px solid var(--ix-line)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 4,
                        }}
                      >
                        <IxButton
                          onClick={async () => {
                            const picked = await api.pickFiles({
                              kind: 'video',
                              multiple: false,
                            });
                            if (picked && picked[0]) {
                              updateThisClip({ path: picked[0] });
                              probePaths([picked[0]]);
                            }
                          }}
                          title={clip.path || '选择延续视频文件'}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            justifyContent: 'flex-start',
                            overflow: 'hidden',
                          }}
                        >
                          <FolderOpen size={11} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {`片段 ${idx + 2}: ${
                              clip.path ? basename(clip.path) : '点击选择视频…'
                            }`}
                          </span>
                        </IxButton>
                        <IxButton
                          variant="icon"
                          disabled={idx === 0}
                          onClick={() => moveClip(-1)}
                          title="上移"
                        >
                          <ArrowUp size={12} />
                        </IxButton>
                        <IxButton
                          variant="icon"
                          disabled={isLastClip}
                          onClick={() => moveClip(1)}
                          title="下移"
                        >
                          <ArrowDown size={12} />
                        </IxButton>
                        <IxButton
                          variant="icon"
                          onClick={removeClip}
                          title="移除此片段"
                        >
                          <X size={12} />
                        </IxButton>
                      </div>

                      <IxTrimControl
                        label={`片段 ${idx + 2} 截取`}
                        src={clip.path || undefined}
                        sourceDuration={clipDur && clipDur > 0 ? clipDur : undefined}
                        trimStart={clip.trimStart}
                        trimEnd={clip.trimEnd}
                        onChange={(start, end) =>
                          updateThisClip({ trimStart: start, trimEnd: end })
                        }
                      />

                      <IxClipPlayDuration
                        clipIndex={idx + 2}
                        isLast={isLastClip}
                        multiMode={mode}
                        snippetDuration={clipSnip}
                        playDuration={clip.playDuration}
                        onChange={(val) => updateThisClip({ playDuration: val })}
                      />
                    </div>
                  );
                })}
              </>
            )}
          </IxDisclosure>

          <IxDisclosure
            id="sub1-vol"
            title="音量"
            summary={`正文 ${shortVolPct}% · 开场 ${introOutroVolPct}%`}
          >
            <IxSlider
              label="正文音量"
              value={shortVolPct}
              min={0}
              max={200}
              step={5}
              unit="%"
              defaultValue={Math.round((defaults.shortVolume ?? 0) * 100)}
              onChange={(v) => updateRow(activeRow.id, { shortVolume: v / 100 })}
            />
            <IxSlider
              label="开场/收尾"
              value={introOutroVolPct}
              min={0}
              max={200}
              step={5}
              unit="%"
              defaultValue={100}
              onChange={(v) =>
                updateRow(activeRow.id, { shortIntroOutroVolume: v / 100 })
              }
            />
          </IxDisclosure>

          <IxDisclosure
            id="sub1-enhance"
            title="调色"
            summary={enhanceModeLabel(shortEnhance.mode)}
          >
            <EnhanceControls
              variant="sub"
              value={shortEnhance}
              onChange={(next) => updateRow(activeRow.id, { shortEnhance: next })}
            />
          </IxDisclosure>
        </IxCard>
      )}

      {/* 3. 副视频 2~5 卡 */}
      <ExtraSubCards
        activeRow={activeRow}
        effectiveLayout={effectiveLayout}
        effectiveGridTree={effectiveGridTree}
        onFlash={flash}
      />

      {/* 4. 背景音乐卡 */}
      <IxCard
        icon={<Music size={14} />}
        title="背景音乐"
        subtitle={basename(activeRow.bgm) || '未选择'}
        actions={
          <>
            <IxButton onClick={() => void handlePickBgm()}>选择…</IxButton>
            <IxMenu
              items={[
                {
                  key: 'open-folder',
                  label: '打开所在文件夹',
                  disabled: !activeRow.bgm,
                  onClick: () => {
                    const dir = dirname(activeRow.bgm);
                    if (dir) void api.openFolderInExplorer(dir);
                  },
                },
                {
                  key: 'remove',
                  label: '移除配乐',
                  danger: true,
                  disabled: !activeRow.bgm,
                  onClick: () => {
                    updateRow(activeRow.id, { bgm: '' });
                    flash('已移除背景音乐');
                  },
                },
              ]}
            />
          </>
        }
      >
        <div className="ix-card-b">
          <IxSlider
            label="音量"
            value={bgmVolPct}
            min={0}
            max={100}
            step={5}
            unit="%"
            defaultValue={30}
            onChange={(v) => updateRow(activeRow.id, { bgmVolume: v / 100 })}
          />
        </div>
      </IxCard>
    </IxPanel>
  );
};
