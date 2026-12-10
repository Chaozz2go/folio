import { takeComment } from "../comments/openComment";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import type { MyTask } from "../api/types";
import { TasksPage, friendlyDue, groupOf } from "./TasksPage";

const app = vi.hoisted(() => ({
  openBook: vi.fn(),
  switchArea: vi.fn(),
  requestLeave: vi.fn(),
  team: { userName: "Chris", loginName: "chris", teamPath: "T", teamReachable: true, area: "privat" },
}));
vi.mock("../api/shelf", () => ({
  myTasks: vi.fn(),
  completeTask: vi.fn(),
  myMentions: vi.fn(),
  addTask: vi.fn(),
  finishMention: vi.fn(),
  teamMembers: vi.fn(),
  doneTasks: vi.fn(),
  readPage: vi.fn(),
  reopenDone: vi.fn(),
  forgetDone: vi.fn(),
  reviewPages: vi.fn(() => Promise.resolve([])),
  markReviewed: vi.fn(),
}));
vi.mock("../state/AppState", () => ({ useApp: () => app, useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);
const jump = vi.hoisted(() => vi.fn());
vi.mock("../search/jump", () => ({ requestJump: jump }));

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
    // … right at the task's line.
    await act(async () => {});
    expect(jump).toHaveBeenCalledWith("B/01 K/01 Irgendwann.md", "Irgendwann", 0);
    await act(async () => {
      fireEvent.click(screen.getByText("Team-Sache"));
    });
    expect(app.switchArea).toHaveBeenCalledWith("team");
    expect(app.openBook).toHaveBeenLastCalledWith("T", "B/01 K/01 Team-Sache.md");
  });
});

describe("jumping to the right one of equal tasks", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.myMentions.mockResolvedValue([]);
    api.doneTasks.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("counts the equal lines above it in the page", async () => {
    api.myTasks.mockResolvedValue([task("Logs sichern", "", { pageId: "B/01 K/01 S.md", line: 4 })]);
    api.readPage.mockResolvedValue("## A\n- [x] Logs sichern\n\n## B\n- [ ] Logs sichern\n");
    render(<TasksPage onError={vi.fn()} />);
    fireEvent.click(await screen.findByText("Logs sichern"));
    await act(async () => {});
    expect(jump).toHaveBeenCalledWith("B/01 K/01 S.md", "Logs sichern", 1);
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
      {
        area: "privat",
        pageId: "IT/01 K/01 Netz.md",
        bookId: "IT",
        bookTitle: "IT",
        pageTitle: "Netz",
        line: 2,
        text: "@Chris schau dir den Router an",
        comment: null,
        by: "",
        at: 0,
      },
      {
        area: "privat",
        pageId: "IT/01 K/01 Netz.md",
        bookId: "IT",
        bookTitle: "IT",
        pageTitle: "Netz",
        line: 0,
        text: "@Chris passt das?",
        comment: "c1",
        by: "Anna",
        at: 1,
      },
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
    // A question in a comment opens the page at that comment, to answer it.
    fireEvent.click(within(list).getByText("@Chris passt das?"));
    expect(takeComment("IT/01 K/01 Netz.md")).toBe("c1");
  });

  it("marks them all as seen at once", async () => {
    api.myMentions.mockResolvedValue([
      {
        area: "privat",
        pageId: "IT/01 K/01 Netz.md",
        bookId: "IT",
        bookTitle: "IT",
        pageTitle: "Netz",
        line: 2,
        text: "@Chris eins",
        comment: null,
        by: "",
        at: 0,
      },
      {
        area: "privat",
        pageId: "IT/01 K/01 Netz.md",
        bookId: "IT",
        bookTitle: "IT",
        pageTitle: "Netz",
        line: 5,
        text: "@Chris eins",
        comment: null,
        by: "",
        at: 0,
      },
      {
        area: "team",
        pageId: "T/01 K/01 X.md",
        bookId: "T",
        bookTitle: "T",
        pageTitle: "X",
        line: 1,
        text: "@Chris zwei",
        comment: null,
        by: "",
        at: 0,
      },
    ]);
    render(<TasksPage onError={vi.fn()} />);
    const list = await screen.findByRole("region", { name: "Erwähnungen" });
    fireEvent.click(within(list).getByRole("button", { name: "Alle gesehen" }));
    expect(screen.queryByRole("region", { name: "Erwähnungen" })).toBeNull();
  });

  it("makes a task right here, without picking a book", async () => {
    api.addTask.mockResolvedValue("Eingang/01 Aufgaben/01 Aufgaben.md");
    api.teamMembers.mockResolvedValue(["Anna Müller"]);
    render(<TasksPage onError={vi.fn()} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: /Neue Aufgabe/ }));
    const dialog = screen.getByRole("dialog", { name: "Neue Aufgabe" });
    fireEvent.change(within(dialog).getByLabelText("Aufgabe"), { target: { value: "Toner bestellen" } });
    fireEvent.change(within(dialog).getByLabelText("Wiederholen"), { target: { value: "monatlich" } });
    api.myTasks.mockClear();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Aufgabe anlegen" })));
    expect(api.addTask).toHaveBeenCalledWith("privat", "Toner bestellen @Chris monatlich");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.myTasks).toHaveBeenCalled();
  });

  it("shows which tasks come back", async () => {
    api.myTasks.mockResolvedValue([task("Band wechseln @Chris jeden Montag bis 07.12.2099", "07.12.2099")]);
    render(<TasksPage onError={vi.fn()} />);
    await screen.findAllByText(/Band wechseln/);
    expect(screen.getByTitle("Kommt nach dem Abhaken wieder: jeden Montag")).toBeInTheDocument();
  });

  it("lets a line that mentions me go once it is done", async () => {
    const m = {
      area: "privat" as const,
      pageId: "B/01 K/01 S.md",
      bookId: "B",
      bookTitle: "Notizen",
      pageTitle: "S",
      line: 4,
      text: "@Chris mach das bitte",
      comment: null,
      by: "",
      at: 0,
      removable: true,
    };
    api.myMentions.mockResolvedValue([m, { ...m, line: 0, text: "Kommentar @Chris", comment: "c1", by: "Anna", removable: false }]);
    api.finishMention.mockResolvedValue(undefined);
    render(<TasksPage onError={vi.fn()} />);
    const row = (await screen.findByText("@Chris mach das bitte")).closest("li")!;
    await act(async () => fireEvent.click(within(row).getByRole("checkbox", { name: "„@Chris mach das bitte“ erledigt" })));
    expect(api.finishMention).toHaveBeenCalledWith(m);
    expect(screen.queryByText("@Chris mach das bitte")).toBeNull();
    // A comment is only seen, not taken out.
    const comment = screen.getByText("Kommentar @Chris").closest("li")!;
    expect(within(comment).queryByRole("checkbox")).toBeNull();
  });
});

