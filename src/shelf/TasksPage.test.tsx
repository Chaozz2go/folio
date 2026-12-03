import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import type { MyTask } from "../api/types";
import { TasksPage, groupOf } from "./TasksPage";

const app = vi.hoisted(() => ({
  openBook: vi.fn(),
  switchArea: vi.fn(),
  requestLeave: vi.fn(),
  team: { userName: "Chris", loginName: "chris", teamPath: "T", teamReachable: true, area: "privat" },
}));
vi.mock("../api/shelf", () => ({ myTasks: vi.fn(), completeTask: vi.fn(), myMentions: vi.fn() }));
vi.mock("../state/AppState", () => ({ useApp: () => app, useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);

const today = new Date();
const fmt = (d: Date) => `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
const inDays = (n: number) => fmt(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));
const task = (text: string, due: string, extra: Partial<MyTask> = {}): MyTask => ({
  area: "privat",
  pageId: `B/01 K/01 ${text}.md`,
  bookId: "B",
  bookTitle: "Notizen",
  pageTitle: text,
  line: 2,
  text,
  due,
  mine: true,
  ...extra,
});

describe("TasksPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    api.myMentions.mockResolvedValue([]);
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.myTasks.mockResolvedValue([
      task("Später", inDays(30)),
      task("Zu spät", inDays(-2)),
      task("Heute", inDays(0)),
      task("Woche", inDays(3)),
      task("Irgendwann", ""),
      task("Team-Sache", inDays(1), { area: "team", bookId: "T", bookTitle: "Incidents" }),
    ]);
  });
  afterEach(cleanup);

  it("groups by due date", async () => {
    render(<TasksPage onError={vi.fn()} />);
    await act(async () => {});
    const groups = screen.getAllByRole("region").map((r) => [r.getAttribute("aria-label"), within(r).getAllByRole("listitem").length]);
    expect(groups).toEqual([
      ["Überfällig", 1],
      ["Heute", 1],
      ["Nächste 7 Tage", 2],
      ["Später", 1],
      ["Ohne Datum", 1],
    ]);
    expect(groupOf(task("x", "01.01.2000"))).toBe("late");
  });

  it("ticks a task off and opens its page, in the other area if needed", async () => {
    api.completeTask.mockResolvedValue(undefined);
    app.switchArea.mockResolvedValue(undefined);
    render(<TasksPage onError={vi.fn()} />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByLabelText("„Heute“ erledigt"));
    });
    expect(api.completeTask).toHaveBeenCalledWith(expect.objectContaining({ pageId: "B/01 K/01 Heute.md", line: 2, text: "Heute" }));
    expect(screen.queryByText("Heute", { selector: ".task-text span" })).toBeNull();
    fireEvent.click(screen.getByText("Irgendwann"));
    expect(app.openBook).toHaveBeenCalledWith("B", "B/01 K/01 Irgendwann.md");
    await act(async () => {
      fireEvent.click(screen.getByText("Team-Sache"));
    });
    expect(app.switchArea).toHaveBeenCalledWith("team");
    expect(app.openBook).toHaveBeenLastCalledWith("T", "B/01 K/01 Team-Sache.md");
  });
});

describe("mentions in Meine Aufgaben", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.myTasks.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("lists where someone mentions me, opens it, and drops it once seen", async () => {
    api.myMentions.mockResolvedValue([
      { area: "privat", pageId: "IT/01 K/01 Netz.md", bookId: "IT", bookTitle: "IT", pageTitle: "Netz", line: 2, text: "@Chris schau dir den Router an", comment: null, by: "", at: 0 },
      { area: "privat", pageId: "IT/01 K/01 Netz.md", bookId: "IT", bookTitle: "IT", pageTitle: "Netz", line: 0, text: "@Chris passt das?", comment: "c1", by: "Anna", at: 1 },
    ]);
    render(<TasksPage onError={vi.fn()} />);
    const list = await screen.findByRole("region", { name: "Erwähnungen" });
    expect(within(list).getByText("@Chris schau dir den Router an")).toBeInTheDocument();
    expect(within(list).getByText(/Kommentar von Anna/)).toBeInTheDocument();
    fireEvent.click(within(list).getByText("@Chris schau dir den Router an"));
    expect(app.openBook).toHaveBeenCalledWith("IT", "IT/01 K/01 Netz.md");
    fireEvent.click(within(list).getAllByRole("button", { name: "Gesehen" })[0]);
    expect(within(list).queryByText("@Chris schau dir den Router an")).toBeNull();
    expect(within(list).getByText("@Chris passt das?")).toBeInTheDocument();
  });

  it("marks them all as seen at once", async () => {
    api.myMentions.mockResolvedValue([
      { area: "privat", pageId: "IT/01 K/01 Netz.md", bookId: "IT", bookTitle: "IT", pageTitle: "Netz", line: 2, text: "@Chris eins", comment: null, by: "", at: 0 },
      { area: "privat", pageId: "IT/01 K/01 Netz.md", bookId: "IT", bookTitle: "IT", pageTitle: "Netz", line: 5, text: "@Chris eins", comment: null, by: "", at: 0 },
      { area: "team", pageId: "T/01 K/01 X.md", bookId: "T", bookTitle: "T", pageTitle: "X", line: 1, text: "@Chris zwei", comment: null, by: "", at: 0 },
    ]);
    render(<TasksPage onError={vi.fn()} />);
    const list = await screen.findByRole("region", { name: "Erwähnungen" });
    fireEvent.click(within(list).getByRole("button", { name: "Alle gesehen" }));
    expect(screen.queryByRole("region", { name: "Erwähnungen" })).toBeNull();
  });
});
