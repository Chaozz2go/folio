import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import App from "./App";
import * as shelfApi from "./api/shelf";
import { open } from "@tauri-apps/plugin-dialog";
import { act } from "@testing-library/react";
import { runBackgroundExtraction } from "./pdf/backgroundExtract";

vi.mock("./api/shelf", () => ({
  getShelfPath: vi.fn(),
  setShelfPath: vi.fn(),
  setUserName: vi.fn(),
  setBackupPath: vi.fn(),
  setTeamPath: vi.fn(),
  teamInfo: vi.fn(),
  scanShelf: vi.fn(),
  bookAbsPath: vi.fn(),
  // the start page
  myTasks: vi.fn(),
  completeTask: vi.fn(),
  listIncidents: vi.fn(),
  activityLog: vi.fn(),
  teamChanges: vi.fn(),
  fileUrl: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
const events = vi.hoisted(() => ({ handlers: [] as ((e: { payload: unknown }) => void)[] }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, h: (e: { payload: unknown }) => void) => {
    // (The tray's quick note is no shelf change.)
    if (name !== "folio-quick-note") events.handlers.push(h);
    return () => {};
  }),
}));
vi.mock("./pdf/backgroundExtract", () => ({ runBackgroundExtraction: vi.fn() }));

const api = vi.mocked(shelfApi);
const dialog = vi.mocked(open);

