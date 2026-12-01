import { common, createLowlight } from "lowlight";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import powershell from "highlight.js/lib/languages/powershell";

/** Syntax highlighter shared by the editor and both exports. */
export const lowlight = createLowlight(common);
lowlight.register({ dockerfile, powershell });

export interface CodeLanguage {
  /** Name stored after the opening fence (```python). */
  id: string;
  label: string;
}

/** The choices offered in a code block. `""` is plain text without highlighting. */
export const CODE_LANGUAGES: CodeLanguage[] = [
  { id: "", label: "Klartext" },
  { id: "bash", label: "Bash / Shell" },
  { id: "c", label: "C" },
  { id: "csharp", label: "C#" },
  { id: "cpp", label: "C++" },
  { id: "css", label: "CSS" },
  { id: "diff", label: "Diff" },
  { id: "dockerfile", label: "Dockerfile" },
  { id: "go", label: "Go" },
  { id: "graphql", label: "GraphQL" },
  { id: "xml", label: "HTML / XML" },
  { id: "ini", label: "INI / TOML" },
  { id: "java", label: "Java" },
  { id: "javascript", label: "JavaScript" },
  { id: "json", label: "JSON" },
  { id: "kotlin", label: "Kotlin" },
  { id: "less", label: "Less" },
  { id: "lua", label: "Lua" },
  { id: "makefile", label: "Makefile" },
  { id: "markdown", label: "Markdown" },
  { id: "mermaid", label: "Mermaid (Diagramm)" },
  { id: "objectivec", label: "Objective-C" },
  { id: "perl", label: "Perl" },
  { id: "php", label: "PHP" },
  { id: "powershell", label: "PowerShell" },
  { id: "python", label: "Python" },
  { id: "r", label: "R" },
  { id: "ruby", label: "Ruby" },
  { id: "rust", label: "Rust" },
  { id: "scss", label: "SCSS" },
  { id: "sql", label: "SQL" },
  { id: "swift", label: "Swift" },
  { id: "typescript", label: "TypeScript" },
  { id: "vbnet", label: "Visual Basic .NET" },
  { id: "yaml", label: "YAML" },
];

// Common short names found in Markdown files written elsewhere.
const ALIASES: Record<string, string> = {
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  "c#": "csharp",
  cs: "csharp",
  "c++": "cpp",
  cc: "cpp",
  hpp: "cpp",
  h: "c",
  docker: "dockerfile",
  golang: "go",
  html: "xml",
  htm: "xml",
  svg: "xml",
  toml: "ini",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  kt: "kotlin",
  md: "markdown",
  objc: "objectivec",
  ps: "powershell",
  ps1: "powershell",
  pwsh: "powershell",
  py: "python",
  rb: "ruby",
  rs: "rust",
  ts: "typescript",
  tsx: "typescript",
  vb: "vbnet",
  yml: "yaml",
  text: "",
  txt: "",
  plain: "",
  plaintext: "",
};

/**
 * The entry of CODE_LANGUAGES a fence name refers to (`js` → `javascript`).
 * Unknown names come back unchanged, so they can still be shown and kept.
 */
export function canonicalLanguage(raw: string | null | undefined): string {
  const name = (raw ?? "").trim().toLowerCase();
  return name in ALIASES ? ALIASES[name] : name;
}

/** True if `language` (or one of its aliases) can be highlighted. */
export function isHighlightable(language: string | null | undefined): boolean {
  const id = canonicalLanguage(language);
  return id !== "" && lowlight.registered(id);
}

export interface CodeSegment {
  text: string;
  /** highlight.js classes of the token, innermost last (e.g. `["hljs-string"]`). */
  classes: string[];
}

interface HastNode {
  type: string;
  value?: string;
  properties?: { className?: string[] };
  children?: HastNode[];
}

function flatten(nodes: HastNode[], classes: string[], out: CodeSegment[]) {
  for (const n of nodes) {
    if (n.type === "text") out.push({ text: n.value ?? "", classes });
    else if (n.children) flatten(n.children, [...classes, ...(n.properties?.className ?? [])], out);
  }
}

/** The code split into highlighted tokens. Plain text or unknown languages give one segment. */
export function highlightSegments(code: string, language: string | null | undefined): CodeSegment[] {
  if (!isHighlightable(language)) return [{ text: code, classes: [] }];
  const out: CodeSegment[] = [];
  flatten(lowlight.highlight(canonicalLanguage(language), code).children as HastNode[], [], out);
  return out;
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The code as escaped HTML with `<span class="hljs-…">` tokens. */
export function highlightHtml(code: string, language: string | null | undefined): string {
  return highlightSegments(code, language)
    .map((s) => (s.classes.length ? `<span class="${esc(s.classes.join(" "))}">${esc(s.text)}</span>` : esc(s.text)))
    .join("");
}

/** Light theme colors (hex without #) for formats without CSS, such as Word. */
const TOKEN_COLORS: [string, string][] = [
  ["hljs-comment", "6A737D"],
  ["hljs-quote", "22863A"],
  ["hljs-deletion", "B31D28"],
  ["hljs-addition", "22863A"],
  ["hljs-string", "032F62"],
  ["hljs-regexp", "032F62"],
  ["hljs-keyword", "D73A49"],
  ["hljs-doctag", "D73A49"],
  ["hljs-template-tag", "D73A49"],
  ["hljs-template-variable", "D73A49"],
  ["hljs-type", "D73A49"],
  ["hljs-title", "6F42C1"],
  ["hljs-built_in", "E36209"],
  ["hljs-symbol", "E36209"],
  ["hljs-name", "22863A"],
  ["hljs-selector-tag", "22863A"],
  ["hljs-selector-pseudo", "22863A"],
  ["hljs-bullet", "735C0F"],
  ["hljs-section", "005CC5"],
  ["hljs-attr", "005CC5"],
  ["hljs-attribute", "005CC5"],
  ["hljs-literal", "005CC5"],
  ["hljs-meta", "005CC5"],
  ["hljs-number", "005CC5"],
  ["hljs-operator", "005CC5"],
  ["hljs-variable", "005CC5"],
  ["hljs-selector-attr", "005CC5"],
  ["hljs-selector-class", "005CC5"],
  ["hljs-selector-id", "005CC5"],
];

/** Color of a token for Word export, or undefined for the default text color. */
export function tokenColor(classes: string[]): string | undefined {
  for (let i = classes.length - 1; i >= 0; i--) {
    const hit = TOKEN_COLORS.find(([c]) => c === classes[i]);
    if (hit) return hit[1];
  }
  return undefined;
}
