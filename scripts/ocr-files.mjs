// The text recognition (Tesseract) as files of the app itself, so that it works offline:
// served under /ocr/ while developing and written to dist/ocr/ when building.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** Served name → file in node_modules. */
export const OCR_FILES = {
  "worker.min.js": "tesseract.js/dist/worker.min.js",
  // Only the LSTM engine (what the German data below is made for): with and without SIMD.
  "tesseract-core-simd-lstm.wasm.js": "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract-core-lstm.wasm.js": "tesseract.js-core/tesseract-core-lstm.wasm.js",
  // German, the small "best_int" model (about 1.3 MB).
  "deu.traineddata.gz": "@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz",
};

const read = (name) => readFileSync(require.resolve(OCR_FILES[name]));

/** Vite plugin: the files of {@link OCR_FILES} under `ocr/`. */
export function ocrFiles() {
  return {
    name: "folio-ocr-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/ocr\/([^?]+)/.exec(req.url ?? "");
        if (!m || !(m[1] in OCR_FILES)) return next();
        res.setHeader("Content-Type", m[1].endsWith(".js") ? "text/javascript" : "application/octet-stream");
        res.end(read(m[1]));
      });
    },
    generateBundle() {
      for (const name of Object.keys(OCR_FILES)) {
        this.emitFile({ type: "asset", fileName: `ocr/${name}`, source: read(name) });
      }
    },
  };
}
