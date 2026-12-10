import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { HefteView } from "./HefteView";
import type { Book } from "../api/types";
import { savePosition } from "./readingState";

const m = vi.hoisted(() => ({
  heftCovers: vi.fn(),
  saveHeftCover: vi.fn(),
  importHeftBytes: vi.fn(),
  importHeft: vi.fn(),
  fetchPdfBytes: vi.fn(),
  renderPdfCover: vi.fn(),
  scaleCover: vi.fn(),
  epubCover: vi.fn(),
  runBackgroundExtraction: vi.fn(),
  open: vi.fn(),
  observers: [] as { cb: (e: { isIntersecting: boolean; target: Element }[]) => void; els: Element[] }[],
}));
vi.mock("../api/shelf", () => ({
  heftCovers: m.heftCovers,
  saveHeftCover: m.saveHeftCover,
  importHeftBytes: m.importHeftBytes,
  importHeft: m.importHeft,
  fileUrl: (p: string) => `asset://${p}`,
}));
vi.mock("../pdf/backgroundExtract", () => ({ fetchPdfBytes: m.fetchPdfBytes, runBackgroundExtraction: m.runBackgroundExtraction }));
vi.mock("./cover", () => ({ renderPdfCover: m.renderPdfCover, scaleCover: m.scaleCover }));
vi.mock("../epub/foliate", () => ({ epubCover: m.epubCover }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: m.open }));

const book: Book = {
  summary: { id: "Hefte", title: "Hefte", color: "#7a2e3a", cover: null, chapterCount: 2, pageCount: 3, regal: null, kind: "hefte" },
  chapters: [
    {
      id: "Hefte/01 2025",
      title: "2025",
      pages: [
        { id: "Hefte/01 2025/01 ct.25.01.pdf", title: "ct.25.01", kind: "pdf" },
        { id: "Hefte/01 2025/02 ct.25.02.pdf", title: "ct.25.02", kind: "pdf" },
      ],
    },
    { id: "Hefte/02 2024", title: "2024", pages: [{ id: "Hefte/02 2024/01 ct.24.26.pdf", title: "ct.24.26", kind: "pdf" }] },
  ],
};

