import { useCallback, useEffect, useState } from "react";
import type { Book } from "../api/types";
import { akteAdoptable, akteLooseCount, commentCounts as fetchCommentCounts, listDocLists, readPage } from "../api/shelf";
import { AKTE_CHANGED } from "../akte/events";
import { COMMENTS_CHANGED } from "../comments/QuickComment";
import type { SystemEntry } from "../incident/IncidentBar";
import { readSystems } from "../incident/incident";

/**
 * A plain folder holding folders of files (old Akten): how many could become Akten;
 * null while asking. Only folders without numbered chapters can be one.
 */
export function useAdoptable(book: Book | null, bookId: string): number | null {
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
  return adoptable;
}

/**
 * Files of the Akte not filed yet: shown beside its overview in the chapter tree.
 * `recount` asks again (e.g. after files of the book changed outside the app).
 */
export function useAkteLoose(akteBook: boolean, bookId: string, pageId: string | undefined) {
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
  }, [akteBook, bookId, pageId, akteCountGen]);
  const recount = useCallback(() => setAkteCountGen((g) => g + 1), []);
  return { akteLoose, recount };
}

/** Pages marked as document list (for the page menu). */
export function useDocLists(bookId: string) {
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
  return { docListIds, loadDocLists };
}

/** Incident books: the systems (with their runbooks) from "Vorgaben / Systeme". */
export function useIncidentSystems(book: Book | null, incidentBook: boolean) {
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
  return { systemsPageId, systems };
}

/** Open comments per page, for the chapter tree; asked again when comments change. */
export function useCommentCounts(bookId: string, book: Book | null) {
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
  return { commentCounts, loadCommentCounts };
}
