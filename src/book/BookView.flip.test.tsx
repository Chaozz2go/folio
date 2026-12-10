import { describe, expect, it, vi } from "vitest";
import "./pageCache";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { BookView } from "./BookView";
import type { Book } from "../api/types";

const state = vi.hoisted(() => ({
  view: { kind: "book", bookId: "A", pageId: "A/01 K/01 Eins.md" as string | null },
  rerender: null as null | (() => void),
  reveal: vi.fn((_id?: string) => Promise.resolve()),
  openPath: vi.fn((_id?: string) => Promise.resolve()),
  sidebar: null as null | { onReveal?(id: string): void },
  shelfChanged: new Set<(ids: string[]) => void>(),
  closer: null as null | (() => Promise<boolean>),
  paneActive: true,
  winClose: vi.fn(),
  readPage: vi.fn((id: string) => Promise.resolve(`Text von ${id}\n`)),
  fullscreen: [] as boolean[],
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
  getCurrentWindow: () => ({
    onCloseRequested: (...a: unknown[]) => {
      state.winClose(...a);
      return Promise.resolve(() => {});
    },
    destroy: vi.fn(),
    setFullscreen: (on: boolean) => {
      state.fullscreen.push(on);
      return Promise.resolve();
    },
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args: { id: string; select: boolean }) => {
    if (command === "reveal_shelf_item") return (args.select ? state.reveal : state.openPath)(args.id);
    return Promise.resolve();
  },
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(), revealItemInDir: state.reveal, openPath: state.openPath }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("./Sidebar", () => ({
  Sidebar: (p: { onReveal?(id: string): void }) => {
    state.sidebar = p;
    return null;
  },
}));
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
    paneKey: "tab-1",
    paneActive: state.paneActive,
    setCloser: (_o: string, c: (() => Promise<boolean>) | null) => {
      state.closer = c;
    },
  }),
  useShelfChanged: (f: (ids: string[]) => void) => {
    state.shelfChanged.add(f);
  },
}));

async function settle() {
  for (let i = 0; i < 4; i++) await act(async () => {});
}

describe("turning the pages of a book", () => {
  it("turns to the next page, across chapters, and back", async () => {
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();

    fireEvent.keyDown(window, { key: "PageDown" });
    await settle();
    expect(state.view.pageId).toBe("A/01 K/02 Zwei.md");

    fireEvent.keyDown(window, { key: "PageDown" });
    await settle();
    expect(state.view.pageId).toBe("A/02 L/01 Drei.md");

    fireEvent.keyDown(window, { key: "PageDown" });
    await settle();
    expect(state.view.pageId).toBe("A/02 L/01 Drei.md");

    fireEvent.keyDown(window, { key: "PageUp" });
    await settle();
    expect(state.view.pageId).toBe("A/01 K/02 Zwei.md");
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

  it("lets the app decide about closing the window: saved means yes", async () => {
    state.view = { kind: "book", bookId: "A", pageId: "A/01 K/02 Zwei.md" };
    state.winClose.mockClear();
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();
    expect(state.winClose).not.toHaveBeenCalled();
    expect(state.closer).not.toBeNull();
    expect(await state.closer!()).toBe(true);
    ui.unmount();
    expect(state.closer).toBeNull();
  });

  it("opens a comment only in the half in front", async () => {
    state.view = { kind: "book", bookId: "A", pageId: "A/01 K/02 Zwei.md" };
    state.paneActive = false;
    try {
      const ui = render(<BookView />);
      state.rerender = () => ui.rerender(<BookView />);
      await settle();
      act(() => void window.dispatchEvent(new CustomEvent("folio:comment", { detail: "c1" })));
      const comments = screen.queryByRole("tab", { name: /Kommentare/ });
      expect(comments?.getAttribute("aria-selected")).not.toBe("true");
      ui.unmount();
    } finally {
      state.paneActive = true;
    }
  });

  it("shows the open page in the Explorer", async () => {
    state.view = { kind: "book", bookId: "A", pageId: "A/01 K/02 Zwei.md" };
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();
    fireEvent.click(screen.getByLabelText("Weitere Aktionen"));
    fireEvent.click(screen.getByRole("menuitem", { name: /Im Explorer zeigen/ }));
    await settle();
    expect(state.reveal).toHaveBeenCalledWith("A/01 K/02 Zwei.md");
    ui.unmount();
  });

  it("opens the book folder itself from the book menu", async () => {
    state.view = { kind: "book", bookId: "A", pageId: "A/01 K/02 Zwei.md" };
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();
    state.sidebar?.onReveal?.("A");
    await settle();
    expect(state.openPath).toHaveBeenCalledWith("A");
    ui.unmount();
  });

  it("reads a neighbour ahead again after it changed on disk", async () => {
    state.view = { kind: "book", bookId: "A", pageId: "A/01 K/01 Eins.md" };
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();
    state.readPage.mockClear();
    // Each render registers anew; the latest listener of each component is among them.
    await act(async () => [...state.shelfChanged].forEach((f) => f(["A/01 K/02 Zwei.md"])));
    await settle();
    expect(state.readPage).toHaveBeenCalledWith("A/01 K/02 Zwei.md");
    ui.unmount();
  });

  it("lands at the end of the previous page even when the rest of the flick goes on and the page grows", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const height = { value: 1000 };
    const sh = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => height.value);
    const ch = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    try {
      state.view = { kind: "book", bookId: "A", pageId: "A/01 K/02 Zwei.md" };
      const ui = render(<BookView />);
      state.rerender = () => ui.rerender(<BookView />);
      await settle();
      vi.setSystemTime(Date.now() + 2000);
      const desk = () => document.querySelector<HTMLElement>(".paper-bg")!;
      desk().scrollTop = 0;
      for (let i = 0; i < 3; i++) fireEvent.wheel(desk(), { deltaY: -120 });
      await settle();
      expect(state.view.pageId).toBe("A/01 K/01 Eins.md");
      fireEvent.wheel(desk(), { deltaY: -60 }); // momentum of the same flick
      height.value = 2000; // the page's content arrives
      await act(async () => void (await new Promise((r) => setTimeout(r, 250))));
      expect(desk().scrollTop).toBe(2000);
      ui.unmount();
    } finally {
      sh.mockRestore();
      ch.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe("reading in full screen", () => {
  it("F11 or the menu shows only the page; arrows turn, Esc ends", async () => {
    state.view = { kind: "book", bookId: "A", pageId: "A/01 K/01 Eins.md" };
    state.fullscreen = [];
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();
    // The button is right there in the bar, not in a menu.
    fireEvent.click(screen.getByRole("button", { name: "Vollbild" }));
    await settle();
    expect(state.fullscreen).toEqual([true]);
    const bar = screen.getByRole("toolbar", { name: "Vollbild" });
    expect(bar).toHaveTextContent("Eins");
    expect(document.querySelector(".book-view")).toHaveClass("folio-focus");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await settle();
    expect(state.view.pageId).toBe("A/01 K/02 Zwei.md");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await settle();
    expect(state.view.pageId).toBe("A/01 K/01 Eins.md");
    fireEvent.keyDown(window, { key: "Escape" });
    await settle();
    expect(state.fullscreen).toEqual([true, false]);
    expect(screen.queryByRole("toolbar", { name: "Vollbild" })).toBeNull();
    fireEvent.keyDown(window, { key: "F11" });
    await settle();
    fireEvent.click(within(screen.getByRole("toolbar", { name: "Vollbild" })).getByRole("button", { name: "Vollbild beenden" }));
    await settle();
    expect(state.fullscreen).toEqual([true, false, true, false]);
    ui.unmount();
  });
});
