import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useApp, useShelfChanged } from "../state/AppState";
import {
  backupNow,
  bookAbsPath,
  createBook,
  createIncidentBook,
  createLogbook,
  createHefte,
  setBookBackup,
  setBookLocked,
  createAkte,
  listDocLists,
  teamChanges,
  moveBookToArea,
  openBackups,
  deleteEntry,
  loadBook,
  removeCover,
  renameRegal,
  createRegal,
  listRegale,
  removeRegal,
  shelveLoose,
  scanShelf,
  setRegal,
  createGuideBook,
  setBookStyle,
  setCover,
  setFavorite,
  updateBook,
  shelfFolderSuggestion,
} from "../api/shelf";
import type { Book, BookSummary, DocList } from "../api/types";
import { ExportDialog } from "../export/ExportDialog";
import { libraryChanged } from "../ui/libraryChanged";
import { BinPage } from "./BinPage";
import { LogbookOverview } from "../logbook/LogbookOverview";
import { HomePage } from "./HomePage";
import { TeamPage } from "./TeamPage";
import { IncidentsOverview } from "../incident/IncidentsOverview";
import { BookCover } from "./BookCover";
import { BookMenu } from "./BookMenu";
import { NewBookDialog, type NewBookKind } from "./NewBookDialog";
import { RegalDialog } from "./RegalDialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { runBackgroundExtraction } from "../pdf/backgroundExtract";
import {
  Bookmark,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Clock,
  FileText,
  FolderTree,
  Layers,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Star,
  ArrowUpDown,
  Search,
  FolderOpen,
  Newspaper,
  TriangleAlert,
  Lock,
} from "lucide-react";
import { BookStyleDialog } from "./BookStyleDialog";
import { relativeDay, relativeTime } from "../ui/time";
import { forwardRecent, recentPages } from "../ui/recent";
import { lastVisit } from "../team/visits";
import type { TeamChange } from "../api/types";
import { readFlag, writeFlag } from "../ui/prefs";
import { useOfferUndo } from "../ui/Undo";

export { relativeDay };
import { BackupsPage, LibraryHeader, SettingsPage, TemplatesPage } from "./LibraryPages";
import { TasksPage } from "./TasksPage";
import { backupChanged } from "../ui/backupWatch";
import "./shelf.css";

type Dialog =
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

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const UNSORTED = "Unsortiert";
/** "Später" on the hint to turn Regal marks into folders, per shelf. */
// New key: "Später" on the older hint (marks only) does not hide this one (every loose book).
const REGAL_HINT_KEY = "folio.looseHint.";

interface Group {
  regal: string | null;
  books: BookSummary[];
}

/** Shelves in display order: alphabetical, books without a shelf last. */
/** Books by Regal; `folders` adds Regale without books (empty Regal folders). */
function groupByRegal(books: BookSummary[], folders: string[] = []): Group[] {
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

type SortKey = "title" | "modified" | "pages";
const SORT_KEY = "folio.shelfSort";

function sortBooks(books: BookSummary[], by: SortKey): BookSummary[] {
  const byTitle = (a: BookSummary, b: BookSummary) => a.title.localeCompare(b.title, "de", { sensitivity: "base", numeric: true });
  const list = [...books];
  if (by === "modified") return list.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0) || byTitle(a, b));
  if (by === "pages") return list.sort((a, b) => b.pageCount - a.pageCount || byTitle(a, b));
  return list.sort(byTitle);
}

