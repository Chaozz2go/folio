import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { breakLock, lockPage, pageLocks, refreshLock, unlockPage } from "../api/shelf";
import type { LockInfo } from "../api/types";

/** How often a held lock is renewed (the backend drops locks after 2 minutes). */
export const HEARTBEAT_MS = 30_000;
/** How often the locks of other people are looked up. */
export const OTHERS_MS = 15_000;

export type LockState =
  /** No lock needed (reading, or not a shared shelf). */
  | { kind: "none" }
  /** Asking for the lock. */
  | { kind: "pending" }
  /** Ours: editing is allowed. */
  | { kind: "mine" }
  /** Someone else edits the page. */
  | { kind: "taken"; by: LockInfo }
  /** We had it, but someone took it over (our program hung for minutes). */
  | { kind: "lost" }
  | { kind: "error"; message: string };

/**
 * Holds the edit lock of `pageId` while `wanted` (edit mode on a shared shelf).
 * Renews it regularly and gives it up when the page changes, editing ends or the
 * view closes.
 */
export function usePageLock(pageId: string | null, wanted: boolean) {
  const [state, setState] = useState<LockState>({ kind: "none" });
  const [attempt, setAttempt] = useState(0);
  const force = useRef(false);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  /** Lifts the other person's lock and takes the page. */
  const takeOver = useCallback(() => {
    force.current = true;
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!pageId || !wanted) {
      setState({ kind: "none" });
      return;
    }
    let cancelled = false;
    let owned = false;
    let beat: ReturnType<typeof setInterval> | null = null;
    setState({ kind: "pending" });
    const take = force.current ? breakLock : lockPage;
    force.current = false;
    take(pageId).then(
      (other) => {
        if (cancelled) {
          if (!other) void unlockPage(pageId).catch(() => {});
          return;
        }
        if (other) {
          setState({ kind: "taken", by: other });
          return;
        }
        owned = true;
        setState({ kind: "mine" });
        beat = setInterval(() => {
          refreshLock(pageId).then(
            (still) => {
              if (!still && !cancelled) {
                owned = false;
                if (beat) clearInterval(beat);
                setState({ kind: "lost" });
              }
            },
            () => {
              // The network drive is away for a moment: the next heartbeat tries again.
            },
          );
        }, HEARTBEAT_MS);
      },
      (e) => !cancelled && setState({ kind: "error", message: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      cancelled = true;
      if (beat) clearInterval(beat);
      if (owned) void unlockPage(pageId).catch(() => {});
    };
  }, [pageId, wanted, attempt]);

  return { state, retry, takeOver };
}

/** Editing ends by itself after this long without input, so a forgotten page is free again. */
export const IDLE_MS = 15 * 60_000;

/** Calls `onIdle` once nobody typed, clicked or scrolled for `ms` while `active`. */
export function useIdle(active: boolean, ms: number, onIdle: () => void) {
  const cb = useRef(onIdle);
  cb.current = onIdle;
  useEffect(() => {
    if (!active) return;
    let timer = setTimeout(() => cb.current(), ms);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => cb.current(), ms);
    };
    const events = ["keydown", "mousedown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, reset, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, reset);
    };
  }, [active, ms]);
}

/** Pages other people edit right now (by page id), looked up regularly while `enabled`. */
export function useOtherLocks(enabled: boolean): Map<string, LockInfo> {
  const [locks, setLocks] = useState<Map<string, LockInfo>>(new Map());
  const last = useRef("");
  useEffect(() => {
    if (!enabled) {
      setLocks(new Map());
      last.current = "";
      return;
    }
    let cancelled = false;
    const load = () =>
      pageLocks().then(
        (list) => {
          const key = JSON.stringify(list.map((l) => [l.pageId, l.session]).sort());
          if (cancelled || key === last.current) return;
          last.current = key;
          setLocks(new Map(list.map((l) => [l.pageId, l])));
        },
        () => {},
      );
    void load();
    const timer = setInterval(load, OTHERS_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled]);
  return locks;
}

/** "Anna bearbeitet diese Seite seit 14:02." */
export function lockMessage(by: LockInfo): string {
  const since = new Date(by.since).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return `${by.user} bearbeitet diese Seite seit ${since} Uhr.`;
}

/** The pages other people edit, for the chapter tree. */
export const OtherLocksContext = createContext<Map<string, LockInfo>>(new Map());

/** Open comments per page, for the chapter tree. */
export const CommentCountsContext = createContext<Map<string, number>>(new Map());
