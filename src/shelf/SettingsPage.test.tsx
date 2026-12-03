import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { SettingsPage } from "./LibraryPages";

const app = vi.hoisted(() => ({
  shelfPath: "C:/Regal",
  team: { userName: "Chris", loginName: "chris", teamPath: null, teamReachable: false, area: "privat" },
  refreshTeam: vi.fn(),
  requestLeave: vi.fn((go: () => void) => go()),
}));
const dialog = vi.hoisted(() => vi.fn());
vi.mock("../api/shelf", () => ({
  setBackupPath: vi.fn(),
  backupInfo: vi.fn(),
  restoreBackup: vi.fn(),
  activityLog: vi.fn(),
  setBackupSchedule: vi.fn(),
  shelfFolderSuggestion: vi.fn(),
  moveShelfIntoSubfolder: vi.fn(),
  setTeamPath: vi.fn(),
  setUserName: vi.fn(),
  deleteTemplate: vi.fn(),
  listTemplates: vi.fn(),
  readTemplate: vi.fn(),
  renameTemplate: vi.fn(),
  saveTemplate: vi.fn(),
  teamMembers: vi.fn(() => Promise.resolve([])),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: dialog }));
vi.mock("../state/AppState", () => ({ useApp: () => app, useAppMaybe: () => app, useShelfChanged: () => {} }));
vi.mock("../team/people", () => ({ usePeople: () => [] }));
const api = vi.mocked(shelfApi);

const DAY = 86_400_000;
function show(extra: Partial<Parameters<typeof SettingsPage>[0]> = {}) {
  const props = {
    shelfPath: "C:/Regal",
    onChangeFolder: vi.fn(),
    onCreateGuide: vi.fn(),
    backingUp: false,
    onBackup: vi.fn(),
    onOpenBackups: vi.fn(),
    onRestored: vi.fn(),
    ...extra,
  };
  render(<SettingsPage {...props} />);
  return props;
}