describe("App", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    events.handlers = [];
    api.scanShelf.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("starts the setup assistant when no shelf path is set", async () => {
    api.getShelfPath.mockResolvedValue(null);
    render(<App />);
    expect(await screen.findByRole("dialog", { name: "Einrichtung" })).toBeInTheDocument();
    expect(screen.getByText("Wie heißt du?")).toBeInTheDocument();
  });

  it("renders nothing while the path is loading", () => {
    api.getShelfPath.mockReturnValue(new Promise(() => {}));
    render(<App />);
    expect(screen.queryByText("Bestehenden Ordner wählen")).toBeNull();
    expect(screen.queryByRole("heading", { level: 1, name: "Bücherregal" })).toBeNull();
  });

  it("shows the shelf when a path is set", async () => {
    api.getShelfPath.mockResolvedValue("C:/Regal");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: /^Guten (Morgen|Tag|Abend)/ })).toBeInTheDocument();
  });

  it("extracts pdf text again for every external change batch except pure page edits", async () => {
    api.getShelfPath.mockResolvedValue("C:/Regal");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: /^Guten (Morgen|Tag|Abend)/ })).toBeInTheDocument();
    const runs = vi.mocked(runBackgroundExtraction);
    await vi.waitFor(() => expect(runs).toHaveBeenCalledTimes(1));
    const emit = (ids: string[]) =>
      act(() => events.handlers.forEach((h) => h({ payload: { ids } })));
    emit(["B/01 K/01 a.pdf"]);
    expect(runs).toHaveBeenCalledTimes(2);
    emit(["B/02 Neu"]);
    expect(runs).toHaveBeenCalledTimes(3);
    emit(["B/01 K/01 Seite.md", "B/01 K/02 x.md"]);
    expect(runs).toHaveBeenCalledTimes(3);
  });

  /** Name → shelf step of the assistant. */
  const toShelfStep = async (name = "Anna") => {
    fireEvent.change(await screen.findByLabelText("Dein Name"), { target: { value: name } });
    fireEvent.click(screen.getByRole("button", { name: /Weiter/ }));
  };
  /** Shelf → backups → team → done. */
  const finishWizard = async () => {
    fireEvent.click(screen.getByRole("button", { name: /Weiter/ }));
    fireEvent.click(screen.getByRole("button", { name: /Weiter/ }));
    fireEvent.click(screen.getByRole("button", { name: /Los geht/ }));
  };

  it("goes through name, a new shelf folder, backups and team", async () => {
    api.getShelfPath.mockResolvedValue(null);
    api.setShelfPath.mockResolvedValue(undefined);
    dialog.mockResolvedValue("C:/Dokumente");
    render(<App />);
    await toShelfStep();
    expect(screen.getByRole("button", { name: /Weiter/ })).toBeDisabled();
    fireEvent.click(screen.getByText("Neuen Regal-Ordner anlegen"));
    expect(await screen.findByText("C:/Dokumente/Bücherregal")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Weiter/ }));
    expect(screen.getByText("C:/Dokumente/Bücherregal Sicherungen")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Eigener Ordner"));
    dialog.mockResolvedValue("E:/USB");
    fireEvent.click(screen.getByRole("button", { name: "Ordner wählen…" }));
    expect(await screen.findByText("E:/USB")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Weiter/ }));
    fireEvent.click(screen.getByRole("button", { name: /Los geht/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Bücherregal" })).toBeInTheDocument();
    expect(api.setUserName).toHaveBeenCalledWith("Anna");
    expect(api.setBackupPath).toHaveBeenCalledWith("E:/USB");
    expect(api.setShelfPath).toHaveBeenCalledWith("C:/Dokumente/Bücherregal");
    expect(api.setTeamPath).not.toHaveBeenCalled();
    // the backup folder is set before the shelf opens (opening makes the day's backup)
    expect(api.setBackupPath.mock.invocationCallOrder[0]).toBeLessThan(api.setShelfPath.mock.invocationCallOrder[0]);
  });

  it("uses an existing folder as chosen and can connect a team folder", async () => {
    api.getShelfPath.mockResolvedValue(null);
    api.setShelfPath.mockResolvedValue(undefined);
    dialog.mockResolvedValue("C:/Alt");
    render(<App />);
    await toShelfStep();
    fireEvent.click(screen.getByText("Bestehenden Ordner wählen"));
    await screen.findByText("C:/Alt");
    fireEvent.click(screen.getByRole("button", { name: /Weiter/ }));
    fireEvent.click(screen.getByRole("button", { name: /Weiter/ }));
    fireEvent.click(screen.getByText("Team-Ordner verbinden"));
    dialog.mockResolvedValue("//server/team");
    fireEvent.click(screen.getByRole("button", { name: "Team-Ordner wählen…" }));
    await screen.findByText("//server/team");
    fireEvent.click(screen.getByRole("button", { name: /Los geht/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Bücherregal" })).toBeInTheDocument();
    expect(api.setShelfPath).toHaveBeenCalledWith("C:/Alt");
    expect(api.setBackupPath).toHaveBeenCalledWith(null);
    expect(api.setTeamPath).toHaveBeenCalledWith("//server/team");
  });

  it("does nothing when the dialog is cancelled", async () => {
    api.getShelfPath.mockResolvedValue(null);
    dialog.mockResolvedValue(null);
    render(<App />);
    await toShelfStep();
    fireEvent.click(screen.getByText("Bestehenden Ordner wählen"));
    await vi.waitFor(() => expect(dialog).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /Weiter/ })).toBeDisabled();
  });

  it("shows the error when setShelfPath rejects", async () => {
    api.getShelfPath.mockResolvedValue(null);
    api.setShelfPath.mockRejectedValue("Ordner nicht beschreibbar");
    dialog.mockResolvedValue("C:/Alt");
    render(<App />);
    await toShelfStep();
    fireEvent.click(screen.getByText("Bestehenden Ordner wählen"));
    await screen.findByText("C:/Alt");
    await finishWizard();
    expect(await screen.findByText("Ordner nicht beschreibbar")).toBeInTheDocument();
  });

  it("changes the shelf folder from the shelf header", async () => {
    api.getShelfPath.mockResolvedValue("C:/Regal");
    api.setShelfPath.mockResolvedValue(undefined);
    dialog.mockResolvedValue("C:/Neu");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Einstellungen" }));
    fireEvent.click(await screen.findByRole("button", { name: "Bücherregale" }));
    fireEvent.click(await screen.findByText("Regal-Ordner ändern…"));
    await vi.waitFor(() => expect(api.setShelfPath).toHaveBeenCalledWith("C:/Neu"));
    expect(await screen.findByRole("heading", { level: 1, name: "Bücherregal" })).toBeInTheDocument();
  });
});
