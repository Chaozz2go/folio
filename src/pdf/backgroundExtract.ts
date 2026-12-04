import { fileUrl, getShelfPath, pageAbsPath, pdfsMissingText, storePdfText } from "../api/shelf";
import { extractText } from "./extractText";

/** Raw bytes of a PDF page of the shelf. */
export async function fetchPdfBytes(pageId: string): Promise<ArrayBuffer> {
  const root = await getShelfPath();
  if (!root) throw new Error("Kein Regal-Ordner gewählt.");
  const res = await fetch(fileUrl(pageAbsPath(root, pageId)));
  if (!res.ok) throw new Error(`PDF konnte nicht geladen werden (${res.status}).`);
  return res.arrayBuffer();
}

/** Extracts the text of a PDF and stores it for search. Never throws; failures are logged. */
export async function extractAndStore(pageId: string, bytes: ArrayBuffer): Promise<void> {
  try {
    if (/\.epub$/i.test(pageId)) {
      const { epubText } = await import("../epub/foliate");
      await storePdfText(pageId, await epubText(new Blob([bytes])));
      return;
    }
    const pages = await extractText(bytes);
    await storePdfText(pageId, pages.join("\n\n"));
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
