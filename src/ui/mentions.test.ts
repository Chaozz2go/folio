import { beforeEach, describe, expect, it } from "vitest";
import type { MyMention } from "../api/types";
import { markSeen, takeNew, unseen } from "./mentions";

const m = (text: string, extra: Partial<MyMention> = {}): MyMention => ({
  area: "team",
  pageId: "IT/01 K/01 Netz.md",
  bookId: "IT",
  bookTitle: "IT",
  pageTitle: "Netz",
  line: 2,
  text,
  comment: null,
  by: "",
  at: 0,
  ...extra,
});

describe("mentions on this computer", () => {
  beforeEach(() => localStorage.clear());

  it("announces nothing the very first time: what was there before is no news", () => {
    expect(takeNew([m("@Chris alt"), m("@Chris auch alt")], "Chris")).toEqual([]);
    expect(takeNew([m("@Chris alt"), m("@Chris neu")], "Chris").map((x) => x.text)).toEqual(["@Chris neu"]);
  });

  it("does not announce what I wrote myself in a comment", () => {
    takeNew([], "Chris");
    expect(takeNew([m("@Chris selbst", { comment: "c9", by: "Chris" })], "Chris")).toEqual([]);
  });

  it("announces a new mention once", () => {
    takeNew([], "Chris");
    const list = [m("@Chris schau"), m("@Chris Kommentar", { comment: "c1", by: "Anna" })];
    expect(takeNew(list)).toHaveLength(2);
    expect(takeNew(list)).toHaveLength(0);
    expect(takeNew([...list, m("@Chris neu")]).map((x) => x.text)).toEqual(["@Chris neu"]);
  });

  it("drops what was marked as seen, also if the line moved", () => {
    const a = m("@Chris schau");
    markSeen(a);
    expect(unseen([{ ...a, line: 7 }, m("@Chris anders")]).map((x) => x.text)).toEqual(["@Chris anders"]);
    // the same words in another area are another mention
    expect(unseen([{ ...a, area: "privat" }])).toHaveLength(1);
  });
});
