import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { AppStateProvider, Pane, useApp } from "../state/AppState";
import { AppTabs } from "./AppTabs";

vi.mock("../api/shelf", () => ({
  getShelfPath: () => Promise.resolve("C:/R"),
  setShelfPath: vi.fn(),
  switchArea: () => Promise.resolve("C:/T"),
  teamInfo: () => Promise.reject(new Error("kein Backend")),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));

let app: ReturnType<typeof useApp>;
function Probe() {
  app = useApp();
  const v = app.view;
  return <output data-testid="view">{v.kind === "book" ? `${v.bookId}|${v.pageId ?? ""}` : "regal"}</output>;
}

/** A half that shows what it sees and registers a leave guard. */
function Half({ name, log }: { name: string; log: string[] }) {
  const { view, setLeaveGuard, paneActive } = useApp();
  useEffect(() => {
    setLeaveGuard((next) => {
      log.push(`sichert ${name}`);
      next();
    });
    return () => setLeaveGuard(null);
  }, [setLeaveGuard]);
  return (
    <section data-testid={`half-${name}`} data-active={paneActive ? "ja" : "nein"}>
      {view.kind === "book" ? view.bookId : ""}
    </section>
  );
}

async function setup() {
  render(
    <AppStateProvider>
      <AppTabs />
      <Probe />
    </AppStateProvider>,
  );
  await act(async () => {});
}

const tabNames = () => screen.queryAllByRole("tab").map((t) => t.textContent);

describe("tabs of the app", () => {
  it("opens books in the tab in front and new tabs only on request", async () => {
    await setup();
    expect(screen.queryByRole("tablist")).toBeNull();
    act(() => app.openBook("A", "A/1.md"));
    act(() => app.setTabTitle?.(app.tabs!.active!, "Eins", "#c00", "A"));
    expect(tabNames()).toEqual(["Eins"]);
    act(() => app.openBook("B"));
    expect(app.tabs!.tabs).toHaveLength(1);
    expect(screen.getByTestId("view").textContent).toBe("B|");
    act(() => app.openBook("C", "C/2.md", { newTab: true }));
    expect(app.tabs!.tabs).toHaveLength(2);
    expect(screen.getByTestId("view").textContent).toBe("C|C/2.md");
  });

  it("switches like a browser, also back from the shelf, and closes to the shelf", async () => {
    await setup();
    act(() => app.openBook("A"));
    act(() => app.openBook("B", null, { newTab: true }));
    const [a, b] = app.tabs!.tabs.map((t) => t.key);
    act(() => app.setTabTitle?.(a, "Buch A", null));
    act(() => app.setTabTitle?.(b, "Buch B", null));
    fireEvent.click(screen.getByRole("tab", { name: /Buch A/ }));
    expect(screen.getByTestId("view").textContent).toBe("A|");
    act(() => app.openShelf());
    expect(screen.getByTestId("view").textContent).toBe("regal");
    expect(tabNames()).toEqual(["Buch A", "Buch B"]);
    fireEvent.click(screen.getByRole("tab", { name: /Buch B/ }));
    expect(screen.getByTestId("view").textContent).toBe("B|");
    fireEvent.click(screen.getByRole("button", { name: "Tab „Buch B“ schließen" }));
    expect(screen.getByTestId("view").textContent).toBe("A|");
    fireEvent(screen.getByRole("tab", { name: /Buch A/ }).parentElement!, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(screen.getByTestId("view").textContent).toBe("regal");
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("shows two tabs side by side; each half sees its own book, keys go to the one in front", async () => {
    const log: string[] = [];
    function Halves() {
      const { tabs } = useApp();
      return (
        <>
          {tabs?.tabs
            .filter((t) => t.key === tabs.active || t.key === tabs.split)
            .map((t) => (
              <Pane key={t.key} tabKey={t.key} active={t.key === tabs.active}>
                <Half name={t.bookId} log={log} />
              </Pane>
            ))}
        </>
      );
    }
    render(
      <AppStateProvider>
        <AppTabs />
        <Probe />
        <Halves />
      </AppStateProvider>,
    );
    await act(async () => {});
    act(() => app.openBook("A"));
    act(() => app.openBook("B", null, { newTab: true }));
    const [a, b] = app.tabs!.tabs.map((t) => t.key);
    act(() => app.setTabTitle?.(a, "Buch A", null));
    act(() => app.setTabTitle?.(b, "Buch B", null));
    fireEvent.contextMenu(screen.getByRole("tab", { name: /Buch A/ }).parentElement!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Nebeneinander anzeigen" }));
    expect(screen.getByTestId("half-A").textContent).toBe("A");
    expect(screen.getByTestId("half-B").textContent).toBe("B");
    expect(screen.getByTestId("half-B").dataset.active).toBe("ja");
    expect(screen.getByTestId("half-A").dataset.active).toBe("nein");

    // leaving the view saves both halves
    log.length = 0;
    act(() => app.requestLeave(() => log.push("weiter")));
    expect(log).toEqual(expect.arrayContaining(["sichert A", "sichert B"]));
    expect(log[log.length - 1]).toBe("weiter");

    act(() => app.selectTab?.(a));
    expect(screen.getByTestId("half-A").dataset.active).toBe("ja");
    fireEvent.click(screen.getByRole("button", { name: "Nebeneinander beenden" }));
    expect(screen.queryByTestId("half-B")).toBeNull();
  });

  it("closes all tabs when changing to the other area", async () => {
    await setup();
    act(() => app.openBook("A"));
    act(() => app.openBook("B", null, { newTab: true }));
    await act(async () => app.switchArea?.("team"));
    expect(app.tabs!.tabs).toHaveLength(0);
    expect(screen.getByTestId("view").textContent).toBe("regal");
  });
});
