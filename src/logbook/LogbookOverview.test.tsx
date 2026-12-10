import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import type { LogbookOverview as Data, LogEntry } from "../api/types";
import { LogbookOverview } from "./LogbookOverview";

const app = vi.hoisted(() => ({
  openBook: vi.fn(),
  requestLeave: vi.fn((go: () => void) => go()),
  team: { userName: "Chris" },
  changed: null as null | ((ids: string[]) => void),
}));
vi.mock("../state/AppState", () => ({
  useApp: () => app,
  useShelfChanged: (cb: (ids: string[]) => void) => {
    app.changed = cb;
  },
}));
vi.mock("../api/shelf", () => ({
  logbookOverview: vi.fn(),
  createLogbook: vi.fn(),
  addServer: vi.fn(),
  appendLog: vi.fn(),
  saveImage: vi.fn(),
  saveFile: vi.fn(),
}));
const api = vi.mocked(shelfApi);
const jump = vi.hoisted(() => vi.fn());
vi.mock("../search/jump", () => ({ requestJump: jump }));

const entry = (server: string, time: string, kind: string | null, text: string, extra: Partial<LogEntry> = {}): LogEntry => ({
  bookId: "L",
  pageId: `L/01 Server/${server}.md`,
  server,
  time,
  at: time,
  user: "Anna",
  kind,
  text,
  attachments: false,
  ...extra,
});
const DATA: Data = {
  books: [{ id: "L", title: "Server-Logbuch" }],
  servers: [
    { bookId: "L", pageId: "L/01 Server/DC01.md", title: "DC01", count: 2, last: entry("DC01", "02.12.2026 10:15", null, "Neustart") },
    {
      bookId: "L",
      pageId: "L/01 Server/FS01.md",
      title: "FS01",
      count: 1,
      last: entry("FS01", "03.12.2026 08:30", "Störung", "Platte voll", { attachments: true }),
    },
  ],
  recent: [
    entry("FS01", "03.12.2026 08:30", "Störung", "Platte voll", { attachments: true }),
    entry("DC01", "02.12.2026 10:15", null, "Neustart"),
    entry("DC01", "01.12.2026 09:00", "Wartung", "Updates"),
  ],
};

// Every test starts without a draft from the one before.
import { forgetDrafts } from "../incident/EntryComposer";
afterEach(() => forgetDrafts());

describe("LogbookOverview: a click on an entry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.logbookOverview.mockResolvedValue(DATA);
  });
  afterEach(cleanup);

  it("opens the server page right at that entry", async () => {
    render(<LogbookOverview onError={vi.fn()} />);
    const list = await screen.findByRole("list", { name: "Neueste Einträge" });
    fireEvent.click(within(list).getByText("Neustart").closest("button")!);
    expect(app.openBook).toHaveBeenCalledWith("L", "L/01 Server/DC01.md");
    expect(jump).toHaveBeenCalledWith("L/01 Server/DC01.md", "02.12.2026 10:15 Anna Neustart");
  });
});

describe("LogbookOverview history", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.logbookOverview.mockResolvedValue(DATA);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("looks through a whole period, for chosen servers and a kind", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 3, 12, 0));
    render(<LogbookOverview onError={vi.fn()} />);
    await screen.findByRole("list", { name: "Neueste Einträge" });
    expect(api.logbookOverview).toHaveBeenLastCalledWith(null);
    await act(async () => void fireEvent.change(screen.getByLabelText("Zeitraum"), { target: { value: "24h" } }));
    expect(api.logbookOverview).toHaveBeenLastCalledWith("2026-12-02 12:00");
    // Only DC01 (several servers can be chosen together).
    const servers = screen.getByRole("group", { name: "Server im Verlauf" });
    fireEvent.click(within(servers).getByRole("button", { name: "DC01" }));
    const list = screen.getByRole("list", { name: "Neueste Einträge" });
    expect(within(list).queryByText("Platte voll")).toBeNull();
    expect(within(list).getByText("Neustart")).toBeInTheDocument();
    expect(document.querySelector(".logbook-count")).toHaveTextContent("2 Einträge");
    fireEvent.click(screen.getByRole("button", { name: "Wartung" }));
    expect(within(list).queryByText("Neustart")).toBeNull();
    expect(document.querySelector(".logbook-count")).toHaveTextContent("1 Eintrag");
  });
});

