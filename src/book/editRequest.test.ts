import { afterEach, describe, expect, it, vi } from "vitest";
import { requestEditAtEnd, takeEditAtEnd } from "./editRequest";

describe("opening a page to type at its end", () => {
  afterEach(() => vi.useRealTimers());

  it("is taken once, for that page only", () => {
    requestEditAtEnd("A/1.md");
    expect(takeEditAtEnd("A/2.md")).toBe(false);
    expect(takeEditAtEnd("A/1.md")).toBe(true);
    expect(takeEditAtEnd("A/1.md")).toBe(false);
  });

  it("is forgotten after a few seconds (a page opened later just reads)", () => {
    vi.useFakeTimers();
    requestEditAtEnd("A/1.md");
    vi.advanceTimersByTime(30_000);
    expect(takeEditAtEnd("A/1.md")).toBe(false);
  });
});
