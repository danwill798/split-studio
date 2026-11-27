import { VideoEnhanceOptions, SubVideoEnhanceMode } from './types.js';

export interface ResolvedEnhanceParams {
  mode: SubVideoEnhanceMode;
  gamma: number;
  contrast: number;
  saturation: number;
  brightness: number;
}

/**
 * 解析画质增强预设为具体调色参数
 *
 * 核心设计原理（高光保护与自然饱和度防过曝）：
 * 1. 使用 Gamma 中间调提亮代替线性 Brightness，保证 0(纯黑)和 255(纯白)绝对不溢出，白衬衫/反光绝不过曝。
 * 2. 适度微加 Contrast(+5%~6%) 消除手机前置镜头泛灰泛白感。
 * 3. 适度补足 Saturation(+10%~14%) 唤醒肤色血色，同时防止红唇/红衣服荧光溢色。
 */
export function resolveEnhance(enhance?: VideoEnhanceOptions | null): ResolvedEnhanceParams {
  const mode: SubVideoEnhanceMode = enhance?.mode || 'none';

  switch (mode) {
    case 'auto':
      // ✨ 智能通透微调（高光安全版）：微调中间调去灰 + 微对比 + 自然增艳，严控高光防止白墙/反光过曝
      return {
        mode: 'auto',
        gamma: 1.08,
        contrast: 1.03,
        saturation: 1.08,
        brightness: 0,
      };

    case 'soft':
      // 💡 柔和去灰提亮：适合明显偏暗的车内暗光自拍、背光昏暗场景
      return {
        mode: 'soft',
        gamma: 1.18,
        contrast: 1.03,
        saturation: 1.08,
        brightness: 0,
      };

    case 'vivid':
      // 🎨 爆款鲜艳生动：适合画面色彩平淡发灰的素材
      return {
        mode: 'vivid',
        gamma: 1.08,
        contrast: 1.06,
        saturation: 1.18,
        brightness: 0,
      };

    case 'custom':
      return {
        mode: 'custom',
        gamma: typeof enhance?.gamma === 'number' ? enhance.gamma : 1.0,
        contrast: typeof enhance?.contrast === 'number' ? enhance.contrast : 1.0,
        saturation: typeof enhance?.saturation === 'number' ? enhance.saturation : 1.0,
        brightness: typeof enhance?.brightness === 'number' ? enhance.brightness : 0,
      };

    case 'none':
    default:
      return {
        mode: 'none',
        gamma: 1.0,
        contrast: 1.0,
        saturation: 1.0,
        brightness: 0,
      };
  }
}

/**
 * 生成供网页端 Preview (HTML5 video / img) 实时渲染的 CSS filter 字符串
 *
 * 核心安全规则（高光锁死防过曝）：
 * 绝对不能把 Gamma 提亮盲目映射为线性 CSS brightness！
 * 线性 brightness(>100%) 会把原片大白墙与浅色肤色硬性推过 255 削顶死区，导致刺眼死白与反光失真。
 * 网页端预览仅在用户自定义调节 brightness 时按需叠加，默认保持 100% 亮度基准，通过微对比与微增艳达到通透感，
 * 彻底杜绝白墙/白衣在预览时过曝。
 */
export function getEnhanceCssFilter(enhance?: VideoEnhanceOptions | null): string | undefined {
  const params = resolveEnhance(enhance);
  if (params.mode === 'none') return undefined;

  // 严格高光保护：不叠加线性 brightness，避免高光削顶
  const totalBrightness = Math.round(100 + params.brightness);
  const totalContrast = Math.round(params.contrast * 100);
  const totalSaturate = Math.round(params.saturation * 100);

  return `contrast(${totalContrast}%) brightness(${totalBrightness}%) saturate(${totalSaturate}%)`;
}

/**
 * 生成供 FFmpeg filtergraph 渲染的 eq 滤镜参数
 */
export function getEnhanceFfmpegFilter(enhance?: VideoEnhanceOptions | null): string | null {
  const params = resolveEnhance(enhance);
  if (params.mode === 'none') return null;

  const parts: string[] = [];
  if (Math.abs(params.gamma - 1) > 0.001) {
    parts.push(`gamma=${params.gamma.toFixed(2)}`);
  }
  if (Math.abs(params.contrast - 1) > 0.001) {
    parts.push(`contrast=${params.contrast.toFixed(2)}`);
  }
  if (Math.abs(params.saturation - 1) > 0.001) {
    parts.push(`saturation=${params.saturation.toFixed(2)}`);
  }
  if (Math.abs(params.brightness) > 0.001) {
    // FFmpeg eq 的 brightness 范围是 -1.0 到 1.0 (0 为无变化)
    parts.push(`brightness=${(params.brightness / 100).toFixed(2)}`);
  }

  if (parts.length === 0) return null;
  return `eq=${parts.join(':')}`;
}
