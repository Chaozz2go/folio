// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  CODE_LANGUAGES,
  canonicalLanguage,
  highlightHtml,
  highlightSegments,
  isHighlightable,
  lowlight,
  tokenColor,
} from "./codeLanguages";
import { parseMarkdown, serializeMarkdown } from "./markdown";

describe("code languages", () => {
  it("can highlight every listed language", () => {
    // Mermaid is drawn as a diagram, not colored.
    for (const l of CODE_LANGUAGES.filter((l) => l.id && l.id !== "mermaid")) expect(lowlight.registered(l.id), l.id).toBe(true);
  });

  it("maps common fence names to the listed language", () => {
    expect(canonicalLanguage("js")).toBe("javascript");
    expect(canonicalLanguage("PY")).toBe("python");
    expect(canonicalLanguage("html")).toBe("xml");
    expect(canonicalLanguage("ps1")).toBe("powershell");
    expect(canonicalLanguage("text")).toBe("");
    expect(canonicalLanguage("brainfuck")).toBe("brainfuck");
    expect(canonicalLanguage(null)).toBe("");
  });

  it("highlights only known languages", () => {
    expect(isHighlightable("python")).toBe(true);
    expect(isHighlightable("")).toBe(false);
    expect(isHighlightable("txt")).toBe(false);
    expect(isHighlightable("brainfuck")).toBe(false);
    expect(highlightSegments("def f(): pass", "")).toEqual([{ text: "def f(): pass", classes: [] }]);
  });

  it("splits code into colored tokens without losing text", () => {
    const code = 'def f():\n    return "x"  # hi\n';
    const segs = highlightSegments(code, "py");
    expect(segs.map((s) => s.text).join("")).toBe(code);
    expect(segs.find((s) => s.text === "def")?.classes).toContain("hljs-keyword");
    expect(tokenColor(segs.find((s) => s.text === '"x"')!.classes)).toBe("032F62");
    expect(tokenColor([])).toBeUndefined();
  });

  it("escapes HTML in highlighted output", () => {
    const html = highlightHtml('<a href="x">&</a>', "html");
    expect(html).toContain("&lt;");
    expect(html).toContain("&amp;");
    expect(html).toContain('<span class="hljs-');
    expect(highlightHtml("<b>", "")).toBe("&lt;b&gt;");
  });

  it("keeps the fence language in Markdown, also unknown ones", () => {
    for (const md of ["```python\nprint(1)\n```\n", "```js\nx\n```\n", "```brainfuck\n+\n```\n", "```\nplain\n```\n"]) {
      expect(serializeMarkdown(parseMarkdown(md))).toBe(md);
    }
  });
});
