import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { loadBook, openAttachment, resolveLink } from "../api/shelf";
import type { Book, Page } from "../api/types";
import { useApp, useShelfChanged } from "../state/AppState";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { Editor } from "@tiptap/core";
import {
  Bookmark,
  BookOpen,
  Check,
  ChevronRight,
  FileText,
  FileType,
  History,
  Loader,
  Maximize2,
  MoreHorizontal,
  PanelRight,
  PanelLeftOpen,
  Pencil,
  Share,
  X,
} from "lucide-react";
import { PagePanel, type PanelTab } from "./PagePanel";
import { readFlag, writeFlag } from "../ui/prefs";

const TREE_KEY = "folio.treeHidden";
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
export function BookView() {
  const { view, openBook, openShelf, shelfPath, setLeaveGuard } = useApp();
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

  // The navigation on the left saves the open page before it leaves the book.
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    setLeaveGuard((next) => void leaveRef.current(next));
    return () => setLeaveGuard(null);
  }, [setLeaveGuard]);

  // "Lokal gespeichert · Heute, 14:27": the time of the last save in this session.
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const wasDirty = useRef(false);
  const onDirty = (d: boolean) => {
    if (wasDirty.current && !d) setSavedAt(Date.now());
    wasDirty.current = d;
    setDirty(d);
  };

  const [panelTab, setPanelTab] = useState<PanelTab>("outline");
  const [treeHidden, setTreeHiddenState] = useState(() => readFlag(TREE_KEY));
  const setTreeHidden = (on: boolean) => {
    writeFlag(TREE_KEY, on);
    setTreeHiddenState(on);
  };
  // Reading: a calm page without the tools that only serve editing.
  const reading = page?.kind === "markdown" && !editing;
  const [moreOpen, setMoreOpen] = useState(false);
  const showVersions = () => {
    setDetailsOpen(true);
    setFocusMode(false);
    setPanelTab("versions");
  };
  const panelFor = (editor: Editor | null) =>
    book && page && detailsOpen && !focusMode ? (
      <PagePanel
        key={page.id}
        pageId={page.id}
        editor={editor}
        tab={panelTab}
        onTab={setPanelTab}
        onOpen={(b, p) => void leave(() => openBook(b, p))}
        onShowVersion={(id) => editorRef.current?.showHistory(id)}
        bookmarks={allPages(book).filter((p) => bookmarks.includes(p.id))}
        onOpenBookmark={(id) => void leave(() => openBook(bookId, id))}
      />
    ) : null;

  const closeTab = (tab: Page) => {
    const next = openTabs.filter((p) => p.id !== tab.id);
    if (tab.id === pageId) {
      void leave(() => {
        setTabs((old) => old.filter((id) => id !== tab.id));
        openBook(bookId, next[next.length - 1].id);
      });
    } else setTabs((old) => old.filter((id) => id !== tab.id));
  };

  return (
    <div className={`book-view${focusMode ? " folio-focus" : ""}${reading ? " reading" : ""}`}>
      <nav className="crumbs" aria-label="Pfad">
        {treeHidden && !focusMode && (
          <button
            type="button"
            className="icon-btn crumbs-tree"
            aria-label="Kapitelleiste einblenden"
            title="Kapitelleiste einblenden"
            onClick={() => setTreeHidden(false)}
          >
            <PanelLeftOpen size={17} />
          </button>
        )}
        <BookOpen size={16} strokeWidth={1.6} />
        <button type="button" onClick={() => void leave(() => openShelf())} title="Zum Bücherregal">
          {book?.summary.title ?? ""}
        </button>
        {page && (
          <>
            <ChevronRight size={15} strokeWidth={1.6} />
            <span>{page.title}</span>
          </>
        )}
      </nav>
      <div className="book-body">
        {book && !focusMode && !treeHidden && (
          <Sidebar
            book={book}
            onHide={() => setTreeHidden(true)}
            activePageId={page?.id ?? null}
            activeDirty={dirty}
            onBack={() => void leave(() => openShelf())}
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
          <div className="tabbar">
            <nav className="folio-tabs" aria-label="Geöffnete Seiten">
              {openTabs.map((tab) => (
                <div key={tab.id} className={tab.id === pageId ? "folio-tab active" : "folio-tab"}>
                  <button
                    type="button"
                    aria-current={tab.id === pageId ? "page" : undefined}
                    title={tab.title}
                    onClick={() => {
                      if (tab.id !== pageId) void leave(() => openBook(bookId, tab.id));
                    }}
                  >
                    {tab.kind === "pdf" ? <FileType size={15} strokeWidth={1.6} /> : <FileText size={15} strokeWidth={1.6} />}
                    <span>{tab.title}</span>
                  </button>
                  <button
                    type="button"
                    className="tab-close"
                    aria-label={`Tab ${tab.title} schließen`}
                    disabled={tab.id === pageId && openTabs.length === 1}
                    onClick={() => closeTab(tab)}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </nav>
            <div className="page-status">
              <span className="save-state" role="status">
                {dirty ? (
                  <>
                    <Loader size={14} className="spin" /> Speichert…
                  </>
                ) : (
                  <>
                    <Check size={14} /> Lokal gespeichert
                    {savedAt && <span className="save-time">{savedTime(savedAt)}</span>}
                  </>
                )}
              </span>
              {page?.kind === "markdown" &&
                (editing ? (
                  <button
                    type="button"
                    className="mode-btn on"
                    title="Bearbeiten beenden und nur lesen (Strg+E)"
                    onClick={() => void leave(() => setEditing(false))}
                  >
                    <Check size={15} /> Fertig
                  </button>
                ) : (
                  <button
                    type="button"
                    className="mode-btn"
                    title="Seite bearbeiten (Strg+E)"
                    disabled={busy}
                    onClick={() => setEditing(true)}
                  >
                    <Pencil size={14} /> Bearbeiten
                  </button>
                ))}
              {page?.kind === "markdown" && (
                <button type="button" className="icon-btn" aria-label="Verlauf" title="Frühere Fassungen" onClick={showVersions}>
                  <History size={17} />
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                aria-label="Exportieren"
                title="Als PDF oder Word exportieren"
                onClick={() => void leave(() => setShowExport(true))}
              >
                <Share size={17} />
              </button>
              <span className="more-wrap">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Weitere Aktionen"
                  aria-haspopup="menu"
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((o) => !o)}
                >
                  <MoreHorizontal size={18} />
                </button>
                {moreOpen && (
                  <>
                    <div className="menu-backdrop" onMouseDown={() => setMoreOpen(false)} />
                    <div className="pop-menu" role="menu" onClick={() => setMoreOpen(false)}>
                      {page && (
                        <button type="button" role="menuitem" onClick={() => toggleBookmark(page.id)}>
                          <Bookmark size={15} />
                          {bookmarks.includes(page.id) ? "Lesezeichen entfernen" : "Lesezeichen setzen"}
                        </button>
                      )}
                      <button type="button" role="menuitem" disabled={focusMode} onClick={() => setDetailsOpen((v) => !v)}>
                        <PanelRight size={15} />
                        {detailsOpen ? "Seitenleiste ausblenden" : "Seitenleiste einblenden"}
                      </button>
                      <button type="button" role="menuitem" onClick={() => setFocusMode((v) => !v)}>
                        <Maximize2 size={15} />
                        {focusMode ? "Fokusmodus beenden" : "Fokusmodus"}
                      </button>
                    </div>
                  </>
                )}
              </span>
            </div>
          </div>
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
              onDirtyChange={onDirty}
              onSaveError={setError}
              onError={setError}
              onPageGone={() => {
                pageGone();
                void reload();
              }}
              readOnly={busy}
              editing={editing}
              onEditingChange={setEditing}
              onFollowLink={(href) => void followLink(href)}
              panel={panelFor}
            />
          )}
          {page?.kind === "pdf" && (
            <div className="pdf-area">
              <PdfView
                key={page.id}
                pageId={page.id}
                title={page.title}
                onError={setError}
                onConverted={(id) => {
                  void reload().then(() => openBook(bookId, id));
                }}
              />
              {panelFor(null)}
            </div>
          )}
          {book && !page && allPages(book).length === 0 && (
            <div className="book-placeholder">Dieses Buch hat noch keine Seiten.</div>
          )}
        </main>
      </div>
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

function savedTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}
