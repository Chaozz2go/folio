import { describe, expect, it } from "vitest";
import { closeTab, focus, openIn, retitle, type Tab, type Tabs } from "./tabs";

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

  it("names a tab after what it shows", () => {
    const t = openIn(empty, "A", null, false, key);
    expect(retitle(t, t.active!, "Netzwerk", "#123").tabs[0]).toMatchObject({ title: "Netzwerk", color: "#123" });
    expect(retitle(t, "weg", "x", null)).toBe(t);
  });
});

export type { Tab };
