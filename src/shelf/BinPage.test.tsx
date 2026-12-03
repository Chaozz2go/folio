import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import type { DeletedEntry } from "../api/types";
import { BinPage, daysLeft } from "./BinPage";

const app = vi.hoisted(() => ({ openBook: vi.fn(), requestLeave: vi.fn((go: () => void) => go()), team: null as null | { area: string } }));
vi.mock("../api/shelf", () => ({ listDeleted: vi.fn(), restoreDeleted: vi.fn(), purgeDeleted: vi.fn(), emptyDeleted: vi.fn() }));
vi.mock("../state/AppState", () => ({ useApp: () => app, useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);

const DAY = 86_400_000;
const entry = (title: string, extra: Partial<DeletedEntry> = {}): DeletedEntry => ({
  token: `t-${title}`,
  id: `Rust/01 Kapitel 1/01 ${title}.md`,
  title,
  level: 3,
  place: "Rust › Kapitel 1",
  deletedMs: Date.now() - DAY,
  by: "Chris",
  ...extra,
});

describe("BinPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    app.team = null;
    api.listDeleted.mockResolvedValue([entry("Notizen"), entry("Rust", { level: 1, place: "", id: "Rust", token: "t-book" })]);
    api.restoreDeleted.mockResolvedValue("Rust/01 Kapitel 1/01 Notizen.md");
    api.purgeDeleted.mockResolvedValue();
    api.emptyDeleted.mockResolvedValue();
  });
  afterEach(cleanup);

  it("lists what was deleted, with where it was and who deleted it", async () => {
    render(<BinPage onError={() => {}} />);
    const row = (await screen.findByText("Notizen")).closest("li")!;
    expect(row.textContent).toContain("Seite");
    expect(row.textContent).toContain("Rust › Kapitel 1");
    expect(row.textContent).toContain("Chris");
    expect(row.textContent).toContain("noch 29 Tage");
    expect(screen.getByText("Rust").closest("li")!.textContent).toContain("Buch");
  });

  it("brings an entry back and opens it", async () => {
    render(<BinPage onError={() => {}} />);
    const row = (await screen.findByText("Notizen")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Zurückholen" }));
    await waitFor(() => expect(api.restoreDeleted).toHaveBeenCalledWith("t-Notizen"));
    await waitFor(() => expect(screen.queryByText("Notizen")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Öffnen" }));
    expect(app.openBook).toHaveBeenCalledWith("Rust", "Rust/01 Kapitel 1/01 Notizen.md");
  });

  it("deletes for good only after asking", async () => {
    render(<BinPage onError={() => {}} />);
    const row = (await screen.findByText("Notizen")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Endgültig löschen" }));
    expect(api.purgeDeleted).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Endgültig löschen" }));
    await waitFor(() => expect(api.purgeDeleted).toHaveBeenCalledWith("t-Notizen"));

    fireEvent.click(screen.getByRole("button", { name: "Papierkorb leeren" }));
    expect(api.emptyDeleted).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Leeren" }));
    await waitFor(() => expect(api.emptyDeleted).toHaveBeenCalled());
    expect(await screen.findByText(/Der Papierkorb ist leer/)).toBeTruthy();
  });

  it("says when restoring is not possible", async () => {
    const onError = vi.fn();
    api.restoreDeleted.mockRejectedValue(new Error("„Rust/01 Kapitel 1“ gibt es nicht mehr"));
    render(<BinPage onError={onError} />);
    const row = (await screen.findByText("Notizen")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Zurückholen" }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining("gibt es nicht mehr")));
    expect(screen.getByText("Notizen")).toBeTruthy();
  });

  it("counts the days left", () => {
    const now = 100 * DAY;
    expect(daysLeft(now, now)).toBe(30);
    expect(daysLeft(now - DAY, now)).toBe(29);
    expect(daysLeft(now - 29.5 * DAY, now)).toBe(1);
    expect(daysLeft(now - 40 * DAY, now)).toBe(0);
  });

  it("says that the team's bin belongs to everyone", async () => {
    app.team = { area: "team" };
    render(<BinPage onError={() => {}} />);
    await screen.findByText("Notizen");
    fireEvent.click(screen.getByRole("button", { name: "Papierkorb leeren" }));
    expect(screen.getByRole("dialog").textContent).toContain("ganzen Team");
  });
});
