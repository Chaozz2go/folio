/**
 * A page that should open ready to type, with the cursor at its end (the day's note after
 * "Notiz"). Asked for before opening it; the editor takes the request once when it loads the page.
 */
let wanted: string | null = null;

export function requestEditAtEnd(pageId: string) {
  wanted = pageId;
}

/** Whether `pageId` was asked to open for typing at its end (answers true only once). */
export function takeEditAtEnd(pageId: string): boolean {
  if (wanted !== pageId) return false;
  wanted = null;
  return true;
}
