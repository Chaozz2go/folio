// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { isNewer, newerRelease } from "./updateCheck";

const answer = (body: unknown, ok = true) => vi.fn(() => Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response));

describe("update check", () => {
  it("compares versions number by number", () => {
    expect(isNewer("v0.21.0", "0.20.0")).toBe(true);
    expect(isNewer("0.20.1", "0.20.0")).toBe(true);
    expect(isNewer("1.0.0", "0.99.9")).toBe(true);
    // A tag written with a capital V counts the same.
    expect(isNewer("V1.0.0", "0.22.0")).toBe(true);
    expect(isNewer("1.1.0", "V1.0.0")).toBe(true);
    expect(isNewer("0.20.0", "0.20.0")).toBe(false);
    expect(isNewer("0.19.9", "0.20.0")).toBe(false);
    expect(isNewer("0.10.0", "0.9.0")).toBe(true);
    expect(isNewer("kaputt", "0.20.0")).toBe(false);
  });

  it("names a newer release on GitHub", async () => {
    const get = answer({
      tag_name: "v0.21.0",
      html_url: "https://github.com/Chaozz2go/folio/releases/tag/v0.21.0",
      draft: false,
      prerelease: false,
    });
    expect(await newerRelease("0.20.0", get)).toEqual({
      version: "0.21.0",
      url: "https://github.com/Chaozz2go/folio/releases/tag/v0.21.0",
    });
    expect(get).toHaveBeenCalledWith("https://api.github.com/repos/Chaozz2go/folio/releases/latest", expect.anything());
  });

  it("stays quiet when there is nothing newer or nothing to reach", async () => {
    expect(await newerRelease("0.21.0", answer({ tag_name: "v0.21.0", html_url: "x" }))).toBeNull();
    expect(await newerRelease("0.20.0", answer({ message: "Not Found" }, false))).toBeNull();
    expect(
      await newerRelease(
        "0.20.0",
        vi.fn(() => Promise.reject(new Error("offline"))),
      ),
    ).toBeNull();
    expect(await newerRelease("0.20.0", answer({ tag_name: "v0.21.0", html_url: "javascript:alert(1)" }))).toBeNull();
  });
});