beforeEach(() => {
  m.observers = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      entry = { cb: (() => {}) as (e: { isIntersecting: boolean; target: Element }[]) => void, els: [] as Element[] };
      constructor(cb: (e: { isIntersecting: boolean; target: Element }[]) => void) {
        this.entry.cb = cb;
        m.observers.push(this.entry);
      }
      observe(el: Element) {
        this.entry.els.push(el);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  m.heftCovers.mockResolvedValue([
    { pageId: "Hefte/01 2025/01 ct.25.01.pdf", cover: "C:/R/Hefte/.titelbilder/ct.25.01.jpg" },
    { pageId: "Hefte/01 2025/02 ct.25.02.pdf", cover: null },
    { pageId: "Hefte/02 2024/01 ct.24.26.pdf", cover: null },
  ]);
  m.fetchPdfBytes.mockResolvedValue(new ArrayBuffer(4));
  m.renderPdfCover.mockResolvedValue(new Uint8Array([1, 2]));
  m.saveHeftCover.mockImplementation(async (id: string) => `C:/R/${id}.jpg`);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

const show = (extra: Partial<Parameters<typeof HefteView>[0]> = {}) =>
  render(<HefteView book={book} shelf="C:/R" onOpenPage={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} {...extra} />);

function seen(title: string) {
  const card = screen.getByRole("button", { name: title });
  for (const o of m.observers) if (o.els.includes(card)) o.cb([{ isIntersecting: true, target: card }]);
}

describe("HefteView", () => {
  it("shows the issues by year, with their covers, and opens one", async () => {
    const onOpenPage = vi.fn();
    show({ onOpenPage });
    const year = await screen.findByRole("region", { name: "2025" });
    expect(
      within(year)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual(["ct.25.01", "ct.25.02"]);
    expect(screen.getByRole("region", { name: "2024" })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "ct.25.01" }).querySelector("img")).toHaveAttribute(
        "src",
        expect.stringContaining("asset://C:/R/Hefte/.titelbilder/ct.25.01.jpg"),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "ct.25.02" }));
    expect(onOpenPage).toHaveBeenCalledWith("Hefte/01 2025/02 ct.25.02.pdf");
  });

  it("makes a missing cover only once its card is seen, one after the other", async () => {
    show();
    await screen.findByRole("region", { name: "2025" });
    await act(async () => {});
    expect(m.renderPdfCover).not.toHaveBeenCalled();
    await act(async () => {
      seen("ct.24.26");
      seen("ct.25.02");
    });
    await waitFor(() => expect(m.saveHeftCover).toHaveBeenCalledTimes(2));
    expect(m.saveHeftCover.mock.calls.map((c) => c[0])).toEqual(["Hefte/02 2024/01 ct.24.26.pdf", "Hefte/01 2025/02 ct.25.02.pdf"]);
    expect(m.fetchPdfBytes).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "ct.24.26" }).querySelector("img")).toHaveAttribute(
        "src",
        expect.stringContaining("Hefte/02 2024/01 ct.24.26.pdf.jpg"),
      ),
    );
  });

  it("shows how far each issue was read", async () => {
    savePosition("C:/R", "Hefte/01 2025/01 ct.25.01.pdf", { page: 40, fraction: 0.5 });
    show();
    const bar = within(await screen.findByRole("button", { name: "ct.25.01" })).getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "50");
    expect(within(screen.getByRole("button", { name: "ct.25.02" })).queryByRole("progressbar")).toBeNull();
  });

  it("takes dropped issues, counts along and says what it left out", async () => {
    const onChanged = vi.fn();
    let finish: () => void = () => {};
    m.importHeftBytes
      .mockImplementationOnce(
        () => new Promise((r) => (finish = () => r({ id: "Hefte/01 2025/03 ct.25.03.pdf", title: "ct.25.03", kind: "pdf" }))),
      )
      .mockRejectedValueOnce("„ct.25.01“ ist schon im Buch.");
    show({ onChanged });
    const view = await screen.findByRole("region", { name: "Hefte" });
    const file = (name: string) => new File(["%PDF"], name, { type: "application/pdf" });
    await act(async () => {
      fireEvent.drop(view, {
        dataTransfer: { files: [file("ct.25.03.pdf"), file("notizen.txt"), file("ct.25.01.pdf")], types: ["Files"] },
      });
    });
    expect(await screen.findByRole("status")).toHaveTextContent("1 von 2 Heften");
    await act(async () => finish());
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("1 Heft übernommen"));
    expect(screen.getByRole("status")).toHaveTextContent("notizen.txt (keine PDF oder EPUB)");
    expect(screen.getByRole("status")).toHaveTextContent("ct.25.01.pdf (schon im Buch)");
    expect(m.importHeftBytes).toHaveBeenCalledTimes(2);
    expect(m.importHeftBytes.mock.calls[0][0]).toBe("Hefte");
    expect(m.importHeftBytes.mock.calls[0][1]).toBe("ct.25.03.pdf");
    expect(onChanged).toHaveBeenCalled();
    expect(m.runBackgroundExtraction).toHaveBeenCalled();
  });

  it("takes a second drop after the first, never two at once", async () => {
    let running = 0;
    let most = 0;
    const order: string[] = [];
    m.importHeftBytes.mockImplementation(async (_b: string, name: string) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      order.push(name);
      running--;
      return { id: name, title: name, kind: "pdf" };
    });
    show();
    const view = await screen.findByRole("region", { name: "Hefte" });
    const file = (name: string) => new File(["%PDF"], name);
    await act(async () => {
      fireEvent.drop(view, { dataTransfer: { files: [file("a.pdf"), file("b.pdf")], types: ["Files"] } });
      fireEvent.drop(view, { dataTransfer: { files: [file("c.pdf")], types: ["Files"] } });
    });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("3 Hefte übernommen"));
    expect(order).toEqual(["a.pdf", "b.pdf", "c.pdf"]);
    expect(most).toBe(1);
  });

  it("adds issues picked in the file dialog", async () => {
    m.open.mockResolvedValue(["D:/Heise/ct.25.04.pdf", "D:/Heise/ct.25.05.pdf"]);
    m.importHeft.mockImplementation(async (_b: string, p: string) => ({ id: p, title: p, kind: "pdf" }));
    show();
    await screen.findByRole("region", { name: "2025" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Hefte hinzufügen …" })));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("2 Hefte übernommen"));
    expect(m.importHeft.mock.calls.map((c) => c[1])).toEqual(["D:/Heise/ct.25.04.pdf", "D:/Heise/ct.25.05.pdf"]);
  });

  it("says how to start in an empty Hefte book", async () => {
    m.heftCovers.mockResolvedValue([]);
    show({ book: { ...book, chapters: [] } });
    expect(await screen.findByText(/EPUBs hierher ziehen/)).toBeInTheDocument();
  });

  it("takes EPUBs too, with the cover the e-book brings", async () => {
    const epubBook: Book = {
      ...book,
      chapters: [
        { id: "Hefte/01 2025", title: "2025", pages: [{ id: "Hefte/01 2025/01 Make 2025-01.epub", title: "Make 2025-01", kind: "epub" }] },
      ],
    };
    m.heftCovers.mockResolvedValue([{ pageId: "Hefte/01 2025/01 Make 2025-01.epub", cover: null }]);
    m.epubCover.mockResolvedValue(new Blob(["jpg"]));
    m.scaleCover.mockResolvedValue(new Uint8Array([9]));
    m.importHeftBytes.mockResolvedValue({ id: "x", title: "x", kind: "epub" });
    show({ book: epubBook });
    await screen.findByRole("region", { name: "2025" });
    await act(async () => {});
    await act(async () => seen("Make 2025-01"));
    await waitFor(() => expect(m.saveHeftCover).toHaveBeenCalledWith("Hefte/01 2025/01 Make 2025-01.epub", new Uint8Array([9])));
    expect(m.renderPdfCover).not.toHaveBeenCalled();
    const view = screen.getByRole("region", { name: "Hefte" });
    await act(async () => {
      fireEvent.drop(view, { dataTransfer: { files: [new File(["PK"], "Make 2025-02.epub")], types: ["Files"] } });
    });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("1 Heft übernommen"));
  });
});
