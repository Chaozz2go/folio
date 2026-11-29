import { describe, it, expect, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue({ id: "B/01 A/01 x.md" }),
  convertFileSrc: (p: string) => `asset://${p}`,
}));

import { invoke } from "@tauri-apps/api/core";
import { createPage, pageAbsPath, bookAbsPath, saveImage, search } from "./shelf";

describe("shelf api", () => {
  it("createPage invokes create_page with camelCase args", async () => {
    await createPage("B/01 A", "x", null, "");
    expect(invoke).toHaveBeenCalledWith("create_page", {
      chapterId: "B/01 A",
      title: "x",
      after: null,
      content: "",
    });
  });

  it("saveImage converts bytes to a number array", async () => {
    await saveImage("B", "a.png", new Uint8Array([1, 2]));
    expect(invoke).toHaveBeenCalledWith("save_image", {
      bookId: "B",
      fileName: "a.png",
      bytes: [1, 2],
    });
  });

  it("search invokes search with query and limit", async () => {
    await search("rust install");
    expect(invoke).toHaveBeenCalledWith("search", { q: "rust install", limit: 50 });
    await search("x", 5);
    expect(invoke).toHaveBeenCalledWith("search", { q: "x", limit: 5 });
  });

  it("joins paths with forward slashes", () => {
    expect(pageAbsPath("C:/Regal/", "B/01 A/01 x.md")).toBe("C:/Regal/B/01 A/01 x.md");
    expect(bookAbsPath("C:/Regal", "B")).toBe("C:/Regal/B");
  });
});
