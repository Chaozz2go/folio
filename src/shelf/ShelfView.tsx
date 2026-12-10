import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useApp, useShelfChanged } from "../state/AppState";
import {
  backupNow,
  bookAbsPath,
  setBookBackup,
  setBookLocked,
  listDocLists,
  teamChanges,
  openBackups,
  loadBook,
  listRegale,
  shelveLoose,
  scanShelf,
  createGuideBook,
  createSampleBook,
  setCover,
  setFavorite,
  updateBook,
  shelfFolderSuggestion,
} from "../api/shelf";
import type { BookSummary, DocList } from "../api/types";
import { libraryChanged } from "../ui/libraryChanged";
import { BinPage } from "./BinPage";
import { LogbookOverview } from "../logbook/LogbookOverview";
import { HomePage } from "./HomePage";
import { TeamPage } from "./TeamPage";
import { IncidentsOverview } from "../incident/IncidentsOverview";
import { BookMenu } from "./BookMenu";
import { BookOpen, Clock, FolderTree, Plus, Star, FolderOpen, Newspaper, TriangleAlert } from "lucide-react";
import { relativeDay } from "../ui/time";
import { forwardRecent, recentPages } from "../ui/recent";
import { lastVisit } from "../team/visits";
import type { TeamChange } from "../api/types";
import { readFlag, writeFlag } from "../ui/prefs";
import { useOfferUndo } from "../ui/Undo";

export { relativeDay };
import { BackupsPage, LibraryHeader, SettingsPage, TemplatesPage } from "./LibraryPages";
import { TasksPage } from "./TasksPage";
import { backupChanged } from "../ui/backupWatch";
import { BookTile } from "./BookTile";
import { ContinueReading, LibraryToolbar, RegalTabs, ShelfGroups, TeamNews } from "./LibraryParts";
import { ShelfDialogs } from "./ShelfDialogs";
import {
  FIRST_OF_KIND,
  REGAL_HINT_KEY,
  SORT_KEY,
  errText,
  groupByRegal,
  migrateFavorites,
  readPref,
  sortBooks,
  type Dialog,
  type Group,
  type SortKey,
} from "./shelfModel";
import "./shelf.css";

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

export function ShelfView() {
  const { shelfPath, openBook, setShelfPath, view, team, forwardTabs } = useApp();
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

  const tile = (b: BookSummary) => (
    <BookTile
      key={b.id}
      b={b}
      fav={favorites.includes(b.id)}
      layout={layout}
      coverStamp={coverStamp}
      lastOpened={b.id === lastOpened}
      news={newsFor(b.id)}
      onOpen={() => visitBook(b.id)}
      onMenu={(x, y) => setMenu({ book: b, x, y })}
      onMenuAt={(el) => openMenuAt(b, el)}
      onToggleFavorite={() => toggleFavorite(b.id)}
    />
  );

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
        <RegalTabs books={books} regale={regale} hasLoose={hasLoose} regalFilter={regalFilter} onFilter={setFilter} />
      )}
      <LibraryToolbar
        sec={sec}
        query={query}
        onQuery={setQuery}
        sort={sort}
        onSort={chooseSort}
        layout={layout}
        onLayout={setLayout}
        onCreateRegal={() => setDialog({ kind: "createRegal" })}
        onNewBook={() =>
          setDialog({
            kind: "new",
            regal: regalFilter && regalFilter !== "__loose" ? regalFilter : null,
            // Made from the Incidents or Akten page: that kind of book.
            bookKind: section === "incidents" ? "incident" : section === "akten" ? "akte" : section === "hefte" ? "hefte" : undefined,
          })
        }
      />
      {sec === "shelf" && changes.length > 0 && (
        <TeamNews changes={changes} unseen={unseen} bookTitle={bookTitle} onOpen={(b, p) => openBook(b, p)} />
      )}
      {sec === "shelf" && continueWith.length > 0 && <ContinueReading pages={continueWith} onOpen={(b, p) => openBook(b, p)} />}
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
      {visibleBooks.length > 0 && (!needle || shownCount > 0) && (
        <ShelfGroups
          groups={groups}
          withHeadings={withHeadings}
          collapsed={collapsed}
          layout={layout}
          tile={tile}
          onToggle={toggleShelf}
          onDialog={setDialog}
        />
      )}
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
            onImported={() => void refresh()}
            onCreateGuide={() =>
              void run(async () => {
                const guide = await createGuideBook();
                setBooks((bs) => [...bs, guide]);
                openBook(guide.id);
              })
            }
            onCreateSample={() =>
              void run(async () => {
                const sample = await createSampleBook();
                setBooks((bs) => [...bs, sample]);
                openBook(sample.id);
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

      <ShelfDialogs
        dialog={dialog}
        setDialog={setDialog}
        run={run}
        docLists={docLists}
        regale={regale}
        regalFilter={regalFilter}
        setFilter={setFilter}
        setBooks={setBooks}
        replaceBook={replaceBook}
        bookMoved={bookMoved}
        refresh={refresh}
        shelve={shelve}
        offerUndo={offerUndo}
        setError={setError}
      />
    </div>
  );
}
