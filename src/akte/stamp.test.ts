// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, degrees } from "pdf-lib";
import { STAMP_MARK, drawStamp, pdfPoint, stampDate, stampPlacement, winAnsi } from "./stamp";

const box = { x: 0, y: 0, width: 600, height: 800 };

async function onePage(rotate = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  page.setRotation(degrees(rotate));
  return doc.save();
}

async function textOf(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  return content.items.map((i) => ("str" in i ? i.str : "")).join(" ");
}

describe("pdfPoint", () => {
  it("maps the place shown to the page, upright for every turn of the page", () => {
    expect(pdfPoint(0.25, 0.1, box, 0)).toMatchObject({ x: 150, y: 720 });
    // Turned a quarter clockwise: the top left shown is the PDF's bottom left.
    expect(pdfPoint(0, 0, box, 90)).toMatchObject({ x: 0, y: 0 });
    expect(pdfPoint(0.25, 0.1, box, 90)).toMatchObject({ x: 60, y: 200 });
    expect(pdfPoint(0.25, 0.1, box, 180)).toMatchObject({ x: 450, y: 80 });
    expect(pdfPoint(0.25, 0.1, box, 270)).toMatchObject({ x: 540, y: 600 });
    expect(pdfPoint(0.5, 0.5, box, 90).angle).toBe(98);
    expect(pdfPoint(0.5, 0.5, box, 0).angle).toBe(8);
  });

  it("counts from the page's own corner", () => {
    expect(pdfPoint(0, 1, { x: 20, y: 30, width: 600, height: 800 }, 0)).toMatchObject({ x: 20, y: 30 });
  });
});

describe("stampPlacement", () => {
  it("keeps the whole stamp on the page, even clicked at the very corner", () => {
    const at = stampPlacement(1, 0, { x: 0, y: 0, width: 595, height: 842 }, 0);
    expect(at.scale).toBe(1);
    expect(at.x).toBeLessThan(595 - 75);
    expect(at.y).toBeLessThan(842 - 31);
    const turned = stampPlacement(0, 0, { x: 0, y: 0, width: 595, height: 842 }, 90);
    expect(turned.x).toBeGreaterThan(31);
    expect(turned.y).toBeGreaterThan(75);
  });

  it("makes the stamp smaller on a small page (a receipt)", () => {
    const at = stampPlacement(0.5, 0.5, { x: 0, y: 0, width: 200, height: 500 }, 0);
    expect(at.scale).toBeLessThan(1);
    expect(at.x).toBe(100);
  });

  it("uses the part of the page that is shown", () => {
    expect(pdfPoint(0, 0, { x: 600, y: 800, width: -600, height: -800 }, 0)).toMatchObject({ x: 0, y: 800 });
  });
});

describe("drawStamp", () => {
  it("writes the stamp into the PDF", async () => {
    const out = await drawStamp(await onePage(), { page: 0, x: 0.8, y: 0.1, date: "2026-12-05", name: "Chris" });
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(1);
    const text = await textOf(out);
    expect(text).toContain("EINGEGANGEN");
    expect(text).toContain("05.12.2026");
    expect(text).toContain("Chris");
  });

  it("stamps a turned page as well", async () => {
    const out = await drawStamp(await onePage(90), { page: 0, x: 0.5, y: 0.5, date: "2026-12-05", name: "" });
    expect(await textOf(out)).toContain("EINGEGANGEN");
  });

  it("does not stumble over names the PDF font cannot write", async () => {
    const out = await drawStamp(await onePage(), { page: 0, x: 0.5, y: 0.5, date: "2026-12-05", name: "Łukasz Müller" });
    expect(await textOf(out)).toContain("Müller");
  });

  it("refuses a protected PDF", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: PDFName.of("Standard") });
    const bytes = await doc.save();
    await expect(drawStamp(bytes, { page: 0, x: 0.5, y: 0.5, date: "2026-12-05", name: "" })).rejects.toThrow(/geschützt/);
  });
});

describe("refusing", () => {
  it("does not stamp a PDF Folio stamped already (a copy whose record is missing)", async () => {
    const out = await drawStamp(await onePage(), { page: 0, x: 0.5, y: 0.5, date: "2026-12-05", name: "" });
    await expect(drawStamp(out, { page: 0, x: 0.5, y: 0.5, date: "2026-12-06", name: "" })).rejects.toThrow(/schon einen Eingangsstempel/);
    expect(STAMP_MARK).toBe("FolioEingangsstempel");
  });

  it("does not break a signed PDF", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.catalog.set(PDFName.of("AcroForm"), doc.context.obj({ Fields: [], SigFlags: 3 }));
    await expect(drawStamp(await doc.save(), { page: 0, x: 0.5, y: 0.5, date: "2026-12-05", name: "" })).rejects.toThrow(/signiert/);
  });
});

describe("text", () => {
  it("writes the date the German way", () => {
    expect(stampDate("2026-12-05")).toBe("05.12.2026");
  });
  it("keeps umlauts, replaces what the font cannot write", () => {
    expect(winAnsi("Jörg Łukasz")).toBe("Jörg ?ukasz");
    expect(winAnsi("Mu\u0308ller – O’Neil Šimek")).toBe("Müller – O’Neil Šimek");
  });
});
