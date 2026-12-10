import { OPEN_COMMENT, takeComment } from "../comments/openComment";
import { useCallback, useEffect, useRef, useState } from "react";
import { bookOfChapter, bookOfPage } from "../shelf/ids";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createPage, loadBook, openAttachment, resolveLink, setRunbook } from "../api/shelf";
import { neighbors } from "./flip";
import { FlipBar, useFlip, type FlipDir } from "./useFlip";
import { forget, forgetAll, keep, prefetch } from "./pageCache";
import { RunbookBar } from "../runbook/RunbookBar";
import { NewRunbookDialog } from "../runbook/NewRunbookDialog";
import { newRunbookMarkdown } from "../runbook/runbook";
import { runbooksChanged, useRunbooks } from "../runbook/useRunbooks";
import { COMMENT_CLICKED } from "../comments/CommentMarks";
import type { Book } from "../api/types";
import { useApp, useShelfChanged } from "../state/AppState";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import type { Editor } from "@tiptap/core";
import { useFullscreen } from "./useFullscreen";
import { HefteView, type Incoming } from "../hefte/HefteView";
import { EpubView } from "../epub/EpubView";
import type { PdfArea } from "../comments/pdfAreas";
import { IncidentBar } from "../incident/IncidentBar";
import { FileView } from "../files/FileView";
import { AttachmentPreview } from "../files/AttachmentPreview";
import { LogbookBar } from "../logbook/LogbookBar";
import { extOf, groupOf } from "../files/fileKinds";
import { IncidentBoard } from "../incident/IncidentBoard";
import { AkteView } from "../akte/AkteView";
import { akteAdopt, akteImport, setBookLocked, setDocList } from "../api/shelf";
import { CommentCountsContext, IDLE_MS, OtherLocksContext, useIdle, useOtherLocks, usePageLock } from "./usePageLock";
import { PagePanel, type PanelTab } from "./PagePanel";
import { TabBar } from "./TabBar";
import { readFlag, writeFlag } from "../ui/prefs";
import { lastPageKey, rememberPage } from "../ui/recent";
import { markVisited } from "../team/visits";
import { usePeople } from "../team/people";

const TREE_KEY = "folio.treeHidden";
import { PaperEditor, type PaperEditorHandle } from "./PaperEditor";
import { UnresolvedConflictError } from "./ConflictDialog";
import { PdfView } from "../pdf/PdfView";
import { Sidebar } from "./Sidebar";
import { ExportDialog } from "../export/ExportDialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { allPages, errText } from "./bookViewUtil";
import { useBookmarks } from "./useBookmarks";
import { useCloseGuard } from "./useCloseGuard";
import { useAdoptable, useAkteLoose, useCommentCounts, useDocLists, useIncidentSystems } from "./useBookExtras";
import { useArriveAtEnd, useFullscreenArrows } from "./usePageTurnKeys";
import { BookCrumbs } from "./BookCrumbs";
import { FullscreenBar, LockBanners } from "./BookBanners";
import "./book.css";

