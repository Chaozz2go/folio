import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Bell } from "./Bell";
import type { MyMention } from "../api/types";

const mention = (extra: Partial<MyMention> = {}): MyMention => ({
  area: "privat",
  pageId: "B/01 K/01 Netz.md",
  bookId: "B",
  bookTitle: "Handbuch",
  pageTitle: "Netz",
  line: 0,
  text: "@Patrick bitte prüfen",
  comment: "c1",
  by: "Lisa",
  at: 1,
  ...extra,
});

describe("Bell", () => {
  afterEach(cleanup);
  const props = () => ({ onMention: vi.fn(), onTasks: vi.fn(), onBackups: vi.fn() });

  it("shows what is new and goes there", () => {
    const p = props();
    render(<Bell mentions={[mention()]} urgent={2} backup="Die letzte Sicherung ist 6 Tage alt." {...p} />);
    const bell = screen.getByRole("button", { name: "Benachrichtigungen (3 neu)" });
    expect(bell.querySelector(".bell-dot")).not.toBeNull();
    fireEvent.click(bell);
    const list = screen.getByRole("dialog", { name: "Benachrichtigungen" });
    expect(list.textContent).toContain("Lisa");
    expect(list.textContent).toContain("Netz");
    fireEvent.click(within(list).getByRole("button", { name: /Lisa/ }));
    expect(p.onMention).toHaveBeenCalledWith(mention());
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(bell);
    fireEvent.click(screen.getByRole("button", { name: /2 Aufgaben/ }));
    expect(p.onTasks).toHaveBeenCalled();
    fireEvent.click(bell);
    fireEvent.click(screen.getByRole("button", { name: /6 Tage alt/ }));
    expect(p.onBackups).toHaveBeenCalled();
  });

  it("says nothing new, and closes on Escape and outside clicks", () => {
    render(<Bell mentions={[]} urgent={0} backup={null} {...props()} />);
    const bell = screen.getByRole("button", { name: "Benachrichtigungen" });
    expect(bell.querySelector(".bell-dot")).toBeNull();
    fireEvent.click(bell);
    expect(screen.getByRole("dialog").textContent).toContain("Nichts Neues");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(bell);
    fireEvent.click(bell);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("tells about a newer Folio and opens its download page", () => {
    const onUpdate = vi.fn();
    render(
      <Bell
        mentions={[]}
        urgent={0}
        backup={null}
        update={{ version: "0.21.0", url: "https://github.com/Chaozz2go/folio/releases/tag/v0.21.0" }}
        onUpdate={onUpdate}
        {...props()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Benachrichtigungen (1 neu)" }));
    fireEvent.click(screen.getByRole("button", { name: /Folio 0\.21\.0 ist da/ }));
    expect(onUpdate).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
