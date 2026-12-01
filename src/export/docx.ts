import type { JSONContent } from "@tiptap/core";
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ParagraphChild,
} from "docx";
import type { ExportDoc } from "./collect";
import { highlightSegments, tokenColor } from "../editor/codeLanguages";
import { CALLOUTS } from "../editor/Callout";
import { isDiagram, renderDiagram, svgToPng } from "../editor/diagram";

/** An image ready for Word. */
export interface ImageData {
  data: Uint8Array;
  type: "png" | "jpg" | "gif";
  width: number;
  height: number;
}

export type LoadImage = (src: string) => Promise<ImageData | null>;

/** Widest an image may be on an A4 page with normal margins (pixels at 96 dpi). */
const MAX_WIDTH = 600;
const HEADINGS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
];

const fit = (w: number, h: number) =>
  w > MAX_WIDTH ? { width: MAX_WIDTH, height: Math.round((h * MAX_WIDTH) / w) } : { width: w, height: h };

const dataUrlBytes = (src: string) => {
  const b64 = src.slice(src.indexOf(",") + 1);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

interface Ctx {
  load: LoadImage;
  /** Levels the page's own headings move down (below chapter and page titles). */
  shift: number;
  /** Numbering instance counter: every ordered list restarts at 1. */
  lists: number;
}

type Block = Paragraph | Table;

interface Style {
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
}

function textRun(text: string, s: Style): TextRun {
  return new TextRun({
    text,
    bold: s.bold,
    italics: s.italics,
    underline: s.underline ? {} : undefined,
    strike: s.strike,
    font: s.code ? "Consolas" : undefined,
  });
}

/** An image at its natural size, or at the width chosen in the page (`width`, px). */
async function imageRun(src: string, ctx: Ctx, width?: unknown): Promise<ParagraphChild> {
  const img = await ctx.load(src);
  if (!img) {
    const name = decodeURIComponent(src.split("/").pop() ?? src);
    return new TextRun({ text: `[Bild fehlt: ${name}]`, italics: true, color: "888888" });
  }
  const w = typeof width === "number" && width > 0 && width < img.width ? width : img.width;
  return new ImageRun({ type: img.type, data: img.data, transformation: fit(w, (img.height * w) / img.width) });
}

async function inline(nodes: JSONContent[] | undefined, ctx: Ctx, base: Style = {}): Promise<ParagraphChild[]> {
  const out: ParagraphChild[] = [];
  for (const n of nodes ?? []) {
    if (n.type === "hardBreak") out.push(new TextRun({ text: "", break: 1 }));
    else if (n.type === "image") out.push(await imageRun(String(n.attrs?.src ?? ""), ctx, n.attrs?.width));
    else if (n.type === "text" && n.text) {
      const s: Style = { ...base };
      let href: string | null = null;
      for (const m of n.marks ?? []) {
        if (m.type === "bold") s.bold = true;
        else if (m.type === "italic") s.italics = true;
        else if (m.type === "underline") s.underline = true;
        else if (m.type === "strike") s.strike = true;
        else if (m.type === "code") s.code = true;
        else if (m.type === "link") href = String(m.attrs?.href ?? "");
      }
      // Only web links work outside Folio; references to pages stay plain text.
      if (href && /^(https?|mailto):/i.test(href)) {
        out.push(
          new ExternalHyperlink({
            link: href,
            children: [new TextRun({ text: n.text, style: "Hyperlink", bold: s.bold, italics: s.italics })],
          }),
        );
      } else out.push(textRun(n.text, s));
    }
  }
  return out;
}

const QUOTE = {
  border: { left: { style: BorderStyle.SINGLE, size: 12, color: "BBBBBB", space: 8 } },
  indent: { left: 360 },
};

/** Notice boxes: a colored bar and a light tint, like on screen. */
const CALLOUT_COLORS: Record<string, { bar: string; fill: string }> = {
  note: { bar: "2F6FB3", fill: "EEF4FB" },
  tip: { bar: "2F7D4A", fill: "EDF7F0" },
  important: { bar: "7A4FB0", fill: "F4EFFA" },
  warning: { bar: "B7791F", fill: "FDF6E7" },
  caution: { bar: "B3261E", fill: "FCEEEE" },
};

const calloutStyle = (type: string) => {
  const c = CALLOUT_COLORS[type] ?? CALLOUT_COLORS.note;
  return {
    border: { left: { style: BorderStyle.SINGLE, size: 24, color: c.bar, space: 8 } },
    shading: { type: ShadingType.CLEAR, fill: c.fill, color: "auto" },
    indent: { left: 240, right: 120 },
  };
};

interface Where {
  /** Inside a quote. */
  quote?: boolean;
  /** Inside a notice box of this type (note, tip, …). */
  callout?: string;
  /** List numbering for the first paragraph of a list item. */
  numbering?: { reference: string; level: number; instance?: number };
  /** Prefix for a task item ("☐ " / "☑ "). */
  prefix?: string;
  /** Left indent for list content after the first paragraph, and task items. */
  indent?: number;
}

async function blocks(nodes: JSONContent[] | undefined, ctx: Ctx, where: Where = {}): Promise<Block[]> {
  const out: Block[] = [];
  let first = true;
  for (const n of nodes ?? []) {
    const w: Where = first ? where : { quote: where.quote, callout: where.callout, indent: where.indent };
    first = false;
    out.push(...(await block(n, ctx, w)));
  }
  return out;
}

async function block(n: JSONContent, ctx: Ctx, w: Where): Promise<Block[]> {
  const para = (children: ParagraphChild[], extra: Record<string, unknown> = {}) =>
    new Paragraph({
      children: w.prefix ? [new TextRun(w.prefix), ...children] : children,
      numbering: w.numbering,
      ...(w.callout ? calloutStyle(w.callout) : w.quote ? QUOTE : {}),
      ...(w.indent && !w.numbering ? { indent: { left: w.indent } } : {}),
      ...extra,
    });

  switch (n.type) {
    case "paragraph":
      return [para(await inline(n.content, ctx, w.quote ? { italics: true } : {}))];
    case "heading": {
      const level = Math.min(Number(n.attrs?.level ?? 1) + ctx.shift, 6);
      return [para(await inline(n.content, ctx), { heading: HEADINGS[level - 1] })];
    }
    case "image":
      return [para([await imageRun(String(n.attrs?.src ?? ""), ctx, n.attrs?.width)])];
    case "blockquote": {
      const type = n.attrs?.callout as string | null | undefined;
      if (!type) return blocks(n.content, ctx, { ...w, quote: true });
      const label = CALLOUTS.find((c) => c.id === type)?.label ?? type;
      const inner = { ...w, quote: false, callout: type };
      return [
        new Paragraph({
          children: [new TextRun({ text: label, bold: true, color: CALLOUT_COLORS[type]?.bar })],
          ...calloutStyle(type),
        }),
        ...(await blocks(n.content, ctx, inner)),
      ];
    }
    case "codeBlock": {
      const code = (n.content ?? []).map((t) => t.text ?? "").join("");
      if (isDiagram(n.attrs?.language as string | undefined)) {
        try {
          const png = await svgToPng(await renderDiagram(code, "light"));
          return [para([new ImageRun({ type: "png", data: png.data, transformation: fit(png.width, png.height) })])];
        } catch {
          // Without a drawable diagram the code goes in, like any code block.
        }
      }
      // One run per token, colored like in the editor; a line break starts a new run.
      const runs: TextRun[] = [];
      for (const seg of highlightSegments(code, n.attrs?.language as string | undefined)) {
        const color = tokenColor(seg.classes);
        seg.text.split("\n").forEach((part, i) => {
          if (part === "" && i === 0) return;
          runs.push(new TextRun({ text: part, font: "Consolas", size: 19, color, break: i > 0 ? 1 : 0 }));
        });
      }
      return [
        para(
          runs,
          { shading: { type: ShadingType.CLEAR, fill: "F3F3F3", color: "auto" } },
        ),
      ];
    }
    case "horizontalRule":
      return [
        new Paragraph({
          children: [],
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "CCCCCC", space: 1 } },
        }),
      ];
    case "bulletList":
    case "orderedList":
    case "taskList": {
      const level = (w.numbering?.level ?? -1) + 1;
      const instance = n.type === "orderedList" ? ++ctx.lists : undefined;
      const out: Block[] = [];
      for (const item of n.content ?? []) {
        const task = item.type === "taskItem";
        out.push(
          ...(await blocks(item.content, ctx, {
            quote: w.quote,
            numbering: task
              ? undefined
              : { reference: n.type === "orderedList" ? "numbers" : "bullets", level, instance },
            prefix: task ? (item.attrs?.checked ? "☑ " : "☐ ") : undefined,
            indent: 360 * (level + 1),
          })),
        );
      }
      return out;
    }
    case "table": {
      const rows: TableRow[] = [];
      for (const row of n.content ?? []) {
        const cells: TableCell[] = [];
        for (const cell of row.content ?? []) {
          const header = cell.type === "tableHeader";
          const content = (await blocks(cell.content, ctx)).filter((b): b is Paragraph => b instanceof Paragraph);
          cells.push(
            new TableCell({
              children: content.length ? content : [new Paragraph("")],
              shading: header ? { type: ShadingType.CLEAR, fill: "F0EDE8", color: "auto" } : undefined,
            }),
          );
        }
        rows.push(new TableRow({ children: cells }));
      }
      return [new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }), new Paragraph("")];
    }
    default:
      // Unknown blocks: keep their text rather than dropping it.
      return n.content ? blocks(n.content, ctx, w) : [];
  }
}

