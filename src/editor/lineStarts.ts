/**
 * Text that starts a new line inside a paragraph (after a line break) would be read as Markdown
 * of its own when it starts like a list item, heading, quote, numbered item, code fence or heading
 * underline. Escapes that, so the line stays text of the paragraph.
 * The backend's `keep_as_text` (incident.rs) follows the same rules.
 */
export function keepLineAsText(line: string): string {
  return line
    .replace(/^(\s*)([-*+>]|#{1,6})(?=\s|$)/, "$1\\$2")
    .replace(/^(\s*\d+)([.)])(?=\s|$)/, "$1\\$2")
    .replace(/^(\s*)(`{3,}|~{3,})/, "$1\\$2")
    .replace(/^(\s*)([-=]{2,}\s*)$/, "$1\\$2");
}

/** Applies `keepLineAsText` to every line of a paragraph's Markdown but the first. */
export function keepBrokenLinesAsText(md: string): string {
  if (!md.includes("\n")) return md;
  return md
    .split("\n")
    .map((line, i) => (i === 0 ? line : keepLineAsText(line)))
    .join("\n");
}
