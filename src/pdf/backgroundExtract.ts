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
    const pages = await extractText(bytes);
    await storePdfText(pageId, pages.join("\n\n"));
  } catch (e) {
    console.error(`Text aus PDF ${pageId} konnte nicht gelesen werden`, e);
  }
}

let running: Promise<void> | null = null;

/** Indexes all PDFs that have no stored text yet, one after the other. Runs at most once at a time. */
export function runBackgroundExtraction(): Promise<void> {
  running ??= (async () => {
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
      running = null;
    }
  })();
  return running;
}
