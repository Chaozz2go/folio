import { htmlToMarkdown } from "../editor/markdown";

/** One page made from a Word file. */
export interface WordPage {
  title: string;
  markdown: string;
}

/** Saves a picture of the document in the book; returns its src (`../bilder/…`). */
export type SaveImage = (fileName: string, bytes: Uint8Array) => Promise<string>;

// Word's own style names (German and English Word) to headings; deeper levels become level 3.
const STYLE_MAP = [
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Titel'] => h1:fresh",
  "p[style-name='Subtitle'] => h2:fresh",
  "p[style-name='Untertitel'] => h2:fresh",
  "p[style-name='Heading 1'] => h1:fresh",
  "p[style-name='Überschrift 1'] => h1:fresh",
  "p[style-name='Heading 2'] => h2:fresh",
  "p[style-name='Überschrift 2'] => h2:fresh",
  "p[style-name='Heading 3'] => h3:fresh",
  "p[style-name='Überschrift 3'] => h3:fresh",
  "p[style-name='Heading 4'] => h3:fresh",
  "p[style-name='Überschrift 4'] => h3:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Zitat'] => blockquote > p:fresh",
  "r[style-name='Code'] => code",
  "p[style-name='Code'] => pre:separator('\\n')",
];

/**
 * Converts a Word file (.docx) to Markdown: headings, lists, tables, bold/italic,
 * links and pictures (stored in the book via `saveImage`). With `split`, every
 * heading of level 1 starts a page of its own.
 */
export async function wordToPages(
  bytes: ArrayBuffer,
  fileTitle: string,
  saveImage: SaveImage,
  split = false,
): Promise<{ pages: WordPage[]; warnings: string[] }> {
  const mammoth = (await import("mammoth")).default ?? (await import("mammoth"));
  let n = 0;
  const result = await mammoth.convertToHtml(
    // The browser build reads `arrayBuffer`, the Node one (tests) `buffer`.
    { arrayBuffer: bytes, ...nodeBuffer(bytes) } as { arrayBuffer: ArrayBuffer },
    {
      styleMap: STYLE_MAP,
      convertImage: mammoth.images.imgElement(async (image) => {
        n += 1;
        const ext = (image.contentType.split("/")[1] ?? "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "") || "png";
        const data = await image.readAsArrayBuffer();
        const src = await saveImage(`${safeName(fileTitle)}-${n}.${ext}`, new Uint8Array(data));
        return { src, alt: (image as { altText?: string }).altText ?? "" };
      }),
    },
  );
  const markdown = htmlToMarkdown(result.value);
  const warnings = result.messages.filter((m) => m.type === "warning").map((m) => m.message);
  return { pages: split ? splitAtHeading1(markdown, fileTitle) : [{ title: fileTitle, markdown }], warnings };
}

function nodeBuffer(bytes: ArrayBuffer): { buffer?: unknown } {
  const B = (globalThis as { Buffer?: { from(b: ArrayBuffer): unknown } }).Buffer;
  return B ? { buffer: B.from(bytes) } : {};
}

const safeName = (s: string) =>
  s
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 40) || "bild";

/** Splits Markdown into pages at every `# ` heading (text before the first one is a page of its own). */
export function splitAtHeading1(md: string, fallbackTitle: string): WordPage[] {
  const pages: WordPage[] = [];
  let title = fallbackTitle;
  let lines: string[] = [];
  let inCode = false;
  const flush = () => {
    const text = lines.join("\n").trim();
    if (text) pages.push({ title, markdown: `${text}\n` });
  };
  for (const line of md.split("\n")) {
    if (line.startsWith("```")) inCode = !inCode;
    if (!inCode && /^# \S/.test(line)) {
      flush();
      title = line.slice(2).trim();
      lines = [line];
    } else {
      lines.push(line);
    }
  }
  flush();
  return pages.length > 0 ? pages : [{ title: fallbackTitle, markdown: md }];
}

/** "Netzwerk Doku.docx" → "Netzwerk Doku". */
export const titleFromFileName = (name: string) =>
  name
    .replace(/^.*[\\/]/, "")
    .replace(/\.docx$/i, "")
    .trim() || "Word-Dokument";
