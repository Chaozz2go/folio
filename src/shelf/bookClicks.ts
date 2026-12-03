import type { MouseEvent } from "react";
import type { BookSummary } from "../api/types";

/**
 * A book's cover outside the shelf (start page, team page) acts as on the shelf: a click opens
 * it, Ctrl/⌘-click or the middle button opens it in a new tab, a right click shows its menu.
 */
export function bookClicks(
  book: BookSummary,
  open: (id: string) => void,
  openInNewTab: (id: string) => void,
  onMenu?: (book: BookSummary, x: number, y: number) => void,
) {
  return {
    onClick: (e: MouseEvent) => (e.ctrlKey || e.metaKey ? openInNewTab(book.id) : open(book.id)),
    onAuxClick: (e: MouseEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      openInNewTab(book.id);
    },
    onContextMenu: onMenu
      ? (e: MouseEvent) => {
          e.preventDefault();
          onMenu(book, e.clientX, e.clientY);
        }
      : undefined,
  };
}
