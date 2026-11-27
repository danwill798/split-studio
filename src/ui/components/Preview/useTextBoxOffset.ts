import React, { useLayoutEffect, useState } from 'react';

export interface TextBoxOffset {
  top: number;
  height: number;
}

/**
 * 测量高自适应/全自适应文字卡在设计框内实际渲染的蒙版（[data-tc-box]）相对位置与高度。
 * 当存储的设计框高度残留过大（如 1920）时，用于让选框、手柄与缩放尺寸只包裹真实可见卡片。
 */
export function useTextBoxOffset(
  wrapperRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
  deps: unknown[]
): TextBoxOffset | null {
  const [offset, setOffset] = useState<TextBoxOffset | null>(null);

  useLayoutEffect(() => {
    if (!enabled) {
      setOffset((prev) => (prev === null ? prev : null));
      return;
    }

    let rafId = 0;
    let ro: ResizeObserver | null = null;

    const measure = () => {
      const wrap = wrapperRef.current;
      const box = wrap?.querySelector('[data-tc-box]');
      if (!wrap || !box) {
        setOffset((prev) => (prev === null ? prev : null));
        return;
      }
      const wrapRect = wrap.getBoundingClientRect();
      const boxRect = box.getBoundingClientRect();
      if (boxRect.height <= 0) {
        setOffset((prev) => (prev === null ? prev : null));
        return;
      }
      const top = boxRect.top - wrapRect.top;
      const height = boxRect.height;
      setOffset((prev) => {
        if (
          prev &&
          Math.abs(prev.top - top) <= 0.5 &&
          Math.abs(prev.height - height) <= 0.5
        ) {
          return prev;
        }
        return { top, height };
      });
    };

    const scheduleMeasure = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        measure();
      });
    };

    measure();
    scheduleMeasure();

    if (typeof ResizeObserver !== 'undefined') {
      const wrap = wrapperRef.current;
      const box = wrap?.querySelector('[data-tc-box]');
      if (wrap || box) {
        ro = new ResizeObserver(scheduleMeasure);
        if (wrap) ro.observe(wrap);
        if (box) ro.observe(box);
      }
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, wrapperRef, ...deps]);

  return enabled ? offset : null;
}
