import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { IncidentBoard } from "./IncidentBoard";

vi.mock("../api/shelf", () => ({ listIncidents: vi.fn(), createIncident: vi.fn() }));
vi.mock("../state/AppState", () => ({ useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);

const inc = (n: number, status: string, priority: string, title: string) => ({
  pageId: `I/01 2026/0${n} INC-2026-000${n} ${title}.md`,
  number: `INC-2026-000${n}`,
  title,
  status,
  priority,
  systems: n === 3 ? "Exchange" : "VPN",
  start: "2026-12-01 14:02",
  end: "",
  owner: "Anna",
});

describe("IncidentBoard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.listIncidents.mockResolvedValue([
      inc(3, "offen", "P1", "Mail weg"),
      inc(2, "gelöst", "P3", "Drucker"),
      inc(1, "in Bearbeitung", "P2", "VPN langsam"),
    ]);
  });
  afterEach(cleanup);

  const show = async (extra = {}) => {
    const props = { bookId: "I", title: "Incidents", onOpen: vi.fn(), onCreated: vi.fn(), onError: vi.fn(), ...extra };
    render(<IncidentBoard {...props} />);
    await act(async () => {});
    return props;
  };
  const rows = () => screen.queryAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[1].textContent);

  it("shows the open incidents first and filters", async () => {
    const p = await show();
    expect(screen.getByText("2 offen, 1 davon P1.")).toBeInTheDocument();
    expect(rows()).toEqual(["Mail weg", "VPN langsam"]);
    fireEvent.click(screen.getByRole("radio", { name: /Gelöst/ }));
    expect(rows()).toEqual(["Drucker"]);
    fireEvent.click(screen.getByRole("radio", { name: /Alle/ }));
    fireEvent.change(screen.getByLabelText("Priorität"), { target: { value: "P2" } });
    expect(rows()).toEqual(["VPN langsam"]);
    fireEvent.change(screen.getByLabelText("Priorität"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Incidents durchsuchen"), { target: { value: "exchange" } });
    expect(rows()).toEqual(["Mail weg"]);
    fireEvent.click(screen.getByText("Mail weg"));
    expect(p.onOpen).toHaveBeenCalledWith("I/01 2026/03 INC-2026-0003 Mail weg.md");
  });

  it("opens a new incident", async () => {
    api.createIncident.mockResolvedValue("I/01 2026/04 INC-2026-0004 Server.md");
    const p = await show();
    fireEvent.click(screen.getByText("Neuer Incident"));
    const dialog = screen.getByRole("dialog", { name: "Neuer Incident" });
    fireEvent.change(within(dialog).getByLabelText("Titel"), { target: { value: "Server" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "P1" }));
    fireEvent.change(within(dialog).getByLabelText("Betroffene Systeme"), { target: { value: "SRV01" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Anlegen"));
    });
    expect(api.createIncident).toHaveBeenCalledWith("I", "Server", "P1", "SRV01");
    expect(p.onCreated).toHaveBeenCalledWith("I/01 2026/04 INC-2026-0004 Server.md");
  });
});
