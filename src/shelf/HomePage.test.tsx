import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import type { BookSummary, Incident, MyTask } from "../api/types";
import { HomePage, greeting } from "./HomePage";
import { rememberPage } from "../ui/recent";

const app = vi.hoisted(() => ({
  openBook: vi.fn(),
  openShelf: vi.fn(),
  switchArea: vi.fn(),
  requestLeave: vi.fn(),
  team: { userName: "Patrick Brunner", loginName: "pb", teamPath: "T", teamReachable: true, area: "privat" as "privat" | "team" },
}));
vi.mock("../api/shelf", () => ({
  myTasks: vi.fn(),
  completeTask: vi.fn(),
  listIncidents: vi.fn(),
  activityLog: vi.fn(),
  teamChanges: vi.fn(),
  fileUrl: (p: string) => p,
}));
vi.mock("../state/AppState", () => ({ useApp: () => app, useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);

const book = (id: string, extra: Partial<BookSummary> = {}): BookSummary => ({
  id,
  title: id,
  color: "#2f5d4a",
  cover: null,
  chapterCount: 1,
  pageCount: 3,
  regal: null,
  ...extra,
});
const incident = (number: string, extra: Partial<Incident> = {}): Incident => ({
  pageId: `Störungen/02 2026/${number}.md`,
  number,
  title: `Störung ${number}`,
  status: "untersuchen",
  priority: "P3",
  systems: "",
  start: "2026-12-03 08:00",
  resolved: "",
  lead: "",
  tech: "",
  comms: "",
  followUps: [],
  ...extra,
});
const task = (text: string, extra: Partial<MyTask> = {}): MyTask => ({
  area: "privat",
  pageId: `B/01 K/01 ${text}.md`,
  bookId: "B",
  bookTitle: "Handbuch",
  pageTitle: text,
  line: 2,
  text,
  due: "",
  mine: true,
  ...extra,
});

const onBookMenu = vi.fn();
const show = async (books: BookSummary[] = [book("Handbuch")]) => {
  const onNewBook = vi.fn();
  render(<HomePage books={books} shelfPath="/regal" onNewBook={onNewBook} onBookMenu={onBookMenu} />);
  await act(async () => {});
  return onNewBook;
};
const card = (name: string) => screen.getByRole("region", { name });

describe("HomePage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    app.team.area = "privat";
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.myTasks.mockResolvedValue([]);
    api.activityLog.mockResolvedValue([]);
    api.teamChanges.mockResolvedValue([]);
    api.listIncidents.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("greets by time of day and name", () => {
    expect(greeting(new Date(2026, 11, 3, 7))).toBe("Guten Morgen");
    expect(greeting(new Date(2026, 11, 3, 13))).toBe("Guten Tag");
    expect(greeting(new Date(2026, 11, 3, 20))).toBe("Guten Abend");
    expect(greeting(new Date(2026, 11, 3, 2))).toBe("Guten Abend");
  });

  it("hides empty cards on a new shelf, but greets and offers a new book", async () => {
    const onNewBook = await show([]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/Patrick!/);
    expect(screen.queryByRole("region")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Neues Buch" }));
    expect(onNewBook).toHaveBeenCalled();
  });

  it("continues reading one page per book, newest first", async () => {
    rememberPage("/regal", { pageId: "A/01 K/01 Alt.md", bookId: "A", title: "Alt", bookTitle: "Handbuch" });
    rememberPage("/regal", { pageId: "B/01 K/01 X.md", bookId: "B", title: "X", bookTitle: "Runbooks" });
    rememberPage("/regal", { pageId: "A/01 K/02 Neu.md", bookId: "A", title: "Neu", bookTitle: "Handbuch" });
    await show([book("A", { title: "Handbuch" }), book("B", { title: "Runbooks" })]);
    const items = within(card("Weiterlesen")).getAllByRole("button", { name: /Handbuch|Runbooks/ });
    expect(items.map((b) => b.textContent)).toEqual([expect.stringContaining("Neu"), expect.stringContaining("X")]);
    fireEvent.click(items[0]);
    expect(app.openBook).toHaveBeenCalledWith("A", "A/01 K/02 Neu.md");
  });

  it("lists my own last edits, each page once", async () => {
    const now = Date.now();
    api.activityLog.mockResolvedValue([
      { at: now - 1000, user: "Patrick Brunner", action: "geändert", target: "Allgemein/IT-Handbuch/03 PKI/01 Laufzeiten.md" },
      { at: now - 2000, user: "Lisa", action: "geändert", target: "Allgemein/IT-Handbuch/01 A/01 Fremd.md" },
      { at: now - 3000, user: "Patrick Brunner", action: "geändert", target: "Allgemein/IT-Handbuch/03 PKI/01 Laufzeiten.md" },
      { at: now - 4000, user: "Patrick Brunner", action: "gelöscht", target: "Allgemein/IT-Handbuch/03 PKI/02 Weg.md" },
      { at: now - 5000, user: "Patrick Brunner", action: "angelegt", target: "Allgemein/Runbooks/01 M/01 Zabbix.md" },
    ]);
    await show([book("Allgemein/IT-Handbuch"), book("Allgemein/Runbooks")]);
    const items = within(card("Zuletzt bearbeitet")).getAllByRole("button", { name: /Laufzeiten|Zabbix|Fremd|Weg/ });
    expect(items.map((b) => b.querySelector("strong")!.textContent)).toEqual(["Laufzeiten", "Zabbix"]);
    expect(items[0].textContent).toContain("IT-Handbuch › PKI");
    fireEvent.click(items[0]);
    expect(app.openBook).toHaveBeenCalledWith("Allgemein/IT-Handbuch", "Allgemein/IT-Handbuch/03 PKI/01 Laufzeiten.md");
    fireEvent.click(within(card("Zuletzt bearbeitet")).getByRole("button", { name: /Geänderte Bücher/ }));
    expect(app.openShelf).toHaveBeenCalledWith("recent");
  });

  it("ticks off a task and opens another", async () => {
    api.myTasks.mockResolvedValue([task("Runbook ergänzen"), task("Rechte prüfen")]);
    api.completeTask.mockResolvedValue(undefined as never);
    const changed = vi.fn();
    window.addEventListener("folio:tasks-changed", changed);
    await show();
    await act(async () => {
      fireEvent.click(within(card("Meine Aufgaben")).getByRole("checkbox", { name: "Runbook ergänzen erledigt" }));
    });
    expect(api.completeTask).toHaveBeenCalledWith(task("Runbook ergänzen"));
    expect(changed).toHaveBeenCalled();
    expect(within(card("Meine Aufgaben")).queryByText("Runbook ergänzen")).toBeNull();
    fireEvent.click(within(card("Meine Aufgaben")).getByRole("button", { name: /Rechte prüfen/ }));
    expect(app.openBook).toHaveBeenCalledWith("B", "B/01 K/01 Rechte prüfen.md");
    window.removeEventListener("folio:tasks-changed", changed);
  });

  it("shows open incidents of all incident books, worst first, and keeps going when one book fails", async () => {
    api.listIncidents.mockImplementation(async (id: string) => {
      if (id === "Kaputt") throw new Error("nicht lesbar");
      if (id === "Störungen")
        return [
          incident("INC-1", { priority: "P3" }),
          incident("INC-2", { priority: "P1" }),
          incident("INC-3", { status: "abgeschlossen", priority: "P1" }),
        ];
      return [incident("INC-9", { priority: "P2", status: "beobachten" })];
    });
    await show([
      book("Handbuch"),
      book("Störungen", { kind: "incident" }),
      book("Netz", { kind: "incident" }),
      book("Kaputt", { kind: "incident" }),
    ]);
    const items = within(await screen.findByRole("region", { name: "Aktive Incidents" })).getAllByRole("button", { name: /INC-/ });
    expect(items.map((b) => b.querySelector(".home-inc-no")!.textContent)).toEqual(["INC-2", "INC-9", "INC-1"]);
    expect(items[1].textContent).toContain("Beobachten");
    fireEvent.click(items[0]);
    expect(app.openBook).toHaveBeenCalledWith("Störungen", "Störungen/02 2026/INC-2.md");
  });

  it("shows no incident card without incident books, and team activity only in the team area", async () => {
    api.teamChanges.mockResolvedValue([
      { pageId: "T/01 K/01 CRL.md", bookId: "T", pageTitle: "CRL", user: "Lisa Meier", at: Date.now(), kind: "geändert" },
    ]);
    await show();
    expect(screen.queryByRole("region", { name: "Aktive Incidents" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Team-Aktivität" })).toBeNull();
    cleanup();
    app.team.area = "team";
    await show();
    const team = card("Team-Aktivität");
    expect(team.textContent).toContain("LM");
    expect(team.textContent).toContain("Lisa Meier hat „CRL“ geändert");
  });

  it("shows my books, favourites first, and no extra tile for a new one", async () => {
    const now = Date.now();
    const onNewBook = await show([
      book("Alt", { modified: now - 9e6 }),
      book("Neu", { modified: now }),
      book("Lieb", { favorite: true, modified: now - 9e7 }),
    ]);
    const shelf = card("Meine Bücher");
    const covers = within(shelf).getAllByRole("button", { name: /^(Alt|Neu|Lieb)$/ });
    expect(covers.map((b) => b.getAttribute("aria-label"))).toEqual(["Lieb", "Neu", "Alt"]);
    fireEvent.click(covers[1]);
    expect(app.openBook).toHaveBeenCalledWith("Neu");
    // A new book is the quiet action next to the greeting, not a tile among the books.
    expect(within(shelf).queryByRole("button", { name: "Buch anlegen" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Neues Buch" }));
    expect(onNewBook).toHaveBeenCalled();
  });

  it("leaves out last edits of pages or books that are gone, and still links to the changed books", async () => {
    const now = Date.now();
    api.activityLog.mockResolvedValue([
      { at: now - 500, user: "Patrick Brunner", action: "gelöscht", target: "Handbuch/01 K/02 Weg.md" },
      { at: now - 1000, user: "Patrick Brunner", action: "geändert", target: "Handbuch/01 K/02 Weg.md" },
      { at: now - 2000, user: "Patrick Brunner", action: "geändert", target: "Alt/01 K/01 Vorher.md" },
      { at: now - 3000, user: "Patrick Brunner", action: "geändert", target: "Handbuch/01 K/01 Da.md" },
    ]);
    await show();
    const card = screen.getByRole("region", { name: "Zuletzt bearbeitet" });
    expect(
      within(card)
        .getAllByRole("button")
        .map((b) => b.querySelector("strong")?.textContent ?? b.textContent),
    ).toEqual([expect.stringMatching(/Geänderte Bücher/), "Da"]);
    cleanup();
    api.activityLog.mockResolvedValue([]);
    await show();
    // nothing of mine lately: the card stays as the way to the changed books
    const empty = screen.getByRole("region", { name: "Zuletzt bearbeitet" });
    expect(empty.textContent).toContain("In den letzten 7 Tagen");
  });

  it("ticks a task off once only, and unticks it when that fails", async () => {
    let done!: () => void;
    api.myTasks.mockResolvedValue([task("Eins")]);
    api.completeTask.mockReturnValueOnce(new Promise<void>((r) => (done = r)) as never);
    await show();
    const box = within(card("Meine Aufgaben")).getByRole("checkbox", { name: "Eins erledigt" });
    fireEvent.click(box);
    fireEvent.click(box);
    expect(api.completeTask).toHaveBeenCalledTimes(1);
    await act(async () => done());
    cleanup();
    api.completeTask.mockRejectedValueOnce(new Error("Anna bearbeitet die Seite gerade"));
    await show();
    const again = within(card("Meine Aufgaben")).getByRole("checkbox", { name: "Eins erledigt" });
    await act(async () => {
      fireEvent.click(again);
    });
    expect(again).not.toBeChecked();
    expect(screen.getByRole("alert").textContent).toContain("Anna");
  });

  it("puts incidents without (a known) priority or start after the others", async () => {
    api.listIncidents.mockResolvedValue([
      incident("INC-1", { priority: "" }),
      incident("INC-2", { priority: "P4", start: "" }),
      incident("INC-3", { priority: "p2" }),
    ]);
    await show([book("Störungen", { kind: "incident" })]);
    const items = within(await screen.findByRole("region", { name: "Aktive Incidents" })).getAllByRole("button", { name: /INC-/ });
    expect(items.map((b) => b.querySelector(".home-inc-no")!.textContent)).toEqual(["INC-3", "INC-2", "INC-1"]);
  });

  it("names comments as comments and books by their present title", async () => {
    rememberPage("/regal", { pageId: "A/01 K/01 S.md", bookId: "A", title: "S", bookTitle: "Alter Name" });
    app.team.area = "team";
    api.teamChanges.mockResolvedValue([
      { pageId: "A/01 K/01 S.md", bookId: "A", pageTitle: "S", user: "Lisa", at: Date.now(), kind: "kommentiert" },
    ]);
    await show([book("A", { title: "Neuer Name" })]);
    expect(card("Weiterlesen").textContent).toContain("Neuer Name");
    expect(card("Team-Aktivität").textContent).toContain("Lisa hat „S“ kommentiert");
  });

  it("has the book menu on right click and opens a book in a new tab with Ctrl or the middle button", async () => {
    await show([book("Handbuch"), book("Runbooks")]);
    const cover = within(card("Meine Bücher")).getByRole("button", { name: "Runbooks" });
    fireEvent.contextMenu(cover, { clientX: 40, clientY: 60 });
    expect(onBookMenu).toHaveBeenCalledWith(expect.objectContaining({ id: "Runbooks" }), 40, 60);
    fireEvent.click(cover, { ctrlKey: true });
    expect(app.openBook).toHaveBeenLastCalledWith("Runbooks", null, { newTab: true });
    fireEvent(cover, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(app.openBook).toHaveBeenCalledTimes(2);
  });
});
