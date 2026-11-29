import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/shelf", () => ({
  pdfsMissingText: vi.fn(),
  storePdfText: vi.fn(),
  getShelfPath: vi.fn(),
  pageAbsPath: (root: string, id: string) => `${root}/${id}`,
  fileUrl: (p: string) => `asset://${p}`,
}));
vi.mock("./extractText", () => ({ extractText: vi.fn() }));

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

  it("does not run twice concurrently", async () => {
    extract.mockResolvedValue(["x"]);
    await Promise.all([runBackgroundExtraction(), runBackgroundExtraction()]);
    expect(api.pdfsMissingText).toHaveBeenCalledTimes(1);
  });
});
