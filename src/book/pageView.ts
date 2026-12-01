import { useCallback, useState } from "react";

/** How wide the sheet is and how large its text appears; kept for all books. */
export interface PageView {
  /** Width of the sheet in CSS pixels. */
  width: number;
  /** Text size factor, 1 = 100 %. */
  zoom: number;
}

const WIDTH_KEY = "folio.paperWidth";
const ZOOM_KEY = "folio.textZoom";

export const DEFAULT_WIDTH = 800;
export const MIN_WIDTH = 480;
export const MAX_WIDTH = 2000;
export const MIN_ZOOM = 0.6;
export const MAX_ZOOM = 2.5;
export const ZOOM_STEP = 0.1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// Avoid 1.2000000000000002 from repeated steps.
const roundZoom = (z: number) => Math.round(z * 100) / 100;

function read(key: string, fallback: number, lo: number, hi: number): number {
  try {
    const v = Number(localStorage.getItem(key));
    return localStorage.getItem(key) !== null && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Not stored: the setting just lasts for this session.
  }
}

export function loadPageView(): PageView {
  return {
    width: read(WIDTH_KEY, DEFAULT_WIDTH, MIN_WIDTH, MAX_WIDTH),
    zoom: read(ZOOM_KEY, 1, MIN_ZOOM, MAX_ZOOM),
  };
}

export function usePageView() {
  const [view, setView] = useState(loadPageView);

  const setWidth = useCallback((w: number) => {
    const width = Math.round(clamp(w, MIN_WIDTH, MAX_WIDTH));
    write(WIDTH_KEY, width);
    setView((v) => ({ ...v, width }));
  }, []);

  const setZoom = useCallback((z: number) => {
    const zoom = roundZoom(clamp(z, MIN_ZOOM, MAX_ZOOM));
    write(ZOOM_KEY, zoom);
    setView((v) => ({ ...v, zoom }));
  }, []);

  const zoomBy = useCallback(
    (steps: number) => setView((v) => {
      const zoom = roundZoom(clamp(v.zoom + steps * ZOOM_STEP, MIN_ZOOM, MAX_ZOOM));
      write(ZOOM_KEY, zoom);
      return { ...v, zoom };
    }),
    [],
  );

  return { ...view, setWidth, setZoom, zoomBy };
}
