import type { Book, BookSummary } from "../api/types";
import { setFavorite } from "../api/shelf";
import type { NewBookKind } from "./NewBookDialog";

/** The dialog the shelf shows, if any. */
export type Dialog =
  | { kind: "createRegal" }
  | { kind: "new"; regal: string | null; bookKind?: NewBookKind }
  | { kind: "regal"; book: BookSummary }
  | { kind: "renameRegal"; regal: string }
  | { kind: "rename"; book: BookSummary }
  | { kind: "style"; book: BookSummary }
  | { kind: "delete"; book: BookSummary }
  | { kind: "moveArea"; book: BookSummary }
  | { kind: "export"; book: Book }
  | { kind: "shelveTeam" }
  | { kind: "removeRegal"; regal: string }
  | { kind: "removeCover"; book: BookSummary }
  | { kind: "programFolder"; chosen: string; sub: string };

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const UNSORTED = "Unsortiert";
/** "Später" on the hint to turn Regal marks into folders, per shelf. */
// New key: "Später" on the older hint (marks only) does not hide this one (every loose book).
export const REGAL_HINT_KEY = "folio.looseHint.";

export interface Group {
  regal: string | null;
  books: BookSummary[];
}

/** Shelves in display order: alphabetical, books without a shelf last. */
/** Books by Regal; `folders` adds Regale without books (empty Regal folders). */
export function groupByRegal(books: BookSummary[], folders: string[] = []): Group[] {
  const named = [...new Set([...books.flatMap((b) => (b.regal ? [b.regal] : [])), ...folders])].sort((a, b) =>
    a.localeCompare(b, "de", { sensitivity: "base" }),
  );
  const groups: Group[] = named.map((regal) => ({
    regal,
    books: books.filter((b) => b.regal === regal),
  }));
  const loose = books.filter((b) => !b.regal);
  if (loose.length > 0 || groups.length === 0) groups.push({ regal: null, books: loose });
  return groups;
}

export type SortKey = "title" | "modified" | "pages";
export const SORT_KEY = "folio.shelfSort";

export function sortBooks(books: BookSummary[], by: SortKey): BookSummary[] {
  const byTitle = (a: BookSummary, b: BookSummary) => a.title.localeCompare(b.title, "de", { sensitivity: "base", numeric: true });
  const list = [...books];
  if (by === "modified") return list.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0) || byTitle(a, b));
  if (by === "pages") return list.sort((a, b) => b.pageCount - a.pageCount || byTitle(a, b));
  return list.sort(byTitle);
}

export function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Favorites used to be kept by the app window only; moves them into the books
 * (buch.json) once, then forgets the old list.
 */
export async function migrateFavorites(shelfPath: string | null, books: BookSummary[]): Promise<BookSummary[]> {
  const key = `folio.library.${shelfPath}.favorites`;
  const old = readIds(key);
  if (old.length === 0) return books;
  let out = books;
  for (const id of old) {
    const book = out.find((b) => b.id === id);
    if (!book || book.favorite) continue;
    try {
      const updated = await setFavorite(id, true);
      if (!updated) return out;
      out = out.map((b) => (b.id === id ? updated : b));
    } catch {
      return out; // try again next time
    }
  }
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(`folio.library.${shelfPath}.recent`);
  } catch {
    // only a convenience
  }
  return out;
}

function readIds(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** The pages for one kind of book, while there is none: what it is for, and a button for the first. */
export const FIRST_OF_KIND: Record<string, { kind: "incident" | "akte" | "hefte"; text: string; button: string } | undefined> = {
  incidents: {
    kind: "incident",
    text: "Noch kein Incident-Buch. Darin bekommt jede Störung eine eigene Seite mit Nummer, Status, Priorität und Zeitlinie. Lege zuerst eins an, dann erscheinen hier die Incidents.",
    button: "Incident-Buch anlegen",
  },
  akten: {
    kind: "akte",
    text: "Noch kein Akten-Buch. Eine Akte sammelt die Dokumente eines Vorgangs und ordnet sie nach einer Dokumentliste. Lege zuerst eine an, danach ziehst du die Dateien einfach hinein.",
    button: "Akten-Buch anlegen",
  },
  hefte: {
    kind: "hefte",
    text: "Noch kein Hefte-Buch. Darin sammelst du Zeitschriften als PDF, nach Jahr geordnet und mit Titelbildern. Lege zuerst eins an, danach ziehst du die Hefte einfach hinein.",
    button: "Hefte-Buch anlegen",
  },
};
