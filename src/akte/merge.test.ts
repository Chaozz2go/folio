// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { jpegOrientation, mergeDocuments } from "./merge";

async function pdfWith(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([300, 400]);
  return doc.save();
}

// A 1×1 PNG.
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) =>
  c.charCodeAt(0),
);

describe("mergeDocuments", () => {
  it("puts PDFs and pictures into one PDF, in order", async () => {
    const { pdf, skipped } = await mergeDocuments([
      { name: "a.pdf", bytes: await pdfWith(1), kind: "pdf" },
      { name: "b.pdf", bytes: await pdfWith(2), kind: "pdf" },
      { name: "c.png", bytes: PNG, kind: "png" },
    ]);
    expect(skipped).toEqual([]);
    const out = await PDFDocument.load(pdf);
    expect(out.getPageCount()).toBe(4);
    expect(out.getPage(3).getSize()).toEqual({ width: 595, height: 842 });
  });

  it("skips what it cannot read and keeps the rest", async () => {
    const { pdf, skipped } = await mergeDocuments([
      { name: "kaputt.pdf", bytes: new TextEncoder().encode("kein pdf"), kind: "pdf" },
      { name: "gut.pdf", bytes: await pdfWith(1), kind: "pdf" },
    ]);
    expect(skipped).toEqual(["kaputt.pdf"]);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });

  it("draws pages it cannot copy (protected PDFs) as pictures", async () => {
    const rasterize = async () => [{ png: PNG, width: 595, height: 842 }];
    const { pdf, skipped } = await mergeDocuments(
      [{ name: "geschuetzt.pdf", bytes: new TextEncoder().encode("verschlüsselt"), kind: "pdf" }],
      { rasterize },
    );
    expect(skipped).toEqual([]);
    const out = await PDFDocument.load(pdf);
    expect(out.getPageCount()).toBe(1);
    expect(out.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
  });

  it("skips what even drawing cannot open", async () => {
    const rasterize = async () => {
      throw new Error("kaputt");
    };
    const { skipped } = await mergeDocuments([{ name: "kaputt.pdf", bytes: new Uint8Array([1]), kind: "pdf" }], { rasterize });
    expect(skipped).toEqual(["kaputt.pdf"]);
  });

  it("reads the orientation a phone wrote into a photo", () => {
    // JPEG start, APP1 "Exif", big-endian TIFF with one tag: Orientation = 6
    const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0];
    const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const len = app1.length + 2;
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xd9]);
    expect(jpegOrientation(jpeg)).toBe(6);
    expect(jpegOrientation(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBe(1);
    expect(jpegOrientation(PNG)).toBe(1);
  });
});
