import { PDFDocument } from "pdf-lib";

export interface PrintFile {
  name: string;
  bytes: Uint8Array;
  kind: "pdf" | "jpg" | "png";
}

/** One page drawn as a picture: PNG bytes and the page size in PDF points. */
export interface PageImage {
  png: Uint8Array;
  width: number;
  height: number;
}

export interface MergeOptions {
  /** Draws the pages of a PDF that cannot be copied (e.g. protected ones). */
  rasterize?(bytes: Uint8Array): Promise<PageImage[]>;
}

/** DIN A4 in PDF points, and the margin around a picture. */
const A4: [number, number] = [595, 842];
const MARGIN = 28;

/**
 * One PDF from the documents, in order: pages of PDFs are copied, each picture
 * gets an A4 page of its own. What cannot be read is named in `skipped`.
 */
export async function mergeDocuments(files: PrintFile[], options: MergeOptions = {}): Promise<{ pdf: Uint8Array; skipped: string[] }> {
  const out = await PDFDocument.create();
  const skipped: string[] = [];
  for (const f of files) {
    try {
      if (f.kind === "pdf") {
        let src: PDFDocument | null = null;
        try {
          src = await PDFDocument.load(f.bytes);
        } catch (e) {
          if (!options.rasterize) throw e;
        }
        if (src) {
          const pages = await out.copyPages(src, src.getPageIndices());
          pages.forEach((p) => out.addPage(p));
        } else {
          // Protected (or unusual): draw its pages as pictures, at their size.
          for (const img of await options.rasterize!(f.bytes)) {
            const image = await out.embedPng(img.png);
            out.addPage([img.width, img.height]).drawImage(image, { x: 0, y: 0, width: img.width, height: img.height });
          }
        }
      } else {
        const image = f.kind === "png" ? await out.embedPng(f.bytes) : await out.embedJpg(f.bytes);
        const page = out.addPage(A4);
        const scale = Math.min((A4[0] - 2 * MARGIN) / image.width, (A4[1] - 2 * MARGIN) / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        page.drawImage(image, { x: (A4[0] - width) / 2, y: (A4[1] - height) / 2, width, height });
      }
    } catch {
      skipped.push(f.name);
    }
  }
  return { pdf: await out.save(), skipped };
}

/** "pdf", "jpg" or "png" for a printable file name, else null. */
export function printKind(name: string): PrintFile["kind"] | null {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "pdf") return "pdf";
  if (ext === "jpg" || ext === "jpeg") return "jpg";
  if (ext === "png") return "png";
  return null;
}
