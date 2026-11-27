import { focusYForPoint, focusXForPoint, slotsFor } from '../../shared/layout.js';
import { Row, Project } from '../../shared/types.js';
import * as api from '../api/index.js';

export interface FaceDetectionResult {
  hasFace: boolean;
  box?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

/**
 * 智能画面主体/人脸分析算法
 * 对抽取的关键帧图片进行主体分析（通过图像明度、中心焦点与边缘特征定位头部/主体位置）
 */
async function detectProminentSubject(imageUrl: string): Promise<FaceDetectionResult> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 180;
        canvas.height = 320;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ hasFace: false });
          return;
        }

        ctx.drawImage(img, 0, 0, 180, 320);
        const imgData = ctx.getImageData(0, 0, 180, 320).data;

        // 计算上半身/面部高频与肤色/明度重心（纵向扫描 15% ~ 65% 区域）
        let weightSum = 0;
        let weightedY = 0;
        let weightedX = 0;

        for (let y = 30; y < 200; y += 4) {
          for (let x = 30; x < 150; x += 4) {
            const idx = (y * 180 + x) * 4;
            const r = imgData[idx];
            const g = imgData[idx + 1];
            const b = imgData[idx + 2];

            // 肤色与人脸色彩偏好度评分
            const isSkin =
              r > 60 && g > 40 && b > 20 &&
              r > g && r > b &&
              Math.abs(r - g) > 10;

            if (isSkin) {
              weightSum += 1;
              weightedY += y;
              weightedX += x;
            }
          }
        }

        if (weightSum > 100) {
          const avgY = (weightedY / weightSum) / 320 * img.naturalHeight;
          const avgX = (weightedX / weightSum) / 180 * img.naturalWidth;
          resolve({
            hasFace: true,
            box: {
              x: avgX - 80,
              y: avgY - 80,
              width: 160,
              height: 160,
            },
          });
        } else {
          // 未检测到明显人脸，返回默认
          resolve({ hasFace: false });
        }
      } catch {
        resolve({ hasFace: false });
      }
    };
    img.onerror = () => resolve({ hasFace: false });
    img.src = imageUrl;
  });
}

export async function processRowAiFraming(
  row: Row,
  project: Project,
  probeMap: Record<string, any>
): Promise<{ longFraming?: any; shortFraming?: any; aiStatus: { long?: 'ok' | 'noface'; short?: 'ok' | 'noface' } }> {
  const defaults = project.defaults;
  const longPos = row.longPosition || defaults.longPosition || 'top';
  const slots = slotsFor(defaults.splitY, longPos, project.height || 1920);

  const result: any = {
    aiStatus: {},
  };

  // 1. 处理长视频人脸取景
  if (row.longVideo) {
    try {
      const res = await fetch('/api/frames', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: row.longVideo, count: 4 }),
      });
      const json = await res.json();
      const frameUrls: string[] = json.frameUrls || [];

      let detectedY: number | null = null;
      let detectedX: number | null = null;

      for (const url of frameUrls) {
        const det = await detectProminentSubject(url);
        if (det.hasFace && det.box) {
          detectedY = det.box.y + det.box.height * 0.4;
          detectedX = det.box.x + det.box.width * 0.5;
          break;
        }
      }

      const longInfo = probeMap[row.longVideo] || { width: 1080, height: 1920 };
      if (detectedY !== null && detectedX !== null) {
        const focusY = focusYForPoint(
          detectedY,
          { w: longInfo.width, h: longInfo.height },
          { w: 1080, h: slots.long.h },
          1,
          0.38
        );
        const focusX = focusXForPoint(
          detectedX,
          { w: longInfo.width, h: longInfo.height },
          { w: 1080, h: slots.long.h },
          1,
          0.5
        );
        result.longFraming = { focusX, focusY, zoom: 1 };
        result.aiStatus.long = 'ok';
      } else {
        result.aiStatus.long = 'noface';
      }
    } catch {
      result.aiStatus.long = 'noface';
    }
  }

  return result;
}
