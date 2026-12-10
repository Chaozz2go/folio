/** A marked place in a PDF page: rectangles as fractions of the page (x, y, width, height). */
export interface PdfArea {
  /** The PDF page, from 0. */
  page: number;
  rects: [number, number, number, number][];
}

type Box = { left: number; top: number; width: number; height: number };

/**
 * The boxes of marked text (from a selection) as fractions of the page box `page`: those
 * outside it go, those on one line become one.
 */
export function areaRects(given: Box[], pageBox: Box): [number, number, number, number][] {
  // Plain copies: the browser's boxes keep their sizes in getters, which spreading loses.
  const plain = (b: Box): Box => ({ left: b.left, top: b.top, width: b.width, height: b.height });
  const boxes = given.map(plain);
  const page = plain(pageBox);
  const inside = boxes.filter(
    (b) =>
      b.width > 0 &&
      b.height > 0 &&
      b.left < page.left + page.width &&
      b.left + b.width > page.left &&
      b.top < page.top + page.height &&
      b.top + b.height > page.top,
  );
  const lines: Box[] = [];
  for (const b of [...inside].sort((x, y) => x.top - y.top || x.left - y.left)) {
    const line = lines.find((l) => Math.abs(l.top - b.top) < Math.min(l.height, b.height) / 2);
    if (line) {
      const right = Math.max(line.left + line.width, b.left + b.width);
      const bottom = Math.max(line.top + line.height, b.top + b.height);
      line.left = Math.min(line.left, b.left);
      line.top = Math.min(line.top, b.top);
      line.width = right - line.left;
      line.height = bottom - line.top;
    } else lines.push({ ...b });
  }
  return lines.map((l) => [
    (l.left - page.left) / page.width,
    (l.top - page.top) / page.height,
    l.width / page.width,
    l.height / page.height,
  ]);
}

/** Asks the PDF on show (if it is `pageId`) to go to a comment's place and light it up. */
export const PDF_SHOW = "folio:pdf-show";
export function showPdfArea(pageId: string, area: PdfArea) {
  window.dispatchEvent(new CustomEvent(PDF_SHOW, { detail: { pageId, area } }));
}

/** The comments of a page were changed here (the PDF's marks follow). */
export const COMMENTS_SAVED = "folio:comments-saved";
