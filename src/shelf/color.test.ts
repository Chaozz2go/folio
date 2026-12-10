// @vitest-environment node
import { describe, expect, it } from "vitest";
import { darken } from "./color";

describe("darken", () => {
  it("multiplies each channel by 1 - amount", () => {
    expect(darken("#c0392b", 0.45)).toBe("#6a1f18");
    expect(darken("#ffffff", 0.5)).toBe("#808080");
  });
  it("returns invalid input unchanged", () => {
    expect(darken("red", 0.45)).toBe("red");
  });
});
