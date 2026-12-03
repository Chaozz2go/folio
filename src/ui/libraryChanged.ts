/**
 * Folio's own changes to the books (favourite, new, deleted, renamed) reach no file watcher:
 * this event tells the navigation to read the books again.
 */
export const LIBRARY_CHANGED = "folio:library-changed";

export const libraryChanged = () => window.dispatchEvent(new CustomEvent(LIBRARY_CHANGED));
