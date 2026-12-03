/**
 * A page that should open ready to type, with the cursor at its end (the day's note after
 * "Notiz"). Asked for before opening it; the editor takes the request once when it loads the page.
 */
let wanted: { pageId: string; at: number } | null = null;
/** A request not taken by then is forgotten (the page did not open right away). */
const FRESH_MS = 10_000;

/** Fired on the window when a page asked for is already open: it reloads and starts typing at its end. */
export const EDIT_AT_END = "folio:edit-at-end";

export function requestEditAtEnd(pageId: string) {
  wanted = { pageId, at: Date.now() };
  window.dispatchEvent(new CustomEvent(EDIT_AT_END, { detail: pageId }));
}

/** Whether `pageId` was asked to open for typing at its end (answers true only once). */
export function takeEditAtEnd(pageId: string): boolean {
  if (!wanted || wanted.pageId !== pageId || Date.now() - wanted.at > FRESH_MS) return false;
  wanted = null;
  return true;
}
