export type PageKind = "markdown" | "pdf";

export interface BookSummary {
  id: string;
  title: string;
  color: string;
  /** Absolute path of the cover image, if any. */
  cover: string | null;
  chapterCount: number;
  pageCount: number;
}

export interface Page {
  id: string;
  title: string;
  kind: PageKind;
}

export interface Chapter {
  id: string;
  title: string;
  pages: Page[];
}

export interface Book {
  summary: BookSummary;
  chapters: Chapter[];
}
