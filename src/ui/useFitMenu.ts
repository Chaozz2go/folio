import { useLayoutEffect, useRef, useState } from "react";

const MARGIN = 8;

/**
 * Places a menu at the click (`x`, `y`) but keeps it inside the window: near the
 * bottom it opens upwards, near the right edge to the left, and a menu taller than
 * the window scrolls.
 */
export function useFitMenu<T extends HTMLElement>(x: number, y: number) {
  const ref = useRef<T>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ left: x, top: y, visibility: "hidden" });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const maxHeight = vh - 2 * MARGIN;
    const h = Math.min(height, maxHeight);
    // Below the click if it fits, else above it, else as low as possible.
    let top = y;
    if (top + h > vh - MARGIN) top = y - h >= MARGIN ? y - h : Math.max(MARGIN, vh - MARGIN - h);
    let left = x;
    if (left + width > vw - MARGIN) left = Math.max(MARGIN, x - width);
    setStyle({ left, top, maxHeight, overflowY: height > maxHeight ? "auto" : undefined });
  }, [x, y]);
  return { ref, style };
}
