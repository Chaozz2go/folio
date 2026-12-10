// @vitest-environment node
import { describe, expect, it } from "vitest";
import { pdfToMarkdown } from "./pdfToMarkdown";

describe("pdfToMarkdown", () => {
  it("separates pages with a rule and escapes markdown at line start", () => {
    expect(pdfToMarkdown(["Zeile 1\nZeile 2\n\nAbsatz 2", "# Seite 2"])).toBe("Zeile 1\nZeile 2\n\nAbsatz 2\n\n---\n\n\\# Seite 2\n");
  });

  it("escapes list, quote and rule markers but leaves normal text alone", () => {
    expect(pdfToMarkdown(["- a\n1. b\n> c\n---\nOK - fine"])).toBe("\\- a\n1\\. b\n\\> c\n\\---\nOK - fine\n");
  });

  it("handles empty input", () => {
    expect(pdfToMarkdown([])).toBe("");
    expect(pdfToMarkdown([""])).toBe("");
  });
});
