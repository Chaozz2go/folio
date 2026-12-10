import type { Worker as Tesseract } from "tesseract.js";

/**
 * Text recognition (OCR) for scans: Tesseract with German, run offline from the app's own
 * files under `ocr/` (see scripts/ocr-files.mjs). One worker, started on first use.
 */

/** A page with fewer letters than this is taken for a scan (its text layer, if any, is noise). */
export const SCAN_CHARS = 25;

/** Whether text extracted from a PDF page is too little to be the page's real text. */
export const looksScanned = (text: string) => text.replace(/\s+/g, "").length < SCAN_CHARS;

/** WebAssembly SIMD (one opcode only SIMD knows): picks the faster engine where it runs. */
const SIMD_TEST = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
]);

function simd(): boolean {
  try {
    return WebAssembly.validate(SIMD_TEST);
  } catch {
    return false;
  }
}

const url = (name: string) => new URL(`ocr/${name}`, document.baseURI).href;

let worker: Promise<Tesseract> | null = null;

async function start(): Promise<Tesseract> {
  const { createWorker, OEM } = await import("tesseract.js");
  return createWorker("deu", OEM.LSTM_ONLY, {
    workerPath: url("worker.min.js"),
    corePath: url(simd() ? "tesseract-core-simd-lstm.wasm.js" : "tesseract-core-lstm.wasm.js"),
    langPath: url("").replace(/\/$/, ""),
    gzip: true,
    // The app's CSP allows workers from its own files, not from blob: URLs.
    workerBlobURL: false,
    // The data comes with the app: nothing to keep in the browser's storage.
    cacheMethod: "none",
  });
}

/** The text in an image (a canvas of a PDF page, or a picture file). Throws when OCR cannot run. */
export async function recognize(image: HTMLCanvasElement | Blob): Promise<string> {
  worker ??= start().catch((e) => {
    worker = null;
    throw e;
  });
  const { data } = await (await worker).recognize(image);
  return data.text.replace(/[ \t]+\n/g, "\n").trim();
}

/** Ends the worker (it holds the model, some 100 MB): after a batch of pages. */
export async function stopOcr(): Promise<void> {
  const w = worker;
  worker = null;
  if (w) await w.then((t) => t.terminate()).catch(() => {});
}