describe("Einstellungen", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.backupInfo.mockResolvedValue({ dir: "C:/Regal Sicherungen", custom: false, reachable: true, last: Date.now(), count: 3, team: false });
    api.activityLog.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("is ordered in areas: general, shelves, backups, log, shortcuts", () => {
    show();
    const nav = screen.getByRole("navigation", { name: "Bereiche der Einstellungen" });
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual(["Allgemein", "Bücherregale", "Sicherungen", "Protokoll", "Tastenkürzel"]);
    expect(screen.getByRole("heading", { name: "Darstellung" })).toBeInTheDocument();
    expect(screen.queryByText("Regal-Ordner ändern…")).toBeNull();
    fireEvent.click(within(nav).getByRole("button", { name: "Bücherregale" }));
    expect(screen.getByText("Regal-Ordner ändern…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Darstellung" })).toBeNull();
  });

  it("opens on the area asked for", () => {
    show({ initialTab: "sicherungen" });
    expect(screen.getByRole("button", { name: /Jetzt sichern/ })).toBeInTheDocument();
  });

  it("puts a backup back after asking, saving the open pages first", async () => {
    api.restoreBackup.mockResolvedValue("C:/Regal Sicherungen/Sicherung 2026-12-03 09-00-00 vor Wiederherstellung.zip");
    dialog.mockResolvedValue("C:/Regal Sicherungen/Sicherung 2026-12-01 08-00-00.zip");
    const props = show({ initialTab: "sicherungen" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sicherung einspielen…" }));
    });
    const ask = screen.getByRole("dialog", { name: "Sicherung einspielen" });
    expect(ask.textContent).toContain("Sicherung 2026-12-01 08-00-00.zip");
    expect(ask.textContent).toMatch(/vorher/);
    expect(api.restoreBackup).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(ask).getByRole("button", { name: "Einspielen" }));
    });
    expect(app.requestLeave).toHaveBeenCalled();
    expect(api.restoreBackup).toHaveBeenCalledWith("C:/Regal Sicherungen/Sicherung 2026-12-01 08-00-00.zip");
    expect(props.onRestored).toHaveBeenCalled();
  });

  it("blocks the whole window while a backup is put back", async () => {
    let done!: (v: string) => void;
    api.restoreBackup.mockReturnValue(new Promise<string>((r) => (done = r)));
    dialog.mockResolvedValue("C:/x.zip");
    const props = show({ initialTab: "sicherungen" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sicherung einspielen…" }));
    });
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: "Sicherung einspielen" })).getByRole("button", { name: "Einspielen" }));
    });
    const wait = screen.getByRole("alertdialog", { name: "Sicherung wird eingespielt" });
    expect(wait.parentElement).toBe(document.body);
    expect(wait).toHaveAttribute("aria-busy", "true");
    await act(async () => done("C:/vorher.zip"));
    expect(props.onRestored).toHaveBeenCalled();
  });

  it("says why a backup could not be put back", async () => {
    api.restoreBackup.mockRejectedValue("Anna bearbeitet gerade „Netz“.");
    dialog.mockResolvedValue("C:/x.zip");
    const props = show({ initialTab: "sicherungen" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sicherung einspielen…" }));
    });
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: "Sicherung einspielen" })).getByRole("button", { name: "Einspielen" }));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Anna bearbeitet gerade");
    expect(props.onRestored).not.toHaveBeenCalled();
  });

  it("shows who did what, filtered by person and words", async () => {
    const now = Date.now();
    api.activityLog.mockResolvedValue([
      { at: now - 1000, user: "Anna", action: "gelöscht", target: "Allgemein/IT/01 Netz/02 Router.md", detail: "in den Papierkorb" },
      { at: now - 2 * DAY, user: "Max", action: "angelegt", target: "Allgemein/Rust" },
      { at: now - 3 * DAY, user: "Anna", action: "in Regal gestellt", target: "Linux", detail: "→ IT/Linux" },
    ]);
    show({ initialTab: "protokoll" });
    const table = await screen.findByRole("table", { name: "Protokoll" });
    const rows = () => within(table).getAllByRole("row").slice(1);
    expect(rows()).toHaveLength(3);
    expect(rows()[0].textContent).toContain("Anna");
    expect(rows()[0].textContent).toContain("gelöscht");
    // ids are shown readable: Regal › Buch › Kapitel › Seite
    expect(rows()[0].textContent).toContain("IT › Netz › Router");
    fireEvent.change(screen.getByLabelText("Person"), { target: { value: "Max" } });
    expect(rows()).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Person"), { target: { value: "" } });
    fireEvent.change(screen.getByRole("searchbox", { name: "Im Protokoll suchen" }), { target: { value: "linux" } });
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain("→ IT/Linux");
  });

  it("looks back a week at most", async () => {
    api.activityLog.mockResolvedValue([]);
    show({ initialTab: "protokoll" });
    const range = await screen.findByRole("radiogroup", { name: "Zeitraum" });
    expect(within(range).getAllByRole("radio").map((r) => r.textContent)).toEqual(["24 Stunden", "3 Tage", "7 Tage"]);
    await waitFor(() => expect(api.activityLog).toHaveBeenLastCalledWith(7));
    fireEvent.click(within(range).getByRole("radio", { name: "3 Tage" }));
    await waitFor(() => expect(api.activityLog).toHaveBeenLastCalledWith(3));
    expect(screen.getByText(/höchstens 7 Tage/)).toBeInTheDocument();
  });

  it("sets how often to back up and how many to keep", async () => {
    api.backupInfo.mockResolvedValue({ dir: "C:/Regal Sicherungen", custom: false, reachable: true, last: Date.now(), count: 3, team: false, everyHours: 24, keep: 14 });
    api.setBackupSchedule.mockResolvedValue(undefined);
    show({ initialTab: "sicherungen" });
    const often = await screen.findByRole("combobox", { name: "Automatisch sichern" });
    await waitFor(() => expect(often).toHaveValue("24"));
    expect(within(often).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Aus",
      "Stündlich",
      "Alle 4 Stunden",
      "Alle 12 Stunden",
      "Täglich",
      "Wöchentlich",
    ]);
    await act(async () => {
      fireEvent.change(often, { target: { value: "4" } });
    });
    expect(api.setBackupSchedule).toHaveBeenLastCalledWith(4, 14);
    await act(async () => {
      fireEvent.change(screen.getByRole("combobox", { name: "Aufbewahren" }), { target: { value: "30" } });
    });
    expect(api.setBackupSchedule).toHaveBeenLastCalledWith(4, 30);
    await act(async () => {
      fireEvent.change(often, { target: { value: "0" } });
    });
    expect(screen.getByText(/nur noch, wenn du auf „Jetzt sichern“ klickst/)).toBeInTheDocument();
  });

  it("offers to move the books out of the program folder", async () => {
    api.shelfFolderSuggestion.mockResolvedValue("C:/Folio-Portable/Bücherregal");
    api.moveShelfIntoSubfolder.mockResolvedValue("C:/Folio-Portable/Bücherregal");
    const props = show({ initialTab: "regale" });
    const note = await screen.findByText(/Programmordner von Folio/);
    expect(api.shelfFolderSuggestion).toHaveBeenCalledWith(null);
    fireEvent.click(within(note.closest("[role=alert]") as HTMLElement).getByRole("button", { name: /Bücher in den Unterordner umziehen/ }));
    const ask = screen.getByRole("dialog", { name: "Bücher umziehen" });
    await act(async () => {
      fireEvent.click(within(ask).getByRole("button", { name: "Umziehen" }));
    });
    expect(api.moveShelfIntoSubfolder).toHaveBeenCalled();
    expect(props.onRestored).toHaveBeenCalled();
  });
});
