import type { ReactNode } from "react";
import { ArrowUpDown, BookOpen, ChevronDown, FileText, Layers, LayoutGrid, List, Pencil, Plus, Search } from "lucide-react";
import type { BookSummary, TeamChange } from "../api/types";
import type { RecentPage } from "../ui/recent";
import { relativeDay, relativeTime } from "../ui/time";
import { UNSORTED, type Dialog, type Group, type SortKey } from "./shelfModel";

/** The Regale as tabs above the books: all books, each Regal, the books without one. */
export function RegalTabs({
  books,
  regale,
  hasLoose,
  regalFilter,
  onFilter,
}: {
  books: BookSummary[];
  regale: string[];
  hasLoose: boolean;
  regalFilter: string;
  onFilter: (id: string) => void;
}) {
  return (
    <div
      className="regal-tabs"
      role="tablist"
      aria-label="Regale"
      onKeyDown={(e) => {
        // One tab stop; the arrows (and Home/End) move between the Regale and show them.
        const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
        if (!keys.includes(e.key)) return;
        const all = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
        const at = all.indexOf(document.activeElement as HTMLButtonElement);
        if (at < 0) return;
        e.preventDefault();
        const next =
          e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length;
        all[next].focus();
        all[next].click();
      }}
    >
      {[
        { id: "", label: "Alle Bücher", count: books.length },
        ...regale.map((r) => ({ id: r, label: r, count: books.filter((b) => b.regal === r).length })),
        ...(hasLoose && regale.length > 0 ? [{ id: "__loose", label: UNSORTED, count: books.filter((b) => !b.regal).length }] : []),
      ].map((t) => (
        <button
          key={t.id || "__all"}
          type="button"
          role="tab"
          aria-selected={regalFilter === t.id}
          tabIndex={regalFilter === t.id ? 0 : -1}
          className={`regal-tab${regalFilter === t.id ? " active" : ""}`}
          onClick={() => onFilter(t.id)}
        >
          {t.id === "" ? <BookOpen size={16} strokeWidth={1.6} /> : <Layers size={16} strokeWidth={1.6} />}
          <span>{t.label}</span>
          <span className="regal-tab-count">{t.count}</span>
        </button>
      ))}
    </div>
  );
}

/** Search, sort order, grid or list, and the buttons for a new Regal and a new book. */
export function LibraryToolbar({
  sec,
  query,
  onQuery,
  sort,
  onSort,
  layout,
  onLayout,
  onCreateRegal,
  onNewBook,
}: {
  sec: string;
  query: string;
  onQuery: (query: string) => void;
  sort: SortKey;
  onSort: (sort: SortKey) => void;
  layout: "grid" | "list";
  onLayout: (layout: "grid" | "list") => void;
  onCreateRegal: () => void;
  onNewBook: () => void;
}) {
  return (
    <div className="lib-toolbar">
      <label className="lib-search">
        <Search size={16} strokeWidth={1.6} />
        <input
          type="search"
          aria-label="Bücher durchsuchen"
          placeholder="Bücher durchsuchen …"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </label>
      <div className="lib-toolbar-right">
        {sec !== "recent" && (
          <label className="lib-sort">
            <ArrowUpDown size={15} strokeWidth={1.6} />
            <select aria-label="Sortieren" value={sort} onChange={(e) => onSort(e.target.value as SortKey)}>
              <option value="title">Titel (A–Z)</option>
              <option value="modified">Zuletzt geändert</option>
              <option value="pages">Meiste Seiten</option>
            </select>
            <ChevronDown size={15} className="regal-select-arrow" />
          </label>
        )}
        <div className="view-toggle" role="group" aria-label="Ansicht">
          <button type="button" className="icon-btn" aria-label="Raster" aria-pressed={layout === "grid"} onClick={() => onLayout("grid")}>
            <LayoutGrid size={17} />
          </button>
          <button type="button" className="icon-btn" aria-label="Liste" aria-pressed={layout === "list"} onClick={() => onLayout("list")}>
            <List size={17} />
          </button>
        </div>
        {/* Only where the Regale are shown; in Favoriten, Akten … it would lead elsewhere. */}
        {sec === "shelf" && (
          <button type="button" className="btn-secondary" onClick={onCreateRegal}>
            <Plus size={18} /> Regal erstellen
          </button>
        )}
        <button type="button" className="btn-primary" aria-label="Neues Buch" onClick={onNewBook}>
          <Plus size={18} />
          Neues Buch
        </button>
      </div>
    </div>
  );
}

