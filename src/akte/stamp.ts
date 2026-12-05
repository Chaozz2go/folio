import {
  PDFDocument,
  StandardFonts,
  concatTransformationMatrix,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from "pdf-lib";

/** An Eingangsstempel: PDF page (0-based), centre as a fraction of the page as shown, date `YYYY-MM-DD`. */
export interface StampInfo {
  page: number;
  x: number;
  y: number;
  date: string;
  name: string;
}

/** The stamp sits a little askew, like one pressed by hand. */
const TILT = 8;
const WIDTH = 150;
const HEIGHT = 62;
const RED = rgb(0.78, 0.1, 0.12);

type Box = { x: number; y: number; width: number; height: number };

/**
 * The point on the PDF page for a place shown at (u, v) (fractions from the top left
 * of the page as it is displayed, i.e. after its own turn `rotation`), and the angle
 * (counter-clockwise) that makes the stamp stand upright there.
 */
export function pdfPoint(u: number, v: number, box: Box, rotation: number): { x: number; y: number; angle: number } {
  const r = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  const { x: x0, y: y0, width: w, height: h } = box;
  const at =
    r === 90
      ? { x: x0 + v * w, y: y0 + u * h }
      : r === 180
        ? { x: x0 + (1 - u) * w, y: y0 + v * h }
        : r === 270
          ? { x: x0 + (1 - v) * w, y: y0 + (1 - u) * h }
          : { x: x0 + u * w, y: y0 + (1 - v) * h };
  return { ...at, angle: r + TILT };
}

/** `2026-12-05` → `05.12.2026`. */
export function stampDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

/** The PDF's built-in font writes only Western European letters; others become "?". */
export function winAnsi(text: string): string {
  return Array.from(text)
    .map((c) => (/[\x20-\x7e\xa0-\xff€]/.test(c) ? c : "?"))
    .join("");
}

/** Draws the stamp onto `bytes` (the PDF without a stamp) and returns the stamped PDF. */
export async function drawStamp(bytes: Uint8Array, s: StampInfo): Promise<Uint8Array> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes);
  } catch (e) {
    if (e instanceof Error && /encrypt/i.test(e.message)) {
      throw new Error("Diese PDF ist geschützt; ein Stempel lässt sich nicht hineinschreiben.");
    }
    throw new Error("Diese PDF lässt sich nicht lesen; ein Stempel ist nicht möglich.");
  }
  const page = doc.getPage(Math.min(Math.max(0, s.page), doc.getPageCount() - 1));
  const { x, y, angle } = pdfPoint(s.x, s.y, page.getCropBox(), page.getRotation().angle);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const plain = await doc.embedFont(StandardFonts.Helvetica);

  const rad = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(cos, sin, -sin, cos, x, y));
  page.drawRectangle({
    x: -WIDTH / 2,
    y: -HEIGHT / 2,
    width: WIDTH,
    height: HEIGHT,
    color: rgb(1, 1, 1),
    opacity: 0.85,
    borderColor: RED,
    borderWidth: 2,
  });
  const line = (text: string, font: typeof bold, size: number, at: number) => {
    if (!text) return;
    page.drawText(text, { x: -font.widthOfTextAtSize(text, size) / 2, y: at, size, font, color: RED });
  };
  const name = winAnsi(s.name.trim());
  line("EINGEGANGEN", bold, 14, name ? 12 : 8);
  line(stampDate(s.date), bold, 16, name ? -6 : -14);
  line(name, plain, 9, -22);
  page.pushOperators(popGraphicsState());
  return doc.save();
}
