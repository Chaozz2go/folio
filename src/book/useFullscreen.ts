import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** Set on <html> while a book is read in full screen: the app's frame hides. */
export const FULLSCREEN_CLASS = "folio-fullscreen";

const dialogOpen = () => !!document.querySelector(".dialog-overlay, [role=dialog]");

function apply(on: boolean) {
  document.documentElement.classList.toggle(FULLSCREEN_CLASS, on);
  try {
    void getCurrentWindow()
      .setFullscreen(on)
      .catch(() => {});
  } catch {
    // no window (tests, preview)
  }
}

/**
 * Reading a book in full screen: F11 switches, Esc ends. `active`: only the half in front
 * listens. A new `resetKey` (another book) and leaving the view end it.
 */
export function useFullscreen(active: boolean, resetKey?: string) {
  const [on, setOn] = useState(false);
  const onRef = useRef(on);
  onRef.current = on;

  const set = useCallback((next: boolean) => {
    if (onRef.current === next) return;
    onRef.current = next;
    setOn(next);
    apply(next);
  }, []);
  const toggle = useCallback(() => set(!onRef.current), [set]);
  const exit = useCallback(() => set(false), [set]);

  // The half goes to the back (the other one comes to the front): it leaves full screen.
  useEffect(() => {
    if (!active) exit();
  }, [active, exit]);

  // Left through Windows (e.g. a key of the system): the page follows.
  useEffect(() => {
    if (!on) return;
    const check = () => {
      try {
        void getCurrentWindow()
          .isFullscreen()
          .then((still) => {
            if (!still && onRef.current) {
              onRef.current = false;
              setOn(false);
              document.documentElement.classList.remove(FULLSCREEN_CLASS);
            }
          })
          .catch(() => {});
      } catch {
        // no window (tests)
      }
    };
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [on]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F11") {
        e.preventDefault();
        toggle();
      } else if (e.key === "Escape" && onRef.current && !e.defaultPrevented && !dialogOpen()) {
        exit();
      }
    };
    // Before the page's own handlers: an Esc that closes a dialog still finds it open here.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, toggle, exit]);

  // Another book: it opens in the normal window.
  const firstKey = useRef(resetKey);
  useEffect(() => {
    if (firstKey.current === resetKey) return;
    firstKey.current = resetKey;
    exit();
  }, [resetKey, exit]);

  // Leaving the view never leaves the window in full screen.
  useEffect(
    () => () => {
      if (onRef.current) apply(false);
    },
    [],
  );

  return { on, toggle, exit };
}
