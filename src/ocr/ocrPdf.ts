import { pdfjs } from "../pdf/pdfjs";
import { looksScanned, recognize } from "./ocr";

/** Render size for recognition: about 180 dpi, at most this many pixels on the long side. */
const SCALE = 2.5;
const MAX_SIDE = 3500;
/** Longer documents are left to their text layer (a scanned book would take an hour). */
export const MAX_OCR_PAGES = 150;

/**
 * Fills in the pages of a PDF that have no real text (scans) by recognising them.
 * `texts` is what pdf.js found, one entry per page; returns the pages with the recognised text.
 */
export async function ocrScannedPages(data: ArrayBuffer, texts: string[]): Promise<string[]> {
  const todo = texts.map((t, i) => (looksScanned(t) ? i : -1)).filter((i) => i >= 0);
  if (!todo.length || texts.length > MAX_OCR_PAGES) return texts;
  const out = [...texts];
  const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
  try {
    const doc = await task.promise;
    for (const i of todo) {
      const page = await doc.getPage(i + 1);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(SCALE, MAX_SIDE / Math.max(base.width, base.height));
      const vp = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      await page.render({ canvas, viewport: vp }).promise;
      page.cleanup();
      const found = await recognize(canvas);
      if (found.replace(/\s+/g, "").length > texts[i].replace(/\s+/g, "").length) out[i] = found;
      canvas.width = canvas.height = 0;
    }
    return out;
  } finally {
    await task.destroy();
  }
}
