import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { listTags, search, scanShelf } from "../api/shelf";
import type { SearchHit, BookSummary, TagCount } from "../api/types";
import { useApp } from "../state/AppState";
import { conflictOpen, UnresolvedConflictError } from "../book/ConflictDialog";
import { highlight } from "./highlight";
import { requestJump } from "./jump";
import "./search.css";

const DEBOUNCE_MS = 150;
const LIMIT = 50;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Full-text search modal: opens on Ctrl/Cmd+K and on the `buchapp:open-search` window event. */
export function SearchPalette() {
  const [open, setOpen] = useState(false);
  /** What to search for right away (a click on a Schlagwort). */
  const [initial, setInitial] = useState("");
  /** Counts the openings: a tag clicked while the palette is open starts it afresh. */
  const [opened, setOpened] = useState(0);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!conflictOpen()) {
          setInitial("");
          setOpen(true);
        }
      }
    };
    const onOpen = (e: Event) => {
      if (conflictOpen()) return;
      const q = (e as CustomEvent<{ query?: string } | undefined>).detail?.query;
      setInitial(typeof q === "string" ? q : "");
      setOpened((n) => n + 1);
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("buchapp:open-search", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("buchapp:open-search", onOpen);
    };
  }, []);

  const close = useCallback(() => setOpen(false), []);
  return open ? <Palette key={opened} onClose={close} initialQuery={initial} /> : null;
}

type Mode = "content" | "akte" | "book" | "all";
const MODE_KEY = "folio.suchmodus";
/** The kind of search chosen last: who looks for one Akte after another keeps "Aktenname". */
function lastMode(): Mode {
  try {
    const m = localStorage.getItem(MODE_KEY);
    return m === "akte" || m === "book" || m === "all" ? m : "content";
  } catch {
    return "content";
  }
}

/** How many Schlagwörter the palette offers at once. */
const TAG_CHOICES = 12;

