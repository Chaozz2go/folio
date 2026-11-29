import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PdfView } from "./PdfView";
import * as shelfApi from "../api/shelf";

const mocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  fetchPdfBytes: vi.fn(),
  extractText: vi.fn(),
}));

vi.mock("../api/shelf", () => ({ createPage: vi.fn() }));
vi.mock("./pdfjs", () => ({ pdfjs: { getDocument: mocks.getDocument } }));
vi.mock("./backgroundExtract", () => ({ fetchPdfBytes: mocks.fetchPdfBytes }));
vi.mock("./extractText", () => ({ extractText: mocks.extractText }));

const api = vi.mocked(shelfApi);
const ID = "B/01 K/02 Skript.pdf";

function fakeDoc(pages: number) {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 140 * scale }),
    render: () => ({ cancel() {}, promise: Promise.resolve() }),
  };
  return { promise: Promise.resolve({ numPages: pages, getPage: async () => page }), destroy: vi.fn() };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  mocks.fetchPdfBytes.mockResolvedValue(new ArrayBuffer(4));
  mocks.getDocument.mockReturnValue(fakeDoc(2));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("PdfView", () => {
  it("reserves one slot per page", async () => {
    render(<PdfView pageId={ID} title="Skript" onConverted={() => {}} onError={() => {}} />);
    expect(await screen.findAllByTestId("pdf-page")).toHaveLength(2);
  });

  it("shows a message instead of crashing when the pdf cannot be loaded", async () => {
    mocks.fetchPdfBytes.mockRejectedValue(new Error("weg"));
    render(<PdfView pageId={ID} title="Skript" onConverted={() => {}} onError={() => {}} />);
    expect(await screen.findByText("PDF konnte nicht angezeigt werden.")).toBeInTheDocument();
  });

  it("zoom steps by 0.25 within 0.5..3", async () => {
    render(<PdfView pageId={ID} title="Skript" onConverted={() => {}} onError={() => {}} />);
    await screen.findAllByTestId("pdf-page");
    const out = screen.getByRole("button", { name: "Verkleinern" });
    for (let i = 0; i < 3; i++) fireEvent.click(out);
    expect(out).toBeDisabled(); // 1.25 -> 0.5
    const inn = screen.getByRole("button", { name: "Vergrößern" });
    for (let i = 0; i < 10; i++) fireEvent.click(inn);
    expect(inn).toBeDisabled(); // 0.5 -> 3
  });

  it("converts to a text page right after the pdf and reports it", async () => {
    mocks.extractText.mockResolvedValue(["Eins", "# Zwei"]);
    api.createPage.mockResolvedValue({ id: "B/01 K/03 Skript (Text).md", title: "x", kind: "markdown" });
    const onConverted = vi.fn();
    render(<PdfView pageId={ID} title="Skript" onConverted={onConverted} onError={() => {}} />);
    await screen.findAllByTestId("pdf-page");
    fireEvent.click(screen.getByRole("button", { name: "Als Text übernehmen" }));
    await waitFor(() => expect(onConverted).toHaveBeenCalledWith("B/01 K/03 Skript (Text).md"));
    expect(api.createPage).toHaveBeenCalledWith(
      "B/01 K",
      "Skript (Text)",
      ID,
      "Eins\n\n---\n\n\\# Zwei\n",
    );
  });
});
