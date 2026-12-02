import { pdfjs } from "../pdf/pdfjs";
import type { PageImage } from "./merge";

/** Print quality: pixels per PDF point (2 ≈ 144 dpi). */
const SCALE = 2;

/** Draws every page of a PDF with pdf.js, which also opens PDFs pdf-lib refuses (protected ones). */
export async function rasterizePdf(bytes: Uint8Array): Promise<PageImage[]> {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  try {
    const out: PageImage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Kein Zeichenbereich");
      await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Seite nicht gezeichnet");
      out.push({ png: new Uint8Array(await blob.arrayBuffer()), width: size.width, height: size.height });
    }
    return out;
  } finally {
    void task.destroy();
  }
}