describe("LogbookOverview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.logbookOverview.mockResolvedValue(DATA);
  });
  afterEach(cleanup);

  it("enters something for a chosen server right here", async () => {
    api.appendLog.mockResolvedValue(undefined);
    render(<LogbookOverview onError={vi.fn()} />);
    await screen.findAllByText("FS01");
    fireEvent.change(screen.getByLabelText("Server"), { target: { value: "L/01 Server/FS01.md" } });
    fireEvent.click(screen.getByRole("radio", { name: /Wartung/ }));
    const input = screen.getByLabelText("Neuer Eintrag im Logbuch von FS01");
    fireEvent.change(input, { target: { value: "Platte getauscht" } });
    await act(async () => fireEvent.keyDown(input, { key: "Enter" }));
    expect(api.appendLog).toHaveBeenCalledWith("L/01 Server/FS01.md", "Platte getauscht", "Wartung", expect.any(Date));
    expect(api.logbookOverview).toHaveBeenCalledTimes(2);
  });

  it("shows each server with its last entry, and opens its page", async () => {
    render(<LogbookOverview onError={vi.fn()} />);
    const card = within(await screen.findByRole("region", { name: "Alle Server" })).getByRole("button", { name: /^DC01/ }) as HTMLElement;
    expect(card.textContent).toContain("Neustart");
    expect(card.textContent).toContain("2 Einträge");
    fireEvent.click(card);
    expect(app.openBook).toHaveBeenCalledWith("L", "L/01 Server/DC01.md");
  });

  it("lists the newest entries of all servers, filtered by kind", async () => {
    render(<LogbookOverview onError={vi.fn()} />);
    const list = await screen.findByRole("list", { name: "Neueste Einträge" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Störung" }));
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual([expect.stringContaining("Platte voll")]);
  });

  it("adds a server", async () => {
    api.addServer.mockResolvedValue("L/01 Server/SQL01.md");
    render(<LogbookOverview onError={vi.fn()} />);
    await screen.findAllByText("FS01");
    fireEvent.click(screen.getByRole("button", { name: /Server hinzufügen/ }));
    const dialog = screen.getByRole("dialog", { name: "Server hinzufügen" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "SQL01" } });
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Hinzufügen" })));
    expect(api.addServer).toHaveBeenCalledWith("L", "SQL01");
  });

  it("offers to set up a logbook when there is none", async () => {
    api.logbookOverview.mockResolvedValue({ books: [], servers: [], recent: [] });
    api.createLogbook.mockResolvedValue({ id: "Server-Logbuch" } as never);
    render(<LogbookOverview onError={vi.fn()} />);
    const create = await screen.findByRole("button", { name: "Server-Logbuch anlegen" });
    await act(async () => fireEvent.click(create));
    expect(api.createLogbook).toHaveBeenCalledWith("Server-Logbuch");
  });

  it("keeps what is being written when someone else adds a server meanwhile", async () => {
    vi.useFakeTimers();
    try {
      render(<LogbookOverview onError={vi.fn()} />);
      await act(async () => {});
      const input = screen.getByLabelText("Neuer Eintrag im Logbuch von DC01");
      fireEvent.change(input, { target: { value: "halb geschrieben" } });
      api.logbookOverview.mockResolvedValue({
        ...DATA,
        servers: [{ bookId: "L", pageId: "L/01 Server/APP01.md", title: "APP01", count: 0, last: null }, ...DATA.servers],
      });
      await act(async () => {
        app.changed?.(["L/01 Server/APP01.md"]);
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(api.logbookOverview).toHaveBeenCalledTimes(2);
      expect(screen.getByLabelText("Neuer Eintrag im Logbuch von DC01")).toHaveValue("halb geschrieben");
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads again only for changes in a logbook, and only once for a burst", async () => {
    vi.useFakeTimers();
    try {
      render(<LogbookOverview onError={vi.fn()} />);
      await act(async () => {});
      api.logbookOverview.mockClear();
      await act(async () => {
        app.changed?.(["IT-Handbuch/01 Netz/01 VLAN.md"]);
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(api.logbookOverview).not.toHaveBeenCalled();
      await act(async () => {
        app.changed?.(["L/01 Server/DC01.md"]);
        app.changed?.(["L/01 Server/FS01.md"]);
        app.changed?.(["L"]);
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(api.logbookOverview).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
