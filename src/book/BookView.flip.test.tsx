import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { BookView } from "./BookView";
import type { Book } from "../api/types";

const state = vi.hoisted(() => ({
  view: { kind: "book", bookId: "A", pageId: "A/01 K/01 Eins.md" as string | null },
  rerender: null as null | (() => void),
  reveal: vi.fn(() => Promise.resolve()),
  readPage: vi.fn((id: string) => Promise.resolve(`Text von ${id}\n`)),
}));
const book: Book = {
  summary: { id: "A", title: "A", color: "#c0392b", cover: null, chapterCount: 2, pageCount: 3, regal: null },
  chapters: [
    {
      id: "A/01 K",
      title: "K",
      pages: [
        { id: "A/01 K/01 Eins.md", title: "Eins", kind: "markdown" },
        { id: "A/01 K/02 Zwei.md", title: "Zwei", kind: "markdown" },
      ],
    },
    { id: "A/02 L", title: "L", pages: [{ id: "A/02 L/01 Drei.md", title: "Drei", kind: "markdown" }] },
  ],
};
vi.mock("../api/shelf", () => ({
  loadBook: () => Promise.resolve(book),
  readPage: state.readPage,
  writePage: () => Promise.resolve(),
  backlinks: () => Promise.resolve([]),
  resolveLink: vi.fn(),
  fileUrl: (p: string) => p,
  bookAbsPath: (r: string, id: string) => `${r}/${id}`,
  pageAbsPath: (r: string, id: string) => `${r}/${id}`,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onCloseRequested: () => Promise.resolve(() => {}), destroy: vi.fn() }),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(), revealItemInDir: state.reveal }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("./Sidebar", () => ({ Sidebar: () => null }));
vi.mock("../state/AppState", () => ({
  useApp: () => ({
    view: state.view,
    shelfPath: "C:/R",
    setLeaveGuard: () => {},
    openBook: (bookId: string, pageId: string | null = null) => {
      state.view = { kind: "book", bookId, pageId };
      state.rerender?.();
    },
    openShelf: vi.fn(),
  }),
  useShelfChanged: () => {},
}));

async function settle() {
  for (let i = 0; i < 4; i++) await act(async () => {});
}

const tabTitles = () =>
  Array.from(document.querySelectorAll(".folio-tabs .folio-tab span")).map((s) => s.textContent);

describe("turning the pages of a book", () => {
  it("turns to the next page in the same tab, across chapters, and back", async () => {
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();
    expect(tabTitles()).toEqual(["Eins"]);

    fireEvent.keyDown(window, { key: "PageDown" });
    await settle();
    expect(state.view.pageId).toBe("A/01 K/02 Zwei.md");
    expect(tabTitles()).toEqual(["Zwei"]);

    fireEvent.keyDown(window, { key: "PageDown" });
    await settle();
    expect(state.view.pageId).toBe("A/02 L/01 Drei.md");

    fireEvent.keyDown(window, { key: "PageDown" });
    await settle();
    expect(state.view.pageId).toBe("A/02 L/01 Drei.md");

    fireEvent.keyDown(window, { key: "PageUp" });
    await settle();
    expect(state.view.pageId).toBe("A/01 K/02 Zwei.md");
    expect(tabTitles()).toEqual(["Zwei"]);
    ui.unmount();
  });

  it("reads the next page ahead", async () => {
    state.view = { kind: "book", bookId: "A", pageId: "A/01 K/01 Eins.md" };
    state.readPage.mockClear();
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();
    expect(state.readPage).toHaveBeenCalledWith("A/01 K/02 Zwei.md");
    const before = state.readPage.mock.calls.length;
    fireEvent.keyDown(window, { key: "PageDown" });
    await settle();
    // Shown from what was read ahead, not read again.
    expect(state.readPage.mock.calls.filter(([id]) => id === "A/01 K/02 Zwei.md").length).toBe(1);
    expect(state.readPage.mock.calls.length).toBeGreaterThan(before);
    ui.unmount();
  });

  it("shows the open page in the Explorer", async () => {
    state.view = { kind: "book", bookId: "A", pageId: "A/01 K/02 Zwei.md" };
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();
    fireEvent.click(screen.getByLabelText("Weitere Aktionen"));
    fireEvent.click(screen.getByRole("menuitem", { name: /Im Explorer zeigen/ }));
    await settle();
    expect(state.reveal).toHaveBeenCalledWith("C:/R/A/01 K/02 Zwei.md");
    ui.unmount();
  });
});
