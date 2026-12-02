import { PDFDocument, degrees } from "pdf-lib";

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
        // Phone photos say how to turn them; turned a quarter, width and height swap.
        const turn = f.kind === "jpg" ? jpegOrientation(f.bytes) : 1;
        const sideways = turn === 6 || turn === 8;
        const shownW = sideways ? image.height : image.width;
        const shownH = sideways ? image.width : image.height;
        const scale = Math.min((A4[0] - 2 * MARGIN) / shownW, (A4[1] - 2 * MARGIN) / shownH);
        const width = image.width * scale;
        const height = image.height * scale;
        const bx = (A4[0] - shownW * scale) / 2;
        const by = (A4[1] - shownH * scale) / 2;
        // pdf-lib turns around the picture's lower left corner, counter-clockwise.
        if (turn === 6) page.drawImage(image, { x: bx, y: by + width, width, height, rotate: degrees(-90) });
        else if (turn === 8) page.drawImage(image, { x: bx + height, y: by, width, height, rotate: degrees(90) });
        else if (turn === 3) page.drawImage(image, { x: bx + width, y: by + height, width, height, rotate: degrees(180) });
        else page.drawImage(image, { x: bx, y: by, width, height });
      }
    } catch {
      skipped.push(f.name);
    }
  }
  return { pdf: await out.save(), skipped };
}

/**
 * The EXIF orientation of a JPEG (1 = upright; 3 upside down, 6 turned right,
 * 8 turned left), as phones write it instead of turning the picture.
 */
export function jpegOrientation(bytes: Uint8Array): number {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    const len = (bytes[at + 2] << 8) | bytes[at + 3];
    if (marker === 0xda || marker === 0xd9) break;
    const exif = String.fromCharCode(...bytes.slice(at + 4, at + 8));
    if (marker === 0xe1 && exif === "Exif") {
      const tiff = at + 10;
      const little = bytes[tiff] === 0x49;
      const u16 = (o: number) => (little ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1]);
      const u32 = (o: number) => (little ? u16(o) | (u16(o + 2) << 16) : (u16(o) << 16) | u16(o + 2));
      const ifd = tiff + u32(tiff + 4);
      const count = u16(ifd);
      for (let i = 0; i < count; i++) {
        const entry = ifd + 2 + i * 12;
        if (u16(entry) === 0x0112) return u16(entry + 8) || 1;
      }
      return 1;
    }
    at += 2 + len;
  }
  return 1;
}

/** "pdf", "jpg" or "png" for a printable file name, else null. */
export function printKind(name: string): PrintFile["kind"] | null {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "pdf") return "pdf";
  if (ext === "jpg" || ext === "jpeg") return "jpg";
  if (ext === "png") return "png";
  return null;
}
