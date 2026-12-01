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
vi.mock("../api/shelf", () => ({ myTasks: vi.fn(), completeTask: vi.fn() }));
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
