import { describe, expect, it } from "vitest";
import type { Page } from "../api/types";
import { neighbors, nextTabs } from "./flip";

const p = (id: string, kind: Page["kind"] = "markdown"): Page => ({ id, title: id, kind });
const pages = [p("B/01 A/01 x.md"), p("B/01 A/02 a.pdf", "pdf"), p("B/02 C/01 b.pdf", "pdf"), p("B/02 C/02 bild.png", "file")];

describe("neighbors", () => {
  it("follows the sidebar order across chapters", () => {
    expect(neighbors(pages, "B/01 A/02 a.pdf")).toEqual({ prev: pages[0], next: pages[2] });
  });
  it("has nothing before the first and after the last page", () => {
    expect(neighbors(pages, pages[0].id).prev).toBeNull();
    expect(neighbors(pages, pages[3].id).next).toBeNull();
  });
  it("knows no neighbours of a page that is gone", () => {
    expect(neighbors(pages, "B/weg.md")).toEqual({ prev: null, next: null });
  });
});

describe("nextTabs", () => {
  it("swaps the page in place when flipping", () => {
    expect(nextTabs(["X", pages[0].id, "Y"], pages, pages[1].id, pages[0].id)).toEqual(["X", pages[1].id, "Y"]);
  });
  it("lets a PDF from the sidebar reuse the open PDF tab", () => {
    expect(nextTabs([pages[0].id, pages[1].id], pages, pages[2].id, null)).toEqual([pages[0].id, pages[2].id]);
  });
  it("lets a file reuse the open file tab, not the PDF tab", () => {
    expect(nextTabs([pages[1].id], pages, pages[3].id, null)).toEqual([pages[1].id, pages[3].id]);
    expect(nextTabs([p("B/x.png").id], [...pages, p("B/x.png", "file")], pages[3].id, null)).toEqual([pages[3].id]);
  });
  it("gives text pages tabs of their own", () => {
    expect(nextTabs([pages[1].id], pages, pages[0].id, null)).toEqual([pages[1].id, pages[0].id]);
  });
  it("leaves the tabs alone for a page already open", () => {
    expect(nextTabs([pages[1].id, pages[2].id], pages, pages[2].id, null)).toEqual([pages[1].id, pages[2].id]);
    expect(nextTabs([pages[0].id, pages[1].id], pages, pages[1].id, pages[0].id)).toEqual([pages[1].id]);
  });
});
