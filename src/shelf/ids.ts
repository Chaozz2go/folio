// Ids are paths below the shelf folder: `[Regal/]Book/NN Chapter/NN Page.ext`.
// A book may stand in a Regal folder, so "the first part" is not always the book.

/** Everything but the last `n` parts of an id. */
function dropLast(id: string, n: number): string {
  const parts = id.split("/");
  return parts.slice(0, Math.max(parts.length - n, 0)).join("/");
}

/** The book of a page id. */
export const bookOfPage = (pageId: string) => dropLast(pageId, 2);

/** The book of a chapter id. */
export const bookOfChapter = (chapterId: string) => dropLast(chapterId, 1);
