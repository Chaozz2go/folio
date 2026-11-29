import type { Book } from "../api/types";

/**
 * The page ids of a book per chapter, in order. Used to find the open page again
 * after a structural change renamed files: titles are not unique ("Neue Seite"),
 * positions are.
 */
export type Layout = { chapterId: string; pages: string[] }[];

export const layoutOf = (book: Book): Layout =>
  book.chapters.map((c) => ({ chapterId: c.id, pages: c.pages.map((p) => p.id) }));

/** Layout after deleting a chapter or page. */
export const removeFromLayout = (layout: Layout, id: string): Layout =>
  layout
    .filter((c) => c.chapterId !== id)
    .map((c) => ({ ...c, pages: c.pages.filter((p) => p !== id) }));

/** Layout after reordering the chapters to `orderedIds`. */
export const reorderLayout = (layout: Layout, orderedIds: string[]): Layout =>
  orderedIds.flatMap((id) => layout.filter((c) => c.chapterId === id));

/** Layout after moving a page to `index` of a chapter (like the backend: removed first, then inserted). */
export function moveInLayout(
  layout: Layout,
  pageId: string,
  targetChapterId: string,
  index: number,
): Layout {
  const without = removeFromLayout(layout, pageId);
  return without.map((c) => {
    if (c.chapterId !== targetChapterId) return c;
    const pages = [...c.pages];
    pages.splice(Math.min(index, pages.length), 0, pageId);
    return { ...c, pages };
  });
}

/** The id of the page in `fresh` at the position `pageId` has in `layout`; null if it has none. */
export function idAtPosition(fresh: Book, layout: Layout, pageId: string | null): string | null {
  if (pageId === null) return null;
  for (let ci = 0; ci < layout.length; ci++) {
    const pi = layout[ci].pages.indexOf(pageId);
    if (pi >= 0) return fresh.chapters[ci]?.pages[pi]?.id ?? null;
  }
  return null;
}
