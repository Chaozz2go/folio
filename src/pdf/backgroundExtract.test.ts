import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/shelf", () => ({
  pdfsMissingText: vi.fn(),
  storePdfText: vi.fn(),
  getShelfPath: vi.fn(),
  pageAbsPath: (root: string, id: string) => `${root}/${id}`,
  fileUrl: (p: string) => `asset://${p}`,
}));
vi.mock("./extractText", () => ({ extractText: vi.fn() }));
vi.mock("../epub/foliate", () => ({ epubText: vi.fn(async () => "Text des Romans") }));

import * as shelfApi from "../api/shelf";
import { extractText } from "./extractText";
import { runBackgroundExtraction } from "./backgroundExtract";

const api = vi.mocked(shelfApi);
const extract = vi.mocked(extractText);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  api.getShelfPath.mockResolvedValue("/shelf");
  api.pdfsMissingText.mockResolvedValue(["B/01 K/01 a.pdf", "B/01 K/02 b.pdf"]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) })),
  );
});

describe("runBackgroundExtraction", () => {
  it("stores text for every pdf without text", async () => {
    extract.mockResolvedValue(["eins", "zwei"]);
    await runBackgroundExtraction();
    expect(api.storePdfText).toHaveBeenCalledWith("B/01 K/01 a.pdf", "eins\n\nzwei");
    expect(api.storePdfText).toHaveBeenCalledWith("B/01 K/02 b.pdf", "eins\n\nzwei");
  });

  it("a failing pdf does not stop the next one", async () => {
    extract.mockRejectedValueOnce(new Error("kaputt")).mockResolvedValueOnce(["ok"]);
    await runBackgroundExtraction();
    expect(api.storePdfText).toHaveBeenCalledTimes(1);
    expect(api.storePdfText).toHaveBeenCalledWith("B/01 K/02 b.pdf", "ok");
  });

  it("a failing store does not stop the next one", async () => {
    extract.mockResolvedValue(["x"]);
    api.storePdfText.mockRejectedValueOnce(new Error("disk"));
    await runBackgroundExtraction();
    expect(api.storePdfText).toHaveBeenCalledTimes(2);
  });

  it("queues one more run when asked while running, never more than one", async () => {
    extract.mockResolvedValue(["x"]);
    let active = 0;
    let maxActive = 0;
    api.pdfsMissingText.mockImplementation(async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 0));
      active--;
      return ["B/01 K/01 a.pdf"];
    });
    await Promise.all([
      runBackgroundExtraction(),
      runBackgroundExtraction(),
      runBackgroundExtraction(),
      runBackgroundExtraction(),
    ]);
    // the first run, plus exactly one queued run for the three later requests
    expect(api.pdfsMissingText).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
  });

  it("the queued run sees pdfs that appeared during the first run", async () => {
    extract.mockResolvedValue(["x"]);
    api.pdfsMissingText
      .mockResolvedValueOnce(["B/01 K/01 a.pdf"])
      .mockResolvedValueOnce(["B/02 L/01 a.pdf"]);
    const first = runBackgroundExtraction();
    const second = runBackgroundExtraction();
    await Promise.all([first, second]);
    expect(api.storePdfText).toHaveBeenCalledWith("B/02 L/01 a.pdf", "x");
  });

  it("runs again after a finished run", async () => {
    extract.mockResolvedValue(["x"]);
    await runBackgroundExtraction();
    await runBackgroundExtraction();
    expect(api.pdfsMissingText).toHaveBeenCalledTimes(2);
  });

  it("reads the text of EPUBs with the e-book reader, not with pdf.js", async () => {
    api.pdfsMissingText.mockResolvedValue(["B/01 K/01 roman.epub"]);
    await runBackgroundExtraction();
    expect(extract).not.toHaveBeenCalled();
    expect(api.storePdfText).toHaveBeenCalledWith("B/01 K/01 roman.epub", "Text des Romans");
  });
});
