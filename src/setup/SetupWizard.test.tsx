import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { SetupWizard } from "./SetupWizard";

vi.mock("../api/shelf", () => ({
  setUserName: vi.fn(),
  setBackupPath: vi.fn(),
  setTeamPath: vi.fn(),
  teamInfo: vi.fn(),
  shelfFolderSuggestion: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
const app = vi.hoisted(() => ({ setShelfPath: vi.fn(), refreshTeam: vi.fn() }));
vi.mock("../state/AppState", () => ({ useApp: () => app }));
const api = vi.mocked(shelfApi);

describe("SetupWizard run again", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(cleanup);

  const initial = { name: "Anna", shelf: "C:/Regal", backup: "E:/USB", team: "//server/team" };
  const next = () => fireEvent.click(screen.getByRole("button", { name: /Weiter/ }));

  it("starts from the current settings and changes only what changed", async () => {
    const onDone = vi.fn();
    render(<SetupWizard initial={initial} onDone={onDone} onCancel={vi.fn()} />);
    expect(screen.getByLabelText("Dein Name")).toHaveValue("Anna");
    next();
    expect(screen.getByText("C:/Regal")).toBeInTheDocument();
    next();
    expect(screen.getByText("E:/USB")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Neben dem Bücherregal"));
    next();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Übernehmen/ }));
    });
    expect(api.setUserName).toHaveBeenCalledWith("Anna");
    expect(api.setBackupPath).toHaveBeenCalledWith(null);
    expect(app.setShelfPath).not.toHaveBeenCalled();
    expect(api.setTeamPath).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  it("warns about the program folder and takes its subfolder instead", async () => {
    api.shelfFolderSuggestion.mockImplementation(async (p) => (p === "C:/Folio-Portable" ? "C:/Folio-Portable/Bücherregal" : null));
    render(<SetupWizard initial={{ ...initial, shelf: "C:/Folio-Portable" }} onDone={vi.fn()} onCancel={vi.fn()} />);
    next();
    const note = await screen.findByRole("alert");
    expect(note.textContent).toContain("Programmordner von Folio");
    await act(async () => {
      fireEvent.click(within(note).getByRole("button", { name: /Unterordner „Bücherregal“ nehmen/ }));
    });
    expect(screen.getByText("C:/Folio-Portable/Bücherregal")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("at the first start, can wait for later or be turned off", () => {
    const onCancel = vi.fn();
    render(<SetupWizard initial={initial} firstRun onDone={vi.fn()} onCancel={onCancel} />);
    expect(screen.getByRole("heading", { name: "Willkommen bei Folio" })).toBeInTheDocument();
    const off = screen.getByRole("checkbox", { name: "Beim Start nicht mehr anzeigen" });
    expect(off).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Später" }));
    expect(onCancel).toHaveBeenLastCalledWith(false);
    fireEvent.click(off);
    fireEvent.click(screen.getByRole("button", { name: "Später" }));
    expect(onCancel).toHaveBeenLastCalledWith(true);
    expect(screen.queryByRole("button", { name: "Abbrechen" })).toBeNull();
  });

  it("can be cancelled", () => {
    const onCancel = vi.fn();
    render(<SetupWizard initial={initial} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    expect(onCancel).toHaveBeenCalled();
    expect(api.setUserName).not.toHaveBeenCalled();
  });
});
