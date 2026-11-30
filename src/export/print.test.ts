import { afterEach, describe, expect, it, vi } from "vitest";
import { printExport, renderHtml } from "./print";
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
