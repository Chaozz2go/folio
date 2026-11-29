import { Editor, type JSONContent } from "@tiptap/core";
import { createExtensions } from "./extensions";

// Parsing and serializing never render images, so no URL resolution is needed.
const headlessExtensions = () => createExtensions({ resolveImage: (src) => src });

function withHeadlessEditor<T>(
  content: JSONContent | string,
  contentType: "json" | "markdown",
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

/**
 * Splits a leading YAML front matter block (`---\n…\n---`) off the Markdown.
 * `frontMatter` includes both delimiters and the newline after the closing one;
 * `frontMatter + body === md` always holds.
 */
export function splitFrontMatter(md: string): { frontMatter: string; body: string } {
  if (!md.startsWith("---\n")) return { frontMatter: "", body: md };
  const close = md.indexOf("\n---\n", 3);
  if (close !== -1) {
    const end = close + "\n---\n".length;
    return { frontMatter: md.slice(0, end), body: md.slice(end) };
  }
  if (md.length > 4 && md.endsWith("\n---")) return { frontMatter: md, body: "" };
  return { frontMatter: "", body: md };
}
