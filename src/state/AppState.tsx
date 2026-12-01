import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { getShelfPath, setShelfPath as saveShelfPath } from "../api/shelf";

/** The areas of the library in the navigation. */
export type ShelfSection = "shelf" | "recent" | "favorites" | "templates" | "backups" | "settings";

export type View =
  | { kind: "shelf"; section?: ShelfSection }
  | { kind: "book"; bookId: string; pageId: string | null };

/** Runs `next` once the open page is saved (or keeps the user there if it cannot be). */
export type LeaveGuard = (next: () => void) => void;

interface AppContextValue {
  /** null until a folder is chosen (also while the stored path is still loading, see `loaded`). */
  shelfPath: string | null;
  /** false while the stored shelf path is still being read. */
  loaded: boolean;
  view: View;
  openShelf(section?: ShelfSection): void;
  openBook(bookId: string, pageId?: string | null): void;
  setShelfPath(path: string): Promise<void>;
  /** The open book registers how to leave it safely (saving first); null when closed. */
  setLeaveGuard(guard: LeaveGuard | null): void;
  /** Runs `next` after the leave guard, if any (used by the navigation). */
  requestLeave(next: () => void): void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [shelfPath, setShelfPathState] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>({ kind: "shelf" });

  useEffect(() => {
    let cancelled = false;
    getShelfPath()
      .then((p) => {
        if (!cancelled) setShelfPathState(p);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openShelf = useCallback(
    (section: ShelfSection = "shelf") => setView({ kind: "shelf", section }),
    [],
  );
  const guard = useRef<LeaveGuard | null>(null);
  const setLeaveGuard = useCallback((g: LeaveGuard | null) => {
    guard.current = g;
  }, []);
  const requestLeave = useCallback((next: () => void) => {
    if (guard.current) guard.current(next);
    else next();
  }, []);
  const openBook = useCallback(
    (bookId: string, pageId: string | null = null) => setView({ kind: "book", bookId, pageId }),
    [],
  );
  const setShelfPath = useCallback(async (path: string) => {
    await saveShelfPath(path);
    setShelfPathState(path);
    setView({ kind: "shelf" });
  }, []);

  const value = useMemo(
    () => ({ shelfPath, loaded, view, openShelf, openBook, setShelfPath, setLeaveGuard, requestLeave }),
    [shelfPath, loaded, view, openShelf, openBook, setShelfPath, setLeaveGuard, requestLeave],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppStateProvider");
  return ctx;
}

/** Calls `cb` with the changed ids whenever the backend emits `shelf-changed`. */
export function useShelfChanged(cb: (ids: string[]) => void) {
  const cbRef = useRef(cb);
  cbRef.current = cb;
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen<{ ids: string[] }>("shelf-changed", (e) => cbRef.current(e.payload.ids)).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}
