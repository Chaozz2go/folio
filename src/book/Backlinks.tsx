import { useCallback, useEffect, useState } from "react";
import { backlinks } from "../api/shelf";
import type { Backlink } from "../api/types";
import { useShelfChanged } from "../state/AppState";

interface Props {
  pageId: string;
  onOpen(bookId: string, pageId: string): void;
}

/** "Wird erwähnt in": pages that reference this page, its chapter or its book. */
export function Backlinks({ pageId, onOpen }: Props) {
  const [links, setLinks] = useState<Backlink[]>([]);

  const load = useCallback(() => {
    let cancelled = false;
    backlinks(pageId).then(
      (l) => {
        if (!cancelled) setLinks(l);
      },
      () => {
        // Only a convenience: without a result the bar simply stays hidden.
        if (!cancelled) setLinks([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pageId]);

  useEffect(() => load(), [load]);
  useShelfChanged(() => {
    load();
  });

  if (links.length === 0) return null;
  return (
    <nav className="backlinks" aria-label="Wird erwähnt in">
      <span className="backlinks-title">Wird erwähnt in</span>
      {links.map((l) => (
        <button key={l.pageId} type="button" onClick={() => onOpen(l.bookId, l.pageId)}>
          {l.label}
        </button>
      ))}
    </nav>
  );
}
