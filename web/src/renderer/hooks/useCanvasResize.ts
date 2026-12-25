import React, { useEffect } from 'react';
import { useCanvasStore } from '../store/canvasStore';

/** Keeps the canvas bitmap and the stored size in step with its layout box. */
export function useCanvasResize(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
  const setCanvasSize = useCanvasStore((s) => s.setCanvasSize);

  // Handle canvas resize. A ResizeObserver on the canvas's own parent (not
  // window's 'resize' event) catches every layout-driven size change, not
  // just whole-window resizes — the sidebar opening/closing changes the
  // canvas's flex-allocated width without the window itself resizing, which
  // a window-level listener would silently miss, leaving the canvas at its
  // old (now wrong) pixel size and its content visually stretched.
  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current) {
        const rect = canvasRef.current.parentElement?.getBoundingClientRect();
        if (rect) {
          // Width/height assignment clears the bitmap even when the value is
          // effectively unchanged. ResizeObserver may report the same
          // fractional layout repeatedly, so normalize to canvas pixels and
          // skip no-op notifications to avoid needless store updates and
          // blank/repaint cycles.
          const width = Math.max(1, Math.round(rect.width));
          const height = Math.max(1, Math.round(rect.height));
          const storedSize = useCanvasStore.getState().canvasSize;
          const bitmapMatches = canvasRef.current.width === width && canvasRef.current.height === height;
          const storeMatches = storedSize.width === width && storedSize.height === height;
          if (bitmapMatches && storeMatches) return;
          if (!bitmapMatches) {
            canvasRef.current.width = width;
            canvasRef.current.height = height;
          }
          if (!storeMatches) setCanvasSize({ width, height });
        }
      }
    };

    handleResize();
    const parent = canvasRef.current?.parentElement;
    if (!parent) return;
    const observer = new ResizeObserver(handleResize);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [canvasRef, setCanvasSize]);
}
