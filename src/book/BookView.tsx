import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { loadBook, openAttachment, resolveLink } from "../api/shelf";
import type { Book, Page } from "../api/types";
import { useApp, useShelfChanged } from "../state/AppState";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Backlinks } from "./Backlinks";
import { PaperEditor, type PaperEditorHandle } from "./PaperEditor";
import { UnresolvedConflictError } from "./ConflictDialog";
import { PdfView } from "../pdf/PdfView";
import { Sidebar } from "./Sidebar";
import { ExportDialog } from "../export/ExportDialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import "./book.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const allPages = (book: Book): Page[] => book.chapters.flatMap((c) => c.pages);

/** One open book: sidebar on the left, the open page on paper on the right. */
const workspaceIcons = {outline:"M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1",links:"M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2",bookmarks:"M6 3h12v18l-6-4-6 4Z",history:"M3 12a9 9 0 1 0 3-7M3 3v6h6M12 7v5l4 2",search:"M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M15 15l6 6",focus:"M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5",panel:"M3 4h18v16H3ZM15 4v16",back:"M19 12H5m7-7-7 7 7 7"} as const;
function WorkspaceIcon({name}: {name:keyof typeof workspaceIcons}) {
 return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={workspaceIcons[name]}/></svg>;
}

export function BookView() {
  const { view, openBook, openShelf, shelfPath } = useApp();
  const bookId = view.kind === "book" ? view.bookId : "";
  const pageId = view.kind === "book" ? view.pageId : null;
  const [loadedBook, setBook] = useState<Book | null>(null);
  // A search hit can switch books while this view stays mounted: ignore the previous book meanwhile.
  const book = loadedBook?.summary.id === bookId ? loadedBook : null;
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  /** A structural sidebar operation is running: the editor must not take input. */
  const [busy, setBusy] = useState(false);
  /**
   * A book opens for reading; "Bearbeiten" switches to editing until "Fertig".
   * Edit mode stays across the pages of the book and ends when another book opens.
   */
  const [editingBook, setEditingBook] = useState<string | null>(null);
  // Another book was opened: it starts in reading mode, and so does this one when it returns.
  if (editingBook !== null && editingBook !== bookId) setEditingBook(null);
  const editing = editingBook === bookId;
  const setEditing = (on: boolean) => setEditingBook(on ? bookId : null);
  /** Set when saving failed while the window was closing. */
  const [closeError, setCloseError] = useState<string | null>(null);
  const editorRef = useRef<PaperEditorHandle>(null);
  const [showExport, setShowExport] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [tabs, setTabs] = useState<string[]>([]);

  const flushAll = useCallback(async () => {
    await editorRef.current?.flush();
  }, []);

  const bookIdRef = useRef(bookId);
  bookIdRef.current = bookId;
  const reload = useCallback(async (): Promise<Book | null> => {
    try {
      const fresh = await loadBook(bookId);
      // A load started for the previous book must not replace the current one.
      if (fresh.summary.id !== bookIdRef.current) return null;
      setBook(fresh);
      return fresh;
    } catch (e) {
      if (bookId === bookIdRef.current) setError(errText(e));
      return null;
    }
  }, [bookId]);

  useEffect(() => {
    setError(null);
    void reload();
  }, [reload]);

  // Keep the sidebar current when files of this book change outside the app.
  const pageIdRef = useRef(pageId);
  pageIdRef.current = pageId;
  /** The open page was deleted outside the app; the first-page effect below moves on. */
  const pageGone = useCallback(() => {
    editorRef.current?.discard();
    setError("Diese Seite gibt es nicht mehr.");
  }, []);
  useShelfChanged((ids) => {
    if (!ids.some((id) => id === bookId || id.startsWith(`${bookId}/`))) return;
    void (async () => {
      const fresh = await reload();
      const open = pageIdRef.current;
      if (fresh && open && !allPages(fresh).some((p) => p.id === open)) pageGone();
    })();
  });

  const page = book ? (allPages(book).find((p) => p.id === pageId) ?? null) : null;

  useEffect(() => { setTabs([]); }, [bookId]);
  useEffect(() => {
    if (page) setTabs(old => old.includes(page.id) ? old : [...old, page.id]);
  }, [page?.id, bookId]);
  const openTabs = book ? tabs.flatMap(id => allPages(book).filter(p => p.id === id)) : [];

  const bookmarkKey = "folio.bookmarks." + JSON.stringify([shelfPath, bookId]);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  useEffect(() => {
    try { const v: unknown = JSON.parse(localStorage.getItem(bookmarkKey) ?? "[]"); setBookmarks(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []); } catch { setBookmarks([]); }
  }, [bookmarkKey]);
  function toggleBookmark(id: string) {
    const next = bookmarks.includes(id) ? bookmarks.filter(x => x !== id) : [...bookmarks, id];
    setBookmarks(next);
    try { localStorage.setItem(bookmarkKey, JSON.stringify(next)); } catch {}
  }
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [historyHost, setHistoryHost] = useState<HTMLDivElement | null>(null);
  const [outlineHost, setOutlineHost] = useState<HTMLDivElement | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"outline" | "links" | "bookmarks" | "history">("outline");
  const positionKey = "folio.lastPage." + JSON.stringify([shelfPath, bookId]);
  useEffect(() => {
    if (page) { try { localStorage.setItem(positionKey, page.id); } catch {} }
  }, [page?.id, positionKey]);

  // No (or a vanished) page selected: open the first page of the book.
  useEffect(() => {
    if (!book || page) return;
    let remembered: string | null = null;
    try { remembered = localStorage.getItem(positionKey); } catch {}
    const first = allPages(book).find(p => p.id === remembered) ?? allPages(book)[0];
    if (first) openBook(bookId, first.id);
    else if (pageId !== null) openBook(bookId, null);
  }, [book, page, pageId, bookId, openBook, positionKey]);

  // Write pending edits before the window closes.
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    const win = getCurrentWindow();
    win
      .onCloseRequested(async (e) => {
        e.preventDefault();
        try {
          await flushAll();
        } catch (err) {
          // The editor's conflict dialog is open: the user decides first, nothing is written.
          if (err instanceof UnresolvedConflictError) return;
          // Never lose edits silently: let the user decide (fix the cause or close anyway).
          setCloseError(errText(err));
          return;
        }
        await win.destroy();
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [flushAll]);

  /** Ctrl+click on a link in the page: web links go to the browser, references open in the app. */
  async function followLink(href: string) {
    if (/^(https?|mailto):/i.test(href)) {
      openUrl(href).catch((e) => setError(`Link konnte nicht geöffnet werden: ${errText(e)}`));
      return;
    }
    if (/^<?\.\.\/(bilder|dateien)\//.test(href)) {
      // A file of this book (music, video, document …): open it with its Windows program.
      openAttachment(bookId, href).catch((e) =>
        setError(`Datei konnte nicht geöffnet werden: ${errText(e)}`),
      );
      return;
    }
    if (!page) return;
    try {
      const target = await resolveLink(page.id, href);
      if (!target) setError("Verweis-Ziel gibt es nicht mehr.");
      else await leave(() => openBook(target.bookId, target.pageId));
    } catch (e) {
      setError(`Verweis konnte nicht geöffnet werden: ${errText(e)}`);
    }
  }

  /** Flushes, then runs `next`; a failed save keeps the user where they are. */
  async function leave(next: () => void) {
    try {
      await flushAll();
      next();
    } catch (e) {
      setError(
        e instanceof UnresolvedConflictError ? e.message : `Speichern fehlgeschlagen: ${errText(e)}`,
      );
    }
  }

  return (
    <div className={`book-view${focusMode ? " folio-focus" : ""}`}>
      {book && (
        <Sidebar
          book={book}
          activePageId={page?.id ?? null}
          activeDirty={dirty}
          onBack={() => void leave(openShelf)}
          // Save first, so the export has the latest text.
          onExport={() => void leave(() => setShowExport(true))}
          onOpenPage={(id) => {
            if (id !== pageId) void leave(() => openBook(bookId, id));
          }}
          onBeforeChange={async () => {
            setBusy(true);
            await flushAll();
          }}
          onBookChanged={(fresh, active) => {
            setBusy(false);
            setBook(fresh);
            if (active !== pageId) openBook(bookId, active);
          }}
          onError={(msg) => {
            setBusy(false);
            setError(msg);
          }}
        />
      )}
      <main className="book-main">
        <header className="folio-book-header">
          {(focusMode || !book) && <button type="button" onClick={() => void leave(openShelf)} title="Zur Bibliothek"><WorkspaceIcon name="back"/> Folio</button>}
          <span className="folio-breadcrumb">{book?.summary.title}{page ? ` › ${page.title}` : ""}</span>
          <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("buchapp:open-search"))}><WorkspaceIcon name="search"/> Suche <kbd>Strg K</kbd></button>
          <button type="button" aria-pressed={focusMode} onClick={() => setFocusMode(v => !v)} title={focusMode ? "Fokus beenden" : "Fokus"} aria-label={focusMode ? "Fokus beenden" : "Fokus"}><WorkspaceIcon name="focus"/></button>
          <button type="button" aria-expanded={detailsOpen && !focusMode} onClick={() => setDetailsOpen(v => !v)} disabled={focusMode} title="Details" aria-label="Details"><WorkspaceIcon name="panel"/></button>
          <span className="folio-save-state" role="status">{dirty ? "Ungespeicherte Änderungen" : "Lokal"}</span>
        </header>
        {!focusMode && openTabs.length > 0 && (
          <nav className="folio-tabs" aria-label="Geöffnete Seiten">
            {openTabs.map(tab => (
              <div key={tab.id} className={tab.id === pageId ? "folio-tab active" : "folio-tab"}>
                <button type="button" aria-current={tab.id === pageId ? "page" : undefined} onClick={() => { if (tab.id !== pageId) void leave(() => openBook(bookId, tab.id)); }}>{tab.title}</button>
                <button type="button" aria-label={`Tab ${tab.title} schließen`} disabled={tab.id === pageId && openTabs.length === 1} onClick={() => {
                  const next = openTabs.filter(p => p.id !== tab.id);
                  if (tab.id === pageId) void leave(() => { setTabs(old => old.filter(id => id !== tab.id)); openBook(bookId, next[next.length - 1].id); });
                  else setTabs(old => old.filter(id => id !== tab.id));
                }}>×</button>
              </div>
            ))}
          </nav>
        )}
        {error && (
          <div className="book-error" role="alert">
            <span>{error}</span>
            <button type="button" aria-label="Meldung schließen" onClick={() => setError(null)}>
              ×
            </button>
          </div>
        )}
        {page?.kind === "markdown" && (
          <PaperEditor
            key={page.id}
            ref={editorRef}
            pageId={page.id}
            bookId={bookId}
            onDirtyChange={setDirty}
            onSaveError={setError}
            onError={setError}
            onPageGone={() => {
              pageGone();
              void reload();
            }}
            readOnly={busy}
            outlineHost={outlineHost}
            historyHost={historyHost}
            editing={editing}
            onEditingChange={setEditing}
            onFollowLink={(href) => void followLink(href)}
          />
        )}
        {page?.kind === "pdf" && (
          <PdfView
            key={page.id}
            pageId={page.id}
            title={page.title}
            onError={setError}
            onConverted={(id) => {
              void reload().then(() => openBook(bookId, id));
            }}
          />
        )}
        {book && !page && allPages(book).length === 0 && (
          <div className="book-placeholder">Dieses Buch hat noch keine Seiten.</div>
        )}
      </main>
      {book && page && detailsOpen && !focusMode && (
        <aside className="folio-details" aria-label="Seitendetails">
          <div className="folio-inspector-tabs" aria-label="Seitendetails">
            {([["outline","Gliederung"],["links","Verweise"],["bookmarks","Lesezeichen"],["history","Verlauf"]] as const).map(([id,label]) => <button key={id} type="button" aria-pressed={inspectorTab === id} onClick={() => setInspectorTab(id)}><WorkspaceIcon name={id}/>{label}</button>)}
          </div>
          <div ref={setOutlineHost} hidden={inspectorTab !== "outline"} className="folio-outline-host"/>
          {inspectorTab === "outline" && page.kind === "pdf" && <small>Keine Markdown-Gliederung</small>}
          <div hidden={inspectorTab !== "links"}><Backlinks key={page.id} pageId={page.id} onOpen={(b,p) => void leave(() => openBook(b,p))} /></div>
          <div className="folio-inspector-content" hidden={inspectorTab !== "bookmarks"}>
            <button type="button" aria-pressed={bookmarks.includes(page.id)} onClick={() => toggleBookmark(page.id)}>{bookmarks.includes(page.id) ? "Lesezeichen entfernen" : "Lesezeichen setzen"}</button>
            {allPages(book).filter(p => bookmarks.includes(p.id)).map(p => <button key={p.id} type="button" onClick={() => void leave(() => openBook(bookId, p.id))}>{p.title}</button>)}
            {!allPages(book).some(p => bookmarks.includes(p.id)) && <small>Keine Lesezeichen</small>}
          </div>
          <div ref={setHistoryHost} hidden={inspectorTab !== "history"}/>
          {inspectorTab === "history" && page.kind === "pdf" && <small>Kein Markdown-Versionsverlauf</small>}
        </aside>
      )}
      {showExport && book && (
        <ExportDialog
          book={book}
          current={
            page
              ? { chapterId: book.chapters.find((c) => c.pages.some((p) => p.id === page.id))!.id, pageId: page.id }
              : undefined
          }
          onClose={() => setShowExport(false)}
        />
      )}
      {closeError !== null && (
        <ConfirmDialog
          label="Schließen"
          message="Änderungen konnten nicht gespeichert werden. Trotzdem schließen?"
          detail={closeError}
          confirmLabel="Trotzdem schließen"
          danger
          onCancel={() => setCloseError(null)}
          onConfirm={() => {
            setCloseError(null);
            void getCurrentWindow().destroy();
          }}
        />
      )}
    </div>
  );
}