describe("Erledigt in Meine Aufgaben", () => {
  const done = (id: string, text: string, extra: object = {}) => ({
    area: "privat" as const,
    id,
    bookId: "B",
    pageId: "B/01 K/01 S.md",
    bookTitle: "Netz",
    pageTitle: "Router",
    text,
    line: `- [ ] ${text}`,
    at: 2,
    before: null,
    removed: true,
    recurring: false,
    done: new Date(2026, 11, 5, 14, 20).getTime(),
    ...extra,
  });
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.myTasks.mockResolvedValue([]);
    api.myMentions.mockResolvedValue([]);
    api.doneTasks.mockResolvedValue([done("2", "@Chris Drucker tauschen"), done("1", "Backup prüfen", { recurring: true })]);
  });
  afterEach(cleanup);

  it("lists what was ticked off, newest first, struck through, folded away at first", async () => {
    render(<TasksPage onError={vi.fn()} />);
    const head = await screen.findByRole("button", { name: /Erledigt \(2\)/ });
    expect(head).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(head);
    const list = screen.getByRole("list", { name: "Erledigt" });
    const items = within(list).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("@Chris Drucker tauschen");
    expect(items[0]).toHaveTextContent("05.12. 14:20");
    expect(items[0].querySelector("s, del, .task-done-text")).not.toBeNull();
    // A recurring one is open again already: it does not come back.
    expect(within(items[1]).queryByRole("button", { name: "Wieder öffnen" })).toBeNull();
  });

  it("opens a task again, and takes entries off the list", async () => {
    api.reopenDone.mockResolvedValue(undefined);
    api.forgetDone.mockResolvedValue(undefined);
    render(<TasksPage onError={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Erledigt \(2\)/ }));
    const list = screen.getByRole("list", { name: "Erledigt" });
    api.doneTasks.mockResolvedValue([done("1", "Backup prüfen", { recurring: true })]);
    await act(async () => {
      fireEvent.click(within(list).getAllByRole("button", { name: "Wieder öffnen" })[0]);
    });
    expect(api.reopenDone).toHaveBeenCalledWith("privat", "2");
    expect(api.myTasks).toHaveBeenCalledTimes(2);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Liste leeren" }));
    });
    expect(api.forgetDone).toHaveBeenLastCalledWith(null, null);
    expect(screen.queryByRole("button", { name: /Erledigt/ })).toBeNull();
  });

  it("takes a single entry off the list", async () => {
    api.forgetDone.mockResolvedValue(undefined);
    render(<TasksPage onError={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Erledigt \(2\)/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "„Backup prüfen“ aus der Liste nehmen" }));
    });
    expect(api.forgetDone).toHaveBeenCalledWith("privat", "1");
    expect(screen.getByRole("button", { name: /Erledigt \(1\)/ })).toBeInTheDocument();
  });
});

