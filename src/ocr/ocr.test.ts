// @vitest-environment node
import { describe, expect, it } from "vitest";
import { looksScanned } from "./ocr";

describe("looksScanned", () => {
  it("takes pages with hardly any letters for scans", () => {
    expect(looksScanned("")).toBe(true);
    expect(looksScanned("  \n 12  ")).toBe(true);
    expect(looksScanned("Sehr geehrte Damen und Herren, anbei der Bescheid.")).toBe(false);
  });
});
