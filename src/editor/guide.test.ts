// @vitest-environment node
import { describe, expect, it } from "vitest";
import { hasLossyContent, parseMarkdown, serializeMarkdown } from "./markdown";

// The introduction book that ships with the app (src-tauri/guide).
const pages = import.meta.glob("../../src-tauri/guide/**/*.md", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

describe("introduction book", () => {
  it("has its pages", () => {
    expect(Object.keys(pages).length).toBeGreaterThanOrEqual(15);
  });

  for (const [path, md] of Object.entries(pages)) {
    const name = path.split("/guide/")[1];
    it(`${name} opens unlocked and is saved back unchanged`, () => {
      const text = md.replace(/\r\n/g, "\n");
      expect(hasLossyContent(text)).toBe(false);
      expect(serializeMarkdown(parseMarkdown(text))).toBe(text);
    });
  }
});