describe("friendlyDue", () => {
  // Thursday, 10 December 2026
  const today = new Date(2026, 11, 10, 15, 0);
  it("says today, tomorrow and yesterday", () => {
    expect(friendlyDue("10.12.2026", today)).toBe("Heute");
    expect(friendlyDue("11.12.2026", today)).toBe("Morgen");
    expect(friendlyDue("09.12.2026", today)).toBe("Gestern");
  });
  it("names the weekday within the coming week", () => {
    expect(friendlyDue("12.12.2026", today)).toBe("Samstag");
    expect(friendlyDue("16.12.2026", today)).toBe("Mittwoch");
  });
  it("gives day and month further out, the year only when it differs", () => {
    expect(friendlyDue("17.12.2026", today)).toBe("17. Dez.");
    expect(friendlyDue("03.12.2026", today)).toBe("3. Dez.");
    expect(friendlyDue("05.01.2027", today)).toBe("5. Jan. 2027");
  });
  it("leaves text it cannot read as it is", () => {
    expect(friendlyDue("bald", today)).toBe("bald");
  });
});

describe("pages to check in Meine Aufgaben", () => {
  const ymd = (n: number) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const review = (pageTitle: string, due: string, mine = true) => ({
    area: "team" as const,
    pageId: `IT/01 K/${pageTitle}.md`,
    bookId: "IT",
    bookTitle: "IT-Handbuch",
    pageTitle,
    due,
    months: 6,
    owner: mine ? "Chris" : "Anna",
    checked: "",
    checkedBy: "",
    mine,
  });
  beforeEach(() => {
    vi.resetAllMocks();
    api.myTasks.mockResolvedValue([]);
    api.myMentions.mockResolvedValue([]);
    api.doneTasks.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("lists my due pages and moves one on when it is checked", async () => {
    // Once checked, the page is due again in half a year: it stays, with its new date.
    api.reviewPages.mockResolvedValue([review("VPN", ymd(180))]);
    api.reviewPages.mockResolvedValueOnce([review("VPN", ymd(-3)), review("Drucker", ymd(-1), false)]);
    api.markReviewed.mockResolvedValue(undefined);
    render(<TasksPage onError={vi.fn()} />);
    const section = await screen.findByRole("region", { name: "Seiten prüfen" });
    expect(within(section).getByText("VPN")).toBeInTheDocument();
    expect(within(section).getByText("seit 3 Tagen fällig")).toBeInTheDocument();
    expect(within(section).queryByText("Drucker")).toBeNull();
    await act(async () => {
      fireEvent.click(within(section).getByRole("button", { name: "Geprüft" }));
    });
    expect(api.markReviewed).toHaveBeenCalledWith("team", "IT/01 K/VPN.md");
    const after = await screen.findByRole("region", { name: "Seiten prüfen" });
    expect(await within(after).findByText(/^fällig am /)).toBeInTheDocument();
    expect(within(after).queryByRole("button", { name: "Geprüft" })).toBeNull();
  });

  it("shows a page as soon as it gets a Prüfdatum, with its date", async () => {
    const due = ymd(90);
    api.reviewPages.mockResolvedValue([review("WLAN", due), review("Drucker", ymd(30), false)]);
    render(<TasksPage onError={vi.fn()} />);
    const section = await screen.findByRole("region", { name: "Seiten prüfen" });
    expect(within(section).getByText("WLAN")).toBeInTheDocument();
    expect(within(section).getByText(`fällig am ${due.slice(8, 10)}.${due.slice(5, 7)}.${due.slice(0, 4)}`)).toBeInTheDocument();
    expect(within(section).queryByText("Drucker")).toBeNull();
    // Not due yet: nothing to tick off.
    expect(within(section).queryByRole("button", { name: "Geprüft" })).toBeNull();
  });
});
