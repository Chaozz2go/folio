import { fileUrl, getShelfPath, pageAbsPath, pdfsMissingText, storePdfText } from "../api/shelf";
import { extractText } from "./extractText";
import { stopOcr } from "../ocr/ocr";

/** Picture files whose text is recognised for the search (scans as images). */
export const OCR_IMAGES = /\.(png|jpe?g)$/i;

/** Raw bytes of a PDF page of the shelf. */
export async function fetchPdfBytes(pageId: string): Promise<ArrayBuffer> {
  const root = await getShelfPath();
  if (!root) throw new Error("Kein Regal-Ordner gewählt.");
  const res = await fetch(fileUrl(pageAbsPath(root, pageId)));
  if (!res.ok) throw new Error(`PDF konnte nicht geladen werden (${res.status}).`);
  return res.arrayBuffer();
}

/** Extracts the text of a PDF (scanned pages by recognition), an EPUB or a picture and stores it for search. Never throws; failures are logged. */
export async function extractAndStore(pageId: string, bytes: ArrayBuffer): Promise<void> {
  try {
    if (/\.epub$/i.test(pageId)) {
      const { epubText } = await import("../epub/foliate");
      await storePdfText(pageId, await epubText(new Blob([bytes])));
      return;
    }
    if (OCR_IMAGES.test(pageId)) {
      const { recognize } = await import("../ocr/ocr");
      await storePdfText(pageId, await recognize(new Blob([bytes])), true);
      return;
    }
    const pages = await extractText(bytes);
    // Scanned pages have no text: recognise them. If that cannot run, the text there is
    // stored without the mark, and the next start tries again.
    let ocr = false;
    let text = pages;
    try {
      const { ocrScannedPages } = await import("../ocr/ocrPdf");
      text = await ocrScannedPages(bytes, pages);
      ocr = true;
    } catch (e) {
      console.error(`Texterkennung für ${pageId} ging nicht`, e);
    }
    await storePdfText(pageId, text.join("\n\n"), ocr);
  } catch (e) {
    console.error(`Text aus PDF ${pageId} konnte nicht gelesen werden`, e);
  }
}

async function extractMissing(): Promise<void> {
  try {
    for (const id of await pdfsMissingText()) {
      try {
        await extractAndStore(id, await fetchPdfBytes(id));
      } catch (e) {
        console.error(`PDF ${id} übersprungen`, e);
      }
      await new Promise((r) => setTimeout(r, 0));
    }
  } catch (e) {
    console.error("Hintergrund-Textsuche fehlgeschlagen", e);
  } finally {
    // The recognition holds its model in memory: free it until the next batch.
    await stopOcr();
  }
}

let running: Promise<void> | null = null;
let queued: Promise<void> | null = null;

function start(): Promise<void> {
  const run: Promise<void> = extractMissing().finally(() => {
    if (running === run) running = null;
  });
  running = run;
  return run;
}

/**
 * Indexes all PDFs that have no stored text yet, one after the other. Runs at
 * most once at a time; a request during a run queues one more run afterwards
 * (page ids, and with them the text cache keys, change with renames and moves).
 */
export function runBackgroundExtraction(): Promise<void> {
  if (!running) return start();
  queued ??= running.then(() => {
    queued = null;
    // Someone may have started a run in between; it covers this request too.
    return running ?? start();
  });
  return queued;
}
