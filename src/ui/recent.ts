/** The pages opened last on this computer, for "Weiterlesen" on the shelf. */
export interface RecentPage {
  pageId: string;
  bookId: string;
  title: string;
  bookTitle: string;
  /** When it was opened (ms). */
  at: number;
}

const KEY = (shelf: string | null) => `folio.recentPages.${shelf}`;
const MAX = 12;

export function recentPages(shelf: string | null): RecentPage[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY(shelf)) ?? "[]");
    return Array.isArray(v) ? v.filter((p): p is RecentPage => !!p && typeof p.pageId === "string") : [];
  } catch {
    return [];
  }
}

/** Notes that `page` was opened (it moves to the front). */
export function rememberPage(shelf: string | null, page: Omit<RecentPage, "at">) {
  const list = [{ ...page, at: Date.now() }, ...recentPages(shelf).filter((p) => p.pageId !== page.pageId)].slice(0, MAX);
  try {
    localStorage.setItem(KEY(shelf), JSON.stringify(list));
  } catch {
    // only a convenience
  }
}

/** Where a book's last opened page is remembered on this computer. */
export const lastPageKey = (shelf: string | null, bookId: string) => "folio.lastPage." + JSON.stringify([shelf, bookId]);

/** A book moved (into or out of a Regal): its recent pages and its last page follow it. */
export function forwardRecent(shelf: string | null, oldBookId: string, newBookId: string) {
  if (oldBookId === newBookId) return;
  const below = `${oldBookId}/`;
  try {
    const last = localStorage.getItem(lastPageKey(shelf, oldBookId));
    if (last?.startsWith(below)) localStorage.setItem(lastPageKey(shelf, newBookId), `${newBookId}/${last.slice(below.length)}`);
    localStorage.removeItem(lastPageKey(shelf, oldBookId));
  } catch {
    // only a convenience
  }
  const list = recentPages(shelf).map((p) =>
    p.bookId === oldBookId && p.pageId.startsWith(below)
      ? { ...p, bookId: newBookId, pageId: `${newBookId}/${p.pageId.slice(below.length)}` }
      : p,
  );
  try {
    localStorage.setItem(KEY(shelf), JSON.stringify(list));
  } catch {
    // only a convenience
  }
}

/** "Notiz 01.12.2026 15.20" – the title of a quick note. */
export function noteTitle(now = new Date()): string {
  const d = now.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
  return `Notizen ${d}`;
}

/** The time a click on "Notiz" adds to the day's note as a heading ("09:05"). */
export function noteTime(now = new Date()): string {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}
