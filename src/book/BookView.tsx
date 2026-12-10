import { OPEN_COMMENT, takeComment } from "../comments/openComment";
import { useCallback, useEffect, useRef, useState } from "react";
import { bookOfChapter, bookOfPage } from "../shelf/ids";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  commentCounts as fetchCommentCounts,
  createPage,
  loadBook,
  openAttachment,
  readPage,
  resolveLink,
  setBookmark,
  setRunbook,
} from "../api/shelf";
import { neighbors } from "./flip";
import { FlipBar, useFlip, type FlipDir } from "./useFlip";
import { forget, forgetAll, keep, prefetch } from "./pageCache";
import { RunbookBar } from "../runbook/RunbookBar";
import { NewRunbookDialog } from "../runbook/NewRunbookDialog";
import { newRunbookMarkdown } from "../runbook/runbook";
import { runbooksChanged, useRunbooks } from "../runbook/useRunbooks";
import { COMMENT_CLICKED } from "../comments/CommentMarks";
import { COMMENTS_CHANGED } from "../comments/QuickComment";
import type { Book, Page } from "../api/types";
import { useApp, useShelfChanged } from "../state/AppState";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import type { Editor } from "@tiptap/core";
import { BookOpen, ChevronLeft, ChevronRight, Lock, Minimize2, PanelLeftOpen, PencilLine } from "lucide-react";
import { useFullscreen } from "./useFullscreen";
import { HefteView, type Incoming } from "../hefte/HefteView";
import { EpubView } from "../epub/EpubView";
import type { PdfArea } from "../comments/pdfAreas";
import { IncidentBar, type SystemEntry } from "../incident/IncidentBar";
import { FileView } from "../files/FileView";
import { AttachmentPreview } from "../files/AttachmentPreview";
import { LogbookBar } from "../logbook/LogbookBar";
import { extOf, groupOf } from "../files/fileKinds";
import { readSystems } from "../incident/incident";
import { IncidentBoard } from "../incident/IncidentBoard";
import { AkteView } from "../akte/AkteView";
import { akteAdopt, akteAdoptable, akteImport, akteLooseCount, closeToTray, listDocLists, setBookLocked, setDocList } from "../api/shelf";
import { AKTE_CHANGED } from "../akte/events";
import { CommentCountsContext, IDLE_MS, OtherLocksContext, lockMessage, useIdle, useOtherLocks, usePageLock } from "./usePageLock";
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
import "./book.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const allPages = (book: Book): Page[] => book.chapters.flatMap((c) => c.pages);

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
    setAkteCountGen((g) => g + 1);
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

  // Bookmarks live in the book's buch.json and follow their pages through renames.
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

  /**
   * A plain folder holding folders of files (old Akten): how many could become Akten;
   * null while asking. Only folders without numbered chapters can be one.
   */
  const mayAdopt = !!book && !book.summary.kind && book.chapters.every((c) => !/^\d+ /.test(c.id.split("/").pop() ?? ""));
  /** The answer, with the book it is for (a stale answer of another book counts as not known yet). */
  const [adoptFor, setAdoptFor] = useState<{ bookId: string; n: number } | null>(null);
  const adoptable: number | null = !mayAdopt ? 0 : adoptFor?.bookId === bookId ? adoptFor.n : null;
  useEffect(() => {
    if (!mayAdopt) return;
    let cancelled = false;
    Promise.resolve()
      .then(() => akteAdoptable(bookId))
      .then(
        (n) => !cancelled && setAdoptFor({ bookId, n: typeof n === "number" ? n : 0 }),
        () => !cancelled && setAdoptFor({ bookId, n: 0 }),
      );
    return () => {
      cancelled = true;
    };
  }, [mayAdopt, bookId]);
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

  // Write pending edits before the window closes. Inside the app the app asks every open half
  // (two books side by side close the window only when both saved); alone, this view decides.
  useEffect(() => {
    if (setCloser) {
      setCloser(paneKey ?? "", async () => {
        try {
          await flushAll();
          return true;
        } catch (err) {
          // The editor's conflict dialog is open: the user decides first, nothing is written.
          if (!(err instanceof UnresolvedConflictError)) setCloseError(errText(err));
          return false;
        }
      });
      return () => setCloser(paneKey ?? "", null);
    }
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
          // (Visible again if it went to the notification area: the user has to answer.)
          void Promise.resolve()
            .then(() => win.show?.())
            .catch(() => {});
          if (err instanceof UnresolvedConflictError) return;
          // Never lose edits silently: let the user decide (fix the cause or close anyway).
          setCloseError(errText(err));
          return;
        }
        // Folio keeps running in the notification area: the window is only hidden.
        const toTray = await Promise.resolve()
          .then(() => closeToTray())
          .catch(() => false);
        if (toTray) return;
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
  }, [flushAll, setCloser, paneKey]);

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
  // Full screen: ← and → turn the pages of the book (a PDF turns its own pages first).
  useEffect(() => {
    if (!fullscreen.on || !paneActive || !page || page.kind === "pdf" || page.kind === "epub" || canEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (document.querySelector(".dialog-overlay, [role=dialog]")) return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        turnRef.current(e.key === "ArrowRight" ? "next" : "prev");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen.on, paneActive, page?.id, page?.kind, canEdit]);
  // Turned back: the previous page shows its end. PDF pages and pictures grow while they load,
  // so it follows for a moment, until the reader scrolls.
  useEffect(() => {
    if (!arriveAtEnd.current) return;
    arriveAtEnd.current = false;
    const main = mainRef.current;
    if (!main) return;
    let follow = true;
    const stop = (e: Event) => {
      // The swallowed rest of the flick that turned the page, or a modifier key alone, is not the reader scrolling.
      if (e.defaultPrevented) return;
      if (e instanceof KeyboardEvent && ["Shift", "Control", "Alt", "Meta", "AltGraph"].includes(e.key)) return;
      follow = false;
    };
    const toEnd = () => {
      const el = main.querySelector<HTMLElement>(".paper-bg, .file-view");
      if (follow && el) el.scrollTop = el.scrollHeight;
    };
    const timer = setInterval(toEnd, 100);
    const done = setTimeout(() => clearInterval(timer), 2000);
    toEnd();
    main.addEventListener("wheel", stop, { passive: true });
    main.addEventListener("pointerdown", stop);
    window.addEventListener("keydown", stop);
    return () => {
      clearInterval(timer);
      clearTimeout(done);
      main.removeEventListener("wheel", stop);
      main.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
    };
  }, [page?.id]);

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
  /** Files of the Akte not filed yet: shown beside its overview in the chapter tree. */
  const [akteLoose, setAkteLoose] = useState(0);
  const [akteCountGen, setAkteCountGen] = useState(0);
  useEffect(() => {
    setAkteLoose(0);
    if (!akteBook) return;
    let gone = false;
    const count = () =>
      void Promise.resolve()
        .then(() => akteLooseCount(bookId))
        .then(
          (n) => !gone && setAkteLoose(typeof n === "number" ? n : 0),
          () => {},
        );
    count();
    // Files copied into the folder by hand arrive without telling: looked for now and then.
    const t = setInterval(count, 30_000);
    window.addEventListener(AKTE_CHANGED, count);
    return () => {
      gone = true;
      clearInterval(t);
      window.removeEventListener(AKTE_CHANGED, count);
    };
  }, [akteBook, bookId, page?.id, akteCountGen]);
  /** Magazines: the covers are the start; issues dropped anywhere on the book go there. */
  const hefteBook = book?.summary.kind === "hefte";
  const [heftDrop, setHeftDrop] = useState<Incoming[] | null>(null);
  /** Pages marked as document list (for the page menu). */
  const [docListIds, setDocListIds] = useState<Set<string>>(new Set());
  const loadDocLists = useCallback(() => {
    Promise.resolve()
      .then(() => listDocLists())
      .then(
        (l) => setDocListIds(new Set((Array.isArray(l) ? l : []).map((x) => x.pageId))),
        () => {},
      );
  }, []);
  useEffect(loadDocLists, [loadDocLists, bookId]);
  // Incident books: the systems (with their runbooks) from "Vorgaben / Systeme".
  const systemsPageId =
    (incidentBook && book?.chapters.find((c) => c.title === "Vorgaben")?.pages.find((p) => p.title === "Systeme")?.id) || null;
  const [systems, setSystems] = useState<SystemEntry[]>([]);
  useEffect(() => {
    if (!systemsPageId) {
      setSystems([]);
      return;
    }
    let cancelled = false;
    readPage(systemsPageId).then(
      (md) => !cancelled && setSystems(readSystems(md)),
      () => !cancelled && setSystems([]),
    );
    return () => {
      cancelled = true;
    };
    // The page may change while the book is open (someone adds a system).
  }, [systemsPageId, book]);
  // Reading: a calm page without the tools that only serve editing.
  const reading = page?.kind === "markdown" && !canEdit;
  const showVersions = () => {
    setDetailsOpen(true);
    setFocusMode(false);
    setPanelTab("versions");
  };
  // Comments: counts for the tree, and a click on a marked passage opens its comment.
  const [commentCounts, setCommentCounts] = useState<Map<string, number>>(new Map());
  const loadCommentCounts = useCallback(() => {
    if (!bookId) return;
    try {
      fetchCommentCounts(bookId).then(
        (list) => setCommentCounts(new Map(list)),
        () => {},
      );
    } catch {
      // no backend (tests)
    }
  }, [bookId]);
  useEffect(loadCommentCounts, [loadCommentCounts, book]);
  useEffect(() => {
    window.addEventListener(COMMENTS_CHANGED, loadCommentCounts);
    return () => window.removeEventListener(COMMENTS_CHANGED, loadCommentCounts);
  }, [loadCommentCounts]);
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
      <nav className="crumbs" aria-label="Pfad">
        {treeHidden && !focused && (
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
        <button type="button" onClick={() => void leave(() => openShelf("shelf"))} title="Zum Bücherregal">
          Bücherregal
        </button>
        {/* The standard Regal says nothing: every book without its own Regal stands there. */}
        {book?.summary.regal && book.summary.regal !== "Allgemein" && (
          <>
            <ChevronRight size={15} strokeWidth={1.6} />
            <span className="crumb" title={`Regal „${book.summary.regal}“`}>
              {book.summary.regal}
            </span>
          </>
        )}
        <ChevronRight size={15} strokeWidth={1.6} />
        <button
          type="button"
          // Incident book and Akte start with their overview, any other book with its first page.
          onClick={() =>
            void leave(() => openBook(bookId, incidentBook || akteBook || hefteBook || !book ? null : (allPages(book)[0]?.id ?? null)))
          }
          title={`Buch „${book?.summary.title ?? ""}“: zum Anfang`}
        >
          {book?.summary.title ?? ""}
        </button>
        {(incidentBook || akteBook || hefteBook) && (
          <>
            <ChevronRight size={15} strokeWidth={1.6} />
            {page ? (
              <button
                type="button"
                onClick={() => void leave(() => openBook(bookId, null))}
                title={akteBook ? "Zur Akte" : hefteBook ? "Alle Hefte" : "Alle Incidents"}
              >
                Übersicht
              </button>
            ) : (
              <span className="crumb" aria-current="page">
                Übersicht
              </span>
            )}
          </>
        )}
        {/* A chapter named like its page ("Aufgaben" › "Aufgaben") would only say it twice. */}
        {page &&
          chapterOfPage &&
          !incidentBook &&
          !akteBook &&
          !hefteBook &&
          chapterOfPage.title.toLowerCase() !== page.title.toLowerCase() && (
            <>
              <ChevronRight size={15} strokeWidth={1.6} />
              <span className="crumb" title={`Kapitel „${chapterOfPage.title}“`}>
                {chapterOfPage.title}
              </span>
            </>
          )}
        {page && (
          <>
            <ChevronRight size={15} strokeWidth={1.6} />
            <span className="crumb" aria-current="page">
              {page.title}
            </span>
          </>
        )}
      </nav>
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
            <div className={`fullscreen-bar${barShown ? " shown" : ""}`} role="toolbar" aria-label="Vollbild">
              <button type="button" className="icon-btn" aria-label="Vorige Seite" disabled={!around.prev} onClick={() => turnPage("prev")}>
                <ChevronLeft size={18} />
              </button>
              <span className="fullscreen-title">
                {book.summary.title}
                {page && <> · {page.title}</>}
              </span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Nächste Seite"
                disabled={!around.next}
                onClick={() => turnPage("next")}
              >
                <ChevronRight size={18} />
              </button>
              <button type="button" className="fullscreen-exit" onClick={fullscreen.exit}>
                <Minimize2 size={15} />
                Vollbild beenden
              </button>
            </div>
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
          {shared && page?.kind === "markdown" && editing && lock.kind === "taken" && (
            <div className="lock-banner" role="status">
              <Lock size={16} />
              <span>{lockMessage(lock.by)} Du kannst sie lesen; bearbeiten geht, sobald sie fertig ist.</span>
              <button type="button" onClick={retryLock}>
                Erneut versuchen
              </button>
              <button type="button" onClick={() => setConfirmTakeOver(true)}>
                Sperre aufheben…
              </button>
              <button type="button" onClick={() => setEditing(false)}>
                Nur lesen
              </button>
            </div>
          )}
          {idleNote && !editing && (
            <div className="lock-banner info" role="status">
              <Lock size={16} />
              <span>Bearbeiten nach 15 Minuten ohne Eingabe beendet; alles ist gespeichert und die Seite für die anderen wieder frei.</span>
              <button type="button" onClick={() => setIdleNote(false)}>
                OK
              </button>
            </div>
          )}
          {shared && page?.kind === "markdown" && editing && (lock.kind === "lost" || lock.kind === "error") && (
            <div className="lock-banner" role="alert">
              <Lock size={16} />
              <span>
                {lock.kind === "lost"
                  ? "Die Sperre dieser Seite ist abgelaufen und jemand anderes bearbeitet sie jetzt. Deine letzten Änderungen findest du im Verlauf."
                  : `Die Seite konnte nicht gesperrt werden: ${lock.message}`}
              </span>
              <button type="button" onClick={retryLock}>
                Erneut versuchen
              </button>
            </div>
          )}
          {shared && page?.kind === "markdown" && !editing && editedByOther && (
            <div className="lock-banner info" role="status">
              <PencilLine size={16} />
              <span>{lockMessage(editedByOther)} Änderungen erscheinen hier von selbst.</span>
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
