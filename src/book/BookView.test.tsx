import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useImperativeHandle, type Ref } from "react";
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
  sidebar: null as null | { onBack(): void },
}));

vi.mock("../api/shelf", () => ({ loadBook: vi.fn() }));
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
    openBook: vi.fn(),
    openShelf: mocks.openShelf,
  }),
  useShelfChanged: () => {},
}));
vi.mock("./Sidebar", () => ({
  Sidebar: (props: { onBack(): void }) => {
    mocks.sidebar = props;
    return null;
  },
}));
vi.mock("./PaperEditor", () => ({
  PaperEditor: ({ ref }: { ref?: Ref<{ flush(): Promise<void>; editor: null }> }) => {
    useImperativeHandle(ref, () => ({ flush: mocks.flush, editor: null }));
    return <div>Editor</div>;
  },
}));

const api = vi.mocked(shelfApi);

const book: Book = {
  summary: { id: "B", title: "B", color: "#c0392b", cover: null, chapterCount: 1, pageCount: 1 },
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

  it("asks before closing when saving failed, and closes on confirm", async () => {
    mocks.flush.mockRejectedValue(new Error("Datei gesperrt"));
    await renderAndClose();
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(
      screen.getByText("Änderungen konnten nicht gespeichert werden. Trotzdem schließen?"),
    ).toBeInTheDocument();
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
    chapters: [
      { id: "C/01 K", title: "K", pages: [{ id: "C/01 K/01 Neu.md", title: "Neu", kind: "markdown" }] },
    ],
  };

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.view = { kind: "book", bookId: "B", pageId: "B/01 K/01 Seite.md" };
  });
  afterEach(cleanup);

  it("ignores a late load of the previous book", async () => {
    let finishB!: (b: Book) => void;
    api.loadBook.mockImplementation((id: string) =>
      id === "B" ? new Promise<Book>((r) => (finishB = r)) : Promise.resolve(other),
    );
    const view = render(<BookView />);
    mocks.view = { kind: "book", bookId: "C", pageId: "C/01 K/01 Neu.md" };
    view.rerender(<BookView />);
    expect(await screen.findByText("Editor")).toBeInTheDocument();
    await act(async () => finishB(book));
    expect(screen.getByText("Editor")).toBeInTheDocument();
  });

  it("clears the error of the previous book", async () => {
    api.loadBook.mockImplementation((id: string) =>
      id === "B" ? Promise.reject(new Error("B kaputt")) : Promise.resolve(other),
    );
    const view = render(<BookView />);
    expect(await screen.findByRole("alert")).toHaveTextContent("B kaputt");
    mocks.view = { kind: "book", bookId: "C", pageId: "C/01 K/01 Neu.md" };
    view.rerender(<BookView />);
    expect(await screen.findByText("Editor")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
