import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useImperativeHandle, type ReactNode, type Ref } from "react";
import { BookView } from "./BookView";
import * as shelfApi from "../api/shelf";
import type { Book } from "../api/types";
import { UnresolvedConflictError } from "./ConflictDialog";

const mocks = vi.hoisted(() => ({
  flush: vi.fn(),
  destroy: vi.fn(),
  openShelf: vi.fn(),
  closeHandler: null as null | ((e: { preventDefault(): void }) => Promise<void>),
  view: { kind: "book", bookId: "B", pageId: "B/01 K/01 Seite.md" as string | null },
  sidebar: null as null | { onBack(): void; onHide?(): void; mayChange?(): Promise<boolean>; lockState?: string | null },
  openBook: vi.fn(),
  openUrl: vi.fn(),
  editorProps: null as null | { onFollowLink?(href: string): void; editing?: boolean; onEditingChange?(on: boolean): void },
}));

vi.mock("../api/shelf", () => ({
  loadBook: vi.fn(),
  resolveLink: vi.fn(),
  backlinks: vi.fn(),
  openAttachment: vi.fn(),
  attachmentInfo: vi.fn(),
  listVersions: vi.fn(),
  setBookmark: vi.fn(),
  akteAdoptable: vi.fn(),
  akteAdopt: vi.fn(),
  listDocLists: vi.fn(),
  setDocList: vi.fn(),
  readPage: vi.fn(),
  akteImport: vi.fn(),
  closeToTray: vi.fn(),
}));
vi.mock("../epub/EpubView", () => ({
  EpubView: (p: { title: string; active: boolean; onPastEnd?(): void }) => (
    <div>
      E-Book {p.title} {p.active ? "vorn" : ""}
      <button type="button" onClick={p.onPastEnd}>
        E-Book zu Ende
      </button>
    </div>
  ),
}));
vi.mock("../hefte/HefteView", () => ({
  HefteView: (p: { incoming?: { name: string }[] | null; onIncomingTaken?(): void; onOpenPage(id: string): void }) => (
    <div>
      Hefte-Übersicht {p.incoming?.map((f) => f.name).join(",")}
      <button type="button" onClick={() => p.onOpenPage("Hefte/01 2025/01 ct.25.01.pdf")}>
        Heft öffnen
      </button>
    </div>
  ),
}));
vi.mock("../akte/AkteView", () => ({
  AkteView: (p: { selectFirst?: string | null }) => <div>Akte-Übersicht {p.selectFirst ?? ""}</div>,
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: mocks.openUrl }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: (h: (e: { preventDefault(): void }) => Promise<void>) => {
      mocks.closeHandler = h;
      return Promise.resolve(() => {});
    },
    destroy: mocks.destroy,
  }),
}));
vi.mock("../state/AppState", () => ({
  useApp: () => ({
    view: mocks.view,
    openBook: mocks.openBook,
    openShelf: mocks.openShelf,
    setLeaveGuard: () => {},
    shelfPath: "C:/R",
  }),
  useShelfChanged: () => {},
}));
vi.mock("./Sidebar", () => ({
  Sidebar: (props: { onBack(): void; onHide?(): void }) => {
    mocks.sidebar = props;
    return <div>Kapitelleiste</div>;
  },
}));
vi.mock("./PaperEditor", () => ({
  PaperEditor: (props: {
    ref?: Ref<{ flush(): Promise<void>; editor: null }>;
    onFollowLink?(href: string): void;
    panel?(editor: null): ReactNode;
  }) => {
    const { ref } = props;
    mocks.editorProps = props;
    useImperativeHandle(ref, () => ({ flush: mocks.flush, editor: null }));
    // The real editor draws the side panel beside the page.
    return (
      <>
        <div>Editor</div>
        {props.panel?.(null)}
      </>
    );
  },
}));

const api = vi.mocked(shelfApi);

const book: Book = {
  summary: { id: "B", title: "B", color: "#c0392b", cover: null, chapterCount: 1, pageCount: 1, regal: null },
  chapters: [
    {
      id: "B/01 K",
      title: "K",
      pages: [{ id: "B/01 K/01 Seite.md", title: "Seite", kind: "markdown" }],
    },
  ],
};

