import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useImperativeHandle, type Ref } from "react";
import { BookView } from "./BookView";
import * as shelfApi from "../api/shelf";
import type { Book } from "../api/types";

const mocks = vi.hoisted(() => ({
  flush: vi.fn(),
  destroy: vi.fn(),
  closeHandler: null as null | ((e: { preventDefault(): void }) => Promise<void>),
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
    view: { kind: "book", bookId: "B", pageId: "B/01 K/01 Seite.md" },
    openBook: vi.fn(),
    openShelf: vi.fn(),
  }),
  useShelfChanged: () => {},
}));
vi.mock("./Sidebar", () => ({ Sidebar: () => null }));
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

  it("stays open when the user cancels after a failed save", async () => {
    mocks.flush.mockRejectedValue(new Error("Datei gesperrt"));
    await renderAndClose();
    fireEvent.click(screen.getByText("Abbrechen"));
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
