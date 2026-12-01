import { useCallback, useEffect, useState } from "react";
import { ExternalLink, FileText } from "lucide-react";
import { backlinks } from "../api/shelf";
import type { Backlink } from "../api/types";
import { useShelfChanged } from "../state/AppState";

interface Props {
  pageId: string;
  onOpen(bookId: string, pageId: string): void;
  /** Hides the heading (the panel's tab already says what it is). */
  bare?: boolean;
}

/** Backlinks: pages that reference this page, its chapter or its book (side panel). */
export function Backlinks({ pageId, onOpen, bare = false }: Props) {
  const [links, setLinks] = useState<Backlink[]>([]);

  const load = useCallback(() => {
    let cancelled = false;
    backlinks(pageId).then(
      (l) => {
        if (!cancelled) setLinks(l);
      },
      () => {
        // Only a convenience: without a result the list simply stays empty.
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

  return (
    <nav className="panel-links" aria-label="Wird erwähnt in">
      {!bare && <h3>Backlinks ({links.length})</h3>}
      {links.length === 0 && <p className="panel-empty">Keine andere Seite verweist hierher.</p>}
      {links.map((l) => (
        <button key={l.pageId} type="button" title={l.label} onClick={() => onOpen(l.bookId, l.pageId)}>
          <FileText size={15} strokeWidth={1.6} />
          <span>{l.label}</span>
          <ExternalLink size={14} strokeWidth={1.6} className="panel-link-go" />
        </button>
      ))}
    </nav>
  );
}