async function renderAndClose() {
  render(<BookView />);
  await screen.findByText("Editor");
  const preventDefault = vi.fn();
  await act(async () => {
    await mocks.closeHandler!({ preventDefault });
  });
  expect(preventDefault).toHaveBeenCalled();
}

describe("BookView window close", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.closeHandler = null;
    mocks.view = { kind: "book", bookId: "B", pageId: "B/01 K/01 Seite.md" };
    api.loadBook.mockResolvedValue(book);
    api.backlinks.mockResolvedValue([]);
    mocks.destroy.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it("closes after a successful flush without asking", async () => {
    mocks.flush.mockResolvedValue(undefined);
    await renderAndClose();
    expect(mocks.flush).toHaveBeenCalled();
    expect(mocks.destroy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("only saves when Folio keeps running in the notification area", async () => {
    mocks.flush.mockResolvedValue(undefined);
    api.closeToTray.mockResolvedValue(true);
    await renderAndClose();
    expect(mocks.flush).toHaveBeenCalled();
    expect(mocks.destroy).not.toHaveBeenCalled();
  });

  it("asks before closing when saving failed, and closes on confirm", async () => {
    mocks.flush.mockRejectedValue(new Error("Datei gesperrt"));
    await renderAndClose();
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(screen.getByText("Änderungen konnten nicht gespeichert werden. Trotzdem schließen?")).toBeInTheDocument();
    expect(screen.getByText("Datei gesperrt")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Trotzdem schließen"));
    expect(mocks.destroy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays open without writing or asking while a page conflict is undecided", async () => {
    mocks.flush.mockRejectedValue(new UnresolvedConflictError());
    await renderAndClose();
    expect(mocks.destroy).not.toHaveBeenCalled();
    // the editor's own conflict dialog stays the only question
    expect(screen.queryByText("Trotzdem schließen")).toBeNull();
  });

  it("does not leave to the shelf while a page conflict is undecided", async () => {
    mocks.flush.mockRejectedValue(new UnresolvedConflictError());
    render(<BookView />);
    await screen.findByText("Editor");
    await act(async () => mocks.sidebar!.onBack());
    expect(mocks.openShelf).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Bitte zuerst entscheiden");
    expect(screen.getByRole("alert")).not.toHaveTextContent("Speichern fehlgeschlagen");
  });

  it("stays open when the user cancels after a failed save", async () => {
    mocks.flush.mockRejectedValue(new Error("Datei gesperrt"));
    await renderAndClose();
    fireEvent.click(screen.getByText("Abbrechen"));
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("BookView switching books", () => {
  const other: Book = {
    summary: { ...book.summary, id: "C", title: "C" },
    chapters: [{ id: "C/01 K", title: "K", pages: [{ id: "C/01 K/01 Neu.md", title: "Neu", kind: "markdown" }] }],
  };

  beforeEach(() => {
    vi.resetAllMocks();
    api.backlinks.mockResolvedValue([]);
    mocks.view = { kind: "book", bookId: "B", pageId: "B/01 K/01 Seite.md" };
  });
  afterEach(cleanup);

  it("ignores a late load of the previous book", async () => {
    let finishB!: (b: Book) => void;
    api.loadBook.mockImplementation((id: string) => (id === "B" ? new Promise<Book>((r) => (finishB = r)) : Promise.resolve(other)));
    const view = render(<BookView />);
    mocks.view = { kind: "book", bookId: "C", pageId: "C/01 K/01 Neu.md" };
    view.rerender(<BookView />);
    expect(await screen.findByText("Editor")).toBeInTheDocument();
    await act(async () => finishB(book));
    expect(screen.getByText("Editor")).toBeInTheDocument();
  });

  it("clears the error of the previous book", async () => {
    api.loadBook.mockImplementation((id: string) => (id === "B" ? Promise.reject(new Error("B kaputt")) : Promise.resolve(other)));
    const view = render(<BookView />);
    expect(await screen.findByRole("alert")).toHaveTextContent("B kaputt");
    mocks.view = { kind: "book", bookId: "C", pageId: "C/01 K/01 Neu.md" };
    view.rerender(<BookView />);
    expect(await screen.findByText("Editor")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("BookView locked book", () => {
  const locked: Book = { ...book, summary: { ...book.summary, locked: true } };
  const other: Book = {
    summary: { ...book.summary, id: "C", title: "C", locked: true },
    chapters: [{ id: "C/01 K", title: "K", pages: [{ id: "C/01 K/01 Neu.md", title: "Neu", kind: "markdown" }] }],
  };
  beforeEach(() => {
    vi.resetAllMocks();
    api.backlinks.mockResolvedValue([]);
    api.loadBook.mockImplementation((id: string) => Promise.resolve(id === "B" ? locked : other));
    mocks.view = { kind: "book", bookId: "B", pageId: "B/01 K/01 Seite.md" };
  });
  afterEach(cleanup);

  it("asks before a change, unlocks for now, and locks again in another book", async () => {
    const view = render(<BookView />);
    await screen.findByText("Editor");
    expect(mocks.sidebar!.lockState).toBe("locked");
    // Cancelled: nothing changes.
    let answer!: Promise<boolean>;
    act(() => void (answer = mocks.sidebar!.mayChange!()));
    fireEvent.click(await screen.findByRole("button", { name: "Abbrechen" }));
    expect(await answer).toBe(false);
    // Unlocked for now: no more questions in this book.
    act(() => void (answer = mocks.sidebar!.mayChange!()));
    fireEvent.click(await screen.findByRole("button", { name: "Für diesmal entsperren" }));
    expect(await answer).toBe(true);
    expect(mocks.sidebar!.lockState).toBe("open");
    expect(await mocks.sidebar!.mayChange!()).toBe(true);
    // Another book: locked again.
    mocks.view = { kind: "book", bookId: "C", pageId: "C/01 K/01 Neu.md" };
    view.rerender(<BookView />);
    await waitFor(() => expect(mocks.sidebar!.lockState).toBe("locked"));
  });
});

describe("BookView references", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.view = { kind: "book", bookId: "B", pageId: "B/01 K/01 Seite.md" };
    api.loadBook.mockResolvedValue(book);
    api.backlinks.mockResolvedValue([]);
    mocks.flush.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  async function follow(href: string) {
    render(<BookView />);
    await screen.findByText("Editor");
    await act(async () => mocks.editorProps!.onFollowLink!(href));
  }

  it("saves, then opens the page a reference leads to", async () => {
    api.resolveLink.mockResolvedValue({ kind: "book", bookId: "Z", pageId: "Z/01 K/01 S.md" });
    await follow("../../Z/");
    expect(api.resolveLink).toHaveBeenCalledWith("B/01 K/01 Seite.md", "../../Z/");
    expect(mocks.flush).toHaveBeenCalled();
    expect(mocks.openBook).toHaveBeenCalledWith("Z", "Z/01 K/01 S.md", { newTab: true });
  });

  it("says so when the target is gone", async () => {
    api.resolveLink.mockResolvedValue(null);
    await follow("../../Weg/");
    expect(mocks.openBook).not.toHaveBeenCalledWith("Weg", expect.anything());
    expect(screen.getByRole("alert")).toHaveTextContent("Verweis-Ziel gibt es nicht mehr.");
  });

  it("opens files of the book with their default program", async () => {
    api.openAttachment.mockResolvedValue(undefined);
    await follow("../dateien/handbuch.zip");
    expect(api.openAttachment).toHaveBeenCalledWith("B", "../dateien/handbuch.zip");
    expect(api.resolveLink).not.toHaveBeenCalled();
  });

  it("shows a log or a capture in its preview first (no program needed for a look)", async () => {
    api.attachmentInfo.mockResolvedValue({ path: "C:/R/B/dateien/postfix.log", size: 10 });
    await follow("../dateien/postfix.log");
    expect(await screen.findByRole("dialog", { name: "postfix.log" })).toBeInTheDocument();
    expect(api.openAttachment).not.toHaveBeenCalled();
  });

  it("opens web links in the browser", async () => {
    mocks.openUrl.mockResolvedValue(undefined);
    await follow("https://example.com/a");
    expect(mocks.openUrl).toHaveBeenCalledWith("https://example.com/a");
    expect(api.resolveLink).not.toHaveBeenCalled();
  });

  it("opens the book for reading and keeps edit mode until another book opens", async () => {
    const view = render(<BookView />);
    await screen.findByText("Editor");
    expect(mocks.editorProps!.editing).toBe(false);
    act(() => mocks.editorProps!.onEditingChange!(true));
    expect(mocks.editorProps!.editing).toBe(true);
    try {
      mocks.view = { kind: "book", bookId: "Z", pageId: null };
      view.rerender(<BookView />);
    } finally {
      mocks.view = { kind: "book", bookId: "B", pageId: "B/01 K/01 Seite.md" };
    }
    view.rerender(<BookView />);
    await screen.findByText("Editor");
    expect(mocks.editorProps!.editing).toBe(false);
  });

  it("lists the pages that refer to the open one", async () => {
    api.backlinks.mockResolvedValue([{ pageId: "Q/01 K/01 S.md", bookId: "Q", label: "Q › K › S" }]);
    render(<BookView />);
    fireEvent.click(await screen.findByText("Q › K › S"));
    await act(async () => {});
    expect(mocks.openBook).toHaveBeenCalledWith("Q", "Q/01 K/01 S.md", { newTab: true });
  });
});

describe("BookView status and side panel", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.view = { kind: "book", bookId: "B", pageId: "B/01 K/01 Seite.md" };
    api.loadBook.mockResolvedValue(book);
    api.backlinks.mockResolvedValue([]);
    api.listVersions.mockResolvedValue([{ id: "1", time: new Date(2026, 0, 2, 9, 30).getTime() }]);
    mocks.flush.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it("switches to editing and back; Fertig saves first", async () => {
    render(<BookView />);
    await screen.findByText("Editor");
    expect(screen.getByRole("status")).toHaveTextContent("Lokal gespeichert");
    fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
    expect(mocks.editorProps!.editing).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Fertig/ }));
    await act(async () => {});
    expect(mocks.flush).toHaveBeenCalled();
    expect(mocks.editorProps!.editing).toBe(false);
  });

  it("stays in edit mode when saving fails on Fertig", async () => {
    mocks.flush.mockRejectedValue(new Error("Platte voll"));
    render(<BookView />);
    await screen.findByText("Editor");
    fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
    fireEvent.click(screen.getByRole("button", { name: /Fertig/ }));
    await act(async () => {});
    expect(mocks.editorProps!.editing).toBe(true);
    expect(screen.getByRole("alert")).toHaveTextContent("Platte voll");
  });

  it("shows earlier versions in the side panel from the history button", async () => {
    render(<BookView />);
    await screen.findByText("Editor");
    expect(screen.getByRole("tab", { name: "Gliederung" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Verlauf" }));
    expect(screen.getByRole("tab", { name: "Versionen" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("02.01.2026, 09:30")).toBeInTheDocument();
  });

  it("hides the side panel from the more menu", async () => {
    render(<BookView />);
    await screen.findByText("Editor");
    fireEvent.click(screen.getByRole("button", { name: "Weitere Aktionen" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Seitenleiste ausblenden/ }));
    expect(screen.queryByRole("tab", { name: "Gliederung" })).toBeNull();
  });

  it("reads calmly: the view is marked as reading until Bearbeiten", async () => {
    const { container } = render(<BookView />);
    await screen.findByText("Editor");
    expect(container.firstElementChild).toHaveClass("reading");
    fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
    expect(container.firstElementChild).not.toHaveClass("reading");
  });

  it("hides the chapter tree and brings it back from the path bar", async () => {
    localStorage.clear();
    render(<BookView />);
    await screen.findByText("Editor");
    expect(screen.getByText("Kapitelleiste")).toBeInTheDocument();
    act(() => mocks.sidebar!.onHide!());
    expect(screen.queryByText("Kapitelleiste")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Kapitelleiste einblenden" }));
    expect(screen.getByText("Kapitelleiste")).toBeInTheDocument();
    localStorage.clear();
  });

  it("keeps bookmarks in the book and takes over old ones once", async () => {
    localStorage.setItem('folio.bookmarks.["C:/R","B"]', JSON.stringify(["B/01 K/01 Seite.md"]));
    api.setBookmark.mockResolvedValue(["B/01 K/01 Seite.md"]);
    render(<BookView />);
    await screen.findByText("Editor");
    await waitFor(() => expect(api.setBookmark).toHaveBeenCalledWith("B/01 K/01 Seite.md", true));
    await waitFor(() => expect(localStorage.getItem('folio.bookmarks.["C:/R","B"]')).toBeNull());
    api.setBookmark.mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "Weitere Aktionen" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Lesezeichen entfernen/ }));
    await waitFor(() => expect(api.setBookmark).toHaveBeenLastCalledWith("B/01 K/01 Seite.md", false));
  });

  it("shows when the page's file last changed", async () => {
    const modified = new Date(2026, 0, 3, 8, 15).getTime();
    api.loadBook.mockResolvedValue({
      ...book,
      chapters: book.chapters.map((c) => ({ ...c, pages: c.pages.map((p) => ({ ...p, modified })) })),
    });
    render(<BookView />);
    await screen.findByText("Editor");
    expect(screen.getByRole("status")).toHaveTextContent("Lokal gespeichert03.01.2026, 08:15");
  });
});

describe("BookView with an old Akten folder", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.view = { kind: "book", bookId: "2025", pageId: null };
  });
  afterEach(cleanup);

  it("offers to adopt a year folder of person folders, as the shelf scan sees it", async () => {
    // scan counts every subfolder as a chapter and every PDF as a page
    api.loadBook.mockResolvedValue({
      summary: { id: "2025", title: "2025", color: "#c0392b", cover: null, chapterCount: 1, pageCount: 1, regal: null },
      chapters: [{ id: "2025/Muster,Max,1", title: "Muster,Max,1", pages: [{ id: "2025/Muster,Max,1/a.pdf", title: "a", kind: "pdf" }] }],
    });
    api.akteAdoptable.mockResolvedValue(1);
    api.akteAdopt.mockResolvedValue(["2025/Muster,Max,1"]);
    render(<BookView />);
    fireEvent.click(await screen.findByRole("button", { name: "Als Akten übernehmen" }));
    await waitFor(() => expect(api.akteAdopt).toHaveBeenCalledWith("2025", null));
    expect(mocks.openBook).not.toHaveBeenCalledWith("2025", "2025/Muster,Max,1/a.pdf");
  });
});

describe("BookView path", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.view = { kind: "book", bookId: "IT/B", pageId: "IT/B/01 K/01 Seite.md" };
    api.loadBook.mockResolvedValue({
      ...book,
      summary: { ...book.summary, id: "IT/B", title: "IT-Handbuch", regal: "IT" },
      chapters: [
        { id: "IT/B/00 E", title: "Einleitung", pages: [{ id: "IT/B/00 E/01 Start.md", title: "Start", kind: "markdown" }] },
        { id: "IT/B/01 K", title: "Active Directory", pages: [{ id: "IT/B/01 K/01 Seite.md", title: "Tiering", kind: "markdown" }] },
      ],
    });
    api.backlinks.mockResolvedValue([]);
    api.readPage.mockResolvedValue("");
    mocks.flush.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it("leaves out what says nothing: the standard Regal and a chapter named like its page", async () => {
    api.loadBook.mockResolvedValue({
      ...book,
      summary: { ...book.summary, id: "Allgemein/Eingang", title: "Eingang", regal: "Allgemein" },
      chapters: [
        {
          id: "Allgemein/Eingang/01 Aufgaben",
          title: "Aufgaben",
          pages: [{ id: "Allgemein/Eingang/01 Aufgaben/01 Aufgaben.md", title: "Aufgaben", kind: "markdown" }],
        },
      ],
    });
    mocks.view = { kind: "book", bookId: "Allgemein/Eingang", pageId: "Allgemein/Eingang/01 Aufgaben/01 Aufgaben.md" };
    render(<BookView />);
    await screen.findByText("Editor");
    const path = screen.getByRole("navigation", { name: "Pfad" });
    expect(Array.from(path.querySelectorAll("button, span.crumb")).map((e) => e.textContent)).toEqual([
      "Bücherregal",
      "Eingang",
      "Aufgaben",
    ]);
  });

  it("says what each step of the path is", async () => {
    render(<BookView />);
    await screen.findByText("Editor");
    expect(screen.getByText("IT", { selector: ".crumb" })).toHaveAttribute("title", "Regal „IT“");
    expect(screen.getByRole("button", { name: "IT-Handbuch" })).toHaveAttribute("title", "Buch „IT-Handbuch“: zum Anfang");
    expect(screen.getByText("Active Directory", { selector: ".crumb" })).toHaveAttribute("title", "Kapitel „Active Directory“");
  });

  it("shows shelf, Regal, book, chapter and page, and leads back", async () => {
    render(<BookView />);
    await screen.findByText("Editor");
    const path = screen.getByRole("navigation", { name: "Pfad" });
    expect(Array.from(path.querySelectorAll("button, span.crumb")).map((e) => e.textContent)).toEqual([
      "Bücherregal",
      "IT",
      "IT-Handbuch",
      "Active Directory",
      "Tiering",
    ]);
    expect(path.querySelector("[aria-current='page']")!.textContent).toBe("Tiering");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Bücherregal" }));
    });
    expect(mocks.openShelf).toHaveBeenCalledWith("shelf");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "IT-Handbuch" }));
    });
    expect(mocks.openBook).toHaveBeenCalledWith("IT/B", "IT/B/00 E/01 Start.md");
  });
});

