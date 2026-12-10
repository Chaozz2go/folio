import { afterEach, describe, expect, it, vi } from "vitest";
import { scrollBehavior } from "./motion";

describe("motion", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("scrolls smoothly unless Windows is set to show fewer animations", () => {
    const media = (reduce: boolean) => vi.fn().mockReturnValue({ matches: reduce });
    vi.stubGlobal("matchMedia", media(false));
    expect(scrollBehavior()).toBe("smooth");
    vi.stubGlobal("matchMedia", media(true));
    expect(scrollBehavior()).toBe("auto");
  });
});
