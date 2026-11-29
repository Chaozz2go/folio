import { useCallback, useEffect, useRef, useState } from "react";

export interface Autosave {
  /** Remembers `content` as the latest version and (re)starts the idle timer. */
  schedule(content: string): void;
  /** Saves pending content now; resolves when everything scheduled so far is written. */
  flush(): Promise<void>;
  /** true while content is scheduled but not yet written. */
  dirty: boolean;
}

/**
 * Debounced saving: `save` runs with the last scheduled content once `delayMs`
 * passed without a new `schedule`. Saves never overlap; a failed save keeps its
 * content pending (unless newer content arrived) so the next flush retries it.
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
      try {
        await saveRef.current(content);
      } catch (e) {
        if (pending.current === null) pending.current = content;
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
        // Errors leave the content pending; whoever flushes next sees them.
        flush().catch(() => {});
      }, delayMs);
    },
    [delayMs, flush],
  );

  // Never drop edits when the owner unmounts.
  useEffect(
    () => () => {
      if (pending.current !== null) flush().catch(() => {});
    },
    [flush],
  );

  return { schedule, flush, dirty };
}
