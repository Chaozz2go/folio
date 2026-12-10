import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PdfView } from "./PdfView";
import { showPdfArea } from "../comments/pdfAreas";
import * as shelfApi from "../api/shelf";
import { requestJump } from "../search/jump";
import { forgetAll } from "../book/pageCache";

const mocks = vi.hoisted(() => ({
  listComments: vi.fn(async () => [] as unknown[]),
  getDocument: vi.fn(),
  fetchPdfBytes: vi.fn(),
  extractText: vi.fn(),
  stampInfo: vi.fn(async () => ({ stamp: null, current: "f0" }) as unknown),
  stampOriginal: vi.fn(async () => new ArrayBuffer(8)),
  saveStamped: vi.fn(async () => "f1"),
  removeStamp: vi.fn(async () => "f2"),
  drawStamp: vi.fn(async () => new Uint8Array([1, 2, 3])),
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

vi.mock("../api/shelf", () => ({
  createPage: vi.fn(),
  listComments: mocks.listComments,
  stampInfo: mocks.stampInfo,
  stampOriginal: mocks.stampOriginal,
  saveStamped: mocks.saveStamped,
  removeStamp: mocks.removeStamp,
}));
vi.mock("../akte/stamp", async (orig) => ({ ...(await orig<typeof import("../akte/stamp")>()), drawStamp: mocks.drawStamp }));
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
      expect([...container.querySelectorAll(".pdf-page .textLayer")].map((l) => l.textContent)).toEqual(["Erste Seite", "Zweite Seite"]),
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
    await waitFor(() => expect([...container.querySelectorAll(".pdf-mark")].map((m) => m.textContent)).toEqual(["eine Körperverletzung"]));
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
    expect(api.createPage).toHaveBeenCalledWith("B/01 K", "Skript (Text)", ID, "Eins\n\n---\n\n\\# Zwei\n");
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
      <PdfView
        pageId={ID}
        title="Skript"
        onConverted={vi.fn()}
        onError={vi.fn()}
        paged
        onPastEnd={onPastEnd}
        onBeforeStart={onBeforeStart}
      />,
    );
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(3));
    // The pages can be in the DOM before the key listener's effect has run: let it run first.
    await act(async () => {});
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
    await act(async () => {});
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

describe("PdfView marks and comments", () => {
  const note = (id: string, page: number, rects: number[][], extra = {}) => ({
    id,
    quote: "",
    text: `Notiz ${id}`,
    user: "Chris",
    at: 1,
    resolved: false,
    area: { page, rects },
    ...extra,
  });

  it("shows the open comments' places on their pages; a click opens the comment", async () => {
    mocks.listComments.mockResolvedValue([note("a", 1, [[0.1, 0.2, 0.3, 0.05]]), note("b", 0, [[0, 0, 0.5, 0.5]], { resolved: true })]);
    const onOpenComment = vi.fn();
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} onOpenComment={onOpenComment} onMark={vi.fn()} />);
    await waitFor(() => expect(document.querySelectorAll(".pdf-note")).toHaveLength(1));
    const pages = screen.getAllByTestId("pdf-page");
    const mark = pages[1].querySelector(".pdf-note") as HTMLElement;
    expect(mark.style.left).toBe("10%");
    expect(mark.style.top).toBe("20%");
    expect(mark.style.width).toBe("30%");
    expect(mark).toHaveAttribute("title", "Chris: Notiz a");
    fireEvent.click(mark);
    expect(onOpenComment).toHaveBeenCalledWith("a");
  });

  it("draws an area to comment on", async () => {
    const onMark = vi.fn();
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} onOpenComment={vi.fn()} onMark={onMark} />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(2));
    const page = screen.getAllByTestId("pdf-page")[0];
    page.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 400, right: 200, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect;
    fireEvent.click(screen.getByRole("button", { name: "Bereich markieren" }));
    fireEvent.mouseDown(page, { clientX: 20, clientY: 40, button: 0 });
    fireEvent.mouseMove(page, { clientX: 120, clientY: 80 });
    fireEvent.mouseUp(page, { clientX: 120, clientY: 80 });
    expect(onMark).toHaveBeenCalledTimes(1);
    const { quote, area } = onMark.mock.calls[0][0];
    expect(quote).toBe("");
    expect(area.page).toBe(0);
    expect(area.rects[0].map((v: number) => Math.round(v * 100) / 100)).toEqual([0.1, 0.1, 0.5, 0.1]);
    // One area at a time: the mode ends.
    expect(screen.getByRole("button", { name: "Bereich markieren" })).toHaveAttribute("aria-pressed", "false");
  });

  it("goes to a comment's place when asked", async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} onOpenComment={vi.fn()} onMark={vi.fn()} />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(2));
    act(() => showPdfArea(ID, { page: 1, rects: [[0.1, 0.5, 0.2, 0.1]] }));
    const flash = screen.getAllByTestId("pdf-page")[1].querySelector(".pdf-note-flash") as HTMLElement;
    expect(flash).not.toBeNull();
    expect(scrolled).toContain(flash);
  });
});

