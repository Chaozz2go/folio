import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ShelfView, forgetShelfPlaces, relativeDay } from "./ShelfView";
import * as shelfApi from "../api/shelf";
import * as dialogApi from "@tauri-apps/plugin-dialog";
import type { BookSummary } from "../api/types";
import { runBackgroundExtraction } from "../pdf/backgroundExtract";

vi.mock("../api/shelf", () => ({
  scanShelf: vi.fn(),
  createBook: vi.fn(),
  createIncidentBook: vi.fn(),
  createHefte: vi.fn(),
  teamChanges: vi.fn(),
  moveBookToArea: vi.fn(),
  setRegal: vi.fn(),
  renameRegal: vi.fn(),
  listRegale: vi.fn(),
  removeRegal: vi.fn(),
  migrateRegale: vi.fn(),
  shelveLoose: vi.fn(),
  updateBook: vi.fn(),
  setCover: vi.fn(),
  setBookStyle: vi.fn(),
  setFavorite: vi.fn(),
  setBookBackup: vi.fn(),
  setBookLocked: vi.fn(),
  createGuideBook: vi.fn(),
  createSampleBook: vi.fn(),
  removeCover: vi.fn(),
  deleteEntry: vi.fn(),
  loadBook: vi.fn(),
  backupNow: vi.fn(),
  openBackups: vi.fn(),
  fileUrl: (p: string) => `asset://${p}`,
  bookAbsPath: (r: string, id: string) => `${r}/${id}`,
  // the incidents overview
  listIncidents: vi.fn(),
  listRunbooks: vi.fn(),
  readPage: vi.fn(),
  createIncident: vi.fn(),
  shelfFolderSuggestion: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("../pdf/backgroundExtract", () => ({ runBackgroundExtraction: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn() }));
vi.mock("../state/AppState", () => ({
  useApp: () => ({
    shelfPath: "C:/Regal",
    openBook: mockOpenBook,
    setShelfPath: mockSetShelfPath,
    view: mockView,
    team: mockTeam,
    forwardTabs: mockForwardTabs,
    closeBookTabs: mockCloseBookTabs,
  }),
  useShelfChanged: () => {},
}));

const mockOpenBook = vi.fn();
const mockSetShelfPath = vi.fn();
const mockForwardTabs = vi.fn();
const mockCloseBookTabs = vi.fn();
let mockTeam: { area: string; userName: string } | null = null;
/** The area of the library the navigation has open. */
let mockView: { kind: "shelf"; section?: string } = { kind: "shelf" };
const api = vi.mocked(shelfApi);

const mk = (title: string, extra: Partial<BookSummary> = {}): BookSummary => ({
  id: title,
  title,
  color: "#c0392b",
  cover: null,
  chapterCount: 0,
  pageCount: 0,
  regal: null,
  ...extra,
});

// A book title shows on its cover and below it; tests use the caption below.
const CAPTION = { selector: ".folio-book-caption" };

// Each test starts with a shelf as never seen.
beforeEach(() => forgetShelfPlaces());

describe("ShelfView", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockView = { kind: "shelf" };
    mockTeam = null;
    api.scanShelf.mockResolvedValue([mk("Rust")]);
  });
  afterEach(cleanup);

  it("backs up on request and says where the zip went", async () => {
    api.backupNow.mockResolvedValue("C:/Regal Sicherungen/Sicherung 2026-11-30 21-44-05.zip");
    mockView = { kind: "shelf", section: "backups" };
    render(<ShelfView />);
    fireEvent.click(screen.getByRole("button", { name: /Jetzt sichern/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("Gesichert: Sicherung 2026-11-30 21-44-05.zip");
    fireEvent.click(screen.getByRole("button", { name: /Sicherungen öffnen/ }));
    expect(api.openBackups).toHaveBeenCalled();
  });

  it("shows a failing backup as an error", async () => {
    api.backupNow.mockRejectedValue("Platte voll");
    mockView = { kind: "shelf", section: "backups" };
    render(<ShelfView />);
    fireEvent.click(screen.getByRole("button", { name: /Jetzt sichern/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sicherung fehlgeschlagen: Platte voll");
  });

  it("creates a book through the + tile", async () => {
    api.createBook.mockResolvedValue(mk("Kochen", { color: "#2980b9" }));
    render(<ShelfView />);
    expect(await screen.findByText("Rust", CAPTION)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Neues Buch"));
    const input = screen.getByPlaceholderText("Titel");
    fireEvent.change(input, { target: { value: "Kochen" } });
    fireEvent.click(screen.getByText("Anlegen"));
    expect(api.createBook).toHaveBeenCalledWith("Kochen", null);
    // The new book opens right away on its first (empty) page.
    await waitFor(() => expect(mockOpenBook).toHaveBeenCalledWith("Kochen"));
  });

  it("creates a Hefte book and opens its covers", async () => {
    api.createHefte.mockResolvedValue(mk("Hefte", { kind: "hefte", backup: false }));
    render(<ShelfView />);
    await screen.findByText("Rust", CAPTION);
    fireEvent.click(screen.getByLabelText("Neues Buch"));
    fireEvent.click(screen.getByRole("radio", { name: /Hefte/ }));
    fireEvent.click(screen.getByText("Anlegen"));
    await waitFor(() => expect(api.createHefte).toHaveBeenCalledWith("Hefte", null));
    expect(api.createBook).not.toHaveBeenCalled();
    await waitFor(() => expect(mockOpenBook).toHaveBeenCalledWith("Hefte"));
  });

  it("creates an incident book and shows how many incidents are open", async () => {
    api.createIncidentBook.mockResolvedValue(mk("Incidents", { kind: "incident", openIncidents: 0 }));
    api.scanShelf.mockResolvedValue([mk("Rust"), mk("Störungen", { kind: "incident", openIncidents: 3 })]);
    render(<ShelfView />);
    expect(await screen.findByText("3 offen")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Neues Buch"));
    fireEvent.click(screen.getByRole("radio", { name: /Incident-Buch/ }));
    expect(screen.getByPlaceholderText("Titel")).toHaveValue("Incidents");
    fireEvent.click(screen.getByText("Anlegen"));
    expect(api.createIncidentBook).toHaveBeenCalledWith("Incidents", null);
    expect(api.createBook).not.toHaveBeenCalled();
    expect(await screen.findByText("alles gelöst")).toBeInTheDocument();
  });

  it("shows the incidents overview, and only the books of the kind under Akten (or says there is none)", async () => {
    api.scanShelf.mockResolvedValue([
      mk("Rust"),
      mk("Störungen", { kind: "incident" }),
      mk("Personal", { kind: "akte" }),
      mk("Personal 2", { kind: "akte" }),
    ]);
    api.listIncidents.mockResolvedValue([]);
    api.listRunbooks.mockResolvedValue([]);
    mockView = { kind: "shelf", section: "incidents" };
    render(<ShelfView />);
    expect(await screen.findByRole("group", { name: "Aktiv" })).toBeInTheDocument();
    // The overview asks for the incidents a moment after it shows up.
    await waitFor(() => expect(api.listIncidents).toHaveBeenCalledWith("Störungen"));
    cleanup();
    mockView = { kind: "shelf", section: "akten" };
    render(<ShelfView />);
    expect(await screen.findByRole("heading", { name: "Akten" })).toBeInTheDocument();
    expect(await screen.findByText("Personal", CAPTION)).toBeInTheDocument();
    expect(screen.getByText("Personal 2", CAPTION)).toBeInTheDocument();
    expect(screen.queryByText("Rust", CAPTION)).toBeNull();
    cleanup();
    api.scanShelf.mockResolvedValue([mk("Rust")]);
    render(<ShelfView />);
    expect(await screen.findByText(/Noch kein Akten-Buch/)).toBeInTheDocument();
    // One click to the first one: the dialog opens with the right kind.
    fireEvent.click(screen.getByRole("button", { name: "Akten-Buch anlegen" }));
    expect(within(screen.getByRole("dialog")).getByRole("radio", { name: /Akte/ })).toHaveAttribute("aria-checked", "true");
    cleanup();
    mockView = { kind: "shelf", section: "incidents" };
    render(<ShelfView />);
    expect(await screen.findByText(/Noch kein Incident-Buch/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Incident-Buch anlegen" })).toBeInTheDocument();
  });

  it("comes back as it was left: Regal, search, scroll position, the book just opened", async () => {
    api.scanShelf.mockResolvedValue([
      mk("Code/Rust", { title: "Rust", regal: "Code", regalFolder: true }),
      mk("IT/Netz", { title: "Netz", regal: "IT", regalFolder: true }),
      mk("Code/Go", { title: "Go", regal: "Code", regalFolder: true }),
    ]);
    api.listRegale.mockResolvedValue(["Code", "IT"]);
    const first = render(<ShelfView />);
    fireEvent.click(await screen.findByRole("tab", { name: /Code/ }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Bücher durchsuchen" }), { target: { value: "o" } });
    const scroller = document.querySelector(".library-scroll") as HTMLElement;
    scroller.scrollTop = 420;
    fireEvent.scroll(scroller);
    fireEvent.click(screen.getByText("Go", CAPTION));
    expect(mockOpenBook).toHaveBeenCalledWith("Code/Go");
    first.unmount();
    render(<ShelfView />);
    expect(await screen.findByRole("tab", { name: /Code/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("searchbox", { name: "Bücher durchsuchen" })).toHaveValue("o");
    await waitFor(() => expect((document.querySelector(".library-scroll") as HTMLElement).scrollTop).toBe(420));
    await waitFor(() => expect(screen.getByText("Go", CAPTION).closest("button")).toHaveFocus());
    expect(screen.getByText("Go", CAPTION).closest("button")).toHaveClass("last-opened");
  });

  it("keeps each part of the shelf to itself when switching between them", async () => {
    api.scanShelf.mockResolvedValue([mk("Netz"), mk("Max", { kind: "akte" })]);
    const ui = render(<ShelfView />);
    fireEvent.change(await screen.findByRole("searchbox", { name: "Bücher durchsuchen" }), { target: { value: "netz" } });
    mockView = { kind: "shelf", section: "akten" };
    ui.rerender(<ShelfView />);
    await waitFor(() => expect(screen.getByRole("searchbox", { name: "Bücher durchsuchen" })).toHaveValue(""));
    mockView = { kind: "shelf", section: "shelf" };
    ui.rerender(<ShelfView />);
    await waitFor(() => expect(screen.getByRole("searchbox", { name: "Bücher durchsuchen" })).toHaveValue("netz"));
  });

  it("lists the Hefte books under Hefte, and makes one from there", async () => {
    api.scanShelf.mockResolvedValue([mk("Rust"), mk("c't", { kind: "hefte" }), mk("iX", { kind: "hefte" })]);
    mockView = { kind: "shelf", section: "hefte" };
    render(<ShelfView />);
    expect(await screen.findByRole("heading", { name: "Hefte" })).toBeInTheDocument();
    expect(await screen.findByText("iX", CAPTION)).toBeInTheDocument();
    expect(screen.queryByText("Rust", CAPTION)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: /Neues Buch/ })[0]);
    expect(within(screen.getByRole("dialog")).getByRole("radio", { name: /Hefte/ })).toHaveAttribute("aria-checked", "true");
    cleanup();
    api.scanShelf.mockResolvedValue([mk("Rust")]);
    render(<ShelfView />);
    expect(await screen.findByText(/Noch kein Hefte-Buch/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hefte-Buch anlegen" })).toBeInTheDocument();
  });

  it("chooses the kind of book from where it is made", async () => {
    api.scanShelf.mockResolvedValue([mk("Personal", { kind: "akte" }), mk("Personal 2", { kind: "akte" })]);
    mockView = { kind: "shelf", section: "akten" };
    render(<ShelfView />);
    await screen.findByText("Personal", CAPTION);
    fireEvent.click(screen.getAllByRole("button", { name: /Neues Buch/ })[0]);
    expect(within(screen.getByRole("dialog")).getByRole("radio", { name: /Akte/ })).toHaveAttribute("aria-checked", "true");
    cleanup();
    api.listIncidents.mockResolvedValue([]);
    api.listRunbooks.mockResolvedValue([]);
    api.scanShelf.mockResolvedValue([mk("Störungen", { kind: "incident" })]);
    mockView = { kind: "shelf", section: "incidents" };
    render(<ShelfView />);
    fireEvent.click(await screen.findByRole("button", { name: /Neues Incident-Buch/ }));
    expect(within(screen.getByRole("dialog")).getByRole("radio", { name: /Incident-Buch/ })).toHaveAttribute("aria-checked", "true");
  });

  it("asks when the chosen shelf folder is Folio's program folder", async () => {
    api.scanShelf.mockResolvedValue([mk("Rust")]);
    api.shelfFolderSuggestion.mockImplementation(async (p) => (p === "C:/Folio-Portable" ? "C:/Folio-Portable/Bücherregal" : null));
    vi.mocked(dialogApi.open).mockResolvedValue("C:/Folio-Portable");
    mockView = { kind: "shelf", section: "settings" };
    render(<ShelfView />);
    fireEvent.click(await screen.findByRole("button", { name: "Bücherregale" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Regal-Ordner ändern/ }));
    });
    const ask = await screen.findByRole("dialog", { name: "Programmordner" });
    await act(async () => {
      fireEvent.click(within(ask).getByRole("button", { name: "Unterordner „Bücherregal“ nehmen" }));
    });
    expect(mockSetShelfPath).toHaveBeenCalledWith("C:/Folio-Portable/Bücherregal");
    mockSetShelfPath.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Regal-Ordner ändern/ }));
    });
    await act(async () => {
      fireEvent.click(
        within(await screen.findByRole("dialog", { name: "Programmordner" })).getByRole("button", { name: "Trotzdem diesen Ordner" }),
      );
    });
    expect(mockSetShelfPath).toHaveBeenCalledWith("C:/Folio-Portable");
  });

  it("disables submit for blank titles", async () => {
    render(<ShelfView />);
    await screen.findByText("Rust", CAPTION);
    fireEvent.click(screen.getByLabelText("Neues Buch"));
    fireEvent.change(screen.getByPlaceholderText("Titel"), { target: { value: "   " } });
    expect(screen.getByText("Anlegen")).toBeDisabled();
  });

  it("opens a book on click", async () => {
    render(<ShelfView />);
    fireEvent.click(await screen.findByText("Rust", CAPTION));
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
    api.deleteEntry.mockResolvedValue("ab12");
    render(<ShelfView />);
    fireEvent.contextMenu(await screen.findByText("Rust", CAPTION));
    fireEvent.click(screen.getByText("Löschen"));
    expect(screen.getByText("„Rust“ in den Papierkorb verschieben?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("In den Papierkorb"));
    await vi.waitFor(() => expect(api.deleteEntry).toHaveBeenCalledWith("Rust"));
    await vi.waitFor(() => expect(screen.queryByText("Rust", CAPTION)).toBeNull());
    // an open tab of the book closes
    expect(mockCloseBookTabs).toHaveBeenCalledWith("Rust");
  });

  it("says after starting again that a backup was put back", async () => {
    sessionStorage.setItem("folio.restored", "1");
    render(<ShelfView />);
    expect(await screen.findByText(/Sicherung eingespielt/)).toBeInTheDocument();
    expect(sessionStorage.getItem("folio.restored")).toBeNull();
  });

  it("opens a book in a new tab from its menu", async () => {
    render(<ShelfView />);
    fireEvent.contextMenu(await screen.findByText("Rust", CAPTION));
    fireEvent.click(screen.getByRole("menuitem", { name: "In neuem Tab öffnen" }));
    expect(mockOpenBook).toHaveBeenCalledWith("Rust", null, { newTab: true });
  });

  it("takes a book out of the backups from its menu and puts it back", async () => {
    api.scanShelf.mockResolvedValue([mk("Rust")]);
    api.setBookBackup.mockImplementation(async (id: string, on: boolean) => mk(id, { backup: on }));
    render(<ShelfView />);
    fireEvent.contextMenu(await screen.findByText("Rust", CAPTION));
    const item = screen.getByRole("menuitemcheckbox", { name: "In Sicherungen aufnehmen" });
    expect(item).toHaveAttribute("aria-checked", "true");
    fireEvent.click(item);
    await waitFor(() => expect(api.setBookBackup).toHaveBeenCalledWith("Rust", false));
    fireEvent.contextMenu(await screen.findByText("Rust", CAPTION));
    await waitFor(() =>
      expect(screen.getByRole("menuitemcheckbox", { name: "In Sicherungen aufnehmen" })).toHaveAttribute("aria-checked", "false"),
    );
  });

  it("locks a book from its menu and shows it on the cover", async () => {
    api.scanShelf.mockResolvedValue([mk("Vorgaben")]);
    api.setBookLocked.mockImplementation(async (id: string, on: boolean) => mk(id, { locked: on }));
    render(<ShelfView />);
    fireEvent.contextMenu(await screen.findByText("Vorgaben", CAPTION));
    const item = screen.getByRole("menuitemcheckbox", { name: "Buch sperren" });
    expect(item).toHaveAttribute("aria-checked", "false");
    fireEvent.click(item);
    await waitFor(() => expect(api.setBookLocked).toHaveBeenCalledWith("Vorgaben", true));
    expect(await screen.findByLabelText("Gesperrt")).toBeInTheDocument();
  });

  it("asks before taking the cover off", async () => {
    api.scanShelf.mockResolvedValue([mk("Rust", { cover: "C:/Regal/Rust/cover.jpg" })]);
    api.removeCover.mockResolvedValue(mk("Rust"));
    render(<ShelfView />);
    fireEvent.contextMenu(await screen.findByText("Rust", CAPTION));
    fireEvent.click(screen.getByRole("menuitem", { name: "Cover entfernen" }));
    expect(api.removeCover).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog", { name: "Cover entfernen" })).getByRole("button", { name: "Entfernen" }));
    await waitFor(() => expect(api.removeCover).toHaveBeenCalledWith("Rust"));
  });

  it("renames via the context menu", async () => {
    api.updateBook.mockResolvedValue(mk("Rust", { title: "Rust 2" }));
    render(<ShelfView />);
    fireEvent.contextMenu(await screen.findByText("Rust", CAPTION));
    fireEvent.click(screen.getByText("Umbenennen"));
    expect(screen.getByText("Buch umbenennen")).toBeInTheDocument();
    const input = screen.getByPlaceholderText("Titel");
    expect(input).toHaveValue("Rust");
    fireEvent.change(input, { target: { value: "Rust 2" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await vi.waitFor(() => expect(api.updateBook).toHaveBeenCalledWith("Rust", "Rust 2", null));
    expect(await screen.findByText("Rust 2", CAPTION)).toBeInTheDocument();
    // renaming a book changes all its page ids, so pdf text is extracted again
    expect(runBackgroundExtraction).toHaveBeenCalled();
  });

  describe("Regale as folders", () => {
    afterEach(() => localStorage.clear());
    it("shows an empty Regal and removes it", async () => {
      api.scanShelf.mockResolvedValue([mk("2025/Max", { title: "Max", regal: "2025", regalFolder: true })]);
      api.listRegale.mockResolvedValue(["2025", "2026"]);
      render(<ShelfView />);
      const empty = await screen.findByRole("region", { name: "2026" });
      expect(within(empty).getByText("Leeres Regal")).toBeInTheDocument();
      api.listRegale.mockResolvedValue(["2025"]);
      fireEvent.click(within(empty).getByRole("button", { name: "Regal 2026 entfernen" }));
      expect(api.removeRegal).not.toHaveBeenCalled();
      fireEvent.click(within(screen.getByRole("dialog", { name: "Regal entfernen" })).getByRole("button", { name: "Entfernen" }));
      await waitFor(() => expect(api.removeRegal).toHaveBeenCalledWith("2026"));
      await waitFor(() => expect(screen.queryByRole("region", { name: "2026" })).toBeNull());
    });

    it("offers to put every book without a Regal folder into one", async () => {
      api.scanShelf.mockResolvedValue([
        mk("Rust", { regal: "Code" }),
        mk("IT"),
        mk("Code/Go", { title: "Go", regal: "Code", regalFolder: true }),
      ]);
      api.listRegale.mockResolvedValue(["Code"]);
      api.shelveLoose.mockResolvedValue({
        moved: [
          ["Rust", "Code/Rust"],
          ["IT", "Allgemein/IT"],
        ],
        skipped: [],
      });
      render(<ShelfView />);
      const hint = await screen.findByRole("region", { name: "Regale als Ordner" });
      expect(hint.textContent).toMatch(/2 Bücher stehen in keinem Regal/);
      api.scanShelf.mockResolvedValue([
        mk("Code/Rust", { title: "Rust", regal: "Code", regalFolder: true }),
        mk("Allgemein/IT", { title: "IT", regal: "Allgemein", regalFolder: true }),
        mk("Code/Go", { title: "Go", regal: "Code", regalFolder: true }),
      ]);
      api.listRegale.mockResolvedValue(["Allgemein", "Code"]);
      fireEvent.click(within(hint).getByRole("button", { name: "In Regale einordnen" }));
      await waitFor(() => expect(api.shelveLoose).toHaveBeenCalled());
      await waitFor(() => expect(mockForwardTabs).toHaveBeenCalledWith("IT", "Allgemein/IT"));
      await waitFor(() => expect(screen.queryByRole("region", { name: "Regale als Ordner" })).toBeNull());
    });

    it("asks first in the team area: it reorders the books for everyone", async () => {
      mockTeam = { area: "team", userName: "Chris" };
      try {
        api.teamChanges.mockResolvedValue([]);
        api.scanShelf.mockResolvedValue([mk("IT")]);
        api.listRegale.mockResolvedValue([]);
        api.shelveLoose.mockResolvedValue({ moved: [["IT", "Allgemein/IT"]], skipped: [] });
        render(<ShelfView />);
        const hint = await screen.findByRole("region", { name: "Regale als Ordner" });
        fireEvent.click(within(hint).getByRole("button", { name: "In Regale einordnen" }));
        expect(api.shelveLoose).not.toHaveBeenCalled();
        const ask = screen.getByRole("dialog");
        expect(ask.textContent).toMatch(/ganze Team/);
        fireEvent.click(within(ask).getByRole("button", { name: "Einordnen" }));
        await waitFor(() => expect(api.shelveLoose).toHaveBeenCalled());
      } finally {
        mockTeam = null;
      }
    });

    it("says which books had to stay", async () => {
      api.scanShelf.mockResolvedValue([mk("Linux", { regal: "IT" }), mk("IT")]);
      api.listRegale.mockResolvedValue([]);
      api.shelveLoose.mockResolvedValue({ moved: [], skipped: [["Linux", "Es gibt schon ein Buch „IT“ ohne Regal."]] });
      render(<ShelfView />);
      const hint = await screen.findByRole("region", { name: "Regale als Ordner" });
      fireEvent.click(within(hint).getByRole("button", { name: "In Regale einordnen" }));
      expect(await screen.findByText(/„Linux“ blieb, wo es war: Es gibt schon ein Buch „IT“ ohne Regal/)).toBeInTheDocument();
    });

    it("can put the hint off for this shelf", async () => {
      api.scanShelf.mockResolvedValue([mk("Rust", { regal: "Code" })]);
      api.listRegale.mockResolvedValue([]);
      render(<ShelfView />);
      const hint = await screen.findByRole("region", { name: "Regale als Ordner" });
      fireEvent.click(within(hint).getByRole("button", { name: "Später" }));
      expect(screen.queryByRole("region", { name: "Regale als Ordner" })).toBeNull();
      cleanup();
      render(<ShelfView />);
      await screen.findByText("Rust", CAPTION);
      expect(screen.queryByRole("region", { name: "Regale als Ordner" })).toBeNull();
    });

    it("a moved book keeps its recent pages", async () => {
      localStorage.setItem(
        "folio.recentPages.C:/Regal",
        JSON.stringify([{ pageId: "Rust/01 K/01 S.md", bookId: "Rust", title: "S", bookTitle: "Rust", at: 1 }]),
      );
      api.scanShelf.mockResolvedValue([mk("Rust")]);
      api.listRegale.mockResolvedValue([]);
      api.setRegal.mockResolvedValue(mk("Code/Rust", { title: "Rust", regal: "Code", regalFolder: true }));
      render(<ShelfView />);
      fireEvent.contextMenu(await screen.findByText("Rust", CAPTION));
      fireEvent.click(screen.getByText("In Regal stellen…"));
      fireEvent.change(screen.getByPlaceholderText("Neues Regal"), { target: { value: "Code" } });
      fireEvent.keyDown(screen.getByPlaceholderText("Neues Regal"), { key: "Enter" });
      await waitFor(() => expect(api.setRegal).toHaveBeenCalledWith("Rust", "Code"));
      await waitFor(() =>
        expect(JSON.parse(localStorage.getItem("folio.recentPages.C:/Regal") ?? "[]")[0].pageId).toBe("Code/Rust/01 K/01 S.md"),
      );
    });
  });

  describe("shelves (Regale)", () => {
    const books = () => [
      mk("Rust", { regal: "Programmieren" }),
      mk("Notizen"),
      mk("Backen", { regal: "Kochen" }),
      mk("Git", { regal: "Programmieren" }),
    ];

    it("groups books under their shelf, alphabetically, unsorted last", async () => {
      api.scanShelf.mockResolvedValue(books());
      render(<ShelfView />);
      await screen.findByText("Rust", CAPTION);
      const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent?.replace(/[▾▸]/g, ""));
      expect(headings).toEqual(["Kochen1", "Programmieren2", "Unsortiert1"]);
      const prog = screen.getByRole("region", { name: "Programmieren" });
      expect(within(prog).getByText("Rust", CAPTION)).toBeInTheDocument();
      expect(within(prog).getByText("Git", CAPTION)).toBeInTheDocument();
      expect(within(prog).queryByText("Notizen", CAPTION)).not.toBeInTheDocument();
    });

    it("shows no shelf headings while no book has a shelf", async () => {
      render(<ShelfView />);
      await screen.findByText("Rust", CAPTION);
      expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
    });

    it("collapses a shelf by clicking its heading", async () => {
      api.scanShelf.mockResolvedValue(books());
      render(<ShelfView />);
      await screen.findByText("Rust", CAPTION);
      fireEvent.click(within(screen.getByRole("heading", { level: 2, name: /^Programmieren/ })).getByRole("button"));
      expect(screen.queryByText("Rust", CAPTION)).not.toBeInTheDocument();
      expect(screen.getByText("Backen", CAPTION)).toBeInTheDocument();
    });

    it("creates a new book right in a shelf", async () => {
      api.scanShelf.mockResolvedValue(books());
      api.createBook.mockResolvedValue(mk("Neu", { regal: "Kochen" }));
      render(<ShelfView />);
      await screen.findByText("Rust", CAPTION);
      fireEvent.click(screen.getByLabelText("Neues Buch in Kochen"));
      fireEvent.change(screen.getByPlaceholderText("Titel"), { target: { value: "Neu" } });
      fireEvent.click(screen.getByText("Anlegen"));
      await waitFor(() => expect(api.createBook).toHaveBeenCalledWith("Neu", "Kochen"));
    });

    it("puts a book on another, a new or no shelf from its menu", async () => {
      api.scanShelf.mockResolvedValue(books());
      api.setRegal.mockImplementation(async (id, regal) => mk(id, { regal }));
      render(<ShelfView />);
      fireEvent.contextMenu(await screen.findByText("Notizen", CAPTION));
      fireEvent.click(screen.getByText("In Regal stellen…"));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Kochen" }));
      await waitFor(() => expect(api.setRegal).toHaveBeenCalledWith("Notizen", "Kochen"));
      await waitFor(() => expect(mockForwardTabs).toHaveBeenCalledWith("Notizen", expect.any(String)));

      fireEvent.contextMenu(screen.getByText("Rust", CAPTION));
      fireEvent.click(screen.getByText("In Regal stellen…"));
      fireEvent.change(screen.getByPlaceholderText("Neues Regal"), { target: { value: "Systeme" } });
      fireEvent.click(screen.getByText("Hineinstellen"));
      await waitFor(() => expect(api.setRegal).toHaveBeenCalledWith("Rust", "Systeme"));

      // every book stands in a Regal: there is no "Kein Regal" any more
      fireEvent.contextMenu(screen.getByText("Git", CAPTION));
      fireEvent.click(screen.getByText("In Regal stellen…"));
      expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Kein Regal" })).toBeNull();
    });

    it("renames a shelf from its heading", async () => {
      api.scanShelf.mockResolvedValue(books());
      api.renameRegal.mockResolvedValue([]);
      render(<ShelfView />);
      await screen.findByText("Rust", CAPTION);
      fireEvent.click(screen.getByLabelText("Regal Programmieren umbenennen"));
      const input = screen.getByDisplayValue("Programmieren");
      fireEvent.change(input, { target: { value: "Code" } });
      fireEvent.click(screen.getByText("Umbenennen"));
      await waitFor(() => expect(api.renameRegal).toHaveBeenCalledWith("Programmieren", "Code"));
    });
  });

  describe("library areas", () => {
    const day = 86_400_000;
    const now = Date.now();
    const books = () => [
      mk("Alt", { modified: now - 9 * day }),
      mk("Neu", { modified: now }),
      mk("Leer", { modified: null }),
      mk("Mitte", { modified: now - day, regal: "Arbeit" }),
    ];
    const captions = () => Array.from(document.querySelectorAll(".folio-book-caption")).map((e) => e.textContent);

    it("lists recently changed books newest first, without books that have no pages", async () => {
      api.scanShelf.mockResolvedValue(books());
      mockView = { kind: "shelf", section: "recent" };
      render(<ShelfView />);
      await screen.findByText("Neu", CAPTION);
      expect(captions()).toEqual(["Neu", "Mitte", "Alt"]);
      expect(screen.getByText(/Zuletzt: Heute/)).toBeInTheDocument();
      expect(screen.getByText(/Zuletzt: Gestern/)).toBeInTheDocument();
    });

    it("marks favorites with the bookmark (stored in the book) and lists them", async () => {
      api.scanShelf.mockResolvedValue(books());
      api.setFavorite.mockImplementation(async (id, on) => ({ ...books().find((b) => b.id === id)!, favorite: on }));
      render(<ShelfView />);
      await screen.findByText("Neu", CAPTION);
      const tile = screen.getByText("Neu", CAPTION).closest(".shelf-slot") as HTMLElement;
      const changed = vi.fn();
      window.addEventListener("folio:library-changed", changed);
      changed.mockClear();
      fireEvent.click(within(tile).getByRole("button", { name: "Zu Favoriten hinzufügen" }));
      expect(tile.querySelector(".cover-ribbon")).not.toBeNull();
      await waitFor(() => expect(api.setFavorite).toHaveBeenCalledWith("Neu", true));
      // the favourites in the navigation follow
      await waitFor(() => expect(changed).toHaveBeenCalled());
      window.removeEventListener("folio:library-changed", changed);
    });

    it("lists only favorites in Favoriten", async () => {
      api.scanShelf.mockResolvedValue(books().map((b) => ({ ...b, favorite: b.id === "Neu" })));
      mockView = { kind: "shelf", section: "favorites" };
      render(<ShelfView />);
      await screen.findByText("Neu", CAPTION);
      expect(captions()).toEqual(["Neu"]);
    });

    it("takes over favorites the app kept before, once", async () => {
      localStorage.setItem("folio.library.C:/Regal.favorites", JSON.stringify(["Alt", "Weg"]));
      api.scanShelf.mockResolvedValue(books());
      api.setFavorite.mockImplementation(async (id, on) => ({ ...books().find((b) => b.id === id)!, favorite: on }));
      render(<ShelfView />);
      await screen.findByText("Alt", CAPTION);
      await waitFor(() => expect(api.setFavorite).toHaveBeenCalledWith("Alt", true));
      expect(api.setFavorite).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem("folio.library.C:/Regal.favorites")).toBeNull();
      const tile = screen.getByText("Alt", CAPTION).closest(".shelf-slot") as HTMLElement;
      await waitFor(() => expect(tile.querySelector(".cover-ribbon")).not.toBeNull());
    });

    it("shows one shelf at a time from its tab, with how many books each has", async () => {
      api.scanShelf.mockResolvedValue(books());
      render(<ShelfView />);
      await screen.findByText("Neu", CAPTION);
      const tabs = screen.getByRole("tablist", { name: "Regale" });
      expect(
        within(tabs)
          .getAllByRole("tab")
          .map((t) => t.textContent),
      ).toEqual(["Alle Bücher4", "Arbeit1", "Unsortiert3"]);
      expect(within(tabs).getByRole("tab", { name: /Alle Bücher/ })).toHaveAttribute("aria-selected", "true");
      fireEvent.click(within(tabs).getByRole("tab", { name: /Arbeit/ }));
      expect(within(tabs).getByRole("tab", { name: /Arbeit/ })).toHaveAttribute("aria-selected", "true");
      expect(captions()).toEqual(["Mitte"]);
      fireEvent.click(within(tabs).getByRole("tab", { name: /Unsortiert/ }));
      expect(captions()).toEqual(["Alt", "Leer", "Neu"]);
    });

    it("moves between the Regal tabs with the arrow keys (one tab stop)", async () => {
      api.scanShelf.mockResolvedValue(books());
      render(<ShelfView />);
      await screen.findByText("Neu", CAPTION);
      const tabs = within(screen.getByRole("tablist", { name: "Regale" })).getAllByRole("tab");
      expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
      tabs[0].focus();
      fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
      expect(document.activeElement).toBe(tabs[1]);
      expect(tabs[1]).toHaveAttribute("aria-selected", "true");
      expect(captions()).toEqual(["Mitte"]);
      fireEvent.keyDown(tabs[1], { key: "End" });
      expect(tabs[2]).toHaveAttribute("aria-selected", "true");
      fireEvent.keyDown(tabs[2], { key: "ArrowRight" });
      expect(tabs[0]).toHaveAttribute("aria-selected", "true");
      fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
      expect(tabs[2]).toHaveAttribute("aria-selected", "true");
      fireEvent.keyDown(tabs[2], { key: "Home" });
      expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    });

    it("searches across Regale without calling a Regal empty, and says when nothing matches in a tab", async () => {
      api.scanShelf.mockResolvedValue([mk("Netzplan", { regal: "Privat" }), mk("Steuern", { regal: "Arbeit" }), mk("Lose")]);
      api.listRegale.mockResolvedValue(["Arbeit", "Privat"]);
      render(<ShelfView />);
      await screen.findByText("Netzplan", CAPTION);
      fireEvent.change(screen.getByRole("searchbox", { name: "Bücher durchsuchen" }), { target: { value: "netz" } });
      expect(captions()).toEqual(["Netzplan"]);
      expect(screen.queryByText(/Leeres Regal/)).toBeNull();
      expect(screen.queryByRole("button", { name: /Regal entfernen/ })).toBeNull();
      fireEvent.click(screen.getByRole("tab", { name: /Arbeit/ }));
      expect(screen.getByText(/Kein Buch passt zu „netz“/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("tab", { name: /Unsortiert/ }));
      expect(screen.getByText(/Kein Buch passt zu „netz“/)).toBeInTheDocument();
      // without a search, an empty Regal folder still says so (and can go)
      cleanup();
      forgetShelfPlaces();
      api.listRegale.mockResolvedValue(["Arbeit", "Leer"]);
      render(<ShelfView />);
      await screen.findByText("Netzplan", CAPTION);
      fireEvent.click(screen.getByRole("tab", { name: /Leer/ }));
      expect(screen.getByText(/Leeres Regal/)).toBeInTheDocument();
    });

    it("finds books by title or subtitle and sorts them as chosen (remembered)", async () => {
      api.scanShelf.mockResolvedValue([
        mk("Alt", { modified: now - 9 * day, pageCount: 50 }),
        mk("Neu", { modified: now, pageCount: 2, subtitle: "Netzwerk und Server" }),
        mk("Mitte", { modified: now - day, pageCount: 9 }),
      ]);
      render(<ShelfView />);
      await screen.findByText("Neu", CAPTION);
      expect(captions()).toEqual(["Alt", "Mitte", "Neu"]);
      const sort = screen.getByRole("combobox", { name: "Sortieren" });
      fireEvent.change(sort, { target: { value: "modified" } });
      expect(captions()).toEqual(["Neu", "Mitte", "Alt"]);
      fireEvent.change(sort, { target: { value: "pages" } });
      expect(captions()).toEqual(["Alt", "Mitte", "Neu"]);
      expect(localStorage.getItem("folio.shelfSort")).toBe("pages");
      fireEvent.change(screen.getByRole("searchbox", { name: "Bücher durchsuchen" }), { target: { value: "netz" } });
      expect(captions()).toEqual(["Neu"]);
      fireEvent.change(screen.getByRole("searchbox", { name: "Bücher durchsuchen" }), { target: { value: "gibtsnicht" } });
      expect(screen.getByText(/Kein Buch passt zu „gibtsnicht“/)).toBeInTheDocument();
      localStorage.clear();
    });

    it("designs the cover: subtitle, symbol and color", async () => {
      api.scanShelf.mockResolvedValue([mk("Rust")]);
      api.updateBook.mockResolvedValue(mk("Rust", { color: "#2b3442" }));
      api.setBookStyle.mockResolvedValue(mk("Rust", { color: "#2b3442", subtitle: "Systeme", icon: "terminal" }));
      render(<ShelfView />);
      fireEvent.click(await screen.findByRole("button", { name: "Aktionen für Rust" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Einband gestalten…" }));
      const dialog = screen.getByRole("dialog", { name: "Einband gestalten" });
      fireEvent.change(within(dialog).getByPlaceholderText(/Systeme, Dienste/), { target: { value: " Systeme " } });
      fireEvent.click(within(dialog).getByRole("radio", { name: "Terminal" }));
      fireEvent.click(within(dialog).getByRole("button", { name: "Farbe #2b3442" }));
      fireEvent.click(within(dialog).getByRole("button", { name: "Übernehmen" }));
      await waitFor(() => expect(api.setBookStyle).toHaveBeenCalledWith("Rust", "Systeme", "terminal"));
      expect(api.updateBook).toHaveBeenCalledWith("Rust", null, "#2b3442");
      expect(await screen.findByText("Systeme")).toBeInTheDocument();
    });

    it("says how long ago in words", () => {
      const at = new Date(2026, 11, 1, 10).getTime();
      expect(relativeDay(at - 3_600_000, at)).toBe("Heute");
      expect(relativeDay(at - day, at)).toBe("Gestern");
      expect(relativeDay(at - 3 * day, at)).toBe("vor 3 Tagen");
      expect(relativeDay(new Date(2026, 9, 5).getTime(), at)).toBe("05.10.2026");
    });
  });

  describe("introduction book", () => {
    const guide = mk("Willkommen bei Folio", { favorite: true, pageCount: 15 });
    beforeEach(() => localStorage.clear());

    it("is not made by the shelf view (Folio sets a new shelf up when it opens it)", async () => {
      api.scanShelf.mockResolvedValue([]);
      api.createGuideBook.mockResolvedValue(guide);
      render(<ShelfView />);
      expect(await screen.findByText(/Noch keine Bücher/)).toBeInTheDocument();
      expect(api.createGuideBook).not.toHaveBeenCalled();
    });

    it("is not added to a shelf that has books", async () => {
      render(<ShelfView />);
      await screen.findByText("Rust", CAPTION);
      expect(api.createGuideBook).not.toHaveBeenCalled();
    });

    it("can be put on the shelf from the settings and opens", async () => {
      api.createGuideBook.mockResolvedValue(guide);
      mockView = { kind: "shelf", section: "settings" };
      render(<ShelfView />);
      fireEvent.click(await screen.findByRole("button", { name: /Einführungsbuch anlegen/ }));
      await waitFor(() => expect(mockOpenBook).toHaveBeenCalledWith("Willkommen bei Folio"));
    });

    it("puts the sample book on the shelf from the settings and opens it", async () => {
      api.createSampleBook.mockResolvedValue(mk("Beispiel-Handbuch"));
      mockView = { kind: "shelf", section: "settings" };
      render(<ShelfView />);
      fireEvent.click(await screen.findByRole("button", { name: /Beispielbuch anlegen/ }));
      await waitFor(() => expect(mockOpenBook).toHaveBeenCalledWith("Beispiel-Handbuch"));
      expect(api.createGuideBook).not.toHaveBeenCalled();
    });
  });

  describe("Weiterlesen", () => {
    beforeEach(() => localStorage.clear());

    it("offers the last opened pages of books that still exist", async () => {
      api.scanShelf.mockResolvedValue([mk("Rust")]);
      localStorage.setItem(
        "folio.recentPages.C:/Regal",
        JSON.stringify([
          { pageId: "Rust/01 K/01 Ownership.md", bookId: "Rust", title: "Ownership", bookTitle: "Rust", at: Date.now() },
          { pageId: "Weg/01 K/01 X.md", bookId: "Weg", title: "Verschwunden", bookTitle: "Weg", at: Date.now() },
        ]),
      );
      render(<ShelfView />);
      const strip = await screen.findByRole("region", { name: "Weiterlesen" });
      expect(strip).toHaveTextContent("Ownership");
      expect(strip).not.toHaveTextContent("Verschwunden");
      fireEvent.click(screen.getByText("Ownership"));
      expect(mockOpenBook).toHaveBeenCalledWith("Rust", "Rust/01 K/01 Ownership.md");
    });

    it("stays away without history and outside the shelf", async () => {
      render(<ShelfView />);
      await screen.findByText("Rust", CAPTION);
      expect(screen.queryByRole("region", { name: "Weiterlesen" })).toBeNull();
    });
  });

  describe("Was ist neu?", () => {
    beforeEach(() => localStorage.clear());

    it("shows what the others changed in the team and marks books with news", async () => {
      mockTeam = { area: "team", userName: "Chris" };
      api.scanShelf.mockResolvedValue([mk("Netz"), mk("Mail")]);
      const now = Date.now();
      api.teamChanges.mockResolvedValue([
        { pageId: "Netz/01 K/01 Router.md", bookId: "Netz", pageTitle: "Router", user: "Anna", at: now - 5 * 60_000, kind: "geändert" },
        { pageId: "Mail/01 K/02 Neu.md", bookId: "Mail", pageTitle: "Neu", user: "Tom", at: now - 3 * 3_600_000, kind: "neu" },
      ]);
      // "Mail" was opened after Tom's change
      localStorage.setItem("folio.visited.C:/Regal.Mail", String(now - 60_000));
      render(<ShelfView />);
      const news = await screen.findByRole("region", { name: "Neu im Team" });
      expect(news).toHaveTextContent("Anna hat sie geändert · Netz · vor 5 Min.");
      expect(news).toHaveTextContent("Tom hat sie angelegt · Mail · vor 3 Std.");
      const caption = (title: string) => screen.getByText(title, CAPTION);
      expect(within(caption("Netz")).getByRole("img", { name: "Neu seit deinem letzten Besuch" })).toBeInTheDocument();
      expect(within(caption("Mail")).queryByRole("img")).toBeNull();
      fireEvent.click(within(news).getByText("Router"));
      expect(mockOpenBook).toHaveBeenCalledWith("Netz", "Netz/01 K/01 Router.md");
    });

    it("stays away in the own books", async () => {
      render(<ShelfView />);
      await screen.findByText("Rust", CAPTION);
      expect(api.teamChanges).not.toHaveBeenCalled();
      expect(screen.queryByRole("region", { name: "Neu im Team" })).toBeNull();
    });
  });
});