/** "Neu im Team": pages the others changed lately. */
export function TeamNews({
  changes,
  unseen,
  bookTitle,
  onOpen,
}: {
  changes: TeamChange[];
  unseen: (c: TeamChange) => boolean;
  bookTitle: (bookId: string) => string;
  onOpen: (bookId: string, pageId: string) => void;
}) {
  return (
    <section className="continue team-news" aria-label="Neu im Team">
      <h2>Neu im Team</h2>
      <div className="continue-row">
        {changes.slice(0, 6).map((c) => (
          <button
            key={`${c.pageId}-${c.user}`}
            type="button"
            className={`continue-card${unseen(c) ? " unseen" : ""}`}
            onClick={() => onOpen(c.bookId, c.pageId)}
          >
            <span className="news-avatar" aria-hidden="true">
              {c.user.slice(0, 1).toUpperCase()}
            </span>
            <span className="continue-text">
              <span className="continue-title">{c.pageTitle}</span>
              <span className="continue-meta">
                {c.user} hat {c.kind === "neu" ? "sie angelegt" : c.kind === "kommentiert" ? "sie kommentiert" : "sie geändert"} ·{" "}
                {bookTitle(c.bookId)} · {relativeTime(c.at)}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** "Weiterlesen": the last pages opened on this computer. */
export function ContinueReading({ pages, onOpen }: { pages: RecentPage[]; onOpen: (bookId: string, pageId: string) => void }) {
  return (
    <section className="continue" aria-label="Weiterlesen">
      <h2>Weiterlesen</h2>
      <div className="continue-row">
        {pages.map((p) => (
          <button key={p.pageId} type="button" className="continue-card" onClick={() => onOpen(p.bookId, p.pageId)}>
            <FileText size={18} strokeWidth={1.6} />
            <span className="continue-text">
              <span className="continue-title">{p.title}</span>
              <span className="continue-meta">
                {p.bookTitle} · {relativeDay(p.at)}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** The books by Regal, each Regal with a heading that folds it away. */
export function ShelfGroups({
  groups,
  withHeadings,
  collapsed,
  layout,
  tile,
  onToggle,
  onDialog,
}: {
  groups: Group[];
  withHeadings: boolean;
  collapsed: Set<string>;
  layout: "grid" | "list";
  tile: (b: BookSummary) => ReactNode;
  onToggle: (name: string) => void;
  onDialog: (dialog: Dialog) => void;
}) {
  return (
    <>
      {groups.map(({ regal, books: shelfBooks }) => {
        const name = regal ?? UNSORTED;
        const isCollapsed = withHeadings && collapsed.has(name);
        return (
          <section key={name} className="shelf-section" aria-label={withHeadings ? name : undefined}>
            {withHeadings && (
              <div className="shelf-section-head">
                <h2>
                  <button type="button" aria-expanded={!isCollapsed} onClick={() => onToggle(name)}>
                    <ChevronDown size={16} className={`shelf-section-arrow${isCollapsed ? " closed" : ""}`} aria-hidden="true" />
                    {name}
                    <span className="shelf-section-count">{shelfBooks.length}</span>
                  </button>
                </h2>
                {regal !== null && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Regal ${regal} umbenennen`}
                    title="Regal umbenennen"
                    onClick={() => onDialog({ kind: "renameRegal", regal })}
                  >
                    <Pencil size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={regal ? `Neues Buch in ${regal}` : "Neues Buch (kommt nach Allgemein)"}
                  title={regal ? "Neues Buch in diesem Regal" : "Neues Buch – es kommt ins Regal „Allgemein“"}
                  onClick={() => onDialog({ kind: "new", regal })}
                >
                  <Plus size={16} />
                </button>
              </div>
            )}
            {!isCollapsed && shelfBooks.length === 0 && regal !== null && (
              <div className="shelf-empty-regal">
                <span>Leeres Regal</span>
                <button type="button" aria-label={`Regal ${regal} entfernen`} onClick={() => onDialog({ kind: "removeRegal", regal })}>
                  Regal entfernen
                </button>
              </div>
            )}
            {!isCollapsed && shelfBooks.length > 0 && (
              <div className={layout === "list" ? "shelf-list" : "shelf-grid"}>{shelfBooks.map(tile)}</div>
            )}
          </section>
        );
      })}
    </>
  );
}