const listLevels = (format: (typeof LevelFormat)[keyof typeof LevelFormat], text: (i: number) => string) =>
  Array.from({ length: 6 }, (_, i) => ({
    level: i,
    format,
    text: text(i),
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 360 * (i + 1), hanging: 260 } } },
  }));

/** The export as a Word document (.docx bytes). */
export async function buildDocx(doc: ExportDoc, load: LoadImage): Promise<Uint8Array> {
  const multi = doc.blocks.some((b) => b.kind === "chapter");
  const ctx: Ctx = { load, shift: multi ? 2 : 0, lists: 0 };
  const children: Block[] = [];
  if (doc.titlePage) {
    children.push(
      new Paragraph({ text: doc.title, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, spacing: { before: 4000 } }),
    );
  }
  for (const b of doc.blocks) {
    if (b.kind === "chapter") {
      children.push(
        new Paragraph({ text: b.text, heading: HeadingLevel.HEADING_1, pageBreakBefore: children.length > 0 }),
      );
    } else if (b.kind === "page") {
      children.push(new Paragraph({ text: b.text, heading: HeadingLevel.HEADING_2 }));
    } else if (b.kind === "doc") {
      children.push(...(await blocks(b.doc.content, ctx)));
    } else {
      for (const img of b.images) {
        children.push(
          new Paragraph({
            children: [new ImageRun({ type: img.src.startsWith("data:image/png") ? "png" : "jpg", data: dataUrlBytes(img.src), transformation: fit(img.width * 1.33, img.height * 1.33) })],
          }),
        );
      }
    }
  }
  const document = new Document({
    title: doc.title,
    creator: "Folio",
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    numbering: {
      config: [
        { reference: "bullets", levels: listLevels(LevelFormat.BULLET, (i) => ["•", "◦", "▪"][i % 3]) },
        { reference: "numbers", levels: listLevels(LevelFormat.DECIMAL, (i) => `%${i + 1}.`) },
      ],
    },
    sections: [{ children }],
  });
  return new Uint8Array(await (await Packer.toBlob(document)).arrayBuffer());
}
