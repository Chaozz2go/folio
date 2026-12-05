import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown } from "../editor/markdown";
import { findInDoc, findPage, queryTerms, requestJump, takeJump, takeJumpTarget } from "./jump";

function docOf(md: string) {
  const editor = new Editor({
    extensions: createExtensions({ resolveImage: (s) => s }),
    content: parseMarkdown(md),
  });
  return editor;
}

describe("queryTerms", () => {
  it("keeps only the words, lowercased", () => {
    expect(queryTerms("Wenn sie gleich bleiben, ermüden „sie“!")).toEqual([
      "wenn",
      "sie",
      "gleich",
      "bleiben",
      "ermüden",
      "sie",
    ]);
    expect(queryTerms(" ?! ")).toEqual([]);
  });
});

describe("findInDoc", () => {
  it("goes to the n-th of equal lines when told which", () => {
    const ed = docOf("- [x] Logs sichern\n\n## B\n\n- [ ] Logs sichern\n");
    try {
      const first = findInDoc(ed.state.doc, queryTerms("Logs sichern"))!;
      const second = findInDoc(ed.state.doc, queryTerms("Logs sichern"), 1)!;
      expect(second.from).toBeGreaterThan(first.from);
      expect(ed.state.doc.textBetween(second.from, second.to)).toBe("Logs sichern");
      // Fewer than asked: the first.
      expect(findInDoc(ed.state.doc, queryTerms("Logs sichern"), 5)).toEqual(first);
    } finally {
      ed.destroy();
    }
  });

  it("passes which one along with the request", () => {
    requestJump("P", "Logs sichern", 1);
    expect(takeJumpTarget("P")).toEqual({ terms: ["logs", "sichern"], nth: 1 });
  });

  it("finds the typed sentence, not the first lone word", () => {
    const ed = docOf(
      "Damit du sie in Word findest.\n\nAnderes. Wenn sie **gleich** bleiben, ermüden sie. Danach.\n",
    );
    const r = findInDoc(ed.state.doc, queryTerms("Wenn sie gleich bleiben, ermüden sie"))!;
    expect(ed.state.doc.textBetween(r.from, r.to)).toBe("Wenn sie gleich bleiben, ermüden sie");
    ed.destroy();
  });

  it("matches across a line break inside a paragraph and is case-insensitive", () => {
    const ed = docOf("Erst\n\nDas ist ein TEST\nmit Umbruch.\n");
    const r = findInDoc(ed.state.doc, queryTerms("test mit umbruch"))!;
    expect(ed.state.doc.textBetween(r.from, r.to).replace(/\s+/g, " ")).toBe("TEST mit Umbruch");
    ed.destroy();
  });

  it("finds a sentence with a word missing where most words stand together", () => {
    const ed = docOf("Ob sie wenn kommt.\n\nWenn sie gleich bleiben, ermüden sie. Ende.\n");
    const r = findInDoc(ed.state.doc, queryTerms("wenn sie gleich bleiben sie"))!;
    expect(ed.state.doc.textBetween(r.from, r.to)).toBe("Wenn sie gleich bleiben, ermüden sie");
    ed.destroy();
  });

  it("falls back to the first word found, and null when nothing is there", () => {
    const ed = docOf("Alpha beta.\n\nGamma delta.\n");
    const r = findInDoc(ed.state.doc, queryTerms("delta alpha"))!;
    expect(ed.state.doc.textBetween(r.from, r.to)).toBe("alpha".replace("a", "A"));
    expect(findInDoc(ed.state.doc, queryTerms("zebra"))).toBeNull();
    ed.destroy();
  });
});

describe("findPage", () => {
  it("prefers the page with the sentence, then all words, then any word", () => {
    const pages = ["nur Tattoo hier", "Körperverletzung und Tattoo getrennt", "jedes Tattoo eine\nKörperverletzung."];
    expect(findPage(pages, queryTerms("jedes Tattoo eine Körperverletzung"))).toBe(2);
    expect(findPage(pages, queryTerms("Körperverletzung Tattoo"))).toBe(1);
    expect(findPage(pages, queryTerms("hier zebra"))).toBe(0);
    expect(findPage(pages, queryTerms("zebra"))).toBeNull();
  });
});

describe("requestJump / takeJump", () => {
  afterEach(() => vi.useRealTimers());

  it("hands the words to that page once", () => {
    requestJump("B/p.md", "Hallo Welt");
    expect(takeJump("B/other.md")).toBeNull();
    expect(takeJump("B/p.md")).toEqual(["hallo", "welt"]);
    expect(takeJump("B/p.md")).toBeNull();
  });

  it("forgets an old request", () => {
    vi.useFakeTimers();
    requestJump("B/p.md", "Hallo");
    vi.advanceTimersByTime(20_000);
    expect(takeJump("B/p.md")).toBeNull();
  });
});
