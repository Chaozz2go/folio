/** When the user last had a book open (per shelf, on this computer), for "Was ist neu?". */
const key = (shelf: string | null, bookId: string) => `folio.visited.${shelf}.${bookId}`;

export function lastVisit(shelf: string | null, bookId: string): number {
  try {
    return Number(localStorage.getItem(key(shelf, bookId)) ?? 0) || 0;
  } catch {
    return 0;
  }
}

export function markVisited(shelf: string | null, bookId: string, at = Date.now()) {
  try {
    localStorage.setItem(key(shelf, bookId), String(at));
  } catch {
    // only a convenience
  }
}
