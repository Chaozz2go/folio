import { afterEach, describe, expect, it } from "vitest";
import { loadPosition, savePosition } from "./readingState";

afterEach(() => localStorage.clear());

describe("reading positions", () => {
  it("stay with an issue when its numbers change (a page put before it, a new year)", () => {
    savePosition("C:/R", "Hefte/01 2025/03 ct.25.03.pdf", { page: 12, fraction: 0.4 });
    expect(loadPosition("C:/R", "Hefte/02 2025/04 ct.25.03.pdf")).toEqual({ page: 12, fraction: 0.4 });
    expect(loadPosition("C:/R", "Hefte/02 2025/04 ct.25.04.pdf")).toBeNull();
    expect(loadPosition("D:/Anderes", "Hefte/01 2025/03 ct.25.03.pdf")).toBeNull();
  });
});
