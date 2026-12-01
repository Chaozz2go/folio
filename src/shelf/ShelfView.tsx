import { useCallback, useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useApp, useShelfChanged } from "../state/AppState";
import {
  backupNow,
  bookAbsPath,
  createBook,
  openBackups,
  deleteEntry,
  loadBook,
  removeCover,
  renameRegal,
  scanShelf,
  setRegal,
  setCover,
  updateBook,
} from "../api/shelf";
import type { Book, BookSummary } from "../api/types";
import { ExportDialog } from "../export/ExportDialog";
import { BookCover } from "./BookCover";
import { BookMenu } from "./BookMenu";
import { NewBookDialog } from "./NewBookDialog";
import { RegalDialog } from "./RegalDialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { runBackgroundExtraction } from "../pdf/backgroundExtract";
import { ThemeButton } from "../ui/theme";
import "./shelf.css";

type Dialog =
  | { kind: "new"; regal: string | null }
  | { kind: "regal"; book: BookSummary }
  | { kind: "renameRegal"; regal: string }
  | { kind: "rename"; book: BookSummary }
  | { kind: "delete"; book: BookSummary }
  | { kind: "export"; book: Book };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const UNSORTED = "Unsortiert";

interface Group {
  regal: string | null;
  books: BookSummary[];
}

