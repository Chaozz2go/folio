import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ExportDialog } from "./ExportDialog";
import type { Book } from "../api/types";

const mocks = vi.hoisted(() => ({ runExport: vi.fn(), reveal: vi.fn() }));
vi.mock("./runExport", () => ({ runExport: mocks.runExport }));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: mocks.reveal }));
vi.mock("../state/AppState", () => ({ useApp: () => ({ shelfPath: "C:/Regal" }) }));

const book: Book = {
  summary: { id: "B", title: "Buch", color: "#000", cover: null, chapterCount: 1, pageCount: 1, regal: null },
  chapters: [{ id: "B/01 K", title: "Kapitel 1", pages: [{ id: "B/01 K/01 S.md", title: "Seite 1", kind: "markdown" }] }],
};

describe("ExportDialog", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(cleanup);

  it("exports the chosen part as Word and offers to show the file", async () => {
    mocks.runExport.mockResolvedValue("C:/Doks/Kapitel 1.docx");
    render(<ExportDialog book={book} current={{ chapterId: "B/01 K", pageId: "B/01 K/01 S.md" }} onClose={() => {}} />);
    fireEvent.click(screen.getByLabelText("Kapitel „Kapitel 1“"));
    fireEvent.click(screen.getByRole("button", { name: /Als Word/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("Gespeichert: Kapitel 1.docx");
    expect(mocks.runExport).toHaveBeenCalledWith("word", book, { kind: "chapter", chapterId: "B/01 K" }, "C:/Regal");
    fireEvent.click(screen.getByRole("button", { name: "Im Ordner zeigen" }));
    expect(mocks.reveal).toHaveBeenCalledWith("C:/Doks/Kapitel 1.docx");
  });

  it("closes after opening the print preview for PDF", async () => {
    mocks.runExport.mockResolvedValue(null);
    const onClose = vi.fn();
    render(<ExportDialog book={book} onClose={onClose} />);
    expect(screen.queryByLabelText(/Seite/)).toBeNull(); // from the shelf: whole book only
    fireEvent.click(screen.getByRole("button", { name: /Als PDF/ }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.runExport).toHaveBeenCalledWith("pdf", book, { kind: "book" }, "C:/Regal");
  });

  it("shows errors", async () => {
    mocks.runExport.mockRejectedValue(new Error("Platte voll"));
    render(<ExportDialog book={book} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Als Word/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Export fehlgeschlagen: Platte voll");
  });
});