/** One open book: sidebar on the left, the open page on paper on the right. */
export function BookView() {
  const {
    view,
    openBook,
    openShelf,
    shelfPath,
    setLeaveGuard,
    team,
    paneKey,
    paneActive = true,
    paneSplit = false,
    setTabTitle,
    setCloser,
  } = useApp();
  const paneActiveRef = useRef(paneActive);
  paneActiveRef.current = paneActive;
  /** Read-ahead belongs to this half (two halves keep each other's neighbours). */
  const cacheOwner = paneKey ?? "main";
  /** A shared shelf: pages are locked while someone edits them. */
  const shared = team?.area === "team";
  const people = usePeople(team?.teamPath, team?.userName);
  const runbooks = useRunbooks();
  const runbookIds = new Set(runbooks.map((r) => r.pageId));
  /** A system the user wants a runbook for (the dialog asking where it goes). */
  const [newRunbookFor, setNewRunbookFor] = useState<string | null>(null);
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
  /**
   * A locked book ("Buch sperren") changes only after a question; the answer holds until
   * another book opens (then it is locked again).
   */
  const [unlockedBook, setUnlockedBook] = useState<string | null>(null);
  if (unlockedBook !== null && unlockedBook !== bookId) setUnlockedBook(null);
  const lockedNow = !!book?.summary.locked && unlockedBook !== bookId;
  const [askUnlock, setAskUnlock] = useState<((ok: boolean) => void) | null>(null);
  // Asked a moment later: the Enter that confirmed a name must not land on the question's buttons.
  const mayChange = (): Promise<boolean> =>
    lockedNow ? new Promise((answer) => setTimeout(() => setAskUnlock(() => answer), 0)) : Promise.resolve(true);
  const setEditing = (on: boolean) => {
    if (on && lockedNow) {
      void mayChange().then((ok) => ok && setEditingBook(bookId));
      return;
    }
    setEditingBook(on ? bookId : null);
  };
  /** Set when saving failed while the window was closing. */
  const [closeError, setCloseError] = useState<string | null>(null);
  const editorRef = useRef<PaperEditorHandle>(null);
  /** A book's attachment (📎) shown in its preview. */
  const [preview, setPreview] = useState<string | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  // Full screen: the window fills the screen and only the page shows (F11, Esc ends).
  const fullscreen = useFullscreen(paneActive && !!bookId, bookId);
  /** Sidebar, page panel and the app's frame are away. */
  const focused = focusMode || fullscreen.on;
  // The bar at the top shows for a moment on entering, then only near the top edge.
  const [barShown, setBarShown] = useState(false);
  useEffect(() => {
    if (!fullscreen.on) return;
    setBarShown(true);
    const t = setTimeout(() => setBarShown(false), 2500);
    return () => clearTimeout(t);
  }, [fullscreen.on]);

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
    recountAkte();
    // What was read ahead of the changed pages is out of date; the neighbours are read again below.
    if (ids.includes(bookId)) forgetAll();
    else forget(ids);
    setAheadGen((g) => g + 1);
    void (async () => {
      const fresh = await reload();
      const open = pageIdRef.current;
      if (fresh && open && !allPages(fresh).some((p) => p.id === open)) pageGone();
    })();
  });

  const page = book ? (allPages(book).find((p) => p.id === pageId) ?? null) : null;

  // What this half read ahead is let go when it shows another book or closes.
  useEffect(() => () => keep(cacheOwner, []), [bookId]);
  // "Was ist neu?": what the others changed counts as seen once the book was open.
  useEffect(() => {
    if (!bookId) return;
    markVisited(shelfPath, bookId);
    return () => markVisited(shelfPath, bookId);
  }, [bookId, shelfPath]);
  // The app's tab shows the page's (or the book's) name and the book's colour.
  useEffect(() => {
    if (!paneKey || !book) return;
    setTabTitle?.(paneKey, page?.title ?? book.summary.title, book.summary.color, book.summary.title);
  }, [paneKey, bookId, book?.summary.title, book?.summary.color, page?.title]);

  // Turning pages in the order of the sidebar; the pages before and after are read ahead.
  const [aheadGen, setAheadGen] = useState(0);
  const around = book && page ? neighbors(allPages(book), page.id) : { prev: null, next: null };
  useEffect(() => {
    if (!page) return;
    keep(
      cacheOwner,
      [around.prev?.id, page.id, around.next?.id].filter((id): id is string => !!id),
    );
    if (around.next) prefetch(around.next, "start");
    if (around.prev) prefetch(around.prev, "end");
  }, [page?.id, around.prev?.id, around.next?.id, aheadGen]);

  const { bookmarks, toggleBookmark } = useBookmarks(book, setBook, bookIdRef, shelfPath, bookId, setError);
  // Side by side each half is narrow: the page details (outline, backlinks …) start closed there.
  const [detailsOpen, setDetailsOpen] = useState(!paneSplit);
  useEffect(() => setDetailsOpen(!paneSplit), [paneSplit]);
  const positionKey = lastPageKey(shelfPath, bookId);
  useEffect(() => {
    if (!page || !book) return;
    try {
      localStorage.setItem(positionKey, page.id);
    } catch {
      /* storage full or off: not remembered */
    }
    rememberPage(shelfPath, { pageId: page.id, bookId, title: page.title, bookTitle: book.summary.title });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id, positionKey]);

  const adoptable = useAdoptable(book, bookId);
  // No (or a vanished) page selected: open the first page of the book.
  useEffect(() => {
    if (!book || page) return;
    // An old Akten folder: first find out, then offer to adopt instead of opening a file.
    if (adoptable === null) return;
    if (adoptable > 0) {
      if (pageId !== null) openBook(bookId, null);
      return;
    }
    // An incident book starts with its overview, an Akte with its documents.
    if (book.summary.kind === "incident" || book.summary.kind === "akte" || book.summary.kind === "hefte") {
      if (pageId !== null) openBook(bookId, null);
      return;
    }
    let remembered: string | null = null;
    try {
      remembered = localStorage.getItem(positionKey);
    } catch {
      /* storage off */
    }
    const first = allPages(book).find((p) => p.id === remembered) ?? allPages(book)[0];
    if (first) openBook(bookId, first.id);
    else if (pageId !== null) openBook(bookId, null);
  }, [book, page, pageId, bookId, openBook, positionKey, adoptable]);

  useCloseGuard(flushAll, setCloser, paneKey, setCloseError);

  /** Ctrl+click on a link in the page: web links go to the browser, references open in the app. */
  async function followLink(href: string, from: string | null = page?.id ?? null, newTab = false) {
    if (/^(https?|mailto):/i.test(href)) {
      openUrl(href).catch((e) => setError(`Link konnte nicht geöffnet werden: ${errText(e)}`));
      return;
    }
    if (/^<?\.\.\/dateien\//.test(href) && ["text", "other"].includes(groupOf(extOf(href.replace(/>$/, ""))))) {
      // A log, a config, a capture …: a look in the preview first (no program needed).
      setPreview(href);
      return;
    }
    if (/^<?\.\.\/(bilder|dateien)\//.test(href)) {
      // A file of this book (music, video, document …): open it with its Windows program.
      openAttachment(bookId, href).catch((e) => setError(`Datei konnte nicht geöffnet werden: ${errText(e)}`));
      return;
    }
    if (!from) return;
    try {
      const target = await resolveLink(from, href);
      if (!target) setError("Verweis-Ziel gibt es nicht mehr.");
      // Another book (or a runbook from an incident) opens in a tab of its own: this one stays.
      else await leave(() => openBook(target.bookId, target.pageId, { newTab: newTab || target.bookId !== bookId }));
    } catch (e) {
      setError(`Verweis konnte nicht geöffnet werden: ${errText(e)}`);
    }
  }

  /** Marks a page as runbook (or not); the open page is saved first and then reloads. */
  async function toggleRunbook(id: string, on: boolean) {
    try {
      if (id === page?.id) await flushAll();
      await setRunbook(id, on);
      runbooksChanged();
      if (id === page?.id) await editorRef.current?.reload?.();
    } catch (e) {
      setError(`${on ? "Als Runbook markieren" : "Runbook-Markierung entfernen"} ging nicht: ${errText(e)}`);
    }
  }

  /** Creates a runbook for `system` and opens it for editing. */
  async function createRunbook(system: string, chapterId: string, title: string) {
    setNewRunbookFor(null);
    try {
      await flushAll();
      const created = await createPage(chapterId, title, null, newRunbookMarkdown(title, system, team?.userName ?? ""));
      runbooksChanged();
      openBook(bookOfChapter(chapterId), created.id);
      setEditing(true);
    } catch (e) {
      setError(`Runbook nicht angelegt: ${errText(e)}`);
    }
  }

  /** Flushes, then runs `next`; a failed save keeps the user where they are. */
  async function leave(next: () => void) {
    try {
      await flushAll();
      next();
    } catch (e) {
      setError(e instanceof UnresolvedConflictError ? e.message : `Speichern fehlgeschlagen: ${errText(e)}`);
    }
  }

  // The navigation on the left saves the open page before it leaves the book.
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    setLeaveGuard((next) => void leaveRef.current(next));
    return () => setLeaveGuard(null);
  }, [setLeaveGuard]);

  // "Lokal gespeichert · Heute, 14:27": when the page's file last changed, or
  // our own save in this session if that is newer.
  const [ownSave, setOwnSave] = useState<{ pageId: string; at: number } | null>(null);
  const wasDirty = useRef(false);
  const onDirty = (d: boolean) => {
    if (wasDirty.current && !d && pageIdRef.current) setOwnSave({ pageId: pageIdRef.current, at: Date.now() });
    wasDirty.current = d;
    setDirty(d);
  };
  const savedAt = Math.max(page?.modified ?? 0, ownSave && ownSave.pageId === page?.id ? ownSave.at : 0) || null;

  const [panelTab, setPanelTab] = useState<PanelTab>("outline");
  const [treeHidden, setTreeHiddenState] = useState(() => readFlag(TREE_KEY));
  const setTreeHidden = (on: boolean) => {
    writeFlag(TREE_KEY, on);
    setTreeHiddenState(on);
  };
  // Shared shelf: editing needs the page's lock.
  const readOnlyArea = shared && !!team?.readOnly;
  const {
    state: lock,
    retry: retryLock,
    takeOver,
  } = usePageLock(page?.kind === "markdown" && !readOnlyArea ? page.id : null, shared && editing);
  const otherLocks = useOtherLocks(shared);
  const canEdit = editing && !readOnlyArea && (!shared || lock.kind === "mine");

  // Scrolling on past the end (or the top) of a page turns to the next (previous) one, in the same tab.
  const mainRef = useRef<HTMLElement>(null);
  const arriveAtEnd = useRef(false);
  const turning = useRef(false);
  const flip = useFlip(mainRef, {
    // An e-book turns its own pages (and its frame does not scroll).
    enabled: !!page && !editing && page.kind !== "epub",
    keys: paneActive,
    prev: around.prev,
    next: around.next,
    page: page?.id ?? null,
    onFlip: (dir: FlipDir) => turnPage(dir),
  });
  function turnPage(dir: FlipDir) {
    const target = dir === "next" ? around.next : around.prev;
    // One turn at a time, even when saving the page takes a while.
    if (!target || !page || turning.current) return;
    turning.current = true;
    void leave(() => {
      // Only a turn that happens says where to arrive (a refused save leaves it alone).
      arriveAtEnd.current = dir === "prev";
      openBook(bookId, target.id);
    }).finally(() => {
      turning.current = false;
    });
  }
  const turnRef = useRef(turnPage);
  turnRef.current = turnPage;
  useFullscreenArrows(fullscreen.on, paneActive, page, canEdit, turnRef);
  useArriveAtEnd(arriveAtEnd, mainRef, page?.id);

  /** Shows a page, chapter or the book itself in the Explorer. */
  const reveal = (id: string) => {
    if (!shelfPath) return;
    const failed = (e: unknown) => setError(`Explorer konnte nicht geöffnet werden: ${errText(e)}`);
    // The book: its folder opens. A chapter or page: its folder opens with it selected.
    invoke<void>("reveal_shelf_item", { id, select: id !== bookId }).catch(failed);
  };
  const [confirmTakeOver, setConfirmTakeOver] = useState(false);
  const [idleNote, setIdleNote] = useState(false);
  // A page left open in edit mode would stay locked for the others: end editing when idle.
  useIdle(shared && canEdit, IDLE_MS, () => {
    void leave(() => {
      setEditing(false);
      setIdleNote(true);
    });
  });
  const editedByOther = page ? (lock.kind === "taken" ? lock.by : otherLocks.get(page.id)) : undefined;
  const incidentBook = book?.summary.kind === "incident";
  const logbookBook = book?.summary.kind === "logbuch";
  const akteBook = book?.summary.kind === "akte";
  const { akteLoose, recount: recountAkte } = useAkteLoose(akteBook, bookId, page?.id);
  /** Magazines: the covers are the start; issues dropped anywhere on the book go there. */
  const hefteBook = book?.summary.kind === "hefte";
  const [heftDrop, setHeftDrop] = useState<Incoming[] | null>(null);
  const { docListIds, loadDocLists } = useDocLists(bookId);
  const { systemsPageId, systems } = useIncidentSystems(book, incidentBook);
  // Reading: a calm page without the tools that only serve editing.
  const reading = page?.kind === "markdown" && !canEdit;
  const showVersions = () => {
    setDetailsOpen(true);
    setFocusMode(false);
    setPanelTab("versions");
  };
  // Comments: counts for the tree, and a click on a marked passage opens its comment.
  const { commentCounts, loadCommentCounts } = useCommentCounts(bookId, book);
  const [activeComment, setActiveComment] = useState<string | null>(null);
  /** A place just marked in a PDF: the comments panel opens to comment on it. */
  const [pdfMark, setPdfMark] = useState<{ quote: string; area: PdfArea; n: number } | null>(null);
  useEffect(() => {
    setActiveComment(null);
    setPdfMark(null);
    if (!page) return;
    // Opened at a comment (a question to me): the comments show it, ready to answer.
    const show = () => {
      const asked = takeComment(page.id);
      if (!asked) return;
      setActiveComment(asked);
      setDetailsOpen(true);
      setFocusMode(false);
      setPanelTab("comments");
    };
    show();
    const mine = (e: Event) => (e as CustomEvent<string>).detail === page.id && show();
    window.addEventListener(OPEN_COMMENT, mine);
    return () => window.removeEventListener(OPEN_COMMENT, mine);
    // Only when another page is shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id]);
  useEffect(() => {
    const onClick = (e: Event) => {
      // Two books side by side: the comment was clicked in the half in front.
      if (!paneActiveRef.current) return;
      setActiveComment((e as CustomEvent<string>).detail);
      setDetailsOpen(true);
      setFocusMode(false);
      setPanelTab("comments");
    };
    window.addEventListener(COMMENT_CLICKED, onClick);
    return () => window.removeEventListener(COMMENT_CLICKED, onClick);
  }, []);

  const panelFor = (editor: Editor | null) =>
    book && page && detailsOpen && !focused ? (
      <PagePanel
        // Not page.id alone: the page view beside it already uses that key.
        key={`panel:${page.id}`}
        pageId={page.id}
        editor={editor}
        tab={panelTab}
        onTab={setPanelTab}
        onOpen={(b, p) => void leave(() => openBook(b, p, { newTab: b !== bookId }))}
        onShowVersion={(id) => editorRef.current?.showHistory(id)}
        bookmarks={allPages(book).filter((p) => bookmarks.includes(p.id))}
        onOpenBookmark={(id) => void leave(() => openBook(bookId, id))}
        userName={team?.userName ?? ""}
        people={people}
        activeComment={activeComment}
        pendingMark={pdfMark}
        openComments={commentCounts.get(page.id) ?? 0}
        onCommentsChanged={loadCommentCounts}
        onError={setError}
      />
    ) : null;

  const [akteDropping, setAkteDropping] = useState(false);
  const [akteRev, setAkteRev] = useState(0);
  const [akteNew, setAkteNew] = useState<string[] | null>(null);
  /** Files dropped onto an Akte: in, then its overview shows them to be filed. */
  const dropIntoAkte = async (files: File[]) => {
    setAkteDropping(false);
    if (!(await mayChange())) return;
    const names: string[] = [];
    const failed: string[] = [];
    for (const f of files) {
      try {
        names.push(await akteImport(bookId, f.name, new Uint8Array(await f.arrayBuffer())));
      } catch (err) {
        failed.push(`„${f.name}“ nicht übernommen: ${errText(err)}`);
      }
    }
    if (failed.length) setError(failed.join(" · "));
    if (names.length) {
      setAkteNew(names);
      setAkteRev((n) => n + 1);
      if (page) void leave(() => openBook(bookId, null));
    }
  };
  const chapterOfPage = page ? book?.chapters.find((c) => c.pages.some((p) => p.id === page.id)) : undefined;

  return (
    <div className={`book-view${focused ? " folio-focus" : ""}${fullscreen.on ? " book-fullscreen" : ""}${reading ? " reading" : ""}`}>
      <BookCrumbs
        book={book}
        page={page}
        chapterOfPage={chapterOfPage}
        showTreeButton={treeHidden && !focused}
        withOverview={incidentBook || akteBook || hefteBook}
        overviewTitle={akteBook ? "Zur Akte" : hefteBook ? "Alle Hefte" : "Alle Incidents"}
        onShowTree={() => setTreeHidden(false)}
        onShelf={() => void leave(() => openShelf("shelf"))}
        onBookStart={() =>
          void leave(() => openBook(bookId, incidentBook || akteBook || hefteBook || !book ? null : (allPages(book)[0]?.id ?? null)))
        }
        onOverview={() => void leave(() => openBook(bookId, null))}
      />
      <div
        className={`book-body${akteDropping ? " akte-dropping" : ""}`}
        // An Akte takes files dropped anywhere on it (also on an open document or the chapter
        // list): they wait under "Noch zuzuordnen". Caught first, so nothing else imports them.
        onDragOverCapture={(e) => {
          if (!akteBook || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.stopPropagation();
          if (!akteDropping) setAkteDropping(true);
        }}
        onDragLeave={(e) => {
          if (akteBook && !e.currentTarget.contains(e.relatedTarget as Node | null)) setAkteDropping(false);
        }}
        onDropCapture={(e) => {
          // Issues dropped on an open issue (or the chapter list) go to the covers, which take them in.
          if (hefteBook && page && e.dataTransfer.files?.length) {
            e.preventDefault();
            e.stopPropagation();
            const files = Array.from(e.dataTransfer.files);
            void leave(() => {
              setHeftDrop(files.map((f) => ({ name: f.name, bytes: async () => new Uint8Array(await f.arrayBuffer()) })));
              openBook(bookId, null);
            });
            return;
          }
          if (!akteBook || !e.dataTransfer.files?.length) return;
          e.preventDefault();
          e.stopPropagation();
          void dropIntoAkte(Array.from(e.dataTransfer.files));
        }}
      >
        {akteDropping && (
          <div className="akte-drop-hint" aria-live="polite">
            Dateien hier ablegen – sie kommen in die Akte unter „Noch zuzuordnen“.
          </div>
        )}
        {book && !focused && !treeHidden && (
          <CommentCountsContext.Provider value={commentCounts}>
            <OtherLocksContext.Provider value={otherLocks}>
              <Sidebar
                book={book}
                onHide={() => setTreeHidden(true)}
                onMovedAway={(b, p) => openBook(b, p)}
                activePageId={page?.id ?? null}
                activeDirty={dirty}
                onBack={() => void leave(() => openShelf())}
                // Save first, so the export has the latest text.
                onExport={() => void leave(() => setShowExport(true))}
                onOpenPage={(id, opts) => {
                  if (opts?.beside) void leave(() => openBook(bookId, id, { beside: true }));
                  else if (opts?.newTab) void leave(() => openBook(bookId, id, { newTab: true }));
                  else if (id !== pageId) void leave(() => openBook(bookId, id));
                }}
                onReveal={reveal}
                onBeforeChange={async () => {
                  setBusy(true);
                  await flushAll();
                }}
                mayChange={mayChange}
                lockState={book.summary.locked ? (lockedNow ? "locked" : "open") : null}
                onToggleLock={() =>
                  void setBookLocked(bookId, !book.summary.locked).then(
                    (summary) => {
                      setBook((b) => (b && b.summary.id === summary.id ? { ...b, summary } : b));
                      if (summary.locked) {
                        setUnlockedBook(null);
                        setEditingBook(null);
                      }
                    },
                    (e) => setError(errText(e)),
                  )
                }
                overview={
                  akteBook ? { count: akteLoose, active: !page, onOpen: () => void leave(() => openBook(bookId, null)) } : undefined
                }
                onBookChanged={(fresh, active) => {
                  setBusy(false);
                  setBook(fresh);
                  if (active !== pageId) openBook(bookId, active);
                }}
                onError={(msg) => {
                  setBusy(false);
                  setError(msg);
                }}
                runbookIds={runbookIds}
                docListIds={docListIds}
                onToggleDocList={
                  incidentBook || akteBook
                    ? undefined
                    : (id, on) =>
                        void (async () => {
                          try {
                            if (id === page?.id) await flushAll();
                            await setDocList(id, on);
                            loadDocLists();
                            if (id === page?.id) await editorRef.current?.reload?.();
                          } catch (e) {
                            setError(errText(e));
                          }
                        })()
                }
                onToggleRunbook={incidentBook ? undefined : (id, on) => void toggleRunbook(id, on)}
              />
            </OtherLocksContext.Provider>
          </CommentCountsContext.Provider>
        )}
        <main className="book-main" ref={mainRef}>
          <FlipBar state={flip} prev={around.prev} next={around.next} />
          {fullscreen.on && book && (
            <FullscreenBar
              shown={barShown}
              title={book.summary.title}
              pageTitle={page?.title}
              hasPrev={!!around.prev}
              hasNext={!!around.next}
              onPrev={() => turnPage("prev")}
              onNext={() => turnPage("next")}
              onExit={fullscreen.exit}
            />
          )}
          <TabBar
            tabs={[]}
            activeId={pageId}
            onOpen={() => {}}
            dirty={dirty}
            savedAt={savedAt}
            editable={page?.kind === "markdown" && !readOnlyArea}
            editing={canEdit}
            busy={busy}
            onEdit={() => (editing ? retryLock() : setEditing(true))}
            onDone={() => void leave(() => setEditing(false))}
            onShowVersions={showVersions}
            onExport={() => void leave(() => setShowExport(true))}
            bookmarked={!!page && bookmarks.includes(page.id)}
            onToggleBookmark={page ? () => toggleBookmark(page.id) : undefined}
            panelOpen={detailsOpen}
            onTogglePanel={() => setDetailsOpen((v) => !v)}
            focusMode={focusMode}
            onToggleFocus={() => setFocusMode((v) => !v)}
            fullscreen={fullscreen.on}
            onToggleFullscreen={fullscreen.toggle}
            onReveal={page ? () => reveal(page.id) : undefined}
          />
          {error && (
            <div className="book-error" role="alert">
              <span>{error}</span>
              <button type="button" aria-label="Meldung schließen" onClick={() => setError(null)}>
                ×
              </button>
            </div>
          )}
          <LockBanners
            markdown={page?.kind === "markdown"}
            shared={shared}
            editing={editing}
            lock={lock}
            editedByOther={editedByOther}
            idleNote={idleNote}
            onRetry={retryLock}
            onTakeOver={() => setConfirmTakeOver(true)}
            onReadOnly={() => setEditing(false)}
            onIdleNoteSeen={() => setIdleNote(false)}
          />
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
              editing={canEdit}
              warnSecrets={shared}
              keepTicked={!!incidentBook}
              people={people}
              onEditingChange={setEditing}
              onFollowLink={(href) => void followLink(href)}
              panel={panelFor}
              header={
                incidentBook
                  ? (ctx) => (
                      <IncidentBar
                        ctx={ctx}
                        pageId={page.id}
                        shelf={shelfPath ?? ""}
                        bookId={bookId}
                        title={page.title}
                        systems={systems}
                        onOpenRunbook={(href) => void followLink(href, systemsPageId, true)}
                        runbooks={runbooks}
                        onOpenPage={(id) => void leave(() => openBook(bookOfPage(id), id, { newTab: true }))}
                        onCreateRunbook={setNewRunbookFor}
                        userName={team?.userName ?? ""}
                        blockedBy={editedByOther?.user}
                        readOnly={readOnlyArea}
                        people={people}
                        onError={setError}
                      />
                    )
                  : logbookBook
                    ? (ctx) => (
                        <LogbookBar
                          ctx={ctx}
                          pageId={page.id}
                          shelf={shelfPath ?? ""}
                          bookId={bookId}
                          server={page.title}
                          userName={team?.userName ?? ""}
                          onError={setError}
                        />
                      )
                    : (ctx) => (
                        <RunbookBar
                          ctx={ctx}
                          info={runbooks.find((r) => r.pageId === page.id)}
                          people={people}
                          knownSystems={[...new Set(runbooks.flatMap((r) => r.systems))]}
                          readOnly={readOnlyArea || !!editedByOther}
                        />
                      )
              }
            />
          )}
          {newRunbookFor && (
            <NewRunbookDialog
              system={newRunbookFor}
              preferBookId={runbooks[0] && bookOfPage(runbooks[0].pageId)}
              onCancel={() => setNewRunbookFor(null)}
              onCreate={(chapterId, title) => void createRunbook(newRunbookFor, chapterId, title)}
            />
          )}
          {akteBook && !page && book && (
            <AkteView
              key={`${bookId}|${akteRev}`}
              bookId={bookId}
              title={book.summary.title}
              stack={akteNew}
              onOpenPage={(id) => openBook(bookId, id)}
              onError={setError}
            />
          )}
          {hefteBook && !page && book && (
            <HefteView
              book={book}
              shelf={shelfPath ?? ""}
              onOpenPage={(id) => openBook(bookId, id)}
              onChanged={reload}
              onError={setError}
              incoming={heftDrop}
              onIncomingTaken={() => setHeftDrop(null)}
            />
          )}
          {(adoptable ?? 0) > 0 && !page && (
            <div className="book-placeholder book-adopt">
              <p>
                Dieser Ordner enthält {adoptable} Unterordner mit Dateien. Sollen daraus Akten werden? Die Dateien bleiben, wo sie sind, und
                stehen danach unter „Noch zuzuordnen“.
              </p>
              <button
                type="button"
                onClick={() =>
                  void akteAdopt(bookId, null).then(
                    () => openShelf(),
                    (e) => setError(errText(e)),
                  )
                }
              >
                Als Akten übernehmen
              </button>
            </div>
          )}
          {incidentBook && !page && (
            <IncidentBoard
              bookId={bookId}
              title={book.summary.title}
              onOpen={(id) => openBook(bookId, id)}
              onCreated={(id) => {
                void reload().then(() => {
                  openBook(bookId, id);
                  setEditing(true);
                });
              }}
              onError={setError}
            />
          )}
          {page?.kind === "file" && (
            <div className="pdf-area">
              <FileView key={page.id} pageId={page.id} title={page.title} modified={page.modified} onError={setError} />
              {panelFor(null)}
            </div>
          )}
          {page?.kind === "epub" && (
            <div className="pdf-area">
              <EpubView
                key={page.id}
                pageId={page.id}
                title={page.title}
                shelf={shelfPath ?? undefined}
                active={paneActive}
                onPastEnd={() => turnPage("next")}
                onBeforeStart={() => turnPage("prev")}
                onError={setError}
              />
              {panelFor(null)}
            </div>
          )}
          {page?.kind === "pdf" && (
            <div className="pdf-area">
              <PdfView
                key={page.id}
                pageId={page.id}
                title={page.title}
                paged={fullscreen.on && paneActive}
                shelf={shelfPath ?? undefined}
                stamp={book?.summary.kind === "akte" && !readOnlyArea ? { userName: team?.userName ?? "" } : undefined}
                mayChange={mayChange}
                onMark={(m) => {
                  setPdfMark({ ...m, n: Date.now() });
                  setPanelTab("comments");
                  setDetailsOpen(true);
                }}
                onOpenComment={(id) => {
                  setActiveComment(id);
                  setPanelTab("comments");
                  setDetailsOpen(true);
                }}
                onPastEnd={() => turnPage("next")}
                onBeforeStart={() => turnPage("prev")}
                onError={setError}
                onConverted={(id) => {
                  void reload().then(() => openBook(bookId, id));
                }}
              />
              {panelFor(null)}
            </div>
          )}
          {book && !page && !incidentBook && !akteBook && !hefteBook && adoptable === 0 && allPages(book).length === 0 && (
            <div className="book-placeholder">Dieses Buch hat noch keine Seiten.</div>
          )}
        </main>
      </div>
      {showExport && book && (
        <ExportDialog
          book={book}
          current={page ? { chapterId: book.chapters.find((c) => c.pages.some((p) => p.id === page.id))!.id, pageId: page.id } : undefined}
          onClose={() => setShowExport(false)}
        />
      )}
      {confirmTakeOver && lock.kind === "taken" && (
        <ConfirmDialog
          label="Sperre aufheben"
          message={`Die Sperre von ${lock.by.user} aufheben und die Seite selbst bearbeiten?`}
          detail={`Nur tun, wenn ${lock.by.user} nicht mehr daran arbeitet (z. B. die Seite offen gelassen hat). Was ${lock.by.user} noch nicht gespeichert hat, wird dann nicht mehr gespeichert.`}
          confirmLabel="Sperre aufheben"
          danger
          onCancel={() => setConfirmTakeOver(false)}
          onConfirm={() => {
            setConfirmTakeOver(false);
            takeOver();
          }}
        />
      )}
      {askUnlock && (
        <ConfirmDialog
          label="Buch gesperrt"
          message={`„${book?.summary.title ?? ""}“ ist gesperrt, damit nichts aus Versehen geändert wird. Trotzdem bearbeiten? Sobald du das Buch verlässt, ist es wieder gesperrt; ganz aufheben geht im Buchmenü.`}
          confirmLabel="Für diesmal entsperren"
          onCancel={() => {
            askUnlock(false);
            setAskUnlock(null);
          }}
          onConfirm={() => {
            setUnlockedBook(bookId);
            askUnlock(true);
            setAskUnlock(null);
          }}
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
      {preview && <AttachmentPreview bookId={bookId} href={preview} onClose={() => setPreview(null)} onError={setError} />}
    </div>
  );
}
