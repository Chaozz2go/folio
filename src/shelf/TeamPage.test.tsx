import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import type { BookSummary, MyTask } from "../api/types";
import { TeamPage } from "./TeamPage";

const app = vi.hoisted(() => ({
  openBook: vi.fn(),
  requestLeave: vi.fn(),
  team: { userName: "Patrick Brunner", loginName: "pb", teamPath: "T", teamReachable: true, area: "team" as "privat" | "team" },
}));
vi.mock("../api/shelf", () => ({
  teamMembers: vi.fn(),
  pageLocks: vi.fn(),
  myTasks: vi.fn(),
  completeTask: vi.fn(),
  activityLog: vi.fn(),
  teamChanges: vi.fn(),
  fileUrl: (p: string) => p,
}));
vi.mock("../state/AppState", () => ({ useApp: () => app, useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);

const now = Date.now();
const book = (id: string, extra: Partial<BookSummary> = {}): BookSummary => ({
  id,
  title: id,
  color: "#2f5d4a",
  cover: null,
  chapterCount: 2,
  pageCount: 10,
  regal: null,
  modified: now - 3 * 86_400_000,
  ...extra,
});
const task = (text: string, extra: Partial<MyTask> = {}): MyTask => ({
  area: "team",
  pageId: `T/01 K/01 ${text}.md`,
  bookId: "T",
  bookTitle: "Team-Handbuch",
  pageTitle: text,
  line: 3,
  text,
  due: "",
  mine: true,
  ...extra,
});
const onBookMenu = vi.fn();
const region = (name: string) => screen.getByRole("region", { name });

const show = async (books = [book("Handbuch"), book("Störungen", { kind: "incident", openIncidents: 2 })]) => {
  render(<TeamPage books={books} onBookMenu={onBookMenu} />);
  await act(async () => {});
};

describe("TeamPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    app.team.area = "team";
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.teamMembers.mockResolvedValue(["Lisa Meier", "Tom", "Patrick Brunner"]);
    api.pageLocks.mockResolvedValue([
      { pageId: "Handbuch/01 PKI/02 CRL.md", user: "Lisa Meier", session: "s", since: now - 60_000, beat: now },
    ]);
    api.myTasks.mockResolvedValue([]);
    api.activityLog.mockResolvedValue([]);
    api.teamChanges.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("lists the members with who edits what right now", async () => {
    await show();
    const members = within(region("Team-Mitglieder")).getAllByRole("listitem");
    expect(members.map((m) => m.querySelector("strong")!.textContent)).toEqual(["Patrick Brunner (du)", "Lisa Meier", "Tom"]);
    expect(members[1].textContent).toContain("LM");
    expect(members[1].textContent).toContain("bearbeitet gerade „CRL“");
    expect(members[2].textContent).not.toContain("bearbeitet");
  });

  it("counts books, tasks and incidents", async () => {
    api.myTasks.mockResolvedValue([task("A", { due: "01.01.2020" }), task("B"), task("Privat", { area: "privat" })]);
    await show([
      book("Handbuch", { modified: now - 3600_000 }),
      book("Alt", { modified: now - 30 * 86_400_000 }),
      book("Störungen", { kind: "incident", openIncidents: 2, modified: now - 20 * 86_400_000 }),
    ]);
    expect(screen.getByRole("group", { name: "Gemeinsame Bücher" }).textContent).toMatch(/3.*1 in den letzten 7 Tagen geändert/);
    expect(screen.getByRole("group", { name: "Meine offenen Aufgaben" }).textContent).toMatch(/2.*1 fällig oder überfällig/);
    expect(screen.getByRole("group", { name: "Aktive Incidents" }).textContent).toContain("2");
  });

  it("shows the activity readable", async () => {
    api.activityLog.mockResolvedValue([
      { at: now - 60_000, user: "Lisa Meier", action: "geändert", target: "Handbuch/01 PKI/02 CRL.md" },
      { at: now - 120_000, user: "Tom", action: "angelegt", target: "Handbuch/02 Backup" },
    ]);
    await show();
    const items = within(region("Aktivität im Team")).getAllByRole("listitem");
    expect(items[0].textContent).toContain("Lisa Meier hat „CRL“ geändert");
    expect(items[0].textContent).toContain("Handbuch › PKI");
    expect(items[1].textContent).toContain("Tom hat „Backup“ angelegt");
  });

  it("ticks off a team task once, and shows the latest comments", async () => {
    let done!: () => void;
    api.myTasks.mockResolvedValue([task("Rechte prüfen")]);
    api.completeTask.mockReturnValue(new Promise<void>((r) => (done = r)) as never);
    api.activityLog.mockResolvedValue([
      { at: now, user: "Lisa Meier", action: "kommentiert", target: "Handbuch/01 PKI/02 CRL.md" },
      { at: now, user: "Tom", action: "geändert", target: "Handbuch/01 PKI/03 X.md" },
    ]);
    await show();
    const box = within(region("Meine Aufgaben im Team")).getByRole("checkbox", { name: "Rechte prüfen erledigt" });
    fireEvent.click(box);
    fireEvent.click(box);
    expect(api.completeTask).toHaveBeenCalledTimes(1);
    await act(async () => done());
    const comments = region("Letzte Kommentare");
    expect(comments.textContent).toContain("Lisa Meier");
    expect(comments.textContent).toContain("CRL");
    expect(comments.textContent).not.toContain("Tom");
    expect(comments.textContent).not.toContain("„X“");
    fireEvent.click(within(comments).getByRole("button", { name: /CRL/ }));
    expect(app.openBook).toHaveBeenCalledWith("Handbuch", "Handbuch/01 PKI/02 CRL.md");
  });

  it("shows only in the team area", async () => {
    app.team.area = "privat";
    await show();
    expect(screen.getByText(/nur im Team-Bereich/)).toBeInTheDocument();
    expect(api.teamMembers).not.toHaveBeenCalled();
  });

  it("reads the locks again and leaves out stale ones, and finds names in any spelling", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      api.teamMembers.mockResolvedValue(["patrick brunner", "Lisa Meier"]);
      api.pageLocks.mockResolvedValue([
        { pageId: "Handbuch/01 PKI/02 CRL.md", user: "lisa meier", session: "s", since: now - 60_000, beat: Date.now() },
        { pageId: "Handbuch/01 PKI/03 Alt.md", user: "Max", session: "m", since: now - 600_000, beat: Date.now() - 5 * 60_000 },
        { pageId: "*", user: "Anna", session: "a", since: now, beat: Date.now() + 3_600_000 },
      ]);
      await show();
      const names = () =>
        within(region("Team-Mitglieder"))
          .getAllByRole("listitem")
          .map((m) => m.querySelector("strong")!.textContent);
      // me once (not again in lower case); the one holding the shelf is listed although no person file
      expect(names()).toEqual(["Patrick Brunner (du)", "Anna", "Lisa Meier"]);
      const members = within(region("Team-Mitglieder")).getAllByRole("listitem");
      expect(members[1].textContent).toContain("spielt gerade eine Sicherung ein");
      expect(members[2].textContent).toContain("bearbeitet gerade „CRL“");
      expect(screen.queryByText(/Alt/)).toBeNull();
      api.pageLocks.mockResolvedValue([]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(31_000);
      });
      expect(region("Team-Mitglieder").textContent).not.toContain("bearbeitet gerade");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says every logged action as a sentence, and takes the comments from the log (mine too)", async () => {
    const at = now - 60_000;
    const e = (action: string, target: string, detail = "") => ({ at, user: "Tom", action, target, detail });
    api.activityLog.mockResolvedValue([
      e("Kommentar gelöscht", "Handbuch/01 PKI/02 CRL.md"),
      e("Sicherung eingespielt", "Sicherung 2026-12-01 08-00-00.zip"),
      e("ältere Version zurückgeholt", "Handbuch/01 PKI/02 CRL.md"),
      e("Regal umbenannt", "IT", "→ Technik"),
      e("Regal entfernt", "Alt"),
      e("in Regal gestellt", "Handbuch", "→ IT/Handbuch"),
      e("irgendwas Neues", "Handbuch"),
      { at, user: "Patrick Brunner", action: "kommentiert", target: "Handbuch/01 PKI/02 CRL.md", detail: "" },
    ]);
    await show();
    const text = region("Aktivität im Team").textContent!;
    expect(text).toContain("Tom hat einen Kommentar auf „CRL“ gelöscht");
    expect(text).toContain("Tom hat die Sicherung „Sicherung 2026-12-01 08-00-00“ eingespielt");
    expect(text).toContain("Tom hat eine ältere Version von „CRL“ zurückgeholt");
    expect(text).toContain("Tom hat das Regal „IT“ umbenannt (→ Technik)");
    expect(text).toContain("Tom hat das Regal „Alt“ entfernt");
    expect(text).toContain("Tom hat „Handbuch“ in ein Regal gestellt (→ IT/Handbuch)");
    expect(text).toContain("Tom: irgendwas Neues – „Handbuch“");
    const comments = region("Letzte Kommentare");
    expect(comments.textContent).toContain("Patrick Brunner hat „CRL“ kommentiert");
    expect(api.teamChanges).not.toHaveBeenCalled();
  });

  it("has the book menu and new tabs for the shared books", async () => {
    await show([book("Handbuch")]);
    const cover = within(region("Gemeinsame Bücher")).getByRole("button", { name: "Handbuch" });
    fireEvent.contextMenu(cover, { clientX: 5, clientY: 6 });
    expect(onBookMenu).toHaveBeenCalledWith(expect.objectContaining({ id: "Handbuch" }), 5, 6);
    fireEvent.click(cover, { ctrlKey: true });
    expect(app.openBook).toHaveBeenLastCalledWith("Handbuch", null, { newTab: true });
  });
});
