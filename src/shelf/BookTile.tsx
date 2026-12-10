import { Bookmark, CalendarDays, FileText, Lock, MoreHorizontal } from "lucide-react";
import type { BookSummary, TeamChange } from "../api/types";
import { relativeDay } from "../ui/time";
import { BookCover } from "./BookCover";

/** One book on the shelf: its cover (or a line in the list), the favourite mark and its menu button. */
export function BookTile({
  b,
  fav,
  layout,
  coverStamp,
  lastOpened,
  news,
  onOpen,
  onMenu,
  onMenuAt,
  onToggleFavorite,
}: {
  b: BookSummary;
  fav: boolean;
  layout: "grid" | "list";
  coverStamp: number | undefined;
  /** The book opened from the shelf last. */
  lastOpened: boolean;
  /** What the others changed in it since my last visit. */
  news: TeamChange[];
  onOpen: () => void;
  /** The menu at a point (right click). */
  onMenu: (x: number, y: number) => void;
  /** The menu below a button. */
  onMenuAt: (el: HTMLElement) => void;
  onToggleFavorite: () => void;
}) {
  return (
    <div className="shelf-slot">
      <button
        type="button"
        className={`shelf-book${lastOpened ? " last-opened" : ""}`}
        data-book-id={b.id}
        onClick={onOpen}
        onContextMenu={(e) => {
          e.preventDefault();
          onMenu(e.clientX, e.clientY);
        }}
      >
        <span className="shelf-book-cover">
          <BookCover book={b} size={layout === "list" ? "mini" : "large"} version={coverStamp} favorite={fav} />
        </span>
        {layout === "grid" && <span className="shelf-plank" aria-hidden="true" />}
        <span className="shelf-book-text">
          <span className="folio-book-caption">
            {b.title}
            {news.length > 0 && (
              <span
                className="news-dot"
                role="img"
                aria-label="Neu seit deinem letzten Besuch"
                title={`Neu seit deinem letzten Besuch: ${[...new Set(news.map((c) => c.pageTitle))].join(", ")}`}
              />
            )}
          </span>
          {layout === "list" && b.subtitle && <span className="shelf-book-sub">{b.subtitle}</span>}
          <span className="folio-book-meta">
            {b.locked && (
              <span className="book-locked" role="img" aria-label="Gesperrt" title="Gesperrt: Änderungen nur nach Nachfrage">
                <Lock size={13} strokeWidth={1.8} />
              </span>
            )}
            {b.kind === "incident" && b.openIncidents != null ? (
              <span className={`open-badge${b.openIncidents === 0 ? " none" : ""}`}>
                {b.openIncidents === 0 ? "alles gelöst" : `${b.openIncidents} offen`}
              </span>
            ) : (
              <span>
                <FileText size={13} strokeWidth={1.6} />
                {b.pageCount === 1 ? "1 Seite" : `${b.pageCount} Seiten`}
              </span>
            )}
            {b.modified ? (
              <span title={new Date(b.modified).toLocaleString("de-DE")}>
                <CalendarDays size={13} strokeWidth={1.6} />
                Zuletzt: {relativeDay(b.modified)}
              </span>
            ) : null}
          </span>
        </span>
      </button>
      <button
        type="button"
        className={`cover-fav${fav ? " on" : ""}`}
        aria-label={fav ? "Aus Favoriten entfernen" : "Zu Favoriten hinzufügen"}
        aria-pressed={fav}
        title={fav ? "Aus Favoriten entfernen" : "Zu Favoriten hinzufügen"}
        onClick={onToggleFavorite}
      >
        <Bookmark size={16} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className="icon-btn shelf-more"
        aria-label={`Aktionen für ${b.title}`}
        title="Weitere Aktionen"
        onClick={(e) => onMenuAt(e.currentTarget)}
      >
        <MoreHorizontal size={18} />
      </button>
    </div>
  );
}
