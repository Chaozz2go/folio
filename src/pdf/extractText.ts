import { pdfjs } from "./pdfjs";

/** Plain text of every page (one entry per page; "" for pages without text, e.g. scans). */
export async function extractText(data: ArrayBuffer): Promise<string[]> {
  // pdf.js transfers the buffer to its worker; hand it a copy so the caller's stays usable.
  const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
      }
      pages.push(text.trim());
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
