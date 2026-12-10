import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { open } from "@tauri-apps/plugin-dialog";
import * as shelfApi from "../api/shelf";
import { ImportNotesCard } from "./ImportNotesCard";

const app = vi.hoisted(() => ({ openBook: vi.fn(), requestLeave: vi.fn((go: () => void) => go()) }));
vi.mock("../state/AppState", () => ({ useApp: () => app }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("../api/shelf", () => ({ importNotes: vi.fn() }));
const api = vi.mocked(shelfApi);

describe("ImportNotesCard", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("takes a vault over and opens the new book", async () => {
    vi.mocked(open).mockResolvedValue("C:\\Notizen\\Vault");
    api.importNotes.mockResolvedValue({
      bookId: "Allgemein/Vault",
      source: "Obsidian",
      chapters: 3,
      pages: 42,
      files: 7,
      missing: ["Fehlt"],
    });
    const imported = vi.fn();
    render(<ImportNotesCard onImported={imported} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Ordner wählen/ })));
    expect(api.importNotes).toHaveBeenCalledWith("C:\\Notizen\\Vault");
    expect(imported).toHaveBeenCalled();
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Aus Obsidian übernommen: 42 Seiten in 3 Kapiteln, 7 Bilder und Anhänge.");
    expect(status.textContent).toContain("Nicht im Ordner gefunden (der Text bleibt stehen, nur ohne Verweis): Fehlt");
    fireEvent.click(screen.getByRole("button", { name: "Buch öffnen" }));
    expect(app.openBook).toHaveBeenCalledWith("Allgemein/Vault");
  });

  it("says why nothing came over", async () => {
    vi.mocked(open).mockResolvedValue("/leer");
    api.importNotes.mockRejectedValue(new Error("In diesem Ordner liegen keine Markdown-Notizen (.md)."));
    render(<ImportNotesCard />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Ordner wählen/ })));
    expect(screen.getByRole("alert").textContent).toBe("Nicht übernommen: In diesem Ordner liegen keine Markdown-Notizen (.md).");
  });

  it("does nothing when no folder is chosen", async () => {
    vi.mocked(open).mockResolvedValue(null);
    render(<ImportNotesCard />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Ordner wählen/ })));
    expect(api.importNotes).not.toHaveBeenCalled();
  });
});
