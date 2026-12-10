import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { Book } from "../api/types";
import { setBookmark } from "../api/shelf";
import { allPages, errText } from "./bookViewUtil";

/** Bookmarks live in the book's buch.json and follow their pages through renames. */
export function useBookmarks(
  book: Book | null,
  setBook: Dispatch<SetStateAction<Book | null>>,
  bookIdRef: RefObject<string>,
  shelfPath: string | null,
  bookId: string,
  setError: (message: string) => void,
) {
  const bookmarks = book?.bookmarks ?? [];
  const setBookmarks = (ids: string[]) => setBook((b) => (b && b.summary.id === bookIdRef.current ? { ...b, bookmarks: ids } : b));
  function toggleBookmark(id: string) {
    const on = !bookmarks.includes(id);
    const before = bookmarks;
    setBookmarks(on ? [...bookmarks, id] : bookmarks.filter((x) => x !== id));
    setBookmark(id, on).then(setBookmarks, (e) => {
      setBookmarks(before);
      setError(`Lesezeichen konnte nicht gespeichert werden: ${errText(e)}`);
    });
  }
  // Bookmarks used to be kept by the app window only: move them into the book once.
  const legacyKey = "folio.bookmarks." + JSON.stringify([shelfPath, bookId]);
  useEffect(() => {
    if (!book) return;
    let old: string[];
    try {
      const v: unknown = JSON.parse(localStorage.getItem(legacyKey) ?? "[]");
      old = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return;
    }
    if (old.length === 0) return;
    const pages = new Set(allPages(book).map((p) => p.id));
    const todo = old.filter((id) => pages.has(id) && !(book.bookmarks ?? []).includes(id));
    void (async () => {
      for (const id of todo) {
        try {
          setBookmarks(await setBookmark(id, true));
        } catch {
          return; // try again next time
        }
      }
      try {
        localStorage.removeItem(legacyKey);
      } catch {
        // only a convenience
      }
    })();
    // Once per loaded book.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.summary.id, legacyKey]);
  return { bookmarks, toggleBookmark };
}
