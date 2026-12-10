import { setNavShown } from "./prefs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AppShell } from "./AppShell";
import * as shelfApi from "../api/shelf";

const app = vi.hoisted(() => ({
  view: { kind: "shelf" } as { kind: string; section?: string },
  openShelf: vi.fn(),
  openBook: vi.fn(),
  requestLeave: vi.fn(),
  switchArea: vi.fn(),
  refreshTeam: vi.fn(),
  team: null as null | {
    userName: string;
    loginName: string;
    teamPath: string | null;
    teamReachable: boolean;
    area: string;
    showSetup?: boolean;
    presetTeam?: string | null;
  },
  win: {
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
    isMaximized: vi.fn(),
    onResized: vi.fn(),
    show: vi.fn(() => Promise.resolve()),
    unminimize: vi.fn(() => Promise.resolve()),
    setFocus: vi.fn(() => Promise.resolve()),
  },
}));

vi.mock("../api/shelf", () => ({
  scanShelf: vi.fn(),
  quickNote: vi.fn(),
  myTasks: vi.fn(),
  myMentions: vi.fn(() => Promise.resolve([])),
  reviewPages: vi.fn(() => Promise.resolve([])),
  createGuideBook: vi.fn(),
  finishSetup: vi.fn(),
}));
vi.mock("../setup/SetupWizard", () => ({
  SetupWizard: (p: { firstRun?: boolean; initial?: { team: string | null }; onCancel(off?: boolean): void; onDone(): void }) => (
    <div role="dialog" aria-label="Einrichtung">
      {p.firstRun && "Erster Start"}
      {p.initial?.team && ` Team: ${p.initial.team}`}
      <button onClick={() => p.onCancel(false)}>Später</button>
      <button onClick={() => p.onCancel(true)}>Aus</button>
      <button onClick={() => p.onDone()}>Fertig</button>
    </div>
  ),
}));
vi.mock("../state/AppState", () => ({
  useApp: () => ({
    view: app.view,
    shelfPath: "C:/R",
    openShelf: app.openShelf,
    openBook: app.openBook,
    requestLeave: app.requestLeave,
    team: app.team,
    switchArea: app.switchArea,
    refreshTeam: app.refreshTeam,
  }),
  useShelfChanged: () => {},
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => app.win }));
const upd = vi.hoisted(() => ({
  newer: vi.fn(() => Promise.resolve(null as null | { version: string; url: string })),
  openUrl: vi.fn(() => Promise.resolve()),
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => Promise.resolve("0.20.0") }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: upd.openUrl }));
vi.mock("./updateCheck", () => ({ newerRelease: upd.newer }));
const bg = vi.hoisted(() => ({
  register: vi.fn((_k: string, _fn: (e: { state: string }) => void) => Promise.resolve()),
  unregister: vi.fn(() => Promise.resolve()),
  listen: vi.fn((_name: string, _fn: () => void) => Promise.resolve(() => {})),
}));
vi.mock("@tauri-apps/plugin-global-shortcut", () => ({ register: bg.register, unregister: bg.unregister }));
vi.mock("@tauri-apps/api/event", () => ({ listen: bg.listen }));

const api = vi.mocked(shelfApi);

