import { pdfjs } from "../pdf/pdfjs";

/** Width of a cover picture in pixels. */
export const COVER_WIDTH = 300;

/** The first page of a PDF as a JPEG picture, COVER_WIDTH wide. */
export async function renderPdfCover(bytes: ArrayBuffer): Promise<Uint8Array> {
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: COVER_WIDTH / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    await page.render({ canvas, viewport: vp }).promise;
    page.cleanup();
    return await canvasJpeg(canvas);
  } finally {
    await task.destroy();
  }
}

/** A picture (e.g. an EPUB's own cover) scaled to COVER_WIDTH, as JPEG. */
export async function scaleCover(blob: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = COVER_WIDTH;
  canvas.height = Math.round((bitmap.height / bitmap.width) * COVER_WIDTH);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvasJpeg(canvas);
}

function canvasJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error("Kein Bild"))),
      "image/jpeg",
      0.82,
    ),
  );
}
