import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { Sidebar } from "./Sidebar";
import * as shelfApi from "../api/shelf";
import type { Book } from "../api/types";
import { runBackgroundExtraction } from "../pdf/backgroundExtract";

vi.mock("../api/shelf", () => ({
  createPage: vi.fn(),
  createChapter: vi.fn(),
  renameEntry: vi.fn(),
  deleteEntry: vi.fn(),
  reorderChapters: vi.fn(),
  movePage: vi.fn(),
  loadBook: vi.fn(),
  importPdf: vi.fn(),
  importPdfBytes: vi.fn(),
  fileUrl: (p: string) => `asset://${p}`,
}));

vi.mock("../pdf/backgroundExtract", () => ({
  fetchPdfBytes: async () => new ArrayBuffer(1),
  extractAndStore: async () => {},
  runBackgroundExtraction: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const api = vi.mocked(shelfApi);

const book: Book = {
  summary: {
    id: "B",
    title: "Rust Grundlagen",
    color: "#c0392b",
    cover: null,
    chapterCount: 2,
    pageCount: 3,
  },
  chapters: [
    {
      id: "B/01 Einstieg",
      title: "Einstieg",
      pages: [
        { id: "B/01 Einstieg/01 Installation.md", title: "Installation", kind: "markdown" },
        { id: "B/01 Einstieg/02 Erstes Programm.md", title: "Erstes Programm", kind: "markdown" },
      ],
    },
    {
      id: "B/02 Variablen",
      title: "Variablen",
      pages: [{ id: "B/02 Variablen/01 Spickzettel.pdf", title: "Spickzettel", kind: "pdf" }],
    },
  ],
};

function renderSidebar(extra: Partial<ComponentProps<typeof Sidebar>> = {}) {
  const props = {
    book,
    activePageId: "B/01 Einstieg/01 Installation.md",
    activeDirty: false,
    onBack: vi.fn(),
    onOpenPage: vi.fn(),
    onBeforeChange: vi.fn().mockResolvedValue(undefined),
    onBookChanged: vi.fn(),
    onError: vi.fn(),
    ...extra,
  };
  render(<Sidebar {...props} />);
  return props;
}

describe("Sidebar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  afterEach(cleanup);

  it("renders chapters and pages in order, PDFs with 📄", () => {
    renderSidebar();
    expect(screen.getByText("Rust Grundlagen", { selector: "b" })).toBeInTheDocument();
    const items = screen.getAllByTestId(/^(chapter|page)-title$/).map((e) => e.textContent);
    expect(items).toEqual([
      "Einstieg",
      "Installation",
      "Erstes Programm",
      "Variablen",
      "📄 Spickzettel",
    ]);
    expect(screen.getByText("Installation").closest(".sb-page")).toHaveClass("active");
  });

  it("opens a page on click", () => {
    const p = renderSidebar();
    fireEvent.click(screen.getByText("Erstes Programm"));
    expect(p.onOpenPage).toHaveBeenCalledWith("B/01 Einstieg/02 Erstes Programm.md");
  });

  it("+ Seite creates a page with the default title and opens it", async () => {
    const created = {
      id: "B/02 Variablen/02 Neue Seite.md",
      title: "Neue Seite",
      kind: "markdown" as const,
    };
    api.createPage.mockResolvedValue(created);
    api.loadBook.mockResolvedValue(book);
    const p = renderSidebar();
    const chapter = screen.getByText("Variablen").closest(".sb-chapter") as HTMLElement;
    fireEvent.click(within(chapter).getByText("+ Seite"));
    const input = within(chapter).getByDisplayValue("Neue Seite");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(api.createPage).toHaveBeenCalledWith("B/02 Variablen", "Neue Seite", null, "");
    expect(p.onBookChanged).toHaveBeenCalledWith(book, created.id);
  });

  it("+ Kapitel creates a chapter", async () => {
    api.createChapter.mockResolvedValue({ id: "B/03 Neues Kapitel", title: "Neues Kapitel", pages: [] });
    api.loadBook.mockResolvedValue(book);
    renderSidebar();
    fireEvent.click(screen.getByText("+ Kapitel"));
    await act(async () => {
      fireEvent.keyDown(screen.getByDisplayValue("Neues Kapitel"), { key: "Enter" });
    });
    expect(api.createChapter).toHaveBeenCalledWith("B", "Neues Kapitel");
  });

  it("renames a page on double-click and keeps it open under its new id", async () => {
    api.renameEntry.mockResolvedValue("B/01 Einstieg/01 Setup.md");
    api.loadBook.mockResolvedValue(book);
    const p = renderSidebar();
    fireEvent.doubleClick(screen.getByText("Installation"));
    const input = screen.getByDisplayValue("Installation");
    fireEvent.change(input, { target: { value: "Setup" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(p.onBeforeChange).toHaveBeenCalled();
    expect(api.renameEntry).toHaveBeenCalledWith("B/01 Einstieg/01 Installation.md", "Setup");
    expect(p.onBookChanged).toHaveBeenCalledWith(book, "B/01 Einstieg/01 Setup.md");
    // page ids changed: pdf text is re-extracted under the new ids
    expect(runBackgroundExtraction).toHaveBeenCalledTimes(1);
  });

  it("Escape cancels renaming", () => {
    renderSidebar();
    fireEvent.doubleClick(screen.getByText("Einstieg"));
    fireEvent.keyDown(screen.getByDisplayValue("Einstieg"), { key: "Escape" });
    expect(api.renameEntry).not.toHaveBeenCalled();
    expect(screen.getByText("Einstieg")).toBeInTheDocument();
  });

  it("does not start an operation (so the editor stays unlocked) when cancelled or unchanged", () => {
    const p = renderSidebar();
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByText("Löschen"));
    fireEvent.click(screen.getByText("Abbrechen"));
    fireEvent.doubleClick(screen.getByText("Einstieg"));
    fireEvent.keyDown(screen.getByDisplayValue("Einstieg"), { key: "Enter" });
    expect(api.deleteEntry).not.toHaveBeenCalled();
    expect(p.onBeforeChange).not.toHaveBeenCalled();
  });

  it("reports a failing operation through onError", async () => {
    api.deleteEntry.mockRejectedValue(new Error("boom"));
    const p = renderSidebar();
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByText("Löschen"));
    await act(async () => {
      fireEvent.click(screen.getByText("In den Papierkorb"));
    });
    expect(p.onError).toHaveBeenCalledWith("boom");
    expect(p.onBookChanged).not.toHaveBeenCalled();
  });

  it("deletes a page after confirming", async () => {
    api.deleteEntry.mockResolvedValue(undefined);
    api.loadBook.mockResolvedValue(book);
    renderSidebar();
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByText("Löschen"));
    expect(
      screen.getByText("„Erstes Programm“ in den Papierkorb verschieben?"),
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByText("In den Papierkorb"));
    });
    expect(api.deleteEntry).toHaveBeenCalledWith("B/01 Einstieg/02 Erstes Programm.md");
  });

  it("importing via the dialog path appends the pdf and opens it", async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    vi.mocked(open).mockResolvedValue("/x/Skript.pdf");
    const created = { id: "B/02 Variablen/02 Skript.pdf", title: "Skript", kind: "pdf" as const };
    api.importPdf.mockResolvedValue(created);
    api.loadBook.mockResolvedValue(book);
    const p = renderSidebar();
    const chapter = screen.getByText("Variablen").closest(".sb-chapter") as HTMLElement;
    await act(async () => {
      fireEvent.click(within(chapter).getByText("PDF importieren…"));
    });
    expect(api.importPdf).toHaveBeenCalledWith("B/02 Variablen", "/x/Skript.pdf");
    expect(p.onBookChanged).toHaveBeenCalledWith(book, created.id);
  });

  it("dropping files on a chapter imports only the pdfs", async () => {
    const created = { id: "B/02 Variablen/02 Skript.pdf", title: "Skript", kind: "pdf" as const };
    api.importPdfBytes.mockResolvedValue(created);
    api.loadBook.mockResolvedValue(book);
    const p = renderSidebar();
    const chapter = screen.getByText("Variablen").closest(".sb-chapter") as HTMLElement;
    const pdf = new File([new Uint8Array([1, 2])], "Skript.PDF", { type: "application/pdf" });
    const txt = new File(["x"], "notiz.txt");
    await act(async () => {
      fireEvent.drop(chapter, { dataTransfer: { files: [txt, pdf], types: ["Files"] } });
    });
    expect(api.importPdfBytes).toHaveBeenCalledTimes(1);
    expect(api.importPdfBytes).toHaveBeenCalledWith(
      "B/02 Variablen",
      "Skript.PDF",
      expect.any(Uint8Array),
    );
    expect(p.onBookChanged).toHaveBeenCalledWith(book, created.id);
  });
});
