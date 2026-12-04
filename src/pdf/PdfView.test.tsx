import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PdfView } from "./PdfView";
import * as shelfApi from "../api/shelf";
import { requestJump } from "../search/jump";
import { forgetAll } from "../book/pageCache";

const mocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  fetchPdfBytes: vi.fn(),
  extractText: vi.fn(),
  TextLayer: class {
    constructor(public o: { textContentSource: { items: { str: string }[] }; container: HTMLElement }) {}
    async render() {
      for (const it of this.o.textContentSource.items) {
        const s = document.createElement("span");
        s.textContent = it.str;
        this.o.container.append(s);
      }
    }
    cancel() {}
  },
}));

vi.mock("../api/shelf", () => ({ createPage: vi.fn() }));
vi.mock("./pdfjs", () => ({ pdfjs: { getDocument: mocks.getDocument, TextLayer: mocks.TextLayer } }));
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
  forgetAll();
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

/** Pages become visible at once (as if scrolled to). */
function seeAll() {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.cb([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
}

function docWith(texts: string[]) {
  const page = (n: number) => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 140 * scale }),
    render: () => ({ cancel() {}, promise: Promise.resolve() }),
    getTextContent: async () => ({ items: [{ str: texts[n - 1], hasEOL: false }] }),
  });
  return { promise: Promise.resolve({ numPages: texts.length, getPage: async (n: number) => page(n) }), destroy: vi.fn() };
}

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

  it("scrolls to the pdf page with the search match", async () => {
    const texts = ["Inhalt", "Rechtlich ist jedes Tattoo", "eine Körperverletzung."];
    const page = (n: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 140 * scale }),
      render: () => ({ cancel() {}, promise: Promise.resolve() }),
      getTextContent: async () => ({ items: [{ str: texts[n - 1], hasEOL: false }] }),
    });
    mocks.getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 3, getPage: async (n: number) => page(n) }),
      destroy: vi.fn(),
    });
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    requestJump(ID, "eine Körperverletzung");
    render(<PdfView pageId={ID} title="Skript" onConverted={() => {}} onError={() => {}} />);
    const slots = await screen.findAllByTestId("pdf-page");
    await waitFor(() => expect(scrolled).toEqual([slots[2]]));
  });

  it("lays selectable text over each visible page", async () => {
    seeAll();
    mocks.getDocument.mockReturnValue(docWith(["Erste Seite", "Zweite Seite"]));
    const { container } = render(<PdfView pageId={ID} title="Skript" onConverted={() => {}} onError={() => {}} />);
    await waitFor(() =>
      expect([...container.querySelectorAll(".pdf-page .textLayer")].map((l) => l.textContent)).toEqual([
        "Erste Seite",
        "Zweite Seite",
      ]),
    );
  });

  it("marks the search words on the page it jumps to and centers the first mark", async () => {
    seeAll();
    mocks.getDocument.mockReturnValue(docWith(["Inhalt eine", "Rechtlich ist jedes Tattoo", "eine Körperverletzung."]));
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    requestJump(ID, "eine Körperverletzung");
    const { container } = render(<PdfView pageId={ID} title="Skript" onConverted={() => {}} onError={() => {}} />);
    await waitFor(() =>
      expect([...container.querySelectorAll(".pdf-mark")].map((m) => m.textContent)).toEqual([
        "eine Körperverletzung",
      ]),
    );
    // only on the page with the match
    expect(container.querySelectorAll(".pdf-page")[0].querySelector(".pdf-mark")).toBeNull();
    await waitFor(() => expect(scrolled[scrolled.length - 1]).toBe(container.querySelector(".pdf-mark")));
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

describe("PdfView in full screen", () => {
  it("turns one PDF page at a time, and hands over at the last one", async () => {
    mocks.getDocument.mockReturnValue(fakeDoc(3));
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    const onPastEnd = vi.fn();
    const onBeforeStart = vi.fn();
    render(
      <PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} paged onPastEnd={onPastEnd} onBeforeStart={onBeforeStart} />,
    );
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(3));
    const pages = screen.getAllByTestId("pdf-page");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(scrolled[scrolled.length - 1]).toBe(pages[1]);
    fireEvent.keyDown(window, { key: "PageDown" });
    expect(scrolled[scrolled.length - 1]).toBe(pages[2]);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onPastEnd).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(scrolled[scrolled.length - 1]).toBe(pages[1]);
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(onBeforeStart).toHaveBeenCalledTimes(1);
  });

  it("leaves the keys alone when not in full screen", async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(2));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(scrolled).toEqual([]);
  });
});

describe("PdfView remembers where the reader was", () => {
  it("opens at the page read last and keeps the new one", async () => {
    const { savePosition, loadPosition } = await import("../hefte/readingState");
    localStorage.clear();
    mocks.getDocument.mockReturnValue(fakeDoc(4));
    savePosition("C:/R", ID, { page: 2, fraction: 0.75 });
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} shelf="C:/R" paged />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(4));
    const pages = screen.getAllByTestId("pdf-page");
    await waitFor(() => expect(scrolled[scrolled.length - 1]).toBe(pages[2]));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(loadPosition("C:/R", ID)).toEqual({ page: 3, fraction: 1 });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(loadPosition("C:/R", ID)).toEqual({ page: 1, fraction: 0.5 });
  });
});

describe("PdfView zoom", () => {
  it("Ctrl + mouse wheel makes the pages bigger and smaller", async () => {
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(2));
    const desk = document.querySelector(".paper-bg")!;
    expect(screen.getByText("100 %")).toBeInTheDocument();
    fireEvent.wheel(desk, { deltaY: -100, ctrlKey: true });
    expect(screen.getByText("120 %")).toBeInTheDocument();
    fireEvent.wheel(desk, { deltaY: 100, ctrlKey: true });
    fireEvent.wheel(desk, { deltaY: 100, ctrlKey: true });
    expect(screen.getByText("80 %")).toBeInTheDocument();
    // Without Ctrl the wheel only scrolls.
    fireEvent.wheel(desk, { deltaY: 100 });
    expect(screen.getByText("80 %")).toBeInTheDocument();
  });
});
