// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Page } from "../api/types";
import { neighbors } from "./flip";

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
