export type PageKind = "markdown" | "pdf";

export interface BookSummary {
  id: string;
  title: string;
  color: string;
  /** Absolute path of the cover image, if any. */
  cover: string | null;
  chapterCount: number;
  pageCount: number;
  /** The shelf ("Regal") the book stands on; null = unsorted. */
  regal: string | null;
  /** Second line on the cover. */
  subtitle?: string | null;
  /** Symbol on the cover (see `BOOK_ICONS`); null = default. */
  icon?: string | null;
  /** When a page last changed (ms since 1970); null without pages. */
  modified?: number | null;
  /** Marked as a favorite (stored in buch.json). */
  favorite?: boolean;
}

export interface Page {
  id: string;
  title: string;
  kind: PageKind;
  /** When the file last changed (ms since 1970). */
  modified?: number | null;
}

export interface Chapter {
  id: string;
  title: string;
  pages: Page[];
}

export interface Book {
  summary: BookSummary;
  chapters: Chapter[];
  /** Ids of the pages with a bookmark (stored in buch.json). */
  bookmarks?: string[];
}

export interface SearchHit {
  pageId: string;
  bookId: string;
  bookTitle: string;
  chapterTitle: string;
  pageTitle: string;
  snippet: string;
  /** Char offsets [start, end) into `snippet`. */
  ranges: [number, number][];
  /** Every word was found as typed (false: some only similar, or missing). */
  exact: boolean;
  /** The query's words as found on the page (typed or similar), in query order. */
  words: string[];
}

export type LinkKind = "book" | "chapter" | "page";

/** Something a reference can point to (for the link picker). */
export interface LinkTarget {
  kind: LinkKind;
  id: string;
  /** "Buch › Kapitel › Seite". */
  label: string;
  /** Relative Markdown destination to write, e.g. `../../Buch/01%20K/02%20S.md`. */
  href: string;
}

/** Where a reference leads; `pageId` is the page to open (first page for books/chapters). */
export interface ResolvedLink {
  kind: LinkKind;
  bookId: string;
  pageId: string | null;
}

/** A page that references the open page, its chapter or its book. */
export interface Backlink {
  pageId: string;
  bookId: string;
  label: string;
}

/** An earlier version of a page. */
export interface Version {
  id: string;
  /** Unix time in milliseconds. */
  time: number;
}
