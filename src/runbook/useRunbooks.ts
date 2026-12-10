import { useCallback, useEffect, useRef, useState } from "react";
import { listRunbooks } from "../api/shelf";
import type { Runbook } from "../api/types";
import { useShelfChanged } from "../state/AppState";

const CHANGED = "folio:runbooks-changed";

/** Tells every list of runbooks to load again (after marking or creating one). */
export function runbooksChanged() {
  window.dispatchEvent(new Event(CHANGED));
}

/** The runbooks of the open shelf, kept current. */
export function useRunbooks(): Runbook[] {
  const [runbooks, setRunbooks] = useState<Runbook[]>([]);
  const load = useCallback(() => {
    Promise.resolve()
      .then(() => listRunbooks())
      .then(
        (r) => setRunbooks(Array.isArray(r) ? r : []),
        () => {},
      );
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load]);
  // Pages change all the time while typing: look again a moment after the last change.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useShelfChanged(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(load, 1500);
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return runbooks;
}
