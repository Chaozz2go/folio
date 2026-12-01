import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppShell } from "./AppShell";
import * as shelfApi from "../api/shelf";

const app = vi.hoisted(() => ({
  view: { kind: "shelf" } as { kind: string; section?: string },
  openShelf: vi.fn(),
  openBook: vi.fn(),
  requestLeave: vi.fn(),
  win: { minimize: vi.fn(), toggleMaximize: vi.fn(), close: vi.fn(), isMaximized: vi.fn(), onResized: vi.fn() },
}));

vi.mock("../api/shelf", () => ({ scanShelf: vi.fn(), quickNote: vi.fn() }));
vi.mock("../state/AppState", () => ({
  useApp: () => ({ view: app.view, shelfPath: "C:/R", openShelf: app.openShelf, openBook: app.openBook, requestLeave: app.requestLeave }),
  useShelfChanged: () => {},
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => app.win }));

const api = vi.mocked(shelfApi);

describe("AppShell", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    app.view = { kind: "shelf" };
    app.win.isMaximized.mockResolvedValue(false);
    app.win.onResized.mockResolvedValue(() => {});
    api.scanShelf.mockResolvedValue([
      { id: "A", title: "A", color: "#000000", cover: null, chapterCount: 1, pageCount: 3, regal: null },
      { id: "B", title: "B", color: "#000000", cover: null, chapterCount: 1, pageCount: 4, regal: null },
    ]);
  });
  afterEach(cleanup);

  it("counts books and pages in the navigation", async () => {
    render(<AppShell>Inhalt</AppShell>);
    expect(await screen.findByText("2 Bücher · 7 Seiten")).toBeInTheDocument();
    expect(screen.getByText("Inhalt")).toBeInTheDocument();
  });

  it("marks the open area and leaves through the guard (an open page saves first)", async () => {
    app.view = { kind: "book" };
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    // An open book belongs to the shelf.
    expect(screen.getByRole("button", { name: "Bücherregal" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Favoriten" }));
    expect(app.requestLeave).toHaveBeenCalledTimes(1);
    expect(app.openShelf).not.toHaveBeenCalled();
    app.requestLeave.mock.calls[0][0]();
    expect(app.openShelf).toHaveBeenCalledWith("favorites");
  });

  it("opens the search and drives the window", async () => {
    const onSearch = vi.fn();
    window.addEventListener("buchapp:open-search", onSearch);
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: /In allen Büchern suchen/ }));
    expect(onSearch).toHaveBeenCalled();
    window.removeEventListener("buchapp:open-search", onSearch);
    fireEvent.click(screen.getByRole("button", { name: "Minimieren" }));
    fireEvent.click(screen.getByRole("button", { name: "Maximieren" }));
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    expect(app.win.minimize).toHaveBeenCalled();
    expect(app.win.toggleMaximize).toHaveBeenCalled();
    expect(app.win.close).toHaveBeenCalled();
  });

  it("folds the navigation to symbols and remembers it", async () => {
    localStorage.clear();
    const { container, unmount } = render(<AppShell>x</AppShell>);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Navigation einklappen" }));
    expect(container.firstElementChild).toHaveClass("nav-collapsed");
    expect(screen.getByRole("button", { name: "Favoriten" })).toHaveAttribute("title", "Favoriten");
    unmount();
    const again = render(<AppShell>x</AppShell>);
    await act(async () => {});
    expect(again.container.firstElementChild).toHaveClass("nav-collapsed");
    fireEvent.click(screen.getByRole("button", { name: "Navigation ausklappen" }));
    expect(again.container.firstElementChild).not.toHaveClass("nav-collapsed");
    localStorage.clear();
  });

  it("writes a quick note into the inbox book, by button or Ctrl+Alt+N", async () => {
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.quickNote.mockResolvedValue("Eingang/01 Notizen/02 Notiz.md");
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Notiz/ }));
    });
    expect(api.quickNote).toHaveBeenCalledWith(expect.stringMatching(/^Notiz \d\d\.\d\d\.\d{4} \d\d\.\d\d$/));
    expect(app.openBook).toHaveBeenCalledWith("Eingang", "Eingang/01 Notizen/02 Notiz.md");
    await act(async () => {
      fireEvent.keyDown(window, { key: "n", ctrlKey: true, altKey: true });
    });
    expect(api.quickNote).toHaveBeenCalledTimes(2);
  });

  it("shows a failing quick note", async () => {
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.quickNote.mockRejectedValue(new Error("kein Platz"));
    render(<AppShell>x</AppShell>);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Notiz/ }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("kein Platz");
  });
});
