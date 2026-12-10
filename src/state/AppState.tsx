import { startSection } from "../ui/prefs";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { cancelQuit, closeToTray, getShelfPath, setShelfPath as saveShelfPath, switchArea as openArea, teamInfo } from "../api/shelf";
import type { Area, TeamInfo } from "../api/types";
import { NO_TABS, closeTab as closeIn, dropBook, focus, forwardBook, openBeside, openIn, openInTab, retitle, type Tabs } from "./tabs";

/** The areas of the library in the navigation. */
export type ShelfSection =
  | "home"
  | "team"
  | "shelf"
  | "tasks"
  | "incidents"
  | "akten"
  | "logbuch"
  | "hefte"
  | "recent"
  | "favorites"
  | "templates"
  | "papierkorb"
  | "backups"
  | "settings";

export type View = { kind: "shelf"; section?: ShelfSection } | { kind: "book"; bookId: string; pageId: string | null };

/** Runs `next` once the open page is saved (or keeps the user there if it cannot be). */
export interface OpenOpts {
  newTab?: boolean;
  beside?: boolean;
}

export type LeaveGuard = (next: () => void) => void;

interface AppContextValue {
  /** null until a folder is chosen (also while the stored path is still loading, see `loaded`). */
  shelfPath: string | null;
  /** false while the stored shelf path is still being read. */
  loaded: boolean;
  view: View;
  openShelf(section?: ShelfSection): void;
  /**
   * Opens a book (page) in the tab in front, with `newTab` in a new tab, with `beside` in a new tab
   * shown beside the one in front.
   */
  openBook(bookId: string, pageId?: string | null, opts?: OpenOpts): void;
  /** The open tabs (books kept open side by side like in a browser). */
  tabs?: Tabs;
  /** Brings a tab to the front (side by side: focuses its half). */
  selectTab?(key: string): void;
  closeTab?(key: string): void;
  /** Shows a tab beside the one in front (null: one again). */
  splitWith?(key: string | null): void;
  /** What a tab shows: its title, the book's colour and title. */
  setTabTitle?(key: string, title: string, color: string | null, book?: string): void;
  /** A book moved or was renamed: its tabs follow. */
  forwardTabs?(oldBookId: string, newBookId: string): void;
  /** A book is gone (deleted, moved to the other area): its tabs close. */
  closeBookTabs?(bookId: string): void;
  /**
   * Registers what a half does before the window closes: true when its pages are saved; false keeps
   * the window open (it shows the reason itself). The window closes only when every half agrees.
   */
  setCloser?(owner: string, closer: (() => Promise<boolean>) | null): void;
  /** Opens in the tab `key` without bringing it to the front (used by the halves). */
  openInHalf?(key: string, bookId: string, pageId: string | null): void;
  /** Registers the leave guard of one half (by its tab key). */
  setGuardOf?(owner: string, guard: LeaveGuard | null): void;
  /** Inside a half: the tab it shows (undefined outside). */
  paneKey?: string;
  /** Whether keys go to this half (always true outside halves). */
  paneActive?: boolean;
  /** Two books are shown side by side (each half is narrow). */
  paneSplit?: boolean;
  setShelfPath(path: string): Promise<void>;
  /** The open book registers how to leave it safely (saving first); null when closed. */
  setLeaveGuard(guard: LeaveGuard | null): void;
  /** Runs `next` after the leave guard, if any (used by the navigation). */
  requestLeave(next: () => void): void;
  /** Name, team folder and the open area (null while loading). */
  team?: TeamInfo | null;
  /** Reads `team` again (after changing the settings). */
  refreshTeam?(): Promise<void>;
  /** Opens the own shelf or the team's. */
  switchArea?(area: Area): Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [shelfPath, setShelfPathState] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Folio starts on the start page.
  const [onShelf, setOnShelf] = useState<{ section?: ShelfSection } | null>({ section: startSection() });
  const [tabs, setTabs] = useState<Tabs>(NO_TABS);
  const front = tabs.tabs.find((t) => t.key === tabs.active) ?? null;
  const frontBookId = front?.bookId ?? null;
  const frontPageId = front?.pageId ?? null;
  const view: View = useMemo(
    () =>
      onShelf || frontBookId === null
        ? { kind: "shelf", ...(onShelf?.section ? { section: onShelf.section } : {}) }
        : { kind: "book", bookId: frontBookId, pageId: frontPageId },
    [onShelf, frontBookId, frontPageId],
  );
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const refreshTeam = useCallback(async () => {
    try {
      setTeam(await teamInfo());
    } catch {
      // no backend (tests, browser preview): no team features
    }
  }, []);
  useEffect(() => {
    void refreshTeam();
  }, [refreshTeam]);
  const switchArea = useCallback(
    async (area: Area) => {
      const path = await openArea(area);
      setShelfPathState(path);
      // The tabs belong to the other area's shelf; its start page comes first.
      setTabs(NO_TABS);
      setOnShelf({ section: startSection() });
      await refreshTeam();
    },
    [refreshTeam],
  );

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

