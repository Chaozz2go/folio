import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Page } from "../api/types";
import { TabBar } from "./TabBar";

const page = (id: string, title: string, kind = "markdown") => ({ id, title, kind }) as unknown as Page;
const A = page("B/01 K/01 A.md", "Anfang");
const P = page("B/01 K/02 Plan.pdf", "Plan", "pdf");

function show(over: Partial<Parameters<typeof TabBar>[0]> = {}) {
  const props = {
    tabs: [A, P],
    activeId: A.id,
    onOpen: vi.fn(),
    onClose: vi.fn(),
    dirty: false,
    savedAt: null,
    editable: true,
    editing: false,
    busy: false,
    onEdit: vi.fn(),
    onDone: vi.fn(),
    onShowVersions: vi.fn(),
    onExport: vi.fn(),
    bookmarked: false,
    onToggleBookmark: vi.fn(),
    panelOpen: true,
    onTogglePanel: vi.fn(),
    focusMode: false,
    onToggleFocus: vi.fn(),
    onReveal: vi.fn(),
    ...over,
  };
  render(<TabBar {...props} />);
  return props;
}

describe("tab bar of a book", () => {
  afterEach(cleanup);

  it("shows the open pages, marks the current one, switches and closes", () => {
    const p = show();
    const tabs = within(screen.getByRole("navigation", { name: "Geöffnete Seiten" }));
    expect(tabs.getByRole("button", { name: "Anfang" })).toHaveAttribute("aria-current", "page");
    expect(tabs.getByRole("button", { name: "Plan" })).not.toHaveAttribute("aria-current");
    fireEvent.click(tabs.getByRole("button", { name: "Plan" }));
    expect(p.onOpen).toHaveBeenCalledWith(P.id);
    fireEvent.click(tabs.getByRole("button", { name: "Tab Plan schließen" }));
    expect(p.onClose).toHaveBeenCalledWith(P);
  });

  it("does not close the only tab, and offers no closing without onClose", () => {
    show({ tabs: [A] });
    expect(screen.getByRole("button", { name: "Tab Anfang schließen" })).toBeDisabled();
    cleanup();
    show({ onClose: undefined });
    expect(screen.queryByRole("button", { name: /schließen/ })).toBeNull();
  });

  it("says whether the page is saved", () => {
    show({ dirty: true });
    expect(screen.getByRole("status")).toHaveTextContent("Speichert…");
    cleanup();
    show({ dirty: false });
    expect(screen.getByRole("status")).toHaveTextContent("gespeichert");
  });

  it("switches between reading and editing; no editing while the sidebar is busy or for a page that cannot be edited", () => {
    const p = show();
    fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
    expect(p.onEdit).toHaveBeenCalled();
    cleanup();
    const q = show({ editing: true });
    fireEvent.click(screen.getByRole("button", { name: /Fertig/ }));
    expect(q.onDone).toHaveBeenCalled();
    cleanup();
    show({ busy: true });
    expect(screen.getByRole("button", { name: /Bearbeiten/ })).toBeDisabled();
    cleanup();
    show({ editable: false });
    expect(screen.queryByRole("button", { name: /Bearbeiten/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Verlauf" })).toBeNull();
  });

  it("has the rarer actions in a menu that closes after a choice", () => {
    const p = show({ bookmarked: true });
    const more = screen.getByRole("button", { name: "Weitere Aktionen" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    const menu = within(screen.getByRole("menu"));
    expect(menu.getByRole("menuitem", { name: /Lesezeichen entfernen/ })).toBeInTheDocument();
    fireEvent.click(menu.getByRole("menuitem", { name: /Im Explorer zeigen/ }));
    expect(p.onReveal).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("offers no side panel switch in focus mode", () => {
    show({ focusMode: true });
    fireEvent.click(screen.getByRole("button", { name: "Weitere Aktionen" }));
    expect(screen.getByRole("menuitem", { name: /Seitenleiste/ })).toBeDisabled();
    expect(screen.getByRole("menuitem", { name: /Fokusmodus beenden/ })).toBeInTheDocument();
  });
});
