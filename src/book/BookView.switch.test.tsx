import { describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { BookView } from "./BookView";
import type { Book } from "../api/types";

const state = vi.hoisted(() => ({
  view: { kind: "book", bookId: "A", pageId: null as string | null },
  rerender: null as null | (() => void),
}));
const mk = (id: string): Book => ({
  summary: { id, title: id, color: "#c0392b", cover: null, chapterCount: 1, pageCount: 1, regal: null },
  chapters: [{ id: `${id}/01 K`, title: "K", pages: [{ id: `${id}/01 K/01 S.md`, title: "S", kind: "markdown" }] }],
});
vi.mock("../api/shelf", () => ({
  loadBook: (id: string) => Promise.resolve(mk(id)),
  readPage: () => Promise.resolve("Text\n"),
  writePage: () => Promise.resolve(),
  backlinks: () => Promise.resolve([]),
  resolveLink: vi.fn(),
  fileUrl: (p: string) => p,
  bookAbsPath: (r: string, id: string) => `${r}/${id}`,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onCloseRequested: () => Promise.resolve(() => {}), destroy: vi.fn() }),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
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

describe("switching books while the book view stays open", () => {
  it("keeps exactly one editor", async () => {
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await act(async () => {});
    await act(async () => {});
    expect(document.querySelectorAll(".paper-editor").length).toBe(1);
    await act(async () => {
      state.view = { kind: "book", bookId: "B", pageId: "B/01 K/01 S.md" };
      ui.rerender(<BookView />);
    });
    await act(async () => {});
    await act(async () => {});
    expect(document.querySelectorAll(".paper-editor").length).toBe(1);
  });
});
