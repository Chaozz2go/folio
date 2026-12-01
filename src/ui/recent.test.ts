import { beforeEach, describe, expect, it } from "vitest";
import { noteTitle, recentPages, rememberPage } from "./recent";

describe("recent pages", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the last opened page first, once, per shelf", () => {
    const p = (id: string) => ({ pageId: id, bookId: "B", title: id, bookTitle: "Buch" });
    rememberPage("/a", p("1"));
    rememberPage("/a", p("2"));
    rememberPage("/a", p("1"));
    rememberPage("/b", p("3"));
    expect(recentPages("/a").map((r) => r.pageId)).toEqual(["1", "2"]);
    expect(recentPages("/b").map((r) => r.pageId)).toEqual(["3"]);
  });

  it("keeps at most twelve and survives garbage", () => {
    for (let i = 0; i < 20; i++) rememberPage(null, { pageId: `${i}`, bookId: "B", title: "", bookTitle: "" });
    expect(recentPages(null)).toHaveLength(12);
    localStorage.setItem("folio.recentPages.null", "{kaputt");
    expect(recentPages(null)).toEqual([]);
  });

  it("names quick notes after date and time", () => {
    expect(noteTitle(new Date(2026, 11, 1, 15, 20))).toBe("Notiz 01.12.2026 15.20");
  });
});
