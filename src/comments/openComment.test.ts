import { describe, expect, it, vi } from "vitest";
import { OPEN_COMMENT, requestComment, takeComment } from "./openComment";

describe("openComment", () => {
  it("hands the comment to the page once and tells an open page", () => {
    const heard = vi.fn();
    window.addEventListener(OPEN_COMMENT, heard);
    requestComment("B/01 K/01 S.pdf", "c1");
    expect(heard).toHaveBeenCalledTimes(1);
    expect(takeComment("B/01 K/02 X.md")).toBeNull();
    expect(takeComment("B/01 K/01 S.pdf")).toBe("c1");
    expect(takeComment("B/01 K/01 S.pdf")).toBeNull();
    window.removeEventListener(OPEN_COMMENT, heard);
  });
});
