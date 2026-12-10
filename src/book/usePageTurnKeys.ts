import { useEffect, type RefObject } from "react";
import type { Page } from "../api/types";
import type { FlipDir } from "./useFlip";

/** Full screen: ← and → turn the pages of the book (a PDF turns its own pages first). */
export function useFullscreenArrows(
  on: boolean,
  paneActive: boolean,
  page: Page | null,
  canEdit: boolean,
  turnRef: RefObject<(dir: FlipDir) => void>,
) {
  useEffect(() => {
    if (!on || !paneActive || !page || page.kind === "pdf" || page.kind === "epub" || canEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (document.querySelector(".dialog-overlay, [role=dialog]")) return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        turnRef.current(e.key === "ArrowRight" ? "next" : "prev");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // `turnRef` is a ref (always the same); of the page only which one and its kind count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, paneActive, page?.id, page?.kind, canEdit]);
}

/**
 * Turned back: the previous page shows its end. PDF pages and pictures grow while they load,
 * so it follows for a moment, until the reader scrolls.
 */
export function useArriveAtEnd(arriveAtEnd: RefObject<boolean>, mainRef: RefObject<HTMLElement | null>, pageId: string | undefined) {
  useEffect(() => {
    if (!arriveAtEnd.current) return;
    arriveAtEnd.current = false;
    const main = mainRef.current;
    if (!main) return;
    let follow = true;
    const stop = (e: Event) => {
      // The swallowed rest of the flick that turned the page, or a modifier key alone, is not the reader scrolling.
      if (e.defaultPrevented) return;
      if (e instanceof KeyboardEvent && ["Shift", "Control", "Alt", "Meta", "AltGraph"].includes(e.key)) return;
      follow = false;
    };
    const toEnd = () => {
      const el = main.querySelector<HTMLElement>(".paper-bg, .file-view");
      if (follow && el) el.scrollTop = el.scrollHeight;
    };
    const timer = setInterval(toEnd, 100);
    const done = setTimeout(() => clearInterval(timer), 2000);
    toEnd();
    main.addEventListener("wheel", stop, { passive: true });
    main.addEventListener("pointerdown", stop);
    window.addEventListener("keydown", stop);
    return () => {
      clearInterval(timer);
      clearTimeout(done);
      main.removeEventListener("wheel", stop);
      main.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
    };
    // Only when another page is shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);
}