function readPref(key: string): string | null {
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
async function migrateFavorites(shelfPath: string | null, books: BookSummary[]): Promise<BookSummary[]> {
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

/** Where each part of the shelf was left, for this session: back from a book, it is as it was. */
interface Place {
  filter: string;
  query: string;
  collapsed: string[];
  scroll: number;
}
const places = new Map<string, Place>();
/** The book opened from the shelf last: marked and focused on the way back. */
let lastOpened: string | null = null;
/** Forgets every place (tests; another shelf folder starts fresh by its key anyway). */
export function forgetShelfPlaces() {
  places.clear();
  lastOpened = null;
}

/** The pages for one kind of book, while there is none: what it is for, and a button for the first. */
const FIRST_OF_KIND: Record<string, { kind: "incident" | "akte" | "hefte"; text: string; button: string } | undefined> = {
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

export function ShelfView() {
  const { shelfPath, openBook, setShelfPath, view, team, forwardTabs, closeBookTabs } = useApp();
  /** A book's folder moved: recent pages and open tabs follow it. */
  const bookMoved = (from: string, to: string) => {
    forwardRecent(shelfPath, from, to);
    forwardTabs?.(from, to);
  };
  const section = view.kind === "shelf" ? (view.section ?? "shelf") : "shelf";
  const placeKey = `${shelfPath}|${team?.area ?? ""}|${section}`;
  const [filter, setFilter] = useState<string>(() => places.get(placeKey)?.filter ?? "");
  const [query, setQuery] = useState(() => places.get(placeKey)?.query ?? "");
  const [sort, setSort] = useState<SortKey>(() => {
    const v = readPref(SORT_KEY);
    return v === "modified" || v === "pages" ? v : "title";
  });
  const chooseSort = (v: SortKey) => {
    setSort(v);
    try {
      localStorage.setItem(SORT_KEY, v);
    } catch {
      // only a convenience
    }
  };
  const [layout, setLayoutState] = useState<"grid" | "list">(() => (readPref("folio.shelfLayout") === "list" ? "list" : "grid"));
  const setLayout = (l: "grid" | "list") => {
    setLayoutState(l);
    try {
      localStorage.setItem("folio.shelfLayout", l);
    } catch {
      // only a convenience
    }
  };
  const visitBook = (id: string) => {
    lastOpened = id;
    openBook(id);
  };
  const offerUndo = useOfferUndo();
  const [books, setBooks] = useState<BookSummary[]>([]);
  // Once the books are there: the old scroll position, and the book just closed has the focus.
  const placeBack = useRef(false);
  useEffect(() => {
    if (placeBack.current || books.length === 0) return;
    placeBack.current = true;
    const el = scrollRef.current;
    if (el && scrollTop.current) el.scrollTop = scrollTop.current;
    if (lastOpened) {
      const btn = el?.querySelector<HTMLElement>(`[data-book-id="${CSS.escape(lastOpened)}"]`);
      btn?.focus({ preventScroll: !!scrollTop.current });
    }
  }, [books]);
  // Folio's own changes (favourite, new, renamed, deleted) reach no watcher: tell the navigation.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const sig = books.map((b) => `${b.id}|${b.title}|${b.color}|${b.favorite ? 1 : 0}|${b.pageCount}`).join("\n");
    if (shown.current !== null && shown.current !== sig) libraryChanged();
    shown.current = sig;
  }, [books]);
  /** The Regal folders of the shelf (also empty ones). */
  const [regalFolders, setRegalFolders] = useState<string[]>([]);
  const [regalHintOff, setRegalHintOff] = useState(() => readFlag(REGAL_HINT_KEY + shelfPath));
  // Favorites live in each book's buch.json, so they travel with the shelf.
  const favorites = books.filter((b) => b.favorite).map((b) => b.id);
  function toggleFavorite(id: string) {
    const on = !favorites.includes(id);
    setBooks((bs) => bs.map((b) => (b.id === id ? { ...b, favorite: on } : b)));
    setFavorite(id, on).then(
      (updated) => replaceBook(id, updated),
      (e) => {
        setBooks((bs) => bs.map((b) => (b.id === id ? { ...b, favorite: !on } : b)));
        setError(`Favorit konnte nicht gespeichert werden: ${errText(e)}`);
      },
    );
  }
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ book: BookSummary; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  /** Document lists, for choosing one for a new Akte. */
  const [docLists, setDocLists] = useState<DocList[]>([]);
  useEffect(() => {
    if (dialog?.kind !== "new") return;
    Promise.resolve()
      .then(() => listDocLists())
      .then(
        (l) => setDocLists(Array.isArray(l) ? l : []),
        () => setDocLists([]),
      );
  }, [dialog?.kind]);
  const [coverStamp, setCoverStamp] = useState<number | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  // Folio started afresh after a backup was put back.
  useEffect(() => {
    try {
      const note = sessionStorage.getItem("folio.restored");
      if (note) {
        sessionStorage.removeItem("folio.restored");
        setNotice(note === "1" ? "Sicherung eingespielt. Der Stand davor liegt als „… vor Wiederherstellung“ im Backup-Ordner." : note);
      }
    } catch {
      // only a note
    }
  }, []);
  const [backingUp, setBackingUp] = useState(false);
  /** Shelves folded away by the user (for this session). */
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(places.get(placeKey)?.collapsed ?? []));
  // Kept as it changes, so leaving for a book (the view goes) loses nothing.
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollTop = useRef(places.get(placeKey)?.scroll ?? 0);
  // Another part of the shelf (Akten, Hefte …): its own place.
  const shownKey = useRef(placeKey);
  useEffect(() => {
    // Just switched: these states still belong to the part before (the switch below sets them).
    if (shownKey.current !== placeKey) return;
    places.set(placeKey, { filter, query, collapsed: [...collapsed], scroll: scrollTop.current });
  }, [placeKey, filter, query, collapsed]);
  useEffect(() => {
    if (shownKey.current === placeKey) return;
    // Where the part before was left (its scroll was kept as it went).
    shownKey.current = placeKey;
    const p = places.get(placeKey);
    setFilter(p?.filter ?? "");
    setQuery(p?.query ?? "");
    setCollapsed(new Set(p?.collapsed ?? []));
    scrollTop.current = p?.scroll ?? 0;
    if (scrollRef.current) scrollRef.current.scrollTop = scrollTop.current;
  }, [placeKey]);

  function toggleShelf(name: string) {
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  const refresh = useCallback(async () => {
    try {
      // (A new shelf gets its introduction book from the backend when Folio opens it.)
      const found = await scanShelf();
      setBooks(await migrateFavorites(shelfPath, found));
      const folders = await Promise.resolve()
        .then(() => listRegale())
        .catch(() => []);
      setRegalFolders(Array.isArray(folders) ? folders : []);
    } catch (e) {
      setError(errText(e));
    }
  }, [shelfPath]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useShelfChanged(() => void refresh());

  /** Runs an API action and shows its error in the banner. */
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setError(errText(e));
    }
  }

  const replaceBook = (oldId: string, updated: BookSummary) => setBooks((bs) => bs.map((b) => (b.id === oldId ? updated : b)));

  async function changeFolder() {
    await run(async () => {
      const chosen = await open({ directory: true });
      if (typeof chosen !== "string") return;
      // Folio's own (portable) program folder: better a subfolder of it.
      const sub = await Promise.resolve()
        .then(() => shelfFolderSuggestion(chosen))
        .catch(() => null);
      if (sub) return setDialog({ kind: "programFolder", chosen, sub });
      setFilter("");
      await setShelfPath(chosen);
    });
  }

  async function changeCover(book: BookSummary) {
    await run(async () => {
      const chosen = await open({
        filters: [{ name: "Bilder", extensions: ["jpg", "jpeg", "png", "webp"] }],
      });
      if (typeof chosen !== "string") return;
      const updated = await setCover(book.id, chosen);
      setCoverStamp(Date.now());
      replaceBook(book.id, updated);
    });
  }

  async function backup() {
    setBackingUp(true);
    try {
      const zip = await backupNow();
      backupChanged();
      setNotice(`Gesichert: ${zip.split(/[\\/]/).pop()}`);
    } catch (e) {
      setError(`Sicherung fehlgeschlagen: ${errText(e)}`);
    } finally {
      setBackingUp(false);
    }
  }

  const menuBook = menu?.book;
  const regale = groupByRegal(books, regalFolders).flatMap((g) => (g.regal ? [g.regal] : []));
  const hasLoose = books.some((b) => !b.regal);
  // A shelf that vanished (renamed elsewhere, last book moved) falls back to "all".
  const regalFilter = filter && (filter === "__loose" ? hasLoose : regale.includes(filter)) ? filter : "";

  const sectionBooks =
    section === "favorites"
      ? books.filter((b) => favorites.includes(b.id))
      : section === "recent"
        ? books.filter((b) => b.modified).sort((x, y) => (y.modified ?? 0) - (x.modified ?? 0))
        : section === "incidents" || section === "akten" || section === "hefte"
          ? books.filter((b) => b.kind === (section === "incidents" ? "incident" : section === "akten" ? "akte" : "hefte"))
          : books;
  const needle = query.trim().toLowerCase();
  const found = needle ? sectionBooks.filter((b) => `${b.title}\n${b.subtitle ?? ""}`.toLowerCase().includes(needle)) : sectionBooks;
  // "Zuletzt bearbeitet" keeps its own order (newest first).
  const visibleBooks = section === "recent" ? found : sortBooks(found, sort);
  const groups: Group[] =
    section !== "shelf"
      ? [{ regal: null, books: visibleBooks }]
      : // While searching, a Regal without hits is not "empty" (and must not offer to be removed).
        groupByRegal(visibleBooks, needle ? [] : regalFolders).filter(
          (g) => (!regalFilter || (g.regal ?? "__loose") === regalFilter) && (!needle || g.books.length > 0),
        );
  const shownCount = groups.reduce((n, g) => n + g.books.length, 0);
  const withHeadings = section === "shelf" && !regalFilter && groups.some((g) => g.regal !== null);

  const openMenuAt = (book: BookSummary, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setMenu({ book, x: Math.min(r.left, window.innerWidth - 240), y: r.bottom + 4 });
  };

  const tile = (b: BookSummary) => {
    const fav = favorites.includes(b.id);
    return (
      <div className="shelf-slot" key={b.id}>
        <button
          type="button"
          className={`shelf-book${b.id === lastOpened ? " last-opened" : ""}`}
          data-book-id={b.id}
          onClick={() => visitBook(b.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ book: b, x: e.clientX, y: e.clientY });
          }}
        >
          <span className="shelf-book-cover">
            <BookCover book={b} size={layout === "list" ? "mini" : "large"} version={coverStamp} favorite={fav} />
          </span>
          {layout === "grid" && <span className="shelf-plank" aria-hidden="true" />}
          <span className="shelf-book-text">
            <span className="folio-book-caption">
              {b.title}
              {newsFor(b.id).length > 0 && (
                <span
                  className="news-dot"
                  role="img"
                  aria-label="Neu seit deinem letzten Besuch"
                  title={`Neu seit deinem letzten Besuch: ${[...new Set(newsFor(b.id).map((c) => c.pageTitle))].join(", ")}`}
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
          onClick={() => toggleFavorite(b.id)}
        >
          <Bookmark size={16} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="icon-btn shelf-more"
          aria-label={`Aktionen für ${b.title}`}
          title="Weitere Aktionen"
          onClick={(e) => openMenuAt(b, e.currentTarget)}
        >
          <MoreHorizontal size={18} />
        </button>
      </div>
    );
  };

  // "Was ist neu?" in the team's shelf: pages the others changed lately.
  const [changes, setChanges] = useState<TeamChange[]>([]);
  const loadChanges = useCallback(() => {
    if (team?.area !== "team") {
      setChanges([]);
      return;
    }
    teamChanges(7).then(setChanges, () => setChanges([]));
  }, [team?.area]);
  useEffect(loadChanges, [loadChanges, shelfPath]);
  useShelfChanged(() => loadChanges());
  const unseen = (c: TeamChange) => c.at > lastVisit(shelfPath, c.bookId);
  const newsFor = (bookId: string) => changes.filter((c) => c.bookId === bookId && unseen(c));
  const bookTitle = (id: string) => books.find((b) => b.id === id)?.title ?? id;

  // The last pages opened on this computer, of books that are still there.
  const continueWith = recentPages(shelfPath)
    .filter((p) => books.some((b) => b.id === p.bookId))
    .slice(0, 4);

  const headerFor = {
    shelf:
      team?.area === "team"
        ? ["Team-Regal", "Gemeinsame Bücher aller im Team. Wer eine Seite bearbeitet, sperrt sie so lange für die anderen."]
        : ["Bücherregal", "Deine digitale Bibliothek – Bücher, Kapitel und Notizen an einem Ort."],
    recent: ["Zuletzt bearbeitet", "Die Bücher, in denen zuletzt etwas geändert wurde."],
    favorites: ["Favoriten", "Deine markierten Bücher. Markieren: Lesezeichen oben rechts auf dem Einband."],
    incidents: ["Incidents", "Deine Incident-Bücher: Störungen erfassen, verfolgen und nachbereiten."],
    akten: ["Akten", "Deine Akten-Bücher: Unterlagen geordnet nach Dokumentliste."],
    hefte: ["Hefte", "Zeitschriften und E-Books, nach Jahr mit Titelbildern."],
  };

  const library = (sec: "shelf" | "recent" | "favorites" | "incidents" | "akten" | "hefte") => (
    <>
      <LibraryHeader
        icon={
          sec === "recent" ? (
            <Clock size={30} strokeWidth={1.4} />
          ) : sec === "favorites" ? (
            <Star size={30} strokeWidth={1.4} />
          ) : sec === "incidents" ? (
            <TriangleAlert size={30} strokeWidth={1.4} />
          ) : sec === "akten" ? (
            <FolderOpen size={30} strokeWidth={1.4} />
          ) : sec === "hefte" ? (
            <Newspaper size={30} strokeWidth={1.4} />
          ) : (
            <BookOpen size={32} strokeWidth={1.4} />
          )
        }
        title={headerFor[sec][0]}
        subtitle={headerFor[sec][1]}
      />
      {sec === "shelf" && regale.length > 0 && (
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
              onClick={() => setFilter(t.id)}
            >
              {t.id === "" ? <BookOpen size={16} strokeWidth={1.6} /> : <Layers size={16} strokeWidth={1.6} />}
              <span>{t.label}</span>
              <span className="regal-tab-count">{t.count}</span>
            </button>
          ))}
        </div>
      )}
      <div className="lib-toolbar">
        <label className="lib-search">
          <Search size={16} strokeWidth={1.6} />
          <input
            type="search"
            aria-label="Bücher durchsuchen"
            placeholder="Bücher durchsuchen …"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="lib-toolbar-right">
          {sec !== "recent" && (
            <label className="lib-sort">
              <ArrowUpDown size={15} strokeWidth={1.6} />
              <select aria-label="Sortieren" value={sort} onChange={(e) => chooseSort(e.target.value as SortKey)}>
                <option value="title">Titel (A–Z)</option>
                <option value="modified">Zuletzt geändert</option>
                <option value="pages">Meiste Seiten</option>
              </select>
              <ChevronDown size={15} className="regal-select-arrow" />
            </label>
          )}
          <div className="view-toggle" role="group" aria-label="Ansicht">
            <button
              type="button"
              className="icon-btn"
              aria-label="Raster"
              aria-pressed={layout === "grid"}
              onClick={() => setLayout("grid")}
            >
              <LayoutGrid size={17} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Liste"
              aria-pressed={layout === "list"}
              onClick={() => setLayout("list")}
            >
              <List size={17} />
            </button>
          </div>
          {/* Only where the Regale are shown; in Favoriten, Akten … it would lead elsewhere. */}
          {sec === "shelf" && (
            <button type="button" className="btn-secondary" onClick={() => setDialog({ kind: "createRegal" })}>
              <Plus size={18} /> Regal erstellen
            </button>
          )}
          <button
            type="button"
            className="btn-primary"
            aria-label="Neues Buch"
            onClick={() =>
              setDialog({
                kind: "new",
                regal: regalFilter && regalFilter !== "__loose" ? regalFilter : null,
                // Made from the Incidents or Akten page: that kind of book.
                bookKind: section === "incidents" ? "incident" : section === "akten" ? "akte" : section === "hefte" ? "hefte" : undefined,
              })
            }
          >
            <Plus size={18} />
            Neues Buch
          </button>
        </div>
      </div>
      {sec === "shelf" && changes.length > 0 && (
        <section className="continue team-news" aria-label="Neu im Team">
          <h2>Neu im Team</h2>
          <div className="continue-row">
            {changes.slice(0, 6).map((c) => (
              <button
                key={`${c.pageId}-${c.user}`}
                type="button"
                className={`continue-card${unseen(c) ? " unseen" : ""}`}
                onClick={() => openBook(c.bookId, c.pageId)}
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
      )}
      {sec === "shelf" && continueWith.length > 0 && (
        <section className="continue" aria-label="Weiterlesen">
          <h2>Weiterlesen</h2>
          <div className="continue-row">
            {continueWith.map((p) => (
              <button key={p.pageId} type="button" className="continue-card" onClick={() => openBook(p.bookId, p.pageId)}>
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
      )}
      {visibleBooks.length === 0 && !needle && FIRST_OF_KIND[sec] && (
        <section className="lib-card lib-first">
          <p>{FIRST_OF_KIND[sec]!.text}</p>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setDialog({ kind: "new", regal: null, bookKind: FIRST_OF_KIND[sec]!.kind })}
          >
            <Plus size={18} />
            {FIRST_OF_KIND[sec]!.button}
          </button>
        </section>
      )}
      {(visibleBooks.length === 0 || (needle && shownCount === 0)) && !(visibleBooks.length === 0 && !needle && FIRST_OF_KIND[sec]) && (
        <div className="lib-empty">
          {sec === "favorites" ? <Star size={28} strokeWidth={1.3} /> : <BookOpen size={28} strokeWidth={1.3} />}
          <p>
            {needle && sectionBooks.length > 0 && shownCount === 0
              ? `Kein Buch passt zu „${query.trim()}“.`
              : sec === "favorites"
                ? "Noch keine Favoriten. Klicke auf das Lesezeichen oben rechts auf einem Einband."
                : sec === "recent"
                  ? "Noch nichts bearbeitet."
                  : sec === "incidents"
                    ? "Noch kein Incident-Buch. Lege mit „Neues Buch“ eins an und wähle dort „Incident-Buch“."
                    : sec === "akten"
                      ? "Noch kein Akten-Buch. Lege mit „Neues Buch“ eins an und wähle dort „Akte“."
                      : sec === "hefte"
                        ? "Noch kein Hefte-Buch. Lege mit „Neues Buch“ eins an und wähle dort „Hefte“."
                        : "Noch keine Bücher. Lege mit „Neues Buch“ dein erstes an."}
          </p>
        </div>
      )}
      {visibleBooks.length > 0 &&
        (!needle || shownCount > 0) &&
        groups.map(({ regal, books: shelfBooks }) => {
          const name = regal ?? UNSORTED;
          const isCollapsed = withHeadings && collapsed.has(name);
          return (
            <section key={name} className="shelf-section" aria-label={withHeadings ? name : undefined}>
              {withHeadings && (
                <div className="shelf-section-head">
                  <h2>
                    <button type="button" aria-expanded={!isCollapsed} onClick={() => toggleShelf(name)}>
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
                      onClick={() => setDialog({ kind: "renameRegal", regal })}
                    >
                      <Pencil size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={regal ? `Neues Buch in ${regal}` : "Neues Buch (kommt nach Allgemein)"}
                    title={regal ? "Neues Buch in diesem Regal" : "Neues Buch – es kommt ins Regal „Allgemein“"}
                    onClick={() => setDialog({ kind: "new", regal })}
                  >
                    <Plus size={16} />
                  </button>
                </div>
              )}
              {!isCollapsed && shelfBooks.length === 0 && regal !== null && (
                <div className="shelf-empty-regal">
                  <span>Leeres Regal</span>
                  <button type="button" aria-label={`Regal ${regal} entfernen`} onClick={() => setDialog({ kind: "removeRegal", regal })}>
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

  /** A backup was put back: the program starts afresh on the restored shelf (tabs, caches, index). */
  const restored = (note?: string) => {
    try {
      sessionStorage.setItem("folio.restored", note ?? "1");
    } catch {
      // only for the note after starting again
    }
    window.location.reload();
  };
  /** Puts every book without a Regal folder into one; recent pages and tabs follow. */
  const shelve = () =>
    void run(async () => {
      const result = await shelveLoose();
      for (const [from, to] of result?.moved ?? []) bookMoved(from, to);
      const stayed = result?.skipped ?? [];
      if (stayed.length > 0) {
        setNotice(stayed.map(([id, why]) => `„${books.find((b) => b.id === id)?.title ?? id}“ blieb, wo es war: ${why}`).join(" "));
      }
      await refresh();
    });
  /** Books not (yet) in a Regal folder: on the top level of the shelf. */
  const looseCount = books.filter((b) => !b.regalFolder && !b.id.includes("/")).length;
  return (
    <div className="library">
      <div
        className="library-scroll"
        ref={scrollRef}
        onScroll={(e) => {
          scrollTop.current = e.currentTarget.scrollTop;
          const p = places.get(placeKey);
          if (p) p.scroll = scrollTop.current;
        }}
      >
        {error && (
          <div className="shelf-error" role="alert">
            <span>{error}</span>
            <button type="button" aria-label="Meldung schließen" onClick={() => setError(null)}>
              ×
            </button>
          </div>
        )}
        {notice && (
          <div className="shelf-notice" role="status">
            <span>{notice}</span>
            <button type="button" aria-label="Hinweis schließen" onClick={() => setNotice(null)}>
              ×
            </button>
          </div>
        )}
        {section === "shelf" && !regalHintOff && looseCount > 0 && (
          <section className="regal-hint" aria-label="Regale als Ordner">
            <FolderTree size={18} />
            <span>
              {looseCount === 1 ? "1 Buch steht" : `${looseCount} Bücher stehen`} in keinem Regal-Ordner. Folio stellt sie in ihr bisheriges
              Regal oder in „Allgemein“, damit die Ordnung im Explorer immer gleich aussieht; Verweise passt Folio dabei an.
            </span>
            <button
              type="button"
              className="btn-primary"
              onClick={() => (team?.area === "team" ? setDialog({ kind: "shelveTeam" }) : shelve())}
            >
              In Regale einordnen
            </button>
            <button
              type="button"
              onClick={() => {
                writeFlag(REGAL_HINT_KEY + shelfPath, true);
                setRegalHintOff(true);
              }}
            >
              Später
            </button>
          </section>
        )}
        {section === "tasks" ? (
          <TasksPage onError={setError} />
        ) : section === "templates" ? (
          <TemplatesPage onError={setError} />
        ) : section === "logbuch" ? (
          <LogbookOverview onError={setError} />
        ) : section === "papierkorb" ? (
          <BinPage onError={setError} />
        ) : section === "backups" ? (
          <BackupsPage
            backingUp={backingUp}
            onBackup={() => void backup()}
            onOpenBackups={() => void run(() => openBackups())}
            onRestored={restored}
          />
        ) : section === "settings" ? (
          <SettingsPage
            shelfPath={shelfPath}
            onChangeFolder={() => void changeFolder()}
            backingUp={backingUp}
            onBackup={() => void backup()}
            onOpenBackups={() => void run(() => openBackups())}
            onRestored={restored}
            onCreateGuide={() =>
              void run(async () => {
                const guide = await createGuideBook();
                setBooks((bs) => [...bs, guide]);
                openBook(guide.id);
              })
            }
          />
        ) : section === "incidents" && books.some((b) => b.kind === "incident") ? (
          <IncidentsOverview
            books={books.filter((b) => b.kind === "incident")}
            onNewBook={() => setDialog({ kind: "new", regal: null, bookKind: "incident" })}
          />
        ) : section === "team" ? (
          <TeamPage books={books} onBookMenu={(b, x, y) => setMenu({ book: b, x, y })} />
        ) : section === "home" ? (
          <HomePage
            books={books}
            shelfPath={shelfPath}
            onNewBook={() => setDialog({ kind: "new", regal: null })}
            onBookMenu={(b, x, y) => setMenu({ book: b, x, y })}
          />
        ) : (
          library(section)
        )}
      </div>
      {menu && menuBook && (
        <BookMenu
          x={menu.x}
          y={menu.y}
          hasCover={!!menuBook.cover}
          favorite={favorites.includes(menuBook.id)}
          onToggleFavorite={() => toggleFavorite(menuBook.id)}
          backup={menuBook.backup !== false}
          onToggleBackup={() => void run(async () => replaceBook(menuBook.id, await setBookBackup(menuBook.id, menuBook.backup === false)))}
          locked={!!menuBook.locked}
          onToggleLock={() => void run(async () => replaceBook(menuBook.id, await setBookLocked(menuBook.id, !menuBook.locked)))}
          onStyle={() => setDialog({ kind: "style", book: menuBook })}
          onOpenInNewTab={() => openBook(menuBook.id, null, { newTab: true })}
          onOpenBeside={() => openBook(menuBook.id, null, { beside: true })}
          onClose={() => setMenu(null)}
          onRename={() => setDialog({ kind: "rename", book: menuBook })}
          onRegal={() => setDialog({ kind: "regal", book: menuBook })}
          onMoveArea={team?.teamPath && team.teamReachable ? () => setDialog({ kind: "moveArea", book: menuBook }) : undefined}
          moveAreaLabel={team?.area === "team" ? "In Privat verschieben…" : "Ins Team verschieben…"}
          onChangeCover={() => void changeCover(menuBook)}
          onRemoveCover={() => setDialog({ kind: "removeCover", book: menuBook })}
          onColor={(c) => void run(async () => replaceBook(menuBook.id, await updateBook(menuBook.id, null, c)))}
          onReveal={() =>
            void run(async () => {
              if (shelfPath) await revealItemInDir(bookAbsPath(shelfPath, menuBook.id));
            })
          }
          onDelete={() => setDialog({ kind: "delete", book: menuBook })}
          onExport={() => void run(async () => setDialog({ kind: "export", book: await loadBook(menuBook.id) }))}
        />
      )}

      {dialog?.kind === "export" && <ExportDialog book={dialog.book} onClose={() => setDialog(null)} />}
      {dialog?.kind === "new" && (
        <NewBookDialog
          heading="Neues Buch"
          submitLabel="Anlegen"
          offerKinds
          initialKind={dialog.bookKind}
          docLists={docLists}
          regale={regale}
          initialRegal={dialog.regal}
          onCancel={() => setDialog(null)}
          onSubmit={(title, kind, list, targetRegal) => {
            setDialog(null);
            void run(async () => {
              const created =
                kind === "incident"
                  ? await createIncidentBook(title, targetRegal)
                  : kind === "akte"
                    ? await createAkte(title, targetRegal, list)
                    : kind === "logbuch"
                      ? await createLogbook(title, targetRegal)
                      : kind === "hefte"
                        ? await createHefte(title, targetRegal)
                        : await createBook(title, targetRegal);
              setBooks((bs) => [...bs, created]);
              // A new book comes with an empty first page: start writing right away.
              openBook(created.id);
            });
          }}
        />
      )}
      {dialog?.kind === "programFolder" && (
        <ConfirmDialog
          label="Programmordner"
          message="Dieser Ordner ist der Programmordner von Folio. Bücher und Programmdateien würden sich dort mischen."
          detail={`Besser ist ein eigener Unterordner: ${dialog.sub}`}
          confirmLabel="Unterordner „Bücherregal“ nehmen"
          alternativeLabel="Trotzdem diesen Ordner"
          onConfirm={() => {
            const sub = dialog.sub;
            setDialog(null);
            void run(async () => {
              setFilter("");
              await setShelfPath(sub);
            });
          }}
          onAlternative={() => {
            const chosen = dialog.chosen;
            setDialog(null);
            void run(async () => {
              setFilter("");
              await setShelfPath(chosen);
            });
          }}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "createRegal" && (
        <NewBookDialog
          heading="Regal erstellen"
          submitLabel="Erstellen"
          onCancel={() => setDialog(null)}
          onSubmit={(name) => {
            setDialog(null);
            void run(async () => {
              await createRegal(name);
              await refresh();
            });
          }}
        />
      )}
      {dialog?.kind === "rename" && (
        <NewBookDialog
          heading="Buch umbenennen"
          submitLabel="Umbenennen"
          initialValue={dialog.book.title}
          onCancel={() => setDialog(null)}
          onSubmit={(title) => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              const renamed = await updateBook(book.id, title, null);
              replaceBook(book.id, renamed);
              if (renamed.id !== book.id) bookMoved(book.id, renamed.id);
              // A new folder name changes every page id, the key of the stored PDF text.
              void runBackgroundExtraction();
            });
          }}
        />
      )}
      {dialog?.kind === "style" && (
        <BookStyleDialog
          book={dialog.book}
          onCancel={() => setDialog(null)}
          onSubmit={(subtitle, icon, color) => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              if (color) await updateBook(book.id, null, color);
              replaceBook(book.id, await setBookStyle(book.id, subtitle || null, icon));
            });
          }}
        />
      )}
      {dialog?.kind === "regal" && (
        <RegalDialog
          bookTitle={dialog.book.title}
          current={dialog.book.regal}
          regale={regale}
          onCancel={() => setDialog(null)}
          onPick={(regal) => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              const moved = await setRegal(book.id, regal);
              replaceBook(book.id, moved);
              bookMoved(book.id, moved.id);
              await refresh();
            });
          }}
        />
      )}
      {dialog?.kind === "renameRegal" && (
        <NewBookDialog
          heading="Regal umbenennen"
          submitLabel="Umbenennen"
          initialValue={dialog.regal}
          onCancel={() => setDialog(null)}
          onSubmit={(name) => {
            const old = dialog.regal;
            setFilter("");
            setDialog(null);
            void run(async () => {
              const changed = await renameRegal(old, name);
              for (const b of changed ?? []) {
                const folder = b.id.split("/").pop() ?? b.id;
                if (b.regalFolder) bookMoved(`${old}/${folder}`, b.id);
              }
              await refresh();
            });
          }}
        />
      )}
      {dialog?.kind === "removeRegal" && (
        <ConfirmDialog
          label="Regal entfernen"
          message={`Das leere Regal „${dialog.regal}“ entfernen?`}
          detail="Der Ordner wird gelöscht; Bücher sind keine darin."
          confirmLabel="Entfernen"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const regal = dialog.regal;
            setDialog(null);
            void run(async () => {
              await removeRegal(regal);
              if (regalFilter === regal) setFilter("");
              await refresh();
            });
          }}
        />
      )}
      {dialog?.kind === "removeCover" && (
        <ConfirmDialog
          label="Cover entfernen"
          message={`Das Titelbild von „${dialog.book.title}“ entfernen?`}
          detail="Das Buch zeigt dann wieder sein Motiv."
          confirmLabel="Entfernen"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => replaceBook(book.id, await removeCover(book.id)));
          }}
        />
      )}
      {dialog?.kind === "shelveTeam" && (
        <ConfirmDialog
          label="Bücher in Regale einordnen"
          message="Die Bücher im Team-Ordner in Regale einordnen? Das ändert die Ordner für das ganze Team."
          detail="Bücher ohne Regal kommen nach „Allgemein“, Bücher mit alter Regal-Markierung in ihr Regal; Verweise passt Folio an. Wer gerade eine Seite offen hat, sollte sie vorher schließen, und alle sollten Folio 0.16 oder neuer benutzen."
          confirmLabel="Einordnen"
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            shelve();
          }}
        />
      )}
      {dialog?.kind === "moveArea" && (
        <ConfirmDialog
          label={team?.area === "team" ? "In Privat verschieben" : "Ins Team verschieben"}
          message={
            team?.area === "team"
              ? `„${dialog.book.title}“ zu deinen eigenen Büchern holen? Die anderen sehen es dann nicht mehr.`
              : `„${dialog.book.title}“ ins Team verschieben? Dann sehen und bearbeiten es alle mit Zugriff auf den Team-Ordner.`
          }
          detail="Verweise aus anderen Büchern auf dieses Buch funktionieren danach nicht mehr."
          confirmLabel="Verschieben"
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              await moveBookToArea(book.id, team?.area === "team" ? "privat" : "team");
              setBooks((bs) => bs.filter((b) => b.id !== book.id));
              closeBookTabs?.(book.id);
            });
          }}
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          label="Buch löschen"
          message={`„${dialog.book.title}“ in den Papierkorb verschieben?`}
          confirmLabel="In den Papierkorb"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              const token = await deleteEntry(book.id);
              setBooks((bs) => bs.filter((b) => b.id !== book.id));
              closeBookTabs?.(book.id);
              offerUndo({
                token,
                message: `„${book.title}“ gelöscht`,
                onRestored: () => void refresh(),
                onError: setError,
              });
            });
          }}
        />
      )}
    </div>
  );
}
