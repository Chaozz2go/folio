import { useCallback, useState } from "react";

/** How large the text of a page appears; kept for all books. 1 = 100 %. */
const ZOOM_KEY = "folio.textZoom";

export const MIN_ZOOM = 0.6;
export const MAX_ZOOM = 2.5;
export const ZOOM_STEP = 0.1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// Avoid 1.2000000000000002 from repeated steps.
const roundZoom = (z: number) => Math.round(z * 100) / 100;

function readZoom(): number {
  try {
    const raw = localStorage.getItem(ZOOM_KEY);
    const v = Number(raw);
    return raw !== null && Number.isFinite(v) ? clamp(v, MIN_ZOOM, MAX_ZOOM) : 1;
  } catch {
    return 1;
  }
}

function write(value: number) {
  try {
    localStorage.setItem(ZOOM_KEY, String(value));
  } catch {
    // Not stored: the setting just lasts for this session.
  }
}

export function usePageView() {
  const [zoom, setZoomState] = useState(readZoom);

  const setZoom = useCallback((z: number) => {
    const next = roundZoom(clamp(z, MIN_ZOOM, MAX_ZOOM));
    write(next);
    setZoomState(next);
  }, []);

  const zoomBy = useCallback(
    (steps: number) =>
      setZoomState((z) => {
        const next = roundZoom(clamp(z + steps * ZOOM_STEP, MIN_ZOOM, MAX_ZOOM));
        write(next);
        return next;
      }),
    [],
  );

  return { zoom, setZoom, zoomBy };
}
