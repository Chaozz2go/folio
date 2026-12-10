import { afterEach, describe, expect, it, vi } from "vitest";
import { drawDiagrams, printExport, renderHtml } from "./print";

vi.mock("../editor/diagram", async (orig) => ({
  ...(await orig<typeof import("../editor/diagram")>()),
  renderDiagram: vi.fn(async (code: string) => {
    if (code.includes("kaputt")) throw new Error("Parse error");
    return '<svg data-testid="bild"></svg>';
  }),
}));
import type { ExportDoc } from "./collect";

const doc: ExportDoc = {
  title: "Mein <Buch>",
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
          { type: "image", attrs: { src: "../bilder/a.png", alt: "" } },
        ],
      },
    },
    { kind: "images", images: [{ src: "data:image/jpeg;base64,AA", width: 100, height: 140 }] },
  ],
};

const resolve = (src: string) => `asset://B/${src.replace("../", "")}`;

describe("renderHtml", () => {
  it("renders title page, chapters, page titles, content and PDF pages", () => {
    const html = renderHtml(doc, resolve);
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(box.querySelector(".ex-title-page")?.textContent).toBe("Mein <Buch>");
    expect(box.querySelector(".ex-chapter")?.textContent).toBe("Anfang");
    expect(box.querySelector(".ex-page-title")?.textContent).toBe("Eins");
    expect(box.querySelector(".ex-content h1")?.textContent).toBe("Hallo");
    expect(box.querySelector(".ex-content img")?.getAttribute("src")).toBe("asset://B/bilder/a.png");
    expect(box.querySelector("img.ex-pdf-page")?.getAttribute("src")).toBe("data:image/jpeg;base64,AA");
  });

  it("renders notice boxes with their label", () => {
    const html = renderHtml(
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
                  type: "blockquote",
                  attrs: { callout: "tip" },
                  content: [{ type: "paragraph", content: [{ type: "text", text: "So geht's" }] }],
                },
              ],
            },
          },
        ],
      },
      resolve,
    );
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(box.querySelector(".callout.callout-tip .callout-title")?.textContent).toBe("Tipp");
    expect(box.querySelector(".callout-body")?.textContent).toBe("So geht's");
  });

  it("draws diagrams for printing and keeps broken ones as code", async () => {
    const root = document.createElement("div");
    root.innerHTML = '<pre><code class="language-mermaid">flowchart LR</code></pre><pre><code class="language-mermaid">kaputt</code></pre>';
    await drawDiagrams(root);
    expect(root.querySelector(".ex-diagram [data-testid=bild]")).not.toBeNull();
    expect(root.querySelectorAll("pre")).toHaveLength(1);
    expect(root.querySelector("pre")?.textContent).toBe("kaputt");
  });

  it("colors code blocks with a language and leaves plain ones alone", () => {
    const code = (language: string | null, text: string) => ({
      type: "codeBlock",
      attrs: { language },
      content: [{ type: "text", text }],
    });
    const html = renderHtml(
      {
        title: "T",
        bookId: "B",
        titlePage: false,
        blocks: [{ kind: "doc", doc: { type: "doc", content: [code("python", "def f(): return 1 < 2"), code(null, "def x")] } }],
      },
      resolve,
    );
    const box = document.createElement("div");
    box.innerHTML = html;
    const [py, plain] = box.querySelectorAll("pre code");
    expect(py.querySelector(".hljs-keyword")?.textContent).toBe("def");
    expect(py.textContent).toBe("def f(): return 1 < 2");
    expect(plain.querySelector("span")).toBeNull();
    expect(plain.textContent).toBe("def x");
  });
});

describe("printExport", () => {
  afterEach(() => {
    document.getElementById("print-root")?.remove();
  });

  it("prints the content under the export title and cleans up afterwards", async () => {
    document.title = "Folio";
    let titleWhilePrinting = "";
    const print = vi.fn(() => {
      titleWhilePrinting = document.title;
      expect(document.getElementById("print-root")?.querySelector(".ex-chapter")).not.toBeNull();
    });
    vi.stubGlobal("print", print);
    await printExport(doc, resolve);
    expect(print).toHaveBeenCalledTimes(1);
    expect(titleWhilePrinting).toBe("Mein <Buch>");
    window.dispatchEvent(new Event("afterprint"));
    expect(document.getElementById("print-root")).toBeNull();
    expect(document.title).toBe("Folio");
    vi.unstubAllGlobals();
  });
});
