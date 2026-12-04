import type { JSONContent } from "@tiptap/core";
import type { Book, Page } from "../api/types";
import { parseMarkdown, splitFrontMatter } from "../editor/markdown";
import { withFieldTable } from "../incident/incident";
import { mediaKind } from "../editor/media";

/** What to export. */
export type Scope =
  | { kind: "book" }
  | { kind: "chapter"; chapterId: string }
  | { kind: "page"; pageId: string };

/** A rendered page of a PDF, as an image. */
export interface PageImage {
  src: string;
  width: number;
  height: number;
}

export type Block =
  | { kind: "chapter"; text: string }
  | { kind: "page"; text: string }
  /** A text page; image `src`s are still relative to the page (`../bilder/x.png`). */
  | { kind: "doc"; doc: JSONContent }
  | { kind: "images"; images: PageImage[] };

export interface ExportDoc {
  title: string;
  /** The book the content belongs to (images are resolved against it). */
  bookId: string;
  /** A whole book starts with a title page. */
  titlePage: boolean;
  blocks: Block[];
}

export interface CollectDeps {
  readPage(pageId: string): Promise<string>;
  /** Renders every page of a PDF page as an image. */
  pdfPages(pageId: string): Promise<PageImage[]>;
}

/** Music and videos cannot go on paper: they become a short note with their name. */
function withoutMedia(node: JSONContent): JSONContent {
  if (node.type === "image") {
    const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
    const kind = mediaKind(src);
    if (kind !== "image") {
      const name = (node.attrs?.alt as string) || decodeURIComponent(src.split("/").pop() ?? src);
      return { type: "text", text: `${kind === "audio" ? "🎵" : "🎬"} ${name}`, marks: [{ type: "italic" }] };
    }
  }
  return node.content ? { ...node, content: node.content.map(withoutMedia) } : node;
}

/** Media notes are inline text: a block-level one needs a paragraph around it. */
function wrapLooseText(doc: JSONContent): JSONContent {
  return {
    ...doc,
    content: (doc.content ?? []).map((n) => (n.type === "text" ? { type: "paragraph", content: [n] } : n)),
  };
}

async function pageBlocks(page: Page, deps: CollectDeps): Promise<Block[]> {
  if (page.kind === "pdf") return [{ kind: "images", images: await deps.pdfPages(page.id) }];
  // Other files cannot be printed: the export notes them by name.
  if (page.kind === "file" || page.kind === "epub") {
    const name = page.id.slice(page.id.lastIndexOf("/") + 1).replace(/^\d+ /, "");
    return [{ kind: "doc", doc: parseMarkdown(`*${page.kind === "epub" ? "E-Book" : "Datei"}: ${name}*\n`) }];
  }
  const { frontMatter, body } = splitFrontMatter(await deps.readPage(page.id));
  const text = withFieldTable(frontMatter, body);
  return [{ kind: "doc", doc: wrapLooseText(withoutMedia(parseMarkdown(text))) }];
}

/** Gathers the content to export, in reading order. */
export async function collect(book: Book, scope: Scope, deps: CollectDeps): Promise<ExportDoc> {
  const bookId = book.summary.id;
  if (scope.kind === "page") {
    const page = book.chapters.flatMap((c) => c.pages).find((p) => p.id === scope.pageId);
    if (!page) throw new Error("Diese Seite gibt es nicht mehr.");
    return { title: page.title, bookId, titlePage: false, blocks: await pageBlocks(page, deps) };
  }
  const chapters =
    scope.kind === "book" ? book.chapters : book.chapters.filter((c) => c.id === scope.chapterId);
  if (chapters.length === 0) throw new Error("Dieses Kapitel gibt es nicht mehr.");
  const blocks: Block[] = [];
  for (const chapter of chapters) {
    blocks.push({ kind: "chapter", text: chapter.title });
    for (const page of chapter.pages) {
      blocks.push({ kind: "page", text: page.title }, ...(await pageBlocks(page, deps)));
    }
  }
  return {
    title: scope.kind === "book" ? book.summary.title : chapters[0].title,
    bookId,
    titlePage: scope.kind === "book",
    blocks,
  };
}
