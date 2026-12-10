import { describe, expect, it, vi } from "vitest";
import { Document, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import { splitAtHeading1, titleFromFileName, wordToPages } from "./word";

// 1×1 transparent PNG
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="), (c) =>
  c.charCodeAt(0),
);

async function sample(): Promise<ArrayBuffer> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: "Netzwerk", heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ children: [new TextRun("Der "), new TextRun({ text: "Router", bold: true }), new TextRun(" steht im Keller.")] }),
          new Paragraph({ text: "Zugang", heading: HeadingLevel.HEADING_2 }),
          new Paragraph({ text: "Erster Punkt", bullet: { level: 0 } }),
          new Paragraph({ text: "Zweiter Punkt", bullet: { level: 0 } }),
          new Table({
            rows: [
              new TableRow({
                children: [new TableCell({ children: [new Paragraph("Gerät")] }), new TableCell({ children: [new Paragraph("Ort")] })],
              }),
              new TableRow({
                children: [new TableCell({ children: [new Paragraph("Switch")] }), new TableCell({ children: [new Paragraph("Flur")] })],
              }),
            ],
          }),
          new Paragraph({ children: [new ImageRun({ type: "png", data: PNG, transformation: { width: 10, height: 10 } })] }),
          new Paragraph({ text: "Server", heading: HeadingLevel.HEADING_1 }),
          new Paragraph("Zwei Hosts."),
        ],
      },
    ],
  });
  const blob = await Packer.toBlob(doc);
  return blob.arrayBuffer();
}

describe("Word import", () => {
  it("turns headings, text, lists, tables and pictures into Markdown", async () => {
    const save = vi.fn(async (name: string) => `../bilder/${name}`);
    const { pages } = await wordToPages(await sample(), "IT Doku", save);
    expect(pages).toHaveLength(1);
    const md = pages[0].markdown;
    expect(md).toContain("# Netzwerk\n");
    expect(md).toContain("Der **Router** steht im Keller.");
    expect(md).toContain("## Zugang");
    expect(md).toMatch(/- Erster Punkt\n- Zweiter Punkt/);
    expect(md).toMatch(/\| Gerät\s*\| Ort\s*\|/);
    expect(md).toContain("](../bilder/IT-Doku-1.png)");
    expect(save).toHaveBeenCalledWith("IT-Doku-1.png", expect.any(Uint8Array));
  });

  it("makes a page per heading 1 on request", async () => {
    const { pages } = await wordToPages(await sample(), "IT Doku", async (n) => `../bilder/${n}`, true);
    expect(pages.map((p) => p.title)).toEqual(["Netzwerk", "Server"]);
    expect(pages[1].markdown).toBe("# Server\n\nZwei Hosts.\n");
  });

  it("splits only at real headings and names pages after the file", () => {
    expect(splitAtHeading1("Vorwort\n\n# A\n\n```\n# kein Titel\n```\n", "Datei").map((p) => p.title)).toEqual(["Datei", "A"]);
    expect(titleFromFileName("C:\\Ablage\\Netzwerk Doku.DOCX")).toBe("Netzwerk Doku");
  });
});
