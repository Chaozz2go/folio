import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import type { Incident } from "../api/types";
import { IncidentBoard, monthFigures } from "./IncidentBoard";

vi.mock("../api/shelf", () => ({ listIncidents: vi.fn(), createIncident: vi.fn() }));
vi.mock("../state/AppState", () => ({ useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);

const inc = (n: number, status: string, priority: string, title: string, extra: Partial<Incident> = {}): Incident => ({
  pageId: `I/02 2026/0${n} INC-2026-000${n} ${title}.md`,
  number: `INC-2026-000${n}`,
  title,
  status,
  priority,
  systems: n === 3 ? "Exchange" : "VPN",
  start: "2026-12-01 14:02",
  resolved: "",
  lead: "Anna",
  tech: "",
  comms: "",
  followUps: [],
  ...extra,
});

const data = () => [
  inc(4, "abgeschlossen", "P4", "Drucker", { resolved: "2026-12-01 14:32" }),
  inc(3, "untersuchen", "P1", "Mail weg", {
    followUps: [
      { text: "Monitoring", owner: "Max", due: "01.01.2020" },
      { text: "Doku", owner: "", due: "" },
    ],
  }),
  inc(2, "nachbereitung", "P3", "Drucker 2", { resolved: "2026-12-01 15:02" }),
  inc(1, "beobachten", "P2", "VPN langsam", { resolved: "2026-12-01 16:02" }),
];

describe("IncidentBoard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    api.listIncidents.mockResolvedValue(data());
  });
  afterEach(cleanup);

  const show = async () => {
    const props = { bookId: "I", title: "Incidents", onOpen: vi.fn(), onCreated: vi.fn(), onError: vi.fn() };
    render(<IncidentBoard {...props} />);
    await act(async () => {});
    return props;
  };
  const column = (name: string) => within(screen.getByRole("region", { name }));

  it("shows a board by phase", async () => {
    const p = await show();
    expect(screen.getByText("1 Störung läuft, 1 davon P1.")).toBeInTheDocument();
    expect(column("Untersuchen").getByText("Mail weg")).toBeInTheDocument();
    expect(column("Beobachten").getByText("VPN langsam")).toBeInTheDocument();
    expect(column("Nachbereitung").getByText("Drucker 2")).toBeInTheDocument();
    expect(column("Abgeschlossen").getByText("Drucker")).toBeInTheDocument();
    fireEvent.click(column("Untersuchen").getByText("Mail weg"));
    expect(p.onOpen).toHaveBeenCalledWith("I/02 2026/03 INC-2026-0003 Mail weg.md");
  });

  it("filters the list", async () => {
    await show();
    fireEvent.click(screen.getByRole("radio", { name: /Liste/ }));
    const rows = () =>
      screen
        .queryAllByRole("row")
        .slice(1)
        .map((r) => within(r).getAllByRole("cell")[1].textContent);
    expect(rows()).toEqual(["Mail weg"]);
    fireEvent.click(screen.getByRole("radio", { name: /Behoben & Nachbereitung/ }));
    expect(rows()).toEqual(["Drucker 2", "VPN langsam"]);
    fireEvent.click(screen.getByRole("radio", { name: /Alle/ }));
    fireEvent.change(screen.getByLabelText("Priorität"), { target: { value: "P2" } });
    expect(rows()).toEqual(["VPN langsam"]);
    fireEvent.change(screen.getByLabelText("Priorität"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Incidents durchsuchen"), { target: { value: "exchange" } });
    expect(rows()).toEqual(["Mail weg"]);
    // the choice of view is kept
    cleanup();
    await show();
    expect(screen.getByRole("radio", { name: /Liste/ })).toHaveAttribute("aria-checked", "true");
  });

  it("lists open follow-ups, overdue first", async () => {
    const p = await show();
    const list = within(screen.getByRole("region", { name: "Offene Folgeaufgaben" }));
    const items = list.getAllByRole("listitem").map((li) => li.textContent);
    expect(items[0]).toMatch(/^Monitoring.*überfällig seit 01\.01\.2020/);
    expect(items[1]).toMatch(/^Doku/);
    fireEvent.click(list.getByText("Doku"));
    expect(p.onOpen).toHaveBeenCalledWith("I/02 2026/03 INC-2026-0003 Mail weg.md");
  });

  it("counts the month", () => {
    const f = monthFigures(data(), new Date(2026, 11, 15));
    expect(f).toEqual({ count: 4, p1: 1, avgFix: ((30 + 60 + 120) / 3) * 60_000, topSystem: "VPN (3)" });
    expect(monthFigures(data(), new Date(2027, 0, 1)).count).toBe(0);
  });

  it("opens a new incident", async () => {
    api.createIncident.mockResolvedValue("I/02 2026/05 INC-2026-0005 Server.md");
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
    expect(p.onCreated).toHaveBeenCalledWith("I/02 2026/05 INC-2026-0005 Server.md");
  });
});
