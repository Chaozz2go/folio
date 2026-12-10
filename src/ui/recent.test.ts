import { beforeEach, describe, expect, it } from "vitest";
import { forwardRecent, lastPageKey, noteTime, noteTitle, recentPages, rememberPage } from "./recent";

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
    // one note page a day; each click adds the time as a heading
    expect(noteTitle(new Date(2026, 11, 1, 15, 20))).toBe("Notizen 01.12.2026");
    expect(noteTime(new Date(2026, 11, 1, 9, 5))).toBe("09:05");
  });

  describe("Regal folders", () => {
    beforeEach(() => localStorage.clear());
    it("follow a book into a Regal", () => {
      rememberPage("C:/R", { pageId: "Max/01 K/01 S.md", bookId: "Max", title: "S", bookTitle: "Max" });
      rememberPage("C:/R", { pageId: "IT/01 K/01 T.md", bookId: "IT", title: "T", bookTitle: "IT" });
      forwardRecent("C:/R", "Max", "2025/Max");
      const pages = recentPages("C:/R");
      expect(pages.map((p) => [p.pageId, p.bookId])).toEqual([
        ["IT/01 K/01 T.md", "IT"],
        ["2025/Max/01 K/01 S.md", "2025/Max"],
      ]);
    });
  });

  it("the last page of a moved book follows it", () => {
    localStorage.setItem(lastPageKey("C:/R", "Max"), "Max/01 K/03 S.md");
    forwardRecent("C:/R", "Max", "2025/Max");
    expect(localStorage.getItem(lastPageKey("C:/R", "2025/Max"))).toBe("2025/Max/01 K/03 S.md");
    expect(localStorage.getItem(lastPageKey("C:/R", "Max"))).toBeNull();
  });
});
