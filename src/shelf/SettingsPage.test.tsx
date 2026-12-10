import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { SettingsPage } from "./LibraryPages";
import pkg from "../../package.json";

const app = vi.hoisted(() => ({
  shelfPath: "C:/Regal",
  team: { userName: "Chris", loginName: "chris", teamPath: null, teamReachable: false, area: "privat" },
  refreshTeam: vi.fn(),
  requestLeave: vi.fn((go: () => void) => go()),
  openBook: vi.fn(),
}));
const dialog = vi.hoisted(() => vi.fn());
vi.mock("../api/shelf", () => ({
  listBackupBooks: vi.fn(),
  openBackupBook: vi.fn(),
  setBackupPath: vi.fn(),
  backupInfo: vi.fn(),
  restoreBackup: vi.fn(),
  activityLog: vi.fn(),
  setBackupSchedule: vi.fn(),
  shelfFolderSuggestion: vi.fn(),
  setTeamPath: vi.fn(),
  setUserName: vi.fn(),
  deleteTemplate: vi.fn(),
  listTemplates: vi.fn(),
  readTemplate: vi.fn(),
  renameTemplate: vi.fn(),
  saveTemplate: vi.fn(),
  teamMembers: vi.fn(() => Promise.resolve([])),
  trayEnabled: vi.fn(),
  setTray: vi.fn(),
  isPortable: vi.fn(),
  exportLesekopie: vi.fn(),
  openLesekopie: vi.fn(),
}));
const autostart = vi.hoisted(() => ({ enable: vi.fn(), disable: vi.fn(), isEnabled: vi.fn() }));
vi.mock("@tauri-apps/plugin-autostart", () => autostart);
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
    api.backupInfo.mockResolvedValue({
      dir: "C:/Regal Sicherungen",
      custom: false,
      reachable: true,
      last: Date.now(),
      count: 3,
      team: false,
    });
    api.activityLog.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("is ordered in areas: general, shelves, backups, log, shortcuts", () => {
    show();
    const nav = screen.getByRole("navigation", { name: "Bereiche der Einstellungen" });
    expect(
      within(nav)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Allgemein", "Bücherregale", "Sicherungen", "Protokoll", "Tastenkürzel"]);
    expect(screen.getByRole("heading", { name: "Darstellung" })).toBeInTheDocument();
    expect(screen.queryByText("Regal-Ordner ändern…")).toBeNull();
    fireEvent.click(within(nav).getByRole("button", { name: "Bücherregale" }));
    expect(screen.getByText("Regal-Ordner ändern…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Darstellung" })).toBeNull();
  });

  it("shows which version of Folio is installed", () => {
    show();
    expect(screen.getByText(`Folio ${pkg.version}`)).toBeInTheDocument();
  });

  it("keeps Folio running in the background if wanted", async () => {
    localStorage.clear();
    api.trayEnabled.mockResolvedValue(false);
    api.setTray.mockResolvedValue(undefined);
    autostart.isEnabled.mockResolvedValue(false);
    autostart.enable.mockResolvedValue(undefined);
    show();
    const card = screen.getByRole("heading", { name: "Im Hintergrund" }).closest("section")!;
    const tray = within(card).getByRole("checkbox", { name: "Beim Schließen im Infobereich weiterlaufen" });
    const start = within(card).getByRole("checkbox", { name: "Mit Windows starten" });
    await waitFor(() => expect(api.trayEnabled).toHaveBeenCalled());
    expect(tray).not.toBeChecked();
    expect(start).not.toBeChecked();
    await act(async () => fireEvent.click(tray));
    expect(api.setTray).toHaveBeenCalledWith(true);
    expect(tray).toBeChecked();
    await act(async () => fireEvent.click(start));
    expect(autostart.enable).toHaveBeenCalled();
    expect(start).toBeChecked();

    const notes = within(card).getByRole("checkbox", { name: "Windows-Benachrichtigungen für fällige Aufgaben und Erwähnungen" });
    const keys = within(card).getByRole("checkbox", { name: "Strg+Alt+N auch in anderen Programmen" });
    expect(notes).toBeChecked();
    expect(keys).toBeChecked();
    fireEvent.click(notes);
    fireEvent.click(keys);
    expect(localStorage.getItem("folio.systemNotifications")).toBe("0");
    expect(localStorage.getItem("folio.globalNote")).toBe("0");
  });

  it("leaves nothing on the computer in the portable version (no start with Windows)", async () => {
    api.trayEnabled.mockResolvedValue(false);
    api.isPortable.mockResolvedValue(true);
    show();
    await waitFor(() => expect(api.isPortable).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("checkbox", { name: "Mit Windows starten" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Beim Schließen im Infobereich weiterlaufen" })).toBeInTheDocument();
  });

  it("says when starting with Windows could not be switched", async () => {
    api.trayEnabled.mockResolvedValue(false);
    autostart.isEnabled.mockResolvedValue(false);
    autostart.enable.mockRejectedValue(new Error("Zugriff verweigert"));
    show();
    await waitFor(() => expect(autostart.isEnabled).toHaveBeenCalled());
    await act(async () => fireEvent.click(screen.getByRole("checkbox", { name: "Mit Windows starten" })));
    expect(screen.getByRole("checkbox", { name: "Mit Windows starten" })).not.toBeChecked();
    expect(screen.getByText(/Zugriff verweigert/)).toBeInTheDocument();
  });

  it("chooses which entries the navigation shows", () => {
    localStorage.removeItem("folio.navHidden");
    show();
    const card = screen.getByRole("group", { name: "Navigation" });
    const box = within(card).getByRole("checkbox", { name: "Akten" });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(JSON.parse(localStorage.getItem("folio.navHidden")!)).toEqual(["akten"]);
    expect(within(card).queryByRole("checkbox", { name: "Bücherregal" })).toBeNull();
    expect(within(card).getByRole("checkbox", { name: "Hefte" })).toBeChecked();
    localStorage.removeItem("folio.navHidden");
  });

  it("switches the update check on (off unless chosen)", () => {
    localStorage.removeItem("folio.updateCheck");
    show();
    const box = screen.getByRole("checkbox", { name: "Nach neuen Versionen suchen" });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(localStorage.getItem("folio.updateCheck")).toBe("1");
  });

  it("opens on the area asked for", () => {
    show({ initialTab: "sicherungen" });
    expect(screen.getByRole("button", { name: /Jetzt sichern/ })).toBeInTheDocument();
  });

  it("opens one book of a backup as a copy, the rest of the shelf stays", async () => {
    dialog.mockResolvedValue("C:/Regal Sicherungen/Sicherung 2026-12-01 08-00-00.zip");
    api.listBackupBooks.mockResolvedValue([
      { id: "2025/Max", title: "Max, Anna" },
      { id: "2025/Moritz", title: "Moritz, Paul" },
      { id: "Netz", title: "Netzwerk" },
    ]);
    api.openBackupBook.mockResolvedValue({
      id: "2025/Max, Anna (Sicherung 01.12.2026 08-00)",
      title: "Max, Anna (Sicherung 01.12.2026 08:00)",
    } as never);
    show({ initialTab: "sicherungen" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ein Buch daraus öffnen…" }));
    });
    const pick = screen.getByRole("dialog", { name: "Buch aus der Sicherung öffnen" });
    expect(pick.textContent).toContain("Sicherung 2026-12-01 08-00-00.zip");
    fireEvent.change(within(pick).getByRole("searchbox"), { target: { value: "max" } });
    expect(within(pick).queryByRole("button", { name: /Netzwerk/ })).toBeNull();
    await act(async () => {
      fireEvent.click(within(pick).getByRole("button", { name: /Max, Anna/ }));
    });
    expect(api.openBackupBook).toHaveBeenCalledWith("C:/Regal Sicherungen/Sicherung 2026-12-01 08-00-00.zip", "2025/Max");
    expect(api.restoreBackup).not.toHaveBeenCalled();
    expect(app.openBook).toHaveBeenCalledWith("2025/Max, Anna (Sicherung 01.12.2026 08-00)");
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
    expect(
      within(range)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["24 Stunden", "3 Tage", "7 Tage"]);
    await waitFor(() => expect(api.activityLog).toHaveBeenLastCalledWith(7));
    fireEvent.click(within(range).getByRole("radio", { name: "3 Tage" }));
    await waitFor(() => expect(api.activityLog).toHaveBeenLastCalledWith(3));
    expect(screen.getByText(/höchstens 7 Tage/)).toBeInTheDocument();
  });

  it("names the books kept out of the backups, with their size", async () => {
    api.backupInfo.mockResolvedValue({
      dir: "C:/Sicherungen",
      custom: false,
      reachable: true,
      last: null,
      count: 0,
      team: false,
      notBackedUp: [
        { title: "Hefte", bytes: 3.4 * 1024 ** 3 },
        { title: "Archiv", bytes: 12 * 1024 ** 2 },
      ],
    });
    show({ initialTab: "sicherungen" });
    expect(await screen.findByText(/Nicht gesichert: Hefte \(3,4 GB\), Archiv \(12 MB\)/)).toBeInTheDocument();
  });

  it("sets the team's backups for everybody: folder, schedule, and who backed up last", async () => {
    api.backupInfo.mockResolvedValue({
      dir: "//server/Folio Sicherungen",
      custom: false,
      reachable: true,
      last: Date.now(),
      count: 5,
      team: true,
      everyHours: 24,
      keep: 14,
      lastBy: "Anna",
    });
    api.setBackupPath.mockResolvedValue(undefined);
    dialog.mockResolvedValue("//nas/folio-sicherung");
    show({ initialTab: "sicherungen" });
    expect(await screen.findByText(/von Anna/)).toBeInTheDocument();
    expect(screen.getAllByText(/gilt für alle im Team/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/nur, wenn sich seit der letzten etwas geändert hat/)).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Ordner ändern/ })));
    expect(api.setBackupPath).toHaveBeenCalledWith("//nas/folio-sicherung");
  });

  it("sets how often to back up and how many to keep", async () => {
    api.backupInfo.mockResolvedValue({
      dir: "C:/Regal Sicherungen",
      custom: false,
      reachable: true,
      last: Date.now(),
      count: 3,
      team: false,
      everyHours: 24,
      keep: 14,
    });
    api.setBackupSchedule.mockResolvedValue(undefined);
    show({ initialTab: "sicherungen" });
    const often = await screen.findByRole("combobox", { name: "Automatisch sichern" });
    await waitFor(() => expect(often).toHaveValue("24"));
    expect(
      within(often)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Aus", "Stündlich", "Alle 4 Stunden", "Alle 12 Stunden", "Täglich", "Wöchentlich"]);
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

  it("saves a Lesekopie on a stick and opens the one beside the backups", async () => {
    api.backupInfo.mockResolvedValue({
      dir: "C:/Regal Sicherungen",
      custom: false,
      reachable: true,
      last: Date.now(),
      count: 3,
      team: false,
      lesekopie: "C:/Regal Sicherungen/Lesekopie/index.html",
    });
    api.exportLesekopie.mockResolvedValue({ books: 4, pages: 37, index: "E:/Folio Lesekopie/index.html" });
    api.openLesekopie.mockResolvedValue(undefined);
    dialog.mockResolvedValue("E:/");
    show({ initialTab: "sicherungen" });
    fireEvent.click(await screen.findByRole("button", { name: "Lesekopie öffnen" }));
    expect(api.openLesekopie).toHaveBeenLastCalledWith("C:/Regal Sicherungen/Lesekopie/index.html");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Auf USB-Stick speichern…" }));
    });
    expect(api.exportLesekopie).toHaveBeenCalledWith("E:/");
    expect(screen.getByRole("status")).toHaveTextContent("Gespeichert: 4 Bücher mit 37 Seiten.");
    fireEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "Öffnen" }));
    expect(api.openLesekopie).toHaveBeenLastCalledWith("E:/Folio Lesekopie/index.html");
  });

  it("notes when the open shelf is the program folder", async () => {
    api.shelfFolderSuggestion.mockResolvedValue("C:/Folio-Portable/Bücherregal");
    show({ initialTab: "regale" });
    const note = await screen.findByText(/Programmordner von Folio/);
    expect(api.shelfFolderSuggestion).toHaveBeenCalledWith(null);
    expect(note.closest("[role=alert]")!.textContent).toContain("C:/Folio-Portable/Bücherregal");
    expect(within(note.closest("[role=alert]") as HTMLElement).queryByRole("button")).toBeNull();
  });
});
