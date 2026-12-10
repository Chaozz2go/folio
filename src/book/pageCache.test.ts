// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  readPage: vi.fn(),
  fetchPdfBytes: vi.fn(),
  getDocument: vi.fn(),
}));
vi.mock("../api/shelf", () => ({ readPage: mocks.readPage }));
vi.mock("../pdf/backgroundExtract", () => ({ fetchPdfBytes: mocks.fetchPdfBytes }));
vi.mock("../pdf/pdfjs", () => ({ pdfjs: { getDocument: mocks.getDocument } }));

import { forget, forgetAll, keep, openPdf, prefetch, takeText } from "./pageCache";

function fakePdf() {
  const doc = { numPages: 3, getPage: vi.fn(async () => ({})), destroy: vi.fn() };
  return { doc, task: { promise: Promise.resolve(doc), destroy: vi.fn(async () => doc.destroy()) } };
}

const md = (id: string) => ({ id, title: id, kind: "markdown" as const });
const pdf = (id: string) => ({ id, title: id, kind: "pdf" as const });

describe("pageCache", () => {
  beforeEach(() => {
    forgetAll();
    vi.clearAllMocks();
    mocks.fetchPdfBytes.mockResolvedValue(new ArrayBuffer(4));
  });

  it("hands over a page read ahead once, then reads afresh", async () => {
    mocks.readPage.mockResolvedValueOnce("vorher").mockResolvedValueOnce("nachher");
    prefetch(md("B/K/02.md"), "start");
    expect(await takeText("B/K/02.md")).toBe("vorher");
    expect(await takeText("B/K/02.md")).toBe("nachher");
    expect(mocks.readPage).toHaveBeenCalledTimes(2);
  });

  it("drops what was read ahead when the book changed on disk", async () => {
    mocks.readPage.mockResolvedValueOnce("alt").mockResolvedValueOnce("neu");
    prefetch(md("B/K/02.md"), "start");
    forgetAll();
    expect(await takeText("B/K/02.md")).toBe("neu");
  });

  it("forgets only the pages that changed", async () => {
    mocks.readPage.mockResolvedValueOnce("a").mockResolvedValueOnce("b").mockResolvedValueOnce("b neu");
    prefetch(md("B/K/01.md"), "start");
    prefetch(md("B/K/02.md"), "start");
    forget(["B/K/02.md"]);
    expect(await takeText("B/K/01.md")).toBe("a");
    expect(await takeText("B/K/02.md")).toBe("b neu");
  });

  it("opens a PDF once and prepares the page one arrives on", async () => {
    const { doc, task } = fakePdf();
    mocks.getDocument.mockReturnValue(task);
    prefetch(pdf("B/K/03.pdf"), "end");
    const shown = openPdf("B/K/03.pdf");
    expect(await shown.doc).toBe(doc);
    expect(mocks.getDocument).toHaveBeenCalledTimes(1);
    expect(doc.getPage).toHaveBeenCalledWith(3);
  });

  it("keeps a PDF that is on screen until it is closed, even when no longer a neighbour", async () => {
    const { doc, task } = fakePdf();
    mocks.getDocument.mockReturnValue(task);
    const shown = openPdf("B/K/03.pdf");
    await shown.doc;
    keep("main", ["B/K/09.md"]);
    expect(doc.destroy).not.toHaveBeenCalled();
    shown.release();
    await Promise.resolve();
    expect(doc.destroy).toHaveBeenCalled();
  });

  it("frees PDFs read ahead that are no longer next to the page", async () => {
    const { doc, task } = fakePdf();
    mocks.getDocument.mockReturnValue(task);
    prefetch(pdf("B/K/03.pdf"), "start");
    await Promise.resolve();
    keep("main", ["B/K/09.md"]);
    await Promise.resolve();
    expect(doc.destroy).toHaveBeenCalled();
  });

  it("keeps what either of two halves wants", async () => {
    const left = fakePdf();
    const right = fakePdf();
    mocks.getDocument.mockReturnValueOnce(left.task).mockReturnValueOnce(right.task);
    // Each half says what it keeps, then reads ahead (as the book view does).
    keep("links", ["A/K/01.md", "A/K/02.pdf"]);
    prefetch(pdf("A/K/02.pdf"), "start");
    await left.task.promise;
    keep("rechts", ["B/K/01.md", "B/K/02.pdf"]);
    prefetch(pdf("B/K/02.pdf"), "start");
    await right.task.promise;
    await Promise.resolve();
    expect(left.doc.destroy).not.toHaveBeenCalled();
    expect(right.doc.destroy).not.toHaveBeenCalled();
    keep("rechts", []);
    await Promise.resolve();
    expect(right.doc.destroy).toHaveBeenCalled();
    expect(left.doc.destroy).not.toHaveBeenCalled();
  });

  it("tries again after a PDF could not be opened", async () => {
    mocks.getDocument.mockReturnValueOnce({ promise: Promise.reject(new Error("kaputt")), destroy: vi.fn() });
    await expect(openPdf("B/K/03.pdf").doc).rejects.toThrow("kaputt");
    const { doc, task } = fakePdf();
    mocks.getDocument.mockReturnValue(task);
    expect(await openPdf("B/K/03.pdf").doc).toBe(doc);
  });
});
