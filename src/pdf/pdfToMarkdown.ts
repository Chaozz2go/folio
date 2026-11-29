/** Escapes Markdown syntax that would be read as block formatting at the start of a line. */
function escapeLine(line: string): string {
  return line
    .replace(/^(\s*)([#>*+\-|`~<=])/, "$1\\$2")
    .replace(/^(\s*\d+)([.)])/, "$1\\$2");
}

/** Plain page texts to Markdown: pages are separated by a horizontal rule. */
export function pdfToMarkdown(pages: string[]): string {
  const parts = pages
    .map((p) => p.trim())
    .filter((p) => p !== "")
    .map((p) => p.split("\n").map(escapeLine).join("\n"));
  return parts.length ? `${parts.join("\n\n---\n\n")}\n` : "";
}
