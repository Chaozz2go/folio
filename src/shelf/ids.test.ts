// @vitest-environment node
import { describe, expect, it } from "vitest";
import { bookOfChapter, bookOfPage } from "./ids";

describe("ids", () => {
  it("finds the book of pages and chapters, in a Regal or not", () => {
    expect(bookOfPage("2025/Max/01 Akte/01 A.pdf")).toBe("2025/Max");
    expect(bookOfPage("IT/01 K/01 S.md")).toBe("IT");
    expect(bookOfChapter("2025/Max/01 Akte")).toBe("2025/Max");
    expect(bookOfChapter("IT/01 K")).toBe("IT");
  });
});
