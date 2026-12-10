import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFString,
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

/** Key in the PDF's document info: Folio stamped it (the date). */
export const STAMP_MARK = "FolioEingangsstempel";
/** Room kept between the stamp and the page's edge. */
const EDGE = 6;

const normal = (b: Box): Box => ({
  x: Math.min(b.x, b.x + b.width),
  y: Math.min(b.y, b.y + b.height),
  width: Math.abs(b.width),
  height: Math.abs(b.height),
});

/** The part of the page that is shown (as pdf.js does: the crop box within the media box). */
function shownBox(crop: Box, media: Box): Box {
  const [c, m] = [normal(crop), normal(media)];
  const x = Math.max(c.x, m.x);
  const y = Math.max(c.y, m.y);
  const width = Math.min(c.x + c.width, m.x + m.width) - x;
  const height = Math.min(c.y + c.height, m.y + m.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : m;
}

/**
 * The point on the PDF page for a place shown at (u, v) (fractions from the top left
 * of the page as it is displayed, i.e. after its own turn `rotation`), and the angle
 * (counter-clockwise) that makes the stamp stand upright there.
 */
export function pdfPoint(u: number, v: number, box: Box, rotation: number): { x: number; y: number; angle: number } {
  const r = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  const { x: x0, y: y0, width: w, height: h } = normal(box);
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

/**
 * Where the stamp goes: at the place clicked, but moved in far enough that all of it
 * is on the page; on small pages (receipts) it is drawn smaller (`scale`).
 */
export function stampPlacement(u: number, v: number, box: Box, rotation: number): { x: number; y: number; angle: number; scale: number } {
  const b = normal(box);
  const scale = Math.min(1, (0.45 * Math.min(b.width, b.height)) / WIDTH);
  const p = pdfPoint(u, v, b, rotation);
  const t = (TILT * Math.PI) / 180;
  // Half the size of the tilted stamp, across and down the page as shown.
  const across = ((WIDTH * Math.cos(t) + HEIGHT * Math.sin(t)) / 2) * scale + EDGE;
  const down = ((WIDTH * Math.sin(t) + HEIGHT * Math.cos(t)) / 2) * scale + EDGE;
  const sideways = Math.round(p.angle - TILT) % 180 !== 0;
  const [hx, hy] = sideways ? [down, across] : [across, down];
  const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  return { x: clamp(p.x, b.x + hx, b.x + b.width - hx), y: clamp(p.y, b.y + hy, b.y + b.height - hy), angle: p.angle, scale };
}

/** `2026-12-05` → `05.12.2026`. */
export function stampDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

/** The PDF's built-in font writes only Western European letters; others become "?". */
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
export function winAnsi(text: string): string {
  return Array.from(text.normalize("NFC"))
    .map((c) => (/[\x20-\x7e\xa0-\xff]/.test(c) || WIN_ANSI_EXTRA.includes(c) ? c : "?"))
    .join("");
}

/** Draws the stamp onto `bytes` (the PDF without a stamp) and returns the stamped PDF. */
export async function drawStamp(bytes: Uint8Array, s: StampInfo): Promise<Uint8Array> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes);
  } catch (e) {
    if (e instanceof Error && /encrypt/i.test(e.message)) {
      throw new Error("Diese PDF ist geschützt; ein Stempel lässt sich nicht hineinschreiben.", { cause: e });
    }
    throw new Error("Diese PDF lässt sich nicht lesen; ein Stempel ist nicht möglich.", { cause: e });
  }
  const info = (doc as unknown as { getInfoDict(): PDFDict }).getInfoDict();
  if (info.has(PDFName.of(STAMP_MARK))) {
    throw new Error("Diese PDF hat schon einen Eingangsstempel (Folio kennt die Datei ohne Stempel nicht mehr).");
  }
  const acro = doc.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  const sigFlags = acro?.lookupMaybe(PDFName.of("SigFlags"), PDFNumber)?.asNumber() ?? 0;
  if (sigFlags & 1 || doc.catalog.has(PDFName.of("Perms"))) {
    throw new Error("Diese PDF ist digital signiert; ein Stempel würde die Signatur ungültig machen.");
  }
  const page = doc.getPage(Math.min(Math.max(0, s.page), doc.getPageCount() - 1));
  const { x, y, angle, scale } = stampPlacement(s.x, s.y, shownBox(page.getCropBox(), page.getMediaBox()), page.getRotation().angle);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const plain = await doc.embedFont(StandardFonts.Helvetica);

  const rad = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(cos * scale, sin * scale, -sin * scale, cos * scale, x, y));
  page.drawRectangle({
    x: -WIDTH / 2,
    y: -HEIGHT / 2,
    width: WIDTH,
    height: HEIGHT,
    color: rgb(1, 1, 1),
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
  info.set(PDFName.of(STAMP_MARK), PDFString.of(s.date));
  return doc.save();
}
