import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { Sidebar } from "./Sidebar";
import * as shelfApi from "../api/shelf";
import type { Book, Chapter, Page } from "../api/types";
import { runBackgroundExtraction } from "../pdf/backgroundExtract";

vi.mock("../api/shelf", () => ({
  createPage: vi.fn(),
  createChapter: vi.fn(),
  renameEntry: vi.fn(),
  deleteEntry: vi.fn(),
  reorderChapters: vi.fn(),
  movePage: vi.fn(),
  movePageToBook: vi.fn(),
  readWordFile: vi.fn(),
  importFiles: vi.fn(),
  importFileBytes: vi.fn(),
  saveFile: vi.fn(),
  scanShelf: vi.fn(),
  loadBook: vi.fn(),
  importPdf: vi.fn(),
  importPdfBytes: vi.fn(),
  readPage: vi.fn(),
  listTemplates: vi.fn(),
  readTemplate: vi.fn(),
  saveTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
  writePage: vi.fn(),
  fileUrl: (p: string) => `asset://${p}`,
}));

vi.mock("../pdf/backgroundExtract", () => ({
  fetchPdfBytes: async () => new ArrayBuffer(1),
  extractAndStore: async () => {},
  runBackgroundExtraction: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
import { open as openDialog } from "@tauri-apps/plugin-dialog";

const api = vi.mocked(shelfApi);

const book: Book = {
  summary: {
    id: "B",
    title: "Rust Grundlagen",
    color: "#c0392b",
    cover: null,
    chapterCount: 2,
    pageCount: 3,
    regal: null,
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
    api.listTemplates.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("renders chapters and pages in order, PDFs marked as such", () => {
    renderSidebar();
    expect(screen.getByText("Rust Grundlagen", { selector: "b" })).toBeInTheDocument();
    const items = screen.getAllByTestId(/^(chapter|page)-title$/).map((e) => e.textContent);
    expect(items).toEqual(["Einstieg", "Installation", "Erstes Programm", "Variablen", "Spickzettel"]);
    expect(screen.getByText("Spickzettel").closest(".sb-page")!.querySelector('[aria-label="PDF"]')).not.toBeNull();
    expect(screen.getByText("Installation").closest(".sb-page")!.querySelector('[aria-label="PDF"]')).toBeNull();
    expect(screen.getByText("Installation").closest(".sb-page")).toHaveClass("active");
  });

  it("shows the book folder and a page in the Explorer", () => {
    const onReveal = vi.fn();
    renderSidebar({ onReveal });
    fireEvent.click(screen.getByLabelText("Buchmenü"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Im Explorer öffnen" }));
    expect(onReveal).toHaveBeenCalledWith("B");
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Im Explorer zeigen" }));
    expect(onReveal).toHaveBeenLastCalledWith("B/01 Einstieg/02 Erstes Programm.md");
  });

  it("opens a page on click", () => {
    const p = renderSidebar();
    fireEvent.click(screen.getByText("Erstes Programm"));
    expect(p.onOpenPage).toHaveBeenCalledWith("B/01 Einstieg/02 Erstes Programm.md");
  });

  it("opens a page in a new tab on request: Ctrl+click, middle click, or from its menu", () => {
    const p = renderSidebar();
    const id = "B/01 Einstieg/02 Erstes Programm.md";
    fireEvent.click(screen.getByText("Erstes Programm"), { ctrlKey: true });
    expect(p.onOpenPage).toHaveBeenLastCalledWith(id, { newTab: true });
    vi.mocked(p.onOpenPage).mockClear();
    fireEvent(screen.getByText("Erstes Programm"), new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(p.onOpenPage).toHaveBeenLastCalledWith(id, { newTab: true });
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByRole("menuitem", { name: "In neuem Tab öffnen" }));
    expect(p.onOpenPage).toHaveBeenLastCalledWith(id, { newTab: true });
    expect(p.onOpenPage).toHaveBeenCalledTimes(2);
  });

  it("asks before a page stops being a runbook; marking one needs no question", () => {
    const onToggleRunbook = vi.fn();
    const id = "B/01 Einstieg/02 Erstes Programm.md";
    renderSidebar({ onToggleRunbook, runbookIds: new Set([id]) });
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Kein Runbook mehr" }));
    expect(onToggleRunbook).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Runbook-Markierung entfernen" })).getByRole("button", { name: "Markierung entfernen" }),
    );
    expect(onToggleRunbook).toHaveBeenCalledWith(id, false);
    fireEvent.contextMenu(screen.getByText("Installation"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Als Runbook markieren" }));
    expect(onToggleRunbook).toHaveBeenLastCalledWith("B/01 Einstieg/01 Installation.md", true);
  });

  it("offers no new tab for a chapter", () => {
    renderSidebar();
    fireEvent.contextMenu(screen.getByText("Einstieg"));
    expect(screen.queryByRole("menuitem", { name: "In neuem Tab öffnen" })).toBeNull();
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
    fireEvent.click(within(chapter).getByRole("button", { name: "Seite" }));
    const input = within(chapter).getByDisplayValue("Neue Seite");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(api.createPage).toHaveBeenCalledWith("B/02 Variablen", "Neue Seite", null, "");
    expect(p.onBookChanged).toHaveBeenCalledWith(book, created.id);
  });

  it("a locked book asks first; without the go-ahead nothing changes", async () => {
    api.renameEntry.mockResolvedValue("B/01 Einstieg/01 Setup.md");
    api.loadBook.mockResolvedValue(book);
    const mayChange = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const p = renderSidebar({ mayChange });
    const renameTo = async (title: string) => {
      fireEvent.doubleClick(screen.getByText("Installation"));
      const input = screen.getByDisplayValue("Installation");
      fireEvent.change(input, { target: { value: title } });
      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });
    };
    await renameTo("Setup");
    expect(mayChange).toHaveBeenCalledTimes(1);
    expect(api.renameEntry).not.toHaveBeenCalled();
    expect(p.onBeforeChange).not.toHaveBeenCalled();
    await renameTo("Setup");
    expect(api.renameEntry).toHaveBeenCalledWith("B/01 Einstieg/01 Installation.md", "Setup");
  });

  it("shows the lock and offers to lock or unlock in the book menu", () => {
    const onToggleLock = vi.fn();
    renderSidebar({ book: { ...book, summary: { ...book.summary, locked: true } }, lockState: "locked", onToggleLock });
    expect(screen.getByLabelText("Buch gesperrt")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Buchmenü" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sperre aufheben" }));
    expect(onToggleLock).toHaveBeenCalled();
  });

  it("an Akte keeps its overview at the top, with what is left to file", () => {
    const onOpen = vi.fn();
    renderSidebar({ overview: { count: 3, active: false, onOpen } });
    const entry = screen.getByRole("button", { name: /Übersicht/ });
    expect(entry).toHaveTextContent("3");
    expect(entry).toHaveAttribute("title", "3 Dateien noch zuzuordnen");
    fireEvent.click(entry);
    expect(onOpen).toHaveBeenCalled();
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

  it("reports a failing operation through onError and reloads the book", async () => {
    api.deleteEntry.mockRejectedValue(new Error("boom"));
    const reloaded = { ...book, chapters: book.chapters.slice(0, 1) };
    api.loadBook.mockResolvedValue(reloaded);
    const p = renderSidebar();
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByText("Löschen"));
    await act(async () => {
      fireEvent.click(screen.getByText("In den Papierkorb"));
    });
    expect(p.onError).toHaveBeenCalledWith("boom");
    // ids may have changed half-way: continue with what is on disk now
    expect(api.loadBook).toHaveBeenCalledWith("B");
    expect(p.onBookChanged).toHaveBeenCalledWith(reloaded, "B/01 Einstieg/01 Installation.md");
  });

  it("still reports the error when reloading after a failed operation fails too", async () => {
    api.deleteEntry.mockRejectedValue(new Error("boom"));
    api.loadBook.mockRejectedValue(new Error("weg"));
    const p = renderSidebar();
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByText("Löschen"));
    await act(async () => {
      fireEvent.click(screen.getByText("In den Papierkorb"));
    });
    expect(p.onError).toHaveBeenCalledWith("boom");
    expect(p.onBookChanged).not.toHaveBeenCalled();
  });

  it("saves a page as template without its front matter", async () => {
    api.readPage.mockResolvedValue("---\ngesperrt: true\n---\n# Tag\n\n- [ ] Punkt\n");
    api.saveTemplate.mockResolvedValue(undefined);
    const p = renderSidebar();
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByText("Als Vorlage speichern…"));
    const input = screen.getByDisplayValue("Erstes Programm");
    fireEvent.change(input, { target: { value: "Tagesplan" } });
    api.listTemplates.mockResolvedValue(["Tagesplan"]);
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(p.onBeforeChange).toHaveBeenCalled();
    expect(api.readPage).toHaveBeenCalledWith("B/01 Einstieg/02 Erstes Programm.md");
    expect(api.saveTemplate).toHaveBeenCalledWith("Tagesplan", "# Tag\n\n- [ ] Punkt\n");
    // now offered for new pages
    expect(screen.getAllByText("Aus Vorlage…").length).toBeGreaterThan(0);
  });

  it("moves a page into a chapter of another book and follows it there", async () => {
    const other: Book = {
      summary: { ...book.summary, id: "C", title: "Kochbuch" },
      chapters: [
        { id: "C/01 Suppen", title: "Suppen", pages: [] },
        { id: "C/02 Kuchen", title: "Kuchen", pages: [] },
      ],
    };
    api.scanShelf.mockResolvedValue([book.summary, other.summary]);
    api.loadBook.mockImplementation(async (id) => (id === "C" ? other : book));
    api.movePageToBook.mockResolvedValue("C/02 Kuchen/01 Installation.md");
    const onMovedAway = vi.fn();
    const p = renderSidebar({ onMovedAway });
    fireEvent.contextMenu(screen.getByText("Installation"));
    fireEvent.click(screen.getByText("In anderes Buch verschieben…"));
    const dialog = await screen.findByRole("dialog", { name: "In anderes Buch verschieben" });
    // the own book is not offered
    expect(within(dialog).queryByRole("option", { name: "Rust Grundlagen" })).toBeNull();
    await within(dialog).findByRole("option", { name: "2. Kuchen" });
    fireEvent.change(within(dialog).getByLabelText("Kapitel"), { target: { value: "C/02 Kuchen" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Verschieben"));
    });
    expect(p.onBeforeChange).toHaveBeenCalled();
    expect(api.movePageToBook).toHaveBeenCalledWith("B/01 Einstieg/01 Installation.md", "C/02 Kuchen");
    expect(onMovedAway).toHaveBeenCalledWith("C", "C/02 Kuchen/01 Installation.md");
  });

  it("offers moving to another book only for pages", () => {
    renderSidebar();
    fireEvent.contextMenu(screen.getByText("Einstieg"));
    expect(screen.queryByText("In anderes Buch verschieben…")).toBeNull();
  });

  it("imports a Word file, one page per heading 1 if wanted", async () => {
    // a tiny document: the conversion itself is tested in word.test.ts
    const { Document, HeadingLevel, Packer, Paragraph } = await import("docx");
    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({ text: "Netz", heading: HeadingLevel.HEADING_1 }),
            new Paragraph("a"),
            new Paragraph({ text: "Server", heading: HeadingLevel.HEADING_1 }),
            new Paragraph("b"),
          ],
        },
      ],
    });
    const bytes = await (await Packer.toBlob(doc)).arrayBuffer();
    vi.mocked(openDialog).mockResolvedValue("C:\\Ablage\\IT Doku.docx");
    api.readWordFile.mockResolvedValue(bytes);
    api.createPage.mockImplementation(async (chapterId, title) => ({ id: `${chapterId}/0 ${title}.md`, title, kind: "markdown" }));
    api.loadBook.mockResolvedValue(book);
    const p = renderSidebar();
    await act(async () => {
      fireEvent.click(screen.getAllByText("Word importieren…")[0]);
    });
    expect(api.readWordFile).toHaveBeenCalledWith("C:\\Ablage\\IT Doku.docx");
    const dialog = await screen.findByRole("dialog", { name: "Word importieren" });
    expect(dialog).toHaveTextContent("„IT Doku“ hat Überschriften");
    expect(within(dialog).getByRole("radio", { name: /Eine Seite je Überschrift 1/ })).toBeChecked();
    expect(within(dialog).getByLabelText("Vorschau")).toHaveTextContent("Netz · Server");
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Aufteilen (2 Seiten)"));
    });
    expect(api.createPage).toHaveBeenCalledTimes(2);
    expect(api.createPage).toHaveBeenNthCalledWith(1, "B/01 Einstieg", "Netz", null, "# Netz\n\na\n");
    expect(api.createPage).toHaveBeenNthCalledWith(2, "B/01 Einstieg", "Server", null, "# Server\n\nb\n");
    expect(p.onBookChanged).toHaveBeenCalledWith(book, "B/01 Einstieg/0 Netz.md");
  });

  it("imports a Word file as chapters (heading 1) with pages (heading 2)", async () => {
    const { Document, HeadingLevel, Packer, Paragraph } = await import("docx");
    const h = (text: string, heading: (typeof HeadingLevel)[keyof typeof HeadingLevel]) => new Paragraph({ text, heading });
    const doc = new Document({
      sections: [
        {
          children: [
            h("Netz", HeadingLevel.HEADING_1),
            h("Router", HeadingLevel.HEADING_2),
            new Paragraph("a"),
            h("Server", HeadingLevel.HEADING_1),
            h("Hosts", HeadingLevel.HEADING_2),
            new Paragraph("b"),
          ],
        },
      ],
    });
    vi.mocked(openDialog).mockResolvedValue("C:\\Ablage\\IT Doku.docx");
    api.readWordFile.mockResolvedValue(await (await Packer.toBlob(doc)).arrayBuffer());
    api.createChapter.mockImplementation(async (_b, title) => ({ id: `B/0 ${title}`, title, pages: [] }));
    api.createPage.mockImplementation(async (chapterId, title) => ({ id: `${chapterId}/0 ${title}.md`, title, kind: "markdown" }));
    api.loadBook.mockResolvedValue(book);
    const p = renderSidebar();
    await act(async () => {
      fireEvent.click(screen.getAllByText("Word importieren…")[0]);
    });
    const dialog = await screen.findByRole("dialog", { name: "Word importieren" });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Kapitel je Überschrift 1/ }));
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Aufteilen (2 Kapitel, 2 Seiten)"));
    });
    expect(api.createChapter.mock.calls).toEqual([
      ["B", "Netz"],
      ["B", "Server"],
    ]);
    expect(api.createPage.mock.calls).toEqual([
      ["B/0 Netz", "Router", null, "## Router\n\na\n"],
      ["B/0 Server", "Hosts", null, "## Hosts\n\nb\n"],
    ]);
    expect(p.onBookChanged).toHaveBeenCalledWith(book, "B/0 Netz/0 Router.md");
  });

  it("splits an existing page at its headings, the new pages right after it", async () => {
    api.readPage.mockResolvedValue("---\ntags: x\n---\nVorwort\n\n# Teil A\n\na\n\n# Teil B\n\nb\n");
    api.writePage.mockResolvedValue(undefined);
    api.renameEntry.mockResolvedValue("B/01 Einstieg/01 Einführung.md");
    api.createPage.mockImplementation(async (chapterId, title) => ({ id: `${chapterId}/0 ${title}.md`, title, kind: "markdown" }));
    const fresh: Book = {
      ...book,
      chapters: [
        {
          ...book.chapters[0],
          pages: [
            { id: "B/01 Einstieg/01 Installation.md", title: "Installation", kind: "markdown" },
            { id: "B/01 Einstieg/02 Teil A.md", title: "Teil A", kind: "markdown" },
            { id: "B/01 Einstieg/03 Teil B.md", title: "Teil B", kind: "markdown" },
            { id: "B/01 Einstieg/04 Erstes Programm.md", title: "Erstes Programm", kind: "markdown" },
          ],
        },
        book.chapters[1],
      ],
    };
    api.loadBook.mockResolvedValue(fresh);
    const p = renderSidebar();
    fireEvent.contextMenu(screen.getByText("Installation"));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "An Überschriften aufteilen…" }));
    });
    expect(p.onBeforeChange).toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "Seite aufteilen" });
    expect(within(dialog).queryByText("Alles auf eine Seite")).toBeNull();
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Aufteilen (3 Seiten)"));
    });
    // The page keeps the text before the first heading (and its front matter), the parts follow it.
    expect(api.writePage).toHaveBeenCalledWith("B/01 Einstieg/01 Installation.md", "---\ntags: x\n---\nVorwort\n");
    expect(api.renameEntry).not.toHaveBeenCalled();
    expect(api.createPage.mock.calls).toEqual([
      ["B/01 Einstieg", "Teil A", "B/01 Einstieg/01 Installation.md", "# Teil A\n\na\n"],
      ["B/01 Einstieg", "Teil B", "B/01 Einstieg/0 Teil A.md", "# Teil B\n\nb\n"],
    ]);
    expect(p.onBookChanged).toHaveBeenCalledWith(fresh, "B/01 Einstieg/01 Installation.md");
  });

  it("says so when a page has no headings to split at", async () => {
    api.readPage.mockResolvedValue("Nur Text.\n");
    const p = renderSidebar();
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "An Überschriften aufteilen…" }));
    });
    expect(p.onError).toHaveBeenCalledWith("„Erstes Programm“ hat keine Überschriften, an denen sie sich aufteilen ließe.");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before replacing a template with the same name", async () => {
    api.listTemplates.mockResolvedValue(["Tagesplan"]);
    api.readPage.mockResolvedValue("neu\n");
    api.saveTemplate.mockResolvedValue(undefined);
    renderSidebar();
    await act(async () => {});
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByText("Als Vorlage speichern…"));
    const input = screen.getByDisplayValue("Erstes Programm");
    fireEvent.change(input, { target: { value: "Tagesplan" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(api.saveTemplate).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByText("Ersetzen"));
    });
    expect(api.saveTemplate).toHaveBeenCalledWith("Tagesplan", "neu\n");
  });

  it("does not offer PDFs as templates", () => {
    renderSidebar();
    fireEvent.contextMenu(screen.getByText(/Spickzettel/));
    expect(screen.queryByText("Als Vorlage speichern…")).toBeNull();
  });

  it("creates a page from a template", async () => {
    api.listTemplates.mockResolvedValue(["Tagesplan", "Rezept"]);
    api.readTemplate.mockResolvedValue("# Zutaten\n");
    const created = { id: "B/02 Variablen/02 Rezept.md", title: "Rezept", kind: "markdown" as const };
    api.createPage.mockResolvedValue(created);
    api.loadBook.mockResolvedValue(book);
    const p = renderSidebar();
    const chapter = screen.getByText("Variablen").closest(".sb-chapter") as HTMLElement;
    fireEvent.click(await within(chapter).findByText("Aus Vorlage…"));
    const dialog = screen.getByRole("dialog", { name: "Neue Seite aus Vorlage" });
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Rezept"));
    });
    expect(within(dialog).getByText("# Zutaten")).toBeInTheDocument(); // preview
    expect(within(dialog).getByLabelText("Titel der Seite")).toHaveValue("Rezept");
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Seite anlegen"));
    });
    expect(api.createPage).toHaveBeenCalledWith("B/02 Variablen", "Rezept", null, "# Zutaten\n");
    expect(p.onBookChanged).toHaveBeenCalledWith(book, created.id);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("deletes a template from the picker", async () => {
    api.listTemplates.mockResolvedValue(["Tagesplan"]);
    api.readTemplate.mockResolvedValue("x");
    api.deleteTemplate.mockResolvedValue(undefined);
    renderSidebar();
    const chapter = screen.getByText("Variablen").closest(".sb-chapter") as HTMLElement;
    fireEvent.click(await within(chapter).findByText("Aus Vorlage…"));
    const dialog = screen.getByRole("dialog", { name: "Neue Seite aus Vorlage" });
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Tagesplan"));
    });
    api.listTemplates.mockResolvedValue([]);
    fireEvent.click(within(dialog).getByText("Vorlage löschen"));
    expect(api.deleteTemplate).not.toHaveBeenCalled();
    // cancelling by clicking beside the question keeps the picker open
    fireEvent.click(document.querySelectorAll(".dialog-overlay")[1]);
    expect(screen.queryByRole("dialog", { name: "Vorlage löschen" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Neue Seite aus Vorlage" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByText("Vorlage löschen"));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: "Vorlage löschen" })).getByRole("button", { name: "Löschen" }));
    });
    expect(api.deleteTemplate).toHaveBeenCalledWith("Tagesplan");
    expect(screen.queryByText("Aus Vorlage…")).toBeNull();
  });

  it("deletes a page after confirming", async () => {
    api.deleteEntry.mockResolvedValue("ab12");
    api.loadBook.mockResolvedValue(book);
    renderSidebar();
    fireEvent.contextMenu(screen.getByText("Erstes Programm"));
    fireEvent.click(screen.getByText("Löschen"));
    expect(screen.getByText("„Erstes Programm“ in den Papierkorb verschieben?")).toBeInTheDocument();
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

  describe("keeps the open page by position, also with duplicate titles", () => {
    const page = (ch: string, name: string): Page => ({
      id: `B/${ch}/${name}.md`,
      title: name.slice(3),
      kind: "markdown",
    });
    const chapter = (name: string, pages: string[]): Chapter => ({
      id: `B/${name}`,
      title: name.slice(3),
      pages: pages.map((n) => page(name, n)),
    });
    const mkBook = (chapters: Chapter[]): Book => ({
      summary: { ...book.summary, chapterCount: chapters.length },
      chapters,
    });
    // Two chapters with the same title, each with two pages titled "Neue Seite".
    const dupes = mkBook([
      chapter("01 Neu", ["01 Neue Seite", "02 Neue Seite", "03 X"]),
      chapter("02 Neu", ["01 Neue Seite", "02 Neue Seite"]),
    ]);
    const OPEN = "B/01 Neu/02 Neue Seite.md";

    it("adding a chapter keeps the second of two equal titles", async () => {
      api.createChapter.mockResolvedValue({ id: "B/03 K", title: "K", pages: [] });
      const fresh = mkBook([...dupes.chapters, chapter("03 K", [])]);
      api.loadBook.mockResolvedValue(fresh);
      const p = renderSidebar({ book: dupes, activePageId: OPEN });
      fireEvent.click(screen.getByText("+ Kapitel"));
      await act(async () => {
        fireEvent.keyDown(screen.getByDisplayValue("Neues Kapitel"), { key: "Enter" });
      });
      expect(p.onBookChanged).toHaveBeenCalledWith(fresh, OPEN);
    });

    it("deleting a page before the open one follows it down", async () => {
      api.deleteEntry.mockResolvedValue("ab12");
      const fresh = mkBook([chapter("01 Neu", ["01 Neue Seite", "02 X"]), dupes.chapters[1]]);
      api.loadBook.mockResolvedValue(fresh);
      const p = renderSidebar({ book: dupes, activePageId: OPEN });
      const first = screen.getAllByText("Neue Seite")[0];
      fireEvent.contextMenu(first);
      fireEvent.click(screen.getByText("Löschen"));
      await act(async () => {
        fireEvent.click(screen.getByText("In den Papierkorb"));
      });
      expect(api.deleteEntry).toHaveBeenCalledWith("B/01 Neu/01 Neue Seite.md");
      expect(p.onBookChanged).toHaveBeenCalledWith(fresh, "B/01 Neu/01 Neue Seite.md");
    });

    it("deleting the open page opens the first page", async () => {
      api.deleteEntry.mockResolvedValue("ab12");
      const fresh = mkBook([chapter("01 Neu", ["01 Neue Seite", "02 X"]), dupes.chapters[1]]);
      api.loadBook.mockResolvedValue(fresh);
      const p = renderSidebar({ book: dupes, activePageId: OPEN });
      fireEvent.contextMenu(screen.getAllByText("Neue Seite")[1]);
      fireEvent.click(screen.getByText("Löschen"));
      await act(async () => {
        fireEvent.click(screen.getByText("In den Papierkorb"));
      });
      expect(api.deleteEntry).toHaveBeenCalledWith(OPEN);
      expect(p.onBookChanged).toHaveBeenCalledWith(fresh, null);
    });
  });

  it("dropping files on a chapter: pdfs become pdf pages, everything else is kept as a file", async () => {
    const created = { id: "B/02 Variablen/02 Skript.pdf", title: "Skript", kind: "pdf" as const };
    api.importPdfBytes.mockResolvedValue(created);
    api.importFileBytes.mockResolvedValue({ id: "B/02 Variablen/03 notiz.txt", title: "notiz", kind: "file" });
    api.loadBook.mockResolvedValue(book);
    const p = renderSidebar();
    const chapter = screen.getByText("Variablen").closest(".sb-chapter") as HTMLElement;
    const pdf = new File([new Uint8Array([1, 2])], "Skript.PDF", { type: "application/pdf" });
    const txt = new File(["x"], "notiz.txt");
    await act(async () => {
      fireEvent.drop(chapter, { dataTransfer: { files: [txt, pdf], types: ["Files"] } });
    });
    expect(api.importPdfBytes).toHaveBeenCalledWith("B/02 Variablen", "Skript.PDF", expect.any(Uint8Array));
    expect(api.importFileBytes).toHaveBeenCalledWith("B/02 Variablen", "notiz.txt", expect.any(Uint8Array));
    expect(p.onBookChanged).toHaveBeenCalledWith(book, created.id);
  });

  it("asks whether a dropped Word file becomes a page or stays a file", async () => {
    api.importFileBytes.mockResolvedValue({ id: "B/02 Variablen/02 Angebot.docx", title: "Angebot", kind: "file" });
    api.loadBook.mockResolvedValue(book);
    renderSidebar();
    const chapter = screen.getByText("Variablen").closest(".sb-chapter") as HTMLElement;
    const docx = new File(["x"], "Angebot.docx");
    await act(async () => {
      fireEvent.drop(chapter, { dataTransfer: { files: [docx], types: ["Files"] } });
    });
    const dialog = screen.getByRole("dialog", { name: "Word-Datei" });
    expect(dialog).toHaveTextContent("„Angebot.docx“ als Seite übernehmen oder als Datei ablegen?");
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Als Datei ablegen"));
    });
    expect(api.importFileBytes).toHaveBeenCalledWith("B/02 Variablen", "Angebot.docx", expect.any(Uint8Array));
    expect(api.createPage).not.toHaveBeenCalled();
  });

  it("keeps any files from the file dialog in the chapter and shows them with their kind", async () => {
    vi.mocked(openDialog).mockResolvedValue(["C:\\Ablage\\Angebot.xlsx", "C:\\Ablage\\Backup.zip"]);
    const fresh: Book = {
      ...book,
      chapters: [
        book.chapters[0],
        {
          ...book.chapters[1],
          pages: [...book.chapters[1].pages, { id: "B/02 Variablen/02 Angebot.xlsx", title: "Angebot", kind: "file" }],
        },
      ],
    };
    api.importFiles.mockResolvedValue([{ id: "B/02 Variablen/02 Angebot.xlsx", title: "Angebot", kind: "file" }]);
    api.loadBook.mockResolvedValue(fresh);
    const p = renderSidebar();
    await act(async () => {
      fireEvent.click(screen.getAllByText("Datei ablegen…")[1]);
    });
    expect(api.importFiles).toHaveBeenCalledWith("B/02 Variablen", ["C:\\Ablage\\Angebot.xlsx", "C:\\Ablage\\Backup.zip"]);
    expect(p.onBookChanged).toHaveBeenCalledWith(fresh, "B/02 Variablen/02 Angebot.xlsx");
    cleanup();
    renderSidebar({ book: fresh });
    const row = screen.getByText("Angebot").closest(".sb-page")!;
    expect(row.querySelector('[aria-label="Datei"]')).not.toBeNull();
    expect(row).toHaveTextContent("Angebot.xlsx");
  });
});