function Palette({ onClose, initialQuery = "" }: { onClose(): void; initialQuery?: string }) {
  const { openBook } = useApp();
  const [query, setQuery] = useState(initialQuery);
  /** Every Schlagwort of the shelf (offered while typing `#`). */
  const [tags, setTags] = useState<TagCount[]>([]);
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => listTags())
      .then(
        (list) => live && setTags(Array.isArray(list) ? list : []),
        () => {},
      );
    return () => {
      live = false;
    };
  }, []);
  const [mode, setModeState] = useState<Mode>(lastMode);
  const setMode = (m: Mode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      // only a convenience
    }
  };
  const catalog = useRef<Promise<BookSummary[]> | null>(null);
  const names = useCallback(async (q: string, scope: Mode): Promise<SearchHit[]> => {
    catalog.current ??= scanShelf().catch((e) => {
      catalog.current = null;
      throw e;
    });
    const normalize = (s: string) =>
      s.toLocaleLowerCase("de").replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
    const words = normalize(q)
      .split(/[,\s]+/)
      .filter(Boolean);
    return (await catalog.current)
      .filter(
        (b) =>
          (scope === "all" || (scope === "akte" ? b.kind === "akte" : b.kind !== "akte")) &&
          words.every((w) => normalize(b.title).includes(w)),
      )
      .sort((a, b) => a.title.localeCompare(b.title, "de"))
      .map((b) => ({
        pageId: "",
        bookId: b.id,
        bookTitle: b.title,
        chapterTitle: b.regal ?? "",
        pageTitle: b.kind === "akte" ? "Akte" : "Buch",
        snippet: "",
        ranges: [],
        exact: true,
        words: [],
      }));
  }, []);
  const [hits, setHits] = useState<SearchHit[]>([]);
  /** The trimmed query `hits` belong to (null: no result yet). */
  const [answered, setAnswered] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const seq = useRef(0);
  const listRef = useRef<HTMLUListElement>(null);

  const trimmed = query.trim();
  /** `#vpn` always looks at the pages' content. */
  const byTag = trimmed.startsWith("#");
  const prefix = byTag ? trimmed.slice(1).toLowerCase() : null;
  const tagChoices =
    prefix === null
      ? trimmed
        ? []
        : tags.slice(0, TAG_CHOICES)
      : tags.filter((t) => t.tag.startsWith(prefix) && t.tag !== prefix).slice(0, TAG_CHOICES);

  useEffect(() => {
    const mine = ++seq.current;
    if (!trimmed) {
      setHits([]);
      setAnswered(null);
      setError(null);
      return;
    }
    const timer = setTimeout(() => {
      const pending =
        mode === "content" || byTag
          ? search(trimmed, LIMIT)
          : mode === "all"
            ? Promise.all([names(trimmed, mode), search(trimmed, LIMIT)]).then(([a, b]) => [...a, ...b])
            : names(trimmed, mode);
      pending.then(
        (result) => {
          if (mine !== seq.current) return; // a newer query superseded this one
          setHits(result);
          setAnswered(trimmed);
          setError(null);
          setSelected(0);
        },
        (e) => {
          if (mine !== seq.current) return;
          setHits([]);
          setAnswered(null);
          setError(`Suche fehlgeschlagen: ${errText(e)}`);
        },
      );
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmed, mode, names, byTag]);

  useEffect(() => {
    const el = listRef.current?.querySelectorAll('[role="option"]')[selected];
    if (el instanceof HTMLElement) el.scrollIntoView?.({ block: "nearest" });
  }, [selected, hits]);

  function pick(hit: SearchHit) {
    // Leaving the page now would bypass the conflict decision (and could overwrite a version).
    if (conflictOpen()) {
      setError(new UnresolvedConflictError().message);
      return;
    }
    onClose();
    // The words as they are on the page (a typo in the query is not there).
    if (hit.pageId) requestJump(hit.pageId, hit.words.length > 0 ? hit.words.join(" ") : trimmed);
    openBook(hit.bookId, hit.pageId || null);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown" && hits.length > 0) {
      e.preventDefault();
      setSelected((s) => (s + 1) % hits.length);
    } else if (e.key === "ArrowUp" && hits.length > 0) {
      e.preventDefault();
      setSelected((s) => (s - 1 + hits.length) % hits.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = hits[selected];
      if (hit) pick(hit);
    }
  }

  return (
    <div className="search-overlay" onMouseDown={onClose}>
      <div className="search-palette" role="dialog" aria-label="Suche" onMouseDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          placeholder="Alles durchsuchen…"
          aria-label="Suchbegriff"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="search-modes" role="group" aria-label="Suchmodus">
          {(
            [
              ["all", "Alle"],
              ["akte", "Aktenname"],
              ["book", "Buchtitel"],
              ["content", "Inhalt"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => {
                ++seq.current;
                setHits([]);
                setAnswered(null);
                setSelected(0);
                setError(null);
                setMode(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {tagChoices.length > 0 && (
          <div className="search-tags" role="group" aria-label="Schlagwörter">
            {!trimmed && <span>Schlagwörter:</span>}
            {tagChoices.map((t) => (
              <button
                key={t.tag}
                type="button"
                onClick={() => setQuery(`#${t.tag}`)}
                title={`${t.pages} ${t.pages === 1 ? "Seite" : "Seiten"}`}
              >
                #{t.tag} <small>{t.pages}</small>
              </button>
            ))}
          </div>
        )}
        {error && (
          <p className="search-error" role="alert">
            {error}
          </p>
        )}
        {!error && answered !== null && answered === trimmed && hits.length === 0 && (
          <p className="search-empty">Keine Treffer für „{answered}“</p>
        )}
        {hits.length > 0 && (
          <ul className="search-results" role="listbox" ref={listRef}>
            {hits.map((hit, i) => [
              !hit.exact && (i === 0 || hits[i - 1].exact) && (
                <li key="similar" className="search-group" role="presentation">
                  Ähnliche Treffer
                </li>
              ),
              <li
                key={hit.pageId || `book:${hit.bookId}`}
                className="search-hit"
                role="option"
                aria-selected={i === selected}
                onMouseEnter={() => setSelected(i)}
                onClick={() => pick(hit)}
              >
                <div className="search-hit-path">
                  {hit.pageId ? `${hit.bookTitle} › ${hit.chapterTitle} › ${hit.pageTitle}` : hit.bookTitle}
                </div>
                <div className="search-hit-snippet">
                  {hit.pageId ? highlight(hit.snippet, hit.ranges) : [hit.chapterTitle, hit.pageTitle].filter(Boolean).join(" · ")}
                </div>
              </li>,
            ])}
          </ul>
        )}
      </div>
    </div>
  );
}
