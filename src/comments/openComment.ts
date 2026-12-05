/**
 * Opening a page at one of its comments (from "Meine Aufgaben" or the bell): the
 * book view takes the comment when the page is shown, or right away if it is open.
 */
export const OPEN_COMMENT = "folio:open-comment";
const pending = new Map<string, string>();

export function requestComment(pageId: string, commentId: string) {
  pending.set(pageId, commentId);
  window.dispatchEvent(new CustomEvent(OPEN_COMMENT, { detail: pageId }));
}

/** The comment asked for on this page (once). */
export function takeComment(pageId: string): string | null {
  const id = pending.get(pageId) ?? null;
  pending.delete(pageId);
  return id;
}
