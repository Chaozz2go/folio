// @vitest-environment node
import { describe, expect, it } from "vitest";
import { diffLines } from "./diff";

describe("diffLines", () => {
  it("finds changed, removed and added lines", () => {
    expect(diffLines("a\nb\nc\nd", "a\nB\nc\nd\ne")).toEqual([
      { kind: "same", lines: ["a"] },
      { kind: "removed", lines: ["b"] },
      { kind: "added", lines: ["B"] },
      { kind: "same", lines: ["c", "d"] },
      { kind: "added", lines: ["e"] },
    ]);
  });

  it("keeps equal texts as one run", () => {
    expect(diffLines("x\ny", "x\ny")).toEqual([{ kind: "same", lines: ["x", "y"] }]);
  });

  it("handles moved lines in the middle", () => {
    const parts = diffLines("1\n2\n3\n4", "1\n3\n2\n4");
    const rebuilt = parts.filter((p) => p.kind !== "removed").flatMap((p) => p.lines);
    const original = parts.filter((p) => p.kind !== "added").flatMap((p) => p.lines);
    expect(rebuilt).toEqual(["1", "3", "2", "4"]);
    expect(original).toEqual(["1", "2", "3", "4"]);
  });
});
