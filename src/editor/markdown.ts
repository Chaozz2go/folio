import { Editor, type JSONContent } from "@tiptap/core";
import { createExtensions } from "./extensions";

// Parsing and serializing never render images, so no URL resolution is needed.
const headlessExtensions = () => createExtensions({ resolveImage: (src) => src });

function withHeadlessEditor<T>(
  content: JSONContent | string,
  contentType: "json" | "markdown" | "html",
  fn: (editor: Editor) => T,
): T {
  const editor = new Editor({ extensions: headlessExtensions(), content, contentType });
  try {
    return fn(editor);
  } finally {
    editor.destroy();
  }
}

/** Parses GFM Markdown into a TipTap document. */
export function parseMarkdown(md: string): JSONContent {
  return withHeadlessEditor(md, "markdown", (editor) => editor.getJSON());
}

/** Converts HTML (e.g. from a Word file) into GFM Markdown the editor understands. */
export function htmlToMarkdown(html: string): string {
  return finish(withHeadlessEditor(html, "html", (editor) => editor.getMarkdown()));
}

// Files end with exactly one newline; an empty document stays empty.
const finish = (md: string) => (md.trim() === "" ? "" : md.replace(/\n*$/, "\n"));


/** Serializes a TipTap document to GFM Markdown (with a trailing newline). */
export function serializeMarkdown(doc: JSONContent): string {
  return finish(withHeadlessEditor(doc, "json", (editor) => editor.getMarkdown()));
}

/**
 * Same result as `serializeMarkdown(editor.getJSON())` for an editor built from
 * `createExtensions`, without creating a second editor (cheap enough per keystroke).
 */
export function serializeEditor(editor: Editor): string {
  return finish(editor.getMarkdown());
}

const BOM = "﻿";

/**
 * Splits a leading YAML front matter block (`---\n…\n---`) off the Markdown.
 * `frontMatter` includes both delimiters and the newline after the closing one;
 * a UTF-8 byte order mark at the start goes there too, so it is neither parsed
 * as text nor lost on save. `frontMatter + body === md` always holds.
 */
export function splitFrontMatter(md: string): { frontMatter: string; body: string } {
  if (md.startsWith(BOM)) {
    const rest = splitFrontMatter(md.slice(BOM.length));
    return { frontMatter: BOM + rest.frontMatter, body: rest.body };
  }
  if (!md.startsWith("---\n")) return { frontMatter: "", body: md };
  const close = md.indexOf("\n---\n", 3);
  if (close !== -1) {
    const end = close + "\n---\n".length;
    return { frontMatter: md.slice(0, end), body: md.slice(end) };
  }
  if (md.length > 4 && md.endsWith("\n---")) return { frontMatter: md, body: "" };
  return { frontMatter: "", body: md };
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// An HTML block starts with a tag or a comment (indented at most 3 spaces).
const HTML_BLOCK = /^ {0,3}<(?:!--|\/?([A-Za-z][A-Za-z0-9-]*)(?=[\s/>]|$))/;
const FOOTNOTE_DEFINITION = /^ {0,3}\[\^[^\]]+\]:/;

/**
 * True if the Markdown body contains things the editor cannot save unchanged:
 * raw HTML blocks (e.g. `<details>`), HTML comments or footnote definitions.
 * `<u>` is ours (underline) and code blocks are left alone. Expects LF line ends.
 */
export function hasLossyContent(body: string): boolean {
  let fence: string | null = null;
  for (const line of body.split("\n")) {
    const opener = FENCE.exec(line)?.[1];
    if (fence !== null) {
      if (opener && opener[0] === fence[0] && opener.length >= fence.length) fence = null;
      continue;
    }
    if (opener) {
      fence = opener;
      continue;
    }
    const html = HTML_BLOCK.exec(line);
    if (html && html[1]?.toLowerCase() !== "u") return true;
    if (FOOTNOTE_DEFINITION.test(line)) return true;
  }
  return false;
}
