import { useEffect, useRef } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { Page } from "../api/types";
import { openAttachment, resolveLink } from "../api/shelf";
import { extOf, groupOf } from "../files/fileKinds";
import type { LeaveGuard, OpenOpts } from "../state/AppState";
import { UnresolvedConflictError } from "./ConflictDialog";
import { errText } from "./bookViewUtil";
import { useFlip, type FlipDir } from "./useFlip";
import { useArriveAtEnd, useFullscreenArrows } from "./usePageTurnKeys";

type OpenBook = (bookId: string, pageId?: string | null, opts?: OpenOpts) => void;

/**
 * Leaving the open page: everything that leaves it (a link, a page turn, the navigation on
 * the left) saves it first; a failed save keeps the user where they are.
 */
export function useLeave({
  flushAll,
  setLeaveGuard,
  bookId,
  pageId,
  openBook,
  onPreview,
  onError,
}: {
  flushAll: () => Promise<void>;
  setLeaveGuard: (guard: LeaveGuard | null) => void;
  bookId: string;
  /** The open page, the start of relative links. */
  pageId: string | null;
  openBook: OpenBook;
  /** A text file of the book to look at in the preview. */
  onPreview: (href: string) => void;
  onError: (message: string) => void;
}) {
  /** Flushes, then runs `next`; a failed save keeps the user where they are. */
  async function leave(next: () => void) {
    try {
      await flushAll();
      next();
    } catch (e) {
      onError(e instanceof UnresolvedConflictError ? e.message : `Speichern fehlgeschlagen: ${errText(e)}`);
    }
  }

  // The navigation on the left saves the open page before it leaves the book.
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    setLeaveGuard((next) => void leaveRef.current(next));
    return () => setLeaveGuard(null);
  }, [setLeaveGuard]);

  /** Ctrl+click on a link in the page: web links go to the browser, references open in the app. */
  async function followLink(href: string, from: string | null = pageId, newTab = false) {
    if (/^(https?|mailto):/i.test(href)) {
      openUrl(href).catch((e) => onError(`Link konnte nicht geöffnet werden: ${errText(e)}`));
      return;
    }
    if (/^<?\.\.\/dateien\//.test(href) && ["text", "other"].includes(groupOf(extOf(href.replace(/>$/, ""))))) {
      // A log, a config, a capture …: a look in the preview first (no program needed).
      onPreview(href);
      return;
    }
    if (/^<?\.\.\/(bilder|dateien)\//.test(href)) {
      // A file of this book (music, video, document …): open it with its Windows program.
      openAttachment(bookId, href).catch((e) => onError(`Datei konnte nicht geöffnet werden: ${errText(e)}`));
      return;
    }
    if (!from) return;
    try {
      const target = await resolveLink(from, href);
      if (!target) onError("Verweis-Ziel gibt es nicht mehr.");
      // Another book (or a runbook from an incident) opens in a tab of its own: this one stays.
      else await leave(() => openBook(target.bookId, target.pageId, { newTab: newTab || target.bookId !== bookId }));
    } catch (e) {
      onError(`Verweis konnte nicht geöffnet werden: ${errText(e)}`);
    }
  }

  return { leave, followLink };
}

/**
 * Turning pages in the order of the sidebar: scrolling on past the end (or the top) of a page,
 * ← and → in full screen, and the buttons of the full-screen bar. Turned back, the previous
 * page shows its end.
 */
export function usePageTurns({
  page,
  around,
  editing,
  canEdit,
  paneActive,
  fullscreen,
  bookId,
  openBook,
  leave,
}: {
  page: Page | null;
  around: { prev: Page | null; next: Page | null };
  editing: boolean;
  canEdit: boolean;
  /** This half is in front (two books side by side). */
  paneActive: boolean;
  fullscreen: boolean;
  bookId: string;
  openBook: OpenBook;
  leave: (next: () => void) => Promise<void>;
}) {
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
  useFullscreenArrows(fullscreen, paneActive, page, canEdit, turnRef);
  useArriveAtEnd(arriveAtEnd, mainRef, page?.id);
  return { mainRef, flip, turnPage };
}
