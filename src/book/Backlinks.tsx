import { useCallback, useEffect, useState } from "react";
import { ExternalLink, FileText } from "lucide-react";
import { backlinks } from "../api/shelf";
import type { Backlink } from "../api/types";
import { useShelfChanged } from "../state/AppState";

interface Props {
  pageId: string;
  onOpen(bookId: string, pageId: string): void;
  /** As a list in the page panel, with a heading and count; empty shows a note. */
  variant?: "bar" | "panel";
  /** Hides the heading (the panel's tab already says what it is). */
  bare?: boolean;
}

/** "Wird erwähnt in": pages that reference this page, its chapter or its book. */
export function Backlinks({ pageId, onOpen, variant = "bar", bare = false }: Props) {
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

  if (variant === "panel") {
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
