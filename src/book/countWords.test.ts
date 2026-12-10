// @vitest-environment node
import { describe, expect, it } from "vitest";
import { countWords } from "./PagePanel";

describe("countWords", () => {
  it("counts words with umlauts, numbers and hyphens", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("  Größe   über 3 Ein-Wort  ")).toBe(4);
    expect(countWords("Hallo, Welt! — ja.")).toBe(3);
  });
});
