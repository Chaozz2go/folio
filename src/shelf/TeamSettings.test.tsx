import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { TeamSettings } from "./TeamSettings";

const app = vi.hoisted(() => ({
  team: { userName: "chris", loginName: "chris", teamPath: null as string | null, teamReachable: false, area: "privat" },
  refreshTeam: vi.fn(),
}));
vi.mock("../api/shelf", () => ({ setUserName: vi.fn(), setTeamPath: vi.fn() }));
vi.mock("../state/AppState", () => ({ useApp: () => app }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
const api = vi.mocked(shelfApi);

describe("TeamSettings", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    app.refreshTeam.mockResolvedValue(undefined);
    app.team = { userName: "chris", loginName: "chris", teamPath: null, teamReachable: false, area: "privat" };
  });
  afterEach(cleanup);

  it("stores the name", async () => {
    api.setUserName.mockResolvedValue("Chris Müller");
    render(<TeamSettings />);
    const input = screen.getByLabelText("Dein Name");
    fireEvent.change(input, { target: { value: "Chris Müller" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(api.setUserName).toHaveBeenCalledWith("Chris Müller");
    expect(app.refreshTeam).toHaveBeenCalled();
    expect(screen.getByText("Name gespeichert.")).toBeInTheDocument();
  });

  it("sets up and removes the team folder, and reports errors", async () => {
    api.setTeamPath.mockRejectedValueOnce(new Error("Der Ordner X ist nicht erreichbar."));
    render(<TeamSettings />);
    fireEvent.change(screen.getByLabelText("Team-Ordner"), { target: { value: "X" } });
    await act(async () => {
      fireEvent.click(screen.getByText("Übernehmen"));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("nicht erreichbar");
    api.setTeamPath.mockResolvedValue(undefined);
    fireEvent.change(screen.getByLabelText("Team-Ordner"), { target: { value: "\\\\srv\\folio" } });
    await act(async () => {
      fireEvent.click(screen.getByText("Übernehmen"));
    });
    expect(api.setTeamPath).toHaveBeenLastCalledWith("\\\\srv\\folio");
    cleanup();
    app.team = { ...app.team, teamPath: "\\\\srv\\folio", teamReachable: false };
    render(<TeamSettings />);
    expect(screen.getByText(/gerade nicht erreichbar/)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByText("Trennen"));
    });
    expect(api.setTeamPath).toHaveBeenLastCalledWith(null);
  });
});
