import { useCallback, useEffect, useRef, useState } from "react";

export interface Autosave {
  /** Remembers `content` as the latest version and (re)starts the idle timer. */
  schedule(content: string): void;
  /** Saves pending content now; resolves when everything scheduled so far is written. */
  flush(): Promise<void>;
  /** true while content is scheduled but not yet written. */
  dirty: boolean;
  /** Synchronous variant of `dirty` (never lags behind a render). */
  hasPending(): boolean;
  /** Drops pending content without saving it. */
  discard(): void;
  /** While paused neither the idle timer nor unmounting writes; explicit `flush` calls still do. */
  setPaused(paused: boolean): void;
}

/**
 * Debounced saving: `save` runs with the last scheduled content once `delayMs`
 * passed without a new `schedule`. Saves never overlap; a failed save keeps its
 * content pending (unless newer content arrived or it was discarded meanwhile)
 * so the next flush retries it.
 */
export function useAutosave(
  save: (content: string) => Promise<void>,
  delayMs = 1000,
): Autosave {
  const saveRef = useRef(save);
  saveRef.current = save;
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const paused = useRef(false);
  /** Bumped by `discard`, so a save that fails afterwards cannot restore dropped content. */
  const generation = useRef(0);
  const [dirty, setDirty] = useState(false);

  const flush = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const run = queue.current.then(async () => {
      const content = pending.current;
      if (content === null) return;
      pending.current = null;
      const started = generation.current;
      try {
        await saveRef.current(content);
      } catch (e) {
        if (pending.current === null && generation.current === started) pending.current = content;
        throw e;
      } finally {
        setDirty(pending.current !== null);
      }
    });
    // Keep the queue alive after a failure; the caller still sees the error.
    queue.current = run.catch(() => {});
    return run;
  }, []);

  const schedule = useCallback(
    (content: string) => {
      pending.current = content;
      setDirty(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        if (paused.current) return;
        // Errors leave the content pending; whoever flushes next sees them.
        flush().catch(() => {});
      }, delayMs);
    },
    [delayMs, flush],
  );

  const hasPending = useCallback(() => pending.current !== null, []);

  const discard = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    pending.current = null;
    generation.current++;
    setDirty(false);
  }, []);

  const setPaused = useCallback((value: boolean) => {
    paused.current = value;
  }, []);

  // Never drop edits when the owner unmounts — except while paused: then an open
  // conflict is waiting for the user, and writing would overwrite the other version.
  useEffect(
    () => () => {
      if (pending.current !== null && !paused.current) flush().catch(() => {});
    },
    [flush],
  );

  return { schedule, flush, dirty, hasPending, discard, setPaused };
}
