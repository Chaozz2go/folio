// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { buildDocx } from "./docx";

vi.mock("../editor/diagram", async (orig) => ({
  ...(await orig<typeof import("../editor/diagram")>()),
  // No canvas in tests: drawing fails, so the code goes in instead.
  renderDiagram: vi.fn(async () => {
    throw new Error("kein Zeichnen im Test");
  }),
}));
import type { ExportDoc } from "./collect";

const PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
]);

const doc: ExportDoc = {
  title: "Mein Buch",
  bookId: "B",
  titlePage: true,
  blocks: [
    { kind: "chapter", text: "Anfang" },
    { kind: "page", text: "Eins" },
    {
      kind: "doc",
      doc: {
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Hallo" }] },
          {
            type: "paragraph",
            content: [
              { type: "text", text: "fett", marks: [{ type: "bold" }] },
              { type: "text", text: " und " },
              { type: "text", text: "Link", marks: [{ type: "link", attrs: { href: "https://example.org" } }] },
            ],
          },
          {
            type: "bulletList",
            content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Punkt" }] }] }],
          },
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Kopf" }] }] }],
              },
              {
                type: "tableRow",
                content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Zelle" }] }] }],
              },
            ],
          },
          { type: "image", attrs: { src: "../bilder/a.png" } },
          { type: "image", attrs: { src: "../bilder/fehlt.png" } },
        ],
      },
    },
    { kind: "images", images: [{ src: "data:image/png;base64,AA", width: 100, height: 140 }] },
  ],
};

async function files() {
  const bytes = await buildDocx(doc, async (src) => (src.includes("fehlt") ? null : { data: PNG, type: "png", width: 800, height: 400 }));
  return unzipSync(bytes);
}

const one = (content: object[]) => ({
  title: "T",
  bookId: "B",
  titlePage: false,
  blocks: [{ kind: "doc" as const, doc: { type: "doc", content } }],
});

describe("buildDocx", () => {
  it("writes a notice box with its label, color and tint", async () => {
    const bytes = await buildDocx(
      one([
        {
          type: "blockquote",
          attrs: { callout: "warning" },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Vorher sichern" }] }],
        },
      ]),
      async () => null,
    );
    const xml = strFromU8(unzipSync(bytes)["word/document.xml"]);
    expect(xml).toMatch(/<w:t[^>]*>Warnung<\/w:t>/);
    expect(xml).toContain("Vorher sichern");
    expect(xml).toContain('w:fill="FDF6E7"');
    expect(xml).toContain('w:color="B7791F"');
  });

  it("keeps a diagram as code when it cannot be drawn", async () => {
    const bytes = await buildDocx(
      one([{ type: "codeBlock", attrs: { language: "mermaid" }, content: [{ type: "text", text: "flowchart LR" }] }]),
      async () => null,
    );
    expect(strFromU8(unzipSync(bytes)["word/document.xml"])).toContain("flowchart LR");
  });

  it("colors code by language and keeps its lines", async () => {
    const bytes = await buildDocx(
      {
        title: "T",
        bookId: "B",
        titlePage: false,
        blocks: [
          {
            kind: "doc",
            doc: {
              type: "doc",
              content: [
                {
                  type: "codeBlock",
                  attrs: { language: "python" },
                  content: [{ type: "text", text: "def f():\n\n    return 1" }],
                },
              ],
            },
          },
        ],
      },
      async () => null,
    );
    const xml = strFromU8(unzipSync(bytes)["word/document.xml"]);
    expect(xml).toContain('w:color w:val="D73A49"'); // keyword "def"
    expect(xml).toMatch(/<w:t[^>]*>def<\/w:t>/);
    expect((xml.match(/<w:br\/>/g) ?? []).length).toBe(2);
  });

  it("writes text, headings, list, table, link and images", async () => {
    const zip = await files();
    const xml = strFromU8(zip["word/document.xml"]);
    for (const text of ["Mein Buch", "Anfang", "Eins", "Hallo", "fett", "Punkt", "Kopf", "Zelle", "Link"]) {
      expect(xml).toContain(text);
    }
    expect(xml).toContain('w:val="Heading1"'); // chapter
    expect(xml).toContain('w:val="Heading2"'); // page title
    expect(xml).toContain('w:val="Heading3"'); // page's own h1, two levels down
    expect(xml).toContain("<w:b/>");
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain("<w:numPr>");
    expect(xml).toContain("[Bild fehlt: fehlt.png]");
    expect(strFromU8(zip["word/_rels/document.xml.rels"])).toContain("https://example.org");
    expect(Object.keys(zip).filter((k) => k.startsWith("word/media/"))).toHaveLength(2);
  });
});
