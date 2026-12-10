import { BookOpen, ChevronRight, PanelLeftOpen } from "lucide-react";
import type { Book, Chapter, Page } from "../api/types";

/** The path above an open book: Bücherregal › Regal › Buch › (Übersicht) › Kapitel › Seite. */
export function BookCrumbs({
  book,
  page,
  chapterOfPage,
  showTreeButton,
  withOverview,
  overviewTitle,
  onShowTree,
  onShelf,
  onBookStart,
  onOverview,
}: {
  book: Book | null;
  page: Page | null;
  chapterOfPage: Chapter | undefined;
  /** The chapter list is hidden: a button brings it back. */
  showTreeButton: boolean;
  /** Incident books, Akten and Hefte start with an overview. */
  withOverview: boolean;
  overviewTitle: string;
  onShowTree: () => void;
  onShelf: () => void;
  onBookStart: () => void;
  onOverview: () => void;
}) {
  return (
    <nav className="crumbs" aria-label="Pfad">
      {showTreeButton && (
        <button
          type="button"
          className="icon-btn crumbs-tree"
          aria-label="Kapitelleiste einblenden"
          title="Kapitelleiste einblenden"
          onClick={onShowTree}
        >
          <PanelLeftOpen size={17} />
        </button>
      )}
      <BookOpen size={16} strokeWidth={1.6} />
      <button type="button" onClick={onShelf} title="Zum Bücherregal">
        Bücherregal
      </button>
      {/* The standard Regal says nothing: every book without its own Regal stands there. */}
      {book?.summary.regal && book.summary.regal !== "Allgemein" && (
        <>
          <ChevronRight size={15} strokeWidth={1.6} />
          <span className="crumb" title={`Regal „${book.summary.regal}“`}>
            {book.summary.regal}
          </span>
        </>
      )}
      <ChevronRight size={15} strokeWidth={1.6} />
      <button
        type="button"
        // Incident book and Akte start with their overview, any other book with its first page.
        onClick={onBookStart}
        title={`Buch „${book?.summary.title ?? ""}“: zum Anfang`}
      >
        {book?.summary.title ?? ""}
      </button>
      {withOverview && (
        <>
          <ChevronRight size={15} strokeWidth={1.6} />
          {page ? (
            <button type="button" onClick={onOverview} title={overviewTitle}>
              Übersicht
            </button>
          ) : (
            <span className="crumb" aria-current="page">
              Übersicht
            </span>
          )}
        </>
      )}
      {/* A chapter named like its page ("Aufgaben" › "Aufgaben") would only say it twice. */}
      {page && chapterOfPage && !withOverview && chapterOfPage.title.toLowerCase() !== page.title.toLowerCase() && (
        <>
          <ChevronRight size={15} strokeWidth={1.6} />
          <span className="crumb" title={`Kapitel „${chapterOfPage.title}“`}>
            {chapterOfPage.title}
          </span>
        </>
      )}
      {page && (
        <>
          <ChevronRight size={15} strokeWidth={1.6} />
          <span className="crumb" aria-current="page">
            {page.title}
          </span>
        </>
      )}
    </nav>
  );
}
