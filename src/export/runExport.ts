import { save } from "@tauri-apps/plugin-dialog";
import { readPage, saveExport } from "../api/shelf";
import type { Book } from "../api/types";
import { resolveImageUrl } from "../book/PaperEditor";
import { renderPdfPages } from "../pdf/renderPages";
import { collect, type Scope } from "./collect";
import { buildDocx, type ImageData } from "./docx";
import { printExport } from "./print";

export type Format = "pdf" | "word";

/** Word knows these image formats; others are converted to PNG first. */
const WORD_TYPES: Record<string, ImageData["type"]> = { png: "png", jpg: "jpg", jpeg: "jpg", gif: "gif" };

async function loadImage(url: string, relSrc: string): Promise<ImageData | null> {
  if (url === relSrc) return null; // not a file of the book (e.g. a web image)
  try {
    const blob = await (await fetch(url)).blob();
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const ext = relSrc.split(/[?#]/)[0].split(".").pop()?.toLowerCase() ?? "";
    const type = WORD_TYPES[ext];
    if (type) {
      bitmap.close();
      return { data: new Uint8Array(await blob.arrayBuffer()), type, width, height };
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
    return png ? { data: new Uint8Array(await png.arrayBuffer()), type: "png", width, height } : null;
  } catch {
    return null;
  }
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Export";

/**
 * Exports `scope` of `book`. PDF opens the print preview (print or "Als PDF
 * speichern"); Word asks where to save and returns the path (null: cancelled).
 */
export async function runExport(
  format: Format,
  book: Book,
  scope: Scope,
  shelfPath: string,
): Promise<string | null> {
  const resolve = (src: string) => resolveImageUrl(shelfPath, book.summary.id, src);
  const doc = await collect(book, scope, { readPage, pdfPages: renderPdfPages });
  if (format === "pdf") {
    await printExport(doc, resolve);
    return null;
  }
  const path = await save({
    title: "Als Word-Datei speichern",
    defaultPath: `${safeName(doc.title)}.docx`,
    filters: [{ name: "Word-Dokument", extensions: ["docx"] }],
  });
  if (!path) return null;
  const target = /\.docx$/i.test(path) ? path : `${path}.docx`;
  await saveExport(target, await buildDocx(doc, (src) => loadImage(resolve(src), src)));
  return target;
}