describe("PdfView Eingangsstempel", () => {
  beforeEach(() => mocks.stampInfo.mockResolvedValue({ stamp: null, current: "f0" }));
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const box = () => ({ left: 0, top: 0, width: 200, height: 400, right: 200, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect;

  it("is only there where stamping is offered", async () => {
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "Eingangsstempel" })).toBeNull();
  });

  it("stamps where one clicks, with today's date and one's name", async () => {
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} stamp={{ userName: "Chris" }} />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(2));
    const page = screen.getAllByTestId("pdf-page")[1];
    page.getBoundingClientRect = box;
    fireEvent.click(await screen.findByRole("button", { name: "Eingangsstempel" }));
    fireEvent.mouseDown(page, { clientX: 150, clientY: 40, button: 0 });
    const dialog = await screen.findByRole("dialog", { name: "Eingangsstempel" });
    expect((dialog.querySelector("input[type=date]") as HTMLInputElement).value).toBe(today());
    expect((dialog.querySelector("input[type=text]") as HTMLInputElement).value).toBe("Chris");
    fireEvent.click(screen.getByRole("button", { name: "Stempeln" }));
    await waitFor(() => expect(mocks.saveStamped).toHaveBeenCalled());
    const want = { page: 1, x: 0.75, y: 0.1, date: today(), name: "Chris" };
    expect(mocks.drawStamp).toHaveBeenCalledWith(expect.any(Uint8Array), want);
    expect(mocks.saveStamped).toHaveBeenCalledWith(ID, new Uint8Array([1, 2, 3]), want, "f0");
    expect(mocks.stampOriginal).toHaveBeenCalledWith(ID);
    // The stamped file is shown: the PDF is read again.
    await waitFor(() => expect(mocks.fetchPdfBytes).toHaveBeenCalledTimes(2));
  });

  it("changes or takes off a stamp that is there", async () => {
    mocks.stampInfo.mockResolvedValue({ stamp: { page: 0, x: 0.8, y: 0.1, date: "2026-12-01", name: "Chris" }, current: "f0" });
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={vi.fn()} stamp={{ userName: "Alex" }} />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(2));
    fireEvent.click(await screen.findByRole("button", { name: "Eingangsstempel" }));
    const dialog = await screen.findByRole("dialog", { name: "Eingangsstempel" });
    const date = dialog.querySelector("input[type=date]") as HTMLInputElement;
    expect(date.value).toBe("2026-12-01");
    fireEvent.change(date, { target: { value: "2026-12-02" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() =>
      expect(mocks.saveStamped).toHaveBeenCalledWith(
        ID,
        expect.any(Uint8Array),
        { page: 0, x: 0.8, y: 0.1, date: "2026-12-02", name: "Chris" },
        "f0",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Eingangsstempel" }));
    fireEvent.click(await screen.findByRole("button", { name: "Entfernen" }));
    // The file as written last is the one taken off.
    await waitFor(() => expect(mocks.removeStamp).toHaveBeenCalledWith(ID, "f1"));
  });

  it("placing a stamp and marking an area do not run at once", async () => {
    render(
      <PdfView
        pageId={ID}
        title="Skript"
        onConverted={vi.fn()}
        onError={vi.fn()}
        onMark={vi.fn()}
        onOpenComment={vi.fn()}
        stamp={{ userName: "Chris" }}
      />,
    );
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(2));
    fireEvent.click(await screen.findByRole("button", { name: "Eingangsstempel" }));
    fireEvent.click(screen.getByRole("button", { name: "Bereich markieren" }));
    expect(screen.getByRole("button", { name: "Eingangsstempel" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Eingangsstempel" }));
    expect(screen.getByRole("button", { name: "Bereich markieren" })).toHaveAttribute("aria-pressed", "false");
  });

  it("says why a stamp could not be set", async () => {
    mocks.drawStamp.mockRejectedValueOnce(new Error("Diese PDF ist geschützt; ein Stempel lässt sich nicht hineinschreiben."));
    const onError = vi.fn();
    render(<PdfView pageId={ID} title="Skript" onConverted={vi.fn()} onError={onError} stamp={{ userName: "Chris" }} />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-page")).toHaveLength(2));
    const page = screen.getAllByTestId("pdf-page")[0];
    page.getBoundingClientRect = box;
    fireEvent.click(await screen.findByRole("button", { name: "Eingangsstempel" }));
    fireEvent.mouseDown(page, { clientX: 100, clientY: 200, button: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "Stempeln" }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringMatching(/geschützt/)));
    expect(mocks.saveStamped).not.toHaveBeenCalled();
  });
});
