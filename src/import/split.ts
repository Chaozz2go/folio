/** One page cut out of a longer text. */
export interface SplitPage {
  title: string;
  markdown: string;
}

/** A chapter made from a heading 1, with its pages. */
export interface SplitChapter {
  title: string;
  pages: SplitPage[];
}

/** How a long text is cut: a page per heading up to `level`, or chapters (heading 1) with pages (heading 2). */
export type SplitMode = { kind: "pages"; level: 1 | 2 | 3 } | { kind: "chapters" };

/** A way to cut the text, as offered in the dialog. */
export interface SplitOption {
  mode: SplitMode;
  label: string;
  /** Pages that would be created. */
  pages: number;
  /** Chapters that would be created (mode "chapters" only). */
  chapters: number;
  /** Titles of what is created, for a preview. */
  titles: string[];
}

interface Block {
  /** 0: text before the first heading. */
  level: number;
  title: string;
  lines: string[];
}

const HEADING = /^(#{1,3}) +(\S.*?)\s*#*\s*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Cuts the Markdown at every heading of level 1 to 3 (not inside code blocks). */
function blocks(md: string): Block[] {
  const out: Block[] = [{ level: 0, title: "", lines: [] }];
  let fence: string | null = null;
  for (const line of md.replace(/\r\n/g, "\n").split("\n")) {
    const opener = FENCE.exec(line)?.[1];
    if (fence !== null) {
      if (opener && opener[0] === fence[0] && opener.length >= fence.length) fence = null;
    } else if (opener) {
      fence = opener;
    } else {
      const h = HEADING.exec(line);
      if (h) {
        out.push({ level: h[1].length, title: plainTitle(h[2]), lines: [line] });
        continue;
      }
    }
    out[out.length - 1].lines.push(line);
  }
  return out;
}

/** "**Netz** und [Server](x)" → "Netz und Server": a page title without Markdown. */
function plainTitle(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, "$1")
    .replace(/[*_`~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const text = (lines: string[]) => {
  const t = lines.join("\n").trim();
  return t ? `${t}\n` : "";
};

/** Groups blocks into pages: a new page starts at every heading of `level` or above. */
function group(list: Block[], level: number, fallbackTitle: string): SplitPage[] {
  const pages: SplitPage[] = [];
  let current: SplitPage | null = null;
  for (const b of list) {
    if (b.level > 0 && b.level <= level) {
      current = { title: b.title || fallbackTitle, markdown: "" };
      pages.push(current);
    } else if (!current) {
      current = { title: fallbackTitle, markdown: "" };
      pages.push(current);
    }
    current.markdown += `${b.lines.join("\n")}\n`;
  }
  return pages.map((p) => ({ title: p.title, markdown: text([p.markdown]) })).filter((p) => p.markdown !== "");
}

/** A page per heading of `level` or above; text before the first such heading is a page of its own. */
export function splitAtLevel(md: string, level: 1 | 2 | 3, fallbackTitle: string): SplitPage[] {
  const pages = group(blocks(md), level, fallbackTitle);
  return pages.length > 0 ? pages : [{ title: fallbackTitle, markdown: md }];
}

/**
 * Heading 1 becomes a chapter, heading 2 a page in it (the heading 1 itself is the chapter's name,
 * not part of a page). Text before the first heading 1 is returned as `intro`, a page for the chapter
 * the import went to.
 */
export function splitIntoChapters(md: string, fallbackTitle: string): { intro: SplitPage | null; chapters: SplitChapter[] } {
  const all = blocks(md);
  let intro: SplitPage | null = null;
  const chapters: SplitChapter[] = [];
  let i = 0;
  const before: Block[] = [];
  while (i < all.length && all[i].level !== 1) before.push(all[i++]);
  const introText = text(before.flatMap((b) => b.lines));
  if (introText) intro = { title: fallbackTitle, markdown: introText };
  while (i < all.length) {
    const head = all[i++];
    const own: Block[] = [{ level: 0, title: "", lines: head.lines.slice(1) }];
    while (i < all.length && all[i].level !== 1) own.push(all[i++]);
    chapters.push({ title: head.title || fallbackTitle, pages: group(own, 2, head.title || fallbackTitle) });
  }
  return { intro, chapters };
}

/** How many headings of level 1, 2 and 3 the text has (outside code blocks). */
export function headingCounts(md: string): [number, number, number] {
  const n: [number, number, number] = [0, 0, 0];
  for (const b of blocks(md)) if (b.level > 0) n[b.level - 1]++;
  return n;
}

/** [2] → "Überschrift 2", [1, 2] → "Überschrift 1 und 2", [1, 2, 3] → "Überschrift 1, 2 und 3". */
function headingNames(levels: number[]): string {
  if (levels.length === 1) return `Überschrift ${levels[0]}`;
  return `Überschrift ${levels.slice(0, -1).join(", ")} und ${levels[levels.length - 1]}`;
}

/**
 * The sensible ways to cut the text into several pages, most coarse first; empty when it has
 * no headings to cut at. `withChapters` also offers chapters (heading 1) with pages (heading 2).
 */
export function splitOptions(md: string, fallbackTitle: string, withChapters = true): SplitOption[] {
  const counts = headingCounts(md);
  const out: SplitOption[] = [];
  let last = 1;
  for (const level of [1, 2, 3] as const) {
    if (counts[level - 1] === 0) continue;
    const pages = splitAtLevel(md, level, fallbackTitle);
    // A finer level that adds no pages is no other choice.
    if (pages.length < 2 || pages.length === last) continue;
    last = pages.length;
    const present = ([1, 2, 3] as const).filter((l) => l <= level && counts[l - 1] > 0);
    out.push({
      mode: { kind: "pages", level },
      label: `Eine Seite je ${headingNames(present)}`,
      pages: pages.length,
      chapters: 0,
      titles: pages.map((p) => p.title),
    });
  }
  if (withChapters && counts[0] >= 2 && counts[1] > 0) {
    const { intro, chapters } = splitIntoChapters(md, fallbackTitle);
    out.push({
      mode: { kind: "chapters" },
      label: "Kapitel je Überschrift 1, darin eine Seite je Überschrift 2",
      pages: chapters.reduce((n, c) => n + c.pages.length, intro ? 1 : 0),
      chapters: chapters.length,
      titles: chapters.map((c) => c.title),
    });
  }
  return out;
}

/** The option to preselect: pages of a readable size (at most about 15,000 characters), else the finest. */
export function suggestedOption(md: string, options: SplitOption[]): number {
  if (options.length === 0) return -1;
  const pageOptions = options.map((o, i) => ({ o, i })).filter(({ o }) => o.mode.kind === "pages");
  for (const { o, i } of pageOptions) if (md.length / o.pages <= 15_000) return i;
  return pageOptions.length ? pageOptions[pageOptions.length - 1].i : 0;
}
