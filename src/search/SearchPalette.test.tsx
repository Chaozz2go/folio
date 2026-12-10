import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SearchPalette } from "./SearchPalette";
import * as shelfApi from "../api/shelf";
import type { SearchHit } from "../api/types";

const openBook = vi.fn();
vi.mock("../api/shelf", () => ({ search: vi.fn(), scanShelf: vi.fn(), listTags: vi.fn() }));
vi.mock("../state/AppState", () => ({ useApp: () => ({ openBook }) }));
const jump = vi.hoisted(() => vi.fn());
vi.mock("./jump", () => ({ requestJump: jump }));

const api = vi.mocked(shelfApi);

const hit = (n: number, snippet = `Treffer ${n}`): SearchHit => ({
  pageId: `B${n}/01 K/01 S.md`,
  bookId: `B${n}`,
  bookTitle: `Buch ${n}`,
  chapterTitle: "Kapitel",
  pageTitle: "Seite",
  snippet,
  ranges: [[0, 3]],
  exact: true,
  words: ["treffer"],
});

async function openPalette() {
  render(<SearchPalette />);
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  return screen.getByRole("textbox", { name: "Suchbegriff" });
}

async function type(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(150);
  });
}

describe("SearchPalette", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
  });

  it("lists similar hits under their own heading and jumps to the marked words", async () => {
    api.search.mockResolvedValue([
      hit(1),
      { ...hit(2, "eine Körperverletzung ist"), exact: false, ranges: [[5, 21]], words: ["körperverletzung"] },
    ]);
    const input = await openPalette();
    await type(input, "Körperverletzng");
    const heading = screen.getByText("Ähnliche Treffer");
    const options = screen.getAllByRole("option");
    expect(heading.compareDocumentPosition(options[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(options[0].compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(options[1]);
    expect(jump).toHaveBeenCalledWith("B2/01 K/01 S.md", "körperverletzung");
    expect(openBook).toHaveBeenCalledWith("B2", "B2/01 K/01 S.md");
  });

  it("finds Akten by name without full-text search and opens the Akte directly", async () => {
    api.scanShelf.mockResolvedValue([
      { id: "Akten/Müller", title: "Müller, Anna", kind: "akte", regal: "Akten", color: "", cover: null, chapterCount: 0, pageCount: 0 },
      { id: "Buch", title: "Müller Handbuch", regal: null, color: "", cover: null, chapterCount: 0, pageCount: 0 },
    ]);
    const input = await openPalette();
    fireEvent.click(screen.getByRole("button", { name: "Aktenname" }));
    await type(input, "Mueller");
    expect(api.search).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.click(screen.getByRole("option"));
    expect(openBook).toHaveBeenCalledWith("Akten/Müller", null);
    expect(jump).not.toHaveBeenCalled();
  });

  it("opens again with the kind of search chosen last, the field empty", async () => {
    const input = await openPalette();
    fireEvent.click(screen.getByRole("button", { name: "Aktenname" }));
    fireEvent.change(input, { target: { value: "Mueller" } });
    fireEvent.keyDown(input, { key: "Escape" });
    act(() => void window.dispatchEvent(new CustomEvent("buchapp:open-search")));
    const again = screen.getByRole("textbox", { name: "Suchbegriff" });
    expect(again).toHaveValue("");
    expect(again).toHaveFocus();
    expect(screen.getByRole("button", { name: "Aktenname" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Inhalt" }));
  });

  it("shows no heading when every hit is exact", async () => {
    api.search.mockResolvedValue([hit(1)]);
    const input = await openPalette();
    await type(input, "Tre");
    expect(screen.queryByText("Ähnliche Treffer")).toBeNull();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("opens on Ctrl+K and on the window event, closes on Escape and backdrop", async () => {
    render(<SearchPalette />);
    expect(screen.queryByRole("dialog")).toBeNull();
    const ev = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true });
    act(() => void window.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(true);
    const input = screen.getByRole("textbox", { name: "Suchbegriff" });
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    act(() => void window.dispatchEvent(new CustomEvent("buchapp:open-search")));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("debounces, and Enter on the second hit opens it", async () => {
    api.search.mockResolvedValue([hit(1), hit(2)]);
    const input = await openPalette();
    fireEvent.change(input, { target: { value: "tre" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(api.search).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    expect(api.search).toHaveBeenCalledWith("tre", 50);
    expect(screen.getByText("Buch 1 › Kapitel › Seite")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(openBook).toHaveBeenCalledWith("B2", "B2/01 K/01 S.md");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("preselects the first hit, wraps with arrows, hover selects, click opens", async () => {
    api.search.mockResolvedValue([hit(1), hit(2)]);
    const input = await openPalette();
    await type(input, "x");
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.mouseEnter(options[0]);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.click(options[1]);
    expect(openBook).toHaveBeenCalledWith("B2", "B2/01 K/01 S.md");
  });

  it("highlights umlaut snippets", async () => {
    api.search.mockResolvedValue([{ ...hit(1, "Über Äpfel"), ranges: [[5, 10]] }]);
    const input = await openPalette();
    await type(input, "äpfel");
    expect(screen.getByText("Äpfel", { selector: "mark" })).toBeInTheDocument();
  });

  it("shows the empty state only for a non-empty query", async () => {
    api.search.mockResolvedValue([]);
    const input = await openPalette();
    await type(input, "   ");
    expect(api.search).not.toHaveBeenCalled();
    expect(screen.queryByText(/Keine Treffer/)).toBeNull();
    await type(input, "nix");
    expect(screen.getByText("Keine Treffer für „nix“")).toBeInTheDocument();
  });

  it("ignores stale responses", async () => {
    let resolveSlow!: (h: SearchHit[]) => void;
    api.search.mockReturnValueOnce(new Promise((r) => (resolveSlow = r))).mockResolvedValueOnce([hit(2, "Neu")]);
    const input = await openPalette();
    await type(input, "a");
    await type(input, "ab");
    expect(screen.getByText("Buch 2 › Kapitel › Seite")).toBeInTheDocument();
    await act(async () => resolveSlow([hit(1, "Alt")]));
    expect(screen.queryByText("Buch 1 › Kapitel › Seite")).toBeNull();
    expect(screen.getByText("Buch 2 › Kapitel › Seite")).toBeInTheDocument();
  });

  it("shows search errors in the palette", async () => {
    api.search.mockRejectedValue(new Error("kaputt"));
    const input = await openPalette();
    await type(input, "a");
    expect(screen.getByRole("alert")).toHaveTextContent("Suche fehlgeschlagen: kaputt");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  describe("while a page conflict waits for the user", () => {
    let marker: HTMLElement;
    beforeEach(() => {
      marker = document.createElement("div");
      marker.setAttribute("data-page-conflict", "");
      document.body.appendChild(marker);
    });
    afterEach(() => marker.remove());

    it("does not open", () => {
      render(<SearchPalette />);
      fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      act(() => void window.dispatchEvent(new CustomEvent("buchapp:open-search")));
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("does not navigate from an already open palette", async () => {
      marker.remove();
      api.search.mockResolvedValue([hit(1)]);
      const input = await openPalette();
      await type(input, "a");
      document.body.appendChild(marker); // conflict appears while the palette is open
      fireEvent.keyDown(input, { key: "Enter" });
      expect(openBook).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("Bitte zuerst entscheiden, welche Fassung der Seite gelten soll.");
    });
  });
});

describe("Schlagwörter in the search", () => {
  afterEach(cleanup);

  it("offers the tags, searches the one picked, and opens for a clicked tag", async () => {
    api.listTags.mockResolvedValue([
      { tag: "netz", pages: 4 },
      { tag: "vpn", pages: 2 },
      { tag: "drucker", pages: 1 },
    ]);
    api.search.mockResolvedValue([hit(1)]);
    render(<SearchPalette />);
    act(() => void window.dispatchEvent(new CustomEvent("buchapp:open-search")));
    const tags = await screen.findByRole("group", { name: "Schlagwörter" });
    expect(
      within(tags)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["#netz 4", "#vpn 2", "#drucker 1"]);
    const input = screen.getByRole("textbox", { name: "Suchbegriff" });
    fireEvent.change(input, { target: { value: "#v" } });
    fireEvent.click(within(screen.getByRole("group", { name: "Schlagwörter" })).getByRole("button", { name: /#vpn/ }));
    expect(input).toHaveValue("#vpn");
    await waitFor(() => expect(api.search).toHaveBeenCalledWith("#vpn", 50));
    // A tag clicked on a page opens the search with it.
    act(() => void window.dispatchEvent(new CustomEvent("buchapp:open-search", { detail: { query: "#drucker" } })));
    expect(screen.getByRole("textbox", { name: "Suchbegriff" })).toHaveValue("#drucker");
  });
});
