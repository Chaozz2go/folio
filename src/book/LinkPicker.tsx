import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { linkTargets } from "../api/shelf";
import type { LinkKind, LinkTarget } from "../api/types";
import "../search/search.css";

const KIND_ICON: Record<LinkKind, string> = { book: "📕", chapter: "📂", page: "📄" };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Props {
  /** The page the reference goes on (its destinations are relative to it). */
  fromPageId: string;
  onPick(target: LinkTarget): void;
  onClose(): void;
}

/** Modal list of every book, chapter and page to reference; filters by all words typed. */
export function LinkPicker({ fromPageId, onPick, onClose }: Props) {
  const [targets, setTargets] = useState<LinkTarget[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;
    linkTargets(fromPageId).then(
      (t) => {
        if (!cancelled) setTargets(t);
      },
      (e) => {
        if (!cancelled) setError(`Ziele konnten nicht geladen werden: ${errText(e)}`);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return (targets ?? []).filter((t) => words.every((w) => t.label.toLowerCase().includes(w)));
  }, [targets, query]);

  useEffect(() => setSelected(0), [query]);
  useEffect(() => {
    const el = listRef.current?.children[selected];
    if (el instanceof HTMLElement) el.scrollIntoView?.({ block: "nearest" });
  }, [selected, shown]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown" && shown.length > 0) {
      e.preventDefault();
      setSelected((s) => (s + 1) % shown.length);
    } else if (e.key === "ArrowUp" && shown.length > 0) {
      e.preventDefault();
      setSelected((s) => (s - 1 + shown.length) % shown.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const t = shown[selected];
      if (t) onPick(t);
    }
  }

  return (
    <div className="search-overlay" onMouseDown={onClose}>
      <div
        className="search-palette"
        role="dialog"
        aria-label="Verweis einfügen"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          placeholder="Buch, Kapitel oder Seite suchen…"
          aria-label="Verweis-Ziel suchen"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {error && (
          <p className="search-error" role="alert">
            {error}
          </p>
        )}
        {targets && shown.length === 0 && <p className="search-empty">Nichts gefunden</p>}
        {shown.length > 0 && (
          <ul className="search-results" role="listbox" ref={listRef}>
            {shown.map((t, i) => (
              <li
                key={t.id}
                className="search-hit"
                role="option"
                aria-selected={i === selected}
                onMouseEnter={() => setSelected(i)}
                onClick={() => onPick(t)}
              >
                <div className="search-hit-path">
                  <span aria-hidden="true">{KIND_ICON[t.kind]} </span>
                  {t.label}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
