// @vitest-environment node
import { describe, expect, it } from "vitest";
import { closeTab, dropBook, focus, forwardBook, openBeside, openIn, openInTab, retitle, type Tab, type Tabs } from "./tabs";

const empty: Tabs = { tabs: [], active: null, split: null };
let n = 0;
const key = () => `t${++n}`;

describe("tabs", () => {
  it("opens the first book in a tab of its own", () => {
    const t = openIn(empty, "A", "A/1.md", false, key);
    expect(t.tabs).toHaveLength(1);
    expect(t.tabs[0]).toMatchObject({ bookId: "A", pageId: "A/1.md" });
    expect(t.active).toBe(t.tabs[0].key);
  });

  it("shows what is opened in the tab one is in", () => {
    const one = openIn(empty, "A", "A/1.md", false, key);
    const two = openIn(one, "B", "B/2.md", false, key);
    expect(two.tabs).toHaveLength(1);
    expect(two.tabs[0]).toMatchObject({ key: one.active, bookId: "B", pageId: "B/2.md" });
  });

  it("opens a new tab only when asked, right after the active one", () => {
    let t = openIn(empty, "A", null, false, key);
    t = openIn(t, "B", null, true, key);
    const b = t.active;
    t = { ...t, active: t.tabs[0].key };
    t = openIn(t, "C", null, true, key);
    expect(t.tabs.map((x) => x.bookId)).toEqual(["A", "C", "B"]);
    expect(t.tabs.find((x) => x.key === b)?.bookId).toBe("B");
  });

  it("goes to the neighbour when the active tab closes, and to the shelf after the last", () => {
    let t = openIn(empty, "A", null, false, key);
    t = openIn(t, "B", null, true, key);
    t = openIn(t, "C", null, true, key);
    const [a, b, c] = t.tabs.map((x) => x.key);
    t = { ...t, active: b };
    t = closeTab(t, b);
    expect(t.active).toBe(c);
    t = closeTab(t, c);
    expect(t.active).toBe(a);
    t = closeTab(t, a);
    expect(t).toEqual(empty);
  });

  it("closing a tab in the background keeps the one in front", () => {
    let t = openIn(empty, "A", null, false, key);
    t = openIn(t, "B", null, true, key);
    const front = t.active;
    t = closeTab(t, t.tabs[0].key);
    expect(t.active).toBe(front);
  });

  it("ends side by side when one of the two closes", () => {
    let t = openIn(empty, "A", null, false, key);
    t = openIn(t, "B", null, true, key);
    t = { ...t, split: t.tabs[0].key };
    t = closeTab(t, t.tabs[0].key);
    expect(t.split).toBeNull();
    t = openIn(t, "C", null, true, key);
    t = { ...t, split: t.tabs[0].key };
    t = closeTab(t, t.active!);
    expect(t.split).toBeNull();
    expect(t.tabs).toHaveLength(1);
  });

  it("brings a tab to the front; side by side, the halves swap focus", () => {
    let t = openIn(empty, "A", null, false, key);
    t = openIn(t, "B", null, true, key);
    t = openIn(t, "C", null, true, key);
    const [a, b, c] = t.tabs.map((x) => x.key);
    expect(focus(t, a).active).toBe(a);
    t = { ...t, active: a, split: b };
    expect(focus(t, b)).toMatchObject({ active: b, split: a });
    // a tab outside the pair takes the place of the half in front
    expect(focus(t, c)).toMatchObject({ active: c, split: b });
    expect(focus(t, "weg")).toBe(t);
  });

  it("opens in a given half", () => {
    let t = openIn(empty, "A", null, false, key);
    t = openIn(t, "B", null, true, key);
    const [a, b] = t.tabs.map((x) => x.key);
    t = { ...t, active: a, split: b };
    t = openIn(focus(t, b), "C", "C/1.md", false, key);
    expect(t.tabs.map((x) => x.bookId)).toEqual(["A", "C"]);
    expect(t).toMatchObject({ active: b, split: a });
  });

  it("opens in a half without bringing it to the front, and not at all in a tab that is gone", () => {
    let t = openIn(empty, "A", null, false, key);
    t = openIn(t, "B", null, true, key);
    const [a, b] = t.tabs.map((x) => x.key);
    t = { ...t, active: b, split: a };
    const after = openInTab(t, a, "A", "A/2.md");
    expect(after).toMatchObject({ active: b, split: a });
    expect(after.tabs.find((x) => x.key === a)?.pageId).toBe("A/2.md");
    expect(openInTab(t, "weg", "X", null)).toBe(t);
  });

  it("keeps the half a new tab was opened from beside it", () => {
    let t = openIn(empty, "Incident", null, false, key);
    t = openIn(t, "Handbuch", null, true, key);
    const [inc, hb] = t.tabs.map((x) => x.key);
    t = { ...t, active: inc, split: hb };
    t = openIn(t, "Runbooks", "Runbooks/r.md", true, key);
    expect(t.split).toBe(inc);
    expect(t.tabs.find((x) => x.key === t.active)?.bookId).toBe("Runbooks");
  });

  it("follows a book that moved, its pages too", () => {
    let t = openIn(empty, "Rust", "Rust/01 K/01 S.md", false, key);
    t = openIn(t, "Go", null, true, key);
    const moved = forwardBook(t, "Rust", "Code/Rust");
    expect(moved.tabs.map((x) => [x.bookId, x.pageId])).toEqual([
      ["Code/Rust", "Code/Rust/01 K/01 S.md"],
      ["Go", null],
    ]);
    expect(forwardBook(t, "Python", "Code/Python")).toBe(t);
    // "Rust 2" is another book, not below "Rust"
    expect(forwardBook(openIn(empty, "Rust 2", "Rust 2/a.md", false, key), "Rust", "X").tabs[0].bookId).toBe("Rust 2");
  });

  it("closes the tabs of a book that is gone", () => {
    let t = openIn(empty, "Rust", null, false, key);
    t = openIn(t, "Go", null, true, key);
    t = openIn(t, "Rust", "Rust/a.md", true, key);
    const left = dropBook(t, "Rust");
    expect(left.tabs.map((x) => x.bookId)).toEqual(["Go"]);
    expect(left.active).toBe(left.tabs[0].key);
    expect(dropBook(openIn(empty, "Rust", null, false, key), "Rust")).toEqual(empty);
  });

  it("names a tab after what it shows", () => {
    const t = openIn(empty, "A", null, false, key);
    expect(retitle(t, t.active!, "Netzwerk", "#123").tabs[0]).toMatchObject({ title: "Netzwerk", color: "#123" });
    expect(retitle(t, "weg", "x", null)).toBe(t);
  });

  it("opens a book beside the one in front, in a new tab right after it", () => {
    let t = openIn(empty, "A", null, false, key);
    t = openIn(t, "C", null, true, key);
    t = { ...t, active: t.tabs[0].key };
    const a = t.active;
    t = openBeside(t, "B", "B/1.md", key);
    expect(t.tabs.map((x) => x.bookId)).toEqual(["A", "B", "C"]);
    expect(t.active).toBe(a);
    expect(t.tabs.find((x) => x.key === t.split)).toMatchObject({ bookId: "B", pageId: "B/1.md" });
  });

  it("replaces the other half when opening beside a pair, keeping its tab", () => {
    let t = openIn(empty, "A", null, false, key);
    t = openBeside(t, "B", null, key);
    const b = t.split;
    t = openBeside(t, "C", null, key);
    expect(t.tabs).toHaveLength(3);
    expect(t.split).not.toBe(b);
    expect(t.tabs.find((x) => x.key === t.split)?.bookId).toBe("C");
    expect(t.tabs.find((x) => x.key === t.active)?.bookId).toBe("A");
  });

  it("opens beside nothing as the first tab", () => {
    const t = openBeside(empty, "A", null, key);
    expect(t.tabs).toHaveLength(1);
    expect(t.active).toBe(t.tabs[0].key);
    expect(t.split).toBeNull();
  });
});

export type { Tab };
