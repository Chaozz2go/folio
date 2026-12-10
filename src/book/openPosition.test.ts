// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Book } from "../api/types";
import { idAtPosition, layoutOf, moveInLayout, removeFromLayout, reorderLayout } from "./openPosition";

const mkBook = (chapters: [string, string[]][]): Book => ({
  summary: { id: "B", title: "B", color: "#c0392b", cover: null, chapterCount: 0, pageCount: 0, regal: null },
  chapters: chapters.map(([ch, pages]) => ({
    id: `B/${ch}`,
    title: ch.slice(3),
    pages: pages.map((p) => ({ id: `B/${ch}/${p}.md`, title: p.slice(3), kind: "markdown" as const })),
  })),
});

// Every page is titled "Neue Seite" and both chapters are titled "Neu".
const before = mkBook([
  ["01 Neu", ["01 Neue Seite", "02 Neue Seite", "03 Neue Seite"]],
  ["02 Neu", ["01 Neue Seite", "02 Neue Seite"]],
]);
const OPEN = "B/01 Neu/02 Neue Seite.md";

describe("open page position", () => {
  it("unchanged layout maps to the same position, a vanished position to null", () => {
    expect(idAtPosition(before, layoutOf(before), OPEN)).toBe(OPEN);
    const shorter = mkBook([["01 Neu", ["01 Neue Seite"]]]);
    expect(idAtPosition(shorter, layoutOf(before), OPEN)).toBeNull();
  });

  it("follows a page moved in front of the open page", () => {
    const layout = moveInLayout(layoutOf(before), "B/01 Neu/03 Neue Seite.md", "B/01 Neu", 0);
    const fresh = mkBook([
      ["01 Neu", ["01 Neue Seite", "02 Neue Seite", "03 Neue Seite"]],
      ["02 Neu", ["01 Neue Seite", "02 Neue Seite"]],
    ]);
    expect(idAtPosition(fresh, layout, OPEN)).toBe("B/01 Neu/03 Neue Seite.md");
  });

  it("follows the open page itself to the target chapter and index", () => {
    const layout = moveInLayout(layoutOf(before), OPEN, "B/02 Neu", 1);
    const fresh = mkBook([
      ["01 Neu", ["01 Neue Seite", "02 Neue Seite"]],
      ["02 Neu", ["01 Neue Seite", "02 Neue Seite", "03 Neue Seite"]],
    ]);
    expect(idAtPosition(fresh, layout, OPEN)).toBe("B/02 Neu/02 Neue Seite.md");
    // an index past the end appends
    const appended = moveInLayout(layoutOf(before), OPEN, "B/02 Neu", 99);
    expect(idAtPosition(fresh, appended, OPEN)).toBe("B/02 Neu/03 Neue Seite.md");
  });

  it("moving a page out of the open page's chapter, from before it, shifts it up", () => {
    const layout = moveInLayout(layoutOf(before), "B/01 Neu/01 Neue Seite.md", "B/02 Neu", 0);
    const fresh = mkBook([
      ["01 Neu", ["01 Neue Seite", "02 Neue Seite"]],
      ["02 Neu", ["01 Neue Seite", "02 Neue Seite", "03 Neue Seite"]],
    ]);
    expect(idAtPosition(fresh, layout, OPEN)).toBe("B/01 Neu/01 Neue Seite.md");
  });

  it("follows the open page's chapter when chapters are reordered", () => {
    const layout = reorderLayout(layoutOf(before), ["B/02 Neu", "B/01 Neu"]);
    const fresh = mkBook([
      ["01 Neu", ["01 Neue Seite", "02 Neue Seite"]],
      ["02 Neu", ["01 Neue Seite", "02 Neue Seite", "03 Neue Seite"]],
    ]);
    expect(idAtPosition(fresh, layout, OPEN)).toBe("B/02 Neu/02 Neue Seite.md");
  });

  it("deleting a chapter before the open page's chapter moves it up", () => {
    const open = "B/02 Neu/02 Neue Seite.md";
    const layout = removeFromLayout(layoutOf(before), "B/01 Neu");
    const fresh = mkBook([["01 Neu", ["01 Neue Seite", "02 Neue Seite"]]]);
    expect(idAtPosition(fresh, layout, open)).toBe("B/01 Neu/02 Neue Seite.md");
  });

  it("a deleted open page (or its chapter) has no position", () => {
    expect(idAtPosition(before, removeFromLayout(layoutOf(before), OPEN), OPEN)).toBeNull();
    expect(idAtPosition(before, removeFromLayout(layoutOf(before), "B/01 Neu"), OPEN)).toBeNull();
    expect(idAtPosition(before, layoutOf(before), null)).toBeNull();
  });
});
