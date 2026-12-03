import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Reminders } from "./Reminders";
import { backupProblem } from "./backupWatch";

const DAY = 86_400_000;
const info = (over: object) => ({ dir: "E:/USB", custom: true, reachable: true, last: Date.now(), count: 3, team: false, ...over });

describe("backupProblem", () => {
  it("is quiet for a fresh backup", () => {
    expect(backupProblem(info({}))).toBeNull();
    expect(backupProblem(null)).toBeNull();
  });
  it("warns about a missing folder, no backup and old backups", () => {
    expect(backupProblem(info({ reachable: false }))).toMatch(/E:\/USB ist nicht erreichbar/);
    expect(backupProblem(info({ last: null, count: 0 }))).toMatch(/noch keine Sicherung/);
    expect(backupProblem(info({ last: Date.now() - 5 * DAY }))).toBe("Die letzte Sicherung ist 5 Tage alt.");
    expect(backupProblem(info({ last: Date.now() - 2 * DAY }))).toBeNull();
  });
  it("judges the age by the chosen interval", () => {
    expect(backupProblem(info({ everyHours: 168, last: Date.now() - 8 * DAY }))).toBeNull();
    expect(backupProblem(info({ everyHours: 168, last: Date.now() - 11 * DAY }))).toBe("Die letzte Sicherung ist 11 Tage alt.");
    expect(backupProblem(info({ everyHours: 0, last: Date.now() - 5 * DAY }))).toBeNull();
    expect(backupProblem(info({ everyHours: 0, last: Date.now() - 8 * DAY }))).toBe(
      "Die letzte Sicherung ist 8 Tage alt. Automatische Sicherungen sind ausgeschaltet.",
    );
  });
});

describe("Reminders", () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it("reminds of due tasks once a day", () => {
    const onShowTasks = vi.fn();
    render(<Reminders urgentTasks={2} backupProblem={null} onShowTasks={onShowTasks} onShowBackups={vi.fn()} />);
    expect(screen.getByText("2 Aufgaben sind heute fällig oder überfällig.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Aufgaben ansehen"));
    expect(onShowTasks).toHaveBeenCalled();
    expect(screen.queryByText(/fällig/)).toBeNull();
    cleanup();
    render(<Reminders urgentTasks={2} backupProblem={null} onShowTasks={vi.fn()} onShowBackups={vi.fn()} />);
    expect(screen.queryByText(/fällig/)).toBeNull();
  });

  it("tells about a new mention and leads to it", () => {
    const onShowTasks = vi.fn();
    const mention = { area: "team" as const, pageId: "IT/01 K/01 Netz.md", bookId: "IT", bookTitle: "IT", pageTitle: "Netz", line: 0, text: "@Chris passt das?", comment: "c1", by: "Anna", at: 1 };
    render(<Reminders urgentTasks={0} backupProblem={null} newMentions={[mention]} onShowTasks={onShowTasks} onShowBackups={vi.fn()} />);
    expect(screen.getByText("Anna hat dich erwähnt")).toBeInTheDocument();
    expect(screen.getByText(/passt das\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Ansehen"));
    expect(onShowTasks).toHaveBeenCalled();
  });

  it("shows a backup problem until it is closed", () => {
    const onShowBackups = vi.fn();
    render(<Reminders urgentTasks={0} backupProblem="Die letzte Sicherung ist 9 Tage alt." onShowTasks={vi.fn()} onShowBackups={onShowBackups} />);
    expect(screen.getByRole("alert")).toHaveTextContent("9 Tage alt");
    fireEvent.click(screen.getByText("Zu den Backups"));
    expect(onShowBackups).toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
