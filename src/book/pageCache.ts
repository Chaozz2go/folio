import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Page } from "../api/types";
import { readPage } from "../api/shelf";
import { fetchPdfBytes } from "../pdf/backgroundExtract";
import { pdfjs } from "../pdf/pdfjs";

/**
 * The pages next to the open one, read ahead so turning the page is quick:
 * the text of a text page, the opened document of a PDF (with the page one arrives on prepared).
 * Only the neighbours are kept; anything changed on disk is dropped (forgetAll).
 */

/** Text read ahead is only used while this fresh. */
const TEXT_FRESH_MS = 2 * 60_000;

const texts = new Map<string, { text: Promise<string>; at: number }>();

interface PdfEntry {
  doc: Promise<PDFDocumentProxy>;
  destroy(): void;
  /** Views showing it right now. */
  users: number;
  /** Still in the cache (else: destroyed when the last view lets go). */
  cached: boolean;
}
const pdfs = new Map<string, PdfEntry>();

function loadPdf(id: string): PdfEntry {
  let task: ReturnType<typeof pdfjs.getDocument> | null = null;
  let destroyed = false;
  const entry: PdfEntry = {
    doc: fetchPdfBytes(id).then((bytes) => {
      if (destroyed) throw new Error("PDF wurde geschlossen.");
      task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
      return task.promise;
    }),
    destroy() {
      destroyed = true;
      void task?.destroy();
    },
    users: 0,
    cached: true,
  };
  // A document that failed to open is not kept: the next try opens it again.
  entry.doc.catch(() => {
    if (pdfs.get(id) === entry) pdfs.delete(id);
  });
  pdfs.set(id, entry);
  return entry;
}

function drop(id: string) {
  const entry = pdfs.get(id);
  if (!entry) return;
  pdfs.delete(id);
  entry.cached = false;
  if (entry.users === 0) entry.destroy();
}

/** Reads a neighbouring page ahead. `arrive`: whether one would land at its start or its end. */
export function prefetch(page: Page, arrive: "start" | "end") {
  if (page.kind === "markdown") {
    const old = texts.get(page.id);
    if (old && Date.now() - old.at < TEXT_FRESH_MS) return;
    const text = readPage(page.id);
    text.catch(() => texts.delete(page.id));
    texts.set(page.id, { text, at: Date.now() });
  } else if (page.kind === "pdf") {
    const entry = pdfs.get(page.id) ?? loadPdf(page.id);
    entry.doc.then((d) => d.getPage(arrive === "end" ? d.numPages : 1)).catch(() => {});
  }
}

/** The text of a page: the one read ahead (once, if still fresh), otherwise read now. */
export function takeText(id: string): Promise<string> {
  const ahead = texts.get(id);
  texts.delete(id);
  if (ahead && Date.now() - ahead.at < TEXT_FRESH_MS) return ahead.text;
  return readPage(id);
}

/** A PDF for showing: opened ahead if it was, else now. `release` when no longer shown. */
export function openPdf(id: string): { doc: Promise<PDFDocumentProxy>; release(): void } {
  const entry = pdfs.get(id) ?? loadPdf(id);
  entry.users++;
  let released = false;
  return {
    doc: entry.doc,
    release() {
      if (released) return;
      released = true;
      entry.users--;
      if (entry.users === 0 && !entry.cached) entry.destroy();
    },
  };
}

/** What each open book half wants kept. */
const kept = new Map<string, string[]>();

/**
 * Keeps only these pages for `owner` (a half: the open page and its neighbours); what no half wants
 * any more is let go.
 */
export function keep(owner: string, ids: string[]) {
  if (ids.length) kept.set(owner, ids);
  else kept.delete(owner);
  const wanted = new Set([...kept.values()].flat());
  for (const id of [...texts.keys()]) if (!wanted.has(id)) texts.delete(id);
  for (const id of [...pdfs.keys()]) if (!wanted.has(id)) drop(id);
}

/** Forgets what was read ahead of these pages (or of everything below these chapters). */
export function forget(ids: string[]) {
  const hit = (id: string) => ids.some((x) => id === x || id.startsWith(`${x}/`));
  for (const id of [...texts.keys()]) if (hit(id)) texts.delete(id);
  for (const id of [...pdfs.keys()]) if (hit(id)) drop(id);
}

/** Forgets everything read ahead (the book changed on disk, or another book opens). */
export function forgetAll() {
  texts.clear();
  kept.clear();
  for (const id of [...pdfs.keys()]) drop(id);
}