describe("BookView Akte drop", () => {
  const akte: Book = {
    summary: { id: "2025/Max", title: "Max", color: "#7a5c3e", cover: null, chapterCount: 1, pageCount: 1, regal: "2025", kind: "akte" },
    chapters: [
      { id: "2025/Max/01 Akte", title: "Akte", pages: [{ id: "2025/Max/01 Akte/01 Notiz.md", title: "Notiz", kind: "markdown" }] },
    ],
  };
  const pdf = (name: string) => {
    const f = new File(["%PDF-1.4"], name, { type: "application/pdf" });
    Object.defineProperty(f, "arrayBuffer", { value: async () => new TextEncoder().encode("%PDF-1.4").buffer });
    return f;
  };
  const drag = (el: Element, type: "dragOver" | "drop", files: File[]) =>
    fireEvent[type](el, { dataTransfer: { types: ["Files"], files } });

  beforeEach(() => {
    vi.resetAllMocks();
    api.loadBook.mockResolvedValue(akte);
    api.backlinks.mockResolvedValue([]);
    api.readPage.mockResolvedValue("");
    mocks.flush.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it("takes PDFs dropped anywhere on an open document into the Akte, and shows them to file", async () => {
    mocks.view = { kind: "book", bookId: "2025/Max", pageId: "2025/Max/01 Akte/01 Notiz.md" };
    api.akteImport.mockResolvedValueOnce("scan.pdf").mockResolvedValueOnce("gehalt.pdf");
    const { container } = render(<BookView />);
    await screen.findByText("Kapitelleiste");
    const body = container.querySelector(".book-body")!;
    drag(body, "dragOver", [pdf("scan.pdf")]);
    expect(screen.getByText(/hier ablegen/)).toBeInTheDocument();
    await act(async () => {
      drag(body, "drop", [pdf("scan.pdf"), pdf("gehalt.pdf")]);
    });
    expect(api.akteImport).toHaveBeenCalledTimes(2);
    expect(api.akteImport.mock.calls[0][0]).toBe("2025/Max");
    expect(api.akteImport.mock.calls[0][1]).toBe("scan.pdf");
    expect(mocks.openBook).toHaveBeenCalledWith("2025/Max", null);
    expect(screen.queryByText(/hier ablegen/)).toBeNull();
  });

  it("does the same on the overview, and says what failed", async () => {
    mocks.view = { kind: "book", bookId: "2025/Max", pageId: null };
    api.akteImport.mockRejectedValueOnce(new Error("Datei gesperrt"));
    const { container } = render(<BookView />);
    await screen.findByText(/Akte-Übersicht/);
    await act(async () => {
      drag(container.querySelector(".book-body")!, "drop", [pdf("kaputt.pdf")]);
    });
    expect(screen.getByText(/„kaputt.pdf“ nicht übernommen: Datei gesperrt/)).toBeInTheDocument();
  });
});

describe("BookView Hefte", () => {
  const hefte: Book = {
    summary: { id: "Hefte", title: "Hefte", color: "#7a2e3a", cover: null, chapterCount: 1, pageCount: 1, regal: null, kind: "hefte" },
    chapters: [{ id: "Hefte/01 2025", title: "2025", pages: [{ id: "Hefte/01 2025/01 ct.25.01.pdf", title: "ct.25.01", kind: "pdf" }] }],
  };
  beforeEach(() => {
    vi.resetAllMocks();
    api.loadBook.mockResolvedValue(hefte);
    api.backlinks.mockResolvedValue([]);
    api.readPage.mockResolvedValue("");
    mocks.flush.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it("opens with the covers, not with the first issue", async () => {
    mocks.view = { kind: "book", bookId: "Hefte", pageId: null };
    render(<BookView />);
    expect(await screen.findByText(/Hefte-Übersicht/)).toBeInTheDocument();
    await act(async () => {});
    expect(mocks.openBook).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Heft öffnen" }));
    expect(mocks.openBook).toHaveBeenCalledWith("Hefte", "Hefte/01 2025/01 ct.25.01.pdf");
  });

  it("takes issues dropped on an open issue to the overview", async () => {
    mocks.view = { kind: "book", bookId: "Hefte", pageId: "Hefte/01 2025/01 ct.25.01.pdf" };
    const { container, rerender } = render(<BookView />);
    await screen.findByText("Kapitelleiste");
    const f = new File(["%PDF"], "ct.25.02.pdf", { type: "application/pdf" });
    await act(async () => {
      fireEvent.drop(container.querySelector(".book-body")!, { dataTransfer: { types: ["Files"], files: [f] } });
    });
    expect(mocks.openBook).toHaveBeenCalledWith("Hefte", null);
    mocks.view = { kind: "book", bookId: "Hefte", pageId: null };
    rerender(<BookView />);
    expect(await screen.findByText(/Hefte-Übersicht ct.25.02.pdf/)).toBeInTheDocument();
  });

  it("leaves Page Down to the e-book reader", async () => {
    api.loadBook.mockResolvedValue({
      ...hefte,
      chapters: [
        {
          id: "Hefte/01 2025",
          title: "2025",
          pages: [
            { id: "Hefte/01 2025/01 Make 2025-01.epub", title: "Make 2025-01", kind: "epub" },
            { id: "Hefte/01 2025/02 ct.25.02.pdf", title: "ct.25.02", kind: "pdf" },
          ],
        },
      ],
    });
    mocks.view = { kind: "book", bookId: "Hefte", pageId: "Hefte/01 2025/01 Make 2025-01.epub" };
    render(<BookView />);
    await screen.findByText(/E-Book Make 2025-01/);
    await act(async () => void fireEvent.keyDown(window, { key: "PageDown" }));
    await act(async () => void fireEvent.keyDown(window, { key: " " }));
    expect(mocks.openBook).not.toHaveBeenCalledWith("Hefte", "Hefte/01 2025/02 ct.25.02.pdf");
  });

  it("reads an EPUB issue in the e-book reader and turns on to the next issue at its end", async () => {
    api.loadBook.mockResolvedValue({
      ...hefte,
      chapters: [
        {
          id: "Hefte/01 2025",
          title: "2025",
          pages: [
            { id: "Hefte/01 2025/01 Make 2025-01.epub", title: "Make 2025-01", kind: "epub" },
            { id: "Hefte/01 2025/02 ct.25.02.pdf", title: "ct.25.02", kind: "pdf" },
          ],
        },
      ],
    });
    mocks.view = { kind: "book", bookId: "Hefte", pageId: "Hefte/01 2025/01 Make 2025-01.epub" };
    render(<BookView />);
    expect(await screen.findByText(/E-Book Make 2025-01 vorn/)).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "E-Book zu Ende" })));
    await waitFor(() => expect(mocks.openBook).toHaveBeenCalledWith("Hefte", "Hefte/01 2025/02 ct.25.02.pdf"));
  });
});
