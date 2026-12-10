/**
 * Where the reader stopped in a PDF or EPUB: per person and computer (localStorage), never in
 * the book, so readers of a shared book do not move each other's place.
 */
export interface Position {
  /** PDF: the page shown (0-based). */
  page?: number;
  /** EPUB: the place in the text (CFI). */
  cfi?: string;
  /** How far along, 0 … 1. */
  fraction: number;
}

/** The page's place without order numbers: it stays when a page is put before it or a new year comes. */
const steady = (pageId: string) =>
  pageId
    .split("/")
    .map((part) => part.replace(/^\d+ /, ""))
    .join("/");
const key = (shelf: string, pageId: string) => "folio.lesestand." + JSON.stringify([shelf, steady(pageId)]);

export function savePosition(shelf: string, pageId: string, pos: Position): void {
  try {
    localStorage.setItem(key(shelf, pageId), JSON.stringify(pos));
  } catch {
    // only a convenience
  }
}

export function loadPosition(shelf: string, pageId: string): Position | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key(shelf, pageId)) ?? "null");
    if (!v || typeof v !== "object") return null;
    const p = v as Record<string, unknown>;
    const fraction = typeof p.fraction === "number" && isFinite(p.fraction) ? Math.min(1, Math.max(0, p.fraction)) : 0;
    return {
      fraction,
      ...(typeof p.page === "number" && p.page >= 0 ? { page: Math.floor(p.page) } : {}),
      ...(typeof p.cfi === "string" ? { cfi: p.cfi } : {}),
    };
  } catch {
    return null;
  }
}
