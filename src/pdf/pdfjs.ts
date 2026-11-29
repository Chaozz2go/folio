import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

// Under vitest the bundler URL is not loadable from Node; pdf.js then falls back to its
// default (sibling worker file, run as a fake worker), which is fine for tests.
if (import.meta.env.MODE !== "test") pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjs };
