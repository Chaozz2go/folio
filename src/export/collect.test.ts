// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { collect } from "./collect";
import type { Book } from "../api/types";

const book: Book = {
  summary: {
    id: "B",
    title: "Mein Buch",
    color: "#000",
    cover: null,
    chapterCount: 2,
    pageCount: 3,
    regal: null,
  },
  chapters: [
    {
      id: "B/01 Anfang",
      title: "Anfang",
      pages: [
        { id: "B/01 Anfang/01 Eins.md", title: "Eins", kind: "markdown" },
        { id: "B/01 Anfang/02 Scan.pdf", title: "Scan", kind: "pdf" },
      ],
    },
    { id: "B/02 Ende", title: "Ende", pages: [{ id: "B/02 Ende/01 Zwei.md", title: "Zwei", kind: "markdown" }] },
  ],
};

const pages: Record<string, string> = {
  "B/01 Anfang/01 Eins.md": "---\ntags: x\n---\n# Hallo\n\n![Lied](../dateien/lied.mp3)\n\n![Bild](../bilder/a.png)\n",
  "B/02 Ende/01 Zwei.md": "Schluss.\n",
};

const deps = () => ({
  readPage: vi.fn(async (id: string) => pages[id]),
  pdfPages: vi.fn(async () => [{ src: "data:image/png;base64,AA", width: 100, height: 140 }]),
});

describe("collect", () => {
  it("collects a whole book: chapters, page titles, pages and PDF pages as images", async () => {
    const d = deps();
    const doc = await collect(book, { kind: "book" }, d);
    expect(doc.title).toBe("Mein Buch");
    expect(doc.blocks.map((b) => (b.kind === "doc" ? "doc" : b.kind === "images" ? "images" : `${b.kind}:${b.text}`))).toEqual([
      "chapter:Anfang",
      "page:Eins",
      "doc",
      "page:Scan",
      "images",
      "chapter:Ende",
      "page:Zwei",
      "doc",
    ]);
    expect(d.pdfPages).toHaveBeenCalledWith("B/01 Anfang/02 Scan.pdf");
  });

  it("drops front matter and turns music and videos into a text note", async () => {
    const doc = await collect(book, { kind: "page", pageId: "B/01 Anfang/01 Eins.md" }, deps());
    expect(doc.title).toBe("Eins");
    expect(doc.blocks).toHaveLength(1);
    const json = JSON.stringify(doc.blocks[0]);
    expect(json).not.toContain("tags");
    expect(json).toContain("🎵 Lied");
    expect(json).not.toContain("lied.mp3");
    expect(json).toContain("../bilder/a.png");
  });

  it("collects one chapter with its title", async () => {
    const doc = await collect(book, { kind: "chapter", chapterId: "B/02 Ende" }, deps());
    expect(doc.title).toBe("Ende");
    expect(doc.blocks.map((b) => b.kind)).toEqual(["chapter", "page", "doc"]);
  });
});