  const openShelf = useCallback((section: ShelfSection = "shelf") => setOnShelf({ section }), []);
  // Every open half registers how to leave it safely; leaving the app's view saves them all.
  const guards = useRef(new Map<string, LeaveGuard>());
  const setGuardOf = useCallback((owner: string, g: LeaveGuard | null) => {
    if (g) guards.current.set(owner, g);
    else guards.current.delete(owner);
  }, []);
  const setLeaveGuard = useCallback((g: LeaveGuard | null) => setGuardOf("", g), [setGuardOf]);
  const requestLeave = useCallback((next: () => void) => {
    const chain = [...guards.current.values()].reduceRight<() => void>((then, g) => () => g(then), next);
    chain();
  }, []);
  const openBook = useCallback((bookId: string, pageId: string | null = null, opts?: OpenOpts) => {
    setTabs((t) => (opts?.beside ? openBeside(t, bookId, pageId) : openIn(t, bookId, pageId, !!opts?.newTab)));
    setOnShelf(null);
  }, []);
  const selectTab = useCallback((key: string) => {
    setTabs((t) => focus(t, key));
    setOnShelf(null);
  }, []);
  const closeTab = useCallback((key: string) => {
    setTabs((t) => closeIn(t, key));
  }, []);
  // The last tab closed: back to the shelf (the section shown there stays).
  useEffect(() => {
    if (tabs.tabs.length === 0) setOnShelf((s) => s ?? {});
  }, [tabs.tabs.length]);
  const forwardTabs = useCallback((oldId: string, newId: string) => setTabs((t) => forwardBook(t, oldId, newId)), []);
  const closeBookTabs = useCallback((bookId: string) => setTabs((t) => dropBook(t, bookId)), []);
  /** Opens in one half's own tab, without bringing it to the front. */
  const openInHalf = useCallback((key: string, bookId: string, pageId: string | null) => {
    setTabs((t) => openInTab(t, key, bookId, pageId));
  }, []);
  // Before the window closes, every open half saves; one that cannot keeps the window open.
  const closers = useRef(new Map<string, () => Promise<boolean>>());
  const setCloser = useCallback((owner: string, closer: (() => Promise<boolean>) | null) => {
    if (closer) closers.current.set(owner, closer);
    else closers.current.delete(owner);
  }, []);
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    let win: ReturnType<typeof getCurrentWindow>;
    try {
      win = getCurrentWindow();
    } catch {
      return; // no Tauri window (browser preview)
    }
    win
      .onCloseRequested(async (e) => {
        e.preventDefault();
        for (const closer of [...closers.current.values()]) {
          if (!(await closer())) {
            // Saving needs an answer: back on screen (it may have gone to the notification
            // area), and "Beenden" from the tray is called off.
            void Promise.resolve()
              .then(() => win.show?.())
              .catch(() => {});
            void Promise.resolve()
              .then(() => cancelQuit())
              .catch(() => {});
            return;
          }
        }
        // Folio keeps running in the notification area: the window is only hidden.
        const toTray = await Promise.resolve()
          .then(() => closeToTray())
          .catch(() => false);
        if (toTray) return;
        await win.destroy();
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
  const splitWith = useCallback((key: string | null) => {
    setTabs((t) => (key === null ? { ...t, split: null } : key === t.active ? t : { ...t, split: key }));
    setOnShelf(null);
  }, []);
  const setTabTitle = useCallback((key: string, title: string, color: string | null, book?: string) => {
    setTabs((t) => retitle(t, key, title, color, book));
  }, []);
  const setShelfPath = useCallback(
    async (path: string) => {
      await saveShelfPath(path);
      setShelfPathState(path);
      setTabs(NO_TABS);
      setOnShelf({});
      void refreshTeam();
    },
    [refreshTeam],
  );

  const value = useMemo(
    () => ({
      shelfPath,
      loaded,
      view,
      openShelf,
      openBook,
      setShelfPath,
      setLeaveGuard,
      requestLeave,
      team,
      refreshTeam,
      switchArea,
      tabs,
      selectTab,
      closeTab,
      splitWith,
      setTabTitle,
      setGuardOf,
      paneActive: true,
      forwardTabs,
      closeBookTabs,
      setCloser,
      openInHalf,
    }),
    [
      shelfPath,
      loaded,
      view,
      openShelf,
      openBook,
      setShelfPath,
      setLeaveGuard,
      requestLeave,
      team,
      refreshTeam,
      switchArea,
      tabs,
      selectTab,
      closeTab,
      splitWith,
      setTabTitle,
      setGuardOf,
      forwardTabs,
      closeBookTabs,
      setCloser,
      openInHalf,
    ],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppStateProvider");
  return ctx;
}

/** Like `useApp`, but null outside the provider (for dialogs that also work alone). */
export function useAppMaybe(): AppContextValue | null {
  return useContext(AppContext);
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

/**
 * One half of the book area: everything inside sees its own tab as the open book, opens in that tab,
 * and registers its own leave guard. `active`: keys go here.
 */
export function Pane({ tabKey, active, children }: { tabKey: string; active: boolean; children: ReactNode }) {
  const app = useApp();
  const tab = app.tabs?.tabs.find((t) => t.key === tabKey);
  const tabBookId = tab?.bookId ?? null;
  const tabPageId = tab?.pageId ?? null;
  const { openBook, openInHalf, setGuardOf, setCloser, requestLeave, openShelf } = app;
  const value = useMemo<AppContextValue>(
    () => ({
      ...app,
      view: tabBookId !== null ? { kind: "book", bookId: tabBookId, pageId: tabPageId } : app.view,
      openBook: (bookId, pageId = null, opts) => {
        if (opts?.newTab || opts?.beside) openBook(bookId, pageId, opts);
        // In this half's own tab: nothing else comes to the front, and a closed tab stays closed.
        else openInHalf?.(tabKey, bookId, pageId);
      },
      // Leaving for the shelf leaves both halves: both are saved first.
      openShelf: (section) => requestLeave(() => openShelf(section)),
      setLeaveGuard: (g) => setGuardOf?.(tabKey, g),
      setCloser: (_owner, closer) => setCloser?.(tabKey, closer),
      paneKey: tabKey,
      paneActive: active,
      paneSplit: !!app.tabs?.split,
    }),
    [app, tabBookId, tabPageId, tabKey, active, openBook, openInHalf, setGuardOf, setCloser, requestLeave, openShelf],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
