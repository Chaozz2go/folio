import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import type { BookSummary, Incident, Runbook } from "../api/types";
import { IncidentsOverview } from "./IncidentsOverview";
import { stamp } from "./incident";

const app = vi.hoisted(() => ({ openBook: vi.fn(), requestLeave: vi.fn() }));
vi.mock("../api/shelf", () => ({ listIncidents: vi.fn(), readPage: vi.fn(), listRunbooks: vi.fn(), createIncident: vi.fn() }));
vi.mock("../state/AppState", () => ({ useApp: () => app, useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);

const ago = (h: number) => stamp(new Date(Date.now() - h * 3_600_000));
const book = (id: string): BookSummary => ({
  id,
  title: id,
  color: "#9b3b34",
  cover: null,
  chapterCount: 2,
  pageCount: 5,
  regal: null,
  kind: "incident",
});
const inc = (number: string, extra: Partial<Incident> = {}): Incident => ({
  pageId: `Störungen/02 2026/${number}.md`,
  number,
  title: `Störung ${number}`,
  status: "untersuchen",
  priority: "P3",
  systems: "",
  start: ago(2),
  resolved: "",
  lead: "",
  tech: "",
  comms: "",
  followUps: [],
  ...extra,
});
const runbook = (title: string, systems: string[]): Runbook => ({
  pageId: `Runbooks/01 Betrieb/${title}.md`,
  title,
  systems,
  owner: "",
  checked: "",
  checkedIn: "",
  uses: 0,
});

const onNewBook = vi.fn();
const show = async (books = [book("Störungen")]) => {
  render(<IncidentsOverview books={books} onNewBook={onNewBook} />);
  await act(async () => {});
};
const kpi = (label: string) => screen.getByRole("group", { name: label });
const rows = () =>
  within(screen.getByRole("table", { name: "Offene Incidents" }))
    .getAllByRole("row")
    .slice(1);
const numbers = () => rows().map((r) => r.querySelector("td")!.textContent);

describe("IncidentsOverview", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.readPage.mockResolvedValue("");
    api.listRunbooks.mockResolvedValue([]);
    api.listIncidents.mockResolvedValue([
      inc("INC-1", { priority: "P1", start: ago(30), lead: "Lisa M.", systems: "DB-Cluster" }),
      inc("INC-2", { priority: "P2", start: ago(3) }),
      inc("INC-3", { status: "beobachten", resolved: ago(1) }),
      inc("INC-4", { status: "nachbereitung", resolved: ago(24 * 9) }),
      inc("INC-5", { status: "abgeschlossen", resolved: ago(24 * 2) }),
      inc("INC-6", { priority: "", start: "" }),
    ]);
  });
  afterEach(cleanup);

  it("counts what is going on from real data", async () => {
    await show();
    expect(kpi("Aktiv").textContent).toContain("3");
    expect(kpi("Aktiv").textContent).toContain("+1 seit 24 h");
    expect(kpi("Beobachten & Nachbereitung").textContent).toContain("2");
    expect(kpi("Behoben (7 Tage)").textContent).toContain("2");
    expect(kpi("Längste Störung").textContent).toMatch(/1 Tag/);
    expect(kpi("Längste Störung").textContent).toContain("INC-1");
    // open ones, worst first; without priority last
    expect(numbers()).toEqual(["INC-1", "INC-2", "INC-3", "INC-4", "INC-6"]);
    const prio = screen.getByRole("list", { name: "Nach Priorität" });
    expect(within(prio).getByText("P1").closest("li")!.textContent).toContain("1");
    expect(screen.getByRole("img", { name: "Status: 3 Untersuchen, 1 Beobachten, 1 Nachbereitung, 1 Abgeschlossen" })).toBeInTheDocument();
  });

  it("leaves the charts away while there are only a few incidents", async () => {
    api.listIncidents.mockResolvedValue([inc("INC-1", { priority: "P1" }), inc("INC-2", { priority: "P2" })]);
    await show();
    expect(numbers()).toEqual(["INC-1", "INC-2"]);
    expect(screen.queryByRole("list", { name: "Nach Priorität" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Status-Übersicht" })).not.toBeInTheDocument();
  });

  it("filters and searches the open incidents", async () => {
    await show();
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "untersuchen" } });
    expect(numbers()).toEqual(["INC-1", "INC-2", "INC-6"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Priorität" }), { target: { value: "P2" } });
    expect(numbers()).toEqual(["INC-2"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Priorität" }), { target: { value: "" } });
    fireEvent.change(screen.getByRole("searchbox", { name: "Incident suchen" }), { target: { value: "db-cluster" } });
    expect(numbers()).toEqual(["INC-1"]);
  });

  it("shows the timeline of the chosen one and opens it", async () => {
    api.readPage.mockImplementation(async (id: string) =>
      id.endsWith("INC-2.md")
        ? "---\nstatus: untersuchen\n---\n# X\n\n## Zeitlinie\n\n- 03.12. 09:24 Lisa: Incident erstellt\n- 03.12. 09:31 Tom · Maßnahme: Erste Analyse\n- 03.12. 09:40 Tom · ausgeblendet: intern\n\n## Ursache\n"
        : "",
    );
    await show();
    fireEvent.click(rows()[1]);
    const card = await screen.findByRole("region", { name: "Timeline INC-2" });
    expect(await within(card).findByText("Erste Analyse")).toBeInTheDocument();
    expect(within(card).getByText("Incident erstellt")).toBeInTheDocument();
    expect(card.textContent).toContain("Tom · Maßnahme");
    expect(within(card).queryByText("intern")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: /Zum Incident/ }));
    expect(app.openBook).toHaveBeenCalledWith("Störungen", "Störungen/02 2026/INC-2.md");
    fireEvent.doubleClick(rows()[0]);
    expect(app.openBook).toHaveBeenLastCalledWith("Störungen", "Störungen/02 2026/INC-1.md");
  });

  it("lists runbooks for the affected systems first", async () => {
    api.listRunbooks.mockResolvedValue([runbook("Drucker", ["Druckdienst"]), runbook("DB-Cluster Störung", ["DB-Cluster"])]);
    await show();
    const card = screen.getByRole("region", { name: "Passende Runbooks" });
    const items = within(card).getAllByRole("button", { name: /Drucker|DB-Cluster/ });
    expect(items[0].textContent).toContain("DB-Cluster Störung");
    fireEvent.click(items[0]);
    expect(app.openBook).toHaveBeenCalledWith("Runbooks", "Runbooks/01 Betrieb/DB-Cluster Störung.md");
  });

  it("creates an incident in the chosen book", async () => {
    api.createIncident.mockResolvedValue("Netz/02 2026/01 INC-2026-0001 VPN.md" as never);
    await show([book("Störungen"), book("Netz")]);
    fireEvent.click(screen.getByRole("button", { name: "Incident erstellen" }));
    const dialog = screen.getByRole("dialog", { name: "Neuer Incident" });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Incident-Buch" }), { target: { value: "Netz" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Titel" }), { target: { value: "VPN" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Anlegen" }));
    });
    expect(api.createIncident).toHaveBeenCalledWith("Netz", "VPN", "P3", "");
    expect(app.openBook).toHaveBeenCalledWith("Netz", "Netz/02 2026/01 INC-2026-0001 VPN.md");
  });

  it("keeps the others when one book fails, and says which", async () => {
    api.listIncidents.mockImplementation(async (id: string) => {
      if (id === "Kaputt") throw new Error("nicht lesbar");
      return [inc("INC-1")];
    });
    await show([book("Störungen"), book("Kaputt")]);
    expect(numbers()).toEqual(["INC-1"]);
    expect(screen.getByRole("alert").textContent).toContain("Kaputt");
  });

  it("gives no all-clear while loading or when no book can be read", async () => {
    let answer!: (l: Incident[]) => void;
    api.listIncidents.mockReturnValue(new Promise((r) => (answer = r)) as never);
    render(<IncidentsOverview books={[book("Störungen")]} onNewBook={onNewBook} />);
    expect(kpi("Aktiv").textContent).toContain("–");
    expect(screen.queryByText(/Keine offenen Incidents/)).toBeNull();
    expect(screen.getByText(/Lädt/)).toBeInTheDocument();
    await act(async () => answer([]));
    expect(screen.getByText(/Keine offenen Incidents/)).toBeInTheDocument();
    cleanup();
    api.listIncidents.mockRejectedValue(new Error("weg"));
    await show([book("A"), book("B")]);
    expect(kpi("Aktiv").textContent).toContain("–");
    expect(screen.queryByText(/Keine offenen Incidents/)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/Kein Incident-Buch ließ sich lesen/);
    expect(screen.getByRole("alert").textContent).not.toMatch(/übrigen/);
  });

  it("says when the timeline cannot be read, and keeps names with underscores", async () => {
    api.readPage.mockImplementation(async (id: string) => {
      if (id.endsWith("INC-2.md")) throw new Error("gesperrt");
      return "## Zeitlinie\n\n- 03.12. 09:24 Lisa: Dienst srv\\_mail\\_01 und app_db neu gestartet, **sofort**\n";
    });
    await show();
    const first = await screen.findByRole("region", { name: "Timeline INC-1" });
    expect(await within(first).findByText("Dienst srv_mail_01 und app_db neu gestartet, sofort")).toBeInTheDocument();
    fireEvent.click(rows()[1]);
    const card = await screen.findByRole("region", { name: "Timeline INC-2" });
    expect(await within(card).findByText(/ließ sich nicht lesen/)).toBeInTheDocument();
  });

  it("chooses with the keyboard: focus shows the timeline, arrows move, Enter opens", async () => {
    await show();
    const [r1, r2] = rows();
    act(() => r2.focus());
    expect(await screen.findByRole("region", { name: "Timeline INC-2" })).toBeInTheDocument();
    expect(r2).toHaveAttribute("aria-current", "true");
    fireEvent.keyDown(r2, { key: "ArrowUp" });
    expect(document.activeElement).toBe(r1);
    fireEvent.keyDown(r1, { key: "Enter" });
    expect(app.openBook).toHaveBeenCalledWith("Störungen", "Störungen/02 2026/INC-1.md");
  });

  it("treats a missing priority as P3 (like the board), and the shown one follows the filter", async () => {
    await show();
    const prio = screen.getByRole("list", { name: "Nach Priorität" });
    expect(within(prio).getByText("P3").closest("li")!.textContent).toContain("3");
    const last = rows()[4];
    expect(last.textContent).toContain("P3");
    fireEvent.click(rows()[1]);
    fireEvent.change(screen.getByRole("combobox", { name: "Priorität" }), { target: { value: "P1" } });
    expect(screen.getByRole("region", { name: "Timeline INC-1" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Incident suchen" }), { target: { value: "gibtsnicht" } });
    expect(screen.getByText(/Kein offener Incident passt/)).toBeInTheDocument();
  });

  it("leads to each incident book's board and to a new incident book", async () => {
    await show([book("Störungen"), book("Netz")]);
    const boards = screen.getByRole("navigation", { name: "Incident-Bücher" });
    fireEvent.click(within(boards).getByRole("button", { name: "Netz" }));
    expect(app.openBook).toHaveBeenCalledWith("Netz");
    fireEvent.click(within(boards).getByRole("button", { name: /Neues Incident-Buch/ }));
    expect(onNewBook).toHaveBeenCalled();
  });

  it("shows the date in the timeline where the day changes", async () => {
    api.readPage.mockResolvedValue(
      "## Zeitlinie\n\n- 02.12. 22:10 Lisa: Störung gemeldet\n- 02.12. 23:40 Tom: Neustart\n- 03.12. 00:15 Tom: Wieder da\n- 03.12. 08:00 Lisa: Nachkontrolle\n",
    );
    await show();
    const card = await screen.findByRole("region", { name: "Timeline INC-1" });
    await within(card).findByText("Nachkontrolle");
    expect(Array.from(card.querySelectorAll("time")).map((t) => t.textContent)).toEqual(["02.12. 22:10", "23:40", "03.12. 00:15", "08:00"]);
  });
});
