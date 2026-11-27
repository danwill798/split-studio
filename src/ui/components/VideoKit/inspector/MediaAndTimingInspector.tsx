import React from 'react';
import { Layer, MediaLayer } from '../../../../shared/types.js';
import { isVideoMediaPath } from '../../../../shared/media-layer.js';
import * as api from '../../../api/index.js';
import {
  IxButton,
  IxRow,
  IxSection,
  IxSegmented,
  IxSelect,
  IxSlider,
  IxSwitch,
} from '../../inspector/ix.js';

export interface MediaLayerInspectorProps {
  mediaLayer: MediaLayer;
  onUpdate: (patch: Partial<MediaLayer>) => void;
  tabRowCount?: number;
  selectedRowCount?: number;
  batchMediaReplaceTip?: string;
  onBatchReplaceMedia?: (scope: 'all' | 'selected') => void;
}

export const MediaLayerInspector: React.FC<MediaLayerInspectorProps> = ({
  mediaLayer,
  onUpdate,
  tabRowCount = 0,
  selectedRowCount = 0,
  batchMediaReplaceTip = '',
  onBatchReplaceMedia,
}) => {
  const isVideo = isVideoMediaPath(mediaLayer.src);
  const typeTag = isVideo ? '视频' : '图片';
  const fileName = mediaLayer.src ? mediaLayer.src.split(/[\\/]/).pop() || mediaLayer.src : '未选择';

  return (
    <IxSection
      id="lyr-media"
      title="素材"
      summary={`${typeTag} · ${mediaLayer.w}×${mediaLayer.h}`}
      defaultOpen={true}
    >
      <IxRow label="文件" title={mediaLayer.src || fileName}>
        <input
          type="text"
          className="ix-input"
          value={mediaLayer.src || ''}
          onChange={(e) => onUpdate({ src: e.target.value })}
          placeholder="本地图片或视频路径..."
          title={mediaLayer.src || fileName}
        />
        <IxButton
          onClick={async () => {
            const files = await api.pickFiles({
              kind: 'media',
              multiple: false,
              title: '选择媒体素材',
            });
            if (files && files.length > 0) {
              onUpdate({
                src: files[0],
                naturalWidth: undefined,
                naturalHeight: undefined,
              });
            }
          }}
        >
          更换
        </IxButton>
      </IxRow>

      {onBatchReplaceMedia && (
        <IxRow label="批量替换">
          <IxButton
            onClick={() => onBatchReplaceMedia('all')}
            title={`批量替换当前表格全部 ${tabRowCount} 行（单选统换 / 多选轮换，保持尺寸位置）`}
          >
            {batchMediaReplaceTip || `全表 (${tabRowCount})`}
          </IxButton>
          <IxButton
            disabled={selectedRowCount === 0}
            onClick={() => onBatchReplaceMedia('selected')}
            title={
              selectedRowCount > 0
                ? `批量替换勾选的 ${selectedRowCount} 行（单选统换 / 多选轮换，保持尺寸位置）`
                : '请先在左侧表格勾选行'
            }
          >
            勾选 ({selectedRowCount})
          </IxButton>
        </IxRow>
      )}

      <IxRow label="适配方式">
        <IxSegmented<'contain' | 'cover' | 'stretch'>
          value={mediaLayer.fit || 'contain'}
          options={[
            { value: 'contain', label: '完整' },
            { value: 'cover', label: '裁切' },
            { value: 'stretch', label: '拉伸' },
          ]}
          onChange={(fit) => onUpdate({ fit })}
        />
      </IxRow>

      {isVideo && (
        <IxRow label="循环播放" title="视频播完后自动从头循环；关闭则停在末帧">
          <IxSwitch
            checked={mediaLayer.loop !== false}
            onChange={(loop) => onUpdate({ loop })}
          />
        </IxRow>
      )}

      <IxRow label="翻转">
        <IxButton
          variant={mediaLayer.flipH ? 'active' : undefined}
          onClick={() => onUpdate({ flipH: !mediaLayer.flipH })}
        >
          水平翻转
        </IxButton>
        <IxButton
          variant={mediaLayer.flipV ? 'active' : undefined}
          onClick={() => onUpdate({ flipV: !mediaLayer.flipV })}
        >
          垂直翻转
        </IxButton>
      </IxRow>

      <IxRow label="混合模式">
        <IxSelect
          value={mediaLayer.blendMode || 'source-over'}
          options={[
            { label: '正常', value: 'source-over' },
            { label: '滤色 (去黑底)', value: 'screen' },
            { label: '正片叠底 (去白底)', value: 'multiply' },
            { label: '叠加', value: 'overlay' },
          ]}
          onChange={(blendMode) =>
            onUpdate({ blendMode: blendMode as MediaLayer['blendMode'] })
          }
        />
      </IxRow>
    </IxSection>
  );
};

export interface TimingInspectorProps {
  selectedLayer: Layer;
  onUpdate: (patch: Partial<Layer>) => void;
}

export const TimingInspector: React.FC<TimingInspectorProps> = ({
  selectedLayer,
  onUpdate,
}) => {
  const isToEnd = selectedLayer.end == null;
  const curStart = Number((selectedLayer.start ?? 0).toFixed(1));
  const curEnd =
    selectedLayer.end != null
      ? Number(selectedLayer.end.toFixed(1))
      : Number(Math.max(curStart + 5, 8).toFixed(1));

  const summary = isToEnd ? `${curStart}s→结尾` : `${curStart}–${curEnd}s`;

  return (
    <IxSection id="lyr-time" title="时间与动画" summary={summary} defaultOpen={false}>
      <IxRow label="至结尾" title="持续显示至视频结尾">
        <IxSwitch
          checked={isToEnd}
          onChange={(toEnd) =>
            onUpdate({
              end: toEnd ? null : Number(Math.max(curStart + 5, 8).toFixed(1)),
            })
          }
        />
      </IxRow>

      <IxSlider
        label="开始"
        value={curStart}
        min={0}
        max={60}
        step={0.1}
        defaultValue={0}
        unit="s"
        onChange={(start) => {
          const nextStart = Math.max(0, start);
          const patch: Partial<Layer> = { start: nextStart };
          if (!isToEnd && typeof selectedLayer.end === 'number' && nextStart >= selectedLayer.end) {
            patch.end = Number((nextStart + 1).toFixed(1));
          }
          onUpdate(patch);
        }}
      />

      <IxSlider
        label="结束"
        value={curEnd}
        min={0}
        max={60}
        step={0.1}
        defaultValue={8}
        unit="s"
        disabled={isToEnd}
        onChange={(end) => onUpdate({ end: Math.max(curStart + 0.1, end) })}
      />

      <IxSlider
        label="淡入"
        value={Number((selectedLayer.fadeIn ?? 0).toFixed(1))}
        min={0}
        max={3}
        step={0.1}
        defaultValue={0}
        unit="s"
        onChange={(fadeIn) => onUpdate({ fadeIn: Math.max(0, fadeIn) })}
      />

      <IxSlider
        label="淡出"
        value={Number((selectedLayer.fadeOut ?? 0).toFixed(1))}
        min={0}
        max={3}
        step={0.1}
        defaultValue={0}
        unit="s"
        onChange={(fadeOut) => onUpdate({ fadeOut: Math.max(0, fadeOut) })}
      />
    </IxSection>
  );
};
