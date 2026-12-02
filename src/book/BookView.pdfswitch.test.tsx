import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { BookView } from "./BookView";
import type { Book } from "../api/types";

const state = vi.hoisted(() => ({
  view: { kind: "book", bookId: "A", pageId: "A/01 K/01 Antrag.pdf" as string | null },
  rerender: null as null | (() => void),
}));
const book: Book = {
  summary: { id: "A", title: "A", color: "#c0392b", cover: null, chapterCount: 1, pageCount: 3, regal: null },
  chapters: [
    {
      id: "A/01 K",
      title: "K",
      pages: [
        { id: "A/01 K/01 Antrag.pdf", title: "Antrag", kind: "pdf" },
        { id: "A/01 K/02 Bescheid.pdf", title: "Bescheid", kind: "pdf" },
        { id: "A/01 K/03 Notiz.md", title: "Notiz", kind: "markdown" },
      ],
    },
  ],
};
vi.mock("../pdf/PdfView", () => ({
  PdfView: (p: { pageId: string }) => (
    <div className="pdf-view" data-page={p.pageId}>
      <div className="paper-bg" />
    </div>
  ),
}));
vi.mock("../api/shelf", () => ({
  loadBook: () => Promise.resolve(book),
  readPage: () => Promise.resolve("Text\n"),
  writePage: () => Promise.resolve(),
  backlinks: () => Promise.resolve([]),
  listComments: () => Promise.resolve([]),
  commentCounts: () => Promise.resolve([]),
  pageHistory: () => Promise.resolve([]),
  resolveLink: vi.fn(),
  fileUrl: (p: string) => p,
  bookAbsPath: (r: string, id: string) => `${r}/${id}`,
  pageAbsPath: (r: string, id: string) => `${r}/${id}`,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onCloseRequested: () => Promise.resolve(() => {}), destroy: vi.fn() }),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(), revealItemInDir: vi.fn(), openPath: vi.fn() }));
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

describe("going from one PDF to the next", () => {
  it("shows exactly one PDF, the new one, with the side panel open", async () => {
    try {
      localStorage.clear();
    } catch {}
    const ui = render(<BookView />);
    state.rerender = () => ui.rerender(<BookView />);
    await settle();
    expect(document.querySelectorAll(".pdf-view")).toHaveLength(1);
    fireEvent.keyDown(window, { key: "PageDown" });
    await settle();
    const views = [...document.querySelectorAll<HTMLElement>(".pdf-view")];
    expect(views.map((v) => v.dataset.page)).toEqual(["A/01 K/02 Bescheid.pdf"]);
    expect(document.querySelectorAll(".folio-tabs .folio-tab")).toHaveLength(1);
  });
});
