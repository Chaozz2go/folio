import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ShelfView } from "./ShelfView";
import * as shelfApi from "../api/shelf";
import type { BookSummary } from "../api/types";
import { runBackgroundExtraction } from "../pdf/backgroundExtract";

vi.mock("../api/shelf", () => ({
  scanShelf: vi.fn(),
  createBook: vi.fn(),
  updateBook: vi.fn(),
  setCover: vi.fn(),
  removeCover: vi.fn(),
  deleteEntry: vi.fn(),
  fileUrl: (p: string) => `asset://${p}`,
  bookAbsPath: (r: string, id: string) => `${r}/${id}`,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("../pdf/backgroundExtract", () => ({ runBackgroundExtraction: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn() }));
vi.mock("../state/AppState", () => ({
  useApp: () => ({
    shelfPath: "C:/Regal",
    openBook: mockOpenBook,
    setShelfPath: vi.fn(),
  }),
  useShelfChanged: () => {},
}));

const mockOpenBook = vi.fn();
const api = vi.mocked(shelfApi);

const mk = (title: string, extra: Partial<BookSummary> = {}): BookSummary => ({
  id: title,
  title,
  color: "#c0392b",
  cover: null,
  chapterCount: 0,
  pageCount: 0,
  ...extra,
});

describe("ShelfView", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.scanShelf.mockResolvedValue([mk("Rust")]);
  });
  afterEach(cleanup);

  it("creates a book through the + tile", async () => {
    api.createBook.mockResolvedValue(mk("Kochen", { color: "#2980b9" }));
    render(<ShelfView />);
    expect(await screen.findByText("Rust")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Neues Buch"));
    const input = screen.getByPlaceholderText("Titel");
    fireEvent.change(input, { target: { value: "Kochen" } });
    fireEvent.click(screen.getByText("Anlegen"));
    expect(api.createBook).toHaveBeenCalledWith("Kochen");
    // The new book opens right away on its first (empty) page.
    await waitFor(() => expect(mockOpenBook).toHaveBeenCalledWith("Kochen"));
  });

  it("disables submit for blank titles", async () => {
    render(<ShelfView />);
    await screen.findByText("Rust");
    fireEvent.click(screen.getByLabelText("Neues Buch"));
    fireEvent.change(screen.getByPlaceholderText("Titel"), { target: { value: "   " } });
    expect(screen.getByText("Anlegen")).toBeDisabled();
  });

  it("opens a book on click", async () => {
    render(<ShelfView />);
    fireEvent.click(await screen.findByText("Rust"));
    expect(mockOpenBook).toHaveBeenCalledWith("Rust");
  });

  it("shows API errors in a dismissible banner", async () => {
    api.scanShelf.mockRejectedValue("Regal nicht lesbar");
    render(<ShelfView />);
    expect(await screen.findByText("Regal nicht lesbar")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Meldung schließen"));
    expect(screen.queryByText("Regal nicht lesbar")).toBeNull();
  });

  it("deletes via the context menu after confirmation", async () => {
    api.deleteEntry.mockResolvedValue(undefined);
    render(<ShelfView />);
    fireEvent.contextMenu(await screen.findByText("Rust"));
    fireEvent.click(screen.getByText("Löschen"));
    expect(screen.getByText("„Rust“ in den Papierkorb verschieben?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("In den Papierkorb"));
    await vi.waitFor(() => expect(api.deleteEntry).toHaveBeenCalledWith("Rust"));
    await vi.waitFor(() => expect(screen.queryByText("Rust")).toBeNull());
  });

  it("renames via the context menu", async () => {
    api.updateBook.mockResolvedValue(mk("Rust", { title: "Rust 2" }));
    render(<ShelfView />);
    fireEvent.contextMenu(await screen.findByText("Rust"));
    fireEvent.click(screen.getByText("Umbenennen"));
    expect(screen.getByText("Buch umbenennen")).toBeInTheDocument();
    const input = screen.getByPlaceholderText("Titel");
    expect(input).toHaveValue("Rust");
    fireEvent.change(input, { target: { value: "Rust 2" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await vi.waitFor(() => expect(api.updateBook).toHaveBeenCalledWith("Rust", "Rust 2", null));
    expect(await screen.findByText("Rust 2")).toBeInTheDocument();
    // renaming a book changes all its page ids, so pdf text is extracted again
    expect(runBackgroundExtraction).toHaveBeenCalled();
  });
});