/** Shelves in display order: alphabetical, books without a shelf last. */
function groupByRegal(books: BookSummary[]): Group[] {
  const named = [...new Set(books.flatMap((b) => (b.regal ? [b.regal] : [])))].sort((a, b) =>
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

function readIds(key: string): string[] {
  try { const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []; } catch { return []; }
}

export function ShelfView() {
  const { shelfPath, openBook, setShelfPath } = useApp();
  const [filter, setFilter] = useState<string>("");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [navHidden, setNavHidden] = useState(false);
  const preferenceKey = "folio.library." + shelfPath;
  const [favorites, setFavorites] = useState<string[]>(() => readIds(preferenceKey + ".favorites"));
  const [recent, setRecent] = useState<string[]>(() => readIds(preferenceKey + ".recent"));
  const [collection, setCollection] = useState<"all" | "favorites" | "recent">("all");
  useEffect(() => {
    setFavorites(readIds(preferenceKey + ".favorites"));
    setRecent(readIds(preferenceKey + ".recent"));
    setCollection("all");
  }, [preferenceKey]);
  function toggleFavorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter(v => v !== id) : [...favorites, id];
    setFavorites(next);
    try { localStorage.setItem(preferenceKey + ".favorites", JSON.stringify(next)); } catch {}
  }
  function visitBook(id: string) {
    const next = [id, ...recent.filter(v => v !== id)].slice(0, 30);
    setRecent(next);
    try { localStorage.setItem(preferenceKey + ".recent", JSON.stringify(next)); } catch {}
    openBook(id);
  }
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ book: BookSummary; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [coverStamp, setCoverStamp] = useState<number | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  /** Shelves folded away by the user (for this session). */
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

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
      setBooks(await scanShelf());
    } catch (e) {
      setError(errText(e));
    }
  }, []);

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

  const replaceBook = (oldId: string, updated: BookSummary) =>
    setBooks((bs) => bs.map((b) => (b.id === oldId ? updated : b)));

  async function changeFolder() {
    await run(async () => {
      const chosen = await open({ directory: true });
      if (typeof chosen === "string") { setFilter(""); await setShelfPath(chosen); }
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
      setNotice(`Gesichert: ${zip.split(/[\\/]/).pop()}`);
    } catch (e) {
      setError(`Sicherung fehlgeschlagen: ${errText(e)}`);
    } finally {
      setBackingUp(false);
    }
  }

  const menuBook = menu?.book;
  const visibleBooks = collection === "favorites" ? books.filter(b => favorites.includes(b.id)) : collection === "recent" ? recent.flatMap(id => books.filter(b => b.id === id)) : books;

  return (
    <div className={`shelf folio-library${navHidden ? " folio-nav-hidden" : ""}${layout === "list" ? " folio-list" : ""}`}>
      <aside className="folio-nav" aria-label="Bibliothek">
        <div className="folio-brand"><span aria-hidden="true">▤</span> Folio</div>
        <button className={!filter && collection === "all" ? "folio-nav-active" : ""} onClick={() => { setCollection("all"); setFilter(""); }}>Bücherregal</button>
        <button className={collection === "favorites" ? "folio-nav-active" : ""} onClick={() => { setCollection("favorites"); setFilter(""); }}>Favoriten</button>
        <button className={collection === "recent" ? "folio-nav-active" : ""} onClick={() => { setCollection("recent"); setFilter(""); }}>Zuletzt geöffnet</button>
        <div className="folio-nav-label">REGALE</div>
        {groupByRegal(books).map(g => <button key={g.regal ?? ""} className={filter === (g.regal ?? "__loose") ? "folio-nav-active" : ""} onClick={() => { setCollection("all"); setFilter(g.regal ?? "__loose"); }}>{g.regal ?? UNSORTED}</button>)}
        <div className="folio-nav-label">VERWALTUNG</div>
        <button onClick={() => void backup()} disabled={backingUp}>{backingUp ? "Sichere…" : "Jetzt sichern"}</button>
        <button onClick={() => void run(() => openBackups())}>Sicherungen öffnen</button>
        <button onClick={changeFolder}>Regal-Ordner ändern…</button>
        <div className="folio-nav-footer">Lokale Bibliothek<br />{books.length} Bücher · {books.reduce((n,b) => n+b.pageCount,0)} Seiten</div>
      </aside>
      <div className="folio-library-main">
      {error && (
        <div className="shelf-error" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Meldung schließen" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
      <header className="shelf-header">
        <div><h1>Bücherregal</h1><p>Deine digitale Bibliothek – Bücher, Kapitel und Notizen an einem Ort.</p></div>
        <div className="shelf-header-actions">
          <button type="button" aria-expanded={!navHidden} onClick={() => setNavHidden(v => !v)}>Navigation</button>
          <button type="button" aria-pressed={layout === "grid"} onClick={() => setLayout("grid")}>Raster</button>
          <button type="button" aria-pressed={layout === "list"} onClick={() => setLayout("list")}>Liste</button>
          <button
            type="button"
            className="shelf-search"
            onClick={() => window.dispatchEvent(new CustomEvent("buchapp:open-search"))}
          >
            Alles durchsuchen…  ·  Strg + K
          </button>
          <button className="folio-primary" type="button" onClick={() => setDialog({ kind: "new", regal: filter && filter !== "__loose" ? filter : null })}>+ Neues Buch</button>
          <ThemeButton />
        </div>
      </header>
      {notice && (
        <div className="shelf-notice" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Hinweis schließen" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}
      {groupByRegal(visibleBooks).filter(g => !filter || (g.regal ?? "__loose") === filter).map(({ regal, books: shelfBooks }, _i, groups) => {
        const name = regal ?? UNSORTED;
        const withHeadings = groups.some((g) => g.regal !== null);
        const isCollapsed = collapsed.has(name);
        return (
          <section
            key={name}
            className="shelf-section"
            aria-label={withHeadings ? name : undefined}
          >
            {withHeadings && (
              <div className="shelf-section-head">
                <h2>
                  <button type="button" aria-expanded={!isCollapsed} onClick={() => toggleShelf(name)}>
                    <span className="shelf-section-arrow" aria-hidden="true">
                      {isCollapsed ? "▸" : "▾"}
                    </span>
                    {name}
                    <span className="shelf-section-count">{shelfBooks.length}</span>
                  </button>
                </h2>
                {regal !== null && (
                  <button
                    type="button"
                    className="shelf-section-rename"
                    aria-label={`Regal ${regal} umbenennen`}
                    title="Regal umbenennen"
                    onClick={() => setDialog({ kind: "renameRegal", regal })}
                  >
                    ✎
                  </button>
                )}
              </div>
            )}
            {!isCollapsed && (
              <div className="shelf-grid">
                {shelfBooks.map((b) => (
                  <div className="folio-book-tile" key={b.id}>
                  <button
                    key={b.id}
                    type="button"
                    className="shelf-book"
                    onClick={() => visitBook(b.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setMenu({ book: b, x: e.clientX, y: e.clientY });
                    }}
                  >
                    <BookCover book={b} size="large" version={coverStamp} />
                    <span className="folio-book-caption">{b.title}</span>
                    <small className="folio-book-meta">{b.pageCount} Seiten · {b.chapterCount} Kapitel</small>
                  </button>
                  <button type="button" className="folio-favorite" aria-label={favorites.includes(b.id) ? "Aus Favoriten entfernen" : "Zu Favoriten hinzufügen"} aria-pressed={favorites.includes(b.id)} onClick={() => toggleFavorite(b.id)}>{favorites.includes(b.id) ? "★" : "☆"}</button>
                  </div>
                ))}
                <button
                  type="button"
                  className="shelf-add"
                  aria-label={regal ? `Neues Buch in ${regal}` : "Neues Buch"}
                  onClick={() => setDialog({ kind: "new", regal })}
                >
                  +
                </button>
              </div>
            )}
          </section>
        );
      })}

      </div>
      {menu && menuBook && (
        <BookMenu
          x={menu.x}
          y={menu.y}
          hasCover={!!menuBook.cover}
          onClose={() => setMenu(null)}
          onRename={() => setDialog({ kind: "rename", book: menuBook })}
          onRegal={() => setDialog({ kind: "regal", book: menuBook })}
          onChangeCover={() => void changeCover(menuBook)}
          onRemoveCover={() =>
            void run(async () => replaceBook(menuBook.id, await removeCover(menuBook.id)))
          }
          onColor={(c) =>
            void run(async () => replaceBook(menuBook.id, await updateBook(menuBook.id, null, c)))
          }
          onReveal={() =>
            void run(async () => {
              if (shelfPath) await revealItemInDir(bookAbsPath(shelfPath, menuBook.id));
            })
          }
          onDelete={() => setDialog({ kind: "delete", book: menuBook })}
          onExport={() =>
            void run(async () => setDialog({ kind: "export", book: await loadBook(menuBook.id) }))
          }
        />
      )}

      {dialog?.kind === "export" && (
        <ExportDialog book={dialog.book} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "new" && (
        <NewBookDialog
          heading="Neues Buch"
          submitLabel="Anlegen"
          onCancel={() => setDialog(null)}
          onSubmit={(title) => {
            setDialog(null);
            void run(async () => {
              const created = await createBook(title, dialog.regal);
              setBooks((bs) => [...bs, created]);
              // A new book comes with an empty first page: start writing right away.
              openBook(created.id);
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
              replaceBook(book.id, await updateBook(book.id, title, null));
              // A new folder name changes every page id, the key of the stored PDF text.
              void runBackgroundExtraction();
            });
          }}
        />
      )}
      {dialog?.kind === "regal" && (
        <RegalDialog
          bookTitle={dialog.book.title}
          current={dialog.book.regal}
          regale={groupByRegal(books).flatMap((g) => (g.regal ? [g.regal] : []))}
          onCancel={() => setDialog(null)}
          onPick={(regal) => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => replaceBook(book.id, await setRegal(book.id, regal)));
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
              setBooks((bs) => bs.map((b) => changed.find((c) => c.id === b.id) ?? b));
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
              await deleteEntry(book.id);
              setBooks((bs) => bs.filter((b) => b.id !== book.id));
            });
          }}
        />
      )}
    </div>
  );
}
