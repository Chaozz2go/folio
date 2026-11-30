import type { PageImage } from "../export/collect";
import { fetchPdfBytes } from "./backgroundExtract";
import { pdfjs } from "./pdfjs";

/** Render resolution relative to the PDF's own size (2 = sharp enough for print). */
const SCALE = 2;

/** Every page of a PDF page as a JPEG image (for export). */
export async function renderPdfPages(pageId: string): Promise<PageImage[]> {
  const task = pdfjs.getDocument({ data: new Uint8Array(await fetchPdfBytes(pageId)) });
  try {
    const doc = await task.promise;
    const out: PageImage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      await page.render({ canvas, viewport: vp }).promise;
      out.push({ src: canvas.toDataURL("image/jpeg", 0.88), width: base.width, height: base.height });
      page.cleanup();
    }
    return out;
  } finally {
    await task.destroy();
  }
}