describe("AppShell", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    app.view = { kind: "shelf" };
    app.team = null;
    api.myTasks.mockResolvedValue([]);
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

  it("looks for new mentions every minute (a colleague's comment changes no page)", async () => {
    vi.useFakeTimers();
    try {
      api.myTasks.mockResolvedValue([]);
      const calls = () => vi.mocked(api.myMentions).mock.calls.length;
      render(<AppShell>x</AppShell>);
      await act(async () => {});
      const before = calls();
      await act(async () => void (await vi.advanceTimersByTimeAsync(61_000)));
      expect(calls()).toBeGreaterThan(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("writes a quick note into the inbox book, by button or Ctrl+Alt+N", async () => {
    // (Folio's own window; for all programs see below.)
    localStorage.setItem("folio.globalNote", "0");
    app.requestLeave.mockImplementation((go: () => void) => go());
    api.quickNote.mockResolvedValue({ pageId: "Eingang/01 Notizen/02 Notiz.md", area: "privat" });
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Schnellnotiz/ }));
    });
    expect(api.quickNote).toHaveBeenCalledWith(expect.stringMatching(/^Notizen \d\d\.\d\d\.\d{4}$/), expect.stringMatching(/^\d\d:\d\d$/));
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
      fireEvent.click(screen.getByRole("button", { name: /Schnellnotiz/ }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("kein Platz");
  });

  it("switches between the own and the team's books once a team folder is set", async () => {
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    expect(screen.queryByRole("group", { name: "Bereich" })).toBeNull();
    cleanup();
    app.team = { userName: "Chris", loginName: "chris", teamPath: "\\\\srv\\folio", teamReachable: true, area: "privat" };
    app.requestLeave.mockImplementation((go: () => void) => go());
    app.switchArea.mockResolvedValue(undefined);
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    expect(screen.getByRole("button", { name: /Privat/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: /Privat/ }));
    expect(app.switchArea).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Team/ }));
    expect(app.switchArea).toHaveBeenCalledWith("team");
  });

  it("says when the team folder cannot be reached", async () => {
    app.team = { userName: "Chris", loginName: "chris", teamPath: "\\\\srv\\folio", teamReachable: false, area: "privat" };
    app.requestLeave.mockImplementation((go: () => void) => go());
    app.switchArea.mockRejectedValue(new Error("Der Team-Ordner ist gerade nicht erreichbar"));
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    const btn = screen.getByRole("button", { name: /Team/ });
    expect(btn.title).toMatch(/nicht erreichbar/);
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(screen.getByRole("alert")).toHaveTextContent("nicht erreichbar");
  });

  it("puts a quick note from the team area into the own books and goes there", async () => {
    app.team = { userName: "Chris", loginName: "chris", teamPath: "T", teamReachable: true, area: "team" };
    app.requestLeave.mockImplementation((go: () => void) => go());
    app.switchArea.mockResolvedValue(undefined);
    api.quickNote.mockResolvedValue({ pageId: "Eingang/01 Notizen/01 Notiz.md", area: "privat" });
    render(<AppShell>x</AppShell>);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Schnellnotiz/ }));
    });
    expect(app.switchArea).toHaveBeenCalledWith("privat");
    expect(app.openBook).toHaveBeenCalledWith("Eingang", "Eingang/01 Notizen/01 Notiz.md");
  });

  it("warns about a read-only team folder and a newer Folio there", async () => {
    app.team = {
      userName: "Chris",
      loginName: "chris",
      teamPath: "T",
      teamReachable: true,
      area: "team",
      readOnly: true,
      newerVersion: "0.9.0",
    } as typeof app.team;
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    expect(screen.getByText(/keine Schreibrechte/)).toBeInTheDocument();
    expect(screen.getByText(/schon Folio 0.9.0 benutzt/)).toBeInTheDocument();
  });

  it("counts my tasks in the navigation, urgent ones in red", async () => {
    const t = (due: string) => ({
      area: "privat" as const,
      pageId: "B/01 K/01 S.md",
      bookId: "B",
      bookTitle: "B",
      pageTitle: "S",
      line: 1,
      text: "x",
      due,
      mine: true,
    });
    api.myTasks.mockResolvedValue([t("01.01.2020"), t(""), t("01.01.2999")]);
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    const badge = screen.getByRole("button", { name: /Meine Aufgaben/ }).querySelector(".nav-count")!;
    expect(badge).toHaveTextContent("3");
    expect(badge).toHaveClass("urgent");
  });

  const book = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    title: id,
    color: "#336699",
    cover: null,
    chapterCount: 1,
    pageCount: 1,
    regal: null,
    ...extra,
  });
  const clickNav = async (name: string) => {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });
    app.requestLeave.mock.calls[app.requestLeave.mock.calls.length - 1][0]();
    await act(async () => {});
  };

  it("jumps straight into the only akte book, but always shows the incidents overview", async () => {
    api.scanShelf.mockResolvedValue([book("Personal", { kind: "akte" }), book("Störungen", { kind: "incident" })]);
    render(<AppShell>x</AppShell>);
    await clickNav("Akten");
    expect(app.openBook).toHaveBeenCalledWith("Personal");
    await clickNav("Incidents");
    expect(app.openShelf).toHaveBeenCalledWith("incidents");
    expect(app.openBook).toHaveBeenCalledTimes(1);
  });

  it("has Hefte, which opens the only Hefte book straight away", async () => {
    api.scanShelf.mockResolvedValue([book("Zeitschriften", { kind: "hefte" }), book("Handbuch")]);
    render(<AppShell>x</AppShell>);
    await clickNav("Hefte");
    expect(app.openBook).toHaveBeenCalledWith("Zeitschriften");
    api.scanShelf.mockResolvedValue([book("H1", { kind: "hefte" }), book("H2", { kind: "hefte" })]);
    await clickNav("Hefte");
    expect(app.openShelf).toHaveBeenLastCalledWith("hefte");
  });

  it("shows only the entries chosen in the settings; Bücherregal and Einstellungen always", async () => {
    localStorage.setItem("folio.navHidden", JSON.stringify(["incidents", "akten", "logbuch", "favorites", "papierkorb"]));
    api.scanShelf.mockResolvedValue([book("Netz", { favorite: true })]);
    render(<AppShell>x</AppShell>);
    const nav = screen.getByRole("complementary", { name: "Navigation" });
    await waitFor(() => expect(within(nav).getByRole("button", { name: /Hefte/ })).toBeInTheDocument());
    for (const gone of ["Incidents", "Akten", "Logbuch", "Papierkorb"])
      expect(within(nav).queryByRole("button", { name: new RegExp(gone) })).toBeNull();
    expect(within(nav).queryByText("Favoriten")).toBeNull();
    expect(within(nav).getByRole("button", { name: /Bücherregal/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Einstellungen/ })).toBeInTheDocument();
    // Switched on again in the settings: it comes back at once.
    act(() => setNavShown("incidents", true));
    expect(within(nav).getByRole("button", { name: /Incidents/ })).toBeInTheDocument();
    localStorage.removeItem("folio.navHidden");
  });

  it("lists several akten books (and none, too)", async () => {
    api.scanShelf.mockResolvedValue([book("A1", { kind: "akte" }), book("A2", { kind: "akte" })]);
    render(<AppShell>x</AppShell>);
    await clickNav("Akten");
    expect(app.openShelf).toHaveBeenCalledWith("akten");
    api.scanShelf.mockResolvedValue([book("Handbuch")]);
    await clickNav("Akten");
    expect(app.openShelf).toHaveBeenLastCalledWith("akten");
    expect(app.openBook).not.toHaveBeenCalled();
  });

  it("lists favourite books and opens one; folded, only the symbols stay", async () => {
    api.scanShelf.mockResolvedValue([book("Netz", { favorite: true }), book("Alt")]);
    render(<AppShell>x</AppShell>);
    const fav = await screen.findByRole("button", { name: "Netz" });
    expect(screen.queryByRole("button", { name: "Alt" })).toBeNull();
    await act(async () => {
      fireEvent.click(fav);
    });
    app.requestLeave.mock.calls[app.requestLeave.mock.calls.length - 1][0]();
    expect(app.openBook).toHaveBeenCalledWith("Netz");
    // the list folds away and stays folded
    fireEvent.click(screen.getByRole("button", { name: "Favoritenliste einklappen" }));
    expect(screen.queryByRole("button", { name: "Netz" })).toBeNull();
    expect(localStorage.getItem("folio.favOpen")).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "Favoritenliste ausklappen" }));
    fireEvent.click(screen.getByRole("button", { name: "Navigation einklappen" }));
    expect(screen.queryByRole("button", { name: "Netz" })).toBeNull();
    localStorage.clear();
  });

  it("has no Backups entry any more (the bell and the settings cover it)", async () => {
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Backups" })).toBeNull();
    expect(screen.getByRole("button", { name: "Vorlagen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Einstellungen" })).toBeInTheDocument();
  });

  it("opens the guide book from Hilfe, or makes it first", async () => {
    api.scanShelf.mockResolvedValue([book("Willkommen bei Folio")]);
    render(<AppShell>x</AppShell>);
    await clickNav("Hilfe");
    expect(app.openBook).toHaveBeenCalledWith("Willkommen bei Folio");
    expect(api.createGuideBook).not.toHaveBeenCalled();
    app.openBook.mockClear();
    api.scanShelf.mockResolvedValue([book("Handbuch")]);
    api.createGuideBook.mockResolvedValue(book("Allgemein/Willkommen bei Folio") as never);
    await clickNav("Hilfe");
    expect(api.createGuideBook).toHaveBeenCalled();
    expect(app.openBook).toHaveBeenCalledWith("Allgemein/Willkommen bei Folio");
  });

  it("has the bell, which opens a mentioned page and marks it seen", async () => {
    const m = {
      area: "privat",
      pageId: "B/01 K/01 Netz.md",
      bookId: "B",
      bookTitle: "Handbuch",
      pageTitle: "Netz",
      line: 0,
      text: "@Ich hallo",
      comment: "c1",
      by: "Lisa",
      at: 1,
    };
    api.myTasks.mockResolvedValue([]);
    api.myMentions.mockResolvedValue([m] as never);
    render(<AppShell>x</AppShell>);
    const bell = await screen.findByRole("button", { name: "Benachrichtigungen (1 neu)" });
    fireEvent.click(bell);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Lisa hat dich erwähnt/ }));
    });
    app.requestLeave.mock.calls[app.requestLeave.mock.calls.length - 1][0]();
    expect(app.openBook).toHaveBeenCalledWith("B", "B/01 K/01 Netz.md");
    expect(await screen.findByRole("button", { name: "Benachrichtigungen" })).toBeInTheDocument();
    localStorage.clear();
  });

  it("updates the favourites when the library changes inside Folio", async () => {
    api.scanShelf.mockResolvedValue([book("Netz", { favorite: true })]);
    render(<AppShell>x</AppShell>);
    await screen.findByRole("button", { name: "Netz" });
    api.scanShelf.mockResolvedValue([book("Netz"), book("Neu", { favorite: true })]);
    await act(async () => {
      window.dispatchEvent(new CustomEvent("folio:library-changed"));
    });
    expect(await screen.findByRole("button", { name: "Neu" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Netz" })).toBeNull();
  });

  it("goes over to the other area for a mention there, and marks it seen only when it leaves", async () => {
    const m = {
      area: "team",
      pageId: "T/01 K/01 CRL.md",
      bookId: "T",
      bookTitle: "PKI",
      pageTitle: "CRL",
      line: 0,
      text: "@Ich",
      comment: "c9",
      by: "Lisa",
      at: 1,
    };
    api.myTasks.mockResolvedValue([]);
    api.myMentions.mockResolvedValue([m] as never);
    app.switchArea.mockResolvedValue(undefined);
    render(<AppShell>x</AppShell>);
    fireEvent.click(await screen.findByRole("button", { name: "Benachrichtigungen (1 neu)" }));
    fireEvent.click(screen.getByRole("button", { name: /Lisa hat dich erwähnt/ }));
    // not left yet (the open page could not be saved): still new
    expect(localStorage.getItem("folio.mentions.seen") ?? "").not.toContain("c9");
    await act(async () => {
      app.requestLeave.mock.calls[app.requestLeave.mock.calls.length - 1][0]();
    });
    expect(app.switchArea).toHaveBeenCalledWith("team");
    expect(app.openBook).toHaveBeenCalledWith("T", "T/01 K/01 CRL.md");
    localStorage.clear();
  });

  it("makes the guide book once only, and in the team area looks for it in the own books", async () => {
    let made!: (b: unknown) => void;
    api.scanShelf.mockResolvedValue([book("Handbuch")]);
    api.createGuideBook.mockReturnValue(new Promise((r) => (made = r)) as never);
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Hilfe" }));
    fireEvent.click(screen.getByRole("button", { name: "Hilfe" }));
    await act(async () => {
      for (const c of app.requestLeave.mock.calls) c[0]();
    });
    await act(async () => made(book("Willkommen bei Folio")));
    expect(api.createGuideBook).toHaveBeenCalledTimes(1);
    expect(app.openBook).toHaveBeenCalledWith("Willkommen bei Folio");
    cleanup();
    vi.mocked(api.createGuideBook).mockClear();
    app.openBook.mockClear();
    app.team = { userName: "Chris", loginName: "chris", teamPath: "T", teamReachable: true, area: "team" };
    app.switchArea.mockResolvedValue(undefined);
    api.scanShelf.mockResolvedValue([book("Team-Handbuch")]);
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Hilfe" }));
    api.scanShelf
      .mockResolvedValueOnce([book("Team-Handbuch")])
      .mockResolvedValue([book("Allgemein/Willkommen bei Folio", { title: "Willkommen bei Folio" })]);
    await act(async () => {
      app.requestLeave.mock.calls[app.requestLeave.mock.calls.length - 1][0]();
    });
    expect(app.switchArea).toHaveBeenCalledWith("privat");
    expect(api.createGuideBook).not.toHaveBeenCalled();
    expect(app.openBook).toHaveBeenCalledWith("Allgemein/Willkommen bei Folio");
  });

  it("does not pull away when the user went elsewhere before the books were read", async () => {
    let scanned!: (b: unknown) => void;
    const { rerender } = render(<AppShell>x</AppShell>);
    await act(async () => {});
    api.scanShelf.mockReturnValue(new Promise((r) => (scanned = r)) as never);
    fireEvent.click(screen.getByRole("button", { name: "Akten" }));
    app.requestLeave.mock.calls[app.requestLeave.mock.calls.length - 1][0]();
    // meanwhile somewhere else
    app.view = { kind: "shelf", section: "templates" };
    rerender(<AppShell>x</AppShell>);
    await act(async () => scanned([book("A1", { kind: "akte" })]));
    expect(app.openBook).not.toHaveBeenCalled();
    expect(app.openShelf).not.toHaveBeenCalled();
  });

  it("has the team page only in the team area (named apart from the area switch)", async () => {
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Team-Übersicht" })).toBeNull();
    cleanup();
    app.team = { userName: "Chris", loginName: "chris", teamPath: "T", teamReachable: true, area: "team" };
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Team-Übersicht" }));
    app.requestLeave.mock.calls[app.requestLeave.mock.calls.length - 1][0]();
    expect(app.openShelf).toHaveBeenCalledWith("team");
  });

  it("keeps the frame when a view breaks, says so, and gets going again", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = true;
    const View = () => {
      if (broken) throw new Error("Cannot read properties of undefined (reading '0')");
      return <p>Wieder da</p>;
    };
    const { rerender } = render(
      <AppShell>
        <View />
      </AppShell>,
    );
    await act(async () => {});
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Diese Ansicht ließ sich nicht anzeigen");
    expect(alert.textContent).toContain("reading '0'");
    // the navigation still works
    expect(screen.getByRole("button", { name: "Bücherregal" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zur Startseite" }));
    app.requestLeave.mock.calls[app.requestLeave.mock.calls.length - 1][0]();
    expect(app.openShelf).toHaveBeenCalledWith("home");
    // another view: a fresh try
    broken = false;
    app.view = { kind: "shelf", section: "home" };
    rerender(
      <AppShell>
        <View />
      </AppShell>,
    );
    expect(screen.getByText("Wieder da")).toBeInTheDocument();
    quiet.mockRestore();
  });

  it("opens the setup assistant at the start of a new installation", async () => {
    app.team = { userName: "Chris", loginName: "chris", teamPath: null, teamReachable: false, area: "privat", showSetup: true };
    render(<AppShell>x</AppShell>);
    expect(screen.getByRole("dialog", { name: "Einrichtung" }).textContent).toContain("Erster Start");
    fireEvent.click(screen.getByRole("button", { name: "Später" }));
    expect(screen.queryByRole("dialog", { name: "Einrichtung" })).toBeNull();
    expect(api.finishSetup).not.toHaveBeenCalled();
    cleanup();
    render(<AppShell>x</AppShell>);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Aus" }));
    });
    expect(api.finishSetup).toHaveBeenCalledWith(true);
    cleanup();
    render(<AppShell>x</AppShell>);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
    });
    expect(api.finishSetup).toHaveBeenLastCalledWith(false);
    expect(app.refreshTeam).toHaveBeenCalled();
  });

  it("takes the team folder from team.txt into the first setup", async () => {
    app.team = {
      userName: "Chris",
      loginName: "chris",
      teamPath: null,
      teamReachable: false,
      area: "privat",
      showSetup: true,
      presetTeam: "//server/it/Folio-Team",
    };
    render(<AppShell>x</AppShell>);
    expect(screen.getByRole("dialog", { name: "Einrichtung" }).textContent).toContain("Team: //server/it/Folio-Team");
  });

  describe("team folder out of reach", () => {
    const away = { userName: "Chris", loginName: "chris", teamPath: "//server/team", teamReachable: false, area: "team" };

    it("says so instead of showing empty lists, and leads back to the own books", async () => {
      app.team = away;
      render(<AppShell>x</AppShell>);
      const banner = screen.getByRole("alert", { name: "Team-Ordner nicht erreichbar" });
      expect(banner.textContent).toContain("//server/team");
      expect(screen.queryByText("x")).toBeNull();
      fireEvent.click(within(banner).getByRole("button", { name: "Zu meinen Büchern" }));
      app.requestLeave.mock.calls[0][0]();
      expect(app.switchArea).toHaveBeenCalledWith("privat");
    });

    it("keeps checking and opens the team books again once the folder is back", async () => {
      vi.useFakeTimers();
      try {
        app.team = away;
        const { rerender } = render(<AppShell>x</AppShell>);
        app.refreshTeam.mockClear();
        await act(async () => {
          vi.advanceTimersByTime(15_000);
        });
        expect(app.refreshTeam).toHaveBeenCalled();
        expect(app.switchArea).not.toHaveBeenCalled();
        app.team = { ...away, teamReachable: true };
        app.switchArea.mockRejectedValueOnce(new Error("weg"));
        rerender(<AppShell>x</AppShell>);
        // Open pages are saved first.
        expect(app.switchArea).not.toHaveBeenCalled();
        app.refreshTeam.mockClear();
        await act(async () => app.requestLeave.mock.calls[app.requestLeave.mock.calls.length - 1][0]());
        expect(app.switchArea).toHaveBeenCalledWith("team");
        // The folder went again right away: keep checking.
        expect(app.refreshTeam).toHaveBeenCalled();
        expect(screen.queryByRole("alert", { name: "Team-Ordner nicht erreichbar" })).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("does not ask GitHub unless switched on", async () => {
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    expect(upd.newer).not.toHaveBeenCalled();
  });

  it("looks for a newer Folio once and offers it in the bell", async () => {
    localStorage.setItem("folio.updateCheck", "1");
    upd.newer.mockResolvedValueOnce({ version: "0.21.0", url: "https://github.com/Chaozz2go/folio/releases/tag/v0.21.0" });
    render(<AppShell>x</AppShell>);
    await act(async () => {});
    expect(upd.newer).toHaveBeenCalledWith("0.20.0");
    fireEvent.click(await screen.findByRole("button", { name: /Benachrichtigungen \(\d+ neu\)/ }));
    fireEvent.click(screen.getByRole("button", { name: /Folio 0\.21\.0 ist da/ }));
    expect(upd.openUrl).toHaveBeenCalledWith("https://github.com/Chaozz2go/folio/releases/tag/v0.21.0");
  });

  describe("quick note from anywhere", () => {
    it("takes Ctrl+Alt+N in all programs and brings Folio forward", async () => {
      app.requestLeave.mockImplementation((go: () => void) => go());
      api.quickNote.mockResolvedValue({ pageId: "Eingang/01 Notizen/02 Notiz.md", area: "privat" });
      render(<AppShell>x</AppShell>);
      await act(async () => {});
      expect(bg.register).toHaveBeenCalledWith("CommandOrControl+Alt+N", expect.any(Function));
      const fire = bg.register.mock.calls[0][1];
      await act(async () => fire({ state: "Released" }));
      expect(api.quickNote).not.toHaveBeenCalled();
      await act(async () => fire({ state: "Pressed" }));
      expect(app.win.show).toHaveBeenCalled();
      expect(app.win.setFocus).toHaveBeenCalled();
      expect(api.quickNote).toHaveBeenCalledTimes(1);
      // Inside Folio the same keys come in as a key press too: one note, not two.
      await act(async () => {
        fireEvent.keyDown(window, { key: "n", ctrlKey: true, altKey: true });
      });
      expect(api.quickNote).toHaveBeenCalledTimes(1);
    });

    it("gives the keys back when Folio's window goes before they were taken", async () => {
      let done!: () => void;
      bg.register.mockImplementationOnce(() => new Promise<void>((r) => (done = r)));
      const view = render(<AppShell>x</AppShell>);
      await act(async () => {});
      view.unmount();
      await act(async () => done());
      expect(bg.unregister).toHaveBeenCalledWith("CommandOrControl+Alt+N");
    });

    it("can be left to Folio's own window", async () => {
      localStorage.setItem("folio.globalNote", "0");
      render(<AppShell>x</AppShell>);
      await act(async () => {});
      expect(bg.register).not.toHaveBeenCalled();
    });

    it("comes from the tray menu too", async () => {
      app.requestLeave.mockImplementation((go: () => void) => go());
      api.quickNote.mockResolvedValue({ pageId: "Eingang/01 Notizen/02 Notiz.md", area: "privat" });
      render(<AppShell>x</AppShell>);
      await act(async () => {});
      const call = bg.listen.mock.calls.find(([name]) => name === "folio-quick-note")!;
      await act(async () => call[1]());
      expect(api.quickNote).toHaveBeenCalledTimes(1);
    });
  });
});
